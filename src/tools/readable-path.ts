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
 * A repository can commit ψ, or a folder above it, as a link to anywhere. Apart
 * from repoRoot's own, a real ψ/ must therefore be the ψ/ of repoRoot, inside
 * it, or inside one of the folders its base allows.
 */
function staysWithin(root: string, allowed: string[], repoRoot: string): boolean {
  const own = realpathOrNull(path.join(repoRoot, 'ψ'));
  if (own && (root === own || isInside(root, own))) return true;
  return allowed.some(folder => {
    const real = realpathOrNull(folder);
    return real !== null && isInside(root, real);
  });
}

/** A folder that may hold ψ/. `within` limits where that ψ/ may really be (null: anywhere). */
type Base = { dir: string; within: string[] | null };

/** Folders that may hold the ψ/ folder, in lookup order. */
function* bases(
  repoRoot: string,
  { prefix, prefixed, vaultOnly }: { prefix: string[] | null; prefixed: boolean; vaultOnly: boolean },
): Generator<Base> {
  const found = getVaultPsiRoot();
  const vault = 'path' in found ? found.path : null;
  const inVault = vault ? [vault] : [];
  // A project's ψ/ may also be in the project's own folder.
  const projectBase = (dir: string): Base => ({ dir, within: [dir, ...inVault] });

  if (!vaultOnly) {
    if (prefix) {
      // repoRoot can commit this folder as a link too; it must be a real part of it.
      const local = path.join(repoRoot, ...prefix);
      const [realLocal, realRepo] = [realpathOrNull(local), realpathOrNull(repoRoot)];
      if (realLocal && realRepo && isInside(realLocal, realRepo)) yield projectBase(local);
      const ghqRoot = detectGhqRoot(repoRoot);
      if (ghqRoot) yield projectBase(path.join(ghqRoot, ...prefix));
    } else {
      yield { dir: repoRoot, within: null };
    }
  }
  if (!vault) return;
  // Not the folder under the vault: that may itself be a link out of it.
  if (!prefixed) yield { dir: vault, within: inVault };
  if (prefix) yield { dir: path.join(vault, ...prefix), within: inVault };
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
  for (const { dir, within } of bases(repoRoot, lookup)) {
    try {
      const root = fs.realpathSync(path.join(dir, 'ψ'));
      const real = fs.realpathSync(path.join(dir, ...rest));
      if (within && !staysWithin(root, within, repoRoot)) continue;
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
