import { content } from '../content';
import { PageContent, pageMetadata } from '../page-content';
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
    <PageContent page="login">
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
            <button className="button" type="submit">
              {label}
            </button>
          </form>
        ))}
      </div>
    </PageContent>
  );
}
