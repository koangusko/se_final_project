/**
 * 頁籤列。狀態放在網址參數 tab，由頁面傳 value / onChange 進來。
 * 頁籤多時在自己的區塊內左右捲動，不會讓整頁出現左右捲軸。
 */
import { cn } from "../../lib/cn.ts";

export interface Tab<T extends string> {
  value: T;
  label: string;
  /** 顯示在標籤後面的數量；0 或省略就不顯示 */
  count?: number;
}

export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: Tab<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 給螢幕閱讀器的名稱 */
  label: string;
}) {
  return (
    <div className="mb-3 w-fit max-w-full overflow-x-auto rounded-full bg-surface p-1 [scrollbar-width:none]">
      <div role="tablist" aria-label={label} className="flex gap-0.5">
        {tabs.map((t) => {
          const selected = t.value === value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(t.value)}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap",
                selected ? "bg-accent text-accent-ink" : "text-ink-muted hover:text-ink",
              )}
            >
              {t.label}
              {t.count ? (
                <span
                  className={cn(
                    "grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold tabular",
                    selected
                      ? "bg-highlight text-highlight-ink"
                      : "bg-surface-muted text-ink-muted",
                  )}
                >
                  {t.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
