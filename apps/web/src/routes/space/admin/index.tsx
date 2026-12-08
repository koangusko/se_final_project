/** 教室管理（S3）：表格 + 新增/編輯/停用。 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ROOM_TYPE_LABELS, type RoomDto } from "@class/shared/space";
import {
  Badge,
  Button,
  ButtonLink,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorBlock,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
} from "../../../components/ui/index.ts";
import { api, unwrap } from "../../../lib/api.ts";
import { requireRole } from "../../../lib/auth.ts";
import { floorLabel, floorsQuery, roomsQuery } from "../../../modules/space/queries.ts";
import { RoomFormDialog } from "../../../modules/space/RoomFormDialog.tsx";

export const Route = createFileRoute("/space/admin/")({
  beforeLoad: requireRole(["admin"]),
  component: RoomAdminPage,
});

function RoomAdminPage() {
  const qc = useQueryClient();
  const rooms = useQuery(roomsQuery({}));
  const floors = useQuery(floorsQuery);
  const [editing, setEditing] = useState<RoomDto | "new" | null>(null);
  const [removing, setRemoving] = useState<RoomDto | null>(null);
  const [keyword, setKeyword] = useState("");
  const [floorId, setFloorId] = useState("");

  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.space.rooms[":id"].$delete({ param: { id } })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["space"] });
      setRemoving(null);
    },
  });

  const floorById = new Map((floors.data ?? []).map((f) => [f.id, f]));
  const floorName = (id: string | null) => {
    const f = id ? floorById.get(id) : undefined;
    return f ? floorLabel(f) : "未指定";
  };
  const kw = keyword.trim().toLowerCase();
  const rows = (rooms.data ?? []).filter(
    (r) =>
      (!floorId || (floorId === "none" ? r.floorId === null : r.floorId === floorId)) &&
      (!kw || r.code.toLowerCase().includes(kw) || r.name.toLowerCase().includes(kw)),
  );

  return (
    <div>
      <PageHeader
        title="教室管理"
        description="新增、修改教室資料。停用的教室不會出現在清單，但預約與課程紀錄仍然保留。"
        actions={
          <>
            <ButtonLink to="/space/admin/floors" variant="secondary">
              樓層與平面圖
            </ButtonLink>
            <Button onClick={() => setEditing("new")}>新增教室</Button>
          </>
        }
      />

      <div className="mb-3 grid gap-3 rounded-card bg-surface p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
        <Field label="搜尋">
          {(p) => (
            <Input
              {...p}
              type="search"
              placeholder="代碼或名稱"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          )}
        </Field>
        <Field label="樓層">
          {(p) => (
            <Select {...p} value={floorId} onChange={(e) => setFloorId(e.target.value)}>
              <option value="">全部樓層</option>
              {floors.data?.map((f) => (
                <option key={f.id} value={f.id}>
                  {floorLabel(f)}
                </option>
              ))}
              <option value="none">未指定樓層</option>
            </Select>
          )}
        </Field>
      </div>

      {rooms.isPending ? (
        <LoadingBlock />
      ) : rooms.isError ? (
        <ErrorBlock error={rooms.error} onRetry={() => void rooms.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={rooms.data.length === 0 ? "還沒有教室" : "沒有符合條件的教室"}
          {...(rooms.data.length === 0 ? { description: "按「新增教室」建立第一間。" } : {})}
        />
      ) : (
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            {
              header: "代碼",
              mobile: "title",
              cell: (r) => (
                <Link
                  to="/space/rooms/$roomId"
                  params={{ roomId: r.id }}
                  className="font-bold underline-offset-2 hover:underline"
                >
                  {r.code}
                </Link>
              ),
            },
            { header: "名稱", mobile: "subtitle", cell: (r) => r.name },
            { header: "樓層", cell: (r) => floorName(r.floorId) },
            { header: "類型", cell: (r) => ROOM_TYPE_LABELS[r.type] },
            { header: "人數", cell: (r) => r.capacity },
            {
              header: "可預約",
              mobile: "badge",
              cell: (r) =>
                r.isBookable ? <Badge tone="success">可預約</Badge> : <Badge>不開放</Badge>,
            },
            { header: "媒體數", cell: (r) => r.mediaCount },
          ]}
          actions={(r) => (
            <>
              <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                編輯
              </Button>
              <ButtonLink
                size="sm"
                variant="secondary"
                to="/space/admin/rooms/$roomId"
                params={{ roomId: r.id }}
              >
                媒體
              </ButtonLink>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  remove.reset();
                  setRemoving(r);
                }}
              >
                停用
              </Button>
            </>
          )}
        />
      )}

      {editing && (
        <RoomFormDialog
          room={editing === "new" ? null : editing}
          floors={floors.data ?? []}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`停用 ${removing?.code ?? ""}？`}
        description="停用後不會出現在空間清單，也不能再預約；既有的預約與課程紀錄會保留。目前無法從介面重新啟用，代碼也不能再給新教室使用。"
        confirmLabel="停用"
        danger
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </div>
  );
}
