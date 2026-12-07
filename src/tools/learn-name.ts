/**
 * Learning naming and exclusive write, shared by both arra_learn writers (arra-oracle-v3#140).
 *
 * Invariant: learnings whose rendered content differs never share a filename or an id; byte-identical
 * content is reported as a duplicate and never makes a second file or row.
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

/** `<date>_<slug>-<sha256(content)[0:8]>`; the hash covers the full rendered file, frontmatter included. */
export function learningName(dateStr: string, pattern: string, content: string): { filename: string; id: string } {
  const sha8 = createHash('sha256').update(content).digest('hex').slice(0, 8);
  const base = `${dateStr}_${learningSlug(pattern)}-${sha8}`;
  return { filename: `${base}.md`, id: `learning_${base}` };
}

/** O_EXCL create. Same bytes already there → `identical`; different bytes throw, never overwrite. */
export function writeLearningExclusive(filePath: string, content: string): 'created' | 'identical' {
  try {
    fs.writeFileSync(filePath, content, { encoding: 'utf-8', flag: 'wx' });
    return 'created';
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  if (fs.readFileSync(filePath).equals(Buffer.from(content, 'utf-8'))) return 'identical';
  throw new Error(`Learning name collision with different content: ${path.basename(filePath)}`);
}

const isConstraintError = (e: unknown): boolean =>
  /^SQLITE_CONSTRAINT/.test(String((e as { code?: unknown })?.code)) || (e instanceof Error && /constraint failed/i.test(e.message));

export interface StoreLearningOps {
  filePath: string;
  sourceFile: string;
  content: string;
  /** The stored row's source_file for this id, or null when the id is not stored. */
  lookup: () => string | null;
  /** All row inserts for the learning, in one transaction. */
  insert: () => void;
}

/**
 * Id already stored → duplicate before any write. Else exclusive write, then the inserts.
 * A failed insert removes the file only when this call created it and no stored row points at it.
 */
export function storeLearning(ops: StoreLearningOps): { duplicate: false } | { duplicate: true; file: string } {
  const stored = ops.lookup();
  if (stored !== null) return { duplicate: true, file: stored };

  const write = writeLearningExclusive(ops.filePath, ops.content);
  try {
    ops.insert();
    return { duplicate: false };
  } catch (e) {
    // A concurrent call stored the same id first.
    const winner = isConstraintError(e) ? ops.lookup() : null;
    if (write === 'created' && winner !== ops.sourceFile) {
      try {
        fs.unlinkSync(ops.filePath);
      } catch (unlinkErr) {
        console.error(`[learn] Failed to remove ${ops.filePath} after a failed insert:`,
          unlinkErr instanceof Error ? unlinkErr.message : String(unlinkErr));
      }
    }
    if (winner !== null) return { duplicate: true, file: winner };
    throw e;
  }
}
