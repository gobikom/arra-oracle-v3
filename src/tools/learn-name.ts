/**
 * Learning naming and exclusive write, shared by both arra_learn writers (arra-oracle-v3#140).
 *
 * Invariant: learnings whose rendered content differs never share a filename or an id; byte-identical
 * content is reported as a duplicate and never makes a second file or row. See storeLearning.
 * `id === 'learning_' + basename(file, '.md')`, as src/indexer/parser.ts derives it on reindex.
 */

import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';

/** First 50 chars of the pattern as `[a-z0-9-]`; `learning` when nothing is left (Thai text, punctuation). */
export function learningSlug(pattern: string): string {
  const slug = pattern
    .substring(0, 50)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'learning';
}

export interface LearningDoc {
  dateStr: string;
  pattern: string;
  concepts: string[];
  source?: string;
  project?: string | null;
  origin?: string | null;
  ttlDays?: number | null;
  expiresAt?: number | null;
}

const oneLine = (v: string) => v.replace(/[\r\n]+/g, ' ');

/**
 * The learning file both writers store and hash. project and origin are part of it, so the same
 * text stored for two projects or origins gets two names and two ids (#140).
 */
export function renderLearning(d: LearningDoc): string {
  const title = d.pattern.split('\n')[0].substring(0, 80);
  return [
    '---',
    `title: ${title}`,
    d.concepts.length > 0 ? `tags: [${d.concepts.join(', ')}]` : 'tags: []',
    `created: ${d.dateStr}`,
    `source: ${d.source || 'Oracle Learn'}`,
    ...(d.project ? [`project: ${oneLine(d.project)}`] : []),
    ...(d.origin ? [`origin: ${oneLine(d.origin)}`] : []),
    ...(d.ttlDays ? [`ttl: ${d.ttlDays}d`] : []),
    ...(d.expiresAt ? [`expires: ${new Date(d.expiresAt).toISOString().split('T')[0]}`] : []),
    '---',
    '',
    `# ${title}`,
    '',
    d.pattern,
    '',
    '---',
    '*Added via Oracle Learn*',
    '',
  ].join('\n');
}

const sha256 = (content: string): string => createHash('sha256').update(content).digest('hex');

/** Hash prefix lengths tried in order; 8 is the name every learning got before the walk (#140). */
export const HASH_LENGTHS = [8, 16, 64] as const;

/** `<date>_<slug>-<sha256(content)[0:len]>`; the hash covers the full rendered file, frontmatter included. */
export function learningName(dateStr: string, pattern: string, content: string, len = 8, hash = sha256): { filename: string; id: string } {
  const base = `${dateStr}_${learningSlug(pattern)}-${hash(content).slice(0, len)}`;
  return { filename: `${base}.md`, id: `learning_${base}` };
}

/** Thrown when an existing file is a strict prefix of the new content: another call may still be writing it. */
export class LearningWriteInProgressError extends Error {
  constructor(readonly file: string) {
    super(`Learning file ${file} is being written by another call; retry. If no other write is running, delete ${file}.`);
    this.name = 'LearningWriteInProgressError';
  }
}

/** Test seam: the write after the exclusive open. */
export interface WriteDeps {
  writeFileSync: (fd: number, content: string) => void;
}

/**
 * O_EXCL create. Same bytes already there → `identical`; other bytes → `different`, never overwritten.
 * Existing bytes that are a strict prefix of ours are taken as a concurrent write still in progress:
 * throw LearningWriteInProgressError. A failed write after our own exclusive open removes the file we
 * created (never an EEXIST file, which belongs to another writer) so it cannot read as a prefix forever.
 */
export function writeLearningExclusive(
  filePath: string,
  content: string,
  deps: WriteDeps = { writeFileSync: (fd, c) => fs.writeFileSync(fd, c, 'utf-8') },
): 'created' | 'identical' | 'different' {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'wx');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  if (fd !== null) {
    try {
      deps.writeFileSync(fd, content);
    } catch (e) {
      try { fs.closeSync(fd); } catch { /* the original error is the one to report */ }
      fd = null;
      try {
        fs.unlinkSync(filePath);
      } catch (unlinkErr) {
        console.error('[learn] partial write cleanup failed:', filePath, unlinkErr);
        // The partial file stays and reads as an in-progress write on every retry: say so, with the path.
        throw new Error(`${e instanceof Error ? e.message : String(e)}; partial file ${path.resolve(filePath)} could not be removed, delete it before retrying`, { cause: e });
      }
      throw e;
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
    return 'created';
  }
  const mine = Buffer.from(content, 'utf-8'), there = fs.readFileSync(filePath);
  if (there.equals(mine)) return 'identical';
  if (there.length < mine.length && mine.subarray(0, there.length).equals(there)) {
    throw new LearningWriteInProgressError(path.resolve(filePath));
  }
  return 'different';
}

/** A row holds the id, but its file cannot be read, so its bytes cannot be compared (#164). */
export class LearningFileMissingError extends Error {
  constructor(readonly id: string, readonly file: string, options?: { cause?: unknown }) {
    super(`Learning ${id} is stored, but its file ${file} is missing or unreadable; not stored again`, options);
    this.name = 'LearningFileMissingError';
  }
}

const isConstraintError = (e: unknown): boolean =>
  /^SQLITE_CONSTRAINT/.test(String((e as { code?: unknown })?.code)) || (e instanceof Error && /constraint failed/i.test(e.message));

export interface StoreLearningOps {
  dateStr: string;
  pattern: string;
  content: string;
  /** Absolute path and stored source_file for a candidate filename. */
  locate: (filename: string) => { filePath: string; sourceFile: string };
  /** Absolute path of a stored row's source_file. */
  resolve: (sourceFile: string) => string;
  /** The stored row's source_file for this id, or null when the id is not stored. */
  lookup: (id: string) => string | null;
  /** All row inserts for the learning, in one transaction. */
  insert: (id: string, sourceFile: string) => void;
  /** Test seam: hex digest of the content. */
  hash?: (content: string) => string;
}

/** Best-effort removal of a file this call created; an unlink failure is logged, never thrown. */
function removeCreated(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch (unlinkErr) {
    console.error(`[learn] Failed to remove ${filePath} after a failed insert:`,
      unlinkErr instanceof Error ? unlinkErr.message : String(unlinkErr));
  }
}

/**
 * Invariant: `duplicate` iff a stored learning with the candidate id has byte-equal stored bytes.
 * Other bytes at an id or a filename are a hash-prefix collision: try the next length in HASH_LENGTHS,
 * never overwrite. A row whose file cannot be read throws LearningFileMissingError, never `duplicate`.
 * A failed insert removes the file only when this call created it and no stored row points at it.
 */
export function storeLearning(ops: StoreLearningOps): { duplicate: boolean; id: string; file: string } {
  const mine = Buffer.from(ops.content, 'utf-8');
  const sameAsStored = (id: string, file: string): boolean => {
    let stored: Buffer;
    try {
      stored = fs.readFileSync(ops.resolve(file));
    } catch (cause) {
      throw new LearningFileMissingError(id, file, { cause });
    }
    return stored.equals(mine);
  };

  for (const len of HASH_LENGTHS) {
    const { filename, id } = learningName(ops.dateStr, ops.pattern, ops.content, len, ops.hash);
    const { filePath, sourceFile } = ops.locate(filename);
    const stored = ops.lookup(id);
    if (stored !== null) {
      if (sameAsStored(id, stored)) return { duplicate: true, id, file: stored };
      continue;
    }
    // Orphan adoption: an unreferenced file with identical bytes is taken as ours; different bytes → next hash length.
    const write = writeLearningExclusive(filePath, ops.content);
    if (write === 'different') continue;
    try {
      ops.insert(id, sourceFile);
      return { duplicate: false, id, file: sourceFile };
    } catch (e) {
      // Concurrent-winner adoption: a concurrent call stored this id first; adopt its file if the bytes match.
      const winner = isConstraintError(e) ? ops.lookup(id) : null;
      if (write === 'created' && winner !== sourceFile) removeCreated(filePath);
      if (winner === null) throw e;
      if (sameAsStored(id, winner)) return { duplicate: true, id, file: winner };
    }
  }
  throw new Error(`Learning name collision with different content at every hash length (${HASH_LENGTHS.join(', ')}): ${learningSlug(ops.pattern)}`);
}
