<script setup lang="ts">
defineProps<{
  msg: string
}>()
</script>

<template lang="zamn">
.greetings {
  h1.zamn= msg
  h3: |{
    You’ve successfully created a project with
    #{a(href="https://vite.dev/" target="_blank" rel="noopener") Vite} +
    #{a(href="https://vuejs.org/" target="_blank" rel="noopener") Vue 3} +
    #{a.zamn(href="https://zeokku.github.io/zamn/" target="_blank" rel="noopener") zamn}.
  }
}
</template>

<style scoped>
h1 {
  font-weight: 500;
  font-size: 2.6rem;
  position: relative;
  top: -10px;
}

h3 {
  font-size: 1.2rem;
}

.greetings h1,
.greetings h3 {
  text-align: center;
}

@media (min-width: 1024px) {
  .greetings h1,
  .greetings h3 {
    text-align: left;
  }
}
</style>
