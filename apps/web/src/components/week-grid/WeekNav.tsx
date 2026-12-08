import { addDays, todayInTaipei, weekStartOf, type DateStr } from "@class/shared/time";
import { cn } from "../../lib/cn.ts";
import { IconChevronLeft, IconChevronRight } from "../icons.tsx";

const parts = (d: DateStr) =>
  [Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10))] as const;

/** ISO 週次（週一開始，含當年第一個週四的那週是第 1 週） */
export function isoWeek(weekStart: DateStr) {
  const [y, m, d] = parts(addDays(weekStart, 3));
  const day = Date.UTC(y, m - 1, d) / 86_400_000;
  const jan1 = Date.UTC(y, 0, 1) / 86_400_000;
  return { year: y, week: Math.floor((day - jan1) / 7) + 1 };
}

/** 例：12月7日 – 11日、11月30日 – 12月4日 */
export function weekRangeLabel(weekStart: DateStr, days = 5) {
  const [, m1, d1] = parts(weekStart);
  const [, m2, d2] = parts(addDays(weekStart, days - 1));
  return `${m1}月${d1}日 – ${m1 === m2 ? "" : `${m2}月`}${d2}日`;
}

const round =
  "grid size-10 shrink-0 place-items-center rounded-full bg-surface-muted text-ink hover:bg-accent-soft";

/** 週次標題與上一週 / 本週 / 下一週 */
export function WeekNav({
  weekStart,
  onChange,
  days = 7,
  className,
}: {
  weekStart: DateStr;
  onChange: (w: DateStr) => void;
  /** 標題顯示到第幾天，預設 7（整週） */
  days?: number;
  className?: string;
}) {
  const { year, week } = isoWeek(weekStart);
  const current = weekStartOf(todayInTaipei());
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="min-w-0">
        <p className="text-lg leading-tight font-extrabold tracking-[-0.02em] tabular sm:text-xl">
          {weekRangeLabel(weekStart, days)}
        </p>
        <p className="mt-0.5 text-xs text-ink-muted tabular">
          {year} · 第 {week} 週
        </p>
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <button
          type="button"
          aria-label="上一週"
          className={round}
          onClick={() => onChange(addDays(weekStart, -7))}
        >
          <IconChevronLeft />
        </button>
        <button
          type="button"
          disabled={weekStart === current}
          className={cn(
            "h-10 rounded-full bg-surface-muted px-4 text-sm font-semibold hover:bg-accent-soft disabled:opacity-40",
            weekStart === current && "hidden sm:block",
          )}
          onClick={() => onChange(current)}
        >
          本週
        </button>
        <button
          type="button"
          aria-label="下一週"
          className={round}
          onClick={() => onChange(addDays(weekStart, 7))}
        >
          <IconChevronRight />
        </button>
      </div>
    </div>
  );
}
