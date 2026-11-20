import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

// The caller owns the connection and must close it during shutdown.
export function createDatabase(connectionString: string) {
  const client = postgres(connectionString);
  return { db: drizzle(client), close: () => client.end() };
}
