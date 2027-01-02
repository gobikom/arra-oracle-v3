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

/** The hosts detectProject names. */
const HOSTS = ['github.com', 'gitlab.com', 'bitbucket.org'];
/** Vault folder for documents of no project. */
const UNIVERSAL = '_universal';

/** <host>/<owner>/<repo> */
const isRepository = (parts: string[]) =>
  parts.length === 3 && HOSTS.includes(parts[0]) && parts.every(isPlainSegment);

const isInside = (child: string, parent: string) => child.startsWith(parent + path.sep);

function realpathOrNull(file: string): string | null {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
}

/**
 * A repository can commit ψ as a link to any folder. In a project folder the
 * real ψ/ must therefore stay in that folder, in the ψ/ of repoRoot or in the vault.
 */
function isKnownPsi(root: string, projectDir: string, repoRoot: string): boolean {
  if (isInside(root, fs.realpathSync(projectDir))) return true;
  const own = realpathOrNull(path.join(repoRoot, 'ψ'));
  if (own && (root === own || isInside(root, own))) return true;
  const vault = getVaultPsiRoot();
  const realVault = 'path' in vault ? realpathOrNull(vault.path) : null;
  return realVault !== null && isInside(root, realVault);
}

type Base = { dir: string; isProject?: boolean };

/** Folders that may hold the ψ/ folder, in lookup order. */
function* bases(
  repoRoot: string,
  { prefix, prefixed, vaultOnly }: { prefix: string[] | null; prefixed: boolean; vaultOnly: boolean },
): Generator<Base> {
  if (!vaultOnly) {
    if (prefix) {
      yield { dir: path.join(repoRoot, ...prefix), isProject: true };
      const ghqRoot = detectGhqRoot(repoRoot);
      if (ghqRoot) yield { dir: path.join(ghqRoot, ...prefix), isProject: true };
    } else {
      yield { dir: repoRoot };
    }
  }
  const vault = getVaultPsiRoot();
  if (!('path' in vault)) return;
  if (!prefixed) yield { dir: vault.path };
  if (prefix) yield { dir: path.join(vault.path, ...prefix) };
}

/**
 * Resolve `[<host>/<owner>/<repo>/ or _universal/]ψ/<rest>` to a file that may be read.
 * The file must be a `.md` file whose real path is inside the real ψ/ folder.
 */
export function resolveReadable(
  file: string,
  { repoRoot, project }: { repoRoot: string; project?: string },
): ReadableResult {
  const missing: ReadableResult = { status: 'missing' };
  // A project that names no repository (a plain tag) is never used as a folder:
  // such a request is looked up in the vault only.
  const repository = project && isRepository(project.split('/')) ? project : undefined;
  const tagged = !!project && !repository;

  // The file may repeat the project it is given with.
  const repeated = !!repository && file.toLowerCase().startsWith(`${repository.toLowerCase()}/`);
  const parts = (repeated ? file.slice(repository!.length + 1) : file).split('/');
  const universal = parts[0] === UNIVERSAL;
  const embedded = HOSTS.includes(parts[0]);
  const prefix = universal ? [UNIVERSAL]
    : embedded ? parts.slice(0, 3)
    : repository?.split('/') ?? null;
  const rest = parts.slice(universal ? 1 : embedded ? 3 : 0);

  if (embedded && !isRepository(prefix!)) return missing;
  if (rest[0] !== 'ψ' || rest.length < 2 || !rest.every(isPlainSegment)) return missing;

  const lookup = { prefix, prefixed: repeated || embedded || universal, vaultOnly: tagged || universal };
  for (const { dir, isProject } of bases(repoRoot, lookup)) {
    try {
      const root = fs.realpathSync(path.join(dir, 'ψ'));
      const real = fs.realpathSync(path.join(dir, ...rest));
      if (isProject && !isKnownPsi(root, dir, repoRoot)) continue;
      if (holdsSessionText(real)) return { status: 'refused' };
      if (
        isInside(real, root)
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
