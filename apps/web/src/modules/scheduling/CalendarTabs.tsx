import { cn } from "../../lib/cn.ts";
import type { CalendarTab } from "./queries.ts";

const TABS: { value: CalendarTab; label: string }[] = [
  { value: "week", label: "教室週曆" },
  { value: "overview", label: "全院總覽" },
];

/** 排課週曆的頁籤（狀態放在網址的 tab） */
export function CalendarTabs({
  value,
  onChange,
}: {
  value: CalendarTab;
  onChange: (tab: CalendarTab) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="檢視方式"
      className="inline-flex gap-0.5 self-start rounded-full bg-surface-muted p-1"
    >
      {TABS.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          onClick={() => onChange(tab.value)}
          className={cn(
            "h-10 rounded-full px-4 text-sm font-semibold whitespace-nowrap",
            value === tab.value ? "bg-accent text-accent-ink" : "text-ink-muted hover:text-ink",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
