<template>
  <q-dialog v-model="open">
    <q-card flat class="dialog-card">
      <div class="dialog-head">
        <div class="dialog-icon"><q-icon name="new_releases" size="22px" /></div>
        <div class="text-h6 text-weight-bold">{{ t('whatsNew.title', { version: isolate(version) }) }}</div>
      </div>
      <div v-for="entry in entries" :key="entry.version" class="release">
        <div v-if="entries.length > 1" class="text-subtitle2 text-primary text-weight-bold">
          <bdi>{{ entry.version }}</bdi>
        </div>
        <ul class="lines">
          <li v-for="(line, i) in entry.changes[locale]" :key="i">{{ line }}</li>
        </ul>
      </div>
      <div class="dialog-actions">
        <q-btn v-close-popup color="primary" rounded no-caps :label="t('whatsNew.ok')" />
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import changes from '@/data/changes.json';
import { isolate } from '@/services/format';
import { markSeen, unseenChanges } from '@/services/whatsNew';

const { t, locale } = useI18n();
const route = useRoute();
const version = __APP_VERSION__;

const entries = unseenChanges(changes, version);
const open = ref(false);
let pending = entries.length > 0;

// The app can start on any page (a reload during a game), so the dialog waits for Home.
watch(
  () => route.path,
  (path) => {
    if (!pending || path !== '/') return;
    pending = false;
    open.value = true;
    markSeen(version);
  },
  { immediate: true },
);
</script>

<style scoped lang="scss">
.release + .release {
  margin-top: 12px;
}

.lines {
  margin: 4px 0 0;
  padding-inline-start: 20px;
  line-height: 1.6;
}
</style>
