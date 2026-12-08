/** 教室頁的 3D 區塊（S7）：兩種都有時用「格局 / 實景」頁籤切換，預設 3D 格局 */
import { MeshViewConfig, SplatViewConfig, type RoomMediaDto } from "@class/shared/space";
import { cn } from "../../lib/cn.ts";
import { useMediaQuery } from "../../lib/use-media-query.ts";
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
  const hint = useTouchHint(
    "單指拖曳旋轉，雙指拖曳平移或縮放。",
    "拖曳旋轉，右鍵拖曳平移，滾輪縮放。",
  );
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
                "min-h-10 rounded-full px-3.5 text-sm font-semibold whitespace-nowrap",
                current === t.value
                  ? "bg-accent text-accent-ink"
                  : "bg-surface-muted text-ink hover:bg-accent-soft",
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
          <p className="text-xs text-ink-muted">LiDAR 掃描的格局。{hint}</p>
        </>
      ) : splat ? (
        <>
          <SplatViewer
            key={splat.id}
            url={splat.url}
            config={splat.viewConfig ?? SplatViewConfig.parse({})}
            label={label}
          />
          <p className="text-xs text-ink-muted">高斯噴濺實景。{hint}</p>
        </>
      ) : null}
    </div>
  );
}

/** 操作說明依裝置：觸控用手指的說法，電腦用滑鼠的說法 */
function useTouchHint(touch: string, mouse: string) {
  return useMediaQuery("(pointer: coarse)") ? touch : mouse;
}
