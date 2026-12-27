/**
 * Import a JSONL export of session handoffs into session_handoffs, check it
 * against the database, or export the table to the same format. See README.
 *
 * The file content is untrusted: rows pass the same checks and threat scan as
 * session_handoff. Output holds counts, ids, line numbers and project names,
 * never handoff text.
 */

import { asc, desc, eq } from 'drizzle-orm';
import fs from 'fs';
import os from 'os';
import type { createDatabase } from '../db/index.ts';
import { sessionHandoffs } from '../db/schema.ts';
import { sanitizeOutput } from '../security/threat-scanner.ts';
import {
  contextError, findThreats, parseClaims, projectError, HANDOFF_TYPES, NATIVE_SOURCE,
} from '../tools/session.ts';

// src/db opens the default database when imported, and src/config creates the
// data folder: both are loaded only when the database is needed.
type Db = ReturnType<typeof createDatabase>['db'];

export interface Row {
  id: string;
  project: string;
  handoffType: string;
  context: string;
  verifyClaims: string | null;
  createdAt: number;
  source: string;
  /** Digits below a millisecond: only used to order the inserts. */
  subMs: string;
}

const USAGE = `Usage:
  import-sessions.ts <file.jsonl> [--dry-run | --check]
  import-sessions.ts --export <out.jsonl>`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_RE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d+))?(?:Z|([+-])(\d\d):?(\d\d))$/;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** ISO 8601 with an offset, to unix ms. Null for anything else: never guess a zone. */
function parseTime(value: unknown): { createdAt: number; subMs: string } | null {
  const m = typeof value === 'string' ? TIME_RE.exec(value) : null;
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  const [fraction = '', sign, offsetHour = '0', offsetMinute = '0'] = m.slice(7);
  if (hour > 23 || minute > 59 || second > 59 || +offsetHour > 23 || +offsetMinute > 59) return null;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, +fraction.padEnd(3, '0').slice(0, 3)));
  // Date.UTC rolls an impossible day over into the next month.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const offset = (+offsetHour * 60 + +offsetMinute) * 60_000 * (sign === '-' ? -1 : 1);
  return { createdAt: date.getTime() - offset, subMs: fraction.slice(3).replace(/0+$/, '') };
}

/** The string as SQLite will hand it back (a lone surrogate becomes U+FFFD). */
const asStored = (value: string) => Buffer.from(value, 'utf-8').toString('utf-8');

/** A valid row, or the reason it is refused. Reasons never quote the content. */
function toRow(input: Record<string, unknown>): Row | string {
  const { id, project: rawProject, handoff_type: handoffType, text, verify_claims: rawClaims, timestamp, source } = input;
  if (typeof id !== 'string' || !UUID_RE.test(id)) return 'id: must be a UUID string';
  const refuse = (reason: string) => `${id}: ${reason}`;

  const badText = contextError(text);
  if (badText) return refuse(`text: ${badText}`);
  const badProject = projectError(rawProject);
  if (badProject) return refuse(`project: ${badProject}`);
  if (typeof handoffType !== 'string' || !HANDOFF_TYPES.includes(handoffType)) {
    return refuse(`handoff_type: must be one of ${HANDOFF_TYPES.join(', ')}`);
  }
  const parsed = parseClaims(rawClaims === null ? [] : rawClaims);
  if (typeof parsed === 'string') return refuse(`verify_claims: ${parsed}`);
  const time = parseTime(timestamp);
  if (!time) return refuse('timestamp: must be ISO 8601 with an offset');
  if (source !== null && typeof source !== 'string') return refuse('source: must be a string or null');

  const context = asStored(text as string);
  const project = asStored(rawProject as string);
  const claims = parsed.map(c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, asStored(v)])));
  for (const field of [context, project, ...claims.flatMap(c => Object.values(c))]) {
    const threats = findThreats(field);
    if (threats.length) return refuse(`blocked: ${threats.map(t => t.name).join(', ')}`);
  }

  // Already namespaced sources are kept, so export and import round-trip.
  const keep = source === NATIVE_SOURCE || source?.startsWith('import:');
  return {
    id,
    project,
    handoffType,
    context,
    verifyClaims: claims.length ? JSON.stringify(claims) : null,
    ...time,
    source: keep ? source! : `import:${asStored(source ?? 'unknown')}`,
  };
}

/** `sessions` counts the lines of category `session`, valid or not. */
export function parseExport(content: string) {
  const rows: Row[] = [];
  const errors: string[] = [];
  let skipped = 0;
  let sessions = 0;
  for (const [i, raw] of content.replace(/^\uFEFF/, '').split('\n').entries()) {
    if (!raw.trim()) continue;
    const refuse = (reason: string) => errors.push(`line ${i + 1}: ${reason}`);
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      refuse('not valid JSON'); // the parser message can quote the text
      continue;
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      refuse('not a JSON object');
      continue;
    }
    const { category } = input as Record<string, unknown>;
    if (typeof category !== 'string') {
      refuse('category: must be a string');
    } else if (category !== 'session') {
      skipped++;
    } else {
      sessions++;
      const row = toRow(input as Record<string, unknown>);
      if (typeof row === 'string') refuse(row);
      else rows.push(row);
    }
  }
  return { rows, errors, skipped, sessions };
}

const oldestFirst = (a: Row, b: Row) => a.createdAt - b.createdAt || (a.subMs < b.subMs ? -1 : a.subMs > b.subMs ? 1 : 0);

/** Source is where a row came from, not part of its content. */
const sameContent = (a: Omit<Row, 'subMs' | 'source'>, b: Row) =>
  a.project === b.project && a.handoffType === b.handoffType && a.context === b.context
  && a.verifyClaims === b.verifyClaims && a.createdAt === b.createdAt;

const findById = (db: Pick<Db, 'select'>, id: string) =>
  db.select().from(sessionHandoffs).where(eq(sessionHandoffs.id, id)).get();

/** Adds the rows that are not there yet. Existing rows are never changed. */
export function importSessions(db: Db, rows: Row[]) {
  return db.transaction(tx => {
    let added = 0;
    let present = 0;
    const conflicts: string[] = [];
    // Oldest first, so that seq settles equal created_at.
    for (const row of [...rows].sort(oldestFirst)) {
      const existing = findById(tx, row.id);
      if (!existing) {
        const { subMs, ...values } = row;
        tx.insert(sessionHandoffs).values(values).run();
        added++;
      } else if (sameContent(existing, row)) {
        present++;
      } else {
        conflicts.push(row.id);
      }
    }
    return { added, present, conflicts };
  }, { behavior: 'immediate' });
}

/** Read only: is every row of the file in the database, unchanged? */
export function checkSessions(db: Db, rows: Row[]) {
  const problems = new Set<string>();
  const byProject = new Map<string, { ids: Set<string>; found: Set<string>; newest: string }>();
  for (const row of [...rows].sort(oldestFirst)) {
    const entry = byProject.get(row.project) ?? { ids: new Set(), found: new Set(), newest: '' };
    byProject.set(row.project, entry);
    entry.ids.add(row.id);
    entry.newest = row.id;
    const existing = findById(db, row.id);
    if (existing) entry.found.add(row.id);
    if (!existing) problems.add(`${row.id}: missing`);
    else if (!sameContent(existing, row)) problems.add(`${row.id}: differs`);
  }
  const projects = [...byProject].sort(([a], [b]) => (a < b ? -1 : 1)).map(([project, entry]) => ({
    project,
    inFile: entry.ids.size,
    inDb: entry.found.size,
    newestFile: entry.newest,
    // The row session_resume returns for this project.
    newestDb: db.select({ id: sessionHandoffs.id }).from(sessionHandoffs)
      .where(eq(sessionHandoffs.project, project))
      .orderBy(desc(sessionHandoffs.createdAt), desc(sessionHandoffs.seq))
      .limit(1).get()?.id ?? null,
  }));
  return { problems: [...problems], projects };
}

function toLine(row: typeof sessionHandoffs.$inferSelect): string {
  let claims: unknown = null;
  try {
    if (row.verifyClaims) claims = JSON.parse(row.verifyClaims);
  } catch {
    throw new SafeError(`unreadable verify_claims in id=${row.id}`); // no parser message: it can quote the text
  }
  return JSON.stringify({
    id: row.id,
    category: 'session',
    project: row.project,
    handoff_type: row.handoffType,
    text: row.context,
    verify_claims: claims,
    timestamp: new Date(row.createdAt).toISOString(),
    source: row.source,
  }) + '\n';
}

/** An error whose message is safe to print. */
class SafeError extends Error {}

/**
 * Writes the table to a new file (0600) and returns the row count; an empty
 * table writes nothing. The data goes to a temp file that is then linked into
 * place, so `out` is complete or absent, and an existing path is never replaced.
 * `beforeLink` is for tests.
 */
export async function exportSessions(db: Db, out: string, beforeLink?: () => Promise<void>): Promise<number> {
  const rows = db.select().from(sessionHandoffs)
    .orderBy(asc(sessionHandoffs.createdAt), asc(sessionHandoffs.seq)).all();
  if (!rows.length) return 0;
  const data = rows.map(toLine).join('');
  const temp = `${out}.${crypto.randomUUID()}.tmp`;
  const stop = (signal: (typeof SIGNALS)[number]) => {
    fs.rmSync(temp, { force: true });
    process.exit(128 + os.constants.signals[signal]);
  };
  for (const signal of SIGNALS) process.on(signal, stop);
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
    fs.chmodSync(temp, 0o600); // the umask may have removed bits
    await beforeLink?.();
    await new Promise(resolve => setImmediate(resolve)); // lets a pending signal run first
    fs.linkSync(temp, out);
  } finally {
    fs.rmSync(temp, { force: true });
    for (const signal of SIGNALS) process.off(signal, stop);
  }
  return rows.length;
}

async function openDatabase(mustExist: boolean) {
  const { DB_PATH } = await import('../config.ts');
  // A mistyped path must not read as an empty database, nor create one.
  if (mustExist && !fs.existsSync(DB_PATH)) throw new SafeError('database not found');
  const { createDatabase } = await import('../db/index.ts');
  return createDatabase();
}

const shown = (project: string) => JSON.stringify(sanitizeOutput(project));

/** Returns the exit code: 0 ok, 1 something is wrong, 2 usage. */
async function run(args: string[]): Promise<number> {
  const known = ['--dry-run', '--check', '--export'];
  const modes = args.filter(a => known.includes(a));
  const paths = args.filter(a => !known.includes(a));
  if (modes.length > 1 || paths.length !== 1 || paths[0].startsWith('-')) {
    console.error(USAGE);
    return 2;
  }
  const [mode] = modes;
  const [file] = paths;

  if (mode === '--export') {
    const { db, sqlite } = await openDatabase(true);
    try {
      const count = await exportSessions(db, file);
      console.log(count ? `exported ${count}` : 'no session rows in the database');
      return count ? 0 : 1;
    } finally {
      sqlite.close();
    }
  }

  const { rows, errors, skipped, sessions } = parseExport(fs.readFileSync(file, 'utf-8'));
  for (const error of errors) console.error(error);
  console.log(`valid ${rows.length}, refused ${errors.length}, skipped ${skipped} (other category)`);
  if (!sessions) console.error('no session rows in the file');
  let failed = errors.length > 0 || !sessions;
  if (mode === '--dry-run' || !rows.length) return failed ? 1 : 0;

  const { db, sqlite } = await openDatabase(mode === '--check');
  try {
    if (mode === '--check') {
      const { problems, projects } = checkSessions(db, rows);
      for (const p of projects) {
        console.log(`project ${shown(p.project)}: file ${p.inFile}, in database ${p.inDb}, `
          + `newest in file ${p.newestFile}, newest in database ${p.newestDb ?? 'none'}`);
      }
      for (const problem of problems) console.error(problem);
      failed ||= problems.length > 0;
    } else {
      const { added, present, conflicts } = importSessions(db, rows);
      for (const id of conflicts) console.error(`conflict: ${id}`);
      console.log(`added ${added}, already present ${present}, conflicts ${conflicts.length}`);
      failed ||= conflicts.length > 0;
    }
  } finally {
    sqlite.close();
  }
  return failed ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (error) {
    // A database error message can hold the row values: print only its code.
    const e = error as { code?: string; name?: string; message?: string; cause?: { code?: string } };
    console.error(`failed: ${error instanceof SafeError ? e.message : e.cause?.code ?? e.code ?? e.name}`);
    process.exitCode = 1;
  }
}
