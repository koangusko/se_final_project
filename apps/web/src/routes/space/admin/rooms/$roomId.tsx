/** 單一教室的媒體管理（S5、S7）：照片、360 全景、3D 格局、3D 實景與顯示設定。產生全景在 S8 補上。 */
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { MediaKind, RoomMediaDto } from "@class/shared/space";
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
} from "../../../../components/ui/index.ts";
import { ApiError } from "../../../../lib/api.ts";
import { requireRole } from "../../../../lib/auth.ts";
import { MediaSection } from "../../../../modules/space/MediaSection.tsx";
import { roomDetailQuery } from "../../../../modules/space/queries.ts";
import {
  MeshConfigEditor,
  SplatConfigEditor,
} from "../../../../modules/space/ViewConfigEditor.tsx";

export const Route = createFileRoute("/space/admin/rooms/$roomId")({
  beforeLoad: requireRole(["admin"]),
  component: RoomMediaPage,
});

const imagePreview = (m: RoomMediaDto) => (
  <img
    src={m.url}
    alt={m.caption || "預覽"}
    loading="lazy"
    className="aspect-[4/3] w-full rounded-lg bg-surface-muted object-cover"
  />
);

const filePreview = (label: string) => (m: RoomMediaDto) => (
  <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-lg bg-surface-muted text-sm text-ink-muted">
    <span className="font-medium">{label}</span>
    <span className="text-xs">{m.url.split(".").pop()?.toUpperCase()}</span>
  </div>
);

const backLink = (
  <ButtonLink to="/space/admin" variant="secondary">
    回教室管理
  </ButtonLink>
);

function RoomMediaPage() {
  const { roomId } = Route.useParams();
  const detail = useQuery(roomDetailQuery(roomId));

  if (detail.isPending) return <LoadingBlock />;
  if (detail.isError) {
    if (detail.error instanceof ApiError && detail.error.status === 404) {
      return <EmptyState title="找不到這間教室" action={backLink} />;
    }
    return <ErrorBlock error={detail.error} onRetry={() => void detail.refetch()} />;
  }
  const room = detail.data;
  const of = (kind: MediaKind) => room.media.filter((m) => m.kind === kind);

  return (
    <div className="space-y-10">
      <PageHeader
        title={`${room.code} 媒體管理`}
        description={room.name}
        actions={
          <>
            <ButtonLink to="/space/rooms/$roomId" params={{ roomId }} variant="secondary">
              查看教室頁
            </ButtonLink>
            {backLink}
          </>
        }
      />
      <MediaSection
        roomId={roomId}
        kind="photo"
        title="照片"
        hint="JPEG、PNG、WebP，每張最大 10 MB，可以一次選多張。第一張是教室的封面。"
        items={of("photo")}
        multiple
        renderPreview={imagePreview}
      />
      <MediaSection
        roomId={roomId}
        kind="panorama"
        title="360 全景"
        hint="等距長方投影（2:1）的 JPEG 或 WebP，最大 20 MB。"
        items={of("panorama")}
        renderPreview={imagePreview}
      />
      <MediaSection
        roomId={roomId}
        kind="mesh"
        title="3D 格局"
        hint="iPhone Pro LiDAR 用 Scaniverse / Polycam 的 Mesh 模式匯出的 .glb，最大 60 MB。"
        items={of("mesh")}
        renderPreview={filePreview("3D 格局")}
        renderExtra={(m) => (
          <Expandable label="調整 3D 顯示">
            <MeshConfigEditor media={m} label={room.code} />
          </Expandable>
        )}
      />
      <MediaSection
        roomId={roomId}
        kind="splat"
        title="3D 實景"
        hint="Scaniverse 的 Splat 模式轉成的 .spz，最大 80 MB。上傳前先用 scripts/clean-spz.ts 清掉雜點。"
        items={of("splat")}
        renderPreview={filePreview("3D 實景")}
        renderExtra={(m) => (
          <Expandable label="調整 3D 顯示">
            <SplatConfigEditor media={m} label={room.code} />
          </Expandable>
        )}
      />
    </div>
  );
}

/** 3D 預覽比較吃資源，按了才載入 */
function Expandable({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "收起" : label}
      </Button>
      {open && children}
    </div>
  );
}
