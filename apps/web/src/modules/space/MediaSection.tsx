/** 單一種類媒體的管理區塊（S5）：上傳（含進度）、改說明、刪除 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { MEDIA_LIMITS, type MediaKind, type RoomMediaDto } from "@class/shared/space";
import { Button, ConfirmDialog, InlineError, Input, Section } from "../../components/ui/index.ts";
import { api, ApiError, unwrap, uploadFile } from "../../lib/api.ts";

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** 上傳前在前端先檢查，錯誤訊息和後端一致 */
export function checkFile(kind: MediaKind, file: File): string | null {
  const { accept, maxBytes } = MEDIA_LIMITS[kind];
  const ok = accept.some((a) =>
    a.startsWith(".") ? file.name.toLowerCase().endsWith(a) : file.type === a,
  );
  if (!ok) return `${file.name}：格式不對，只接受 ${accept.join("、")}`;
  if (file.size > maxBytes) return `${file.name}：超過上限 ${formatSize(maxBytes)}`;
  return null;
}

export function MediaSection({
  roomId,
  kind,
  title,
  hint,
  items,
  multiple = false,
  renderPreview,
  renderExtra,
}: {
  roomId: string;
  kind: MediaKind;
  title: string;
  hint: string;
  items: RoomMediaDto[];
  multiple?: boolean;
  renderPreview: (m: RoomMediaDto) => ReactNode;
  /** 每筆媒體下方的額外操作（例如 3D 的顯示設定） */
  renderExtra?: (m: RoomMediaDto) => ReactNode;
}) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ name: string; ratio: number } | null>(null);
  const [removing, setRemoving] = useState<RoomMediaDto | null>(null);
  const accept = MEDIA_LIMITS[kind].accept.join(",");

  const invalidate = () => qc.invalidateQueries({ queryKey: ["space", "rooms"] });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const problem = checkFile(kind, file);
        if (problem) throw new ApiError(400, "VALIDATION", problem);
      }
      // 一次上傳一個檔案，進度條才看得懂，也不會同時佔滿頻寬
      for (const file of files) {
        setProgress({ name: file.name, ratio: 0 });
        const path = api.space.rooms[":id"].media.$path({
          param: { id: roomId },
          query: { kind, filename: file.name },
        });
        // oxlint-disable-next-line no-await-in-loop -- 依序上傳
        await uploadFile(`/api${path}`, file, {
          onProgress: (ratio) => setProgress({ name: file.name, ratio }),
        });
        // oxlint-disable-next-line no-await-in-loop -- 每傳完一個就更新清單
        await invalidate();
      }
    },
    onSettled: () => setProgress(null),
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.space.media[":mediaId"].$delete({ param: { mediaId: id } })),
    onSuccess: async () => {
      await invalidate();
      setRemoving(null);
    },
  });

  return (
    <Section
      title={title}
      actions={
        <Button
          size="sm"
          variant="secondary"
          loading={upload.isPending}
          onClick={() => inputRef.current?.click()}
        >
          {progress ? `上傳中 ${Math.round(progress.ratio * 100)}%` : "上傳"}
        </Button>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length > 0) upload.mutate(files);
        }}
      />
      <p className="text-sm text-ink-muted">{hint}</p>
      {progress && (
        <div className="space-y-1">
          <p className="truncate text-xs text-ink-muted">{progress.name}</p>
          <progress
            max={100}
            value={Math.round(progress.ratio * 100)}
            className="h-2 w-full overflow-hidden rounded-full accent-accent"
          />
        </div>
      )}
      <InlineError error={upload.error} />

      {items.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-muted">
          還沒有上傳。
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((m) => (
            <li key={m.id} className="rounded-card border border-line bg-surface p-3">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="sm:w-48 sm:shrink-0">{renderPreview(m)}</div>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs text-ink-muted">
                    {formatSize(m.sizeBytes)} · 順序 {m.sortOrder}
                  </p>
                  <CaptionEditor media={m} onSaved={invalidate} />
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-9 items-center text-sm text-accent underline-offset-2 hover:underline"
                    >
                      開啟原始檔
                    </a>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        remove.reset();
                        setRemoving(m);
                      }}
                    >
                      刪除
                    </Button>
                  </div>
                </div>
              </div>
              {renderExtra?.(m)}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`刪除這個${title}？`}
        description="刪除後無法復原。"
        confirmLabel="刪除"
        danger
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </Section>
  );
}

function CaptionEditor({ media, onSaved }: { media: RoomMediaDto; onSaved: () => Promise<void> }) {
  const [caption, setCaption] = useState(media.caption);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.space.media[":mediaId"].$patch({ param: { mediaId: media.id }, json: { caption } }),
      ),
    onSuccess: onSaved,
  });
  const dirty = caption.trim() !== media.caption;
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="flex gap-2">
        <Input
          aria-label="說明"
          placeholder="說明（選填）"
          maxLength={200}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={!dirty} loading={save.isPending}>
          儲存
        </Button>
      </div>
      <InlineError error={save.error} />
    </form>
  );
}
