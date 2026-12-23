// Prints the web app's browser-visible settings for the LOCAL stack as
// NAME=value lines, for `>> "$GITHUB_ENV"` in the e2e workflow: `next build`
// inlines NEXT_PUBLIC_* values, so they must be set before the build. Only
// the publishable key is printed (public by design), never a secret key.
import { localStack } from '../../scripts/local/lib.mjs';

const stack = localStack();
console.log(
  [
    'NEXT_PUBLIC_API_URL=http://127.0.0.1:3001',
    `NEXT_PUBLIC_SUPABASE_URL=${stack.apiUrl}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${stack.publicApiKey}`,
  ].join('\n'),
);
