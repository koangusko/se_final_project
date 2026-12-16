/**
 * OAuth 2.1 授權伺服器，給 AI 工具（Claude、ChatGPT、Cursor…）透過 MCP 以使用者身分操作。
 *
 * - 探索：/.well-known/oauth-protected-resource（RFC 9728）、/.well-known/oauth-authorization-server（RFC 8414）
 * - 註冊：POST /oauth/register（RFC 7591 動態註冊）；client_id 也可以是 https 網址（Client ID Metadata Document）
 * - 授權：前端頁面 /oauth/authorize（要登入），按「允許」呼叫 POST /api/oauth/authorize
 * - 換 token：POST /oauth/token（authorization_code + PKCE S256、refresh_token 輪替）
 * - 使用者在「AI 連線」頁看 GET /api/oauth/grants、撤銷 DELETE /api/oauth/grants/:id
 *
 * 公開 client（不發 client secret），一律 PKCE。授權碼 10 分鐘、access token 1 小時、refresh token 90 天。
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNotNull, or } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  AuthorizeDecisionInput,
  AuthorizeQuery,
  MCP_PATH,
  type AuthorizeInfoDto,
  type OAuthGrantDto,
} from "@class/shared/agents";
import { AppError, forbidden, notFound, unauthenticated } from "../core/errors.ts";
import type { AppEnv, CurrentUser } from "../core/http.ts";
import { validate } from "../core/validate.ts";
import type { Db } from "../db/client.ts";
import { oauthClients, oauthGrants, users } from "../db/schema/index.ts";

const CODE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const TOUCH_AFTER_MS = 10 * 60 * 1000;

const sha256 = (value: string) => createHash("sha256").update(value).digest();
const newToken = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

export const ACCESS_TOKEN_PREFIX = "ncnu_at";

/** 授權伺服器的網址（issuer）與 MCP 資源網址 */
export function oauthUrls(origin: string) {
  return {
    issuer: origin,
    resource: `${origin}${MCP_PATH}`,
    authorize: `${origin}/oauth/authorize`,
    token: `${origin}/oauth/token`,
    register: `${origin}/oauth/register`,
    resourceMetadata: `${origin}/.well-known/oauth-protected-resource`,
  };
}

/** 允許的 redirect_uri：https、本機的 http（CLI 工具用）、App 自訂 scheme（cursor:、vscode:） */
export function isAllowedRedirectUri(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") {
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  }
  return !["javascript:", "data:", "file:", "blob:", "about:", "vbscript:"].includes(url.protocol);
}

class OAuthError extends Error {
  readonly code: string;
  readonly status: 400 | 401;
  constructor(code: string, message: string, status: 400 | 401 = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const oauthErrorResponse = (c: Context, err: OAuthError) => {
  c.header("cache-control", "no-store");
  return c.json({ error: err.code, error_description: err.message }, err.status);
};

const ClientMetadataDocument = z.object({
  client_id: z.string(),
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(z.string()).min(1).max(20),
});

/** https 網址形式的 client_id：抓那份 metadata document，確認 client_id 一致後存起來 */
async function fetchClientMetadata(db: Db, clientId: string) {
  const url = new URL(clientId);
  const literalIp = /^[\d.]+$/.test(url.hostname) || url.hostname.includes(":");
  if (url.protocol !== "https:" || url.hostname === "localhost" || literalIp) return null;
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > 20_000) return null;
    const doc = ClientMetadataDocument.parse(JSON.parse(text));
    if (doc.client_id !== clientId || !doc.redirect_uris.every(isAllowedRedirectUri)) return null;
    const row = {
      id: clientId,
      name: doc.client_name ?? url.hostname,
      redirectUris: doc.redirect_uris,
    };
    await db
      .insert(oauthClients)
      .values(row)
      .onConflictDoUpdate({
        target: oauthClients.id,
        set: { name: row.name, redirectUris: row.redirectUris },
      });
    return row;
  } catch {
    return null;
  }
}

async function findClient(db: Db, clientId: string) {
  const [row] = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId));
  if (row) return row;
  if (clientId.startsWith("https://")) return fetchClientMetadata(db, clientId);
  return null;
}

/** 檢查授權請求，回傳 client 與實際使用的 redirect_uri */
async function checkAuthorizeRequest(db: Db, q: AuthorizeQuery) {
  const client = await findClient(db, q.client_id);
  if (!client) throw new AppError(400, "VALIDATION", "這個 AI 工具還沒註冊，請從工具裡重新連線");
  const redirectUri =
    q.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    throw new AppError(400, "VALIDATION", "回傳網址和註冊時不一致，請從工具裡重新連線");
  }
  return { client, redirectUri };
}

function withParams(uri: string, params: Record<string, string | undefined>) {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

async function issueTokens(db: Db, grantId: string, now: Date) {
  const access = newToken(ACCESS_TOKEN_PREFIX);
  const refresh = newToken("ncnu_rt");
  await db
    .update(oauthGrants)
    .set({
      codeHash: null,
      codeChallenge: null,
      codeExpiresAt: null,
      accessHash: sha256(access),
      accessExpiresAt: new Date(now.getTime() + ACCESS_TTL_MS),
      refreshHash: sha256(refresh),
      refreshExpiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      lastUsedAt: now,
    })
    .where(eq(oauthGrants.id, grantId));
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_MS / 1000,
    refresh_token: refresh,
  };
}

const pkceMatches = (verifier: string, challenge: string) => {
  const given = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return given.length === expected.length && timingSafeEqual(given, expected);
};

async function readTokenBody(c: Context): Promise<Record<string, string>> {
  const type = c.req.header("content-type") ?? "";
  if (type.includes("application/json")) {
    const body: unknown = await c.req.json().catch(() => ({}));
    return z.record(z.string(), z.string()).catch({}).parse(body);
  }
  const form = await c.req.parseBody().catch(() => ({}));
  return Object.fromEntries(
    Object.entries(form).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

async function exchangeToken(db: Db, body: Record<string, string>, now: Date) {
  const clientId = body.client_id;
  if (body.grant_type === "authorization_code") {
    const { code, code_verifier: verifier, redirect_uri: redirectUri } = body;
    if (!code || !verifier) throw new OAuthError("invalid_request", "缺少 code 或 code_verifier");
    const [grant] = await db
      .select()
      .from(oauthGrants)
      .where(and(eq(oauthGrants.codeHash, sha256(code)), gt(oauthGrants.codeExpiresAt, now)));
    if (!grant?.codeChallenge || (clientId && clientId !== grant.clientId)) {
      throw new OAuthError("invalid_grant", "授權碼無效或已過期");
    }
    if (redirectUri && redirectUri !== grant.redirectUri) {
      throw new OAuthError("invalid_grant", "redirect_uri 不一致");
    }
    if (!pkceMatches(verifier, grant.codeChallenge)) {
      throw new OAuthError("invalid_grant", "code_verifier 不正確");
    }
    return issueTokens(db, grant.id, now);
  }
  if (body.grant_type === "refresh_token") {
    const refresh = body.refresh_token;
    if (!refresh) throw new OAuthError("invalid_request", "缺少 refresh_token");
    const [grant] = await db
      .select()
      .from(oauthGrants)
      .where(
        and(eq(oauthGrants.refreshHash, sha256(refresh)), gt(oauthGrants.refreshExpiresAt, now)),
      );
    if (!grant || (clientId && clientId !== grant.clientId)) {
      throw new OAuthError("invalid_grant", "refresh token 無效、已過期或已撤銷");
    }
    return issueTokens(db, grant.id, now);
  }
  throw new OAuthError("unsupported_grant_type", "只支援 authorization_code 與 refresh_token");
}

const RegisterInput = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(20),
  client_name: z.string().trim().max(200).optional(),
});

/** 掛在網站根目錄：探索文件、動態註冊、換 token。AI 工具從自己的伺服器或本機呼叫，開放 CORS。 */
export const oauthPublicRoutes = new Hono<AppEnv>()
  .use(
    "*",
    cors({
      origin: "*",
      allowHeaders: ["authorization", "content-type", "mcp-protocol-version"],
      exposeHeaders: ["www-authenticate"],
    }),
  )
  .get("/.well-known/oauth-protected-resource/*", (c) => c.json(protectedResource(c)))
  .get("/.well-known/oauth-protected-resource", (c) => c.json(protectedResource(c)))
  .get("/.well-known/oauth-authorization-server/*", (c) => c.json(authorizationServer(c)))
  .get("/.well-known/oauth-authorization-server", (c) => c.json(authorizationServer(c)))
  .get("/.well-known/openid-configuration", (c) => c.json(authorizationServer(c)))
  .post("/oauth/register", async (c) => {
    const parsed = RegisterInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || !parsed.data.redirect_uris.every(isAllowedRedirectUri)) {
      return oauthErrorResponse(
        c,
        new OAuthError(
          "invalid_redirect_uri",
          "redirect_uris 必須是 https、本機 http 或 App 的網址",
        ),
      );
    }
    const { redirect_uris: redirectUris, client_name: name } = parsed.data;
    const id = `ncnu_client_${randomBytes(16).toString("base64url")}`;
    const [client] = await c.var.db
      .insert(oauthClients)
      .values({ id, name: name || "AI 工具", redirectUris })
      .returning();
    if (!client) throw new Error("註冊失敗");
    c.header("cache-control", "no-store");
    return c.json(
      {
        client_id: client.id,
        client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
        client_name: client.name,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      201,
    );
  })
  .post("/oauth/token", async (c) => {
    try {
      const tokens = await exchangeToken(c.var.db, await readTokenBody(c), new Date());
      c.header("cache-control", "no-store");
      return c.json(tokens);
    } catch (err) {
      if (err instanceof OAuthError) return oauthErrorResponse(c, err);
      throw err;
    }
  });

function protectedResource(c: Context<AppEnv>) {
  const urls = oauthUrls(c.var.config.appOrigin);
  return {
    resource: urls.resource,
    authorization_servers: [urls.issuer],
    bearer_methods_supported: ["header"],
    resource_name: "暨大管院空間系統",
  };
}

function authorizationServer(c: Context<AppEnv>) {
  const urls = oauthUrls(c.var.config.appOrigin);
  return {
    issuer: urls.issuer,
    authorization_endpoint: urls.authorize,
    token_endpoint: urls.token,
    registration_endpoint: urls.register,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/** 授權頁與 AI 連線頁用（要用瀏覽器登入，不接受 AI 的 token） */
function requireBrowserUser(c: Context<AppEnv>): CurrentUser {
  const user = c.var.realUser;
  if (!user || c.var.sessionId === null) throw unauthenticated();
  if (user.status !== "approved") throw forbidden("帳號通過審核後才能連接 AI 工具");
  return user;
}

export const oauthApiRoutes = new Hono<AppEnv>()
  .get("/authorize-info", validate("query", AuthorizeQuery), async (c) => {
    requireBrowserUser(c);
    const { client, redirectUri } = await checkAuthorizeRequest(c.var.db, c.req.valid("query"));
    const info: AuthorizeInfoDto = { clientName: client.name, redirectTo: redirectUri };
    return c.json({ info });
  })
  .post("/authorize", validate("json", AuthorizeDecisionInput), async (c) => {
    const user = requireBrowserUser(c);
    const { request, approve } = c.req.valid("json");
    const { client, redirectUri } = await checkAuthorizeRequest(c.var.db, request);
    const iss = oauthUrls(c.var.config.appOrigin).issuer;
    if (!approve) {
      return c.json({
        redirectTo: withParams(redirectUri, { error: "access_denied", state: request.state, iss }),
      });
    }
    const code = newToken("ncnu_code");
    await c.var.db.insert(oauthGrants).values({
      clientId: client.id,
      userId: user.id,
      codeHash: sha256(code),
      codeChallenge: request.code_challenge,
      redirectUri,
      codeExpiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    return c.json({ redirectTo: withParams(redirectUri, { code, state: request.state, iss }) });
  })
  .get("/grants", async (c) => {
    const user = requireBrowserUser(c);
    const rows = await c.var.db
      .select({
        id: oauthGrants.id,
        clientName: oauthClients.name,
        createdAt: oauthGrants.createdAt,
        lastUsedAt: oauthGrants.lastUsedAt,
      })
      .from(oauthGrants)
      .innerJoin(oauthClients, eq(oauthGrants.clientId, oauthClients.id))
      .where(
        and(
          eq(oauthGrants.userId, user.id),
          or(isNotNull(oauthGrants.accessHash), isNotNull(oauthGrants.refreshHash)),
        ),
      )
      .orderBy(desc(oauthGrants.createdAt));
    const grants: OAuthGrantDto[] = rows.map((row) => ({
      id: row.id,
      clientName: row.clientName,
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    }));
    return c.json({ grants });
  })
  .delete("/grants/:id", validate("param", z.object({ id: z.uuid() })), async (c) => {
    const user = requireBrowserUser(c);
    const deleted = await c.var.db
      .delete(oauthGrants)
      .where(and(eq(oauthGrants.id, c.req.valid("param").id), eq(oauthGrants.userId, user.id)))
      .returning({ id: oauthGrants.id });
    if (deleted.length === 0) throw notFound("連線");
    return c.json({ ok: true as const });
  });

/** Authorization: Bearer 的 access token -> 使用者；無效或過期回傳 null */
export async function validateAccessToken(db: Db, token: string, now = new Date()) {
  if (!token.startsWith(`${ACCESS_TOKEN_PREFIX}_`)) return null;
  const [row] = await db
    .select({
      grantId: oauthGrants.id,
      lastUsedAt: oauthGrants.lastUsedAt,
      user: {
        id: users.id,
        name: users.name,
        displayName: users.lineDisplayName,
        pictureUrl: users.linePictureUrl,
        role: users.role,
        status: users.status,
        affiliation: users.affiliation,
      },
    })
    .from(oauthGrants)
    .innerJoin(users, eq(oauthGrants.userId, users.id))
    .where(and(eq(oauthGrants.accessHash, sha256(token)), gt(oauthGrants.accessExpiresAt, now)));
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > TOUCH_AFTER_MS) {
    await db.update(oauthGrants).set({ lastUsedAt: now }).where(eq(oauthGrants.id, row.grantId));
  }
  return row.user satisfies CurrentUser;
}

export const bearerToken = (header: string | undefined) =>
  header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
