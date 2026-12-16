/** AI 連線（MCP + OAuth）的共用契約。擁有者：整合者。 */
import { z } from "zod";

/** /oauth/authorize 的網址參數（OAuth 2.1 授權碼流程，一律要 PKCE S256） */
export const AuthorizeQuery = z.object({
  response_type: z.literal("code", { error: "只支援 response_type=code" }),
  client_id: z.string().min(1).max(500),
  redirect_uri: z.string().min(1).max(2000).optional(),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256", { error: "只支援 PKCE S256" }),
  state: z.string().max(2000).optional(),
  scope: z.string().max(500).optional(),
  resource: z.string().max(2000).optional(),
});
export type AuthorizeQuery = z.infer<typeof AuthorizeQuery>;

export const AuthorizeDecisionInput = z.object({
  request: AuthorizeQuery,
  approve: z.boolean(),
});
export type AuthorizeDecisionInput = z.infer<typeof AuthorizeDecisionInput>;

export interface AuthorizeInfoDto {
  clientName: string;
  /** 授權後會回到哪裡（顯示主機名稱給使用者確認） */
  redirectTo: string;
}

/** 使用者已授權的 AI 工具 */
export interface OAuthGrantDto {
  id: string;
  clientName: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export const MCP_PATH = "/mcp";
/** 加入 Claude 等工具時的名稱 */
export const MCP_SERVER_NAME = "ncnu-class";
