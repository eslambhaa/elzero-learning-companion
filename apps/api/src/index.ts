import { createApp } from './app.js';
import { authConfigFromSupabaseUrl } from './auth.js';

const auth = authConfigFromSupabaseUrl(process.env.SUPABASE_URL);
const app = createApp({ auth });
if (!auth) {
  app.log.warn(
    'SUPABASE_URL is missing or invalid; protected routes will return 401.',
  );
}
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}
try {
  await app.listen({ port, host: process.env.HOST ?? '127.0.0.1' });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
