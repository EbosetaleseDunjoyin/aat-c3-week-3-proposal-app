export const THEMES = { light: 'Light', dark: 'Dark', system: 'Same as computer' } as const;
export type Theme = keyof typeof THEMES;
const KEY = 'koya-theme'; // applyTheme() repeats this name, because it cannot use anything outside itself

export const savedTheme = () => (localStorage.getItem(KEY) as Theme | null) ?? 'system';
export const saveTheme = (theme: Theme) => localStorage.setItem(KEY, theme);

/** Also runs as text inside the page, before anything is drawn, so the page never flashes white. The client's proposal stays white, like its PDF. */
export function applyTheme() {
  const theme = location.pathname.startsWith('/p/') ? 'light' : localStorage.getItem('koya-theme');
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}
