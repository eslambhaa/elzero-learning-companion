'use client';
import { useRef, useState } from 'react';
import type { ReleaseComparison, ReleaseHistory } from '@elzero/shared';
import { comparison, history } from './actions';

type Locale = 'ar' | 'en';
const copy = {
  en: {
    open: 'Release history',
    title: 'Recorded release differences',
    close: 'Close',
    loading: 'Loading…',
    unavailable: 'Release history is unavailable.',
    signIn: 'Sign in to view release history.',
    refresh: 'History changed. Reload and choose again.',
    retry: 'Reload history',
    noCurrent: 'Nothing is published yet.',
    noPrior: 'There are no earlier releases.',
    current: 'Current release',
    prior: 'Earlier release',
    choose: 'Choose an earlier release',
    previous: 'Newer',
    next: 'Older',
    added: 'Added stages',
    removed: 'Removed stages',
    changed: 'Changed stages',
    none: 'No recorded structural differences.',
    note: 'These are observed differences in recorded structure. They do not establish equivalent content, rights, requirements or progress. Personalized progress impact is unavailable; viewing history does not change progress.',
    items: 'Item changes',
    moved: 'Moved',
    reordered: 'Order changed',
    kinds: 'Kind changed',
    addedItems: 'Added',
    removedItems: 'Removed',
    position: 'Position',
  },
  ar: {
    open: 'سجل الإصدارات',
    title: 'الفروق المسجلة بين الإصدارات',
    close: 'إغلاق',
    loading: 'جارٍ التحميل…',
    unavailable: 'سجل الإصدارات غير متاح.',
    signIn: 'سجّل الدخول لعرض سجل الإصدارات.',
    refresh: 'تغيّر السجل. أعد تحميله واختر مجددًا.',
    retry: 'إعادة تحميل السجل',
    noCurrent: 'لم يُنشر إصدار بعد.',
    noPrior: 'لا توجد إصدارات سابقة.',
    current: 'الإصدار الحالي',
    prior: 'الإصدار السابق',
    choose: 'اختر إصدارًا سابقًا',
    previous: 'الأحدث',
    next: 'الأقدم',
    added: 'مراحل مضافة',
    removed: 'مراحل محذوفة',
    changed: 'مراحل متغيرة',
    none: 'لا توجد فروق مسجلة في البنية.',
    note: 'هذه فروق مرصودة في البنية المسجلة، ولا تثبت تطابق المحتوى أو الحقوق أو المتطلبات أو التقدم. أثر التغيير على تقدمك غير متاح؛ عرض السجل لا يغيّر تقدمك.',
    items: 'تغييرات العناصر',
    moved: 'منقولة',
    reordered: 'تغيّر ترتيبها',
    kinds: 'تغيّر نوعها',
    addedItems: 'مضافة',
    removedItems: 'محذوفة',
    position: 'الترتيب',
  },
} as const;
export function ReleaseHistoryDialog({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [data, setData] = useState<ReleaseHistory | null>(null);
  const [result, setResult] = useState<ReleaseComparison | null>(null);
  const [error, setError] = useState<
    'unauthenticated' | 'stale' | 'unavailable' | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [selected, setSelected] = useState('');
  async function load(next: (string | null)[]) {
    setLoading(true);
    setError(null);
    setResult(null);
    setSelected('');
    const response = await history(next[next.length - 1] ?? null);
    if (response.ok) {
      setData(response.data);
      setCursors(next);
    } else {
      setData(null);
      setError(response.error);
    }
    setLoading(false);
  }
  async function select(id: string) {
    setSelected(id);
    setResult(null);
    setError(null);
    if (!id || !data?.current) return;
    setLoading(true);
    const response = await comparison(id, data.current.id);
    if (response.ok) setResult(response.data);
    else setError(response.error);
    setLoading(false);
  }
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
      new Date(value),
    );
  const title = (stage: { titleAr: string | null; titleEn: string | null }) =>
    locale === 'ar'
      ? (stage.titleAr ?? stage.titleEn)
      : (stage.titleEn ?? stage.titleAr);
  const empty =
    result &&
    !result.stages.added.length &&
    !result.stages.removed.length &&
    !result.stages.changed.length &&
    Object.values(result.items).every((n) => n === 0);
  return (
    <>
      <button
        ref={opener}
        className="roadmap-preview-button"
        onClick={() => {
          dialog.current?.showModal();
          void load([null]);
        }}
      >
        {t.open}
      </button>
      <dialog
        ref={dialog}
        className="roadmap-dialog history-dialog"
        aria-labelledby="release-history-title"
        onClose={() => opener.current?.focus()}
      >
        <h2 id="release-history-title">{t.title}</h2>
        <p>{t.note}</p>
        {loading && <p role="status">{t.loading}</p>}
        {error && (
          <div role="alert">
            <p>
              {
                t[
                  error === 'unauthenticated'
                    ? 'signIn'
                    : error === 'stale'
                      ? 'refresh'
                      : 'unavailable'
                ]
              }
            </p>
            {error === 'unauthenticated' ? (
              <a href="/login?next=/dashboard">{t.signIn}</a>
            ) : (
              <button onClick={() => void load([null])}>{t.retry}</button>
            )}
          </div>
        )}
        {data && (
          <>
            {data.current ? (
              <p>
                <strong>{t.current}:</strong> {data.current.label} ·{' '}
                {date(data.current.publishedAt)}
              </p>
            ) : (
              <p>{t.noCurrent}</p>
            )}
            {!data.prior.length && cursors.length === 1 && <p>{t.noPrior}</p>}
            {data.prior.length > 0 && (
              <>
                <label htmlFor="prior-release">{t.choose}</label>
                <select
                  id="prior-release"
                  value={selected}
                  disabled={!data.current || loading}
                  onChange={(event) => void select(event.target.value)}
                >
                  <option value="">{t.choose}</option>
                  {data.prior.map((release) => (
                    <option key={release.id} value={release.id}>
                      {release.label} · {date(release.publishedAt)}
                    </option>
                  ))}
                </select>
              </>
            )}
            <div className="history-pages">
              {cursors.length > 1 && (
                <button
                  disabled={loading}
                  onClick={() => void load(cursors.slice(0, -1))}
                >
                  {t.previous}
                </button>
              )}
              {data.nextCursor !== null && (
                <button
                  disabled={loading}
                  onClick={() => void load([...cursors, data.nextCursor])}
                >
                  {t.next}
                </button>
              )}
            </div>
          </>
        )}
        {result && (
          <section>
            <p>
              <strong>{t.prior}:</strong> {result.prior.label} ·{' '}
              {date(result.prior.publishedAt)}
            </p>
            <p>
              <strong>{t.current}:</strong> {result.current.label} ·{' '}
              {date(result.current.publishedAt)}
            </p>
            {empty ? (
              <p>{t.none}</p>
            ) : (
              <>
                {(['added', 'removed'] as const).map((key) => (
                  <div key={key}>
                    <h3>{t[key]}</h3>
                    {result.stages[key].length ? (
                      <ul>
                        {result.stages[key].map((stage) => (
                          <li key={stage.key}>
                            {title(stage)} · {t.position} {stage.position}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>0</p>
                    )}
                  </div>
                ))}
                <h3>{t.changed}</h3>
                {result.stages.changed.length ? (
                  <ul>
                    {result.stages.changed.map(({ before, after }) => (
                      <li key={after.key}>
                        {title(before)} ({before.position}) → {title(after)} (
                        {after.position})
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>0</p>
                )}
                <h3>{t.items}</h3>
                <ul>
                  <li>
                    {t.addedItems}: {result.items.added}
                  </li>
                  <li>
                    {t.removedItems}: {result.items.removed}
                  </li>
                  <li>
                    {t.moved}: {result.items.moved}
                  </li>
                  <li>
                    {t.reordered}: {result.items.reordered}
                  </li>
                  <li>
                    {t.kinds}: {result.items.kindChanged}
                  </li>
                </ul>
              </>
            )}
          </section>
        )}
        <button onClick={() => dialog.current?.close()}>{t.close}</button>
      </dialog>
    </>
  );
}
