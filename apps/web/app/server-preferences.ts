import { cookies } from 'next/headers';
import { resolveLocale, resolveTheme } from './preferences';
export async function getPreferences() {
  const store = await cookies();
  return {
    locale: resolveLocale(store.get('elzero-locale')?.value),
    theme: resolveTheme(store.get('elzero-theme')?.value),
  };
}
