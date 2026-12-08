import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState, type ComponentType } from "react";
import { z } from "zod";
import type { DevLoginInput } from "@class/shared/core";
import { Button, Card, ErrorBlock, InlineError } from "../components/ui/index.ts";
import { api, unwrap } from "../lib/api.ts";
import { authConfigQuery, lineLoginUrl, meQuery } from "../lib/auth.ts";
import { cn } from "../lib/cn.ts";
import { IconBuilding, IconCalendar, IconDoc } from "../components/icons.tsx";

const ERRORS: Record<string, string> = {
  cancelled: "你取消了 LINE 登入。",
  state: "登入逾時或連結失效，請再試一次。",
  line: "LINE 登入失敗，請稍後再試。",
};

export const Route = createFileRoute("/login")({
  validateSearch: z.object({
    redirect: z.string().optional(),
    error: z.string().optional(),
  }),
  beforeLoad: async ({ context, search }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (me?.status === "approved") throw redirect({ href: search.redirect ?? "/" });
    if (me) throw redirect({ to: "/register" });
  },
  component: LoginPage,
});

function LoginPage() {
  const { redirect: redirectTo = "/", error } = Route.useSearch();
  const config = useQuery(authConfigQuery);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [devBusy, setDevBusy] = useState<string | null>(null);
  const [devError, setDevError] = useState<unknown>(null);

  async function devLogin(as: DevLoginInput["as"]) {
    setDevBusy(as);
    setDevError(null);
    try {
      await unwrap(api.auth["dev-login"].$post({ json: { as } }));
      await qc.invalidateQueries({ queryKey: ["auth"] });
      await navigate({ href: as === "pending" ? "/register" : redirectTo });
    } catch (err) {
      setDevError(err);
    } finally {
      setDevBusy(null);
    }
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-3 sm:pt-6 md:grid-cols-2">
      <Card className="space-y-5 sm:p-8">
        <div>
          <p className="text-xs font-bold text-highlight">歡迎</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">
            登入管院空間
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            使用 LINE 帳號登入。第一次登入需要填寫註冊資料，管理員核准後即可使用。
          </p>
        </div>
        {error && <ErrorBlock error={new Error(ERRORS[error] ?? "登入失敗")} />}
        {config.data?.lineEnabled === false && (
          <p className="rounded-control bg-warning-soft px-3.5 py-3 text-sm font-semibold text-warning">
            伺服器尚未設定 LINE 登入。
          </p>
        )}
        <a
          href={lineLoginUrl(redirectTo)}
          className="flex h-12 w-full items-center justify-center rounded-full bg-[#06c755] font-bold text-white hover:bg-[#05b34c]"
        >
          使用 LINE 登入
        </a>
        {config.data?.devLogin && (
          <div className="space-y-2 border-t border-line pt-4">
            <p className="text-xs font-semibold text-ink-muted">開發用登入（正式環境不會出現）</p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["admin", "管理員"],
                  ["teacher", "教師"],
                  ["user", "一般使用者"],
                  ["pending", "待審核者"],
                ] as const
              ).map(([as, label]) => (
                <Button
                  key={as}
                  variant="secondary"
                  size="sm"
                  loading={devBusy === as}
                  onClick={() => void devLogin(as)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <InlineError error={devError} />
          </div>
        )}
      </Card>
      <div className="hidden grid-cols-2 gap-3 md:grid">
        <Tile tone="highlight" Icon={IconBuilding} text={["查教室", "不用登入"]} />
        <Tile tone="plain" Icon={IconDoc} text={["登入後", "預約與借用"]} />
        <Tile tone="dark" Icon={IconCalendar} text={["全院課程", "一週看完"]} wide />
      </div>
    </div>
  );
}

function Tile({
  tone,
  Icon,
  text,
  wide,
}: {
  tone: "highlight" | "plain" | "dark";
  Icon: ComponentType<{ size?: number }>;
  text: [string, string];
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-h-48 flex-col justify-between rounded-card p-6",
        tone === "highlight" && "bg-highlight text-highlight-ink",
        tone === "plain" && "bg-surface",
        tone === "dark" && "bg-accent text-accent-ink",
        wide && "col-span-2",
      )}
    >
      <span
        className={cn(
          "grid size-11 place-items-center rounded-xl",
          tone === "plain" ? "bg-surface-muted" : "bg-surface/15",
        )}
      >
        <Icon size={18} />
      </span>
      <p className="text-xl leading-snug font-extrabold">
        {text[0]}
        <br />
        {text[1]}
      </p>
    </div>
  );
}
