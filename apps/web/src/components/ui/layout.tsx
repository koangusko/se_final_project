import type { ReactNode } from "react";
import { cn } from "../../lib/cn.ts";

/** 每一頁最上方的標題列 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-4 rounded-card bg-surface p-5 sm:p-7">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">{title}</h1>
        {description && <div className="mt-1 text-sm text-ink-muted">{description}</div>}
      </div>
      {actions && (
        <div className="flex w-full flex-wrap gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
          {actions}
        </div>
      )}
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-card bg-surface p-4 sm:p-6", className)}>{children}</div>;
}

export function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold tracking-[-0.01em] sm:text-xl">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** 原始表格（手機上左右捲動）。一般列表請用 DataTable，它在手機上會變成卡片 */
export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-card bg-surface p-2">
      <table className="w-full min-w-[640px] text-left text-sm [&_td]:px-4 [&_td]:py-3.5 [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-ink-muted [&_th:first-child]:rounded-l-xl [&_th:last-child]:rounded-r-xl [&_thead_tr]:border-0 [&_thead]:bg-surface-muted [&_tr]:border-b [&_tr]:border-line [&_tbody_tr:last-child]:border-0">
        {children}
      </table>
    </div>
  );
}
