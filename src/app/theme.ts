import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemePreference = 'system' | 'light' | 'dark';

interface ThemeState {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
}

export const THEME_STORAGE_KEY = 'fairsplit-theme';

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      preference: 'system',
      setPreference: (preference) => {
        set({ preference });
      },
    }),
    { name: THEME_STORAGE_KEY },
  ),
);

const darkQuery = '(prefers-color-scheme: dark)';

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') return preference;
  return window.matchMedia(darkQuery).matches ? 'dark' : 'light';
}

function apply(preference: ThemePreference): void {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', resolved === 'dark' ? '#0a1020' : '#f2f5f4');
}

/** Keep <html class="dark"> in sync with the stored preference and the OS setting. Call once at startup. */
export function initThemeSync(): () => void {
  apply(useThemeStore.getState().preference);
  const unsubscribe = useThemeStore.subscribe((state) => {
    apply(state.preference);
  });
  const mql = window.matchMedia(darkQuery);
  const onSystemChange = () => {
    apply(useThemeStore.getState().preference);
  };
  mql.addEventListener('change', onSystemChange);
  return () => {
    unsubscribe();
    mql.removeEventListener('change', onSystemChange);
  };
}
