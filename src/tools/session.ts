/**
 * Session handoff storage and tools.
 *
 * session_handoff saves one row to session_handoffs; session_resume returns the
 * newest row of a project: latest created_at, then latest seq. The text is
 * deliberately kept out of oracle_documents, the FTS index, the vector store
 * and every indexed folder.
 */

import { desc, eq, sql } from 'drizzle-orm';
import { sessionHandoffs } from '../db/schema.ts';
import { scanContent, logThreatBlock, sanitizeOutput } from '../security/threat-scanner.ts';
import { MARKER_NAME_RULE, writeHandoffMarker } from './session-marker.ts';
import type { ToolContext, ToolResponse, SessionHandoffInput, SessionResumeInput, VerifyClaim } from './types.ts';

export const HANDOFF_TYPES = ['checkpoint', 'end', 'start'];
const CLAIM_TYPES = ['threshold', 'github_issue', 'service_state', 'git_age', 'file_exists'];
const CLAIM_KEYS = ['id', 'claim', 'type', 'command', 'expected'] as const;
export const MAX_PROJECT_NAME_LENGTH = 200;
// Checked before the threat scan, so its cost is bounded. Lengths are UTF-16 units.
export const MAX_CONTEXT_LENGTH = 100_000;
export const MAX_CLAIM_FIELD_LENGTH = 2_000;
export const MAX_CLAIMS = 50;
/** `source` of the rows this server saves itself. */
export const NATIVE_SOURCE = 'mcp_session_handoff';

export const sessionHandoffToolDef = {
  name: 'session_handoff',
  description: 'Save session context for the next session to resume. Every call creates a new record.',
  inputSchema: {
    type: 'object',
    properties: {
      context: {
        type: 'string',
        description: `What was done, decisions made, what is pending and what to do next. Max ${MAX_CONTEXT_LENGTH} characters.`
      },
      project: {
        type: 'string',
        description: `Project tag, matched exactly on resume, max ${MAX_PROJECT_NAME_LENGTH} characters. Omit for global context. The local marker file is only written for ${MARKER_NAME_RULE}.`
      },
      handoff_type: {
        type: 'string',
        enum: HANDOFF_TYPES,
        description: 'start, end or checkpoint (default: checkpoint).'
      },
      verify_claims: {
        type: 'array',
        description: `Claims returned by session_resume for the client to verify. Max ${MAX_CLAIMS} claims, ${MAX_CLAIM_FIELD_LENGTH} characters per field.`,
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

export function contextError(context: unknown): string | null {
  if (typeof context !== 'string' || !context.trim()) return 'Text cannot be empty';
  if (context.length > MAX_CONTEXT_LENGTH) {
    return `Text too long (${context.length} chars). Maximum: ${MAX_CONTEXT_LENGTH}`;
  }
  return null;
}

/** Exact tag, no normalisation. Empty means no project. */
export function projectError(project: unknown): string | null {
  if (typeof project !== 'string') return 'Project name must be a string';
  if (project.length > MAX_PROJECT_NAME_LENGTH) {
    return `Project name too long (${project.length} chars). Maximum: ${MAX_PROJECT_NAME_LENGTH}`;
  }
  if (/[\n\r\0]/.test(project)) return 'Project name cannot contain newlines or null bytes';
  return null;
}

/** Keeps only known string fields; returns an error message for a bad claim. */
export function parseClaims(input: unknown): VerifyClaim[] | string {
  if (!Array.isArray(input)) return 'verify_claims must be a list';
  if (input.length > MAX_CLAIMS) return `Too many verify_claims (${input.length}). Maximum: ${MAX_CLAIMS}`;
  const claims: VerifyClaim[] = [];
  for (const [i, item] of input.entries()) {
    const claim: Record<string, string> = {};
    for (const key of [...CLAIM_KEYS, 'staleness']) {
      const value = item?.[key];
      if (key === 'staleness' && (value === undefined || value === null)) continue;
      if (typeof value !== 'string') return `verify_claims item ${i + 1}: "${key}" must be a string`;
      if (value.length > MAX_CLAIM_FIELD_LENGTH) {
        return `verify_claims item ${i + 1}: "${key}" too long (${value.length} chars). Maximum: ${MAX_CLAIM_FIELD_LENGTH}`;
      }
      claim[key] = value;
    }
    if (!CLAIM_TYPES.includes(claim.type)) {
      return `verify_claims item ${i + 1}: type must be one of ${CLAIM_TYPES.join(', ')}`;
    }
    claims.push(claim as unknown as VerifyClaim);
  }
  return claims;
}

/** Threats in the text as stored, or as it reads once resume has sanitized it. */
export function findThreats(text: string) {
  const { threats, sanitized } = scanContent(text, 'session_handoff');
  if (threats.length || sanitized === text) return threats;
  return scanContent(sanitized, 'session_handoff').threats;
}

export async function handleSessionHandoff(ctx: ToolContext, input?: Partial<SessionHandoffInput>): Promise<ToolResponse> {
  const { context, project: rawProject, handoff_type: rawType, verify_claims: rawClaims } = input ?? {};
  const project = rawProject ?? '';
  const handoffType = rawType ?? 'checkpoint';

  const invalid = contextError(context) ?? projectError(project);
  if (invalid) return fail(invalid);
  if (!HANDOFF_TYPES.includes(handoffType)) {
    return fail(`Invalid handoff_type. Must be one of: ${HANDOFF_TYPES.join(', ')}`);
  }
  const text = context as string; // checked by contextError
  const claims = parseClaims(rawClaims ?? []);
  if (typeof claims === 'string') return fail(claims);

  // Claims come back from resume too, so they are scanned like the context.
  for (const field of [text, project, ...claims.flatMap(c => Object.values(c))]) {
    const threats = findThreats(field);
    if (!threats.length) continue;
    const names = threats.map(t => t.name).join(', ');
    // The audit log lives under the repo's ψ/ folder: never pass it handoff text.
    logThreatBlock('[session handoff text withheld]', threats, 'session_handoff');
    console.error(`[MCP:SESSION] save blocked: ${names}`);
    return fail(`Content blocked: ${names}`);
  }

  const id = crypto.randomUUID();
  ctx.db.insert(sessionHandoffs).values({
    id,
    project,
    handoffType,
    context: text,
    verifyClaims: claims.length ? JSON.stringify(claims) : null,
    // Never older than the project's latest row, so a clock that goes backwards
    // cannot hide this save. One statement, so it is atomic across processes.
    createdAt: sql`max(${Date.now()}, coalesce((SELECT max(created_at) FROM session_handoffs WHERE project = ${project}), 0))`,
    source: NATIVE_SOURCE,
  }).run();
  console.error(`[MCP:SESSION] saved id=${id} project=${project} type=${handoffType}`);

  // Only after the insert has committed.
  const warning = writeHandoffMarker(project, text, handoffType, id);
  return reply(`Session Handoff Saved:\n  ID: ${id}${warning ? `\n${warning}` : ''}`);
}

/** Local time without a zone, e.g. 2026-01-31T09:05:00.000 */
function localTimestamp(ms: number): string {
  const offset = new Date(ms).getTimezoneOffset() * 60_000;
  return new Date(ms - offset).toISOString().slice(0, -1);
}

const yamlString = (value: string) =>
  sanitizeOutput(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r]/g, ' ');

/** Null when the stored value is corrupt. */
function readStoredClaims(stored: string): VerifyClaim[] | null {
  try {
    const claims = parseClaims(JSON.parse(stored));
    return typeof claims === 'string' ? null : claims;
  } catch {
    return null; // the caller logs it; the parser message can quote the text
  }
}

// MCP clients may omit `arguments` for a call with no parameters.
export async function handleSessionResume(ctx: ToolContext, input?: SessionResumeInput): Promise<ToolResponse> {
  const project = input?.project ?? '';
  const invalidProject = projectError(project);
  if (invalidProject) return fail(invalidProject);

  const row = ctx.db
    .select()
    .from(sessionHandoffs)
    .where(project ? eq(sessionHandoffs.project, project) : undefined)
    .orderBy(desc(sessionHandoffs.createdAt), desc(sessionHandoffs.seq))
    .limit(1)
    .get();

  if (!row) {
    return reply(project ? `No session handoffs found for project: ${project}` : 'No session handoffs found.');
  }

  const meta = [
    localTimestamp(row.createdAt),
    row.project && `project: ${sanitizeOutput(row.project)}`,
    `type: ${row.handoffType}`,
  ].filter(Boolean).join(', ');
  let text = `Session Context:\n- [session] ${sanitizeOutput(row.context)} (${meta})\n  ID: ${row.id}`;

  const claims = row.verifyClaims ? readStoredClaims(row.verifyClaims) : [];
  if (!claims) {
    console.error(`[MCP:SESSION] unreadable verify_claims in id=${row.id}`);
    text += '\n\n⚠️ verify_claims of this handoff are unreadable';
  } else if (claims.length) {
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
