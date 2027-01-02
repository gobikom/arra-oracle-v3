/**
 * The one rule for which file a caller may read, shared by arra_read, /api/read
 * and /api/file: a markdown document inside a ψ/ folder.
 */

import fs from 'fs';
import path from 'path';
import { getVaultPsiRoot } from '../vault/handler.ts';
import { DB_PATH } from '../config.ts';
import { MARKER_FILE } from './session-marker.ts';

export type ReadableResult =
  | { status: 'ok'; path: string } // the real path: read this one, never the requested one
  | { status: 'refused' }
  | { status: 'missing' };

/** Detect GHQ_ROOT */
export function detectGhqRoot(repoRoot: string): string {
  let ghqRoot = process.env.GHQ_ROOT;
  if (!ghqRoot) {
    try {
      const proc = Bun.spawnSync(['ghq', 'root']);
      ghqRoot = proc.stdout.toString().trim();
    } catch {
      const match = repoRoot.match(/^(.+?)\/github\.com\//);
      ghqRoot = match ? match[1] : path.dirname(path.dirname(path.dirname(repoRoot)));
    }
  }
  return ghqRoot;
}

/** Files that hold session handoff text: the marker and the database. */
export function holdsSessionText(resolvedPath: string): boolean {
  const name = path.basename(resolvedPath).toLowerCase();
  // DB_PATH may be a symlink; the database, -wal and -shm then sit at its target.
  let realDb = DB_PATH;
  try {
    realDb = fs.realpathSync(DB_PATH);
  } catch { /* no database yet */ }
  return name === MARKER_FILE
    || (name.startsWith('.handoff.') && name.endsWith('.tmp'))
    || name.startsWith(path.basename(DB_PATH).toLowerCase())
    || resolvedPath.toLowerCase().startsWith(realDb.toLowerCase());
}

const isPlainSegment = (s: string) =>
  s !== '' && s !== '.' && s !== '..' && !s.includes('\0') && !s.includes('\\');

/** github.com/<owner>/<repo> */
const isProject = (parts: string[]) =>
  parts.length === 3 && parts[0] === 'github.com' && parts.every(isPlainSegment);

/** Folders that may hold the ψ/ folder, in lookup order. */
function* bases(repoRoot: string, project: string[] | null, prefixed: boolean): Generator<string> {
  if (project) {
    yield path.join(repoRoot, ...project);
    const ghqRoot = detectGhqRoot(repoRoot);
    if (ghqRoot) yield path.join(ghqRoot, ...project);
  } else {
    yield repoRoot;
  }
  const vault = getVaultPsiRoot();
  if (!('path' in vault)) return;
  if (!prefixed) yield vault.path;
  if (project) yield path.join(vault.path, ...project);
}

/**
 * Resolve `[github.com/<owner>/<repo>/]ψ/<rest>` to a file that may be read.
 * The file must be a `.md` file whose real path is inside the real ψ/ folder.
 */
export function resolveReadable(
  file: string,
  { repoRoot, project }: { repoRoot: string; project?: string },
): ReadableResult {
  const missing: ReadableResult = { status: 'missing' };
  if (project && !isProject(project.split('/'))) return missing;

  // The file may repeat the project it is given with.
  const repeated = !!project && file.toLowerCase().startsWith(`${project.toLowerCase()}/`);
  const parts = (repeated ? file.slice(project!.length + 1) : file).split('/');
  const embedded = parts[0] === 'github.com';
  const prefix = embedded ? parts.slice(0, 3) : project ? project.split('/') : null;
  const rest = embedded ? parts.slice(3) : parts;

  if (prefix && !isProject(prefix)) return missing;
  if (rest[0] !== 'ψ' || rest.length < 2 || !rest.every(isPlainSegment)) return missing;

  for (const base of bases(repoRoot, prefix, repeated || embedded)) {
    try {
      const root = fs.realpathSync(path.join(base, 'ψ'));
      const real = fs.realpathSync(path.join(base, ...rest));
      if (holdsSessionText(real)) return { status: 'refused' };
      if (
        real.startsWith(root + path.sep)
        && real.toLowerCase().endsWith('.md')
        && fs.statSync(real).isFile()
      ) {
        return { status: 'ok', path: real };
      }
    } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') console.error('[readable-path] lookup failed:', e);
    }
  }
  return missing;
}
