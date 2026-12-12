import postgres from 'postgres';
import {
  buildExpected,
  formatResults,
  runChecks,
  type Query,
} from './verify-staging.js';

// Read-only check of a hosted database (docs/deploy.md, Step 7). Uses the
// owner connection, inside a read-only transaction; it never writes.
const url = process.env.VERIFY_DATABASE_URL;
if (!url) {
  console.error(
    'VERIFY_DATABASE_URL is required: the owner (postgres) session pooler URL of the project to check.',
  );
  process.exit(2);
}

console.log('Building the expected state from the migrations...');
const expected = await buildExpected();

const sql = postgres(url, {
  max: 1,
  prepare: false,
  onnotice: () => {},
  connection: { application_name: 'elzero-verify-staging' },
});
try {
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
    `Could not run the checks: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await sql.end();
}
