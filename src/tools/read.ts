/**
 * Oracle Read Handler
 *
 * Read full document content by file path or document ID.
 * Resolves vault paths, ghq paths, and symlinks server-side.
 */

import fs from 'fs';
import { resolveReadable } from './readable-path.ts';
import type { ToolContext, ToolResponse, OracleReadInput } from './types.ts';
import { sanitizeOutput } from '../security/threat-scanner.ts';

export { holdsSessionText } from './readable-path.ts';

export const readToolDef = {
  name: 'arra_read',
  description: 'Read full content of an Oracle document by file path or document ID. Use after arra_search to retrieve complete file contents. Resolves vault paths, ghq paths, and symlinks server-side.',
  inputSchema: {
    type: 'object',
    properties: {
      file: {
        type: 'string',
        description: 'Source file path from search results (e.g., "ψ/memory/learnings/file.md" or "github.com/org/repo/ψ/...")',
      },
      id: {
        type: 'string',
        description: 'Document ID from arra_search results. Looks up source_file from DB.',
      },
    },
  },
};

export async function handleRead(ctx: ToolContext, input: OracleReadInput): Promise<ToolResponse> {
  const { file, id } = input;

  if (!file && !id) {
    return {
      content: [{ type: 'text', text: JSON.stringify({ error: 'Provide file or id parameter' }) }],
      isError: true,
    };
  }

  let sourceFile = file;
  let project: string | null = null;

  // ID lookup: resolve source_file from DB
  if (id) {
    const row = ctx.sqlite.prepare(
      'SELECT source_file, project FROM oracle_documents WHERE id = ?'
    ).get(id) as { source_file: string; project: string | null } | null;

    if (!row) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: `Document not found: ${id}` }) }],
        isError: true,
      };
    }
    sourceFile = sourceFile || row.source_file;
    project = row.project;
  }

  const found = resolveReadable(sourceFile!, { repoRoot: ctx.repoRoot });
  const refused = found.status === 'refused';

  // File found on disk
  if (found.status === 'ok') {
    const content = sanitizeOutput(fs.readFileSync(found.path, 'utf-8'));
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          content,
          source_file: sourceFile,
          resolved_path: found.path,
          source: 'file',
          ...(project ? { project } : {}),
        }),
      }],
    };
  }

  // Fallback: try FTS indexed content (if we have an id)
  if (id) {
    const ftsRow = ctx.sqlite.prepare(
      'SELECT content FROM oracle_fts WHERE id = ?'
    ).get(id) as { content: string } | null;

    if (ftsRow) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            content: ftsRow.content,
            source_file: sourceFile,
            resolved_path: null,
            source: 'fts_cache',
            ...(project ? { project } : {}),
          }),
        }],
      };
    }
  }

  return {
    content: [{
      type: 'text',
      text: JSON.stringify({
        error: refused
          ? `File refused: ${sourceFile} holds session handoff data`
          : `File not found: ${sourceFile}`,
        source_file: sourceFile,
        ...(project ? { project } : {}),
      }),
    }],
    isError: true,
  };
}
