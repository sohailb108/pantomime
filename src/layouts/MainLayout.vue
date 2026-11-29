<template>
  <q-layout view="hHh lpR fFf">
    <q-page-container>
      <router-view />
    </q-page-container>
    <WhatsNewDialog />
  </q-layout>
</template>

<script setup lang="ts">
import WhatsNewDialog from '@/components/WhatsNewDialog.vue';
</script>
