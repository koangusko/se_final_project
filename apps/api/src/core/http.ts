/**
 * 每個 route 都拿得到的共用物件：c.var.db、c.var.config、c.var.user。
 * 模組的 route 一律寫成 new Hono<AppEnv>()。
 */
import type { ViewAsRole } from "@class/shared/core";
import type { Role, UserStatus } from "@class/shared/permissions";
import type { Db } from "../db/client.ts";
import type { Config } from "../env.ts";
import type { LineClient } from "../auth/line.ts";

export interface CurrentUser {
  id: string;
  name: string | null;
  displayName: string;
  pictureUrl: string | null;
  role: Role;
  status: UserStatus;
  affiliation: string | null;
}

export interface AppEnv {
  Variables: {
    db: Db;
    config: Config;
    line: LineClient;
    /** 沒登入是 null。管理員切換檢視身分時是切換後的身分（訪客模式是 null） */
    user: CurrentUser | null;
    /** 實際登入的帳號，不受切換檢視身分影響。只有 auth 路由用得到 */
    realUser: CurrentUser | null;
    /** 管理員切換檢視身分時的身分；沒有切換時是 null */
    viewAs: ViewAsRole | null;
    sessionId: string | null;
  };
}
