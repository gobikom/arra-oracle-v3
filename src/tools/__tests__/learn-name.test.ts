/**
 * arra-oracle-v3#140: one test per boundary case B1-B10 (T1-T10), T11-T13 from #162 review R1,
 * and T14-T17 for the byte-compared collision walk (plan Amendment 12:45).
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
import { learnErrorResponse } from '../../routes/knowledge.ts';
import { HASH_LENGTHS, LearningFileMissingError, LearningWriteInProgressError, learningSlug, storeLearning, writeLearningExclusive, type StoreLearningOps } from '../learn-name.ts';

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
/** storeLearning over files in tmp and an in-memory id → source_file map. */
function store(content: string, rowsById: Map<string, string>, over: Partial<StoreLearningOps> = {}) {
  return storeLearning({ dateStr: '2026-12-07', pattern: 'p', content,
    locate: filename => ({ filePath: path.join(tmp, filename), sourceFile: filename }),
    resolve: f => path.join(tmp, f),
    lookup: id => rowsById.get(id) ?? null,
    insert: (id, f) => { rowsById.set(id, f); }, ...over });
}
const ids = (r: { id: string }[]) => r.map(x => x.id.slice(x.id.lastIndexOf('-') + 1));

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
    // The winner stores between our lookup and our insert, at our file (loser) or at its own (winner's file kept).
    for (const winnerFile of [null, 'w.md']) {
      const rowsById = new Map<string, string>();
      if (winnerFile) fs.writeFileSync(path.join(tmp, winnerFile), 'b');
      const r = store('b', rowsById, { insert: (id, f) => { rowsById.set(id, winnerFile ?? f); throw constraint(); } });
      expect(r).toMatchObject({ duplicate: true, file: winnerFile ?? r.file });
      expect(fs.readFileSync(path.join(tmp, r.file), 'utf-8')).toBe('b');
      expect(fs.readdirSync(tmp).filter(n => n.startsWith('2026')).length).toBe(winnerFile ? 0 : 1);
      if (!winnerFile) fs.unlinkSync(path.join(tmp, r.file));
    }
  });

  it('T5 (B5): concurrent different calls with one prefix: both stored', async () => {
    const [a, b] = await Promise.all([`${P}first`, `${P}second`].map(async pattern => learn({ pattern })));
    expect(a.id).not.toBe(b.id);
    expect([files().length, rows()]).toEqual([2, 2]);
  });

  it('T6 (B6): vault projects get distinct names; a vault duplicate compares the vault file; unreadable is explicit', () => {
    const vault = path.join(tmp, 'vault');
    useVault(vault);
    const a = learn({ pattern: `${P}shared`, project: 'owner/a' }), b = learn({ pattern: `${P}shared`, project: 'owner/b' });
    expect(a.id).not.toBe(b.id);
    expect(a.file.startsWith('github.com/owner/a/')).toBe(true);
    for (const r of [a, b]) expect(fs.existsSync(path.join(vault, r.file))).toBe(true);
    expect(learn({ pattern: `${P}shared`, project: 'owner/a' })).toMatchObject({ duplicate: true, id: a.id, file: a.file });
    useVault(null); // same rendered content, but the stored vault file is not reachable from here
    expect(() => learn({ pattern: `${P}shared`, project: 'owner/a' })).toThrow(LearningFileMissingError);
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

  it('T8 (B8): different bytes at the name: never overwritten, next hash length; a partial write throws', () => {
    const probe = store('mine', new Map());
    fs.writeFileSync(path.join(tmp, probe.file), 'theirs'); // an orphan file with no row holds our L=8 name
    const rowsById = new Map<string, string>();
    const r = store('mine', rowsById);
    expect([r.duplicate, ids([probe, r]).map(h => h.length), fs.readFileSync(path.join(tmp, probe.file), 'utf-8')]).toEqual([false, [8, 16], 'theirs']);
    fs.writeFileSync(path.join(tmp, probe.file), 'mi'); // a prefix of ours: a concurrent write in progress
    expect(() => store('mine', new Map())).toThrow(/being written by another call; retry/);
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
  it('T14: forced L=8 collision: B lands at L=16, A untouched, both re-submissions are duplicates', () => {
    const hash = (c: string) => 'aaaaaaaa' + (c.includes('doc-A') ? '1' : '2').repeat(56);
    const d = { ...deps, hash };
    const a = learn({ pattern: `${P}doc-A` }, d), b = learn({ pattern: `${P}doc-B` }, d);
    const aBytes = fs.readFileSync(path.join(deps.repoRoot, a.file), 'utf-8');
    expect(ids([a, b])).toEqual(['aaaaaaaa', 'aaaaaaaa22222222']);
    expect([a.duplicate, b.duplicate, files().length, rows()]).toEqual([undefined, undefined, 2, 2]);
    expect(learn({ pattern: `${P}doc-B` }, d)).toMatchObject({ duplicate: true, id: b.id, file: b.file });
    expect(learn({ pattern: `${P}doc-A` }, d)).toMatchObject({ duplicate: true, id: a.id, file: a.file });
    expect([fs.readFileSync(path.join(deps.repoRoot, a.file), 'utf-8'), files().length, rows()]).toEqual([aBytes, 2, 2]);
  });

  it('T15: a concurrent winner stores different bytes under our L=8 id: ours is removed there and stored at L=16', () => {
    fs.writeFileSync(path.join(tmp, 'other.md'), 'theirs');
    const rowsById = new Map<string, string>();
    let first = true;
    const r = store('mine', rowsById, { insert: (id, f) => {
      if (first) { first = false; rowsById.set(id, 'other.md'); throw constraint(); }
      rowsById.set(id, f);
    } });
    expect([r.duplicate, ids([r])[0].length, rowsById.size]).toEqual([false, 16, 2]);
    expect(fs.readdirSync(tmp).filter(n => n.endsWith('.md')).sort()).toEqual([r.file, 'other.md'].sort()); // our L=8 file is gone, theirs kept
    expect(fs.readFileSync(path.join(tmp, 'other.md'), 'utf-8')).toBe('theirs');
  });

  it('T16: the row exists but its file is missing: explicit LearningFileMissingError, never duplicate (#164)', () => {
    const a = learn({ pattern: `${P}gone` });
    fs.unlinkSync(path.join(deps.repoRoot, a.file));
    const err = (() => { try { learn({ pattern: `${P}gone` }); } catch (e) { return e; } })();
    expect(err).toBeInstanceOf(LearningFileMissingError);
    expect(err).toMatchObject({ id: a.id, file: a.file });
    expect([files(), rows()]).toEqual([[], 1]);
  });

  it('T17: different bytes at every hash length: explicit throw, nothing written, no orphan', () => {
    const d = { ...deps, hash: () => 'f'.repeat(64) };
    const stored = ['one', 'two', 'three'].map(x => learn({ pattern: `${P}${x}` }, d));
    expect(ids(stored).map(h => h.length)).toEqual([...HASH_LENGTHS]);
    expect(() => learn({ pattern: `${P}four` }, d)).toThrow(/at every hash length \(8, 16, 64\)/);
    expect([files().length, rows()]).toEqual([3, 3]);
  });

  describe('#166 write and error-path hardening', () => {
    const failing = { writeFileSync: (fd: number) => { fs.writeSync(fd, 'par'); throw Object.assign(new Error('ENOSPC: no space left'), { code: 'ENOSPC' }); } };

    it('T18 (a): a write failing after open leaves no file; an immediate retry stores one file + one row', () => {
      const f = path.join(tmp, 'x.md');
      expect(() => writeLearningExclusive(f, 'full content', failing)).toThrow(/ENOSPC/);
      expect(fs.existsSync(f)).toBe(false);
      const rowsById = new Map<string, string>();
      expect(() => store('mine', rowsById, { locate: n => ({ filePath: path.join(tmp, n), sourceFile: n }) })).not.toThrow();
      expect(fs.readdirSync(tmp).filter(n => n.endsWith('.md')).length).toBe(1);
      expect(rowsById.size).toBe(1);
      expect(writeLearningExclusive(f, 'full content')).toBe('created');
    });

    it('T19 (b): a strict-prefix file throws LearningWriteInProgressError with the absolute path and delete guidance', () => {
      const f = path.join(tmp, 'p.md');
      fs.writeFileSync(f, 'mi');
      let err: unknown;
      try { writeLearningExclusive(f, 'mine'); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(LearningWriteInProgressError);
      expect((err as LearningWriteInProgressError).file).toBe(path.resolve(f));
      expect(path.isAbsolute((err as LearningWriteInProgressError).file)).toBe(true);
      expect((err as Error).message).toContain('delete');
      expect(fs.readFileSync(f, 'utf-8')).toBe('mi'); // another writer's file is never removed
    });

    it('T20 (c): an EEXIST file is never unlinked on identical or different bytes', () => {
      const f = path.join(tmp, 'e.md');
      fs.writeFileSync(f, 'theirs');
      expect(writeLearningExclusive(f, 'mine')).toBe('different');
      expect(writeLearningExclusive(f, 'theirs')).toBe('identical');
      expect(fs.readFileSync(f, 'utf-8')).toBe('theirs');
    });

    it('T21 (d): a removeCreated unlink failure is logged and does not throw', () => {
      const err = spyOn(console, 'error').mockImplementation(() => {});
      const unlink = spyOn(fs, 'unlinkSync').mockImplementation(() => { throw new Error('EPERM'); });
      try {
        expect(() => store('mine', new Map(), { insert: () => { throw new Error('boom'); } })).toThrow('boom');
        expect(err.mock.calls.some(c => String(c[0]).includes('[learn] Failed to remove'))).toBe(true);
      } finally { unlink.mockRestore(); err.mockRestore(); }
    });

    it('T22: a failed write whose cleanup unlink also fails logs it and throws the original message plus the leftover path and delete guidance', () => {
      const err = spyOn(console, 'error').mockImplementation(() => {});
      const unlink = spyOn(fs, 'unlinkSync').mockImplementation(() => { throw new Error('EPERM'); });
      try {
        expect(() => writeLearningExclusive(path.join(tmp, 'z.md'), 'c', failing)).toThrow(/ENOSPC.*could not be removed, delete it/);
        expect(err.mock.calls.some(c => String(c[0]).includes('partial write cleanup failed'))).toBe(true);
      } finally { unlink.mockRestore(); err.mockRestore(); }
    });

    it('T23 (e): /api/learn maps in-progress → 503 + Retry-After, missing file → 409, anything else → null (500)', () => {
      const inProgress = learnErrorResponse(new LearningWriteInProgressError('/v/a.md'));
      expect([inProgress?.status, inProgress?.retryAfter, inProgress?.body]).toEqual([503, '1', { error: expect.stringContaining('delete'), file: '/v/a.md', retryable: true }]);
      const missing = learnErrorResponse(new LearningFileMissingError('learning_x', 'x.md'));
      expect([missing?.status, missing?.body.id, (missing?.body as { file: string }).file]).toEqual([409, 'learning_x', 'x.md']);
      expect(learnErrorResponse(new Error('other'))).toBeNull();
    });
  });
});
