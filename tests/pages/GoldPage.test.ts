// @vitest-environment happy-dom
import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/i18n';
import GoldPage from '@/pages/GoldPage.vue';
import { GOLD_ID } from '@/services/customData';
import { builtinWords, GOLD_LEVEL } from '@/services/words';
import { useCustomStore } from '@/stores/custom';
import { useSettingsStore } from '@/stores/settings';
import { playAllTiles, startGame } from '../helpers/game';
import { hasButton, mountPage, press } from '../helpers/mountPage';
import { stubLocalStorage } from '../helpers/storage';
import { normalContent } from '@/game/content';

vi.mock('@/services/feedback', () => ({ cue: vi.fn(), timerCue: () => null }));

const en = messages.en;

/** Opens the gold page for a game whose normal play is over, with a fixed deck. */
async function openGold(options: { deck?: string[]; played?: boolean } = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useSettingsStore().language = 'en';
  const game = startGame();
  if (options.played !== false) playAllTiles(game);
  vi.spyOn(game, 'goldDeck').mockReturnValue(options.deck ?? ['rocket', 'volcano']);
  const mounted = await mountPage('/gold', GoldPage, pinia);
  return { ...mounted, game };
}

describe('GoldPage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubLocalStorage();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('hides the word until the actor taps Show the word', async () => {
    const { wrapper } = await openGold();
    expect(wrapper.text()).not.toContain('rocket');
    await press(wrapper, en.turn.showWord);
    expect(wrapper.text()).toContain('rocket');
    expect(wrapper.text()).toContain(en.turn.start);
  });

  it('marks the shown word as seen', async () => {
    const { wrapper } = await openGold();
    await press(wrapper, en.turn.showWord);
    await flushPromises();
    const saved = JSON.parse(localStorage.getItem('pantomime:history')!) as {
      data: Record<string, Record<string, string[]>>;
    };
    expect(saved.data.en!.gold).toEqual(['rocket']);
  });

  it('scores a guessed word, shows the result, and continues to the next team', async () => {
    const { wrapper, game, router } = await openGold();
    const team = game.state!.goldQueue[0]!;
    const before = game.state!.teams[team]!.score;
    await press(wrapper, en.turn.showWord);
    await press(wrapper, en.turn.start);
    await press(wrapper, en.turn.guessed);
    expect(game.state!.teams[team]!.score).toBe(before + game.state!.settings.gold.bonus);
    expect(wrapper.text()).toContain('rocket');
    await press(wrapper, en.turn.next);
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/board');
  });

  /** Taps a button whose label is `text`; the icon name is part of the button's text. */
  async function tap(wrapper: Awaited<ReturnType<typeof openGold>>['wrapper'], text: string) {
    const button = wrapper.findAll('button').find((b) => b.text().endsWith(text));
    if (!button) throw new Error(`No button "${text}". Page shows: ${wrapper.text()}`);
    await button.trigger('click');
  }
  async function reachResult(wrapper: Awaited<ReturnType<typeof openGold>>['wrapper']) {
    await press(wrapper, en.turn.showWord);
    await press(wrapper, en.turn.start);
    await press(wrapper, en.turn.guessed);
  }

  it('hides a built-in word from the gold result screen, and can undo it', async () => {
    const word = builtinWords(normalContent('en'), GOLD_ID, GOLD_LEVEL)[0]!;
    const { wrapper } = await openGold({ deck: [word] });
    const custom = useCustomStore();
    await reachResult(wrapper);
    await tap(wrapper, en.turn.hideWord);
    expect(custom.hiddenOf('en', GOLD_ID)).toEqual([word]);
    expect(wrapper.text()).toContain(en.turn.statusHidden);
    await tap(wrapper, en.turn.undoChange);
    expect(custom.hiddenOf('en', GOLD_ID)).toEqual([]);
  });

  it('hiding a custom gold word removes it, and undo adds it back', async () => {
    const { wrapper } = await openGold({ deck: ['zzcustom'] });
    const custom = useCustomStore();
    custom.addWord('en', GOLD_ID, GOLD_LEVEL, 'zzcustom');
    await reachResult(wrapper);
    await tap(wrapper, en.turn.hideWord);
    expect(custom.wordsOf('en', GOLD_ID, GOLD_LEVEL)).toEqual([]);
    await tap(wrapper, en.turn.undoChange);
    expect(custom.wordsOf('en', GOLD_ID, GOLD_LEVEL)).toEqual(['zzcustom']);
  });

  it('shows the bonus on the result screen after a success', async () => {
    const { wrapper, game } = await openGold();
    await reachResult(wrapper);
    const bonus = game.state!.settings.gold.bonus;
    expect(wrapper.find('.line-row').text()).toContain(`+${bonus}`);
    expect(wrapper.text()).toContain(en.gold.result.success);
  });

  it('shows the penalty on the result screen after a failure', async () => {
    const { wrapper, game } = await openGold();
    await press(wrapper, en.turn.showWord);
    await press(wrapper, en.turn.start);
    await press(wrapper, en.turn.giveUp);
    await press(wrapper, en.turn.giveUpConfirm);
    const penalty = game.state!.settings.gold.penalty;
    expect(wrapper.find('.line-row').text()).toMatch(new RegExp(`[-−]${penalty}`));
    expect(wrapper.text()).toContain(en.gold.result.failure);
  });

  it('charges the penalty when the team gives up, after a second tap', async () => {
    const { wrapper, game } = await openGold();
    const team = game.state!.goldQueue[0]!;
    const before = game.state!.teams[team]!.score;
    await press(wrapper, en.turn.showWord);
    await press(wrapper, en.turn.start);
    await press(wrapper, en.turn.giveUp);
    expect(game.state!.teams[team]!.score).toBe(before);
    await press(wrapper, en.turn.giveUpConfirm);
    expect(game.state!.teams[team]!.score).toBe(before - game.state!.settings.gold.penalty);
  });

  it('counts as failed when time runs out', async () => {
    const { wrapper, game } = await openGold();
    const team = game.state!.goldQueue[0]!;
    const before = game.state!.teams[team]!.score;
    await press(wrapper, en.turn.showWord);
    await press(wrapper, en.turn.start);
    await vi.advanceTimersByTimeAsync(game.state!.settings.gold.timerSeconds * 1000 + 500);
    expect(game.state!.teams[team]!.score).toBe(before - game.state!.settings.gold.penalty);
    expect(hasButton(wrapper, en.turn.next)).toBe(true);
  });

  it('goes to the results after the last attempt', async () => {
    const { wrapper, game, router } = await openGold();
    // Resolve every attempt but the last one directly, then play the last on the page.
    while (game.state!.goldQueue.length > 1) game.declineGold();
    await press(wrapper, en.turn.showWord);
    await press(wrapper, en.turn.start);
    await press(wrapper, en.turn.guessed);
    expect(game.state!.status).toBe('finished');
    await press(wrapper, en.turn.next);
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/results');
  });

  it('asks before leaving mid-attempt and keeps the game at the gold round', async () => {
    const { wrapper, game, router } = await openGold();
    await press(wrapper, en.turn.showWord);
    await wrapper.find(`[aria-label="${en.leave.button}"]`).trigger('click');
    await flushPromises();
    expect(document.body.textContent).toContain(en.leave.goldTitle);
    expect(game.state!.status).toBe('gold');
    expect(router.currentRoute.value.path).toBe('/gold');
  });

  /** Clicks a button of the leave dialog, which is rendered outside the page. */
  async function pressInDialog(text: string) {
    const button = [...document.body.querySelectorAll<HTMLElement>('.q-dialog button')].find(
      (b) => b.textContent?.trim() === text,
    );
    if (!button) throw new Error(`No dialog button "${text}". Shows: ${document.body.textContent}`);
    button.click();
    await flushPromises();
  }

  it('counts the attempt as failed when it is left after the word was shown', async () => {
    const { wrapper, game, router } = await openGold();
    const team = game.state!.goldQueue[0]!;
    const before = game.state!.teams[team]!.score;
    await press(wrapper, en.turn.showWord);
    expect(game.pending).toEqual({ kind: 'gold' });
    await wrapper.find(`[aria-label="${en.leave.button}"]`).trigger('click');
    await flushPromises();
    await pressInDialog(en.leave.fail);
    expect(game.state!.teams[team]!.score).toBe(before - game.state!.settings.gold.penalty);
    expect(game.pending).toBeNull();
    expect(router.currentRoute.value.path).not.toBe('/gold');
  });

  it('lets the team try again later without counting the attempt', async () => {
    const { wrapper, game, router } = await openGold();
    const queue = [...game.state!.goldQueue];
    await press(wrapper, en.turn.showWord);
    await wrapper.find(`[aria-label="${en.leave.button}"]`).trigger('click');
    await flushPromises();
    await pressInDialog(en.leave.goldLater);
    expect(game.state!.goldQueue).toEqual(queue);
    expect(game.pending).toBeNull();
    expect(router.currentRoute.value.path).toBe('/board');
  });

  it('sends an attempt interrupted by a reload to the board to be decided', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    useSettingsStore().language = 'en';
    const game = startGame();
    playAllTiles(game);
    game.beginGold();
    const { router } = await mountPage('/gold', GoldPage, pinia);
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/board');
  });

  it('goes back to the board without a gold word to show', async () => {
    const { router } = await openGold({ deck: [] });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/board');
  });

  it('redirects away when the game is not in the gold round', async () => {
    const { router } = await openGold({ played: false });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/');
  });
});
