/**
 * 對話框（Base UI Dialog）。用法：
 *   <Dialog open={open} onOpenChange={setOpen} title="核准預約">...內容...</Dialog>
 * 需要確認的危險動作用 ConfirmDialog（失敗時把 mutation.error 傳給 error，錯誤顯示在對話框裡）：
 *   <ConfirmDialog open={open} onOpenChange={setOpen} title="取消這筆預約？"
 *     confirmLabel="取消預約" cancelLabel="返回" danger onConfirm={...} />
 * 確認按鈕本身含「取消」兩個字時，用 cancelLabel 把關閉按鈕改成「返回」，免得兩個按鈕都叫取消。
 */
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useRef, type ReactNode } from "react";
import { Button } from "./button.tsx";
import { InlineError } from "./feedback.tsx";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  return (
    <BaseDialog.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-ink/40 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <BaseDialog.Viewport className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <BaseDialog.Popup
            ref={popupRef}
            // 觸控開啟時不自動聚焦輸入框，免得手機一打開就跳出鍵盤
            initialFocus={(type) =>
              type === "keyboard" || !isCoarsePointer() ? true : popupRef.current
            }
            className="max-h-[90dvh] w-full overflow-y-auto rounded-t-card bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl outline-none sm:p-6 transition-all data-ending-style:translate-y-4 data-ending-style:opacity-0 data-starting-style:translate-y-4 data-starting-style:opacity-0 sm:max-w-lg sm:rounded-card"
          >
            <BaseDialog.Title className="text-xl font-extrabold tracking-[-0.01em]">
              {title}
            </BaseDialog.Title>
            {description && (
              <BaseDialog.Description className="mt-1 text-sm text-ink-muted">
                {description}
              </BaseDialog.Description>
            )}
            {children && <div className="mt-4">{children}</div>}
            {footer && (
              <div className="mt-6 flex gap-2 *:flex-1 sm:justify-end sm:*:flex-none">{footer}</div>
            )}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

function isCoarsePointer() {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "確定",
  cancelLabel = "取消",
  danger = false,
  loading = false,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  /** 關閉按鈕的文字，預設「取消」 */
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  /** 確認後失敗的錯誤，顯示在對話框裡（對話框不關） */
  error?: unknown;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      {...(description ? { description } : {})}
      {...(error ? { children: <InlineError error={error} /> } : {})}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? "danger" : "primary"} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
