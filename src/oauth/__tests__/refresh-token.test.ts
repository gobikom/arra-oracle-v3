/**
 * OAuth refresh tokens — boundary cases B1-B16 and failure handling at the HTTP contract layer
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

// Lets one test look at a file right after it is created; otherwise a pass-through.
const realFs = { ...fs };
let afterWrite: ((file: string) => void) | undefined;
const writeFileSync = (...args: Parameters<typeof fs.writeFileSync>): void => {
  realFs.writeFileSync(...args);
  afterWrite?.(String(args[0]));
};
mock.module('fs', () => ({ ...realFs, default: { ...realFs, writeFileSync }, writeFileSync }));

const {
  getOAuthProvider, resetOAuthProvider, REFRESH_FAMILY_MAX_AGE_MS, REFRESH_RETRY_WINDOW_MS,
  REFRESH_TOKEN_TTL_MS, TOKEN_TTL_MS,
} = await import('../provider.ts');
const { registerOAuthRoutes } = await import('../routes.ts');

type Tokens = { access_token: string; refresh_token: string; expires_in: number };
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

const postJson = (body: unknown, route = '/token'): Response | Promise<Response> => app.request(route, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const refresh = (token: string, fields: Fields): Response | Promise<Response> =>
  post('/token', { grant_type: 'refresh_token', refresh_token: token, ...fields });

const basicAuth = (id: string, secret: string): Fields => ({
  Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
});

const startAuthorization = (client: OAuthClientInfo): Response | Promise<Response> =>
  app.request(`/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: REDIRECT_URI,
    code_challenge: sha256('verifier'),
    code_challenge_method: 'S256',
  })}`);

/** The short family name that log lines use. */
const familyOf = (refreshToken: string): string =>
  disk().refreshTokens![sha256(refreshToken)].family_id.slice(0, 8);
const logged = (...parts: string[]): boolean =>
  logs.some((line) => parts.every((part) => line.includes(part)));

/** Sign in with the PIN and exchange the code. */
async function login(
  client: OAuthClientInfo, scope = 'read write', resource: string | null = RESOURCE,
): Promise<Response> {
  const verifier = randomBytes(32).toString('base64url');
  const provider = getOAuthProvider();
  const started = provider.authorize({
    client_id: client.client_id,
    redirect_uri: REDIRECT_URI,
    scope,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: resource ?? undefined,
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
  afterWrite = undefined;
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
  mock.module('fs', () => ({ ...realFs, default: realFs }));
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

  test('B16: the sweep keeps used records while the family lives and drops them with it', async () => {
    const client = register();
    const first = await ok(login(client));
    advance(REFRESH_TOKEN_TTL_MS - 1000);
    const second = await ok(refresh(first.refresh_token, creds(client)));
    advance(1001);
    getOAuthProvider().runExpirySweep();
    expect(Object.keys(disk().refreshTokens!)).toEqual([sha256(first.refresh_token), sha256(second.refresh_token)]);
    expect(Object.keys(disk().tokens)).toEqual([sha256(second.access_token)]);
    expect(works(second.access_token)).toBe(true);

    advance(REFRESH_TOKEN_TTL_MS + 1);
    getOAuthProvider().runExpirySweep();
    expect(disk().refreshTokens).toEqual({});
    expect(disk().tokens).toEqual({});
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

describe('unsaved revocations', () => {
  /** A family that was ended by a replay while the disk was broken. */
  async function unsavedReplay(): Promise<{ client: OAuthClientInfo; first: Tokens; second: Tokens; family: string }> {
    const client = register();
    const first = await ok(login(client));
    const second = await ok(refresh(first.refresh_token, creds(client)));
    const family = familyOf(first.refresh_token);
    advance(REFRESH_RETRY_WINDOW_MS + 1);
    await withBrokenDisk(() => refused(refresh(first.refresh_token, creds(client)), 503, 'temporarily_unavailable'));
    logs = [];
    return { client, first, second, family };
  }

  test('GET /authorize still works while the save fails, and the family stays revoked', async () => {
    const { client, second, family } = await unsavedReplay();
    await withBrokenDisk(async () => {
      expect((await startAuthorization(client)).status).toBe(302);
      expect(works(second.access_token)).toBe(false);
      await refused(refresh(second.refresh_token, creds(client)), 400, 'invalid_grant');
    });
    expect(logged('sweep failed', client.client_id, family)).toBe(true);

    expect((await startAuthorization(client)).status).toBe(302);
    restart();
    expect(works(second.access_token)).toBe(false);
  });

  test('any later save stores the revocation and says so', async () => {
    const { client, second, family } = await unsavedReplay();
    expect(logged('now saved')).toBe(false);
    register();
    expect(logged('now saved', client.client_id, family)).toBe(true);
    restart();
    expect(works(second.access_token)).toBe(false);
  });

  test.each(['refresh_token', 'access_token'] as const)('/revoke of the %s is 500 until it is saved', async (kind) => {
    const { client, second } = await unsavedReplay();
    await withBrokenDisk(async () => {
      const res = await post('/revoke', { ...creds(client), token: second[kind] });
      await refused(res, 500, 'server_error');
      expect(works(second.access_token)).toBe(false);
      // Tokens that were never issued still get the usual 200.
      expect((await post('/revoke', { ...creds(client), token: 'unknown' })).status).toBe(200);
    });
    expect((await post('/revoke', { ...creds(client), token: second[kind] })).status).toBe(200);
    expect(disk().refreshTokens).toEqual({});
  });

  test('/revoke by another client does not reveal the unsaved family', async () => {
    const stranger = register();
    const { second } = await unsavedReplay();
    await withBrokenDisk(async () => {
      expect((await post('/revoke', { ...creds(stranger), token: second.access_token })).status).toBe(200);
    });
  });
});

describe('expiry sweep', () => {
  test('a failed save does not skip the rest of the cleanup', async () => {
    const client = register();
    await ok(login(client));
    const provider = getOAuthProvider();
    const { loginUrl } = provider.authorize({
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
      code_challenge: sha256('verifier'),
      code_challenge_method: 'S256',
    }) as { loginUrl: string };
    provider.handleLoginCallback(new URL(loginUrl).searchParams.get('state')!, TEST_PIN);
    expect(provider.getIssuedCodeCount()).toBe(1);
    advance(REFRESH_TOKEN_TTL_MS + 1); // also past the life of the code
    await withBrokenDisk(async () => {
      expect(() => provider.runExpirySweep()).toThrow('disk full');
    });
    expect(provider.getIssuedCodeCount()).toBe(0);
    expect(memory().refreshTokens).toEqual({});
  });

  test('a sweep with nothing to remove does not write', async () => {
    await ok(login(register()));
    await withBrokenDisk(async () => getOAuthProvider().runExpirySweep());
  });
});

describe('retry within the window', () => {
  test('is logged with the client and a short family reference', async () => {
    const client = register();
    const first = await ok(login(client));
    const lost = await ok(refresh(first.refresh_token, creds(client)));
    const isWarning = (): boolean => logged('retry window', client.client_id, familyOf(first.refresh_token));
    expect(isWarning()).toBe(false);
    const retried = await ok(refresh(first.refresh_token, creds(client)));
    expect(isWarning()).toBe(true);
    const { family_id } = disk().refreshTokens![sha256(first.refresh_token)];
    expect(logged(family_id)).toBe(false);
    expectNoLeak(lost.access_token, lost.refresh_token, retried.access_token, retried.refresh_token);
  });

  test('revokes the access token of the superseded pair', async () => {
    const client = register();
    const first = await ok(login(client));
    const lost = await ok(refresh(first.refresh_token, creds(client)));
    const retried = await ok(refresh(first.refresh_token, creds(client)));
    expect(works(lost.access_token)).toBe(false);
    expect(works(retried.access_token)).toBe(true);
    const again = await ok(refresh(first.refresh_token, creds(client)));
    expect(works(retried.access_token)).toBe(false);
    expect(works(again.access_token)).toBe(true);
  });

  test('works on records from a file without the newer fields', async () => {
    const client = register();
    const first = await ok(login(client));
    const lost = await ok(refresh(first.refresh_token, creds(client)));
    const old = disk();
    for (const record of Object.values(old.refreshTokens!)) {
      delete record.access_key;
      delete record.family_created_at;
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(old));
    restart();
    const retried = await ok(refresh(first.refresh_token, creds(client)));
    expect(works(retried.access_token)).toBe(true);
    // The pairing is unknown, so the lost access token runs until it expires.
    expect(works(lost.access_token)).toBe(true);
  });
});

describe('replay is decided before the other checks', () => {
  test.each([
    ['a wrong scope', { scope: 'admin' }, false],
    ['a wrong resource', { resource: 'https://other.example/mcp' }, false],
    ['an expired token', {}, true],
  ] as [string, Fields, boolean][])('with %s', async (_name, fields, expired) => {
    const client = register();
    const other = register();
    const first = await ok(login(client));
    if (expired) advance(REFRESH_TOKEN_TTL_MS - 1000);
    const second = await ok(refresh(first.refresh_token, creds(client)));
    advance(REFRESH_RETRY_WINDOW_MS + 1);
    if (expired) {
      expect(disk().refreshTokens![sha256(first.refresh_token)].expires_at).toBeLessThan(Date.now());
      getOAuthProvider().runExpirySweep();
    }
    // Another client cannot end the family this way.
    await refused(refresh(first.refresh_token, { ...creds(other), ...fields }), 400, 'invalid_grant');
    expect(works(second.access_token)).toBe(true);

    await refused(refresh(first.refresh_token, { ...creds(client), ...fields }), 400, 'invalid_grant');
    expect(logged('replay', client.client_id)).toBe(true);
    expect(works(second.access_token)).toBe(false);
    expect(disk().refreshTokens).toEqual({});
  });
});

describe('absolute family lifetime', () => {
  /** Rotate every 80 days, so only the family's age can end it. */
  async function agedFamily(client: OAuthClientInfo): Promise<Tokens> {
    let tokens = await ok(login(client));
    for (let i = 0; i < 2; i++) {
      advance(80 * 24 * 60 * 60 * 1000);
      tokens = await ok(refresh(tokens.refresh_token, creds(client)));
    }
    return tokens;
  }
  const LEFT = REFRESH_FAMILY_MAX_AGE_MS - 160 * 24 * 60 * 60 * 1000;

  test('a family past its maximum age is refused and ended', async () => {
    const client = register();
    const bystander = register();
    const tokens = await agedFamily(client);
    // The access token never outlives the family, and expires_in says so.
    expect(tokens.expires_in).toBe(LEFT / 1000);
    const other = await ok(login(bystander));
    advance(LEFT);
    expect(works(tokens.access_token)).toBe(true);
    advance(1);
    expect(works(tokens.access_token)).toBe(false);
    logs = [];
    await refused(refresh(tokens.refresh_token, creds(client)), 400, 'invalid_grant');
    expect(logged('maximum age', client.client_id)).toBe(true);
    expect(Object.keys(disk().refreshTokens!)).toEqual([sha256(other.refresh_token)]);
  });

  test('the last moment of the family still refreshes', async () => {
    const client = register();
    const tokens = await agedFamily(client);
    advance(LEFT);
    await ok(refresh(tokens.refresh_token, creds(client)));
  });

  test('the sweep removes a family past its maximum age', async () => {
    await agedFamily(register());
    advance(LEFT + 1);
    getOAuthProvider().runExpirySweep();
    expect(disk().refreshTokens).toEqual({});
    expect(disk().tokens).toEqual({});
  });

  test('a record without a creation time counts from its own issue', async () => {
    const client = register();
    const issued = Date.now();
    const first = await ok(login(client));
    const old = disk();
    delete old.refreshTokens![sha256(first.refresh_token)].family_created_at;
    fs.writeFileSync(STATE_FILE, JSON.stringify(old));
    restart();
    advance(1000);
    const second = await ok(refresh(first.refresh_token, creds(client)));
    expect(disk().refreshTokens![sha256(second.refresh_token)].family_created_at).toBe(issued);
  });
});

describe('state file', () => {
  test('the temp file is private from creation and replaces one left by a crash', () => {
    const modes: number[] = [];
    afterWrite = (file) => {
      if (file.includes('.oauth-state')) modes.push(fs.statSync(file).mode & 0o777);
    };
    const umask = process.umask(0);
    try {
      register();
      // What a crash between write and rename leaves; the link must not be followed.
      const victim = path.join(TEST_DATA_DIR, 'victim');
      realFs.writeFileSync(victim, 'untouched');
      fs.symlinkSync(victim, `${STATE_FILE}.tmp`);
      const client = register();
      expect(fs.readFileSync(victim, 'utf-8')).toBe('untouched');
      expect(Object.keys(disk().clients)).toContain(client.client_id);
    } finally {
      process.umask(umask);
    }
    expect(modes).toEqual([0o600, 0o600]);
    expect(fs.statSync(STATE_FILE).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(`${STATE_FILE}.tmp`)).toBe(false);
  });

  test.each([['null', null], ['a string', 'x'], ['an array', []]] as [string, unknown][])(
    'refreshTokens that is %s is dropped with a warning', async (_name, value) => {
      const client = register();
      fs.writeFileSync(STATE_FILE, JSON.stringify({ ...disk(), refreshTokens: value }));
      restart();
      expect(memory().refreshTokens).toEqual({});
      expect(logged('Malformed refreshTokens')).toBe(true);
      await ok(login(client));
      expect(Object.keys(disk().refreshTokens!)).toHaveLength(1);
    });

  test('a file without refreshTokens loads without a warning', () => {
    register();
    const { refreshTokens: _dropped, ...old } = disk();
    fs.writeFileSync(STATE_FILE, JSON.stringify(old));
    restart();
    expect(memory().refreshTokens).toEqual({});
    expect(logged('Malformed')).toBe(false);
  });
});

describe('client authentication on refresh', () => {
  const withBasic = (token: string, fields: Fields, headers: Fields): Response | Promise<Response> =>
    post('/token', { grant_type: 'refresh_token', refresh_token: token, ...fields }, headers);

  test('Basic plus the same client_id in the body is accepted, a different one is not', async () => {
    const client = register();
    const other = register();
    const tokens = await ok(login(client));
    const basic = basicAuth(client.client_id, client.client_secret!);
    await refused(withBasic(tokens.refresh_token, { client_id: other.client_id }, basic), 400, 'invalid_request');
    await refused(withBasic(tokens.refresh_token, creds(client), basic), 400, 'invalid_request');
    await ok(withBasic(tokens.refresh_token, { client_id: client.client_id }, basic));
  });

  test('bad Basic credentials plus a client_id never fall back to a public client', async () => {
    const client = register({ token_endpoint_auth_method: 'none' });
    const { client_id } = client;
    const tokens = await ok(login(client));
    const noColon = `Basic ${Buffer.from(client_id).toString('base64')}`;
    const bad = [
      basicAuth(client_id, 'wrong'), basicAuth(client_id, ''),
      { Authorization: noColon }, { Authorization: 'Basic' }, { Authorization: 'basic !!!' },
    ];
    for (const headers of bad) {
      await refused(withBasic(tokens.refresh_token, { client_id }, headers), 401, 'invalid_client');
    }
    await refused(withBasic(tokens.refresh_token, { client_id }, basicAuth('someone', 'x')), 400, 'invalid_request');
    await ok(refresh(tokens.refresh_token, { client_id }));
  });
});

describe('refusals are logged', () => {
  test('with a reason and the client id, and never with a token or caller-supplied text', async () => {
    const client = register();
    const other = register();
    const { client_id } = client;
    const plain = register({ grant_types: ['authorization_code'] });
    const tokens = await ok(login(client));
    const token = tokens.refresh_token;
    const cases: [Fields, string, string][] = [
      [{ client_id, client_secret: 'wrong' }, 'invalid_client', client_id],
      [{ client_id: 'made-up\nid', client_secret: 'x' }, 'invalid_client', 'unknown'],
      [creds(plain), 'unauthorized_client', plain.client_id],
      [creds(other), 'token_of_another_client', other.client_id],
      [{ ...creds(client), scope: 'admin' }, 'invalid_scope', client_id],
      [{ ...creds(client), resource: 'https://other.example' }, 'invalid_target', client_id],
      [{ ...creds(client), refresh_token: 'nope' }, 'unknown_token', client_id],
      [{ ...creds(client), refresh_token: '' }, 'invalid_request', client_id],
    ];
    for (const [fields, reason, id] of cases) {
      logs = [];
      expect((await refresh(token, fields)).status).toBeGreaterThanOrEqual(400);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toContain(`refused: ${reason} (client=${id})`);
      expectNoLeak(token);
    }
    advance(REFRESH_TOKEN_TTL_MS + 1);
    logs = [];
    await refused(refresh(token, creds(client)), 400, 'invalid_grant');
    expect(logged('refused: expired_token', client_id)).toBe(true);
  });
});

describe('other boundary cases', () => {
  test('a resource sent on a grant issued without one is refused', async () => {
    const client = register();
    const tokens = await ok(login(client, 'read', null));
    await refused(refresh(tokens.refresh_token, { ...creds(client), resource: RESOURCE }), 400, 'invalid_target');
    await ok(refresh(tokens.refresh_token, creds(client)));
  });

  test('revoking an already rotated refresh token ends the family', async () => {
    const client = register();
    const first = await ok(login(client));
    const second = await ok(refresh(first.refresh_token, creds(client)));
    expect((await post('/revoke', { ...creds(client), token: first.refresh_token })).status).toBe(200);
    expect(works(second.access_token)).toBe(false);
    await refused(refresh(second.refresh_token, creds(client)), 400, 'invalid_grant');
  });

  test('a numeric code_verifier or redirect_uri is 400', async () => {
    const good = { grant_type: 'authorization_code', code: 'c', client_id: 'i', code_verifier: 'v', redirect_uri: 'r' };
    for (const key of ['code_verifier', 'redirect_uri']) {
      await refused(postJson({ ...good, [key]: 1 }), 400, 'invalid_request: missing required parameters');
    }
  });

  test('/revoke with a non-string JSON value is 400 and revokes nothing', async () => {
    const client = register();
    const tokens = await ok(login(client));
    const good = { ...creds(client), token: tokens.access_token };
    for (const key of ['client_id', 'client_secret', 'token']) {
      for (const value of [1, null, ['x']]) {
        await refused(postJson({ ...good, [key]: value }, '/revoke'), 400, 'invalid_request');
      }
    }
    await refused(postJson(null, '/revoke'), 401, 'invalid_client');
    expect(works(tokens.access_token)).toBe(true);
    expect((await postJson(good, '/revoke')).status).toBe(200);
    expect(works(tokens.access_token)).toBe(false);
  });
});
