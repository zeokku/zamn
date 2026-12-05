<script setup lang="ts">
import HelloWorld from "./components/HelloWorld.vue"
import TheWelcome from "./components/TheWelcome.vue"
</script>

<template lang="zamn">
header {
  .logos {
    img(
      alt="Vue logo"
      src="./assets/logo.svg"
      width="92"
      height="80"
    )
    span.plus +
    img(
      alt="Zamn logo"
      src="./assets/zamn-logo.webp"
      width="129"
      height="48"
    )
  }

  .wrapper {
    hello-world(msg="You did it!")
  }
}

main {
  the-welcome
}
</template>

<style scoped>
header {
  line-height: 1.5;
}

.logos {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  margin: 0 auto 2rem;
}

.plus {
  font-size: 2rem;
  color: var(--color-heading);
}

@media (min-width: 1024px) {
  header {
    display: flex;
    place-items: center;
    padding-right: calc(var(--section-gap) / 2);
  }

  .logos {
    margin: 0 2rem 0 0;
  }

  header .wrapper {
    display: flex;
    place-items: flex-start;
    flex-wrap: wrap;
  }
}
</style>
