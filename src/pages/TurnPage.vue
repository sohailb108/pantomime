<template>
  <q-page v-if="tile && team" class="column q-pa-md game-page">
    <div class="header text-center q-mb-md" :style="{ '--team': teamHex(team.color) }">
      <q-btn v-if="phase !== 'handoff'" class="leave-btn" flat round dense icon="close" :aria-label="t('leave.button')" @click="leave.open.value = true" />
      <q-btn v-if="phase === 'play' && countdown.running.value" class="pause-btn" flat round dense icon="pause" :aria-label="t('pause.button')" @click="pauser.pause()" />
      <div class="team-pill text-subtitle1 text-weight-bold" :style="{ background: teamHex(team.color) }">
        {{ teamName(team.color) }}
      </div>
      <div class="tile-chip text-body2">
        {{
          t('turn.tileInfo', {
            category: isolate(category.name),
            points: t('board.points', { n: fmt(tileValue) }),
          })
        }}
      </div>
    </div>

    <div v-if="phase !== 'result' && phase !== 'getready'" class="role-chip text-center text-body2">
      <q-icon :name="isMulti ? 'gavel' : 'sports_esports'" size="16px" class="q-mr-xs" />
      {{ isMulti ? t('turn.roleJudge') : t('turn.roleActor') }}
    </div>

    <!-- Handoff -->
    <div v-if="phase === 'handoff'" class="col column items-center justify-center q-gutter-y-lg">
      <div class="handoff-icon" :style="{ background: teamHex(team.color) }">
        <q-icon name="swap_horiz" size="48px" color="white" />
      </div>
      <div class="text-h5 text-center text-weight-bold" :style="colorOf(team.id)">
        {{ isMulti ? t('turn.passToJudge') : t('turn.passTo', { team: teamName(team.color) }) }}
      </div>
      <div class="column full-width turn-actions">
        <q-btn color="primary" size="lg" rounded no-caps :label="isMulti ? t('turn.startTurn') : t('turn.showWord')" @click="begin" />
        <q-btn outline size="lg" rounded no-caps color="primary" :label="t('turn.back')" @click="back" />
      </div>
    </div>

    <!-- Multi mode: short countdown before the first word -->
    <div v-else-if="phase === 'getready'" class="col column items-center justify-center q-gutter-y-md">
      <div class="text-h5 text-weight-bold text-grey-7">{{ t('turn.getReady') }}</div>
      <div class="getready-number text-weight-bold" :style="colorOf(team.id)">
        {{ fmt(getReady.secondsLeft.value) }}
      </div>
    </div>

    <!-- Single mode: word shown before start -->
    <div v-else-if="phase === 'prep'" class="col column items-center justify-center q-gutter-y-lg">
      <div class="word-card text-h3 text-weight-bold text-center" dir="auto" v-bind="wordFit(word, game.lang)">
        {{ word }}
      </div>
      <div v-if="hintWord === word && hintText" class="acting-hint text-body1 text-center">
        <div class="text-caption text-grey-7">{{ t(game.content.kind === 'learning' ? 'turn.translationTitle' : 'turn.hintTitle') }}</div>
        <span dir="auto">{{ hintText }}</span>
      </div>
      <div class="text-center text-grey-7 hint-text">{{ t('turn.prepHint') }}</div>
      <div class="column full-width turn-actions">
        <q-btn color="primary" size="lg" rounded no-caps :label="t('turn.start')" @click="startSingle" />
        <q-btn v-if="single.hint && hintWord === null && hintText" outline size="lg" rounded no-caps color="primary" icon="lightbulb" :label="hintLabel" @click="takeHint" />
        <q-btn v-if="!rerolled && deck.length > 0" outline size="lg" rounded no-caps color="primary" icon="autorenew" :label="rerollLabel" @click="reroll" />
        <q-btn v-if="canRevert" outline size="lg" rounded no-caps color="primary" icon="undo" :label="word === originalWord ? t('turn.useSwapped') : t('turn.revert')" @click="revertWord" />
        <div v-if="!rerolled && deck.length === 0" class="text-body2 text-grey-7 text-center">
          {{ t('turn.noRerollWords') }}
        </div>
      </div>
    </div>

    <!-- Playing -->
    <div v-else-if="phase === 'play' || phase === 'timeup'" class="col column q-gutter-y-md">
      <TimerRing :remaining-ms="countdown.remainingMs.value" :total-seconds="countdown.total.value" :seconds-left="countdown.secondsLeft.value" color="primary" :label="phase === 'timeup' ? t('turn.timeUp') : fmt(countdown.secondsLeft.value)" />

      <template v-if="isMulti">
        <div v-if="phase === 'timeup'" class="text-center text-grey-7">
          {{ t('turn.finishWord') }}
        </div>
        <div class="col column items-center justify-center">
          <div class="word-card text-h3 text-weight-bold text-center" dir="auto" v-bind="wordFit(word, game.lang)">
            {{ word }}
          </div>
        </div>
        <div class="tally text-body2 text-center text-grey-7">
          {{ tallyText }}
        </div>
        <q-btn v-if="phase === 'play' && history.length > 0" class="self-center" outline rounded no-caps color="primary" :label="t('turn.undoLast')" @click="undoLast" />
        <div class="row no-wrap action-bar">
          <div class="col">
            <q-btn class="full-width" color="primary" size="lg" rounded no-caps :label="t('turn.correct')" @click="multiCorrect" />
          </div>
          <div class="col">
            <q-btn v-if="phase === 'play'" class="full-width" outline color="primary" size="lg" rounded no-caps :label="t('turn.skip')" :disable="!canSkipNow" @click="multiSkip" />
            <q-btn v-else class="full-width" color="grey" size="lg" rounded no-caps :label="t('turn.done')" @click="done" />
          </div>
        </div>
      </template>

      <template v-else>
        <div class="col column justify-center">
          <PeekWord :word="word ?? ''" :label="t('turn.peek')" />
        </div>
        <div class="row no-wrap action-bar">
          <div class="col">
            <q-btn class="full-width" color="primary" size="lg" rounded no-caps :label="t('turn.guessed')" @click="guessed" />
          </div>
          <div class="col">
            <q-btn class="full-width" :color="confirmGiveUp ? 'grey-9' : 'grey'" size="lg" rounded no-caps :label="confirmGiveUp ? t('turn.giveUpConfirm') : t('turn.giveUp')" @click="giveUp" />
          </div>
        </div>
      </template>
    </div>

    <!-- Steal -->
    <div v-else-if="phase === 'steal'" class="col column items-center justify-center q-gutter-y-md text-center">
      <div class="text-h5 text-weight-bold" :style="stealer === null ? undefined : colorOf(stealer)">
        {{ t('turn.stealTitle', { team: stealerName, n: fmt(stealValue) }) }}
      </div>
      <div>{{ t('turn.stealHint', { team: stealerName }) }}</div>
      <PeekWord class="full-width" :word="word ?? ''" :label="t('turn.peek')" />
      <q-btn v-if="undoStack.length > 0" outline size="lg" rounded no-caps color="primary" :label="t('turn.undo')" @click="undo" />
      <div class="row no-wrap full-width q-mt-lg action-bar">
        <div class="col">
          <q-btn class="full-width" color="primary" size="lg" rounded no-caps :label="t('turn.stealRight')" @click="steal(true)" />
        </div>
        <div class="col">
          <q-btn class="full-width" outline color="primary" size="lg" rounded no-caps :label="t('turn.stealWrong')" @click="steal(false)" />
        </div>
      </div>
    </div>

    <!-- Result -->
    <div v-else class="col column no-wrap">
      <div class="col column q-gutter-y-md q-pt-md">
        <div class="text-h5 text-weight-bold text-center">
          <q-icon name="flag" color="primary" size="28px" class="q-mr-xs" />
          {{ t('turn.resultTitle') }}
        </div>

        <q-card flat class="soft-card q-pa-md">
          <TeamPointsRow v-for="line in resultLines" :key="line.teamId" class="q-mb-sm" :name="nameOf(line.teamId)" :color="teamHex(state?.teams[line.teamId]?.color ?? '')" :points="t('board.points', { n: signed(line.points) })" />
          <div v-if="resultLines.length === 0" class="text-grey-7">{{ t('turn.noPoints') }}</div>
          <template v-if="breakdown.length > 0">
            <q-separator class="q-my-md" />
            <div class="column q-gutter-y-xs">
              <div v-for="b in breakdown" :key="b.icon" class="row items-center no-wrap">
                <q-icon :name="b.icon" :color="b.color" size="sm" class="q-mr-sm" />
                <span class="col">{{ b.label }}</span>
                <span dir="ltr" class="text-weight-bold">{{ b.value }}</span>
              </div>
            </div>
          </template>
        </q-card>

        <q-card v-if="shown.length > 0 || word || noWords" flat class="soft-card">
          <div v-if="shown.length > 0" class="q-pa-md q-pb-none text-body2 text-grey-7">
            {{ t('turn.wordsShown') }}
          </div>
          <q-list v-if="shown.length > 0" class="words-list" separator>
            <q-item v-for="w in shown" :key="w">
              <q-item-section class="text-subtitle1 wrap-anywhere">
                <span dir="auto">{{ w }}</span>
                <q-item-label v-if="statusOf(w)" caption>{{ statusOf(w) }}</q-item-label>
              </q-item-section>
              <q-item-section side>
                <q-btn outline rounded no-caps color="primary" size="sm" icon="tune" :label="t('turn.changeWord')">
                  <q-menu auto-close>
                    <q-list>
                      <q-item v-for="d in moveTargets(w)" :key="d" clickable @click="choose(w, d)">
                        <q-item-section avatar><q-icon name="swap_vert" /></q-item-section>
                        <q-item-section>
                          {{ t('turn.moveTo', { level: t(`turn.level${d}`) }) }}
                        </q-item-section>
                      </q-item>
                      <q-item v-if="!isHidden(w)" clickable @click="choose(w, 'hidden')">
                        <q-item-section avatar><q-icon name="visibility_off" /></q-item-section>
                        <q-item-section>{{ t('turn.hideWord') }}</q-item-section>
                      </q-item>
                      <q-item v-if="canRestore(w)" clickable @click="choose(w, 'native')">
                        <q-item-section avatar><q-icon name="restart_alt" /></q-item-section>
                        <q-item-section>{{ t('turn.backOriginal') }}</q-item-section>
                      </q-item>
                      <q-item v-if="changes[w]" clickable @click="choose(w, null)">
                        <q-item-section avatar><q-icon name="undo" /></q-item-section>
                        <q-item-section>{{ t('turn.undoChange') }}</q-item-section>
                      </q-item>
                    </q-list>
                  </q-menu>
                </q-btn>
              </q-item-section>
            </q-item>
          </q-list>
          <div v-else-if="!isMulti && word" class="q-pa-md text-subtitle1 wrap-anywhere">
            {{ t('turn.wordWas', { word: isolate(word) }) }}
          </div>
          <div v-if="emptiedMsg" class="q-px-md q-py-sm text-body2">
            {{ t('packs.emptiedHint') }}
          </div>
          <div v-if="noWords" class="q-pa-md text-grey-7">{{ t('turn.noMoreWords') }}</div>
        </q-card>
      </div>

      <div class="column action-bar q-gutter-y-md">
        <q-btn color="primary" size="lg" rounded no-caps :label="t('turn.next')" @click="finish" />
        <q-btn v-if="isMulti ? multiEnd : undoStack.length > 0" outline size="lg" rounded no-caps color="primary" :label="t('turn.undo')" @click="isMulti ? undoEnd() : undo()" />
      </div>
    </div>
    <PauseOverlay v-model="pauser.paused.value" @resume="pauser.resume()" @leave="leave.open.value = true" />
    <LeaveDialog v-model="leave.open.value" kind="turn" :started="game.pending !== null" @board="exit('/board')" @home="exit('/')" @fail="finish" @later="exit('/board')" />
  </q-page>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import TeamPointsRow from '@/components/TeamPointsRow.vue';
import { useTeamDisplay } from '@/composables/teams';
import LeaveDialog from '@/components/LeaveDialog.vue';
import PauseOverlay from '@/components/PauseOverlay.vue';
import PeekWord from '@/components/PeekWord.vue';
import TimerRing from '@/components/TimerRing.vue';
import { useConfirmTap } from '@/composables/confirmTap';
import { useCountdown } from '@/composables/countdown';
import { usePause } from '@/composables/pause';
import { useLeaveGuard } from '@/composables/leaveGuard';
import { useWakeLock } from '@/composables/wakelock';
import { cue, timerCue } from '@/services/feedback';
import {
  canSkip,
  hintCost as hintCostFor,
  hintDelta,
  rerollDelta,
  scoreMultiTurn,
  scoreSingleSuccess,
  singleTimer,
  stealPoints,
  stealTeam,
} from '@/game/scoring';
import { DIFFICULTIES, type Difficulty, type ScoreDelta, type TurnWord, type WordOutcome } from '@/game/types';
import { formatNumber, formatSigned, isolate } from '@/services/format';
import { categoryOrFallback, listAllCategories } from '@/services/packs';
import { wordFit } from '@/config/limits';
import {
  changePoolWord,
  hintFor,
  getPool,
  placementIn,
  revertPoolChange,
  type PoolChange,
  type Target,
} from '@/services/words';
import { useGameStore } from '@/stores/game';
import { useSettingsStore } from '@/stores/settings';

type Phase = 'handoff' | 'getready' | 'prep' | 'play' | 'timeup' | 'steal' | 'result';

const { t } = useI18n();
const router = useRouter();
const settings = useSettingsStore();
const game = useGameStore();

const state = computed(() => game.state);
const tile = computed(() =>
  state.value && game.pickedTile !== null ? state.value.tiles[game.pickedTile] : undefined,
);
/** What the picked tile is worth under the game's points setting. */
const tileValue = computed(() =>
  tile.value && state.value ? state.value.settings.points[tile.value.difficulty] : 0,
);
const team = computed(() => state.value?.teams[state.value.currentTeam]);
const isMulti = computed(() => state.value?.mode === 'multi');
const category = computed(() => {
  const id = tile.value?.categoryId ?? '';
  return categoryOrFallback(listAllCategories(game.content), id);
});

const fmt = (n: number) => formatNumber(n, settings.language);
const signed = (n: number) => formatSigned(n, settings.language);
const { teamName, teamHex } = useTeamDisplay();
const nameOf = (id: number) => teamName(state.value?.teams[id]?.color);
const colorOf = (id: number) => ({ color: teamHex(state.value?.teams[id]?.color ?? '') });

const phase = ref<Phase>('handoff');
const deck = ref<string[]>([]);
const word = ref<string | null>(null);
/** Every word shown this turn, for the hide buttons on the result screen. */
const shown = ref<string[]>([]);
/** How each word ended, for the review screen. Multi-word: marked on Correct and Skip. Single: see `singleOutcome`. */
const marks = ref<Record<string, WordOutcome | undefined>>({});
/** How the single word ended: guessed, given up, or stolen. Null until the turn is decided. */
const singleOutcome = ref<WordOutcome | null>(null);
/** Words hidden or moved on the result screen, with what that changed so it can be undone. */
const changes = ref<Record<string, { change: PoolChange; target: Target } | undefined>>({});
/** Shown when a change emptied the word list, so the category is left out of new games. */
const emptiedMsg = ref(false);
const deltas = ref<ScoreDelta[]>([]);
const tally = ref({ correct: 0, skips: 0 });
const rerolled = ref(false);
/** The word shown before the swap, so the actor can change back to it. */
const originalWord = ref<string | null>(null);
/** The word the swap brought in, while the actor is back on the original. */
const swappedWord = ref<string | null>(null);
/** The word the actor asked an acting hint for, or null while the turn's one hint is unused. */
const hintWord = ref<string | null>(null);
const giveUpTap = useConfirmTap();
const confirmGiveUp = giveUpTap.armed;
const noWords = ref(false);
const bonus = ref(0);

const countdown = useCountdown(onTimeEnd);
const pauser = usePause(countdown);
/** Three-second countdown before the first word of a multi-word turn. */
const GET_READY_SECONDS = 3;
const getReady = useCountdown(startMulti);
useWakeLock();

// Once the word is shown, leaving would throw the turn away, so it is confirmed first.
const leave = useLeaveGuard(() => phase.value !== 'handoff' && phase.value !== 'result');
// The turn is already decided on the result screen: leaving it any way (home, back button) still
// scores it, so the tile is not left unplayed.
onBeforeRouteLeave(() => {
  if (phase.value === 'result') game.finish(deltas.value, turnWords());
});
watch(leave.open, (open) => {
  if (open) {
    countdown.pause();
    getReady.pause();
  } else {
    // Only a running turn continues; a clock kept paused for Undo stays paused.
    if (phase.value === 'play' && !pauser.paused.value) countdown.resume();
    getReady.resume();
  }
});
// What the turn cost so far (swap, hint) is kept with the saved game, so a fail after a reload
// still charges it. On the result screen the whole result is kept instead: a reload there scores
// the turn as shown, as leaving that screen any other way does.
watch(
  () => (phase.value === 'result' ? null : deltas.value),
  (d) => {
    if (d) game.setTurnCosts(d);
  },
  { deep: true },
);
watch(
  () => (phase.value === 'result' ? { deltas: deltas.value, words: turnWords() } : null),
  (result) => game.setTurnResult(result),
  { deep: true },
);
watch(getReady.secondsLeft, (n) => {
  if (phase.value === 'getready' && getReady.running.value && n > 0) cue('tick');
});

// Tick during the last seconds of a running timer.
watch(countdown.secondsLeft, (n) => {
  if (phase.value !== 'play' || !countdown.running.value) return;
  const name = timerCue(n, countdown.total.value);
  if (name) cue(name);
});

onMounted(() => {
  if (!tile.value || !team.value) {
    void router.replace(state.value ? '/board' : '/');
    return;
  }
  deck.value = game.tileDeck(tile.value.categoryId, tile.value.difficulty);
});

/** Back to the board before the turn starts: the tile stays unplayed and can be picked again. */
function back() {
  game.pick(null);
  void router.replace('/board');
}

/** Leaves the turn without scoring it: the tile stays unplayed and the team plays again. */
function exit(to: string) {
  leave.allow();
  game.replayPending();
  void router.replace(to);
}

/** Takes the next word of the deck and records it as used. */
function draw(): string | null {
  const next = deck.value.shift() ?? null;
  if (next && tile.value) {
    game.markTileSeen(tile.value.categoryId, tile.value.difficulty, next);
    game.beginTurn();
  }
  word.value = next;
  if (next) shown.value.push(next);
  return next;
}

/** Draws a word, or ends the turn right away when the deck has run out. */
function drawOrEnd(): boolean {
  if (draw()) return true;
  noWords.value = true;
  if (isMulti.value) endMulti();
  else phase.value = 'result';
  return false;
}

function begin() {
  if (isMulti.value) {
    // The word is only drawn once the countdown is over, so nobody sees it early.
    phase.value = 'getready';
    getReady.start(GET_READY_SECONDS);
  } else if (drawOrEnd()) {
    phase.value = 'prep';
  }
}

function startMulti() {
  if (phase.value !== 'getready' || !drawOrEnd()) return;
  phase.value = 'play';
  countdown.start(state.value!.settings.multi.turnSeconds);
}

// Multi-word mode
const multi = computed(() => state.value!.settings.multi);
const canSkipNow = computed(() => canSkip(multi.value, tally.value.skips));
const tallyText = computed(() =>
  multi.value.skipLimit === null
    ? t('turn.tallyUnlimited', { n: fmt(tally.value.correct) })
    : t('turn.tallyLeft', {
      n: fmt(tally.value.correct),
      left: fmt(Math.max(0, multi.value.skipLimit - tally.value.skips)),
    }),
);

// Undo (multi-word mode). Each Correct/Skip that drew a new word is remembered so it can be taken
// back (the clock keeps running). Ending the turn from the time-up screen can be taken back too.
interface MultiSnap {
  word: string | null;
  correct: number;
  skips: number;
}
const history = ref<(MultiSnap & { drawn: string })[]>([]);
const multiEnd = ref<MultiSnap | null>(null);
const snap = (): MultiSnap => ({ word: word.value, ...tally.value });

function multiCorrect() {
  const before = snap();
  if (before.word) marks.value[before.word] = 'guessed';
  tally.value.correct++;
  cue('good');
  if (phase.value === 'timeup') return endMulti(before);
  if (!drawOrEnd()) return;
  history.value.push({ ...before, drawn: word.value! });
}
function multiSkip() {
  if (!canSkipNow.value) return;
  const before = snap();
  // A skip with no replacement word has no effect, so it is not counted or charged.
  if (!drawOrEnd()) return;
  if (before.word) marks.value[before.word] = 'skipped';
  tally.value.skips++;
  history.value.push({ ...before, drawn: word.value! });
  cue('skip');
}
function undoLast() {
  if (phase.value !== 'play') return;
  const last = history.value.pop();
  if (!last) return;
  // The word drawn by that tap goes back to the front of the deck and off the shown list.
  deck.value.unshift(last.drawn);
  const i = shown.value.lastIndexOf(last.drawn);
  if (i >= 0) shown.value.splice(i, 1);
  word.value = last.word;
  if (last.word) marks.value[last.word] = undefined;
  tally.value = { correct: last.correct, skips: last.skips };
}
function done() {
  endMulti(snap());
}
function undoEnd() {
  const before = multiEnd.value;
  if (!before) return;
  multiEnd.value = null;
  deltas.value = [];
  word.value = before.word;
  if (before.word) marks.value[before.word] = undefined;
  tally.value = { correct: before.correct, skips: before.skips };
  phase.value = 'timeup';
}
function endMulti(undoable: MultiSnap | null = null) {
  multiEnd.value = undoable;
  countdown.stop();
  const points = scoreMultiTurn(tileValue.value, tally.value, multi.value);
  deltas.value = points !== 0 ? [{ teamId: team.value!.id, points }] : [];
  phase.value = 'result';
}

// Single-word mode
const single = computed(() => state.value!.settings.single);
const rerollLabel = computed(() =>
  single.value.rerollPenalty > 0
    ? t('turn.reroll', { n: signed(-single.value.rerollPenalty) })
    : t('turn.rerollFree'),
);
const stealer = computed(() => stealTeam(team.value!.id, state.value!.teams.length, single.value));
/** What a correct steal is worth under the game's steal setting. */
const stealValue = computed(() => stealPoints(tileValue.value, single.value));
const stealerName = computed(() => (stealer.value === null ? '' : nameOf(stealer.value)));

/** What a hint costs on this tile under the game's hint setting. */
const hintPrice = computed(() => hintCostFor(tileValue.value, single.value));
const hintLabel = computed(() => {
  // Learning games hint with the translation, so the button says so.
  const prefix = game.content.kind === 'learning' ? 'turn.translationHint' : 'turn.hint';
  return hintPrice.value > 0
    ? t(prefix, { n: signed(-hintPrice.value) })
    : t(`${prefix}Free`);
});
/** The shown word's acting tip, if it has one (custom words never do). */
const hintText = computed(() =>
  word.value && tile.value ? hintFor(game.content, tile.value.categoryId, word.value, settings.language) : null,
);
function takeHint() {
  if (hintWord.value !== null || !hintText.value) return;
  hintWord.value = word.value;
  deltas.value.push(...hintDelta(team.value!.id, tileValue.value, single.value));
}

function reroll() {
  // Check first: `draw()` clears the current word when the deck is empty.
  if (rerolled.value || deck.value.length === 0) return;
  const before = word.value;
  if (!draw()) return;
  rerolled.value = true;
  originalWord.value = before;
  swappedWord.value = word.value;
  deltas.value.push(...rerollDelta(team.value!.id, single.value));
}
/** Changing back is offered after a swap, unless a hint was taken on the word shown (it would be lost). */
const canRevert = computed(
  () =>
    rerolled.value &&
    originalWord.value !== null &&
    single.value.allowRevert &&
    hintWord.value !== word.value,
);
/** Toggles between the original word and the one the swap brought in; the penalty is not refunded. */
function revertWord() {
  if (!canRevert.value || swappedWord.value === null) return;
  word.value = word.value === originalWord.value ? swappedWord.value : originalWord.value;
}
function startSingle() {
  phase.value = 'play';
  countdown.start(singleTimer(tile.value!.difficulty, single.value));
}
// Undo (single-word mode). Scores are only saved on "Continue", so a mistaken tap is reverted by
// restoring the phase, deltas and bonus from before it, and continuing the paused clock.
interface UndoSnap {
  phase: Phase;
  deltas: ScoreDelta[];
  bonus: number;
  outcome: WordOutcome | null;
}
/** One snapshot per tap that can be taken back, newest last. Empty when nothing can be undone. */
const undoStack = ref<UndoSnap[]>([]);
function rememberForUndo() {
  undoStack.value.push({
    phase: phase.value,
    deltas: deltas.value.map((d) => ({ ...d })),
    bonus: bonus.value,
    outcome: singleOutcome.value,
  });
}
function undo() {
  const snap = undoStack.value.pop();
  if (!snap) return;
  deltas.value = snap.deltas;
  bonus.value = snap.bonus;
  singleOutcome.value = snap.outcome;
  giveUpTap.reset();
  phase.value = snap.phase;
  if (snap.phase === 'play') countdown.resume();
}
function guessed() {
  cue('good');
  const score = scoreSingleSuccess(tileValue.value, countdown.elapsedSeconds(), single.value);
  rememberForUndo();
  countdown.pause();
  bonus.value = score.bonus;
  singleOutcome.value = 'guessed';
  deltas.value.push({ teamId: team.value!.id, points: score.total });
  phase.value = 'result';
}
function giveUp() {
  giveUpTap.tap(() => failSingle());
}
function failSingle(timeUp = false) {
  if (timeUp) {
    // Time that ran out cannot be given back, so only a deliberate give-up can be undone.
    undoStack.value = [];
    countdown.stop();
  } else {
    rememberForUndo();
    countdown.pause();
  }
  giveUpTap.reset();
  singleOutcome.value = 'failed';
  phase.value = stealer.value === null ? 'result' : 'steal';
}
function steal(right: boolean) {
  rememberForUndo();
  if (right && stealer.value !== null) {
    singleOutcome.value = 'stolen';
    deltas.value.push({ teamId: stealer.value, points: stealValue.value });
  }
  phase.value = 'result';
}

function onTimeEnd() {
  if (phase.value !== 'play') return;
  cue('end');
  if (isMulti.value) {
    if (multi.value.lastSecondBonus && word.value) phase.value = 'timeup';
    else endMulti();
  } else {
    failSingle(true);
  }
}

// Result
const resultLines = computed(() => {
  const totals = new Map<number, number>();
  for (const d of deltas.value) totals.set(d.teamId, (totals.get(d.teamId) ?? 0) + d.points);
  return [...totals].map(([teamId, points]) => ({ teamId, points }));
});
const skipCost = computed(() => tally.value.skips * (isMulti.value ? multi.value.skipPenalty : 0));
const rerollCost = computed(() =>
  rerolled.value && !isMulti.value ? single.value.rerollPenalty : 0,
);
const hintCost = computed(() =>
  hintWord.value !== null && !isMulti.value ? hintPrice.value : 0,
);

/** Extra lines under the points: fast-guess bonus and the penalties that applied. */
const breakdown = computed(() =>
  [
    { icon: 'bolt', color: 'primary', label: t('turn.fastBonus'), n: bonus.value },
    { icon: 'skip_next', color: 'primary', label: t('turn.skipsCost'), n: -skipCost.value },
    { icon: 'autorenew', color: 'primary', label: t('turn.rerollCost'), n: -rerollCost.value },
    { icon: 'lightbulb', color: 'primary', label: t(game.content.kind === 'learning' ? 'turn.translationCost' : 'turn.hintCost'), n: -hintCost.value },
  ]
    .filter((b) => b.n !== 0)
    .map((b) => ({ ...b, value: signed(b.n) })),
);

/** Where the word is now: the tile's difficulty, or the one it was moved to. */
function levelOf(w: string): Difficulty {
  return changes.value[w]?.change.now ?? tile.value?.difficulty ?? 1;
}
const isHidden = (w: string) => changes.value[w]?.change.now === null;
const moveTargets = (w: string) => DIFFICULTIES.filter((d) => d !== levelOf(w));
/** A word that was placed elsewhere earlier can go back to where the pack put it. */
function canRestore(w: string): boolean {
  if (!tile.value || placementIn(game.content, tile.value.categoryId, w) === 'native') {
    return false;
  }
  return changes.value[w]?.change.before !== 'native';
}
function statusOf(w: string): string {
  const c = changes.value[w];
  if (!c) return '';
  if (c.change.now === null) return t('turn.statusHidden');
  if (c.target === 'native') return t('turn.statusOriginal');
  return t('turn.statusMoved', { level: t(`turn.level${c.change.now}`) });
}

/** Applies a choice from the word's menu: hide, move, back to original, or undo (null). */
function choose(w: string, target: Target | null) {
  const t = tile.value;
  if (!t) return;
  // A new choice starts from the word as it was, so changes never pile up.
  const previous = changes.value[w];
  if (previous) revertPoolChange(previous.change);
  changes.value[w] = undefined;
  if (target !== null) {
    const change = changePoolWord(game.content, t.categoryId, t.difficulty, w, target);
    if (change) {
      changes.value[w] = { change, target };
      // Not shown again soon at its new difficulty, as it was just played.
      if (change.now !== null && change.now !== t.difficulty) {
        game.markTileSeen(t.categoryId, change.now, w);
      }
    }
  }
  emptiedMsg.value = getPool(game.content, t.categoryId, t.difficulty).length === 0;
}

/** Every word the turn showed with how it ended, in the order they were shown. */
function turnWords(): TurnWord[] {
  return shown.value.map((w) => ({
    word: w,
    outcome: isMulti.value
      ? (marks.value[w] ?? 'unanswered')
      : w === word.value
        ? (singleOutcome.value ?? 'unanswered')
        : 'rerolled',
    hinted: hintWord.value === w,
  }));
}

/** Scores the turn and goes on. From the leave dialog this is the fail: only costs so far count. */
function finish() {
  leave.allow();
  game.finish(deltas.value, turnWords());
  const status = state.value?.status;
  void router.replace(status === 'finished' ? '/results' : '/board');
}
</script>

<style scoped lang="scss">
.team-pill {
  display: inline-block;
  color: #fff;
  padding: 2px 16px;
  border-radius: 16px;
}

// Top of every phase: the playing team's pill and the tile (category and points) it plays.
.header {
  position: relative;
  padding: 12px 8px 10px;
  border-radius: 16px;
  background: rgba(128, 128, 128, 0.1);
  border-top: 5px solid var(--team);
}

.leave-btn,
.pause-btn {
  position: absolute;
  inset-block-start: 8px;
  inset-inline-start: 4px;
}

.pause-btn {
  inset-inline-start: auto;
  inset-inline-end: 4px;
}

.role-chip {
  margin-bottom: 8px;
  opacity: 0.8;
}

.words-list {
  // A long turn shows many words: the list scrolls instead of being cropped.
  max-height: 40vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.soft-card {
  flex-shrink: 0;
}

.acting-hint {
  max-width: 24rem;
  padding: 0.75rem 1rem;
  border-radius: 12px;
  background: rgba(128, 128, 128, 0.12);
}

.hint-text {
  max-width: 320px;
}

.getready-number {
  font-size: 7rem;
  line-height: 1;
}

.tile-chip {
  margin-top: 4px;
  opacity: 0.8;
}

.turn-actions {
  max-width: 320px;
  gap: 12px;

  .q-btn {
    min-height: 56px;
  }
}

.handoff-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96px;
  height: 96px;
  border-radius: 50%;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.25);
}

.word-card {
  width: 100%;
  padding: 28px 16px;
  border-radius: 20px;
  background: rgba(128, 128, 128, 0.1);
  border: 2px solid rgba(128, 128, 128, 0.25);
  overflow-wrap: anywhere;
}

@media (max-height: 500px) {
  .word-card {
    padding: 12px 16px;
  }
}
</style>
