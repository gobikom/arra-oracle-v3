/**
 * Oracle Learn Handler
 *
 * Add new patterns/learnings to the knowledge base.
 * Exports normalizeProject and extractProjectFromSource for testability.
 */

import path from 'path';
import fs from 'fs';
import { eq } from 'drizzle-orm';
import { oracleDocuments, learnLog } from '../db/schema.ts';
import { learningName, storeLearning } from './learn-name.ts';
import { detectProject } from '../server/project-detect.ts';
import { getVaultPsiRoot } from '../vault/handler.ts';
import type { ToolContext, ToolResponse, OracleLearnInput } from './types.ts';
import type { VectorStoreAdapter } from '../vector/types.ts';
import { scanContent, logThreatBlock } from '../security/threat-scanner.ts';

// ============================================================================
// TTL Helpers (Issue #4)
// ============================================================================

/** Default TTL by title pattern prefix */
const TTL_PATTERNS: [RegExp, number][] = [
  [/^\[score-output\]/i, 7],
  [/^\[infra-health\]/i, 7],
  [/^\[remediation-audit\]/i, 14],
  [/^\[daily-goal\]/i, 7],
  [/^\[goal-carryover\]/i, 7],
  [/^\[retro\]/i, 30],
];

/** Parse TTL string like "7d" → number of days, or null if invalid */
export function parseTtl(ttl: string | undefined | null): number | null {
  if (!ttl) return null;
  const match = ttl.match(/^(\d+)d$/);
  if (!match) return null;
  const days = parseInt(match[1], 10);
  if (days <= 0 || days > 365) return null;
  return days;
}

/** Get default TTL in days based on title pattern prefix, or null for permanent */
export function defaultTtlDays(title: string): number | null {
  for (const [pattern, days] of TTL_PATTERNS) {
    if (pattern.test(title)) return days;
  }
  return null;
}

/** Coerce concepts to string[] — handles string, array, or undefined from MCP input */
export function coerceConcepts(concepts: unknown): string[] {
  if (Array.isArray(concepts)) return concepts.map(String);
  if (typeof concepts === 'string') return concepts.split(',').map(s => s.trim()).filter(Boolean);
  return [];
}

export const learnToolDef = {
  name: 'arra_learn',
  description: 'Add a new pattern or learning to the Oracle knowledge base. Creates a markdown file in ψ/memory/learnings/ and indexes it.',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'The pattern or learning to add (can be multi-line)'
      },
      source: {
        type: 'string',
        description: 'Optional source attribution (defaults to "Oracle Learn")'
      },
      concepts: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional concept tags (e.g., ["git", "safety", "trust"])'
      },
      project: {
        type: 'string',
        description: 'Source project. Accepts: "github.com/owner/repo", "owner/repo", local path with ghq/Code prefix, or GitHub URL. Auto-normalized to "github.com/owner/repo" format.'
      },
      ttl: {
        type: 'string',
        description: 'Optional TTL for auto-expiry (e.g. "7d", "14d", "30d"). Auto-assigned by title pattern if omitted: [score-output]=7d, [infra-health]=7d, [remediation-audit]=14d, [daily-goal]=7d, [goal-carryover]=7d, [retro]=30d. No TTL = permanent.'
      }
    },
    required: ['pattern']
  }
};

// ============================================================================
// Pure helper functions (exported for testing)
// ============================================================================

/**
 * Normalize project input to "github.com/owner/repo" format.
 * Accepts: github.com/owner/repo, owner/repo, GitHub URLs, local ghq paths.
 */
export function normalizeProject(input?: string): string | null {
  if (!input) return null;

  // Already normalized
  if (input.match(/^github\.com\/[^\/]+\/[^\/]+$/)) {
    return input.toLowerCase();
  }

  // GitHub URL
  const urlMatch = input.match(/https?:\/\/github\.com\/([^\/]+\/[^\/]+)/);
  if (urlMatch) return `github.com/${urlMatch[1].replace(/\.git$/, '')}`.toLowerCase();

  // Local path with github.com
  const pathMatch = input.match(/github\.com\/([^\/]+\/[^\/]+)/);
  if (pathMatch) return `github.com/${pathMatch[1]}`.toLowerCase();

  // Short format: owner/repo
  const shortMatch = input.match(/^([^\/\s]+\/[^\/\s]+)$/);
  if (shortMatch) return `github.com/${shortMatch[1]}`.toLowerCase();

  return null;
}

/**
 * Extract project from source field (fallback).
 * Handles "arra_learn from github.com/owner/repo" and "rrr: org/repo" formats.
 */
export function extractProjectFromSource(source?: string): string | null {
  if (!source) return null;

  const oracleLearnMatch = source.match(/from\s+(github\.com\/[^\/\s]+\/[^\/\s]+)/);
  if (oracleLearnMatch) return oracleLearnMatch[1].toLowerCase();

  const rrrMatch = source.match(/^rrr:\s*([^\/\s]+\/[^\/\s]+)/);
  if (rrrMatch) return `github.com/${rrrMatch[1]}`.toLowerCase();

  const directMatch = source.match(/(github\.com\/[^\/\s]+\/[^\/\s]+)/);
  if (directMatch) return directMatch[1].toLowerCase();

  return null;
}

// ============================================================================
// Shared Core Logic — used by both MCP handler and HTTP route
// ============================================================================

export interface LearnDeps {
  db: ToolContext['db'];
  sqlite: ToolContext['sqlite'];
  repoRoot: string;
}

export interface LearnInput {
  pattern: string;
  source?: string;
  concepts?: string[] | string;
  project?: string;
  ttl?: string;
  origin?: string;
}

export interface LearnResultSuccess {
  success: true;
  file: string;
  id: string;
  ttl?: string;
  expires_at?: string;
  message: string;
  /** Byte-identical content was already stored: nothing new was written (#140). */
  duplicate?: true;
}

export interface LearnResultBlocked {
  success: false;
  blocked: true;
  message: string;
}

export type LearnResult = LearnResultSuccess | LearnResultBlocked;

export function createLearning(deps: LearnDeps, input: LearnInput): LearnResult {
  const { pattern, source, ttl, origin } = input;

  const scan = scanContent(pattern, 'arra_learn');
  if (!scan.safe) {
    logThreatBlock(pattern, scan.threats, 'arra_learn');
    return {
      success: false,
      blocked: true,
      message: `Content blocked by threat scanner: ${scan.threats.map(t => t.name).join(', ')}`,
    };
  }

  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];

  // Resolve vault root for central writes
  const vault = getVaultPsiRoot();
  if ('needsInit' in vault) console.error(`[Vault] ${vault.hint}`);
  const vaultRoot = 'path' in vault ? vault.path : null;

  const project = normalizeProject(input.project)
    || extractProjectFromSource(source)
    || detectProject(deps.repoRoot);
  const projectDir = (project || '_universal').toLowerCase();

  const title = pattern.split('\n')[0].substring(0, 80);
  const conceptsList = coerceConcepts(input.concepts);
  const ttlDays = parseTtl(ttl) ?? defaultTtlDays(title);
  const expiresAt = ttlDays ? now.getTime() + (ttlDays * 86400000) : null;
  const frontmatter = [
    '---',
    `title: ${title}`,
    conceptsList.length > 0 ? `tags: [${conceptsList.join(', ')}]` : 'tags: []',
    `created: ${dateStr}`,
    `source: ${source || 'Oracle Learn'}`,
    ...(project ? [`project: ${project}`] : []),
    ...(ttlDays ? [`ttl: ${ttlDays}d`] : []),
    ...(expiresAt ? [`expires: ${new Date(expiresAt).toISOString().split('T')[0]}`] : []),
    '---',
    '',
    `# ${title}`,
    '',
    pattern,
    '',
    '---',
    '*Added via Oracle Learn*',
    ''
  ].join('\n');

  // #140: the name carries the content hash, so distinct learnings never collide.
  const { filename, id } = learningName(dateStr, pattern, frontmatter);

  let filePath: string;
  let sourceFileRel: string;
  if (vaultRoot) {
    const dir = path.join(vaultRoot, projectDir, 'ψ', 'memory', 'learnings');
    fs.mkdirSync(dir, { recursive: true });
    filePath = path.join(dir, filename);
    sourceFileRel = `${projectDir}/ψ/memory/learnings/${filename}`;
  } else {
    const dir = path.join(deps.repoRoot, 'ψ/memory/learnings');
    fs.mkdirSync(dir, { recursive: true });
    filePath = path.join(dir, filename);
    sourceFileRel = `ψ/memory/learnings/${filename}`;
  }

  const stored = storeLearning({
    filePath,
    sourceFile: sourceFileRel,
    content: frontmatter,
    lookup: () => deps.db.select({ sourceFile: oracleDocuments.sourceFile })
      .from(oracleDocuments).where(eq(oracleDocuments.id, id)).get()?.sourceFile ?? null,
    insert: () => deps.sqlite.transaction(() => {
      deps.db.insert(oracleDocuments).values({
        id,
        type: 'learning',
        sourceFile: sourceFileRel,
        concepts: JSON.stringify(conceptsList),
        createdAt: now.getTime(),
        updatedAt: now.getTime(),
        indexedAt: now.getTime(),
        origin: origin || null,
        project,
        createdBy: 'arra_learn',
        expiresAt,
        ttlDays,
      }).run();

      deps.sqlite.prepare(`
        INSERT INTO oracle_fts (id, content, concepts)
        VALUES (?, ?, ?)
      `).run(id, frontmatter, conceptsList.join(' '));
    })(),
  });
  if (stored.duplicate) {
    return { success: true, duplicate: true, file: stored.file, id, message: 'Identical learning already stored' };
  }

  // Log the learning (was lost during createLearning refactor)
  try {
    deps.db.insert(learnLog).values({
      documentId: id,
      patternPreview: pattern.substring(0, 100),
      source: source || 'Oracle Learn',
      concepts: JSON.stringify(conceptsList),
      createdAt: now.getTime(),
      project: project || null,
    }).run();
  } catch (e) {
    console.error(`[learn] Failed to write learnLog for ${id}:`, e instanceof Error ? e.message : String(e));
  }

  return {
    success: true,
    file: sourceFileRel,
    id,
    ...(ttlDays ? { ttl: `${ttlDays}d`, expires_at: new Date(expiresAt!).toISOString() } : {}),
    message: `Pattern added to Oracle knowledge base${vaultRoot ? ' (vault)' : ''}${ttlDays ? ` (expires in ${ttlDays} days)` : ''}`,
  };
}

// ============================================================================
// Vector Store Sync — write learning to vector store with retry
// ============================================================================

const VECTOR_RETRY_DELAYS = [1000, 4000, 16000];

export async function syncLearnToVector(
  vectorStore: VectorStoreAdapter | null,
  vectorStatus: string,
  result: LearnResultSuccess,
  content: string,
  concepts: string[],
): Promise<{ synced: boolean; error?: string }> {
  if (!vectorStore || vectorStatus !== 'connected') {
    return { synced: false, error: `vector store not ready (status: ${vectorStatus ?? 'null'})` };
  }

  const doc = {
    id: result.id,
    document: content,
    metadata: {
      type: 'learning' as const,
      source_file: result.file,
      concepts: concepts.join(','),
    },
  };

  let lastError = '';
  for (let attempt = 0; attempt < VECTOR_RETRY_DELAYS.length + 1; attempt++) {
    try {
      await vectorStore.addDocuments([doc]);
      console.log(`[learn] Vector sync OK: ${result.id}`);
      return { synced: true };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < VECTOR_RETRY_DELAYS.length) {
        console.warn(`[learn] Vector write attempt ${attempt + 1} failed: ${lastError} — retrying in ${VECTOR_RETRY_DELAYS[attempt]}ms`);
        await new Promise(r => setTimeout(r, VECTOR_RETRY_DELAYS[attempt]));
      }
    }
  }
  console.error(`[learn] Vector write failed after ${VECTOR_RETRY_DELAYS.length + 1} attempts: ${lastError}`);
  return { synced: false, error: lastError };
}

// ============================================================================
// MCP Handler — wraps createLearning in ToolResponse + vector sync
// ============================================================================

export async function handleLearn(ctx: ToolContext, input: OracleLearnInput): Promise<ToolResponse> {
  const result = createLearning(
    { db: ctx.db, sqlite: ctx.sqlite, repoRoot: ctx.repoRoot },
    input,
  );

  if (!result.success) {
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      isError: true,
    };
  }

  // Identical content was synced to the vector store when it was first stored (#140).
  if (result.duplicate) {
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  let content: string;
  try {
    content = fs.readFileSync(
      path.isAbsolute(result.file)
        ? result.file
        : path.join(ctx.repoRoot, result.file),
      'utf-8',
    ).replace(/^---[\s\S]*?---\n*/, '');
  } catch (readErr) {
    const msg = readErr instanceof Error ? readErr.message : String(readErr);
    console.error(`[learn] sqlite write OK (id=${result.id}) but content read failed: ${msg}`);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ...result, vector_synced: false, vector_error: `content_read_failed: ${msg}` }, null, 2)
      }]
    };
  }

  const concepts = coerceConcepts(input.concepts);
  const vectorResult = await syncLearnToVector(
    ctx.vectorStore,
    ctx.vectorStatus,
    result,
    content,
    concepts,
  );

  const output = {
    ...result,
    vector_synced: vectorResult.synced,
    ...(vectorResult.error ? { vector_error: vectorResult.error } : {}),
  };

  return {
    content: [{
      type: 'text',
      text: JSON.stringify(output, null, 2)
    }]
  };
}
