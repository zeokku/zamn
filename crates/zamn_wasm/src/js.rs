//! Serializes tokens, the AST and diagnostics into the JSON the `zamn` npm
//! package returns. Byte spans become what JS tooling expects: `span` becomes
//! `range` (UTF-16 offsets) and `loc` on the object itself, and each `fooSpan`
//! becomes `{ range, loc }`. The JSON is written as the values are walked,
//! without an intermediate `serde_json::Value`.

use serde::ser::{Serialize, SerializeMap, SerializeSeq, Serializer};
use zamn::lexer::{Diagnostic, LineIndex, Span, Token};
use zamn::parser::ast::{
    AttrValue, Attribute, Comment, Doctype, Element, Interpolation, Mustache, Node, Text,
};

/// The source a value came from, and its line index.
pub struct Source<'a> {
    pub text: &'a str,
    pub index: LineIndex<'a>,
}

impl<'a> Source<'a> {
    pub fn new(text: &'a str) -> Self {
        Source {
            text,
            index: LineIndex::new(text),
        }
    }

    /// `value`, serialized with JS positions.
    pub fn js<'s, T: ?Sized>(&'s self, value: &'s T) -> Js<'s, T> {
        Js { src: self, value }
    }

    fn located<M: SerializeMap>(&self, map: &mut M, span: Span) -> Result<(), M::Error> {
        map.serialize_entry("range", &self.index.range(span))?;
        map.serialize_entry("loc", &self.index.loc(span))
    }
}

/// A value from `src`, serialized with JS positions.
pub struct Js<'a, T: ?Sized> {
    src: &'a Source<'a>,
    value: &'a T,
}

impl<T: ?Sized> Clone for Js<'_, T> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<T: ?Sized> Copy for Js<'_, T> {}

impl<'a, T: ?Sized> Js<'a, T> {
    fn with<U: ?Sized>(self, value: &'a U) -> Js<'a, U> {
        Js {
            src: self.src,
            value,
        }
    }

    /// A `fooSpan` of the value.
    fn span(self, span: impl Into<Option<Span>>) -> Located<'a> {
        Located {
            src: self.src,
            span: span.into(),
        }
    }
}

impl<'a, T> Serialize for Js<'a, [T]>
where
    Js<'a, T>: Serialize,
{
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut seq = s.serialize_seq(Some(self.value.len()))?;
        for item in self.value {
            seq.serialize_element(&self.with(item))?;
        }
        seq.end()
    }
}

/// A `fooSpan`: `{ range, loc }`, or `null`.
struct Located<'a> {
    src: &'a Source<'a>,
    span: Option<Span>,
}

impl Serialize for Located<'_> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let Some(span) = self.span else {
            return s.serialize_none();
        };
        let mut map = s.serialize_map(Some(2))?;
        self.src.located(&mut map, span)?;
        map.end()
    }
}

impl Serialize for Js<'_, Token> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let t = self.value;
        let mut map = s.serialize_map(Some(4))?;
        map.serialize_entry("type", &t.kind)?;
        map.serialize_entry("value", t.span.slice(self.src.text))?;
        self.src.located(&mut map, t.span)?;
        map.end()
    }
}

impl Serialize for Js<'_, Diagnostic> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let d = self.value;
        let mut map = s.serialize_map(None)?;
        map.serialize_entry("code", d.code)?;
        map.serialize_entry("severity", &d.severity)?;
        map.serialize_entry("message", &d.message)?;
        if let Some(hint) = &d.hint {
            map.serialize_entry("hint", hint)?;
        }
        self.src.located(&mut map, d.span)?;
        map.end()
    }
}

/// The whole template as a `Root` node.
pub struct Root<'a>(pub &'a [Node]);

impl Serialize for Js<'_, Root<'_>> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut map = s.serialize_map(Some(4))?;
        map.serialize_entry("type", "Root")?;
        map.serialize_entry("nodes", &self.with(self.value.0))?;
        self.src
            .located(&mut map, Span::new(0, self.src.text.len()))?;
        map.end()
    }
}

impl Serialize for Js<'_, Node> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self.value {
            Node::Element(n) => self.with(n).serialize(s),
            Node::Text(n) => self.with(n).serialize(s),
            Node::Mustache(n) => self.with(n).serialize(s),
            Node::Interpolation(n) => self.with(n).serialize(s),
            Node::Comment(n) => self.with(n).serialize(s),
            Node::Doctype(n) => self.with(n).serialize(s),
        }
    }
}

impl Serialize for Js<'_, Element> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let el = self.value;
        let mut map = s.serialize_map(None)?;
        map.serialize_entry("type", "Element")?;
        map.serialize_entry("name", &el.name)?;
        map.serialize_entry("nameSpan", &self.span(el.name_span))?;
        map.serialize_entry("attrs", &self.with(el.attrs.as_slice()))?;
        map.serialize_entry("children", &self.with(el.children.as_slice()))?;
        map.serialize_entry("braced", &el.braced)?;
        map.serialize_entry("raw", &el.raw)?;
        map.serialize_entry("closeSpan", &self.span(el.close_span))?;
        self.src.located(&mut map, el.span)?;
        map.end()
    }
}

impl Serialize for Js<'_, Attribute> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let a = self.value;
        let mut map = s.serialize_map(None)?;
        map.serialize_entry("name", &a.name)?;
        map.serialize_entry("nameSpan", &self.span(a.name_span))?;
        match &a.value {
            AttrValue::Str(v) => map.serialize_entry("value", v)?,
            AttrValue::Bool(v) => map.serialize_entry("value", v)?,
        }
        map.serialize_entry("valueSpan", &self.span(a.value_span))?;
        map.serialize_entry("escaped", &a.escaped)?;
        map.serialize_entry("shorthand", &a.shorthand)?;
        self.src.located(&mut map, a.span)?;
        map.end()
    }
}

/// A node with a `value` and nothing else: `Text`, `Mustache` and `Doctype`.
fn valued<S: Serializer>(
    s: S,
    src: &Source,
    kind: &str,
    value: &str,
    span: Span,
) -> Result<S::Ok, S::Error> {
    let mut map = s.serialize_map(Some(4))?;
    map.serialize_entry("type", kind)?;
    map.serialize_entry("value", value)?;
    src.located(&mut map, span)?;
    map.end()
}

impl Serialize for Js<'_, Text> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        valued(s, self.src, "Text", &self.value.value, self.value.span)
    }
}

impl Serialize for Js<'_, Mustache> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        valued(s, self.src, "Mustache", &self.value.value, self.value.span)
    }
}

impl Serialize for Js<'_, Doctype> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        valued(s, self.src, "Doctype", &self.value.value, self.value.span)
    }
}

impl Serialize for Js<'_, Interpolation> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let n = self.value;
        let mut map = s.serialize_map(Some(5))?;
        map.serialize_entry("type", "Interpolation")?;
        map.serialize_entry("expr", &n.expr)?;
        map.serialize_entry("exprSpan", &self.span(n.expr_span))?;
        self.src.located(&mut map, n.span)?;
        map.end()
    }
}

impl Serialize for Js<'_, Comment> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let n = self.value;
        let mut map = s.serialize_map(Some(6))?;
        map.serialize_entry("type", "Comment")?;
        map.serialize_entry("buffered", &n.buffered)?;
        map.serialize_entry("block", &n.block)?;
        map.serialize_entry("value", &n.value)?;
        self.src.located(&mut map, n.span)?;
        map.end()
    }
}
