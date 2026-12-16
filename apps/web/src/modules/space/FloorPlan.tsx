/** 公開的樓層平面圖（S4）：教室畫成矩形、依類型上色；點擊交給 onSelect，沒有 onSelect 時到詳細頁 */
import { useNavigate } from "@tanstack/react-router";
import {
  ROOM_TYPE_LABELS,
  ROOM_TYPES,
  type FloorDto,
  type RoomDto,
  type RoomPlacement,
  type RoomType,
} from "@class/shared/space";
import { cn } from "../../lib/cn.ts";
import { DEFAULT_PLAN_SIZE, PlanCanvas } from "./PlanCanvas.tsx";

/** 依類型的矩形顏色（語意 token）；不可預約的空間一律灰色 */
const TYPE_STYLE: Record<RoomType, string> = {
  classroom: "fill-accent-soft stroke-accent",
  lecture_hall: "fill-info-soft stroke-info",
  seminar_room: "fill-success-soft stroke-success",
  meeting_room: "fill-warning-soft stroke-warning",
  computer_lab: "fill-danger-soft stroke-danger",
  office: "fill-surface-muted stroke-ink-muted",
  other: "fill-surface-muted stroke-ink-muted",
};
const UNBOOKABLE_STYLE = "fill-surface-muted stroke-line-strong";

export const roomRectClass = (room: Pick<RoomDto, "type" | "isBookable">) =>
  room.isBookable ? TYPE_STYLE[room.type] : UNBOOKABLE_STYLE;

export function planSize(floor: FloorDto) {
  return floor.planImageUrl && floor.planWidth && floor.planHeight
    ? { width: floor.planWidth, height: floor.planHeight, imageUrl: floor.planImageUrl }
    : { ...DEFAULT_PLAN_SIZE, imageUrl: null };
}

/** 矩形中央的代碼，字級隨矩形大小 */
export function RoomLabel({ code, p }: { code: string; p: RoomPlacement }) {
  const size = Math.max(6, Math.min(p.h * 0.4, (p.w * 0.9) / Math.max(code.length * 0.62, 1)));
  return (
    <text
      x={p.x + p.w / 2}
      y={p.y + p.h / 2}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={size}
      className="pointer-events-none fill-ink font-medium"
    >
      {code}
    </text>
  );
}

export function FloorPlan({
  floor,
  rooms,
  highlightId,
  onHighlight,
  selectedId,
  onSelect,
}: {
  floor: FloorDto;
  rooms: RoomDto[];
  highlightId?: string | null;
  onHighlight?: (id: string | null) => void;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  const navigate = useNavigate();
  const { width, height, imageUrl } = planSize(floor);
  const placed = rooms.filter(
    (r): r is RoomDto & { placement: RoomPlacement } =>
      r.floorId === floor.id && r.placement !== null,
  );

  // 沒有平面圖也還沒標任何教室時，不畫空白的格線畫布
  if (placed.length === 0 && !imageUrl) {
    return (
      <p className="rounded-card bg-surface px-4 py-5 text-sm text-ink-muted">
        這層的教室位置還沒標到平面圖上。
      </p>
    );
  }

  return (
    <div className="space-y-2 rounded-card bg-surface p-2 sm:p-3">
      <PlanCanvas width={width} height={height} imageUrl={imageUrl}>
        {placed.map((r) => {
          const p = r.placement;
          const active = r.id === highlightId || r.id === selectedId;
          return (
            // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- 清單裡有同樣的連結可以用鍵盤操作
            <g
              key={r.id}
              className="cursor-pointer"
              onClick={() =>
                onSelect
                  ? onSelect(r.id)
                  : void navigate({ to: "/space/rooms/$roomId", params: { roomId: r.id } })
              }
              onPointerEnter={() => onHighlight?.(r.id)}
              onPointerLeave={() => onHighlight?.(null)}
            >
              <title>{`${r.code} ${r.name}`}</title>
              {imageUrl ? (
                // 平面圖本身已經畫了教室與名稱：只畫細框當點擊範圍，不蓋住圖
                <rect
                  x={p.x}
                  y={p.y}
                  width={p.w}
                  height={p.h}
                  rx={Math.min(p.w, p.h) * 0.06}
                  strokeWidth={active ? 3 : 1.5}
                  vectorEffect="non-scaling-stroke"
                  className={cn(
                    "fill-transparent stroke-accent/50",
                    active && "fill-accent/10 stroke-accent",
                  )}
                />
              ) : (
                <>
                  <rect
                    x={p.x}
                    y={p.y}
                    width={p.w}
                    height={p.h}
                    rx={Math.min(p.w, p.h) * 0.06}
                    strokeWidth={active ? 4 : 1.5}
                    vectorEffect="non-scaling-stroke"
                    className={cn(roomRectClass(r), active && "fill-accent/40 stroke-accent")}
                  />
                  <RoomLabel code={r.code} p={p} />
                </>
              )}
            </g>
          );
        })}
      </PlanCanvas>
      <div className="px-2 pb-1">
        {imageUrl ? (
          <p className="text-xs text-ink-muted">點框起來的空間可以看教室資料與借用狀況。</p>
        ) : (
          <PlanLegend />
        )}
        {placed.length === 0 && (
          <p className="mt-1 text-sm text-ink-muted">這層的教室位置還沒標到平面圖上。</p>
        )}
      </div>
    </div>
  );
}

export function PlanLegend() {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">
      {ROOM_TYPES.filter((t) => t !== "other").map((t) => (
        <li key={t} className="flex items-center gap-1">
          <svg aria-hidden="true" viewBox="0 0 10 10" className="size-3">
            <rect width="10" height="10" rx="2" className={TYPE_STYLE[t]} strokeWidth="1.5" />
          </svg>
          {ROOM_TYPE_LABELS[t]}
        </li>
      ))}
      <li className="flex items-center gap-1">
        <svg aria-hidden="true" viewBox="0 0 10 10" className="size-3">
          <rect width="10" height="10" rx="2" className={UNBOOKABLE_STYLE} strokeWidth="1.5" />
        </svg>
        不開放預約
      </li>
    </ul>
  );
}
