import { sql } from 'drizzle-orm';
import type { Database, UserTransaction } from './index.js';
import { evaluateStageAccess } from './stage-access.js';

// One private editor draft per learner and assignment (#126). A JavaScript
// exercise (#125, 0041) adds `script`, present only when one is stored. The
// draft is inert text: it is stored and returned, never parsed or run.
export type CodeDraft = {
  html: string;
  css: string;
  script?: string;
  version: number;
  updatedAt: Date | null;
};
// A save without a script keeps the stored one.
export type CodeDraftSave = {
  html: string;
  css: string;
  script?: string;
  baseVersion: number;
};
export type CodeDraftReadResult =
  { outcome: 'ok'; draft: CodeDraft } | { outcome: 'not_found' | 'locked' };
export type CodeDraftSaveResult =
  | { outcome: 'ok' | 'conflict'; draft: CodeDraft }
  | { outcome: 'not_found' | 'locked' };

type StoredDraft = {
  html: string;
  css: string;
  script?: string | null;
  version: number;
  updatedAt: string | null;
};
type Saved =
  { outcome: 'not_found' } | { outcome: 'ok' | 'conflict'; draft: StoredDraft };

// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Same as CODE_DRAFT_MAX_LENGTH in @elzero/shared and the 0032 checks.
const maxField = 50000;
// The largest PostgreSQL integer; a larger base would fail the cast.
const maxVersion = 2147483647;
// A UTF-16 half without its partner. Text like that cannot round-trip
// through UTF-8, so the stored draft would differ from the one sent.
const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const empty: CodeDraft = { html: '', css: '', version: 0, updatedAt: null };

const toDraft = (draft: StoredDraft): CodeDraft => ({
  html: draft.html,
  css: draft.css,
  ...(typeof draft.script === 'string' && { script: draft.script }),
  version: draft.version,
  updatedAt: draft.updatedAt === null ? null : new Date(draft.updatedAt),
});

// Resolves the assignment as the API role, then checks the stage as the
// learner. The transaction is left in the learner's role.
async function assignmentAccess(
  tx: UserTransaction,
  userId: string,
  assignmentKey: string,
): Promise<'ok' | 'not_found' | 'locked'> {
  const [found] = await tx
    .select({
      versionId: sql<string>`version_id`,
      stageId: sql<string>`stage_id`,
    })
    .from(sql`assignment_private.resolve_assignment(${assignmentKey})`);
  if (!found) return 'not_found';
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  await tx.execute(sql`set local role authenticated`);
  await tx.execute(
    sql`select set_config('request.jwt.claims', ${claims}, true)`,
  );
  const access = await evaluateStageAccess(
    tx,
    userId,
    found.versionId,
    found.stageId,
  );
  return access === 'locked' ? 'locked' : 'ok';
}

const validKey = (assignmentKey: unknown): assignmentKey is string =>
  typeof assignmentKey === 'string' &&
  assignmentKey.length <= 100 &&
  itemKeyFormat.test(assignmentKey);

const validField = (field: unknown): field is string =>
  typeof field === 'string' &&
  field.length <= maxField &&
  !field.includes('\u0000') &&
  !loneSurrogate.test(field);

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

export function createCodeDraftStore(db: Database) {
  return {
    // The server must supply the verified learner identity. As for notes,
    // only a locked stage is refused. The draft is read as the learner, so
    // RLS limits it to their own row.
    async get(
      userId: string,
      assignmentKey: string,
    ): Promise<CodeDraftReadResult> {
      checkUser(userId);
      if (!validKey(assignmentKey)) return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const access = await assignmentAccess(tx, userId, assignmentKey);
        if (access !== 'ok') return { outcome: access };
        const [row] = await tx
          .select({
            html: sql<string>`html`,
            css: sql<string>`css`,
            script: sql<string | null>`script`,
            version: sql<number>`version`,
            updatedAt: sql<string>`updated_at`,
          })
          .from(sql`public.code_drafts`)
          .where(
            sql`user_id = ${userId} and assignment_key = ${assignmentKey}`,
          );
        if (!row) return { outcome: 'ok', draft: empty };
        return {
          outcome: 'ok',
          draft: {
            html: row.html,
            css: row.css,
            ...(typeof row.script === 'string' && { script: row.script }),
            version: Number(row.version),
            updatedAt: new Date(row.updatedAt),
          },
        };
      });
    },
    // Saves only when baseVersion matches the stored version; otherwise the
    // result is a conflict carrying the stored draft, and nothing is written.
    // Without a script the stored one is kept (0041's save_draft).
    async save(
      userId: string,
      assignmentKey: string,
      { html, css, script, baseVersion }: CodeDraftSave,
    ): Promise<CodeDraftSaveResult> {
      checkUser(userId);
      if (
        !validField(html) ||
        !validField(css) ||
        (script !== undefined && !validField(script)) ||
        !Number.isInteger(baseVersion) ||
        baseVersion < 0 ||
        baseVersion > maxVersion
      )
        throw new Error('Invalid code draft.');
      if (!validKey(assignmentKey)) return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const access = await assignmentAccess(tx, userId, assignmentKey);
        if (access !== 'ok') return { outcome: access };
        await tx.execute(sql`reset role`);
        const [row] = await tx
          .select({ result: sql<Saved>`result` })
          .from(
            sql`code_drafts_private.save_draft(${userId}::uuid, ${assignmentKey}, ${html}, ${css}, ${script ?? null}::text, ${baseVersion}::integer) as result`,
          );
        const saved = row?.result;
        if (!saved) throw new Error('Code draft was not saved.');
        if (saved.outcome === 'not_found') return { outcome: 'not_found' };
        return { outcome: saved.outcome, draft: toDraft(saved.draft) };
      });
    },
  };
}
export type CodeDraftStore = ReturnType<typeof createCodeDraftStore>;
