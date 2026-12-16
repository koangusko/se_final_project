/** 管院空間查詢（S1、S4）：樓層平面圖為主，點教室在旁邊顯示資料；下方是教室清單與篩選。 */
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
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
import { FloorPlan } from "../../modules/space/FloorPlan.tsx";
import { RoomCard } from "../../modules/space/RoomCard.tsx";
import { RoomPanel } from "../../modules/space/RoomPanel.tsx";
import { cn } from "../../lib/cn.ts";

const CAPACITY_OPTIONS = [10, 20, 40, 60, 100] as const;

const SearchSchema = z.object({
  /** 省略時顯示預設樓層（管院 1F）；"all" 是全部樓層（不顯示平面圖） */
  floorId: z
    .union([z.uuid(), z.literal("all")])
    .optional()
    .catch(undefined),
  /** 在平面圖上點選的教室 */
  room: z.uuid().optional().catch(undefined),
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

  const defaultFloor =
    floors.data?.find((f) => f.building === "管理學院" && f.name === "1F") ?? floors.data?.[0];
  const floorId = search.floorId === "all" ? undefined : (search.floorId ?? defaultFloor?.id);
  const query: RoomListQuery = {
    ...(floorId ? { floorId } : {}),
    ...(search.type ? { type: search.type } : {}),
    ...(search.q?.trim() ? { q: search.q.trim() } : {}),
  };
  const rooms = useQuery({
    ...roomsQuery(query),
    placeholderData: (prev) => prev,
    // 預設樓層要等樓層清單回來才知道
    enabled: search.floorId !== undefined || floors.isFetched,
  });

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

  const [highlightId, setHighlightId] = useState<string | null>(null);
  const floorById = new Map((floors.data ?? []).map((f) => [f.id, f]));
  const list = (rooms.data ?? []).filter(
    (r) => !search.minCapacity || r.capacity >= search.minCapacity,
  );
  const hasFilter = Boolean(search.type || search.minCapacity || search.q);
  const selectedFloor = floorId ? floorById.get(floorId) : undefined;
  const selectRoom = (room: string | undefined) =>
    void navigate({ search: (s) => ({ ...s, room }), replace: true, resetScroll: false });

  return (
    <div>
      <PageHeader title="空間查詢" description="管理學院的教室、會議室與研討室。" />

      <div className="mb-3 space-y-4 rounded-card bg-surface p-4 sm:p-5">
        {/* 樓層切換：手機上橫向捲動 */}
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <fieldset className="m-0 flex w-max min-w-0 gap-1.5 border-0 p-0">
            <legend className="sr-only">樓層</legend>
            <FloorButton
              active={search.floorId === "all"}
              onClick={() => setSearch({ floorId: "all", room: undefined })}
            >
              全部樓層
            </FloorButton>
            {floors.data?.map((f) => (
              <FloorButton
                key={f.id}
                active={floorId === f.id}
                onClick={() => setSearch({ floorId: f.id, room: undefined })}
              >
                {floorLabel(f)}
              </FloorButton>
            ))}
          </fieldset>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <div className="col-span-2 sm:col-span-1">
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
          </div>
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
        <div className="grid gap-3">
          {selectedFloor && (
            <div
              className={cn(
                "grid gap-3",
                search.room && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start",
              )}
            >
              <div className={cn(search.room && "lg:sticky lg:top-24")}>
                <FloorPlan
                  floor={selectedFloor}
                  rooms={list}
                  highlightId={highlightId}
                  onHighlight={setHighlightId}
                  selectedId={search.room ?? null}
                  onSelect={(id) => selectRoom(id === search.room ? undefined : id)}
                />
              </div>
              {search.room && (
                <RoomPanel
                  key={search.room}
                  roomId={search.room}
                  onClose={() => selectRoom(undefined)}
                />
              )}
            </div>
          )}
          <div>
            <p className="mb-3 px-1 text-sm text-ink-muted">
              共 <strong className="text-ink tabular">{list.length}</strong> 間
            </p>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((room) => {
                const floor = room.floorId ? floorById.get(room.floorId) : undefined;
                return (
                  <li
                    key={room.id}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setHighlightId(room.id)}
                    onPointerLeave={() => setHighlightId(null)}
                    className={cn(
                      "rounded-card",
                      (highlightId === room.id || search.room === room.id) && "ring-2 ring-accent",
                    )}
                  >
                    <RoomCard room={room} floorName={floor ? floorLabel(floor) : null} />
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function FloorButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "min-h-10 rounded-full px-3.5 text-sm font-semibold whitespace-nowrap",
        active ? "bg-accent text-accent-ink" : "bg-surface-muted text-ink hover:bg-accent-soft",
      )}
    >
      {children}
    </button>
  );
}
