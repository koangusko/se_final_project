import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { can } from "@class/shared/permissions";
import {
  addDays,
  formatDate,
  formatTimeRange,
  taipeiParts,
  todayInTaipei,
  weekdayLabel,
  weekStartOf,
} from "@class/shared/time";
import {
  IconArrowUpRight,
  IconBuilding,
  IconCalendar,
  IconDoc,
  IconShield,
} from "../components/icons.tsx";
import { buttonClass } from "../components/ui/index.ts";
import { api, unwrap } from "../lib/api.ts";
import { useMe } from "../lib/auth.ts";
import { cn } from "../lib/cn.ts";
import { useNow } from "../lib/use-now.ts";

export const Route = createFileRoute("/")({
  component: HomePage,
});

type Card = {
  to: "/space" | "/booking" | "/scheduling" | "/admin/users";
  title: string;
  body: string;
  short: string;
  Icon: ComponentType<{ size?: number }>;
  tone: "highlight" | "plain" | "dark";
};

const CARDS: Card[] = [
  {
    to: "/space",
    title: "空間查詢",
    body: "瀏覽管院各樓層教室、設備與 360 度環景，不需要登入。",
    short: "教室、設備與 360 環景",
    Icon: IconBuilding,
    tone: "highlight",
  },
  {
    to: "/booking",
    title: "預約借用",
    body: "查看教室每週狀態，預約教室並借用鑰匙、投影筆、筆電。",
    short: "借教室、鑰匙、投影筆",
    Icon: IconDoc,
    tone: "plain",
  },
  {
    to: "/scheduling",
    title: "課程排課",
    body: "教師登錄課程時段，全院課程以週曆呈現。",
    short: "全院課程週曆",
    Icon: IconCalendar,
    tone: "dark",
  },
];

const ADMIN_CARD: Card = {
  to: "/admin/users",
  title: "管理",
  body: "帳號審核、教室、預約與排課管理。",
  short: "審核、教室、排課",
  Icon: IconShield,
  tone: "dark",
};

const toneClass = {
  highlight: "bg-highlight text-highlight-ink",
  plain: "bg-surface",
  dark: "bg-accent text-accent-ink",
};

/** 下一個行程：教師看自己的下一堂課，其他人看自己下一筆預約 */
function useNextUp(enabled: boolean, teacherId: string | null, nowDate: Date) {
  const today = todayInTaipei();
  const week = weekStartOf(today);
  const course = useQuery({
    queryKey: ["home", "next-course", teacherId, week],
    enabled: enabled && teacherId !== null,
    queryFn: async () => {
      const lists = await Promise.all(
        [week, addDays(week, 7)].map(
          async (w) =>
            (
              await unwrap(
                api.scheduling.calendar.$get({ query: { week: w, teacherId: teacherId! } }),
              )
            ).sessions,
        ),
      );
      return lists.flat();
    },
  });
  const booking = useQuery({
    queryKey: ["home", "next-booking"],
    enabled: enabled && teacherId === null,
    queryFn: async () => (await unwrap(api.booking.bookings.mine.$get({ query: {} }))).bookings,
  });
  const now = nowDate.toISOString();
  if (teacherId) {
    const next = (course.data ?? [])
      .filter((s) => s.endsAt > now)
      .toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
    return next
      ? {
          label: "下一堂",
          startsAt: next.startsAt,
          endsAt: next.endsAt,
          title: next.courseName,
          meta: next.room?.code ?? "未排教室",
        }
      : null;
  }
  const next = (booking.data ?? [])
    .filter((b) => (b.status === "approved" || b.status === "pending") && b.endsAt > now)
    .toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  return next
    ? {
        label: next.status === "pending" ? "下一筆預約（待審核）" : "下一筆預約",
        startsAt: next.startsAt,
        endsAt: next.endsAt,
        title: next.room.code,
        meta: next.purpose,
      }
    : null;
}

function HomePage() {
  const me = useMe();
  const approved = me?.status === "approved";
  const isAdmin = approved && can(me, "booking.review");
  const now = useNow();
  const nextUp = useNextUp(approved, me && me.role === "teacher" ? me.id : null, now);
  const pending = useQuery({
    queryKey: ["home", "pending-bookings"],
    enabled: isAdmin,
    queryFn: async () =>
      (await unwrap(api.booking.admin.bookings.$get({ query: { status: "pending" } }))).bookings
        .length,
  });

  const today = todayInTaipei();
  const [, month, day] = today.split("-").map(Number);
  const weekday = weekdayLabel(taipeiParts(now).weekday);
  const name = me ? (me.name ?? me.displayName) : null;
  const nextDay = nextUp ? taipeiParts(nextUp.startsAt).date : null;
  const cards = isAdmin ? [...CARDS, ADMIN_CARD] : CARDS;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-[1.3fr_1fr_1fr]">
        <div
          className={cn(
            "rounded-card bg-surface p-5 sm:p-7",
            !nextUp && !isAdmin && "md:col-span-3",
            (nextUp ? 1 : 0) + (isAdmin ? 1 : 0) === 1 && "md:col-span-2",
          )}
        >
          <p className="text-sm font-semibold text-ink-muted">
            {month}月{day}日 星期{weekday}
          </p>
          <h1 className="mt-3 text-[1.75rem] leading-tight font-black tracking-[-0.03em] sm:mt-6 sm:text-[2.5rem]">
            <span className="hidden sm:inline">
              暨大管理學院
              <br />
              空間與課程
            </span>
            <span className="sm:hidden">{name ? `${name}，你好` : "暨大管理學院 空間與課程"}</span>
          </h1>
          <p className="mt-3 hidden text-ink-muted sm:block">
            {name ? `${name}，你好。` : "登入後可以預約教室與借用設備。"}
          </p>
          {!me && (
            <Link to="/login" className={buttonClass("primary", "md", "mt-5")}>
              登入
            </Link>
          )}
        </div>
        {nextUp && (
          <div className="rounded-card bg-info-soft p-5 text-info sm:p-6">
            <p className="text-xs font-semibold tabular">
              {nextUp.label} · {nextDay === today ? "今天" : formatDate(nextDay!)}{" "}
              {formatTimeRange(nextUp.startsAt, nextUp.endsAt)}
            </p>
            <p className="mt-1.5 text-xl font-extrabold tracking-[-0.01em] break-words">
              {nextUp.title}
            </p>
            <p className="mt-1 text-sm font-semibold break-words opacity-85">{nextUp.meta}</p>
          </div>
        )}
        {isAdmin && (
          <div className="flex items-center justify-between gap-3 rounded-card bg-surface p-5 sm:p-6">
            <div>
              <p className="text-4xl leading-none font-extrabold tracking-[-0.03em] tabular">
                {pending.data ?? "—"}
              </p>
              <p className="mt-2 text-sm font-semibold text-ink-muted">待審核的預約</p>
            </div>
            <Link
              to="/booking/admin"
              className={buttonClass(pending.data ? "primary" : "secondary", "sm")}
            >
              去審核
            </Link>
          </div>
        )}
      </div>
      <div className={cn("grid grid-cols-2 gap-3", isAdmin ? "md:grid-cols-4" : "md:grid-cols-3")}>
        {cards.map(({ to, title, body, short, Icon, tone }, i) => (
          <Link
            key={to}
            to={to}
            className={cn(
              "group relative flex min-h-36 flex-col justify-end rounded-card p-4 transition-transform hover:-translate-y-0.5 sm:min-h-52 sm:p-6",
              toneClass[tone],
              !isAdmin && i === cards.length - 1 && "col-span-2 md:col-span-1",
            )}
          >
            <span
              className={cn(
                "absolute top-4 left-4 grid size-9 place-items-center rounded-xl sm:top-6 sm:left-6 sm:size-11",
                tone === "plain" ? "bg-surface-muted" : "bg-surface/15",
              )}
            >
              <Icon size={18} />
            </span>
            <IconArrowUpRight
              className="absolute top-5 right-5 hidden opacity-70 group-hover:opacity-100 sm:block"
              size={18}
            />
            <h2 className="text-lg font-extrabold tracking-[-0.01em] sm:text-xl">{title}</h2>
            <p
              className={cn(
                "mt-1 text-xs sm:text-sm",
                tone === "plain" ? "text-ink-muted" : "opacity-85",
              )}
            >
              <span className="hidden sm:inline">{body}</span>
              <span className="sm:hidden">{short}</span>
            </p>
          </Link>
        ))}
      </div>
      <Link
        to="/agents"
        className="group flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface p-4 transition-transform hover:-translate-y-0.5 sm:p-6"
      >
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-[-0.01em] sm:text-xl">AI 連線</h2>
          <p className="mt-1 text-xs text-ink-muted sm:text-sm">
            把網站加進 Claude、ChatGPT 等 AI，用對話查空教室、預約、排課。
          </p>
        </div>
        <IconArrowUpRight className="opacity-70 group-hover:opacity-100" size={18} />
      </Link>
    </div>
  );
}
