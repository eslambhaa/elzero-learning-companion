import { fileURLToPath } from 'node:url';

// Resolves the same folder from both src and dist.
export const migrationsFolder = fileURLToPath(
  new URL('../migrations', import.meta.url),
);
