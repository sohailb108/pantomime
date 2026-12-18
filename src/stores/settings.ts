import { defineStore } from 'pinia';
import { ref } from 'vue';
import { DEFAULT_LANGUAGE } from '@/config/app';
import { DEFAULT_PALETTE, getPalette } from '@/config/palettes';
import { languages } from '@/i18n/languages';
import { saveFailed } from '@/services/storage';

const KEY = 'pantomime:settings';

interface Persisted {
  language: string;
  dark: boolean;
  sound: boolean;
  vibration: boolean;
  palette: string;
}

/** The saved settings; a value of the wrong type, or a language the app no longer has, is left out. */
function load(): { [K in keyof Persisted]?: Persisted[K] | undefined } {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
  return {
    language: isLanguage(r.language) ? r.language : undefined,
    dark: bool(r.dark),
    sound: bool(r.sound),
    vibration: bool(r.vibration),
    palette: typeof r.palette === 'string' ? r.palette : undefined,
  };
}

function isLanguage(code: unknown): code is string {
  return languages.some((l) => l.code === code);
}

export const useSettingsStore = defineStore('settings', () => {
  const saved = load();
  const language = ref(saved.language ?? DEFAULT_LANGUAGE);
  const dark = ref(saved.dark ?? false);
  const sound = ref(saved.sound ?? true);
  const vibration = ref(saved.vibration ?? true);
  const palette = ref(getPalette(saved.palette ?? DEFAULT_PALETTE).id);

  function persist() {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          language: language.value,
          dark: dark.value,
          sound: sound.value,
          vibration: vibration.value,
          palette: palette.value,
        }),
      );
    } catch {
      // Storage full or blocked (private mode): the setting still applies for this session.
      saveFailed.value = true;
    }
  }

  function setLanguage(code: string) {
    if (!isLanguage(code)) return;
    language.value = code;
    persist();
  }

  function setDark(value: boolean) {
    dark.value = value;
    persist();
  }

  function setSound(value: boolean) {
    sound.value = value;
    persist();
  }

  function setVibration(value: boolean) {
    vibration.value = value;
    persist();
  }

  function setPalette(id: string) {
    palette.value = getPalette(id).id;
    persist();
  }

  return {
    language,
    dark,
    sound,
    vibration,
    palette,
    setLanguage,
    setDark,
    setSound,
    setVibration,
    setPalette,
  };
});
