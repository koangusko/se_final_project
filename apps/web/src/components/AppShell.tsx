import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { VIEW_AS_LABELS, VIEW_AS_ROLES } from "@class/shared/core";
import { ROLE_LABELS } from "@class/shared/permissions";
import { useLogout, useMe, useSwitchViewAs, useViewAs } from "../lib/auth.ts";
import { cn } from "../lib/cn.ts";
import { ADMIN_NAV, MAIN_NAV } from "../nav.ts";
import {
  IconBuilding,
  IconCalendar,
  IconChevronDown,
  IconChevronRight,
  IconDoc,
  IconLogout,
  IconMenu,
  IconShield,
  LogoMark,
} from "./icons.tsx";
import { Button, buttonClass, InlineError } from "./ui/index.ts";

const NAV_ICON = {
  "/space": IconBuilding,
  "/booking": IconDoc,
  "/scheduling": IconCalendar,
  "/admin/users": IconShield,
  "/space/admin": IconBuilding,
  "/booking/admin": IconDoc,
  "/scheduling/admin": IconCalendar,
} as const;

const menuPopup =
  "min-w-56 rounded-2xl bg-surface p-1.5 shadow-[0_12px_40px_-8px_rgb(0_0_0/0.18)] ring-1 ring-ink/5 outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 transition-opacity";
const menuItem =
  "flex min-h-11 cursor-default items-center gap-3 rounded-xl px-2.5 text-sm font-semibold outline-none select-none data-highlighted:bg-surface-muted";
const iconChip = "grid size-7 shrink-0 place-items-center rounded-lg bg-surface-muted";

function Avatar({
  name,
  pictureUrl,
  size = 32,
}: {
  name: string;
  pictureUrl?: string | null;
  size?: number;
}) {
  return pictureUrl ? (
    <img src={pictureUrl} alt="" className="rounded-full" style={{ width: size, height: size }} />
  ) : (
    <span
      className="grid place-items-center rounded-full bg-highlight text-sm font-bold text-highlight-ink"
      style={{ width: size, height: size }}
    >
      {name.slice(0, 1)}
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const viewAs = useViewAs();
  const switchViewAs = useSwitchViewAs();
  // 本人是管理員（正在用管理員身分，或正在切換檢視身分）
  const isRealAdmin = viewAs !== null || (me?.status === "approved" && me.role === "admin");
  const logout = useLogout();
  const navigate = useNavigate();
  const [sheetOpen, setSheetOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const adminItems =
    me?.status === "approved" ? ADMIN_NAV.filter((i) => i.roles.includes(me.role)) : [];
  const name = me ? (me.name ?? me.displayName) : "";
  const go = (to: string) => {
    setSheetOpen(false);
    void navigate({ to });
  };

  return (
    <div className="min-h-dvh">
      {/* 毛玻璃：整條頁首（灰邊與白卡）都半透明，捲上來的內容在底下模糊透出；底部 12px 的留白用遮罩淡出，玻璃沒有硬邊 */}
      <header className="sticky top-0 z-30 bg-canvas/60 px-3 pt-3 pb-3 backdrop-blur-lg [mask-image:linear-gradient(to_bottom,black_calc(100%-0.75rem),transparent)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 rounded-card bg-surface/75 px-3 sm:h-16 sm:gap-4 sm:px-4">
          <Link to="/" className="flex items-center gap-2.5 font-extrabold whitespace-nowrap">
            <LogoMark />
            管院空間
          </Link>
          <nav className="ml-4 hidden gap-1 md:flex">
            {MAIN_NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="rounded-full px-4 py-2 text-sm font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink data-[status=active]:bg-accent data-[status=active]:text-accent-ink"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto hidden items-center gap-2 md:flex">
            {adminItems.length > 0 && (
              <Menu.Root>
                <Menu.Trigger
                  className={buttonClass("ghost", "sm", "data-popup-open:bg-surface-muted")}
                >
                  管理
                  <IconChevronDown size={14} />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner sideOffset={8} align="end" className="z-50">
                    <Menu.Popup className={menuPopup}>
                      {adminItems.map((i) => {
                        const Icon = NAV_ICON[i.to];
                        return (
                          <Menu.Item key={i.to} className={menuItem} onClick={() => go(i.to)}>
                            <span className={iconChip}>
                              <Icon size={14} />
                            </span>
                            {i.label}
                          </Menu.Item>
                        );
                      })}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            )}
            {me ? (
              <Menu.Root>
                <Menu.Trigger className="flex items-center gap-2 rounded-full p-1 pr-3 hover:bg-surface-muted">
                  <Avatar name={name} pictureUrl={me.pictureUrl} />
                  <span className="max-w-32 truncate text-sm font-semibold">{name}</span>
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner sideOffset={8} align="end" className="z-50">
                    <Menu.Popup className={menuPopup}>
                      <div className="px-2.5 py-2 text-xs text-ink-muted">
                        {ROLE_LABELS[me.role]}
                        {me.status !== "approved" && "（尚未審核通過）"}
                        {viewAs && "（切換檢視中）"}
                      </div>
                      {isRealAdmin && (
                        <Menu.Group className="border-y border-line py-1">
                          <Menu.GroupLabel className="px-2.5 py-1.5 text-xs text-ink-muted">
                            切換檢視身分
                          </Menu.GroupLabel>
                          {viewAs && (
                            <Menu.Item
                              className={menuItem}
                              onClick={() => switchViewAs.mutate(null)}
                            >
                              回到管理員
                            </Menu.Item>
                          )}
                          {VIEW_AS_ROLES.filter((r) => r !== viewAs?.as).map((r) => (
                            <Menu.Item
                              key={r}
                              className={menuItem}
                              onClick={() => switchViewAs.mutate(r)}
                            >
                              以{VIEW_AS_LABELS[r]}身分檢視
                            </Menu.Item>
                          ))}
                        </Menu.Group>
                      )}
                      {me.status !== "approved" && (
                        <Menu.Item className={menuItem} onClick={() => go("/register")}>
                          註冊資料
                        </Menu.Item>
                      )}
                      <Menu.Item className={menuItem} onClick={() => void logout()}>
                        <span className={iconChip}>
                          <IconLogout size={14} />
                        </span>
                        登出
                      </Menu.Item>
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            ) : (
              <Link to="/login" className={buttonClass("primary", "sm")}>
                登入
              </Link>
            )}
          </div>

          {/* 手機：漢堡按鈕打開底部面板 */}
          <Drawer.Root open={sheetOpen} onOpenChange={setSheetOpen}>
            <Drawer.Trigger
              aria-label="選單"
              className="ml-auto grid size-11 place-items-center rounded-xl bg-surface-muted md:hidden"
            >
              <IconMenu size={18} />
            </Drawer.Trigger>
            <Drawer.Portal>
              <Drawer.Backdrop className="fixed inset-0 z-40 min-h-dvh bg-ink opacity-[calc(0.4*(1-var(--drawer-swipe-progress)))] transition-opacity duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] supports-[-webkit-touch-callout:none]:absolute data-swiping:duration-0 data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)]" />
              <Drawer.Viewport className="fixed inset-0 z-50 flex items-end">
                {/* 面板往下多延伸 3rem（bleed），往上拉過頭時底部不會露出空隙 */}
                <Drawer.Popup className="-mb-12 max-h-[calc(90dvh+3rem)] w-full touch-auto overflow-y-auto overscroll-contain rounded-t-card bg-surface px-4 pt-2.5 pb-[calc(max(1rem,env(safe-area-inset-bottom))+3rem)] outline-none [transform:translateY(var(--drawer-swipe-movement-y))] transition-transform duration-[450ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-starting-style:[transform:translateY(calc(100%-3rem+2px))] data-ending-style:[transform:translateY(calc(100%-3rem+2px))] data-ending-style:duration-[calc(var(--drawer-swipe-strength)*400ms)]">
                  <div aria-hidden className="mx-auto mb-4 h-1 w-10 rounded-full bg-line-strong" />
                  <Drawer.Title className="sr-only">選單</Drawer.Title>
                  {me ? (
                    <div className="mb-4 flex items-center gap-3 px-1">
                      <Avatar name={name} pictureUrl={me.pictureUrl} size={40} />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{name}</p>
                        <p className="text-xs text-ink-muted">
                          {ROLE_LABELS[me.role]}
                          {me.status !== "approved" && "（尚未審核通過）"}
                          {viewAs && "（切換檢視中）"}
                        </p>
                      </div>
                    </div>
                  ) : null}
                  <div className="space-y-2">
                    {MAIN_NAV.map((item) => {
                      const Icon = NAV_ICON[item.to];
                      const active = pathname.startsWith(item.to);
                      return (
                        <button
                          key={item.to}
                          type="button"
                          onClick={() => go(item.to)}
                          className={cn(
                            "flex min-h-13 w-full items-center gap-3 rounded-2xl px-3 text-left font-bold",
                            active ? "bg-accent text-accent-ink" : "bg-surface-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "grid size-8 place-items-center rounded-lg",
                              active ? "bg-surface/15" : "bg-surface",
                            )}
                          >
                            <Icon size={16} />
                          </span>
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  {adminItems.length > 0 && (
                    <>
                      <p className="mt-5 mb-1 px-1 text-xs font-semibold text-ink-muted">管理</p>
                      <div>
                        {adminItems.map((i) => (
                          <button
                            key={i.to}
                            type="button"
                            onClick={() => go(i.to)}
                            className={cn(
                              "flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-bold",
                              pathname.startsWith(i.to) && "bg-highlight-soft",
                            )}
                          >
                            {i.label}
                            <IconChevronRight className="text-ink-muted" />
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {isRealAdmin && (
                    <>
                      <p className="mt-5 mb-1 px-1 text-xs font-semibold text-ink-muted">
                        切換檢視身分
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {([null, ...VIEW_AS_ROLES] as const).map((r) => {
                          const active = (viewAs?.as ?? null) === r;
                          return (
                            <button
                              key={r ?? "admin"}
                              type="button"
                              aria-pressed={active}
                              disabled={switchViewAs.isPending}
                              onClick={() => {
                                setSheetOpen(false);
                                if (!active) switchViewAs.mutate(r);
                              }}
                              className={cn(
                                "min-h-11 rounded-xl px-3 text-sm font-bold",
                                active ? "bg-accent text-accent-ink" : "bg-surface-muted",
                              )}
                            >
                              {r ? VIEW_AS_LABELS[r] : "管理員"}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <div className="mt-4 border-t border-line pt-3">
                    {me ? (
                      <>
                        {me.status !== "approved" && (
                          <button
                            type="button"
                            onClick={() => go("/register")}
                            className="flex min-h-12 w-full items-center rounded-xl px-3 text-sm font-bold"
                          >
                            註冊資料
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSheetOpen(false);
                            void logout();
                          }}
                          className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-muted"
                        >
                          <IconLogout />
                          登出
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => go("/login")}
                        className={buttonClass("primary", "md", "w-full")}
                      >
                        登入
                      </button>
                    )}
                  </div>
                </Drawer.Popup>
              </Drawer.Viewport>
            </Drawer.Portal>
          </Drawer.Root>
        </div>
        {(viewAs || switchViewAs.error) && (
          <div className="mx-auto mt-2 max-w-6xl space-y-2 rounded-card bg-highlight-soft px-3 py-2 sm:px-4">
            {viewAs && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="min-w-0 flex-1 text-sm">
                  <span className="font-bold">正在以{VIEW_AS_LABELS[viewAs.as]}身分檢視</span>
                  <span className="text-ink-muted">（{viewAs.realName}，只影響這個瀏覽器）</span>
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  loading={switchViewAs.isPending}
                  onClick={() => switchViewAs.mutate(null)}
                >
                  回到管理員
                </Button>
              </div>
            )}
            <InlineError error={switchViewAs.error} />
          </div>
        )}
      </header>
      <main className="mx-auto max-w-[calc(72rem+1.5rem)] px-3 pb-10 sm:pb-12">{children}</main>
    </div>
  );
}
