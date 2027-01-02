/**
 * Which files arra_read (handleRead) and /api/file may return. All data here is
 * generated. Requests run in a child process, because the routes take their
 * folders from the environment when they are first imported.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO = path.resolve(import.meta.dir, '../../..');
const MARK = 'generated-body';

type Outcome = 'read' | 'missing' | 'refused';
type Case = [name: string, file: string, outcome: Outcome, body?: string];
type Via = 'read' | 'api-read' | 'api-file' | 'api-plugin';
type Request = { via: Via; file?: string; id?: string; project?: string; vault?: string };
type Reply = { status: number; body: string };

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'readable-path-test-')));
const repo = path.join(tmp, 'repo');
const ghq = path.join(tmp, 'ghq');
const vault = path.join(ghq, 'github.com/o/vault'); // ghq keeps the vault under its root
const kb = path.join(ghq, 'store', 'kb'); // the real folder behind repo/ψ
const dbPath = path.join(tmp, 'data', 'oracle.db');

const bodyOf = (name: string) => `${MARK}:${name}`;

function write(file: string, body: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

function link(target: string, at: string) {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at);
}

const THAI = 'ψ/memory/บันทึก/สรุป งาน.md';

/** Same expectation from handleRead and /api/file. */
const CASES: Case[] = [
  ['a document', 'ψ/memory/learnings/a.md', 'read', 'a'],
  ['nested folders with Thai names and a space', THAI, 'read', 'thai'],
  ['an upper-case extension', 'ψ/UPPER.MD', 'read', 'upper'],
  ['a link to a document inside ψ', 'ψ/link-real.md', 'read', 'real'],

  ['package.json outside ψ', 'package.json', 'missing'],
  ['.env outside ψ', '.env', 'missing'],
  ['a markdown file outside ψ', 'README.md', 'missing'],
  ['JSON inside ψ', 'ψ/x.json', 'missing'],
  ['app settings inside ψ', 'ψ/.obsidian/app.json', 'missing'],
  ['a link to a file outside ψ', 'ψ/link-out.md', 'missing'],
  ['a link named .md to a JSON file', 'ψ/link-json.md', 'missing'],
  ['a sibling folder', 'ψ-other/a.md', 'missing'],
  ['a link into a sibling of the real folder', 'ψ/link-sibling.md', 'missing'],
  ['a folder link into a sibling of the real folder', 'ψ/sibling/a.md', 'missing'],
  ['a parent segment', 'ψ/../package.json', 'missing'],
  ['a dot segment', 'ψ/./a.md', 'missing'],
  ['an empty segment', 'ψ//a.md', 'missing'],
  ['an absolute path', path.join(repo, 'ψ', 'a.md'), 'missing'],
  ['a NUL byte', 'ψ/a.md\0', 'missing'],
  ['a backslash', 'ψ/back\\slash.md', 'missing'],
  ['a folder named like a document', 'ψ/d.md', 'missing'],

  ['a document of a project under the ghq root', 'github.com/o/r/ψ/a.md', 'read', 'ghq'],
  ['a project file outside ψ', 'github.com/o/r/README.md', 'missing'],
  ['a prefix that is not a project', 'some/dir/ψ/only.md', 'missing'],
  ['a prefix with a parent segment', 'github.com/../x/ψ/only.md', 'missing'],

  ['a project on gitlab', 'gitlab.com/o/r/ψ/a.md', 'read', 'gitlab'],
  ['a project on an unknown host', 'example.com/o/r/ψ/a.md', 'missing'],

  ['a project ψ linked out of every known folder', 'github.com/o/linked/ψ/a.md', 'missing'],
  ['a project ψ under the repo root linked out', 'github.com/o/nested/ψ/a.md', 'missing'],
  ['a project ψ linked inside its own folder', 'github.com/o/own/ψ/a.md', 'read', 'own'],
  ['a project ψ linked into the repo ψ', 'github.com/o/to-repo/ψ/a.md', 'read', 'top'],
  ['a project ψ linked into the vault', 'github.com/o/to-vault/ψ/a.md', 'read', 'shared'],

  ['a vault document', 'ψ/only-in-vault.md', 'read', 'vault'],
  ['a vault document of a project', 'github.com/o/r/ψ/v.md', 'read', 'vault-project'],
  ['a vault document of a bitbucket project', 'bitbucket.org/o/r/ψ/v.md', 'read', 'bitbucket'],
  ['a vault document of no project', '_universal/ψ/u.md', 'read', 'universal'],
  ['a _universal folder outside the vault', '_universal/ψ/local.md', 'missing'],
  ['a vault file outside ψ', 'github.com/o/r/notes.md', 'missing'],
  ['a vault project ψ linked out of the vault', 'github.com/o/v-psi/ψ/a.md', 'missing'],
  ['a vault project folder linked out of the vault', 'github.com/o/v-folder/ψ/a.md', 'missing'],
  ['a project folder in the repo linked out of it', 'github.com/o/r-folder/ψ/a.md', 'missing'],
  ['a vault project ψ linked into the repo ψ', 'github.com/o/v-repo/ψ/a.md', 'read', 'top'],

  ['a session marker in ψ', 'ψ/handoff-mcp.md', 'refused'],
  ['a link to the session marker', 'ψ/link-marker.md', 'refused'],
  ['a database in ψ', 'ψ/oracle.db', 'refused'],
  ['a link to the database', 'ψ/link-db.md', 'refused'],
  ['a handoff temp file', 'ψ/.handoff.x.tmp', 'refused'],
];

/** /api/file only: the project comes in its own parameter. */
const PROJECT_CASES: [name: string, file: string, project: string, outcome: Outcome, body?: string][] = [
  ['a plain path with a project', 'ψ/a.md', 'github.com/o/r', 'read', 'ghq'],
  ['a prefixed path with the same project', 'github.com/o/r/ψ/a.md', 'github.com/o/r', 'read', 'ghq'],
  ['a prefix that differs in case', 'GitHub.com/O/R/ψ/a.md', 'github.com/o/r', 'read', 'ghq'],
  ['a plain vault path with a project', 'ψ/only-in-vault.md', 'github.com/o/r', 'read', 'vault'],
  ['a vault document of the project', 'ψ/v.md', 'github.com/o/r', 'read', 'vault-project'],
  ['a project file outside ψ', 'README.md', 'github.com/o/r', 'missing'],
  ['a project with a parent segment', 'ψ/only.md', 'github.com/../x', 'missing'],
  ['a project that is not a repository', 'ψ/only.md', 'some/dir', 'missing'],
  // A project that names no repository only narrows nothing: the vault is searched, no other folder.
  ['a vault document with a project tag', 'ψ/only-in-vault.md', 'agent:x', 'read', 'vault'],
  ['a vault document with a two-part project', 'ψ/only-in-vault.md', 'o/r', 'read', 'vault'],
  ['a prefixed vault document with a project tag', 'github.com/o/r/ψ/v.md', 'agent:x', 'read', 'vault-project'],
  ['a repo document with a project tag', 'ψ/memory/learnings/a.md', 'agent:x', 'missing'],
  ['a ghq document with a project that is not a repository', 'github.com/o/r/ψ/a.md', 'some/dir', 'missing'],
  ['a project that is not a repository used as a folder', 'ψ/only.md', 'x', 'missing'],
];

/** Vaults whose own folders are links out of them: every request must miss. */
const LINKED_VAULT_CASES: [name: string, vaultName: string, file: string][] = [
  ['the vault ψ linked out', 'vault-psi', 'ψ/stray.md'],
  ['the _universal ψ linked out', 'vault-psi', '_universal/ψ/a.md'],
  ['the _universal folder linked out', 'vault-folder', '_universal/ψ/a.md'],
];
const vaultAt = (name: string) => path.join(ghq, 'github.com/o', name);
const vaultChoice = path.join(tmp, 'vault-path'); // what the fake ghq answers

const ID_CASES = {
  'id-file': { source: 'ψ/memory/learnings/a.md', project: 'agent:x' },
  'id-gone': { source: 'ψ/memory/gone.md', project: null },
  'id-outside': { source: 'package.json', project: null },
};

const requests: Request[] = [
  ...CASES.flatMap(([, file]): Request[] => [{ via: 'read', file }, { via: 'api-file', file }]),
  ...PROJECT_CASES.map(([, file, project]): Request => ({ via: 'api-file', file, project })),
  ...LINKED_VAULT_CASES.flatMap(([, name, file]): Request[] =>
    (['read', 'api-file'] as const).map(via => ({ via, file, vault: vaultAt(name) }))),
  ...Object.keys(ID_CASES).flatMap((id): Request[] => [{ via: 'read', id }, { via: 'api-read', id }]),
  { via: 'api-file', file: 'ψ/unreadable.md' },
  ...['ok', 'ok.wasm', '../../outside', 'sub\\..\\ok', 'ok\0'].map((file): Request => ({ via: 'api-plugin', file })),
];
let replies: Reply[] = [];
let errorLog = '';

const replyTo = (want: Request) =>
  replies[requests.findIndex(r => r.via === want.via && r.file === want.file && r.id === want.id
    && r.project === want.project && r.vault === want.vault)];

function buildTree() {
  // repo/ψ -> hop -> store/kb
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(kb, { recursive: true });
  link(kb, path.join(tmp, 'hop'));
  link(path.join(tmp, 'hop'), path.join(repo, 'ψ'));

  write(path.join(kb, 'memory/learnings/a.md'), bodyOf('a'));
  write(path.join(kb, THAI.slice('ψ/'.length)), bodyOf('thai'));
  write(path.join(kb, 'UPPER.MD'), bodyOf('upper'));
  write(path.join(kb, 'a.md'), bodyOf('top'));
  write(path.join(kb, 'real.md'), bodyOf('real'));
  write(path.join(kb, 'data.json'), bodyOf('data'));
  write(path.join(kb, 'x.json'), bodyOf('json'));
  write(path.join(kb, '.obsidian/app.json'), bodyOf('settings'));
  write(path.join(kb, 'back\\slash.md'), bodyOf('backslash'));
  write(path.join(kb, 'd.md/inner.md'), bodyOf('inner'));
  write(path.join(repo, 'package.json'), bodyOf('package'));
  write(path.join(repo, '.env'), bodyOf('env'));
  write(path.join(repo, 'README.md'), bodyOf('readme'));
  write(path.join(repo, 'ψ-other/a.md'), bodyOf('other'));
  write(`${kb}-other/a.md`, bodyOf('sibling'));

  link('real.md', path.join(kb, 'link-real.md'));
  link(path.join(repo, 'README.md'), path.join(kb, 'link-out.md'));
  link('data.json', path.join(kb, 'link-json.md'));
  link(`${kb}-other/a.md`, path.join(kb, 'link-sibling.md'));
  link(`${kb}-other`, path.join(kb, 'sibling'));

  write(path.join(ghq, 'github.com/o/r/ψ/a.md'), bodyOf('ghq'));
  write(path.join(ghq, 'github.com/o/r/README.md'), bodyOf('ghq-readme'));
  write(path.join(ghq, 'some/dir/ψ/only.md'), bodyOf('some-dir'));
  write(path.join(ghq, 'x/ψ/only.md'), bodyOf('x'));

  write(path.join(ghq, 'gitlab.com/o/r/ψ/a.md'), bodyOf('gitlab'));
  write(path.join(ghq, 'example.com/o/r/ψ/a.md'), bodyOf('unknown-host'));

  // Project folders whose ψ is a link, as a cloned repository can commit it.
  write(path.join(tmp, 'elsewhere/notes/a.md'), bodyOf('linked'));
  link(path.join(tmp, 'elsewhere/notes'), path.join(ghq, 'github.com/o/linked/ψ'));
  link(path.join(tmp, 'elsewhere/notes'), path.join(repo, 'github.com/o/nested/ψ'));
  write(path.join(ghq, 'github.com/o/own/docs/a.md'), bodyOf('own'));
  link('docs', path.join(ghq, 'github.com/o/own/ψ'));
  link(path.join(repo, 'ψ'), path.join(ghq, 'github.com/o/to-repo/ψ'));
  write(path.join(vault, 'shared/a.md'), bodyOf('shared'));
  link(path.join(vault, 'shared'), path.join(ghq, 'github.com/o/to-vault/ψ'));

  write(path.join(vault, 'ψ/only-in-vault.md'), bodyOf('vault'));
  write(path.join(vault, 'github.com/o/r/ψ/v.md'), bodyOf('vault-project'));
  write(path.join(vault, 'github.com/o/r/notes.md'), bodyOf('vault-notes'));
  write(path.join(vault, 'bitbucket.org/o/r/ψ/v.md'), bodyOf('bitbucket'));
  write(path.join(vault, '_universal/ψ/u.md'), bodyOf('universal'));
  write(path.join(repo, '_universal/ψ/local.md'), bodyOf('universal-local'));

  // Vault folders that are links.
  write(path.join(tmp, 'elsewhere/notes/stray.md'), bodyOf('stray'));
  write(path.join(tmp, 'elsewhere/project/ψ/a.md'), bodyOf('linked-project'));
  link(path.join(tmp, 'elsewhere/notes'), path.join(vault, 'github.com/o/v-psi/ψ'));
  link(path.join(tmp, 'elsewhere/project'), path.join(vault, 'github.com/o/v-folder'));
  link(path.join(tmp, 'elsewhere/project'), path.join(repo, 'github.com/o/r-folder'));
  link(path.join(repo, 'ψ'), path.join(vault, 'github.com/o/v-repo/ψ'));
  link(path.join(tmp, 'elsewhere/notes'), path.join(vaultAt('vault-psi'), 'ψ'));
  link(path.join(tmp, 'elsewhere/notes'), path.join(vaultAt('vault-psi'), '_universal/ψ'));
  link(path.join(tmp, 'elsewhere/project'), path.join(vaultAt('vault-folder'), '_universal'));

  write(path.join(path.dirname(dbPath), 'plugins/ok.wasm'), bodyOf('plugin'));
  write(path.join(tmp, 'outside.wasm'), bodyOf('outside-plugins'));

  const marker = path.join(tmp, '.task-state/alpha/handoff-mcp.md');
  write(marker, bodyOf('marker'));
  write(path.join(kb, 'handoff-mcp.md'), bodyOf('placed-marker'));
  write(path.join(kb, 'oracle.db'), bodyOf('placed-db'));
  write(path.join(kb, '.handoff.x.tmp'), bodyOf('temp'));
  link(marker, path.join(kb, 'link-marker.md'));
  link(dbPath, path.join(kb, 'link-db.md'));

  write(path.join(kb, 'unreadable.md'), bodyOf('unreadable'));
  fs.chmodSync(path.join(kb, 'unreadable.md'), 0o000);

  // Stands in for ghq, which locates the vault repository.
  write(path.join(tmp, 'bin/ghq'), `#!/bin/sh\nif [ "$1" = list ]; then cat '${vaultChoice}'; else echo '${ghq}'; fi\n`);
  fs.chmodSync(path.join(tmp, 'bin/ghq'), 0o755);
}

beforeAll(async () => {
  buildTree();
  write(path.join(tmp, 'requests.json'), JSON.stringify({ requests, documents: ID_CASES }));

  const child = Bun.spawn([process.execPath, '-e', `
    const fs = await import('fs');
    const { Hono } = await import('hono');
    const { db, sqlite, setSetting } = await import('./src/db/index.ts');
    const { handleRead } = await import('./src/tools/read.ts');
    const { registerFileRoutes } = await import('./src/routes/files.ts');
    const { requests, documents } = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(tmp, 'requests.json'))}, 'utf-8'));
    setSetting('vault_repo', 'o/vault');
    for (const [id, d] of Object.entries(documents)) {
      sqlite.prepare('INSERT INTO oracle_documents (id, type, source_file, project, concepts, created_at, updated_at, indexed_at) VALUES (?, ?, ?, ?, ?, 1, 1, 1)')
        .run(id, 'learning', d.source, d.project, '[]');
      sqlite.prepare('INSERT INTO oracle_fts (id, content, concepts) VALUES (?, ?, ?)').run(id, 'indexed text of ' + id, '');
    }
    const app = new Hono();
    registerFileRoutes(app);
    const out = [];
    for (const r of requests) {
      fs.writeFileSync(${JSON.stringify(vaultChoice)}, r.vault ?? ${JSON.stringify(vault)});
      if (r.via === 'read') {
        try {
          const result = await handleRead({ db, sqlite, repoRoot: process.env.ORACLE_REPO_ROOT }, { file: r.file, id: r.id });
          out.push({ status: result.isError ? 404 : 200, body: result.content[0].text });
        } catch {
          out.push({ status: 500, body: 'threw' }); // one failing request must not hide the others
        }
      } else if (r.via === 'api-plugin') {
        const res = await app.request('/api/plugins/' + encodeURIComponent(r.file));
        out.push({ status: res.status, body: await res.text() });
      } else {
        const query = new URLSearchParams();
        if (r.via === 'api-file') query.set('path', r.file);
        if (r.project) query.set('project', r.project);
        if (r.id) query.set('id', r.id);
        const res = await app.request((r.via === 'api-file' ? '/api/file?' : '/api/read?') + query);
        out.push({ status: res.status, body: await res.text() });
      }
    }
    fs.writeFileSync(${JSON.stringify(path.join(tmp, 'replies.json'))}, JSON.stringify(out));
    process.exit(0);
  `], {
    cwd: REPO,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      ...(process.env as Record<string, string>),
      PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`,
      HOME: tmp,
      GHQ_ROOT: ghq,
      ORACLE_DATA_DIR: path.dirname(dbPath),
      ORACLE_DB_PATH: dbPath,
      ORACLE_THREAT_LOG_DIR: path.join(tmp, 'security'),
      ORACLE_REPO_ROOT: repo,
      ORACLE_HTTP_PORT: '1',
    },
  });
  errorLog = await new Response(child.stderr).text();
  if (await child.exited !== 0) throw new Error(`child failed: ${errorLog}`);
  replies = JSON.parse(fs.readFileSync(path.join(tmp, 'replies.json'), 'utf-8'));
}, 60_000);

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function check(via: 'read' | 'api-file', reply: Reply, file: string, outcome: Outcome, body?: string) {
  if (outcome === 'read') {
    expect(reply.status).toBe(200);
    const content = via === 'read' ? JSON.parse(reply.body).content : reply.body;
    expect(content).toBe(bodyOf(body!));
    return;
  }
  expect(reply.body).not.toContain(MARK);
  if (via === 'read') {
    expect(reply.status).toBe(404);
    expect(reply.body).toContain(outcome === 'refused' ? 'File refused' : 'File not found');
  } else {
    const malformed = file.includes('..') || file.includes('\0');
    expect(reply.status).toBe(outcome === 'refused' ? 403 : malformed ? 400 : 404);
  }
}

describe('readable documents', () => {
  describe.each(['read', 'api-file'] as const)('%s', via => {
    // Rest parameter: with named ones, bun passes a done callback to the shorter rows.
    it.each(CASES)('%s', (...[, file, outcome, body]) => {
      check(via, replyTo({ via, file }), file, outcome, body);
    });
  });

  it.each(PROJECT_CASES)('api-file: %s', (...[, file, project, outcome, body]) => {
    check('api-file', replyTo({ via: 'api-file', file, project }), file, outcome, body);
  });

  describe.each(['read', 'api-file'] as const)('%s with a linked vault folder', via => {
    it.each(LINKED_VAULT_CASES)('%s', (...[, name, file]) => {
      check(via, replyTo({ via, file, vault: vaultAt(name) }), file, 'missing');
    });
  });

  describe.each(['read', 'api-read'] as const)('%s by id', via => {
    const answer = (id: string) => JSON.parse(replyTo({ via, id }).body);

    it('returns the file, whatever the project tag says', () => {
      expect(answer('id-file')).toMatchObject({ source: 'file', content: bodyOf('a') });
    });

    it('returns the indexed text when the file is missing', () => {
      expect(answer('id-gone')).toMatchObject({ source: 'fts_cache', content: 'indexed text of id-gone' });
    });

    it('returns the indexed text, not the file, when the stored path is outside ψ', () => {
      expect(answer('id-outside')).toMatchObject({ source: 'fts_cache', content: 'indexed text of id-outside' });
      expect(replyTo({ via, id: 'id-outside' }).body).not.toContain(MARK);
    });
  });

  it('serves a plugin by name and nothing outside the plugins folder', () => {
    for (const file of ['ok', 'ok.wasm']) {
      expect(replyTo({ via: 'api-plugin', file })).toEqual({ status: 200, body: bodyOf('plugin') });
    }
    for (const file of ['../../outside', 'sub\\..\\ok', 'ok\0']) {
      const reply = replyTo({ via: 'api-plugin', file });
      expect([file, reply.status]).toEqual([file, 404]);
      expect(reply.body).not.toContain(MARK);
    }
  });

  // root reads a file without permission bits, so there is no error to report
  it.skipIf(process.getuid?.() === 0)('a failed read answers without a server path and logs it', () => {
    const reply = replyTo({ via: 'api-file', file: 'ψ/unreadable.md' });
    expect(reply.status).toBe(500);
    expect(reply.body).not.toContain(tmp);
    expect(errorLog).toContain('EACCES');
  });
});
