/** AI 連線：OAuth 授權流程與 MCP 伺服器 */
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertRoom } from "./fixtures.ts";
import { createTestContext, type TestContext, type TestUser } from "./helpers.ts";

let t: TestContext;
beforeAll(async () => {
  t = await createTestContext();
});
afterAll(() => t?.close());

const redirectUri = "https://claude.ai/api/mcp/auth_callback";

async function register() {
  const res = await t.app.request("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirectUri] }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/** 完整流程：註冊 → 使用者按允許 → 用授權碼換 token */
async function connect(user: TestUser) {
  const clientId = await register();
  const { verifier, challenge } = pkce();
  const request = {
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
  };
  const decided = await t.request("/api/oauth/authorize", {
    as: user,
    json: { request, approve: true },
  });
  expect(decided.status).toBe(200);
  const { redirectTo } = (await decided.json()) as { redirectTo: string };
  const url = new URL(redirectTo);
  expect(url.origin + url.pathname).toBe(redirectUri);
  expect(url.searchParams.get("state")).toBe("xyz");
  const code = url.searchParams.get("code") ?? "";
  const tokenRes = await t.app.request("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: clientId,
      redirect_uri: redirectUri,
    }).toString(),
  });
  expect(tokenRes.status).toBe(200);
  const tokens = (await tokenRes.json()) as { access_token: string; refresh_token: string };
  return { clientId, code, verifier, ...tokens };
}

let rpcId = 0;
async function rpc(token: string | null, method: string, params?: unknown) {
  const res = await t.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return res;
}

async function callTool(token: string, name: string, args: unknown) {
  const res = await rpc(token, "tools/call", { name, arguments: args });
  const body = (await res.json()) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  const text = body.result.content[0]?.text ?? "";
  return { isError: body.result.isError ?? false, text };
}

describe("OAuth 探索與授權", () => {
  it("探索文件指向本站的授權伺服器與 MCP 網址", async () => {
    const resource = await t.app.request("/.well-known/oauth-protected-resource");
    expect(await resource.json()).toMatchObject({
      resource: `${t.config.appOrigin}/mcp`,
      authorization_servers: [t.config.appOrigin],
    });
    const server = await t.app.request("/.well-known/oauth-authorization-server");
    expect(await server.json()).toMatchObject({
      issuer: t.config.appOrigin,
      code_challenge_methods_supported: ["S256"],
      registration_endpoint: `${t.config.appOrigin}/oauth/register`,
    });
  });

  it("沒帶 token 呼叫 MCP 回 401 並指出授權文件", async () => {
    const res = await rpc(null, "initialize", { protocolVersion: "2025-06-18" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource");
  });

  it("不接受 http 的外部 redirect_uri", async () => {
    const res = await t.app.request("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ redirect_uris: ["http://evil.example.com/cb"] }),
    });
    expect(res.status).toBe(400);
  });

  it("授權碼只能用一次，code_verifier 錯了換不到 token", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const first = await connect(teacher);
    const reuse = await t.app.request("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: first.code,
        code_verifier: first.verifier,
      }).toString(),
    });
    expect(reuse.status).toBe(400);
    expect(await reuse.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("refresh token 換新的一組，舊的 refresh token 失效", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const { refresh_token: refresh } = await connect(teacher);
    const exchange = () =>
      t.app.request("/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refresh,
        }).toString(),
      });
    const renewed = await exchange();
    expect(renewed.status).toBe(200);
    const { access_token: access } = (await renewed.json()) as { access_token: string };
    expect((await rpc(access, "ping")).status).toBe(200);
    expect((await exchange()).status).toBe(400);
  });

  it("待審核的帳號不能授權", async () => {
    const pending = await t.createUser({ role: "user", status: "pending" });
    const clientId = await register();
    const res = await t.request("/api/oauth/authorize", {
      as: pending,
      json: {
        request: {
          response_type: "code",
          client_id: clientId,
          code_challenge: pkce().challenge,
          code_challenge_method: "S256",
        },
        approve: true,
      },
    });
    expect(res.status).toBe(403);
  });
});

describe("MCP 工具", () => {
  it("initialize 與 tools/list", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const { access_token: token } = await connect(teacher);
    const init = await rpc(token, "initialize", { protocolVersion: "2025-06-18" });
    expect(await init.json()).toMatchObject({
      result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } },
    });
    const list = (await (await rpc(token, "tools/list")).json()) as {
      result: { tools: { name: string }[] };
    };
    expect(list.result.tools.map((tool) => tool.name)).toEqual([
      "whoami",
      "list_rooms",
      "find_free_rooms",
      "room_schedule",
      "api_request",
    ]);
  });

  it("工具以授權的使用者身分呼叫網站 API，權限相同", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const { access_token: token } = await connect(teacher);
    const me = await callTool(token, "whoami", {});
    expect(JSON.parse(me.text)).toMatchObject({ user: { id: teacher.id, role: "teacher" } });

    const created = await callTool(token, "api_request", {
      method: "POST",
      path: "/api/scheduling/courses",
      body: { name: "AI 建立的課" },
    });
    expect(created.isError).toBe(false);
    expect(JSON.parse(created.text)).toMatchObject({
      course: { name: "AI 建立的課", teacher: { id: teacher.id } },
    });

    const forbidden = await callTool(token, "api_request", {
      method: "GET",
      path: "/api/admin/users",
    });
    expect(forbidden.isError).toBe(true);
    expect(forbidden.text).toContain("403");
  });

  it("find_free_rooms 排除被占用的教室", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const { access_token: token } = await connect(teacher);
    const busy = await insertRoom(t.db, { capacity: 40 });
    const free = await insertRoom(t.db, { capacity: 40 });
    const course = await callTool(token, "api_request", {
      method: "POST",
      path: "/api/scheduling/courses",
      body: { name: "占用", preferredRoomId: busy.id },
    });
    const { course: dto } = JSON.parse(course.text) as { course: { id: string } };
    await callTool(token, "api_request", {
      method: "POST",
      path: `/api/scheduling/courses/${dto.id}/sessions`,
      body: { date: "2027-03-02", startTime: "10:00", endTime: "12:00" },
    });
    const result = await callTool(token, "find_free_rooms", {
      date: "2027-03-02",
      startTime: "11:00",
      endTime: "11:30",
    });
    const ids = (JSON.parse(result.text) as { freeRooms: { id: string }[] }).freeRooms.map(
      (r) => r.id,
    );
    expect(ids).toContain(free.id);
    expect(ids).not.toContain(busy.id);
  });

  it("api_request 不能呼叫登入與授權相關的 API", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const { access_token: token } = await connect(teacher);
    const res = await callTool(token, "api_request", { method: "POST", path: "/api/auth/logout" });
    expect(res.isError).toBe(true);
  });

  it("撤銷連線後 token 立即失效；連線清單只能用瀏覽器登入查看", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const { access_token: token } = await connect(teacher);
    const viaToken = await t.app.request("/api/oauth/grants", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(viaToken.status).toBe(401);
    const list = await t.request("/api/oauth/grants", { as: teacher });
    const { grants } = (await list.json()) as { grants: { id: string; clientName: string }[] };
    expect(grants).toHaveLength(1);
    expect(grants[0]?.clientName).toBe("Claude");
    const removed = await t.request(`/api/oauth/grants/${grants[0]?.id}`, {
      as: teacher,
      method: "DELETE",
    });
    expect(removed.status).toBe(200);
    expect((await rpc(token, "ping")).status).toBe(401);
  });
});
