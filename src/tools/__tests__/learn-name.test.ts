/**
 * arra-oracle-v3#140: one test per boundary case B1-B10 (T1-T10).
 * The vault resolver is a spy in every test and is checked before any write, so nothing reaches
 * the live vault; the DB and repo root are fresh temp paths per test.
 */

import { describe, it, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as discovery from '../../vault/discovery.ts';
import { getVaultPsiRoot } from '../../vault/handler.ts';
import { createDatabase } from '../../db/index.ts';
import { createLearning, type LearnDeps, type LearnInput, type LearnResultSuccess } from '../learn.ts';
import { learningName, learningSlug, storeLearning, writeLearningExclusive } from '../learn-name.ts';

let tmp: string;
let deps: LearnDeps;
let vaultSpy: ReturnType<typeof spyOn>;
const NO_VAULT = { needsInit: true as const, hint: 'test: vault disabled' };
const P = '[post-task auto-written, session 28434ed0-52d3-49a1, 2026-12-07] — ';

function useVault(root: string | null) {
  const want = root ? { path: root } : NO_VAULT;
  vaultSpy.mockImplementation(() => want);
  expect(getVaultPsiRoot()).toEqual(want); // fail closed: learn.ts must see the spy
}
const dir = () => path.join(tmp, 'repo', 'ψ/memory/learnings');
const files = () => (fs.existsSync(dir()) ? fs.readdirSync(dir()) : []);
const rows = () => (deps.sqlite.query('SELECT COUNT(*) AS c FROM oracle_documents').get() as { c: number }).c;
function learn(input: LearnInput, d = deps): LearnResultSuccess {
  const r = createLearning(d, input);
  if (!r.success) throw new Error(r.message);
  return r;
}
const constraint = () => Object.assign(new Error('UNIQUE constraint failed: oracle_documents.id'), { code: 'SQLITE_CONSTRAINT_PRIMARYKEY' });

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-name-'));
  fs.mkdirSync(path.join(tmp, 'repo'));
  deps = { ...createDatabase(path.join(tmp, 'oracle.db')), repoRoot: path.join(tmp, 'repo') };
  vaultSpy = spyOn(discovery, 'getVaultPsiRoot');
  useVault(null);
});
afterEach(() => {
  vaultSpy.mockRestore();
  deps.sqlite.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('arra_learn naming (#140)', () => {
  it('T1 (B1): same 50-char prefix, different body: two files, two ids', () => {
    const a = learn({ pattern: `${P}so-console#93` }), b = learn({ pattern: `${P}so-console#99` });
    expect(a.id).not.toBe(b.id);
    expect(a.file).not.toBe(b.file);
    expect([a.duplicate, b.duplicate]).toEqual([undefined, undefined]);
    expect([files().length, rows()]).toEqual([2, 2]);
    for (const r of [a, b]) expect(r.id).toBe(`learning_${path.basename(r.file, '.md')}`);
  });

  it('T2 (B2): identical content twice: duplicate with the same file and id, one file, one row', () => {
    const a = learn({ pattern: `${P}same`, concepts: ['x'] }), b = learn({ pattern: `${P}same`, concepts: ['x'] });
    expect(b).toMatchObject({ duplicate: true, file: a.file, id: a.id });
    expect([files(), rows()]).toEqual([[path.basename(a.file)], 1]);
  });

  it('T3 (B3): no [a-z0-9] in the first 50 chars: <date>_learning-<hash>.md', () => {
    expect(path.basename(learn({ pattern: 'ภาษาไทย'.repeat(10) + ' tail' }).file)).toMatch(/^\d{4}-\d{2}-\d{2}_learning-[0-9a-f]{8}\.md$/);
    expect(learningSlug('!!! ??? ...')).toBe('learning');
  });

  it('T4 (B4): concurrent identical calls: duplicate, and the stored file is never removed', () => {
    const f = path.join(tmp, 'x.md');
    expect([writeLearningExclusive(f, 'b'), writeLearningExclusive(f, 'b')]).toEqual(['created', 'identical']);
    // Loser (file is the winner's) and winner (created its file, lost the insert race): both keep the file.
    for (const name of ['x.md', 'y.md']) {
      let stored: string | null = null;
      const r = storeLearning({ filePath: path.join(tmp, name), sourceFile: name, content: 'b',
        lookup: () => stored, insert: () => { stored = name; throw constraint(); } });
      expect(r).toEqual({ duplicate: true, file: name });
      expect(fs.readFileSync(path.join(tmp, name), 'utf-8')).toBe('b');
    }
  });

  it('T5 (B5): concurrent different calls with one prefix: both stored', async () => {
    const [a, b] = await Promise.all([`${P}first`, `${P}second`].map(async pattern => learn({ pattern })));
    expect(a.id).not.toBe(b.id);
    expect([files().length, rows()]).toEqual([2, 2]);
  });

  it('T6 (B6): vault projects get distinct names; content stored under another dir is a duplicate, no file', () => {
    const vault = path.join(tmp, 'vault');
    useVault(vault);
    const a = learn({ pattern: `${P}shared`, project: 'owner/a' }), b = learn({ pattern: `${P}shared`, project: 'owner/b' });
    expect(a.id).not.toBe(b.id);
    expect(a.file.startsWith('github.com/owner/a/')).toBe(true);
    for (const r of [a, b]) expect(fs.existsSync(path.join(vault, r.file))).toBe(true);
    useVault(null); // same rendered content, now resolved to the repo root
    expect(learn({ pattern: `${P}shared`, project: 'owner/a' })).toMatchObject({ duplicate: true, id: a.id, file: a.file });
    expect([files(), rows()]).toEqual([[], 2]);
  });

  it('T7 (B7): one naming path for every writer', () => {
    const c = '---\ntitle: t\n---\nbody\n';
    expect(learningName('2026-12-07', 'Same', c)).toEqual(learningName('2026-12-07', 'Same', c));
    const src = (rel: string) => fs.readFileSync(path.join(import.meta.dir, '../..', rel), 'utf-8');
    for (const rel of ['tools/learn.ts', 'server/handlers.ts']) {
      expect(src(rel)).toContain('learningName(');
      expect(src(rel)).toContain('storeLearning(');
      expect(src(rel)).not.toContain('File already exists');
    }
    expect(src('routes/knowledge.ts')).toContain('createLearning('); // HTTP route; MCP handleLearn wraps it too
  });

  it('T8 (B8): different bytes at the name: explicit throw, nothing inserted, file unchanged', () => {
    const f = path.join(tmp, 'z.md');
    fs.writeFileSync(f, 'theirs');
    let inserted = false;
    expect(() => storeLearning({ filePath: f, sourceFile: 'z.md', content: 'mine', lookup: () => null,
      insert: () => { inserted = true; } })).toThrow(/different content: z\.md/);
    expect([inserted, fs.readFileSync(f, 'utf-8')]).toEqual([false, 'theirs']);
  });

  it('T9 (B9): the insert fails after this call created the file: file removed, error rethrown', () => {
    const db = Object.assign(Object.create(deps.db), { insert: () => { throw new Error('disk I/O error'); } });
    expect(() => learn({ pattern: `${P}doomed` }, { ...deps, db })).toThrow('disk I/O error');
    expect([files(), rows()]).toEqual([[], 0]);
  });

  it('T10 (B10): existing learnings keep their names and bytes', () => {
    fs.mkdirSync(dir(), { recursive: true });
    const old = path.join(dir(), '2026-12-07_old-slug.md'), past = new Date('2026-12-07T00:00:00Z');
    fs.writeFileSync(old, 'old body');
    fs.utimesSync(old, past, past);
    learn({ pattern: 'old slug' });
    learn({ pattern: `${P}new` });
    expect([fs.readFileSync(old, 'utf-8'), fs.statSync(old).mtimeMs, files().length]).toEqual(['old body', past.getTime(), 3]);
  });
});
