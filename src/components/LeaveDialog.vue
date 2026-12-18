<template>
  <q-dialog v-model="open">
    <q-card class="leave-card q-pa-md">
      <div class="text-h6 text-weight-bold q-mb-sm">{{ t(`leave.${kind}Title`) }}</div>
      <div class="text-grey-8 q-mb-md">{{ t(started ? `leave.${kind}StartedBody` : `leave.${kind}Body`) }}</div>
      <div class="column q-gutter-y-sm">
        <q-btn v-close-popup color="primary" rounded no-caps :label="t('leave.resume')" />
        <template v-if="started">
          <q-btn outline color="primary" rounded no-caps :label="t('leave.fail')" @click="emit('fail')" />
          <q-btn outline color="primary" rounded no-caps :label="t(kind === 'gold' ? 'leave.goldLater' : 'leave.later')" @click="emit('later')" />
        </template>
        <template v-else>
          <q-btn v-if="kind === 'turn'" outline color="primary" rounded no-caps :label="t('leave.board')" @click="emit('board')" />
          <q-btn outline color="primary" rounded no-caps :label="t('leave.home')" @click="emit('home')" />
        </template>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

/**
 * `started`: the word was shown. Leaving is then not free: the group counts it as a fail or plays
 * again later. Before that, leaving costs nothing.
 */
defineProps<{ kind: 'turn' | 'gold'; started?: boolean }>();
const emit = defineEmits<{ board: []; home: []; fail: []; later: [] }>();
const open = defineModel<boolean>({ required: true });
const { t } = useI18n();
</script>

<style scoped lang="scss">
.leave-card {
  width: 100%;
  max-width: 360px;
  border-radius: 16px;
}
</style>
