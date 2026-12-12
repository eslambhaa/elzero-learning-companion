import postgres from 'postgres';
import { connectionErrorMessage } from './cli-errors.js';
import {
  buildExpected,
  formatResults,
  runChecks,
  type Query,
} from './verify-staging.js';

// Read-only check of a hosted database (docs/deploy.md, Step 7). Uses the
// owner connection, inside a read-only transaction; it never writes.
const variable = 'VERIFY_DATABASE_URL';
const url = process.env[variable];
if (!url) {
  console.error(
    `${variable} is required: the owner (postgres) session pooler URL of the project to check.`,
  );
  process.exit(2);
}

// The URL holds the owner password: every step that can fail runs inside the
// try, and the catch prints only text that cannot contain the URL.
let sql: postgres.Sql | undefined;
try {
  sql = postgres(url, {
    max: 1,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: 'elzero-verify-staging' },
  });
  console.log('Building the expected state from the migrations...');
  const expected = await buildExpected();
  const results = await sql.begin('read only', (tx) => {
    const query: Query = async (text, params = []) => [
      ...(await tx.unsafe(text, params as postgres.ParameterOrJSON<never>[])),
    ];
    return runChecks(query, expected);
  });
  console.log(formatResults(results));
  process.exitCode = results.some((r) => r.status === 'FAIL') ? 1 : 0;
} catch (error) {
  console.error(
    `Could not run the checks: ${connectionErrorMessage(error, variable, url)}`,
  );
  process.exitCode = 1;
} finally {
  await sql?.end().catch(() => {});
}
