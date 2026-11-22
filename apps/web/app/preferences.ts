export type Locale = 'en' | 'ar';
export type Theme = 'light' | 'dark';
export type Motion = 'system' | 'reduce';

export function resolveLocale(value?: string): Locale {
  return value === 'ar' ? 'ar' : 'en';
}
export function resolveTheme(value?: string): Theme {
  return value === 'dark' ? 'dark' : 'light';
}
export function resolveMotion(value?: string): Motion {
  return value === 'reduce' ? 'reduce' : 'system';
}
