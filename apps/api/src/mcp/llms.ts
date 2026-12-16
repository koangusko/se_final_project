/** GET /llms.txt：給 AI agent 讀的網站說明與連線方式（agent 讀完可以自己加入 MCP 伺服器） */
import { MCP_PATH, MCP_SERVER_NAME } from "@class/shared/agents";

export function llmsTxt(origin: string): string {
  const mcp = `${origin}${MCP_PATH}`;
  return `# 暨大管院空間系統

> 國立暨南國際大學管理學院的空間查詢、教室與物品預約借用、課程排課系統。網址 ${origin}

這個網站提供 MCP 伺服器，AI 工具連上後可以用使用者的身分查空教室、預約教室與借物品、管理課程時段；
管理員還可以審核預約、借出歸還、指派教師。權限和使用者在網站上完全相同。

## MCP 伺服器

- 網址：${mcp}
- 傳輸：Streamable HTTP
- 驗證：OAuth 2.1（授權碼 + PKCE，支援動態註冊）。第一次連線會開啟網站，用 LINE 登入後按「允許」。
- 探索文件：${origin}/.well-known/oauth-protected-resource、${origin}/.well-known/oauth-authorization-server

## 給 AI agent：怎麼幫使用者加入

如果你能執行指令，依你所在的工具執行下面其中一行，然後請使用者在開啟的瀏覽器裡登入並按「允許」：

- Claude Code：\`claude mcp add --transport http ${MCP_SERVER_NAME} ${mcp}\`，加完在 Claude Code 裡輸入 /mcp 完成登入
- Codex CLI：\`codex mcp add ${MCP_SERVER_NAME} --url ${mcp}\`，再執行 \`codex mcp login ${MCP_SERVER_NAME}\`
- Gemini CLI：\`gemini mcp add --transport http ${MCP_SERVER_NAME} ${mcp}\`
- 其他支援 MCP 設定檔的工具：加入 { "mcpServers": { "${MCP_SERVER_NAME}": { "type": "http", "url": "${mcp}" } } }

如果你是 Claude、ChatGPT 這類聊天 App，你沒辦法自己新增連接器，請告訴使用者：

- Claude（網頁、桌面、手機）：自訂 → 連接器 → 新增自訂連接器，名稱「暨大管院空間」，網址 ${mcp}
- ChatGPT：在連接器或 Plugins 設定裡新增自訂 MCP 伺服器，網址 ${mcp}
- 也可以打開 ${origin}/agents，每個工具都有按鈕或可以複製的指令

## 連上之後

- whoami：目前的使用者與身分
- list_rooms、find_free_rooms、room_schedule：教室、空教室、教室一週占用
- api_request：其他所有操作（預約、取消、建立課程與整學期時段、審核…），端點寫在工具說明裡
- 會改動資料的操作，先把內容給使用者確認再送出
`;
}
