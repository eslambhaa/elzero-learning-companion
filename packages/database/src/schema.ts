import { pgSchema, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

// Managed by Supabase Auth; declared only so profiles can reference it.
const authUsers = pgSchema('auth').table('users', {
  id: uuid('id').primaryKey(),
});

export const profiles = pgTable('profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
