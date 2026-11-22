import Link from 'next/link';
import { content } from '../content';
import { CourseIcon } from '../course-icon';
import { PublicIcon } from '../public-icon';
import { pageMetadata } from '../page-content';
import { safeNextPath } from '../redirect';
import { getPreferences } from '../server-preferences';

const errors = {
  cancelled: 'loginCancelled',
  failed: 'loginFailed',
  unavailable: 'loginUnavailable',
} as const;

export async function generateMetadata() {
  return pageMetadata('login');
}
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string | string[];
    error?: string | string[];
  }>;
}) {
  const { next, error } = await searchParams;
  const { locale } = await getPreferences();
  const t = content[locale];
  const nextPath = safeNextPath(typeof next === 'string' ? next : null);
  // Unknown error values map to the generic failure; raw text is never shown.
  const key =
    typeof error === 'string' && Object.hasOwn(errors, error)
      ? errors[error as keyof typeof errors]
      : 'loginFailed';
  const message = error === undefined ? null : t[key];
  return (
    <div className="login-card">
      <section className="login-form">
        <span className="login-badge">
          {locale === 'ar'
            ? 'منصة مستقلة وغير رسمية'
            : 'Independent and unofficial'}
        </span>
        <h1>{t.login}</h1>
        <p>{t.loginDescription}</p>
        {message && (
          <div className="alert" role="alert">
            {message}
          </div>
        )}
        <div className="sign-in-options">
          {(
            [
              ['google', t.continueGoogle],
              ['github', t.continueGithub],
            ] as const
          ).map(([provider, label]) => (
            <form key={provider} method="post" action="/auth/sign-in">
              <input type="hidden" name="provider" value={provider} />
              <input type="hidden" name="next" value={nextPath} />
              <button className="provider-button" type="submit">
                {provider === 'google' ? (
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.5z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.2 10.2 0 0 0 12 22z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M6.28 13.74a6.12 6.12 0 0 1 0-3.48V7.62H2.87a10.2 10.2 0 0 0 0 8.76l3.41-2.64z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2A10.2 10.2 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05z"
                    />
                  </svg>
                ) : (
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M12 2.5a9.5 9.5 0 0 0-3 18.51c.48.09.65-.21.65-.46v-1.6c-2.65.58-3.21-1.12-3.21-1.12-.43-1.1-1.06-1.39-1.06-1.39-.86-.59.07-.58.07-.58.95.07 1.46.98 1.46.98.85 1.45 2.22 1.03 2.76.79.09-.61.33-1.03.6-1.27-2.12-.24-4.35-1.06-4.35-4.72 0-1.04.37-1.9.98-2.56-.1-.24-.43-1.21.09-2.53 0 0 .8-.26 2.62.98a9.1 9.1 0 0 1 4.78 0c1.82-1.24 2.62-.98 2.62-.98.52 1.32.19 2.29.09 2.53.61.66.98 1.52.98 2.56 0 3.67-2.23 4.48-4.36 4.71.34.3.65.88.65 1.78v2.64c0 .26.17.56.66.46A9.5 9.5 0 0 0 12 2.5z" />
                  </svg>
                )}{' '}
                {label}
              </button>
            </form>
          ))}
        </div>
        <div className="login-divider">
          <span>{locale === 'ar' ? 'أو استكشف أولًا' : 'Or explore first'}</span>
        </div>
        <p className="login-guest">
          <Link href="/#courses">
            {locale === 'ar'
              ? 'استعرض ملخص الكورسات'
              : 'Explore the course preview'}
          </Link>
        </p>
        <p className="privacy-note">
          <span className="privacy-icon">
            <PublicIcon name="shield" />
          </span>
          {locale === 'ar'
            ? 'تفضيلات حسابك خاصة بك.'
            : 'Your account preferences are private.'}
        </p>
      </section>
      <aside className="login-showcase">
        <span className="showcase-badge">Front-End</span>
        <h2>
          {locale === 'ar'
            ? 'ابدأ التعلم بخطة واضحة'
            : 'Start learning with a clear plan'}
        </h2>
        <p className="showcase-description">
          {locale === 'ar'
            ? 'استعرض كورسات المسار واضبط أهدافًا تناسب وقتك.'
            : 'Explore the roadmap courses and set goals that fit your time.'}
        </p>
        <div className="course-pills">
          {['HTML', 'CSS', 'JavaScript', 'Reactjs'].map((name) => (
            <bdi key={name}>
              <span className="pill-dot" data-course={name}>
                <CourseIcon name={name} />
              </span>
              {name}
            </bdi>
          ))}
        </div>
        <ul>
          {(locale === 'ar'
            ? [
                ['معاينة المسار', 'تعرّف على ترتيب الكورسات من المصدر.'],
                ['أهداف يومية منفصلة', 'اختر وقتًا وعدد مهام يناسبان يومك.'],
                ['تفضيلات خاصة', 'احفظ إعداداتك في حسابك.'],
              ]
            : [
                ['Course preview', 'Explore the course order from the source.'],
                [
                  'Separate daily goals',
                  'Choose time and task goals for your day.',
                ],
                ['Private preferences', 'Save your settings to your account.'],
              ]
          ).map(([title, description], index) => (
            <li key={title}>
              <span className="showcase-icon">
                <PublicIcon
                  name={(['book', 'target', 'lock'] as const)[index]}
                />
              </span>
              <div>
                <strong>{title}</strong>
                <small>{description}</small>
              </div>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
