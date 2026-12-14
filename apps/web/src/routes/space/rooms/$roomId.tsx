/** 教室詳細（S2、S6、S7、S9）：基本資料、設備、說明、照片、360 全景、3D、本週占用、預約這間。 */
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { z } from "zod";
import { ROOM_TYPE_LABELS } from "@class/shared/space";
import {
  Badge,
  ButtonLink,
  Card,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  Section,
} from "../../../components/ui/index.ts";
import { ApiError } from "../../../lib/api.ts";
import { RoomOccupancy } from "../../../modules/space/RoomOccupancy.tsx";
import { roomTitle } from "../../../modules/space/roomName.ts";
import { ThreeDSection } from "../../../modules/space/ThreeDSection.tsx";
import { PanoramaSection } from "../../../modules/space/PanoramaSection.tsx";
import { PhotoGallery } from "../../../modules/space/PhotoGallery.tsx";
import { floorLabel, floorsQuery, roomDetailQuery } from "../../../modules/space/queries.ts";

export const Route = createFileRoute("/space/rooms/$roomId")({
  validateSearch: z.object({ tab: z.enum(["mesh", "splat"]).optional().catch(undefined) }),
  component: RoomDetailPage,
});

const backLink = (
  <ButtonLink to="/space" variant="secondary">
    回空間清單
  </ButtonLink>
);

function RoomDetailPage() {
  const { roomId } = Route.useParams();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const detail = useQuery(roomDetailQuery(roomId));
  const floors = useQuery(floorsQuery);

  if (detail.isPending) return <LoadingBlock />;
  if (detail.isError) {
    if (detail.error instanceof ApiError && detail.error.status === 404) {
      return (
        <EmptyState
          title="找不到這間教室"
          description="可能已經停用，或網址有誤。"
          action={backLink}
        />
      );
    }
    return <ErrorBlock error={detail.error} onRetry={() => void detail.refetch()} />;
  }

  const room = detail.data;
  const floor = floors.data?.find((f) => f.id === room.floorId);
  const photos = room.media.filter((m) => m.kind === "photo");
  const label = roomTitle(room);

  const sidebar = (
    <>
      <Card>
        <h2 className="mb-3 text-lg font-extrabold">基本資料</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <Info label="代碼">{room.code}</Info>
          <Info label="類型">{ROOM_TYPE_LABELS[room.type]}</Info>
          <Info label="樓層">{floor ? floorLabel(floor) : "未指定"}</Info>
          <Info label="容納人數">{room.capacity > 0 ? `${room.capacity} 人` : "未提供"}</Info>
          <Info label="開放預約">{room.isBookable ? "是" : "否"}</Info>
          {room.managingUnit && <Info label="管理單位">{room.managingUnit}</Info>}
          {room.hourlyFee !== null && (
            <Info label="對外借用">每小時 {room.hourlyFee.toLocaleString("zh-TW")} 元</Info>
          )}
        </dl>
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-extrabold">設備</h2>
        {room.equipment.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5 text-sm">
            {room.equipment.map((e) => (
              <li key={e} className="rounded-md bg-surface-muted px-2 py-1">
                {e}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">沒有登錄設備。</p>
        )}
      </Card>
    </>
  );

  return (
    <div className="space-y-3">
      <PageHeader
        title={label}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              {ROOM_TYPE_LABELS[room.type]}
              {floor && ` · ${floorLabel(floor)}`}
            </span>
            {!room.isBookable && <Badge>不開放預約</Badge>}
          </span>
        }
        actions={
          <>
            {backLink}
            {room.isBookable && (
              <ButtonLink to="/booking/new" search={{ roomId: room.id }}>
                預約這間
              </ButtonLink>
            )}
          </>
        }
      />

      {/* 上方：封面與說明在左，基本資料與設備在右；沒有封面與說明時，兩張資料卡並排 */}
      {room.coverUrl || room.description ? (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
          <div className="space-y-3">
            {room.coverUrl && (
              <img
                src={room.coverUrl}
                alt={label}
                className="aspect-[16/9] w-full rounded-card bg-surface-muted object-cover"
              />
            )}

            {room.description && (
              <Card>
                <Section title="說明">
                  <p className="text-sm leading-relaxed whitespace-pre-line">{room.description}</p>
                </Section>
              </Card>
            )}
          </div>
          <div className="space-y-3">{sidebar}</div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 sm:items-start">{sidebar}</div>
      )}

      {/* 下方：照片、全景、3D、借用狀況佔滿整個寬度 */}
      <Card>
        <Section title="照片">
          {photos.length > 0 ? (
            <PhotoGallery photos={photos} roomLabel={label} />
          ) : (
            <p className="text-sm text-ink-muted">尚無照片。</p>
          )}
        </Section>
      </Card>

      {room.hasPanorama && (
        <Card>
          <Section title="360 全景">
            <PanoramaSection
              panoramas={room.media.filter((m) => m.kind === "panorama")}
              label={label}
            />
          </Section>
        </Card>
      )}

      {(room.hasMesh || room.hasSplat) && (
        <Card>
          <Section title="3D 瀏覽">
            <ThreeDSection
              mesh={room.media.find((m) => m.kind === "mesh")}
              splat={room.media.find((m) => m.kind === "splat")}
              tab={tab}
              onTab={(t) =>
                void navigate({ search: { tab: t }, replace: true, resetScroll: false })
              }
              label={label}
            />
          </Section>
        </Card>
      )}

      <RoomOccupancy roomId={room.id} />
    </div>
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
