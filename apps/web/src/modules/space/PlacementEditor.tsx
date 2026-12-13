/**
 * 教室位置編輯（S4，只支援電腦）：左側列出還沒放的教室，拖到平面圖上產生矩形；
 * 矩形可以拖動、拉四個角縮放；按「儲存」才呼叫 PUT /rooms/:id/placement。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { FloorDto, RoomDto, RoomPlacement } from "@class/shared/space";
import { Button, InlineError } from "../../components/ui/index.ts";
import { api, unwrap } from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import { planSize, PlanLegend, roomRectClass, RoomLabel } from "./FloorPlan.tsx";
import { PlanCanvas, usePlanPoint } from "./PlanCanvas.tsx";
import { fit, transform, type Corner, type Mode } from "./placement.ts";

const DRAG_TYPE = "application/x-room-id";

export function PlacementEditor({ floor, rooms }: { floor: FloorDto; rooms: RoomDto[] }) {
  const qc = useQueryClient();
  const { width, height, imageUrl } = planSize(floor);
  const [drafts, setDrafts] = useState<Record<string, RoomPlacement | null>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const placementOf = (r: RoomDto) => (r.id in drafts ? (drafts[r.id] ?? null) : r.placement);
  const onFloor = rooms.filter((r) => r.floorId === floor.id);
  const placed = onFloor.filter((r) => placementOf(r) !== null);
  const unplaced = onFloor.filter((r) => placementOf(r) === null);
  const dirtyCount = Object.keys(drafts).length;

  const setDraft = (id: string, p: RoomPlacement | null) => setDrafts((d) => ({ ...d, [id]: p }));

  /** 新矩形：預設大小，中心放在 (cx, cy)，不超出畫布 */
  const newPlacement = (cx: number, cy: number): RoomPlacement => {
    const w = Math.round(width * 0.08);
    const h = Math.round(height * 0.1);
    return fit({ x: cx - w / 2, y: cy - h / 2, w, h }, width, height);
  };

  const save = useMutation({
    mutationFn: () =>
      Promise.all(
        Object.entries(drafts).map(([id, placement]) =>
          unwrap(api.space.rooms[":id"].placement.$put({ param: { id }, json: { placement } })),
        ),
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["space", "rooms"] });
      setDrafts({});
    },
  });

  const selected = placed.find((r) => r.id === selectedId);

  return (
    <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="space-y-2">
        <h3 className="text-sm font-medium">還沒放的教室</h3>
        <p className="text-xs text-ink-muted">拖到右邊的平面圖上，或按一下放到中央。</p>
        {unplaced.length === 0 ? (
          <p className="text-sm text-ink-muted">這層的教室都放好了。</p>
        ) : (
          <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
            {unplaced.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, r.id);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => {
                    setDraft(r.id, newPlacement(width / 2, height / 2));
                    setSelectedId(r.id);
                  }}
                  className="flex min-h-9 w-full cursor-grab items-center rounded-control bg-surface-muted px-3 text-left text-sm hover:bg-surface-muted"
                >
                  <span className="font-medium">{r.code}</span>
                  <span className="ml-2 truncate text-ink-muted">{r.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <PlanCanvas width={width} height={height} imageUrl={imageUrl} lockTouch>
          <EditorLayer
            width={width}
            height={height}
            rooms={placed}
            placementOf={placementOf}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onChange={setDraft}
            onDropRoom={(id, x, y) => {
              if (!onFloor.some((r) => r.id === id)) return;
              setDraft(id, newPlacement(x, y));
              setSelectedId(id);
            }}
          />
        </PlanCanvas>
        <PlanLegend />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => save.mutate()}
            loading={save.isPending}
            disabled={dirtyCount === 0}
          >
            儲存位置
          </Button>
          <Button
            variant="secondary"
            disabled={dirtyCount === 0 || save.isPending}
            onClick={() => setDrafts({})}
          >
            放棄變更
          </Button>
          {selected && (
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(selected.id, null);
                setSelectedId(null);
              }}
            >
              從平面圖移除 {selected.code}
            </Button>
          )}
          <span className="text-sm text-ink-muted">
            {dirtyCount > 0 ? `${dirtyCount} 間教室的位置還沒儲存` : "沒有未儲存的變更"}
          </span>
        </div>
        <InlineError error={save.error} />
      </div>
    </div>
  );
}

function onDragOver(e: DragEvent<SVGGElement>) {
  if (e.dataTransfer.types.includes(DRAG_TYPE)) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
}

function EditorLayer({
  width,
  height,
  rooms,
  placementOf,
  selectedId,
  onSelect,
  onChange,
  onDropRoom,
}: {
  width: number;
  height: number;
  rooms: RoomDto[];
  placementOf: (r: RoomDto) => RoomPlacement | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (id: string, p: RoomPlacement) => void;
  onDropRoom: (id: string, x: number, y: number) => void;
}) {
  const toPlan = usePlanPoint();
  const drag = useRef<{
    id: string;
    mode: Mode;
    start: { x: number; y: number };
    orig: RoomPlacement;
  } | null>(null);
  const handle = Math.max(width, height) * 0.012;

  const begin = (e: ReactPointerEvent<SVGElement>, id: string, mode: Mode, orig: RoomPlacement) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id, mode, start: toPlan(e.clientX, e.clientY), orig };
    onSelect(id);
  };
  const move = (e: ReactPointerEvent<SVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = toPlan(e.clientX, e.clientY);
    onChange(d.id, transform(d.orig, d.mode, p.x - d.start.x, p.y - d.start.y, width, height));
  };
  const end = () => {
    drag.current = null;
  };

  const onDrop = (e: DragEvent<SVGGElement>) => {
    const id = e.dataTransfer.getData(DRAG_TYPE);
    if (!id) return;
    e.preventDefault();
    const p = toPlan(e.clientX, e.clientY);
    onDropRoom(id, p.x, p.y);
  };

  return (
    <g onDragOver={onDragOver} onDrop={onDrop}>
      {/* 接收拖放、點空白處取消選取 */}
      <rect width={width} height={height} fill="transparent" onClick={() => onSelect(null)} />
      {rooms.map((r) => {
        const p = placementOf(r);
        if (!p) return null;
        const active = r.id === selectedId;
        const corners: [Corner, number, number][] = [
          ["nw", p.x, p.y],
          ["ne", p.x + p.w, p.y],
          ["sw", p.x, p.y + p.h],
          ["se", p.x + p.w, p.y + p.h],
        ];
        return (
          <g key={r.id}>
            <title>{`${r.code} ${r.name}`}</title>
            <rect
              x={p.x}
              y={p.y}
              width={p.w}
              height={p.h}
              strokeWidth={active ? 3 : 1.5}
              vectorEffect="non-scaling-stroke"
              className={cn(roomRectClass(r), "cursor-move", active && "stroke-accent")}
              onPointerDown={(e) => begin(e, r.id, "move", p)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
            />
            <RoomLabel code={r.code} p={p} />
            {active &&
              corners.map(([c, x, y]) => (
                <rect
                  key={c}
                  x={x - handle / 2}
                  y={y - handle / 2}
                  width={handle}
                  height={handle}
                  className={cn(
                    "fill-surface stroke-accent",
                    c === "nw" || c === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize",
                  )}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  onPointerDown={(e) => begin(e, r.id, c, p)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
              ))}
          </g>
        );
      })}
    </g>
  );
}
