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
import path from 'path';
import type { createDatabase } from '../db/index.ts';
import { sessionHandoffs } from '../db/schema.ts';
import { sanitizeOutput } from '../security/threat-scanner.ts';
import {
  contextError, findThreats, parseClaims, projectError, HANDOFF_TYPES, NATIVE_SOURCE,
} from '../tools/session.ts';
import type { VerifyClaim } from '../tools/types.ts';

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
  import-sessions.ts <file.jsonl> [--dry-run | --check | --create-db]
  import-sessions.ts --export <out.jsonl>`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_RE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?(?:Z|([+-])(\d\d):?(\d\d))$/;
/** A later row would stay the latest session; this much allows for clock skew. */
const MAX_AHEAD_MS = 5 * 60_000;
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
const claimsAsStored = (claims: VerifyClaim[]) =>
  claims.map(c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, asStored(v)])));
const claimsColumn = (claims: Record<string, string>[]) => (claims.length ? JSON.stringify(claims) : null);

/** A valid row, or the reason it is refused. Reasons never quote the content. */
function toRow(input: Record<string, unknown>, now: number): Row | string {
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
  if (time.createdAt > now + MAX_AHEAD_MS) return refuse('timestamp: is in the future');
  if (source !== null && typeof source !== 'string') return refuse('source: must be a string or null');

  const context = asStored(text as string);
  const project = asStored(rawProject as string);
  const claims = claimsAsStored(parsed);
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
    verifyClaims: claimsColumn(claims),
    ...time,
    source: keep ? source! : `import:${asStored(source ?? 'unknown')}`,
  };
}

// ignoreBOM keeps a BOM in the text: only the first line's is dropped, below.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Bytes are split before decoding, so bad UTF-8 is pinned to its line. */
const splitLines = (content: string | Buffer) => (typeof content === 'string'
  ? content.split('\n')
  : content.toString('latin1').split('\n').map(line => Buffer.from(line, 'latin1')));

/** `sessions` counts the lines of category `session`, valid or not. */
export function parseExport(content: string | Buffer, now = Date.now()) {
  const rows: Row[] = [];
  const errors: string[] = [];
  let skipped = 0;
  let sessions = 0;
  for (const [i, line] of splitLines(content).entries()) {
    const refuse = (reason: string) => errors.push(`line ${i + 1}: ${reason}`);
    let raw: string;
    try {
      raw = typeof line === 'string' ? line : utf8.decode(line);
    } catch {
      refuse('not valid UTF-8');
      continue;
    }
    if (i === 0) raw = raw.replace(/^\uFEFF/, '');
    if (!raw.trim()) continue;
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
      const row = toRow(input as Record<string, unknown>, now);
      if (typeof row === 'string') refuse(row);
      else rows.push(row);
    }
  }
  return { rows, errors, skipped, sessions };
}

const oldestFirst = (a: Row, b: Row) => a.createdAt - b.createdAt || (a.subMs < b.subMs ? -1 : a.subMs > b.subMs ? 1 : 0);

/** Stored claims in the form an imported row has; undefined if unreadable. */
function normalisedClaims(stored: string | null): string | null | undefined {
  if (stored === null) return null;
  try {
    const claims = parseClaims(JSON.parse(stored));
    return typeof claims === 'string' ? undefined : claimsColumn(claimsAsStored(claims));
  } catch {
    return undefined; // counts as a difference
  }
}

/** Source is where a row came from, not part of its content. */
const sameContent = (a: Omit<Row, 'subMs' | 'source'>, b: Row) =>
  a.project === b.project && a.handoffType === b.handoffType && a.context === b.context
  && normalisedClaims(a.verifyClaims) === b.verifyClaims && a.createdAt === b.createdAt;

const findById = (db: Pick<Db, 'select'>, id: string) =>
  db.select().from(sessionHandoffs).where(eq(sessionHandoffs.id, id)).get();

/** The transaction rolled back: nothing was imported. */
class ImportError extends Error {
  constructor(readonly reason: unknown, readonly rowId?: string) {
    super('import failed');
  }
}

/** Adds the rows that are not there yet. Existing rows are never changed. */
export function importSessions(db: Db, rows: Row[]) {
  let current: string | undefined;
  try {
    return db.transaction(tx => {
      let added = 0;
      let present = 0;
      const conflicts: string[] = [];
      // Oldest first, so that seq settles equal created_at.
      for (const row of [...rows].sort(oldestFirst)) {
        current = row.id;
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
      current = undefined; // a failing commit belongs to no row
      return { added, present, conflicts };
    }, { behavior: 'immediate' });
  } catch (error) {
    throw new ImportError(error, current);
  }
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
  // The import would refuse the row: fail here instead.
  if (row.verifyClaims && typeof parseClaims(claims) === 'string') {
    throw new SafeError(`invalid verify_claims in id=${row.id}`);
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

/** What the command is doing, for the failure message. */
let step = 'read file';

async function openDatabase(create: boolean) {
  step = 'open database';
  const { DB_PATH } = await import('../config.ts');
  const dbPath = path.resolve(DB_PATH);
  console.log(`database: ${dbPath}`);
  // A mistyped path must not read as an empty database, nor create one.
  // Checked before src/db is imported: importing it creates the file.
  if (!fs.existsSync(dbPath)) {
    if (!create) {
      throw new SafeError('database not found; check ORACLE_DB_PATH or ORACLE_DATA_DIR (a first import needs --create-db)');
    }
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const { createDatabase } = await import('../db/index.ts');
  return createDatabase();
}

const shown = (project: string) => JSON.stringify(sanitizeOutput(project));

/** Returns the exit code: 0 ok, 1 something is wrong, 2 usage. */
async function run(args: string[]): Promise<number> {
  const known = ['--dry-run', '--check', '--export'];
  const modes = args.filter(a => known.includes(a));
  const create = args.includes('--create-db'); // import only
  const paths = args.filter(a => !known.includes(a) && a !== '--create-db');
  if (modes.length > 1 || (create && modes.length) || paths.length !== 1 || paths[0].startsWith('-')) {
    console.error(USAGE);
    return 2;
  }
  const [mode] = modes;
  const [file] = paths;

  if (mode === '--export') {
    const { db, sqlite } = await openDatabase(false);
    try {
      step = 'export';
      const count = await exportSessions(db, file);
      console.log(count ? `exported ${count}` : 'no session rows in the database');
      return count ? 0 : 1;
    } finally {
      sqlite.close();
    }
  }

  let content: Buffer;
  try {
    content = fs.readFileSync(file);
  } catch (error) {
    throw Object.assign(error as Error, { path: file }); // EISDIR carries no path
  }
  const { rows, errors, skipped, sessions } = parseExport(content);
  for (const error of errors) console.error(error);
  console.log(`valid ${rows.length}, refused ${errors.length}, skipped ${skipped} (other category)`);
  if (!sessions) console.error('no session rows in the file');
  let failed = errors.length > 0 || !sessions;
  if (mode === '--check' && !rows.length) console.error('no valid rows: no check was run');
  if (mode === '--dry-run' || !rows.length) return failed ? 1 : 0;

  const { db, sqlite } = await openDatabase(create);
  try {
    step = mode === '--check' ? 'check' : 'import';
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
    const thrown = error instanceof ImportError ? error.reason : error;
    const e = thrown as {
      code?: string; name?: string; message?: string; path?: string; dest?: string; cause?: { code?: string };
    };
    let text = `failed: ${step}: ${thrown instanceof SafeError ? e.message : e.cause?.code ?? e.code ?? e.name}`;
    const at = e.dest ?? e.path; // set on filesystem errors
    if (at) text += ` ${JSON.stringify(at)}`;
    if (error instanceof ImportError) {
      text += `${error.rowId ? `; row ${error.rowId}` : ''}; nothing was imported`;
    }
    console.error(text);
    process.exitCode = 1;
  }
}
