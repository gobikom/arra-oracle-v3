/**
 * Freshness marker for session_handoff.
 *
 * Writes ~/.task-state/<project>/handoff-mcp.md after a handoff is saved, for
 * hooks that can only read files. Strict rules: never throws, never creates
 * directories, never follows a symlink below ~/.task-state. That folder itself
 * may be a symlink and is followed on purpose. A skip or failure does not change
 * the outcome of the handoff, which is already committed.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const MARKER_PROJECT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const MARKER_NAME_RULE = 'names of lowercase letters, digits and hyphens, not starting with a hyphen, max 64 characters';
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

/** lstat that reports a path that cannot exist as null instead of throwing. */
function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch (error) {
    if (['ENOENT', 'ENAMETOOLONG'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
    throw error;
  }
}

function skip(reason: string): string {
  console.error(`[MCP:SESSION] marker skipped: ${reason}`);
  return `⚠️ handoff marker skipped: ${reason}`;
}

/** Returns null on success or when the project has no directory, else a one-line warning. */
export function writeHandoffMarker(
  project: string,
  context: string,
  handoffType: string,
  id: string,
): string | null {
  let tmpPath: string | null = null;
  try {
    const root = path.join(process.env.HOME || os.homedir(), '.task-state');
    const dir = path.join(root, project);
    if (!dir.startsWith(root + path.sep)) return null; // no project, or a path outside the root
    const dirStat = lstatOrNull(dir);
    if (!dirStat) return null; // this project does not use markers
    if (!MARKER_PROJECT_RE.test(project)) return skip(`only written for ${MARKER_NAME_RULE}`);
    if (!dirStat.isDirectory()) return skip(`${dir} is a symlink or not a directory`);
    // The root may be a symlink; the project directory must sit directly in it.
    if (fs.realpathSync(dir) !== path.join(fs.realpathSync(root), project)) {
      return skip(`${dir} resolves to another location`);
    }

    const target = path.join(dir, MARKER_FILE);
    const existing = lstatOrNull(target);
    if (existing && !existing.isFile()) return skip(`${target} is not a regular file`);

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
