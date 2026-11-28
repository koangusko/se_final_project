/** 全景與 3D 檢視器共用的外框：載入中、錯誤、右下角按鈕 */
import type { ReactNode } from "react";
import { Spinner } from "../../components/ui/index.ts";

export function ViewerOverlay({
  loading,
  progress,
  error,
}: {
  loading: boolean;
  /** 0–1；null 表示不知道進度 */
  progress?: number | null;
  error: string | null;
}) {
  if (error) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-surface-muted p-4">
        <p role="alert" className="text-center text-sm text-danger">
          {error}
        </p>
      </div>
    );
  }
  if (!loading) return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center gap-2 bg-surface-muted/80 text-sm text-ink-muted">
      <Spinner />
      {progress !== undefined && progress !== null
        ? `載入中 ${Math.round(progress * 100)}%`
        : "載入中"}
    </div>
  );
}

export function ViewerButton({
  onClick,
  pressed,
  children,
}: {
  onClick: () => void;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...(pressed !== undefined ? { "aria-pressed": pressed } : {})}
      className="min-h-11 rounded-lg bg-black/60 px-3 text-sm text-white backdrop-blur-sm hover:bg-black/75 sm:min-h-9"
    >
      {children}
    </button>
  );
}

export function ViewerToolbar({ children }: { children: ReactNode }) {
  return (
    <div className="absolute right-2 bottom-2 flex flex-wrap justify-end gap-1.5">{children}</div>
  );
}
