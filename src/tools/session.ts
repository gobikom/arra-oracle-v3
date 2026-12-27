/**
 * Session handoff storage and tools.
 *
 * session_handoff saves one row to session_handoffs; session_resume returns the
 * newest row of a project. The text is deliberately kept out of
 * oracle_documents, the FTS index, the vector store and every indexed folder.
 */

import { desc, eq } from 'drizzle-orm';
import { sessionHandoffs } from '../db/schema.ts';
import { scanContent, logThreatBlock, sanitizeOutput } from '../security/threat-scanner.ts';
import { writeHandoffMarker } from './session-marker.ts';
import type { ToolContext, ToolResponse, SessionHandoffInput, SessionResumeInput, VerifyClaim } from './types.ts';

const HANDOFF_TYPES = ['checkpoint', 'end', 'start'];
const CLAIM_TYPES = ['threshold', 'github_issue', 'service_state', 'git_age', 'file_exists'];
const CLAIM_KEYS = ['id', 'claim', 'type', 'command', 'expected'] as const;
const MAX_PROJECT_NAME_LENGTH = 200;

export const sessionHandoffToolDef = {
  name: 'session_handoff',
  description: 'Save session context for the next session to resume. Every call creates a new record.',
  inputSchema: {
    type: 'object',
    properties: {
      context: {
        type: 'string',
        description: 'What was done, decisions made, what is pending and what to do next.'
      },
      project: {
        type: 'string',
        description: 'Project tag, matched exactly on resume. Omit for global context.'
      },
      handoff_type: {
        type: 'string',
        enum: HANDOFF_TYPES,
        description: 'start, end or checkpoint (default: checkpoint).'
      },
      verify_claims: {
        type: 'array',
        description: 'Claims returned by session_resume for the client to verify.',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            claim: { type: 'string' },
            type: { type: 'string', enum: CLAIM_TYPES },
            command: { type: 'string' },
            expected: { type: 'string' },
            staleness: { type: 'string' }
          },
          required: [...CLAIM_KEYS]
        }
      }
    },
    required: ['context']
  }
};

export const sessionResumeToolDef = {
  name: 'session_resume',
  description: 'Get the most recently saved session handoff, for one project or across all projects.',
  inputSchema: {
    type: 'object',
    properties: {
      project: {
        type: 'string',
        description: 'Project tag, matched exactly. Omit for the newest handoff overall.'
      }
    }
  }
};

const reply = (text: string): ToolResponse => ({ content: [{ type: 'text', text }] });
const fail = (text: string): ToolResponse => ({ ...reply(`❌ ${text}`), isError: true });

/** Exact tag, no normalisation. Empty means no project. */
function projectError(project: unknown): string | null {
  if (typeof project !== 'string') return 'Project name must be a string';
  if (project.length > MAX_PROJECT_NAME_LENGTH) {
    return `Project name too long (${project.length} chars). Maximum: ${MAX_PROJECT_NAME_LENGTH}`;
  }
  if (/[\n\r\0]/.test(project)) return 'Project name cannot contain newlines or null bytes';
  return null;
}

/** Keeps only known string fields; returns an error message for a bad claim. */
function parseClaims(input: unknown): VerifyClaim[] | string {
  if (!Array.isArray(input)) return 'verify_claims must be a list';
  const claims: VerifyClaim[] = [];
  for (const [i, item] of input.entries()) {
    const claim: Record<string, string> = {};
    for (const key of [...CLAIM_KEYS, 'staleness']) {
      const value = item?.[key];
      if (key === 'staleness' && (value === undefined || value === null)) continue;
      if (typeof value !== 'string') return `verify_claims item ${i + 1}: "${key}" must be a string`;
      claim[key] = value;
    }
    if (!CLAIM_TYPES.includes(claim.type)) {
      return `verify_claims item ${i + 1}: type must be one of ${CLAIM_TYPES.join(', ')}`;
    }
    claims.push(claim as unknown as VerifyClaim);
  }
  return claims;
}

export async function handleSessionHandoff(ctx: ToolContext, input: SessionHandoffInput): Promise<ToolResponse> {
  const { context, project: rawProject, handoff_type: rawType, verify_claims: rawClaims } = input;
  const project = rawProject ?? '';
  const handoffType = rawType ?? 'checkpoint';

  if (typeof context !== 'string' || !context.trim()) return fail('Text cannot be empty');
  const invalidProject = projectError(project);
  if (invalidProject) return fail(invalidProject);
  if (!HANDOFF_TYPES.includes(handoffType)) {
    return fail(`Invalid handoff_type. Must be one of: ${HANDOFF_TYPES.join(', ')}`);
  }
  const claims = parseClaims(rawClaims ?? []);
  if (typeof claims === 'string') return fail(claims);

  // Claims come back from resume too, so they are scanned like the context.
  for (const text of [context, project, ...claims.flatMap(c => Object.values(c))]) {
    const scan = scanContent(text, 'session_handoff');
    if (scan.safe) continue;
    // The audit log lives under the repo's ψ/ folder: never pass it handoff text.
    logThreatBlock('[session handoff text withheld]', scan.threats, 'session_handoff');
    return fail(`Content blocked: ${scan.threats.map(t => t.name).join(', ')}`);
  }

  const id = crypto.randomUUID();
  ctx.db.insert(sessionHandoffs).values({
    id,
    project,
    handoffType,
    context,
    verifyClaims: claims.length ? JSON.stringify(claims) : null,
    createdAt: Date.now(),
    source: 'mcp_session_handoff',
  }).run();
  console.error(`[MCP:SESSION] saved id=${id} project=${project} type=${handoffType}`);

  // Only after the insert has committed.
  const warning = writeHandoffMarker(project, context, handoffType, id);
  return reply(`Session Handoff Saved:\n  ID: ${id}${warning ? `\n${warning}` : ''}`);
}

/** Local time without a zone, e.g. 2026-01-31T09:05:00.000 */
function localTimestamp(ms: number): string {
  const offset = new Date(ms).getTimezoneOffset() * 60_000;
  return new Date(ms - offset).toISOString().slice(0, -1);
}

const yamlString = (value: string) =>
  sanitizeOutput(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r]/g, ' ');

// MCP clients may omit `arguments` for a call with no parameters.
export async function handleSessionResume(ctx: ToolContext, input: SessionResumeInput = {}): Promise<ToolResponse> {
  const project = input.project ?? '';
  const invalidProject = projectError(project);
  if (invalidProject) return fail(invalidProject);

  const row = ctx.db
    .select()
    .from(sessionHandoffs)
    .where(project ? eq(sessionHandoffs.project, project) : undefined)
    .orderBy(desc(sessionHandoffs.seq))
    .limit(1)
    .get();

  if (!row) {
    return reply(project ? `No session handoffs found for project: ${project}` : 'No session handoffs found.');
  }

  const meta = [
    localTimestamp(row.createdAt),
    row.project && `project: ${row.project}`,
    `type: ${row.handoffType}`,
  ].filter(Boolean).join(', ');
  let text = `Session Context:\n- [session] ${sanitizeOutput(row.context)} (${meta})\n  ID: ${row.id}`;

  const claims: VerifyClaim[] = row.verifyClaims ? JSON.parse(row.verifyClaims) : [];
  if (claims.length) {
    const lines = claims.flatMap(claim => [
      `  - id: "${yamlString(claim.id)}"`,
      `    claim: "${yamlString(claim.claim)}"`,
      `    type: ${claim.type}`,
      `    command: "${yamlString(claim.command)}"`,
      `    expected: "${yamlString(claim.expected)}"`,
      ...(claim.staleness ? [`    staleness: "${yamlString(claim.staleness)}"`] : []),
    ]);
    text += `\n\nverify_claims:\n${lines.join('\n')}`;
  }

  return reply(text);
}
