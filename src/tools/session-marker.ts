/**
 * Freshness marker for session_handoff.
 *
 * Writes ~/.task-state/<project>/handoff-mcp.md after a handoff is saved, for
 * hooks that can only read files. Strict rules: never throws, never creates
 * directories, never follows symlinks. A skip or failure does not change the
 * outcome of the handoff, which is already committed.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const MARKER_PROJECT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const MARKER_FILE = 'handoff-mcp.md';
export const MARKER_MAX_BYTES = 64 * 1024;
const TRUNCATED_SUFFIX = '\n…[truncated]\n';

/** Cap at MARKER_MAX_BYTES without splitting a multibyte character. */
function capBytes(body: string): Buffer {
  const encoded = Buffer.from(body, 'utf-8');
  if (encoded.length <= MARKER_MAX_BYTES) return encoded;
  let end = MARKER_MAX_BYTES - Buffer.byteLength(TRUNCATED_SUFFIX);
  while (end > 0 && (encoded[end] & 0xc0) === 0x80) end--; // continuation byte
  return Buffer.concat([encoded.subarray(0, end), Buffer.from(TRUNCATED_SUFFIX)]);
}

/** lstat that reports a missing path as null instead of throwing. */
function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Returns null on success or silent skip, or a one-line warning. */
export function writeHandoffMarker(
  project: string,
  context: string,
  handoffType: string,
  id: string,
): string | null {
  let tmpPath: string | null = null;
  try {
    if (!MARKER_PROJECT_RE.test(project)) return null;

    const root = path.join(process.env.HOME || os.homedir(), '.task-state');
    const dir = path.join(root, project);
    if (!lstatOrNull(dir)?.isDirectory()) return null; // missing or a symlink
    // A symlinked parent must not move the write elsewhere.
    if (fs.realpathSync(dir) !== path.join(fs.realpathSync(root), project)) return null;

    const target = path.join(dir, MARKER_FILE);
    const existing = lstatOrNull(target);
    if (existing && !existing.isFile()) {
      console.error(`[MCP:SESSION] marker skipped, not a regular file: ${target}`);
      return `⚠️ handoff marker skipped: ${target} is not a regular file`;
    }

    const writtenAt = new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
    const header =
      '# session_handoff marker\n' +
      `- written_at: ${writtenAt}\n` +
      `- project: ${project}\n` +
      `- handoff_type: ${handoffType}\n` +
      `- session_id: ${id}\n` +
      '- source: oracle session_handoff\n' +
      '\n';

    const tmp = path.join(dir, `.handoff.${crypto.randomUUID()}.tmp`);
    const fd = fs.openSync(tmp, 'wx', 0o600); // exclusive create
    tmpPath = tmp;
    try {
      fs.fchmodSync(fd, 0o600);
      fs.writeFileSync(fd, capBytes(header + context));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, target);
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[MCP:SESSION] marker not written (project=${project}, id=${id}): ${reason}`);
    if (tmpPath) {
      try {
        fs.unlinkSync(tmpPath);
      } catch (cleanupError) {
        console.error(`[MCP:SESSION] could not remove ${tmpPath}:`, cleanupError);
      }
    }
    return `⚠️ handoff marker not written: ${reason}`;
  }
}
