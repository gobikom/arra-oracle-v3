/**
 * arra-oracle-v3#163: twin_rows_propagated must equal the real number of updated twin rows
 * (drizzle bun-sqlite `.run()` is typed void; the count comes from `.returning().all().length`).
 */

import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createDatabase } from '../../db/index.ts';
import { oracleDocuments } from '../../db/schema.ts';
import { handleSupersede } from '../supersede.ts';
import type { ToolContext } from '../types.ts';

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'supersede-twins-'));
  const { db, sqlite } = createDatabase(path.join(tmp, 'oracle.db'));
  const ctx = { db, sqlite } as unknown as ToolContext;
  const doc = (id: string, sourceFile: string) =>
    db.insert(oracleDocuments).values({ id, type: 'learning', sourceFile, concepts: '[]', createdAt: 1, updatedAt: 1, indexedAt: 1 }).run();
  const superseded = () => sqlite.query('SELECT id FROM oracle_documents WHERE superseded_by IS NOT NULL ORDER BY id').all().map((r: any) => r.id);
  return { tmp, sqlite, ctx, doc, superseded };
}

describe('handleSupersede twin propagation (#163)', () => {
  it('reports twin_rows_propagated === number of twin rows actually updated', async () => {
    const { tmp, sqlite, ctx, doc, superseded } = setup();
    try {
      doc('old', 'f.md'); doc('twin1', 'f.md'); doc('twin2', 'f.md'); doc('other', 'g.md'); doc('new', 'n.md');
      const res = await handleSupersede(ctx, { oldId: 'old', newId: 'new', reason: 'r' });
      expect(JSON.parse(res.content[0].text).twin_rows_propagated).toBe(2);
      expect(superseded()).toEqual(['old', 'twin1', 'twin2']);
    } finally { sqlite.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  it('reports 0 when there are no twins', async () => {
    const { tmp, sqlite, ctx, doc, superseded } = setup();
    try {
      doc('old', 'f.md'); doc('new', 'n.md');
      const res = await handleSupersede(ctx, { oldId: 'old', newId: 'new' });
      expect(JSON.parse(res.content[0].text).twin_rows_propagated).toBe(0);
      expect(superseded()).toEqual(['old']);
    } finally { sqlite.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  it('counts only twins not already superseded and leaves them untouched', async () => {
    const { tmp, sqlite, ctx, doc, superseded } = setup();
    try {
      doc('old', 'f.md'); doc('twin1', 'f.md'); doc('twin2', 'f.md'); doc('new', 'n.md');
      sqlite.run("UPDATE oracle_documents SET superseded_by = 'prev' WHERE id = 'twin1'");
      const res = await handleSupersede(ctx, { oldId: 'old', newId: 'new' });
      expect(JSON.parse(res.content[0].text).twin_rows_propagated).toBe(1);
      expect(superseded()).toEqual(['old', 'twin1', 'twin2']);
      const by = (id: string) => (sqlite.query('SELECT superseded_by AS s FROM oracle_documents WHERE id = ?').get(id) as { s: string }).s;
      expect(by('twin1')).toBe('prev');
      expect(by('twin2')).toBe('new');
    } finally { sqlite.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  it('rolls back and rethrows the original error when the twin UPDATE fails', async () => {
    const { tmp, sqlite, ctx, doc, superseded } = setup();
    try {
      doc('old', 'f.md'); doc('twin1', 'f.md'); doc('new', 'n.md');
      sqlite.run("CREATE TRIGGER boom BEFORE UPDATE ON oracle_documents WHEN OLD.id = 'twin1' BEGIN SELECT RAISE(ABORT, 'boom'); END");
      await expect(handleSupersede(ctx, { oldId: 'old', newId: 'new' })).rejects.toThrow('boom');
      expect(superseded()).toEqual([]);
    } finally { sqlite.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});
