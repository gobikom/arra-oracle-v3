/** File Routes — /api/file, /api/read, /api/doc/:id, /api/context, /api/graph, /api/logs, /api/plugins */
import type { Hono } from 'hono';
import fs from 'fs';
import path from 'path';
import { desc } from 'drizzle-orm';
import { REPO_ROOT, PLUGINS_DIR } from '../config.ts';
import { db, sqlite, searchLog } from '../db/index.ts';
import { handleGraph } from '../server/handlers.ts';
import { handleRead } from '../tools/read.ts';
import { resolveReadable } from '../tools/readable-path.ts';
import { handleContext } from '../server/context.ts';
import type { ToolContext } from '../tools/types.ts';

export function registerFileRoutes(app: Hono) {
  // Graph
  app.get('/api/graph', (c) => {
    const limit = c.req.query('limit') ? parseInt(c.req.query('limit')!, 10) : undefined;
    return c.json(handleGraph(limit));
  });

  // Context
  app.get('/api/context', (c) => {
    const cwd = c.req.query('cwd');
    return c.json(handleContext(cwd));
  });

  // File - supports cross-repo access via ghq project paths
  app.get('/api/file', async (c) => {
    const filePath = c.req.query('path');
    const project = c.req.query('project'); // ghq-style path: github.com/owner/repo

    if (!filePath) {
      return c.json({ error: 'Missing path parameter' }, 400);
    }

    // SECURITY: Block path traversal attempts
    if (filePath.includes('..') || filePath.includes('\0')) {
      return c.json({ error: 'Invalid path: traversal not allowed' }, 400);
    }

    try {
      const found = resolveReadable(filePath, { repoRoot: REPO_ROOT, project });
      if (found.status === 'refused') {
        return c.json({ error: 'File refused: holds session handoff data' }, 403);
      }
      if (found.status === 'missing') return c.text('File not found', 404);
      return c.text(fs.readFileSync(found.path, 'utf-8'));
    } catch (e) {
      // The message of a file system error names server paths: log it, do not send it.
      console.error('[/api/file] read failed:', e);
      return c.text('Failed to read file', 500);
    }
  });

  app.get('/api/read', async (c) => {
    const file = c.req.query('file');
    const id = c.req.query('id');
    if (!file && !id) {
      return c.json({ error: 'Provide file or id parameter' }, 400);
    }
    const ctx = { db, sqlite, repoRoot: REPO_ROOT } as Pick<ToolContext, 'db' | 'sqlite' | 'repoRoot'>;
    const result = await handleRead(ctx as ToolContext, {
      file: file || undefined,
      id: id || undefined,
    });
    const text = result.content[0]?.text || '{}';
    if (result.isError) {
      return c.json(JSON.parse(text), 404);
    }
    return c.json(JSON.parse(text));
  });

  app.get('/api/doc/:id', (c) => {
    const docId = c.req.param('id');
    try {
      const row = sqlite.prepare(`
        SELECT d.id, d.type, d.source_file, d.concepts, d.project, f.content
        FROM oracle_documents d
        JOIN oracle_fts f ON d.id = f.id
        WHERE d.id = ?
      `).get(docId) as any;

      if (!row) {
        return c.json({ error: 'Document not found' }, 404);
      }

      return c.json({
        id: row.id,
        type: row.type,
        content: row.content,
        source_file: row.source_file,
        concepts: JSON.parse(row.concepts || '[]'),
        project: row.project
      });
    } catch (e: any) {
      return c.json({ error: e.message }, 500);
    }
  });

  app.get('/api/logs', (c) => {
    try {
      const limit = parseInt(c.req.query('limit') || '20');
      const logs = db.select({
        query: searchLog.query,
        type: searchLog.type,
        mode: searchLog.mode,
        results_count: searchLog.resultsCount,
        search_time_ms: searchLog.searchTimeMs,
        created_at: searchLog.createdAt,
        project: searchLog.project
      })
        .from(searchLog)
        .orderBy(desc(searchLog.createdAt))
        .limit(limit)
        .all();
      return c.json({ logs, total: logs.length });
    } catch (e) {
      return c.json({ logs: [], error: 'Log table not found' });
    }
  });

  app.get('/api/plugins', (c) => {
    try {
      if (!fs.existsSync(PLUGINS_DIR)) return c.json({ plugins: [] });
      const files = fs.readdirSync(PLUGINS_DIR).filter(f => f.endsWith('.wasm'));
      const plugins = files.map(f => {
        const stat = fs.statSync(path.join(PLUGINS_DIR, f));
        return { name: f.replace('.wasm', ''), file: f, size: stat.size, modified: stat.mtime.toISOString() };
      });
      return c.json({ plugins });
    } catch (e: any) {
      return c.json({ plugins: [], error: e.message });
    }
  });

  app.get('/api/plugins/:name', (c) => {
    const name = c.req.param('name');
    // The parameter arrives decoded, so it may carry separators.
    if (name !== path.basename(name) || name.includes('\\') || name.includes('\0')) {
      return c.json({ error: 'Plugin not found' }, 404);
    }
    const file = name.endsWith('.wasm') ? name : `${name}.wasm`;
    const filePath = path.join(PLUGINS_DIR, file);
    if (!fs.existsSync(filePath)) return c.json({ error: 'Plugin not found' }, 404);
    const buf = fs.readFileSync(filePath);
    return new Response(buf, { headers: { 'Content-Type': 'application/wasm' } });
  });
}
