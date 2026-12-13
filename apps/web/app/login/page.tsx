import Image from 'next/image';
import Link from 'next/link';
import { content } from '../content';
import { CourseIcon } from '../course-icon';
import { localPasswordSignInEnabled } from '../local-auth';
import { pageMetadata } from '../page-content';
import { safeNextPath } from '../redirect';
import { getPreferences } from '../server-preferences';

const errors = {
  cancelled: 'loginCancelled',
  credentials: 'loginCredentials',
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
                <Image
                  src={`/design/${provider}.svg`}
                  width={20}
                  height={20}
                  alt=""
                  aria-hidden="true"
                />
                {label}
              </button>
            </form>
          ))}
        </div>
        {localPasswordSignInEnabled() && (
          <form
            className="local-sign-in"
            method="post"
            action="/auth/password"
            aria-labelledby="local-sign-in-title"
            aria-describedby="local-sign-in-hint"
          >
            <h2 id="local-sign-in-title">{t.localSignIn}</h2>
            <p id="local-sign-in-hint" className="hint">
              {t.localSignInHint}
            </p>
            <input type="hidden" name="next" value={nextPath} />
            <div className="field">
              <label htmlFor="local-email">{t.emailLabel}</label>
              <input
                id="local-email"
                name="email"
                type="email"
                autoComplete="username"
                dir="ltr"
                required
                aria-invalid={error === 'credentials' || undefined}
              />
            </div>
            <div className="field">
              <label htmlFor="local-password">{t.passwordLabel}</label>
              <input
                id="local-password"
                name="password"
                type="password"
                autoComplete="current-password"
                dir="ltr"
                required
                aria-invalid={error === 'credentials' || undefined}
              />
            </div>
            <button className="provider-button" type="submit">
              {t.signIn}
            </button>
          </form>
        )}
        <div className="login-divider">
          <span>{locale === 'ar' ? 'أو استكشف أولًا' : 'Or explore first'}</span>
        </div>
        <p className="login-guest">
          <Link href="/#courses">
            <span
              className="design-icon design-icon-browse"
              aria-hidden="true"
            />
            {locale === 'ar'
              ? 'استعرض ملخص الكورسات'
              : 'Explore the course preview'}
          </Link>
        </p>
        <div className="privacy-note">
          <span className="privacy-icon">
            <img
              src="/design/login-privacy.svg"
              alt=""
              width="18"
              height="18"
            />
          </span>
          <div>
            <strong className="privacy-title">
              {locale === 'ar' ? 'تفضيلات خاصة' : 'Private preferences'}
            </strong>
            <p className="privacy-description">
              {locale === 'ar'
                ? 'تفضيلات حسابك خاصة بك.'
                : 'Your account preferences are private.'}
            </p>
          </div>
        </div>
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
                <CourseIcon name={name} showcase />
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
                <img
                  src={`/design/login-benefit${index + 1}.svg`}
                  alt=""
                  width="18"
                  height="18"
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
