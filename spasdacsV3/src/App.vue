<template>
  <RouterView />
</template>

<script setup lang="ts">
import { RouterView } from 'vue-router'
</script>

<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body, #app { width: 100%; height: 100%; overflow: hidden; }
body { font-family: 'Segoe UI', system-ui, sans-serif; background: #12151a; color: #e0e6f0; }
</style>
