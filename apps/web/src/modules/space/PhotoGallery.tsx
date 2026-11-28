import { useState } from "react";
import type { RoomMediaDto } from "@class/shared/space";
import { Button, Dialog } from "../../components/ui/index.ts";

/** 照片縮圖格，點一張用對話框看大圖，可以前後切換 */
export function PhotoGallery({ photos, roomLabel }: { photos: RoomMediaDto[]; roomLabel: string }) {
  const [index, setIndex] = useState<number | null>(null);
  const current = index === null ? undefined : photos[index];
  const step = (d: number) =>
    setIndex((i) => (i === null ? i : (i + d + photos.length) % photos.length));

  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {photos.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className="block w-full overflow-hidden rounded-lg bg-surface-muted text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <img
                src={p.url}
                alt={p.caption || `${roomLabel} 照片 ${i + 1}`}
                loading="lazy"
                className="aspect-[4/3] w-full object-cover"
              />
              {p.caption && (
                <span className="block truncate px-2 py-1.5 text-xs text-ink-muted">
                  {p.caption}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>

      <Dialog
        open={current !== undefined}
        onOpenChange={(o) => !o && setIndex(null)}
        title={current?.caption || `${roomLabel} 照片`}
        {...(photos.length > 1 && index !== null
          ? { description: `第 ${index + 1} / ${photos.length} 張` }
          : {})}
        footer={
          <>
            {photos.length > 1 && (
              <>
                <Button variant="secondary" onClick={() => step(-1)}>
                  上一張
                </Button>
                <Button variant="secondary" onClick={() => step(1)}>
                  下一張
                </Button>
              </>
            )}
            <Button onClick={() => setIndex(null)}>關閉</Button>
          </>
        }
      >
        {current && (
          <img
            src={current.url}
            alt={current.caption || `${roomLabel} 照片`}
            className="max-h-[60dvh] w-full rounded-lg object-contain"
          />
        )}
      </Dialog>
    </>
  );
}
