/** OAuth 授權頁：AI 工具連線時開啟，使用者登入後按「允許」或「拒絕」 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AuthorizeQuery } from "@class/shared/agents";
import {
  Button,
  Card,
  EmptyState,
  ErrorBlock,
  InlineError,
  LoadingBlock,
} from "../../components/ui/index.ts";
import { api, unwrap } from "../../lib/api.ts";
import { requireApproved } from "../../lib/auth.ts";

export const Route = createFileRoute("/oauth/authorize")({
  validateSearch: (search: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(search).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    ),
  beforeLoad: requireApproved,
  component: AuthorizePage,
});

function AuthorizePage() {
  const { me } = Route.useRouteContext();
  const parsed = AuthorizeQuery.safeParse(Route.useSearch());
  const request = parsed.success ? parsed.data : null;
  const info = useQuery({
    queryKey: ["agents", "authorize-info", request],
    enabled: request !== null,
    queryFn: async () => (await unwrap(api.oauth["authorize-info"].$get({ query: request! }))).info,
    retry: false,
  });
  const decide = useMutation({
    mutationFn: (approve: boolean) =>
      unwrap(api.oauth.authorize.$post({ json: { request: request!, approve } })),
    onSuccess: ({ redirectTo }) => {
      window.location.href = redirectTo;
    },
  });

  if (!request) {
    return <EmptyState title="連線網址不完整" description="請回到 AI 工具重新連線。" />;
  }
  if (info.isPending) return <LoadingBlock />;
  if (info.isError) return <ErrorBlock error={info.error} />;

  const host = (() => {
    try {
      const url = new URL(info.data.redirectTo);
      return url.protocol.startsWith("http") ? url.host : url.protocol.replace(":", "");
    } catch {
      return info.data.redirectTo;
    }
  })();

  return (
    <div className="mx-auto max-w-lg">
      <Card>
        <p className="text-sm text-ink-muted">AI 連線授權</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-[-0.02em]">
          允許「{info.data.clientName}」以你的身分使用？
        </h1>
        <p className="mt-3 text-sm">
          登入身分：<strong>{me.name ?? me.displayName}</strong>
        </p>
        <ul className="mt-4 space-y-1.5 text-sm">
          <li>查詢教室、空教室與借用狀況</li>
          <li>以你的名義預約教室、借物品、取消預約</li>
          <li>新增、修改你的課程與上課時段</li>
          {me.role === "admin" && <li>管理員功能：審核預約、借出歸還、指派教師等</li>}
        </ul>
        <p className="mt-4 text-sm text-ink-muted">
          權限和你在網站上相同。授權後會回到 {host}；之後可以在「AI 連線」頁隨時撤銷。
        </p>
        <InlineError error={decide.error} />
        <div className="mt-5 flex justify-end gap-2">
          <Button
            variant="secondary"
            disabled={decide.isPending}
            onClick={() => decide.mutate(false)}
          >
            拒絕
          </Button>
          <Button loading={decide.isPending} onClick={() => decide.mutate(true)}>
            允許
          </Button>
        </div>
      </Card>
    </div>
  );
}
