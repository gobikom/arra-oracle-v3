/**
 * arra-oracle-v3#140: one test per boundary case B1-B10 (T1-T10), plus T11-T13 from review R1.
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
import { createLearning, handleLearn, type LearnDeps, type LearnInput, type LearnResultSuccess } from '../learn.ts';
import type { ToolContext } from '../types.ts';
import { learnWith } from '../../server/handlers.ts';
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

  it('T7 (B7): the legacy writer uses the same naming, render and duplicate path', () => {
    const logged: string[] = [];
    const legacy = (pattern: string, project?: string) =>
      learnWith({ ...deps, log: (id: string) => { logged.push(id); } }, pattern, 'src', ['x'], undefined, project);
    const a = legacy(`${P}legacy`, 'owner/a');
    expect(a.id).toBe(`learning_${path.basename(a.file, '.md')}`);
    expect(path.basename(a.file)).toMatch(new RegExp(`^\\d{4}-\\d{2}-\\d{2}_${learningSlug(`${P}legacy`)}-[0-9a-f]{8}\\.md$`));
    expect(fs.readFileSync(path.join(deps.repoRoot, a.file), 'utf-8')).toContain('\nproject: owner/a\n');
    expect(legacy(`${P}legacy`, 'owner/a')).toMatchObject({ duplicate: true, file: a.file, id: a.id });
    expect([files().length, rows(), logged]).toEqual([1, 1, [a.id]]);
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

  it('T11: the FTS insert fails: the oracle_documents row rolls back, the file is removed, the error is rethrown', () => {
    deps.sqlite.exec('DROP TABLE oracle_fts');
    expect(() => learn({ pattern: `${P}fts` })).toThrow(/oracle_fts/);
    expect([files(), rows()]).toEqual([[], 0]);
  });

  it('T12: a duplicate is synced to the vector store again, so a failed first sync heals', async () => {
    const added: string[] = [];
    const vectorStore = { addDocuments: async (docs: { id: string }[]) => { added.push(...docs.map(d => d.id)); } };
    const ctx = (vectorStatus: string) => ({ ...deps, vectorStore, vectorStatus, version: 't' }) as unknown as ToolContext;
    const call = async (status: string) => JSON.parse((await handleLearn(ctx(status), { pattern: `${P}vec` })).content[0].text);
    const first = await call('unavailable');
    expect(first).toMatchObject({ vector_synced: false });
    const again = await call('connected');
    expect(again).toMatchObject({ duplicate: true, id: first.id, vector_synced: true });
    expect([added, rows()]).toEqual([[first.id], 1]);
  });

  it('T13: the same text in two projects gives two ids, through both writers', () => {
    const a = learn({ pattern: `${P}twin`, project: 'owner/a' }), b = learn({ pattern: `${P}twin`, project: 'owner/b' });
    const o = learn({ pattern: `${P}twin`, project: 'owner/a', origin: 'volt' });
    const legacy = (project: string) => learnWith({ ...deps, log: () => {} }, `${P}twin-legacy`, undefined, undefined, undefined, project);
    const c = legacy('owner/a'), d = legacy('owner/b');
    expect(new Set([a.id, b.id, o.id, c.id, d.id]).size).toBe(5);
    expect([a, b, o, c, d].map(r => (r as { duplicate?: true }).duplicate)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect([files().length, rows()]).toEqual([5, 5]);
  });
});
