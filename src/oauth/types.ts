/**
 * OAuth 2.1 types for Oracle v3
 *
 * Used by the OAuthProvider and Hono route handlers.
 * Persisted to ORACLE_DATA_DIR/.oauth-state.json
 */

export interface OAuthTokenData {
  client_id: string;
  scopes: string[];
  expires_at: number;
  resource?: string;
  /** Links the token to its refresh-token family. Absent = no refresh token was issued. */
  family_id?: string;
}

export interface OAuthRefreshTokenData {
  client_id: string;
  /** Scopes of the original grant. A narrower refresh does not shrink them. */
  scopes: string[];
  resource?: string;
  /** Shared by every token that descends from one authorization code. */
  family_id: string;
  expires_at: number;
  /** When the token was exchanged. Absent = usable; 0 = superseded by a retry, never usable. */
  used_at?: number;
  /** Key (sha256 hex) of the refresh token that replaced this one. */
  successor?: string;
  /** Key (sha256 hex) of the access token issued together with this one. Absent in older records. */
  access_key?: string;
  /** When the family was created. Absent = counted from this token's own issue. */
  family_created_at?: number;
}

export interface OAuthState {
  clients: Record<string, OAuthClientInfo>;
  /**
   * Keyed by sha256hex(rawAccessToken) when `tokenKeyVersion === 'sha256'`.
   * Legacy state files (tokenKeyVersion absent) are keyed by the raw token
   * and migrated in-place on load — see OAuthProvider.migrateTokenKeys.
   */
  tokens: Record<string, OAuthTokenData>;
  /** Keyed by sha256hex(rawRefreshToken). Absent in older state files. */
  refreshTokens?: Record<string, OAuthRefreshTokenData>;
  /**
   * Token storage scheme version. Absent = legacy raw-key (migrated on load).
   * 'sha256' = keys are SHA-256(token) hex (hash-before-lookup side-channel fix).
   */
  tokenKeyVersion?: 'sha256';
}

export interface OAuthClientInfo {
  client_id: string;
  client_secret?: string;
  redirect_uris: string[];
  client_name?: string;
  grant_types?: string[];
  response_types?: string[];
  scope?: string;
  token_endpoint_auth_method?: string;
}

export interface PendingAuthorization {
  client_id: string;
  state?: string;
  scopes: string[];
  code_challenge: string;
  redirect_uri: string;
  resource?: string;
  created_at: number;
  failed_attempts: number;
}
