/** AI 連線：把網站加進 Claude、ChatGPT、Cursor 等 AI 工具（MCP），以及管理已授權的工具 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { MCP_PATH, MCP_SERVER_NAME, type OAuthGrantDto } from "@class/shared/agents";
import { formatDateTime } from "@class/shared/time";
import {
  Button,
  buttonClass,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  Section,
} from "../components/ui/index.ts";
import { api, unwrap } from "../lib/api.ts";
import { useMe } from "../lib/auth.ts";
import { CopyLine } from "../modules/agents/CopyButton.tsx";

export const Route = createFileRoute("/agents")({
  component: AgentsPage,
});

const CONNECTOR_NAME = "暨大管院空間";

const grantsQuery = {
  queryKey: ["agents", "grants"],
  queryFn: async () => (await unwrap(api.oauth.grants.$get())).grants,
};

function AgentsPage() {
  const me = useMe();
  const origin = window.location.origin;
  const mcpUrl = `${origin}${MCP_PATH}`;
  const httpConfig = { type: "http", url: mcpUrl };
  const links = {
    claude: `https://claude.ai/customize/connectors?${new URLSearchParams({
      connectorName: CONNECTOR_NAME,
      connectorUrl: mcpUrl,
    })}`,
    cursor: `cursor://anysphere.cursor-deeplink/mcp/install?${new URLSearchParams({
      name: MCP_SERVER_NAME,
      config: btoa(JSON.stringify({ url: mcpUrl })),
    })}`,
    vscode: `vscode:mcp/install?${encodeURIComponent(
      JSON.stringify({ name: MCP_SERVER_NAME, ...httpConfig }),
    )}`,
  };

  return (
    <div className="space-y-3">
      <PageHeader
        title="AI 連線"
        description="把這個網站加進你用的 AI，之後直接用對話查空教室、預約教室與物品、排課；管理員也能審核。AI 的權限和你在網站上一樣。"
      />

      <Section title="跟 AI 說一句就好">
        <p className="mb-3 text-sm text-ink-muted">
          會自己執行指令的 agent（Claude Code、Codex、Gemini CLI
          等），把下面這句話貼給它，它會讀說明並自己加入，接著在跳出的網頁登入並按「允許」。
        </p>
        <CopyLine text={`讀 ${origin}/llms.txt，照說明把這個網站的 MCP 伺服器加進來`} />
      </Section>

      <div className="grid gap-3 md:grid-cols-2">
        <Platform
          name="Claude"
          note="網頁、桌面、手機 App 都能用，免費方案可以加一個自訂連接器。"
          action={
            <a
              className={buttonClass("primary", "sm")}
              href={links.claude}
              target="_blank"
              rel="noreferrer"
            >
              加到 Claude
            </a>
          }
        >
          <p>
            如果沒有自動帶入：自訂 → 連接器 → 新增自訂連接器，名稱填「{CONNECTOR_NAME}」，網址貼上：
          </p>
          <CopyLine text={mcpUrl} />
        </Platform>
        <Platform name="ChatGPT" note="需要付費方案；只能在網頁版新增。">
          <p>設定裡找到連接器（或 Plugins）→ 新增自訂 MCP 伺服器，網址貼上：</p>
          <CopyLine text={mcpUrl} />
        </Platform>
        <Platform
          name="Cursor"
          action={
            <a className={buttonClass("primary", "sm")} href={links.cursor}>
              加到 Cursor
            </a>
          }
        >
          <p>按了會打開 Cursor 的安裝畫面。</p>
        </Platform>
        <Platform
          name="VS Code（Copilot）"
          action={
            <a className={buttonClass("primary", "sm")} href={links.vscode}>
              加到 VS Code
            </a>
          }
        >
          <p>按了會打開 VS Code 的安裝畫面。</p>
        </Platform>
        <Platform name="Claude Code" note="加完在 Claude Code 裡輸入 /mcp 登入。">
          <CopyLine text={`claude mcp add --transport http ${MCP_SERVER_NAME} ${mcpUrl}`} />
        </Platform>
        <Platform name="Codex CLI">
          <CopyLine text={`codex mcp add ${MCP_SERVER_NAME} --url ${mcpUrl}`} />
          <CopyLine text={`codex mcp login ${MCP_SERVER_NAME}`} />
        </Platform>
        <Platform name="Gemini CLI">
          <CopyLine text={`gemini mcp add --transport http ${MCP_SERVER_NAME} ${mcpUrl}`} />
        </Platform>
        <Platform name="其他 MCP 工具" note="支援遠端 MCP 與 OAuth 的工具都可以用這個網址。">
          <CopyLine text={mcpUrl} />
        </Platform>
      </div>

      <Section title="可以這樣說">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            "下週三 13:00–15:00 借管228 開讀書會，要一支投影筆",
            "週四下午有哪些 40 人以上的空教室？",
            "我的資訊安全課 12/24 停一次",
            "新增一門課，整學期每週二 e、f 節在管B03",
            "我有哪些預約還在審核？",
            "（管理員）列出待審核的預約，事由不清楚的先退件",
          ].map((line) => (
            <li key={line} className="rounded-control bg-surface-muted px-3 py-2">
              {line}
            </li>
          ))}
        </ul>
      </Section>

      {me?.status === "approved" && <Grants />}
    </div>
  );
}

function Platform({
  name,
  note,
  action,
  children,
}: {
  name: string;
  note?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2 rounded-card bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold">{name}</h2>
        {action}
      </div>
      {note && <p className="text-sm text-ink-muted">{note}</p>}
      <div className="space-y-2 text-sm">{children}</div>
    </section>
  );
}

function Grants() {
  const qc = useQueryClient();
  const grants = useQuery(grantsQuery);
  const [revoking, setRevoking] = useState<OAuthGrantDto | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => unwrap(api.oauth.grants[":id"].$delete({ param: { id } })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: grantsQuery.queryKey });
      setRevoking(null);
    },
  });
  return (
    <Section title="已連線的 AI 工具">
      {grants.isPending ? (
        <LoadingBlock />
      ) : grants.isError ? (
        <ErrorBlock error={grants.error} onRetry={() => void grants.refetch()} />
      ) : grants.data.length === 0 ? (
        <EmptyState
          title="還沒有連線"
          description="加入後第一次使用時，會跳到這個網站請你登入並按「允許」。"
        />
      ) : (
        <DataTable
          rows={grants.data}
          rowKey={(g) => g.id}
          columns={[
            { header: "工具", mobile: "title", cell: (g) => g.clientName },
            { header: "授權時間", cell: (g) => formatDateTime(g.createdAt) },
            {
              header: "最近使用",
              cell: (g) => (g.lastUsedAt ? formatDateTime(g.lastUsedAt) : "還沒用過"),
            },
          ]}
          actions={(g) => (
            <Button
              size="sm"
              variant="ghost"
              className="text-danger!"
              onClick={() => {
                revoke.reset();
                setRevoking(g);
              }}
            >
              撤銷
            </Button>
          )}
        />
      )}
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={`撤銷「${revoking?.clientName ?? ""}」的連線？`}
        description="撤銷後這個工具不能再以你的身分操作，要用的話得重新連線授權。"
        confirmLabel="撤銷"
        danger
        loading={revoke.isPending}
        error={revoke.error}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
      />
    </Section>
  );
}
