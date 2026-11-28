/** 管院空間查詢（S1）：教室清單與篩選。平面圖在 S4 補上。 */
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { ROOM_TYPE_LABELS, ROOM_TYPES, type RoomListQuery } from "@class/shared/space";
import {
  Button,
  EmptyState,
  ErrorBlock,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
} from "../../components/ui/index.ts";
import { floorLabel, floorsQuery, roomsQuery } from "../../modules/space/queries.ts";
import { RoomCard } from "../../modules/space/RoomCard.tsx";

const CAPACITY_OPTIONS = [10, 20, 40, 60, 100] as const;

const SearchSchema = z.object({
  floorId: z.uuid().optional().catch(undefined),
  type: z.enum(ROOM_TYPES).optional().catch(undefined),
  minCapacity: z.coerce.number().int().positive().optional().catch(undefined),
  q: z.string().max(50).optional().catch(undefined),
});

export const Route = createFileRoute("/space/")({
  validateSearch: SearchSchema,
  component: SpacePage,
});

function SpacePage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const floors = useQuery(floorsQuery);

  const query: RoomListQuery = {
    ...(search.floorId ? { floorId: search.floorId } : {}),
    ...(search.type ? { type: search.type } : {}),
    ...(search.q?.trim() ? { q: search.q.trim() } : {}),
  };
  const rooms = useQuery({ ...roomsQuery(query), placeholderData: (prev) => prev });

  // 關鍵字輸入先放本地狀態，停止輸入 300ms 後再寫進網址
  const [keyword, setKeyword] = useState(search.q ?? "");
  useEffect(() => {
    const next = keyword.trim() || undefined;
    if (next === (search.q?.trim() || undefined)) return;
    const timer = setTimeout(
      () => void navigate({ search: (s) => ({ ...s, q: next }), replace: true }),
      300,
    );
    return () => clearTimeout(timer);
  }, [keyword, search.q, navigate]);

  const setSearch = (patch: Partial<z.infer<typeof SearchSchema>>) =>
    void navigate({ search: (s) => ({ ...s, ...patch }), replace: true });

  const floorById = new Map((floors.data ?? []).map((f) => [f.id, f]));
  const list = (rooms.data ?? []).filter(
    (r) => !search.minCapacity || r.capacity >= search.minCapacity,
  );
  const hasFilter = Boolean(search.floorId || search.type || search.minCapacity || search.q);

  return (
    <div>
      <PageHeader title="空間查詢" description="管理學院的教室、會議室與研討室。" />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="關鍵字">
          {(p) => (
            <Input
              {...p}
              type="search"
              placeholder="代碼、名稱或設備"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          )}
        </Field>
        <Field label="樓層">
          {(p) => (
            <Select
              {...p}
              value={search.floorId ?? ""}
              onChange={(e) => setSearch({ floorId: e.target.value || undefined })}
            >
              <option value="">全部樓層</option>
              {floors.data?.map((f) => (
                <option key={f.id} value={f.id}>
                  {floorLabel(f)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="類型">
          {(p) => (
            <Select
              {...p}
              value={search.type ?? ""}
              onChange={(e) => setSearch({ type: ROOM_TYPES.find((t) => t === e.target.value) })}
            >
              <option value="">全部類型</option>
              {ROOM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ROOM_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="容納人數">
          {(p) => (
            <Select
              {...p}
              value={search.minCapacity ?? ""}
              onChange={(e) =>
                setSearch({ minCapacity: e.target.value ? Number(e.target.value) : undefined })
              }
            >
              <option value="">不限</option>
              {CAPACITY_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n} 人以上
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      {rooms.isPending ? (
        <LoadingBlock />
      ) : rooms.isError ? (
        <ErrorBlock error={rooms.error} onRetry={() => void rooms.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title={hasFilter ? "沒有符合條件的空間" : "目前沒有空間資料"}
          {...(hasFilter
            ? {
                action: (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setKeyword("");
                      void navigate({ search: {}, replace: true });
                    }}
                  >
                    清除篩選
                  </Button>
                ),
              }
            : {})}
        />
      ) : (
        <>
          <p className="mb-3 text-sm text-ink-muted">共 {list.length} 間</p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((room) => {
              const floor = room.floorId ? floorById.get(room.floorId) : undefined;
              return (
                <li key={room.id}>
                  <RoomCard room={room} floorName={floor ? floorLabel(floor) : null} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
