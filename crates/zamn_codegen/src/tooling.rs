//! HTML for language tooling, such as Vue's language tools, which read it
//! with Vue's template compiler on behalf of the editor and type checker.
//!
//! It has the structure of `generate`'s HTML, with three differences:
//!
//! - Source text is copied without changing its length wherever possible
//!   (attribute values are not entity-escaped, for one), and each copied
//!   piece is recorded as a [`Segment`], so a position in the HTML can be
//!   turned back into a position in the template.
//! - Each `.class` is a `class` attribute of its own, mapped to its `.`.
//! - Doctypes are left out: they mean nothing inside a component template.
//!
//! It is meant for templates with errors too: parsing never fails, so a
//! template that is half typed still gets HTML for everything that could be
//! read.

use serde::Serialize;
use zamn_lexer::{Diagnostic, LineIndex};
use zamn_parser::ast::*;

use crate::{text_entities, void_content_error, VOID};

/// `[generated, source, length]`, in UTF-16 code units, as JS strings count:
/// the `length` units at `generated` in the HTML are the `length` units at
/// `source` in the template. A segment of length 0 pins a single point.
/// `source` is below 0 only for the `<!--` of a `//!` comment at the very
/// start of the template (see [`Writer::node`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Segment(pub u32, pub i64, pub u32);

pub struct Output {
    pub html: String,
    /// Ordered by `generated`.
    pub segments: Vec<Segment>,
    /// Errors found while writing the HTML: content in a void element.
    pub diagnostics: Vec<Diagnostic>,
}

/// The HTML for `nodes`, parsed from `source`, and how it maps back.
pub fn generate(source: &str, nodes: &[Node]) -> Output {
    let mut w = Writer {
        src: source,
        index: LineIndex::new(source),
        html: String::new(),
        html_len: 0,
        segments: Vec::new(),
        last: 0,
        diags: Vec::new(),
    };
    w.nodes(nodes, false);
    w.mark(source.trim_end().len() as u32);
    Output {
        html: w.html,
        segments: w.segments,
        diagnostics: w.diags,
    }
}

/// `"` unless the value holds a `"` and no `'`: Vue takes the character
/// before a value for its opening quote.
fn delimiter(value: &str) -> char {
    if value.contains('"') && !value.contains('\'') {
        '\''
    } else {
        '"'
    }
}

fn utf16_len(s: &str) -> u32 {
    if s.is_ascii() {
        s.len() as u32
    } else {
        s.encode_utf16().count() as u32
    }
}

struct Writer<'a> {
    src: &'a str,
    index: LineIndex<'a>,
    html: String,
    /// The length of `html` in UTF-16 code units.
    html_len: u32,
    segments: Vec<Segment>,
    /// Byte offset of the end of the last piece of source written: where an
    /// end tag belongs when nothing in the source closes the element.
    last: u32,
    diags: Vec<Diagnostic>,
}

impl Writer<'_> {
    /// Write text that has no counterpart in the source.
    fn emit(&mut self, text: &str) {
        self.html.push_str(text);
        self.html_len += utf16_len(text);
    }

    /// Pin the current position in the HTML to a byte offset in the source.
    fn mark(&mut self, source: u32) {
        let at = self.index.utf16(source);
        self.pin(i64::from(at));
    }

    /// Pin the current position in the HTML to a UTF-16 offset in the source.
    fn pin(&mut self, source: i64) {
        self.segments.push(Segment(self.html_len, source, 0));
    }

    /// Write `text`, which stands for the same length of source at `source`.
    fn copy(&mut self, text: &str, source: u32) {
        if text.is_empty() {
            return;
        }
        let len = utf16_len(text);
        let at = self.index.utf16(source);
        self.segments
            .push(Segment(self.html_len, i64::from(at), len));
        self.emit(text);
        self.last = self.last.max(source + text.len() as u32);
    }

    fn nodes(&mut self, nodes: &[Node], raw: bool) {
        for node in nodes {
            self.node(node, raw);
        }
    }

    fn node(&mut self, node: &Node, raw: bool) {
        match node {
            Node::Element(el) => self.element(el),
            Node::Text(t) => self.text(&t.value, t.span.start, t.span.end, raw),
            // Written as it is, as `generate` does.
            Node::Mustache(m) => self.text(&m.value, m.span.start, m.span.end, true),
            Node::Interpolation(i) => {
                self.mark(i.span.start);
                self.emit("{{ ");
                self.copy(&i.expr, i.expr_span.start);
                self.emit(" }}");
            }
            Node::Comment(c) if c.buffered => {
                // Vue finds `@vue-generic {T}` and the like by counting from
                // the start of `<!--`, so that has to be as far before the
                // text as it is in the HTML, although `//!` and `/*!` are
                // shorter: before the template, for a comment at its start.
                let text = c.span.start + "//!".len() as u32;
                self.pin(i64::from(self.index.utf16(text)) - "<!--".len() as i64);
                self.emit("<!--");
                self.text(&c.value, text, text + c.value.len() as u32, true);
                self.emit("-->");
            }
            Node::Comment(_) | Node::Doctype(_) => {}
        }
    }

    /// Text, escaped as `generate` escapes it unless `raw`. Where it is the
    /// text in the source, it is copied piece by piece around what is
    /// escaped; otherwise (escapes such as `\{` were resolved, or the lines
    /// of a `|{ }` block lost their common indentation) it maps to where it
    /// starts.
    fn text(&mut self, value: &str, start: u32, end: u32, raw: bool) {
        if &self.src[start as usize..end as usize] != value {
            self.mark(start);
            if raw {
                self.emit(value);
            } else {
                let mut escaped = String::new();
                crate::escape_text(&mut escaped, value);
                self.emit(&escaped);
            }
            self.last = self.last.max(end);
            return;
        }
        let mut from = 0;
        if !raw {
            for (at, entity) in text_entities(value) {
                self.copy(&value[from..at], start + from as u32);
                self.mark(start + at as u32);
                self.emit(entity);
                from = at + 1;
            }
        }
        self.copy(&value[from..], start + from as u32);
    }

    fn element(&mut self, el: &Element) {
        // Vue looks for the tag name in the template from where `<` maps to.
        let start = el.name_span.map_or(el.span.start, |s| s.start);
        self.mark(start);
        self.emit("<");
        if el.name_span.is_some() {
            self.copy(&el.name, start);
        } else {
            self.emit(&el.name);
        }
        self.last = self.last.max(start);
        for attr in &el.attrs {
            self.attribute(attr);
        }

        if VOID.contains(&el.name.as_str()) {
            self.diags.extend(void_content_error(el));
            // The element ends with its head, `)` included, unless content
            // that it can't hold was written after the head.
            let end = if el.children.is_empty() {
                el.span.end
            } else {
                self.last
            };
            self.mark(end);
            self.emit(">");
            self.last = self.last.max(end);
            return;
        }
        self.emit(">");
        self.nodes(&el.children, el.raw);

        // `</name` maps to the start of what closes the element and `>` to
        // its end, so the element ends there; otherwise at the end of the
        // element itself.
        let (end, after) = el
            .close_span
            .map_or((el.span.end, el.span.end), |s| (s.start, s.end));
        self.mark(end);
        self.emit("</");
        self.emit(&el.name);
        self.mark(after);
        self.emit(">");
        self.last = self.last.max(after);
    }

    fn attribute(&mut self, attr: &Attribute) {
        // `generate` drops these too: `false`, and a `style={}` with nothing in it.
        let value = match &attr.value {
            AttrValue::Bool(false) => return,
            AttrValue::Str(v) if attr.name == "style" && v.is_empty() => return,
            AttrValue::Bool(true) => None,
            AttrValue::Str(v) => Some(v.as_str()),
        };
        self.emit(" ");

        if attr.shorthand.is_some() {
            // Vue knows `.class` and `#id`: when an attribute starts at one
            // of those characters, it maps the whole name there.
            let (at, end) = (attr.span.start, attr.span.end);
            self.mark(at);
            self.emit(&attr.name);
            self.emit("=");
            self.mark(at);
            self.emit("\"");
            self.value(value.unwrap_or_default(), at + 1, '"');
            self.mark(end);
            self.emit("\"");
            return;
        }

        let name = attr.name_span;
        let quoted_name = (name.end - name.start) as usize != attr.name.len();
        self.copy(&attr.name, name.start + u32::from(quoted_name));
        self.last = self.last.max(name.end);
        let (Some(value), Some(span)) = (value, attr.value_span) else {
            return;
        };

        let raw = span.slice(self.src);
        let quote = raw.chars().next().filter(|q| "\"'`".contains(*q));
        let quoted = raw.len() >= 2 && quote.is_some_and(|q| raw.ends_with(q));
        let (inner, inner_start) = if quoted {
            (&raw[1..raw.len() - 1], span.start + 1)
        } else {
            (raw, span.start)
        };
        let inner_end = inner_start + inner.len() as u32;
        let delimiter = delimiter(inner);
        let mut quote_char = [0; 4];
        let delimiter_str: &str = delimiter.encode_utf8(&mut quote_char);
        if quoted {
            self.emit("=");
            self.copy(delimiter_str, inner_start - 1);
        } else {
            // Unquoted, as HTML allows: the quote is written where the value
            // starts.
            if self.src.as_bytes()[span.start as usize - 1] == b'=' {
                self.copy("=", span.start - 1);
            } else {
                self.emit("=");
            }
            self.mark(span.start);
            self.emit(delimiter_str);
        }
        if inner == value {
            self.value(inner, inner_start, delimiter);
        } else {
            // The value has string escapes, or is a `style={}` object turned
            // into CSS, so it is not the text in the source.
            self.mark(inner_start);
            let mut escaped = String::new();
            for c in value.chars() {
                match c {
                    '"' | '\'' | '&' => escaped.push_str(&format!("&#{};", c as u32)),
                    _ => escaped.push(c),
                }
            }
            self.emit(&escaped);
        }
        if quoted {
            // The closing quote is the source's, so the attribute ends after it.
            self.copy(delimiter_str, inner_end);
        } else {
            self.mark(inner_end);
            self.emit(delimiter_str);
        }
        self.last = self.last.max(span.end);
    }

    /// An attribute value, copied from the source. Only what would change
    /// its meaning in HTML is escaped: the delimiter, and an `&` that would
    /// start a character reference (`a && b` is left alone, `a&b` is not).
    fn value(&mut self, text: &str, source: u32, delimiter: char) {
        let bytes = text.as_bytes();
        let mut from = 0;
        for (i, c) in text.char_indices() {
            let next = bytes.get(i + 1).copied().unwrap_or_default();
            let escape =
                c == delimiter || (c == '&' && (next.is_ascii_alphabetic() || next == b'#'));
            if !escape {
                continue;
            }
            self.copy(&text[from..i], source + from as u32);
            self.mark(source + i as u32);
            self.emit(&format!("&#{};", c as u32));
            from = i + 1;
        }
        self.copy(&text[from..], source + from as u32);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tooling(source: &str) -> Output {
        let parsed = zamn_parser::parse(source);
        let mut out = generate(source, &parsed.ast.nodes);
        out.diagnostics.extend(parsed.diagnostics);
        out
    }

    fn html(source: &str) -> String {
        tooling(source).html
    }

    /// What `generate` makes for a valid template.
    fn compiled(source: &str) -> String {
        let parsed = zamn_parser::parse(source);
        assert_eq!(parsed.diagnostics, vec![], "{source}");
        crate::generate(&parsed.ast.nodes, &Default::default()).html
    }

    /// The source offset for an HTML offset, as the Vue plugin's
    /// `toSourceOffset` finds it: an offset between segments belongs to the
    /// end of the one before; where a segment starts at the offset, a start
    /// takes it and an end the one before. ASCII only: offsets are UTF-16.
    fn source_offset(segments: &[Segment], offset: u32, end: bool) -> i64 {
        let before = segments
            .iter()
            .rev()
            .find(|s| if end { s.0 < offset } else { s.0 <= offset });
        match before {
            Some(&Segment(generated, source, len)) => {
                source + i64::from((offset - generated).min(len))
            }
            None if end => source_offset(segments, offset, false),
            None => 0,
        }
    }

    /// Where in `source` the text `needle` of the HTML comes from.
    fn origin(source: &str, needle: &str) -> i64 {
        let out = tooling(source);
        let at = out
            .html
            .find(needle)
            .unwrap_or_else(|| panic!("{needle} in {}", out.html));
        source_offset(&out.segments, at as u32, false)
    }

    /// Where in `source` the text `needle` of the HTML ends.
    fn origin_end(source: &str, needle: &str) -> i64 {
        let out = tooling(source);
        let at = out.html.find(needle).unwrap() + needle.len();
        source_offset(&out.segments, at as u32, true)
    }

    fn at(source: &str, needle: &str) -> i64 {
        source.find(needle).unwrap() as i64
    }

    /// Every segment of length > 0 is the same text in the HTML and the
    /// source (a quote may be another quote), and they are in order.
    fn assert_copies(source: &str) {
        let out = tooling(source);
        let (html, src): (Vec<u16>, Vec<u16>) = (
            out.html.encode_utf16().collect(),
            source.encode_utf16().collect(),
        );
        let mut previous = 0;
        for &Segment(generated, from, len) in &out.segments {
            assert!(generated >= previous, "{source}: {:?}", out.segments);
            previous = generated;
            if len == 0 {
                continue;
            }
            let (g, f, n) = (generated as usize, from as usize, len as usize);
            let (a, b) = (
                String::from_utf16(&html[g..g + n]).unwrap(),
                String::from_utf16(&src[f..f + n]).unwrap(),
            );
            let quotes = |s: &str| s.len() == 1 && "\"'`".contains(s);
            assert!(
                a == b || quotes(&a) && quotes(&b),
                "{a:?} is not {b:?} in {source}"
            );
        }
    }

    #[test]
    fn is_the_html_of_generate_but_for_classes() {
        let source = r#".card(:class="{ active: isActive }" @click="select(item)") {
  h2.title= item.title
  p(v-if="ok") Plain #{strong= count} items, #{em: b {{ n }}} more
  MyButton(v-model.trim="value" #default="{ row }" disabled) Go
  // left out
  //! kept
  /* left out
     too */
  /*! kept
     as well */
  pre: |{
    a < b & c &amp; d
      {{ x }}
  }
  p: | \{ braces \} and \| a pipe
  input(type="checkbox" checked=true hidden=false)
  img(src="a.png" style={ fontSize: '12px', marginTop: 4px })
  p(style={}) no style
  script
    if (a < b && c) { go() }
  /script
}"#;
        assert_eq!(html(source), compiled(source));
        assert_copies(source);
    }

    #[test]
    fn each_class_is_an_attribute_of_its_own_mapped_to_its_dot() {
        let source = r#"p.md:flex.w-[42rem](class="a") x"#;
        assert_eq!(
            html(source),
            r#"<p class="md:flex" class="w-[42rem]" class="a">x</p>"#
        );
        assert_eq!(compiled(source), r#"<p class="md:flex w-[42rem] a">x</p>"#);
        assert_eq!(origin(source, r#"class="w-[42rem]""#), at(source, ".w-"));
        assert_eq!(origin_end(source, r#"class="w-[42rem]""#), at(source, "("));
    }

    #[test]
    fn text_is_escaped_as_generate_escapes_it_and_copied_where_nothing_is() {
        let source = "p a < b {{ c > d }} &amp; & &#x1F; &#123; &x";
        assert_eq!(
            html(source),
            "<p>a &lt; b {{ c > d }} &amp; &amp; &#x1F; &#123; &amp;x</p>"
        );
        assert_eq!(html(source), compiled(source));
        assert_copies(source);
        // The text around `<` keeps its place; `&lt;` maps to the `<`.
        assert_eq!(origin(source, " b "), at(source, " b "));
        assert_eq!(origin(source, "&lt;"), at(source, "<"));
        // A mustache is copied as it is.
        assert_eq!(origin(source, "c > d"), at(source, "c > d"));
    }

    #[test]
    fn attribute_values_keep_their_length() {
        let source =
            r#"a(:x="a && b < c" :y='say("hi")' :z="a&b" n=1 on=true off=false alt="it\'s")"#;
        assert_eq!(
            html(source),
            r#"<a :x="a && b < c" :y='say("hi")' :z="a&#38;b" n="1" on alt="it&#39;s"></a>"#
        );
        assert_copies(source);
    }

    #[test]
    fn maps_names_values_text_and_expressions() {
        let source =
            ".box#main {\n  MyButton(:to=\"route\" @click=\"go\") Go {{ now }}\n  p= message\n}";
        // An implicit div starts at its first shorthand.
        assert_eq!(origin(source, "<div"), 0);
        // Shorthands map to the `.` or `#`, as Vue expects.
        assert_eq!(origin(source, r#"class="box""#), at(source, ".box"));
        assert_eq!(origin(source, "box"), at(source, "box"));
        assert_eq!(origin(source, r#"id="main""#), at(source, "#main"));
        // `<` maps to the tag name, which is where Vue looks for it.
        assert_eq!(origin(source, "<MyButton"), at(source, "MyButton"));
        assert_eq!(origin(source, ":to"), at(source, ":to"));
        assert_eq!(origin(source, r#""route""#), at(source, r#""route""#));
        assert_eq!(origin(source, "route"), at(source, "route"));
        assert_eq!(origin(source, "now"), at(source, "now"));
        assert_eq!(origin(source, "message"), at(source, "message"));
        // An element without a block ends after its content.
        assert_eq!(origin(source, "</MyButton>"), at(source, "}}") + 2);
        assert_eq!(origin_end(source, "</MyButton>"), at(source, "}}") + 2);
        // One with a block ends at its `}`.
        let close = source.rfind('}').unwrap() as i64;
        assert_eq!(origin(source, "</div>"), close);
        assert_eq!(origin_end(source, "</div>"), close + 1);
    }

    #[test]
    fn attributes_and_childless_elements_end_where_they_are_written() {
        let source = "input(:value=\"a\" hidden=false)\np(:title='t' a=b)\nimg.x";
        // An attribute ends after its closing quote.
        assert_eq!(origin_end(source, r#":value="a""#), at(source, " hidden"));
        assert_eq!(origin_end(source, r#":title="t""#), at(source, " a=b"));
        // An unquoted value ends where it is written.
        assert_eq!(origin_end(source, r#"a="b""#), at(source, ")\nimg"));
        // A void element, or one without children, ends after its `)`,
        // dropped attributes included.
        assert_eq!(
            origin_end(source, "<input :value=\"a\">"),
            at(source, "\np(")
        );
        assert_eq!(origin_end(source, "</p>"), at(source, "\nimg"));
        assert_eq!(
            origin_end(source, r#"<img class="x">"#),
            source.len() as i64
        );
    }

    #[test]
    fn end_tags_go_on_what_closes_the_element() {
        let source = "p: |{\n  text\n}\np a #{b(:x=\"y\") bold } c\nscript\n  go()\n/script";
        // `|{ }` closes the text inside the `p`, so the `p` ends after it.
        let pipe = at(source, "}");
        assert_eq!(origin(source, "</p>"), pipe + 1);
        assert_eq!(origin_end(source, "</p>"), pipe + 1);
        // The `}` of `#{ }` closes `b`.
        assert_eq!(origin(source, "</b>"), at(source, "} c"));
        assert_eq!(origin_end(source, "</b>"), at(source, "} c") + 1);
        assert_eq!(origin(source, "</script>"), at(source, "/script"));
        assert_eq!(origin_end(source, "</script>"), source.len() as i64);
    }

    #[test]
    fn a_comment_maps_so_that_offsets_counted_from_its_start_land_in_its_text() {
        for source in [
            "//! @vue-generic {T}\nList",
            "/*! @vue-generic {T} */\nList",
            "p x\n//! @vue-generic {T}\nList",
        ] {
            let out = tooling(source);
            let comment = out.html.find("<!--").unwrap();
            assert!(out.html[comment..].starts_with("<!-- @vue-generic {T}"));
            let start = source_offset(&out.segments, comment as u32, false);
            let t = (out.html.find("{T}").unwrap() - comment) as i64;
            assert_eq!(start + t, at(source, "{T}"), "{source}");
        }
    }

    #[test]
    fn comments_left_out_of_the_html_are_left_out_here_too() {
        assert_eq!(html("// a\n/* b */\np c"), "<p>c</p>");
    }

    #[test]
    fn a_template_with_errors_still_gives_html_for_the_rest() {
        let out = tooling("if x {\n  p no\n}\n<b>bold</b>\np(:title=\"t\") ok\ninput hi");
        let mut codes: Vec<_> = out.diagnostics.iter().map(|d| d.code).collect();
        codes.sort();
        assert_eq!(
            codes,
            [
                "SELF_CLOSING_CONTENT",
                "UNSUPPORTED_SYNTAX",
                "UNSUPPORTED_SYNTAX"
            ]
        );
        assert!(out.html.contains(r#"<p :title="t">ok</p>"#), "{}", out.html);
    }

    #[test]
    fn offsets_are_utf16() {
        let source = "p(title=\"😀 é\") 😀 #{b é}\n//! 😀 {T}";
        assert_copies(source);
        let out = tooling(source);
        let units = |s: &str| s.encode_utf16().count() as u32;
        // The text after the attribute: `😀 ` is 3 units, at 16 in the source.
        let text = out.html.find("😀 <b>").unwrap();
        assert!(out
            .segments
            .contains(&Segment(units(&out.html[..text]), 16, 3)));
        // `<!--` stays 4 units before the comment's text.
        let comment = units(&out.html[..out.html.find("<!--").unwrap()]);
        let pin = out
            .segments
            .iter()
            .find(|s| s.0 == comment && s.2 == 0)
            .unwrap();
        assert_eq!(
            pin.1 + 4,
            i64::from(units(&source[..source.find(" 😀 {").unwrap()]))
        );
    }
}
