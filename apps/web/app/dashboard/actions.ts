'use server';
import { notificationSwitches, type NotificationSwitch } from '@elzero/shared';
import {
  getNotifications,
  getReleaseComparison,
  getReleaseHistory,
  markAllNotificationsRead,
  markNotificationRead,
  setNotificationPreference,
} from '../api-client';
export async function history(before: string | null) {
  return getReleaseHistory(before);
}
export async function comparison(prior: string, current: string) {
  return getReleaseComparison(prior, current);
}

// Notifications card (#38, 38b). The API decides the learner from the session
// token; these forward only the learner's choice: one switch and its value,
// or one notice id.
const noticeIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isSwitch = (value: unknown): value is NotificationSwitch =>
  typeof value === 'string' &&
  (notificationSwitches as readonly string[]).includes(value);

export async function loadNotificationsAction() {
  return getNotifications();
}
export async function setNotificationSwitchAction(
  name: unknown,
  value: unknown,
  ...extra: unknown[]
) {
  if (extra.length > 0 || !isSwitch(name) || typeof value !== 'boolean')
    return { ok: false as const, error: 'invalid_request' as const };
  return setNotificationPreference({ [name]: value });
}
export async function markNotificationReadAction(id: unknown) {
  if (typeof id !== 'string' || !noticeIdPattern.test(id))
    return { ok: false as const, error: 'not_found' as const };
  return markNotificationRead(id);
}
export async function markAllNotificationsReadAction() {
  return markAllNotificationsRead();
}
