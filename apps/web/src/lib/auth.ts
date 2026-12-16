/**
 * 登入狀態。
 *
 * 元件裡：const me = useMe();  // MeDto | null
 * 路由裡：beforeLoad: requireApproved  或  beforeLoad: requireRole(["admin"])
 *
 * 管理員切換檢視身分時，useMe() 回傳的是切換後的身分（訪客模式是 null），useViewAs() 回傳切換狀態。
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { redirect, useNavigate, type ParsedLocation } from "@tanstack/react-router";
import type { MeDto, ViewAsDto, ViewAsRole } from "@class/shared/core";
import type { Role } from "@class/shared/permissions";
import { api, unwrap } from "./api.ts";
import type { RouterContext } from "./router-context.ts";

export interface SessionState {
  user: MeDto | null;
  viewAs: ViewAsDto | null;
}

export const sessionQuery = queryOptions({
  queryKey: ["auth", "me"],
  queryFn: async (): Promise<SessionState> => unwrap(api.auth.me.$get()),
  staleTime: 60_000,
});

/** 路由 beforeLoad 裡取得目前身分 */
export async function loadMe(context: RouterContext): Promise<MeDto | null> {
  return (await context.queryClient.ensureQueryData(sessionQuery)).user;
}

export const authConfigQuery = queryOptions({
  queryKey: ["auth", "config"],
  queryFn: () => unwrap(api.auth.config.$get()),
  staleTime: Infinity,
});

export function useMe(): MeDto | null {
  return useQuery(sessionQuery).data?.user ?? null;
}

export function useViewAs(): ViewAsDto | null {
  return useQuery(sessionQuery).data?.viewAs ?? null;
}

/** 管理員切換檢視身分；null 回到管理員。切換後清掉所有快取資料並回首頁 */
export function useSwitchViewAs() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (as: ViewAsRole | null) => unwrap(api.auth["view-as"].$put({ json: { as } })),
    onSuccess: async () => {
      // 先離開目前頁面（可能是新身分看不到的頁面），再讓所有資料以新身分重抓
      await navigate({ to: "/" });
      await qc.resetQueries();
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    await unwrap(api.auth.logout.$post());
    qc.clear();
    window.location.href = "/";
  };
}

/** 導向 LINE 登入，登入後回到 redirect */
export function lineLoginUrl(redirectTo: string) {
  return `/api/auth/line/login?redirect=${encodeURIComponent(redirectTo)}`;
}

interface GuardArgs {
  context: RouterContext;
  location: ParsedLocation;
}

/** 路由 beforeLoad：要登入且審核通過 */
export async function requireApproved({ context, location }: GuardArgs) {
  const me = await loadMe(context);
  if (!me) throw redirect({ to: "/login", search: { redirect: location.href } });
  if (me.status !== "approved") throw redirect({ to: "/register" });
  return { me };
}

/** 路由 beforeLoad：要特定角色 */
export function requireRole(roles: Role[]) {
  return async (args: GuardArgs) => {
    const { me } = await requireApproved(args);
    if (!roles.includes(me.role)) throw redirect({ to: "/" });
    return { me };
  };
}
