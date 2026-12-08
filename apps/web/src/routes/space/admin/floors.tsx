/** 樓層與平面圖管理（S4）：樓層增刪改、上傳平面圖、教室位置拖拉編輯（電腦）。 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { z } from "zod";
import { FLOOR_PLAN_LIMITS, type FloorDto } from "@class/shared/space";
import {
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorBlock,
  InlineError,
  LoadingBlock,
  PageHeader,
  Section,
} from "../../../components/ui/index.ts";
import { api, ApiError, unwrap, uploadFile } from "../../../lib/api.ts";
import { requireRole } from "../../../lib/auth.ts";
import { FloorFormDialog } from "../../../modules/space/FloorFormDialog.tsx";
import { FloorPlan } from "../../../modules/space/FloorPlan.tsx";
import { PlacementEditor } from "../../../modules/space/PlacementEditor.tsx";
import { floorLabel, floorsQuery, roomsQuery } from "../../../modules/space/queries.ts";

export const Route = createFileRoute("/space/admin/floors")({
  validateSearch: z.object({ floorId: z.uuid().optional().catch(undefined) }),
  beforeLoad: requireRole(["admin"]),
  component: FloorsAdminPage,
});

function FloorsAdminPage() {
  const { floorId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const floors = useQuery(floorsQuery);
  const rooms = useQuery(roomsQuery({}));
  const [editing, setEditing] = useState<FloorDto | "new" | null>(null);
  const [removing, setRemoving] = useState<FloorDto | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.space.floors[":id"].$delete({ param: { id } })),
    onSuccess: async (_data, id) => {
      await qc.invalidateQueries({ queryKey: ["space"] });
      setRemoving(null);
      if (id === floorId) void navigate({ search: {} });
    },
  });

  const roomCount = (id: string) => (rooms.data ?? []).filter((r) => r.floorId === id).length;
  const selected = floors.data?.find((f) => f.id === floorId);

  return (
    <div className="space-y-3">
      <PageHeader
        title="樓層與平面圖"
        description="管理樓層、上傳平面圖，並把教室標到平面圖上。"
        actions={
          <>
            <ButtonLink to="/space/admin" variant="secondary">
              回教室管理
            </ButtonLink>
            <Button onClick={() => setEditing("new")}>新增樓層</Button>
          </>
        }
      />

      {floors.isPending ? (
        <LoadingBlock />
      ) : floors.isError ? (
        <ErrorBlock error={floors.error} onRetry={() => void floors.refetch()} />
      ) : floors.data.length === 0 ? (
        <EmptyState title="還沒有樓層" description="按「新增樓層」建立第一個。" />
      ) : (
        <DataTable
          rows={floors.data}
          rowKey={(f) => f.id}
          onRowClick={(f) => void navigate({ search: { floorId: f.id } })}
          columns={[
            {
              header: "樓層",
              mobile: "title",
              cell: (f) => (
                <span
                  className={f.id === floorId ? "font-extrabold text-highlight" : "font-semibold"}
                >
                  {f.name}
                </span>
              ),
            },
            { header: "建築", mobile: "subtitle", cell: (f) => f.building },
            {
              header: "平面圖",
              mobile: "badge",
              cell: (f) =>
                f.planImageUrl ? <Badge tone="success">已上傳</Badge> : <Badge>格線</Badge>,
            },
            { header: "教室數", cell: (f) => roomCount(f.id) },
          ]}
          actions={(f) => (
            <>
              <Button
                size="sm"
                variant={f.id === floorId ? "primary" : "secondary"}
                onClick={() => void navigate({ search: { floorId: f.id } })}
              >
                平面圖
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setEditing(f)}>
                編輯
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  remove.reset();
                  setRemoving(f);
                }}
              >
                刪除
              </Button>
            </>
          )}
        />
      )}

      {selected && (
        <Section
          title={`${selected.building} ${selected.name} 平面圖`}
          actions={<PlanUploadButton floor={selected} />}
        >
          {rooms.isError ? (
            <ErrorBlock error={rooms.error} onRetry={() => void rooms.refetch()} />
          ) : (
            <>
              {/* 位置拖拉編輯只支援電腦；手機上只能看 */}
              <div className="hidden md:block">
                <PlacementEditor key={selected.id} floor={selected} rooms={rooms.data ?? []} />
              </div>
              <div className="space-y-3 md:hidden">
                <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-ink-muted">
                  請用電腦編輯平面圖位置。
                </p>
                <FloorPlan floor={selected} rooms={rooms.data ?? []} />
              </div>
            </>
          )}
        </Section>
      )}
      {!selected && floors.data && floors.data.length > 0 && (
        <p className="text-sm text-ink-muted">選一個樓層來上傳平面圖、編輯教室位置。</p>
      )}

      {editing && (
        <FloorFormDialog
          floor={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`刪除 ${removing ? floorLabel(removing) : ""}？`}
        description="還有教室的樓層不能刪除，請先把教室移到其他樓層或停用。平面圖會一併刪除。"
        confirmLabel="刪除"
        danger
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </div>
  );
}

/** 讀出圖片寬高（帶在 query），上傳平面圖並顯示進度 */
function readImageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.addEventListener("load", () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    });
    img.addEventListener("error", () => {
      reject(new Error("讀不到這張圖片，請換一個檔案"));
      URL.revokeObjectURL(url);
    });
    img.src = url;
  });
}

function PlanUploadButton({ floor }: { floor: FloorDto }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (!FLOOR_PLAN_LIMITS.accept.includes(file.type)) {
        throw new ApiError(400, "VALIDATION", "平面圖只接受 JPEG、PNG、WebP 圖片");
      }
      if (file.size > FLOOR_PLAN_LIMITS.maxBytes) {
        throw new ApiError(413, "PAYLOAD_TOO_LARGE", "平面圖最大 10 MB");
      }
      const size = await readImageSize(file);
      const path = api.space.floors[":id"].plan.$path({
        param: { id: floor.id },
        query: { width: String(size.width), height: String(size.height) },
      });
      setProgress(0);
      return uploadFile(`/api${path}`, file, { onProgress: setProgress });
    },
    onSettled: () => setProgress(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["space", "floors"] }),
  });

  return (
    <div className="flex flex-col items-end gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={FLOOR_PLAN_LIMITS.accept.join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) upload.mutate(file);
        }}
      />
      <Button
        variant="secondary"
        size="sm"
        loading={upload.isPending}
        onClick={() => inputRef.current?.click()}
      >
        {progress !== null
          ? `上傳中 ${Math.round(progress * 100)}%`
          : floor.planImageUrl
            ? "換一張平面圖"
            : "上傳平面圖"}
      </Button>
      <InlineError error={upload.error} />
    </div>
  );
}
