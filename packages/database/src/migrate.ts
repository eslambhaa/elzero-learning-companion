import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { connectionErrorMessage } from './cli-errors.js';
import { migrationsFolder } from './migrations.js';

// Uses the owner connection; the API's DATABASE_URL cannot run migrations.
const variable = 'MIGRATION_DATABASE_URL';
const url = process.env[variable];
if (!url) {
  console.error(`${variable} is required to apply migrations.`);
  process.exit(1);
}
// The URL holds the owner password, so an error prints only text that cannot
// contain it (an uncaught URL parse error would print the whole URL).
let client: postgres.Sql | undefined;
try {
  client = postgres(url, { max: 1 });
  await migrate(drizzle(client), { migrationsFolder });
  console.log('Migrations applied.');
} catch (error) {
  console.error(
    `Migrations failed: ${connectionErrorMessage(error, variable, url)}`,
  );
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
