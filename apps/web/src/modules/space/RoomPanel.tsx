/** 從平面圖點教室時，在地圖旁（手機在地圖下方）顯示的教室資料 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import { ROOM_TYPE_LABELS } from "@class/shared/space";
import { Badge, Button, ButtonLink, ErrorBlock, LoadingBlock } from "../../components/ui/index.ts";
import { floorLabel, floorsQuery, roomDetailQuery } from "./queries.ts";
import { roomNameRest } from "./roomName.ts";
import { RoomOccupancy } from "./RoomOccupancy.tsx";

export function RoomPanel({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  const detail = useQuery(roomDetailQuery(roomId));
  const floors = useQuery(floorsQuery);
  const ref = useRef<HTMLElement>(null);

  // 手機上面板在地圖下方：打開時捲到面板（換教室時外層用 key 重新掛載）
  useEffect(() => {
    if (window.matchMedia("(min-width: 64rem)").matches) return;
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const room = detail.data;
  const floor = floors.data?.find((f) => f.id === room?.floorId);

  return (
    <section
      ref={ref}
      aria-label="教室資料"
      className="scroll-mt-24 space-y-3 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"
    >
      <div className="rounded-card bg-surface p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {room ? (
              <>
                <h2 className="text-xl font-extrabold tracking-[-0.01em]">
                  <span className="mr-1.5">{room.code}</span>
                  {roomNameRest(room) && (
                    <span className="font-medium text-ink-muted">{roomNameRest(room)}</span>
                  )}
                </h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
                  <span>
                    {ROOM_TYPE_LABELS[room.type]}
                    {floor && ` · ${floorLabel(floor)}`}
                    {room.capacity > 0 && ` · ${room.capacity} 人`}
                  </span>
                  {room.isBookable ? <Badge tone="success">可預約</Badge> : <Badge>不開放</Badge>}
                </p>
              </>
            ) : (
              <h2 className="text-xl font-extrabold">教室資料</h2>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            關閉
          </Button>
        </div>

        {detail.isPending && <LoadingBlock />}
        {detail.isError && (
          <ErrorBlock error={detail.error} onRetry={() => void detail.refetch()} />
        )}
        {room && (
          <div className="mt-4 space-y-4">
            {room.coverUrl && (
              <img
                src={room.coverUrl}
                alt={`${room.code} ${room.name}`}
                className="aspect-[16/9] w-full rounded-[0.875rem] bg-surface-muted object-cover"
              />
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {room.managingUnit && <Info label="管理單位">{room.managingUnit}</Info>}
              {room.hourlyFee !== null && (
                <Info label="對外借用">每小時 {room.hourlyFee.toLocaleString("zh-TW")} 元</Info>
              )}
              <Info label="設備">
                {room.equipment.length > 0 ? room.equipment.join("、") : "沒有登錄設備"}
              </Info>
              {(room.hasPanorama || room.hasMesh || room.hasSplat) && (
                <Info label="瀏覽">
                  {[room.hasPanorama && "360 全景", (room.hasMesh || room.hasSplat) && "3D"]
                    .filter(Boolean)
                    .join("、")}
                </Info>
              )}
            </dl>
            {room.description && (
              <p className="line-clamp-4 text-sm leading-relaxed whitespace-pre-line">
                {room.description}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <ButtonLink
                to="/space/rooms/$roomId"
                params={{ roomId: room.id }}
                variant="secondary"
              >
                完整資料、照片與 3D
              </ButtonLink>
              {room.isBookable && (
                <ButtonLink to="/booking/new" search={{ roomId: room.id }}>
                  預約這間
                </ButtonLink>
              )}
            </div>
          </div>
        )}
      </div>
      {room && <RoomOccupancy roomId={room.id} />}
    </section>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}
