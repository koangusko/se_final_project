/** 教室頁的 3D 區塊（S7）：兩種都有時用「格局 / 實景」頁籤切換，預設 3D 格局 */
import { MeshViewConfig, SplatViewConfig, type RoomMediaDto } from "@class/shared/space";
import { cn } from "../../lib/cn.ts";
import { MeshViewer } from "./MeshViewer.tsx";
import { SplatViewer } from "./SplatViewer.tsx";

export type ThreeDTab = "mesh" | "splat";

export function ThreeDSection({
  mesh,
  splat,
  tab,
  onTab,
  label,
}: {
  mesh: RoomMediaDto | undefined;
  splat: RoomMediaDto | undefined;
  tab: ThreeDTab | undefined;
  onTab: (tab: ThreeDTab) => void;
  label: string;
}) {
  const current: ThreeDTab = tab === "splat" && splat ? "splat" : mesh ? "mesh" : "splat";
  const tabs: { value: ThreeDTab; label: string }[] = [
    { value: "mesh", label: "3D 格局" },
    { value: "splat", label: "3D 實景" },
  ];

  return (
    <div className="space-y-2">
      {mesh && splat && (
        <div role="tablist" aria-label="3D 檢視方式" className="flex gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={current === t.value}
              onClick={() => onTab(t.value)}
              className={cn(
                "min-h-11 rounded-lg border px-3 text-sm whitespace-nowrap sm:min-h-9",
                current === t.value
                  ? "border-accent bg-accent-soft font-medium text-accent"
                  : "border-line bg-surface text-ink-muted hover:bg-surface-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {current === "mesh" && mesh ? (
        <>
          <MeshViewer
            key={mesh.id}
            url={mesh.url}
            config={mesh.meshConfig ?? MeshViewConfig.parse({})}
            label={label}
          />
          <p className="text-xs text-ink-muted">
            LiDAR 掃描的格局。拖曳旋轉，右鍵或雙指拖曳平移，滾輪或雙指縮放。
          </p>
        </>
      ) : splat ? (
        <>
          <SplatViewer
            key={splat.id}
            url={splat.url}
            config={splat.viewConfig ?? SplatViewConfig.parse({})}
            label={label}
          />
          <p className="text-xs text-ink-muted">
            高斯噴濺實景。拖曳旋轉，右鍵或雙指拖曳平移，滾輪或雙指縮放。
          </p>
        </>
      ) : null}
    </div>
  );
}
