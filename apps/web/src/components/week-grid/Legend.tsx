import { cn } from "../../lib/cn.ts";
import type { EventTone } from "./WeekGrid.tsx";

const swatch: Record<EventTone, string> = {
  course: "bg-[linear-gradient(135deg,var(--color-course-1)_50%,var(--color-course-4)_50%)]",
  booking: "bg-surface ring-[1.5px] ring-inset ring-event-booking",
  pending: "bg-stripes-pending",
  conflict: "bg-surface ring-2 ring-inset ring-event-conflict",
  muted: "bg-neutral-soft",
  highlight: "bg-highlight",
};

/** 週曆圖例 */
export function WeekLegend({
  items,
  className,
}: {
  items: { tone: EventTone; label: string }[];
  className?: string;
}) {
  return (
    <ul
      className={cn(
        "flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-medium text-ink-muted",
        className,
      )}
    >
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className={cn("size-3 rounded-[4px]", swatch[i.tone])} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
