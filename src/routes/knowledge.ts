/**
 * Knowledge Routes — /api/learn, /api/handoff, /api/inbox
 */

import type { Hono } from 'hono';
import fs from 'fs';
import path from 'path';
import { REPO_ROOT } from '../config.ts';
import { LearningFileMissingError, LearningWriteInProgressError } from '../tools/learn-name.ts';
import { createLearning, coerceConcepts, syncLearnToVector } from '../tools/learn.ts';
import { db, sqlite } from '../db/index.ts';
import { ensureVectorStoreConnected } from '../vector/factory.ts';

/** Status mapping for known learn-write errors (#166); null means an unexpected error (500, logged). */
export function learnErrorResponse(error: unknown):
  | { status: 503; body: { error: string; file: string; retryable: true }; retryAfter: string }
  | { status: 409; body: { error: string; id: string; file: string }; retryAfter?: undefined }
  | null {
  if (error instanceof LearningWriteInProgressError) {
    return { status: 503, body: { error: error.message, file: error.file, retryable: true }, retryAfter: '1' };
  }
  if (error instanceof LearningFileMissingError) {
    return { status: 409, body: { error: error.message, id: error.id, file: error.file } };
  }
  return null;
}

export function registerKnowledgeRoutes(app: Hono) {
  // Learn — uses shared createLearning() from tools/learn.ts + vector sync
  app.post('/api/learn', async (c) => {
    try {
      const data = await c.req.json();
      if (!data.pattern) {
        return c.json({ error: 'Missing required field: pattern' }, 400);
      }
      const result = createLearning(
        { db, sqlite, repoRoot: REPO_ROOT },
        {
          pattern: data.pattern,
          source: data.source,
          concepts: data.concepts,
          project: data.project,
          ttl: data.ttl,
          origin: data.origin,
        },
      );

      if (!result.success) {
        return c.json(result, 400);
      }
      // A duplicate (#140) is synced again: addDocuments upserts by id, so a failed first sync heals.

      let vectorStore = null;
      try {
        vectorStore = await ensureVectorStoreConnected();
      } catch (err) {
        console.error('[knowledge] Vector store connection failed:', err instanceof Error ? err.message : String(err));
      }

      let content: string;
      try {
        const concepts = coerceConcepts(data.concepts);
        const filePath = path.isAbsolute(result.file)
          ? result.file
          : path.join(REPO_ROOT, result.file);
        content = fs.readFileSync(filePath, 'utf-8').replace(/^---[\s\S]*?---\n*/, '');

        const vectorResult = await syncLearnToVector(
          vectorStore,
          vectorStore ? 'connected' : 'unavailable',
          result,
          content,
          concepts,
        );

        return c.json({
          ...result,
          vector_synced: vectorResult.synced,
          ...(vectorResult.error ? { vector_error: 'vector sync failed' } : {}),
        });
      } catch (readErr) {
        console.error(`[knowledge] Content read failed for ${result.id}:`, readErr instanceof Error ? readErr.message : String(readErr));
        return c.json({ ...result, vector_synced: false, vector_error: 'content read failed' });
      }
    } catch (error) {
      const mapped = learnErrorResponse(error);
      if (mapped) {
        if (mapped.retryAfter) c.header('Retry-After', mapped.retryAfter);
        return c.json(mapped.body, mapped.status);
      }
      console.error('[knowledge] /api/learn failed:', error instanceof Error ? error.message : String(error));
      return c.json({
        error: error instanceof Error ? error.message : 'Unknown error'
      }, 500);
    }
  });

  // Handoff
  app.post('/api/handoff', async (c) => {
    try {
      const data = await c.req.json();
      if (!data.content) {
        return c.json({ error: 'Missing required field: content' }, 400);
      }

      const now = new Date();
      const dateStr = now.toISOString().split('T')[0];
      const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;

      // Generate slug
      const slug = data.slug || data.content
        .substring(0, 50)
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || 'handoff';

      const filename = `${dateStr}_${timeStr}_${slug}.md`;
      const dirPath = path.join(REPO_ROOT, 'ψ/inbox/handoff');
      const filePath = path.join(dirPath, filename);

      fs.mkdirSync(dirPath, { recursive: true });
      fs.writeFileSync(filePath, data.content, 'utf-8');

      return c.json({
        success: true,
        file: `ψ/inbox/handoff/${filename}`,
        message: 'Handoff written.'
      }, 201);
    } catch (error) {
      return c.json({
        error: error instanceof Error ? error.message : 'Unknown error'
      }, 500);
    }
  });

  // Inbox
  app.get('/api/inbox', (c) => {
    const limit = parseInt(c.req.query('limit') || '10');
    const offset = parseInt(c.req.query('offset') || '0');
    const type = c.req.query('type') || 'all';

    const inboxDir = path.join(REPO_ROOT, 'ψ/inbox');
    const results: Array<{ filename: string; path: string; created: string; preview: string; type: string }> = [];

    if (type === 'all' || type === 'handoff') {
      const handoffDir = path.join(inboxDir, 'handoff');
      if (fs.existsSync(handoffDir)) {
        const files = fs.readdirSync(handoffDir)
          .filter(f => f.endsWith('.md'))
          .sort()
          .reverse();

        for (const file of files) {
          const filePath = path.join(handoffDir, file);
          const content = fs.readFileSync(filePath, 'utf-8');
          const dateMatch = file.match(/^(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2})/);
          const created = dateMatch
            ? `${dateMatch[1]}T${dateMatch[2].replace('-', ':')}:00`
            : 'unknown';

          results.push({
            filename: file,
            path: `ψ/inbox/handoff/${file}`,
            created,
            preview: content.substring(0, 500),
            type: 'handoff',
          });
        }
      }
    }

    const total = results.length;
    const paginated = results.slice(offset, offset + limit);

    return c.json({ files: paginated, total, limit, offset });
  });
}
