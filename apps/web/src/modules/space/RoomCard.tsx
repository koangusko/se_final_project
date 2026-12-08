import { Link } from "@tanstack/react-router";
import { ROOM_TYPE_LABELS, type RoomDto } from "@class/shared/space";
import { roomNameRest, roomTitle } from "./roomName.ts";
import { Badge } from "../../components/ui/index.ts";
import { cn } from "../../lib/cn.ts";

const MAX_EQUIPMENT = 4;

export function RoomCard({ room, floorName }: { room: RoomDto; floorName: string | null }) {
  const equipment = room.equipment.slice(0, MAX_EQUIPMENT);
  const more = room.equipment.length - equipment.length;
  return (
    <Link
      to="/space/rooms/$roomId"
      params={{ roomId: room.id }}
      className="flex h-full flex-col rounded-card bg-surface p-2 transition-transform hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {/* 沒有照片時手機上只留一條窄的色帶，列表才不會被一大塊「尚無照片」撐長 */}
      <div
        className={cn(
          "relative overflow-hidden rounded-[0.875rem] bg-surface-muted",
          room.coverUrl ? "aspect-[16/9]" : "h-12 sm:aspect-[16/9] sm:h-auto",
        )}
      >
        {room.coverUrl ? (
          <img
            src={room.coverUrl}
            alt={roomTitle(room)}
            loading="lazy"
            className="size-full object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-[repeating-linear-gradient(135deg,var(--color-surface-muted)_0_10px,var(--color-canvas)_10px_20px)] text-sm font-semibold text-ink-faint max-sm:sr-only">
            尚無照片
          </div>
        )}
        <div className="absolute inset-x-2.5 top-2.5 flex gap-1">
          {room.hasPanorama && <Badge tone="info">有全景</Badge>}
          {(room.hasMesh || room.hasSplat) && <Badge tone="success">有 3D</Badge>}
          <span className="ml-auto">
            {room.isBookable ? <Badge tone="success">可預約</Badge> : <Badge>不開放</Badge>}
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 px-2.5 pt-3 pb-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold tracking-[-0.01em]">
              <span className="mr-1.5">{room.code}</span>
              {roomNameRest(room) && (
                <span className="font-medium text-ink-muted">{roomNameRest(room)}</span>
              )}
            </h2>
            <p className="text-sm text-ink-muted">
              {ROOM_TYPE_LABELS[room.type]}
              {floorName && ` · ${floorName}`}
              {room.capacity > 0 && ` · ${room.capacity} 人`}
            </p>
          </div>
        </div>
        {equipment.length > 0 && (
          <ul className="flex flex-wrap gap-1 text-xs text-ink-muted">
            {equipment.map((e) => (
              <li key={e} className="rounded-md bg-surface-muted px-2 py-1 font-semibold">
                {e}
              </li>
            ))}
            {more > 0 && <li className="px-1 py-1">等 {room.equipment.length} 項</li>}
          </ul>
        )}
      </div>
    </Link>
  );
}
