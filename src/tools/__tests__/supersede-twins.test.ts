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
});
