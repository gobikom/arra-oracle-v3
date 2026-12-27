/**
 * OAuth refresh tokens — boundary cases B1-B16 at the HTTP contract layer
 *
 * Invariant: a refresh token yields a new access token only for the client it
 * was issued to, never with more scope than the original grant, and each grant
 * family has at most one usable refresh token; a replayed token ends the family.
 */

import { describe, expect, test, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import { createHash, randomBytes } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Hono } from 'hono';
import type { OAuthClientInfo, OAuthState } from '../types.ts';

const TEST_PIN = randomBytes(4).toString('hex');
const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-refresh-test-'));
const STATE_FILE = path.join(TEST_DATA_DIR, '.oauth-state.json');
const REDIRECT_URI = 'http://127.0.0.1:9999/cb';
const RESOURCE = 'https://mcp.example/mcp';

mock.module('../../config.ts', () => ({
  MCP_OAUTH_PIN: TEST_PIN,
  MCP_EXTERNAL_URL: 'http://127.0.0.1:47778',
  ORACLE_DATA_DIR: TEST_DATA_DIR,
  MCP_AUTH_TOKEN: randomBytes(16).toString('hex'),
}));

const {
  getOAuthProvider, resetOAuthProvider, REFRESH_RETRY_WINDOW_MS, REFRESH_TOKEN_TTL_MS, TOKEN_TTL_MS,
} = await import('../provider.ts');
const { registerOAuthRoutes } = await import('../routes.ts');

type Tokens = { access_token: string; refresh_token: string };
type Fields = Record<string, string>;
type Internals = { state: OAuthState; saveState: () => void };

const realNow = Date.now;
const realConsole = { log: console.log, warn: console.warn, error: console.error };
let app: Hono;
let logs: string[];

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const internals = (): Internals => getOAuthProvider() as unknown as Internals;
const disk = (): OAuthState => JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
const memory = (): OAuthState => JSON.parse(JSON.stringify(internals().state));
const works = (accessToken: string): boolean => getOAuthProvider().verifyAccessToken(accessToken) !== null;
const advance = (ms: number): void => {
  const target = Date.now() + ms;
  Date.now = () => target;
};

function restart(): void {
  resetOAuthProvider();
  app = new Hono();
  registerOAuthRoutes(app);
}

function register(metadata: Partial<OAuthClientInfo> = {}): OAuthClientInfo {
  return getOAuthProvider().registerClient({ redirect_uris: [REDIRECT_URI], ...metadata });
}

const creds = (client: OAuthClientInfo): Fields => ({
  client_id: client.client_id,
  client_secret: client.client_secret!,
});

function post(route: string, fields: Fields, headers: Fields = {}): Response | Promise<Response> {
  return app.request(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields).toString(),
  });
}

const postJson = (body: unknown): Response | Promise<Response> => app.request('/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const refresh = (token: string, fields: Fields): Response | Promise<Response> =>
  post('/token', { grant_type: 'refresh_token', refresh_token: token, ...fields });

/** Sign in with the PIN and exchange the code. */
async function login(client: OAuthClientInfo, scope = 'read write'): Promise<Response> {
  const verifier = randomBytes(32).toString('base64url');
  const provider = getOAuthProvider();
  const started = provider.authorize({
    client_id: client.client_id,
    redirect_uri: REDIRECT_URI,
    scope,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: RESOURCE,
  }) as { loginUrl: string };
  const state = new URL(started.loginUrl).searchParams.get('state')!;
  const done = provider.handleLoginCallback(state, TEST_PIN) as { redirectUri: string };
  return post('/token', {
    grant_type: 'authorization_code',
    code: new URL(done.redirectUri).searchParams.get('code')!,
    client_id: client.client_id,
    code_verifier: verifier,
    redirect_uri: REDIRECT_URI,
  });
}

async function ok(response: Response | Promise<Response>): Promise<Tokens> {
  const res = await response;
  expect(res.status).toBe(200);
  return await res.json() as Tokens;
}

async function refused(response: Response | Promise<Response>, status: number, error: string): Promise<void> {
  const res = await response;
  expect(res.status).toBe(status);
  expect((await res.json() as { error: string }).error).toBe(error);
}

async function withBrokenDisk(run: () => Promise<void>): Promise<void> {
  const target = internals();
  const save = target.saveState;
  target.saveState = () => { throw new Error('disk full (simulated)'); };
  try {
    await run();
  } finally {
    target.saveState = save;
  }
}

beforeEach(() => {
  for (const file of fs.readdirSync(TEST_DATA_DIR)) {
    fs.rmSync(path.join(TEST_DATA_DIR, file), { force: true, recursive: true });
  }
  logs = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    console[level] = (...args: unknown[]) => { logs.push(args.map((a) => Bun.inspect(a)).join(' ')); };
  }
  advance(0); // freeze the clock, so window boundaries are exact
  restart();
});

afterEach(() => {
  Date.now = realNow;
  Object.assign(console, realConsole);
});

afterAll(() => {
  resetOAuthProvider();
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
});

/** Neither the raw tokens nor (in logs) their hashes may leave the response. */
function expectNoLeak(...tokens: string[]): void {
  const stateFile = fs.readFileSync(STATE_FILE, 'utf-8');
  for (const token of tokens) {
    expect(stateFile.includes(token)).toBe(false);
    expect(logs.some((line) => line.includes(token) || line.includes(sha256(token)))).toBe(false);
  }
}

describe('issuing and rotating', () => {
  test('B1: code exchange returns a refresh token and stores only its hash', async () => {
    const res = await login(register());
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const tokens = await ok(res);
    expect(tokens.refresh_token).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(disk().refreshTokens!)).toEqual([sha256(tokens.refresh_token)]);
    expect(logs.length).toBeGreaterThan(0);
    expectNoLeak(tokens.access_token, tokens.refresh_token);
  });

  test('B1: metadata advertises the grant', async () => {
    const res = await app.request('/.well-known/oauth-authorization-server');
    const metadata = await res.json() as { grant_types_supported: string[] };
    expect(metadata.grant_types_supported).toEqual(['authorization_code', 'refresh_token']);
  });

  test('B2: a valid refresh rotates the token and the new access token works', async () => {
    const client = register();
    const first = await ok(login(client));
    advance(TOKEN_TTL_MS + 1);
    expect(works(first.access_token)).toBe(false);

    const res = await refresh(first.refresh_token, creds(client));
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const second = await ok(res);
    expect(works(second.access_token)).toBe(true);
    expect(second.refresh_token).not.toBe(first.refresh_token);
    const old = disk().refreshTokens![sha256(first.refresh_token)];
    expect(old.used_at).toBe(Date.now());
    expect(old.successor).toBe(sha256(second.refresh_token));
    // HTTP Basic works too, and the lifetime counts from the last rotation.
    advance(REFRESH_TOKEN_TTL_MS - 1);
    const basic = Buffer.from(`${client.client_id}:${client.client_secret}`).toString('base64');
    await ok(post('/token', { grant_type: 'refresh_token', refresh_token: second.refresh_token }, {
      Authorization: `Basic ${basic}`,
    }));
  });
});

describe('refusals that leave the token usable', () => {
  test('B3: another authenticated client cannot use the token', async () => {
    const owner = register();
    const other = register();
    const tokens = await ok(login(owner));
    const before = disk();
    await refused(refresh(tokens.refresh_token, creds(other)), 400, 'invalid_grant');
    expect(memory()).toEqual(before);
    expect(works(tokens.access_token)).toBe(true);
    await ok(refresh(tokens.refresh_token, creds(owner)));

    // A used token shown by the wrong client must not end the owner's family.
    advance(REFRESH_RETRY_WINDOW_MS + 1);
    await refused(refresh(tokens.refresh_token, creds(other)), 400, 'invalid_grant');
    expect(works(tokens.access_token)).toBe(true);
  });

  test('B4: a missing, empty or wrong secret is refused', async () => {
    const client = register();
    const tokens = await ok(login(client));
    const { client_id } = client;
    const wrong = randomBytes(24).toString('hex');
    for (const fields of [{}, { client_id }, { client_id, client_secret: '' }, { client_id, client_secret: wrong }]) {
      const res = await refresh(tokens.refresh_token, fields as Fields);
      expect(res.headers.get('WWW-Authenticate')).toBe('Basic realm="oauth"');
      await refused(res, 401, 'invalid_client');
    }
    await ok(refresh(tokens.refresh_token, creds(client)));
  });

  test('B5: a public client needs only its client_id, but a sent secret must be right', async () => {
    const client = register({ token_endpoint_auth_method: 'none' });
    const { client_id } = client;
    const first = await ok(login(client));
    const wrong = randomBytes(24).toString('hex');
    await refused(refresh(first.refresh_token, { client_id, client_secret: wrong }), 401, 'invalid_client');
    await refused(refresh(first.refresh_token, { client_id, client_secret: '' }), 401, 'invalid_client');
    const badBasic = { Authorization: `Basic ${Buffer.from(`${client_id}:${wrong}`).toString('base64')}` };
    const fields = { grant_type: 'refresh_token', refresh_token: first.refresh_token };
    await refused(post('/token', fields, badBasic), 401, 'invalid_client');
    const second = await ok(refresh(first.refresh_token, { client_id }));
    await ok(refresh(second.refresh_token, creds(client)));
  });

  test('B6: scope can shrink for the access token but never grow', async () => {
    const reader = register();
    const readOnly = await ok(login(reader, 'read'));
    await refused(refresh(readOnly.refresh_token, { ...creds(reader), scope: 'read write' }), 400, 'invalid_scope');
    await ok(refresh(readOnly.refresh_token, creds(reader)));

    const client = register();
    const full = await ok(login(client));
    const narrow = await ok(refresh(full.refresh_token, { ...creds(client), scope: 'read' }));
    expect(getOAuthProvider().verifyAccessToken(narrow.access_token)!.scopes).toEqual(['read']);
    expect(disk().refreshTokens![sha256(narrow.refresh_token)].scopes).toEqual(['read', 'write']);
    const again = await ok(refresh(narrow.refresh_token, creds(client)));
    expect(getOAuthProvider().verifyAccessToken(again.access_token)!.scopes).toEqual(['read', 'write']);
  });

  test('B7: an unknown or expired token is refused', async () => {
    const client = register();
    const tokens = await ok(login(client));
    await refused(refresh(randomBytes(32).toString('hex'), creds(client)), 400, 'invalid_grant');
    // An access token is not a refresh token.
    await refused(refresh(tokens.access_token, creds(client)), 400, 'invalid_grant');
    advance(REFRESH_TOKEN_TTL_MS + 1);
    await refused(refresh(tokens.refresh_token, creds(client)), 400, 'invalid_grant');
  });

  test('B14: a client without the grant gets no refresh token and cannot refresh', async () => {
    const owner = register();
    const tokens = await ok(login(owner));
    // A bare string would pass a substring check.
    for (const grant_types of [['authorization_code'], 'refresh_token' as unknown as string[]]) {
      const client = register({ grant_types });
      expect(await ok(login(client))).not.toHaveProperty('refresh_token');
      await refused(refresh(tokens.refresh_token, creds(client)), 400, 'unauthorized_client');
    }
  });

  test('B15: a different resource is refused', async () => {
    const client = register();
    const tokens = await ok(login(client));
    const other = { ...creds(client), resource: 'https://other.example/mcp' };
    await refused(refresh(tokens.refresh_token, other), 400, 'invalid_target');
    const next = await ok(refresh(tokens.refresh_token, { ...creds(client), resource: RESOURCE }));
    expect(disk().tokens[sha256(next.access_token)].resource).toBe(RESOURCE);
  });

  test('malformed JSON values are 400 for both grants, not an exception', async () => {
    const client = register();
    const tokens = await ok(login(client));
    const good = { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, ...creds(client) };
    const bad = [
      ...['refresh_token', 'client_id', 'client_secret', 'scope', 'resource'].map((key) => ({ ...good, [key]: 1 })),
      { ...good, refresh_token: '' },
    ];
    for (const body of bad) await refused(postJson(body), 400, 'invalid_request');
    for (const body of [null, [], 7, { grant_type: ['refresh_token'] }]) {
      await refused(postJson(body), 400, 'unsupported_grant_type');
    }
    const code = { grant_type: 'authorization_code', code: 1, client_id: 'c', code_verifier: 'v', redirect_uri: 'r' };
    await refused(postJson(code), 400, 'invalid_request: missing required parameters');
    await ok(postJson(good));
  });
});

describe('replay and lost responses', () => {
  test('B8: replay after the retry window revokes the whole family and nothing else', async () => {
    const client = register();
    const bystander = await ok(login(client));
    const first = await ok(login(client));
    const second = await ok(refresh(first.refresh_token, creds(client)));
    advance(REFRESH_RETRY_WINDOW_MS + 1);
    logs = [];
    await refused(refresh(first.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(logs.some((line) => line.includes('replay') && line.includes(client.client_id))).toBe(true);
    expect(works(first.access_token)).toBe(false);
    expect(works(second.access_token)).toBe(false);
    await refused(refresh(second.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(Object.keys(disk().refreshTokens!)).toEqual([sha256(bystander.refresh_token)]);
    expect(works(bystander.access_token)).toBe(true);
    expectNoLeak(first.access_token, first.refresh_token, second.access_token, second.refresh_token);
  });

  test('B9: a retry within the window gets a new pair and supersedes the lost one', async () => {
    const client = register();
    const first = await ok(login(client));
    const lost = await ok(refresh(first.refresh_token, creds(client)));
    advance(REFRESH_RETRY_WINDOW_MS);
    const retried = await ok(refresh(first.refresh_token, creds(client)));
    expect(works(retried.access_token)).toBe(true);
    const unused = Object.entries(disk().refreshTokens!).filter(([, data]) => data.used_at === undefined);
    expect(unused.map(([key]) => key)).toEqual([sha256(retried.refresh_token)]);

    // A retry does not extend the window, and the lost token now counts as replay.
    await refused(refresh(lost.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(works(retried.access_token)).toBe(false);
    await refused(refresh(retried.refresh_token, creds(client)), 400, 'invalid_grant');
  });

  test('B9: the window counts from the first use', async () => {
    const client = register();
    const first = await ok(login(client));
    await ok(refresh(first.refresh_token, creds(client)));
    advance(REFRESH_RETRY_WINDOW_MS);
    const retried = await ok(refresh(first.refresh_token, creds(client)));
    advance(1);
    await refused(refresh(first.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(works(retried.access_token)).toBe(false);
  });

  test('B10: within the window, a token whose successor was used is a replay', async () => {
    const client = register();
    const first = await ok(login(client));
    const second = await ok(refresh(first.refresh_token, creds(client)));
    const third = await ok(refresh(second.refresh_token, creds(client)));
    await refused(refresh(first.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(works(third.access_token)).toBe(false);
    await refused(refresh(third.refresh_token, creds(client)), 400, 'invalid_grant');
  });
});

describe('persistence', () => {
  test('B11: a failed save leaves memory equal to disk and the old token usable', async () => {
    const client = register();
    const first = await ok(login(client));
    const before = disk();
    await withBrokenDisk(() => refused(refresh(first.refresh_token, creds(client)), 503, 'temporarily_unavailable'));
    expect(memory()).toEqual(before);
    const second = await ok(refresh(first.refresh_token, creds(client)));

    // The retry path changes three records; all of them must roll back.
    const rotated = disk();
    await withBrokenDisk(() => refused(refresh(first.refresh_token, creds(client)), 503, 'temporarily_unavailable'));
    expect(memory()).toEqual(rotated);
    await ok(refresh(second.refresh_token, creds(client)));
  });

  test('B11: a failed save during login stores neither token', async () => {
    const client = register();
    const before = disk();
    await withBrokenDisk(async () => {
      expect((await login(client)).status).toBe(503);
    });
    expect(memory()).toEqual(before);
  });

  test('B11: an unsaved replay revocation stays in force and is saved by the next sweep', async () => {
    const client = register();
    const first = await ok(login(client));
    const second = await ok(refresh(first.refresh_token, creds(client)));
    advance(REFRESH_RETRY_WINDOW_MS + 1);
    await withBrokenDisk(() => refused(refresh(first.refresh_token, creds(client)), 503, 'temporarily_unavailable'));
    expect(works(second.access_token)).toBe(false);
    expect(Object.keys(disk().refreshTokens!)).toHaveLength(2);

    getOAuthProvider().runExpirySweep();
    restart();
    expect(works(second.access_token)).toBe(false);
    await refused(refresh(second.refresh_token, creds(client)), 400, 'invalid_grant');
  });

  test('B13: an older state file loads, and used marks survive a restart', async () => {
    const legacy = randomBytes(32).toString('hex');
    const client = register();
    const old = disk();
    delete old.refreshTokens;
    old.tokens = { [sha256(legacy)]: { client_id: client.client_id, scopes: ['read'], expires_at: Date.now() + 60_000 } };
    fs.writeFileSync(STATE_FILE, JSON.stringify(old));
    restart();
    expect(works(legacy)).toBe(true);

    const first = await ok(login(client));
    const second = await ok(refresh(first.refresh_token, creds(client)));
    restart();
    expect(works(second.access_token)).toBe(true);
    const third = await ok(refresh(second.refresh_token, creds(client)));
    restart();
    await refused(refresh(first.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(works(third.access_token)).toBe(false);
    expect(works(legacy)).toBe(true);
  });

  test('B16: the sweep removes expired refresh records and keeps live access tokens', async () => {
    const client = register();
    const first = await ok(login(client));
    advance(REFRESH_TOKEN_TTL_MS - 1000);
    const second = await ok(refresh(first.refresh_token, creds(client)));
    advance(1001);
    getOAuthProvider().runExpirySweep();
    expect(Object.keys(disk().refreshTokens!)).toEqual([sha256(second.refresh_token)]);
    expect(Object.keys(disk().tokens)).toEqual([sha256(second.access_token)]);
    expect(works(second.access_token)).toBe(true);
  });
});

describe('revocation', () => {
  test.each(['refresh_token', 'access_token'] as const)('B12: revoking the %s ends the family', async (kind) => {
    const owner = register();
    const other = register();
    const first = await ok(login(owner));
    const second = await ok(refresh(first.refresh_token, creds(owner)));
    const before = disk();

    expect((await post('/revoke', { ...creds(other), token: second[kind] })).status).toBe(200);
    expect(memory()).toEqual(before);

    await withBrokenDisk(async () => {
      expect((await post('/revoke', { ...creds(owner), token: second[kind] })).status).toBe(500);
    });
    expect(memory()).toEqual(before);

    expect((await post('/revoke', { ...creds(owner), token: second[kind] })).status).toBe(200);
    expect(works(first.access_token)).toBe(false);
    expect(works(second.access_token)).toBe(false);
    await refused(refresh(second.refresh_token, creds(owner)), 400, 'invalid_grant');
    expect(disk().refreshTokens).toEqual({});
  });
});
