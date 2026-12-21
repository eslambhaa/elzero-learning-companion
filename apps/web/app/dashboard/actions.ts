'use server';
import { notificationSwitches, type NotificationSwitch } from '@elzero/shared';
import {
  getNotifications,
  getReleaseComparison,
  getReleaseHistory,
  markAllNotificationsRead,
  markNotificationRead,
  probeApi,
  setNotificationPreference,
} from '../api-client';
import { getSignedIn } from '../supabase-server';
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

// The waking panel (#179) asks whether the API answers /health yet. It takes
// no input and sends no session to the API. Only a signed-in learner gets a
// probe (others get 'signedOut' without one, so the panel can hand over to
// the page's own signed-out view), and this server instance shares one
// probe in flight and its answer for 2 s, so a burst of callers makes one
// call to the API. 2 s is the panel's shortest wait, so a learner's next
// probe never just gets its own last answer back.
type WakeAnswer = Awaited<ReturnType<typeof probeApi>>;
const wakeShareMs = 2000;
let wakeInFlight: Promise<WakeAnswer> | null = null;
let wakeLast: { answer: WakeAnswer; at: number } | null = null;

function sharedProbe(): Promise<WakeAnswer> {
  if (wakeLast && Date.now() - wakeLast.at < wakeShareMs)
    return Promise.resolve(wakeLast.answer);
  wakeInFlight ??= probeApi()
    .catch((): WakeAnswer => 'down')
    .then((answer) => {
      wakeLast = { answer, at: Date.now() };
      wakeInFlight = null;
      return answer;
    });
  return wakeInFlight;
}

export async function wakeApiAction() {
  if (!(await getSignedIn())) return 'signedOut' as const;
  return sharedProbe();
}
