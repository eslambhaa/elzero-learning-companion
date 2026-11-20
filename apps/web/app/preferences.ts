export type Locale = 'en' | 'ar';
export type Theme = 'light' | 'dark';

export function resolveLocale(value?: string): Locale {
  return value === 'ar' ? 'ar' : 'en';
}
export function resolveTheme(value?: string): Theme {
  return value === 'dark' ? 'dark' : 'light';
}
