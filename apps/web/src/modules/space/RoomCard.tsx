import { Link } from "@tanstack/react-router";
import { ROOM_TYPE_LABELS, type RoomDto } from "@class/shared/space";
import { Badge } from "../../components/ui/index.ts";

const MAX_EQUIPMENT = 4;

export function RoomCard({ room, floorName }: { room: RoomDto; floorName: string | null }) {
  const equipment = room.equipment.slice(0, MAX_EQUIPMENT);
  const more = room.equipment.length - equipment.length;
  return (
    <Link
      to="/space/rooms/$roomId"
      params={{ roomId: room.id }}
      className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface transition-colors hover:border-line-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <div className="aspect-[16/9] bg-surface-muted">
        {room.coverUrl ? (
          <img
            src={room.coverUrl}
            alt={`${room.code} ${room.name}`}
            loading="lazy"
            className="size-full object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-sm text-ink-faint">
            尚無照片
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-semibold">
              <span className="mr-1.5">{room.code}</span>
              <span className="font-normal text-ink-muted">{room.name}</span>
            </h2>
            <p className="text-sm text-ink-muted">
              {ROOM_TYPE_LABELS[room.type]}
              {floorName && ` · ${floorName}`} · {room.capacity} 人
            </p>
          </div>
          {!room.isBookable && <Badge>不開放預約</Badge>}
        </div>
        {equipment.length > 0 && (
          <ul className="flex flex-wrap gap-1 text-xs text-ink-muted">
            {equipment.map((e) => (
              <li key={e} className="rounded bg-surface-muted px-1.5 py-0.5">
                {e}
              </li>
            ))}
            {more > 0 && <li className="px-1 py-0.5">等 {room.equipment.length} 項</li>}
          </ul>
        )}
        {(room.hasPanorama || room.hasMesh || room.hasSplat) && (
          <div className="mt-auto flex gap-1 pt-1">
            {room.hasPanorama && <Badge tone="info">有全景</Badge>}
            {(room.hasMesh || room.hasSplat) && <Badge tone="accent">有 3D</Badge>}
          </div>
        )}
      </div>
    </Link>
  );
}
