import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../core/http.ts";
import {
  clearSessionCookie,
  clearViewAsCookie,
  readSessionCookie,
  readViewAsCookie,
  writeSessionCookie,
} from "./cookies.ts";
import { bearerToken, validateAccessToken } from "./oauth.ts";
import { validateSessionToken } from "./session.ts";

/**
 * 讀 session cookie，把登入者放進 c.var.user。不擋任何請求，擋人用 core/guards.ts。
 * 管理員切換檢視身分時，c.var.user 換成切換後的身分（訪客是 null），實際帳號在 c.var.realUser。
 * 沒有 session cookie 但帶了 AI 工具的 access token（Authorization: Bearer）時，以授權的使用者身分處理，
 * 這時 sessionId 是 null，不套用切換檢視身分。
 */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("user", null);
  c.set("realUser", null);
  c.set("viewAs", null);
  c.set("sessionId", null);
  const token = readSessionCookie(c);
  if (token) {
    const result = await validateSessionToken(c.var.db, token);
    if (result) {
      c.set("user", result.user);
      c.set("realUser", result.user);
      c.set("sessionId", result.sessionId);
      if (result.refreshed) writeSessionCookie(c, token, result.expiresAt);
    } else {
      clearSessionCookie(c);
    }
  } else {
    const access = bearerToken(c.req.header("authorization"));
    if (access) {
      const user = await validateAccessToken(c.var.db, access);
      if (user) {
        c.set("user", user);
        c.set("realUser", user);
      }
      await next();
      return;
    }
  }

  const viewAs = readViewAsCookie(c);
  if (viewAs) {
    const real = c.var.realUser;
    if (real && real.role === "admin" && real.status === "approved") {
      c.set("viewAs", viewAs);
      c.set("user", viewAs === "guest" ? null : { ...real, role: viewAs });
    } else {
      clearViewAsCookie(c);
    }
  }
  await next();
});

/**
 * CSRF 防護：非 GET 請求如果瀏覽器標明來自其他網站就拒絕。
 * Sec-Fetch-Site 所有現行瀏覽器都會送；舊瀏覽器沒有這個 header 時改看 Origin。
 */
export const csrfMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const method = c.req.method;
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const site = c.req.header("sec-fetch-site");
    const origin = c.req.header("origin");
    const ok =
      site !== undefined
        ? site === "same-origin" || site === "none"
        : origin === undefined || origin === c.var.config.appOrigin;
    if (!ok) return c.json({ error: { code: "FORBIDDEN", message: "跨站請求被拒絕" } }, 403);
  }
  await next();
});
