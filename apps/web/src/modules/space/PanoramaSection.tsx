import { useState } from "react";
import type { RoomMediaDto } from "@class/shared/space";
import { cn } from "../../lib/cn.ts";
import { PanoramaViewer } from "./PanoramaViewer.tsx";

/** 一間教室可能有好幾張全景，上方切換 */
export function PanoramaSection({
  panoramas,
  label,
}: {
  panoramas: RoomMediaDto[];
  label: string;
}) {
  const [index, setIndex] = useState(0);
  const current = panoramas[Math.min(index, panoramas.length - 1)];
  if (!current) return null;
  return (
    <div className="space-y-2">
      {panoramas.length > 1 && (
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="flex w-max gap-1.5">
            {panoramas.map((p, i) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === current.id}
                onClick={() => setIndex(i)}
                className={cn(
                  "min-h-11 rounded-lg border px-3 text-sm whitespace-nowrap sm:min-h-9",
                  p.id === current.id
                    ? "border-accent bg-accent-soft font-medium text-accent"
                    : "border-line bg-surface text-ink-muted hover:bg-surface-muted",
                )}
              >
                {p.caption || `全景 ${i + 1}`}
              </button>
            ))}
          </div>
        </div>
      )}
      <PanoramaViewer key={current.id} url={current.url} label={current.caption || label} />
    </div>
  );
}
