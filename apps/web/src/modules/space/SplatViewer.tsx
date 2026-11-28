/**
 * 高斯噴濺（SPZ）檢視器（S7）：@sparkjsdev/spark 2.4 + three 0.187。
 * 套用 viewConfig 的旋轉、位置、縮放與初始相機；OrbitControls 操作。
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type * as THREE from "three";
import type { SplatViewConfig } from "@class/shared/space";
import { cn } from "../../lib/cn.ts";
import { useFullscreen } from "./useFullscreen.ts";
import { cssColor, toVec3, type ViewerHandle } from "./viewer-handle.ts";
import { ViewerButton, ViewerOverlay, ViewerToolbar } from "./ViewerChrome.tsx";

const DEG = Math.PI / 180;

export function SplatViewer({
  url,
  config,
  label,
  handleRef,
  className,
}: {
  url: string;
  config: SplatViewConfig;
  label: string;
  handleRef?: RefObject<ViewerHandle | null>;
  className?: string;
}) {
  const { ref: frameRef, isFullscreen, cssFullscreen, toggle } = useFullscreen<HTMLDivElement>();
  const hostRef = useRef<HTMLDivElement>(null);
  const splatRef = useRef<THREE.Object3D | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const cameraRef = useRef(config);
  useEffect(() => {
    cameraRef.current = config;
  });
  const camKey = JSON.stringify([config.cameraPosition, config.cameraTarget]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let frame = 0;
    const cleanups: (() => void)[] = [];
    setLoading(true);
    setReady(false);
    setError(null);
    setProgress(null);

    void (async () => {
      const [THREE, { SparkRenderer, SplatMesh }, { OrbitControls }] = await Promise.all([
        import("three"),
        import("@sparkjsdev/spark"),
        import("three/addons/controls/OrbitControls.js"),
      ]);
      if (disposed) return;
      const cfg = cameraRef.current;

      const renderer = new THREE.WebGLRenderer({ antialias: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      const canvas = renderer.domElement;
      canvas.className = "block size-full touch-none";
      host.append(canvas);
      cleanups.push(() => {
        renderer.dispose();
        canvas.remove();
      });

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(cssColor("--color-ink", "#1d2422"));
      const spark = new SparkRenderer({ renderer });
      scene.add(spark);
      cleanups.push(() => spark.dispose());

      const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 500);
      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      camera.position.set(...cfg.cameraPosition);
      controls.target.set(...cfg.cameraTarget);
      controls.update();
      cleanups.push(() => controls.dispose());

      const resize = () => {
        const w = host.clientWidth;
        const h = host.clientHeight;
        if (w === 0 || h === 0) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(host);
      cleanups.push(() => ro.disconnect());
      resize();

      const splat = new SplatMesh({
        url,
        onProgress: (e) => {
          if (!disposed && e.lengthComputable) setProgress(e.loaded / e.total);
        },
      });
      cleanups.push(() => splat.dispose());
      try {
        await splat.initialized;
      } catch {
        if (!disposed) {
          setError("3D 實景載入失敗");
          setLoading(false);
        }
        return;
      }
      if (disposed) return;
      scene.add(splat);
      splatRef.current = splat;
      cleanups.push(() => {
        splatRef.current = null;
      });

      if (handleRef) {
        handleRef.current = {
          getView: () => ({
            cameraPosition: toVec3(camera.position),
            cameraTarget: toVec3(controls.target),
          }),
          captureCube: async (size) => {
            const cube = await spark.renderCubeMap({
              scene,
              worldCenter: camera.position.clone(),
              size,
              hideObjects: [],
              update: true,
              filter: false,
            });
            // Spark 的 cube render target 是共用的（下次呼叫會重用），不能 dispose
            return { THREE, renderer, cube, dispose: () => undefined };
          },
        };
        cleanups.push(() => {
          handleRef.current = null;
        });
      }

      setLoading(false);
      setReady(true);
      const loop = () => {
        frame = requestAnimationFrame(loop);
        controls.update();
        renderer.render(scene, camera);
      };
      loop();
    })().catch(() => {
      if (!disposed) {
        setError("無法啟動 3D 繪圖（瀏覽器可能不支援 WebGL）");
        setLoading(false);
      }
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      for (const fn of cleanups.toReversed()) fn();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- 存了新視角（camKey 改變）時要重擺相機
  }, [url, camKey, handleRef]);

  // 旋轉、位置、縮放即時更新
  const [rx, ry, rz] = config.rotation;
  const [px, py, pz] = config.position;
  useEffect(() => {
    const s = splatRef.current;
    if (!s || !ready) return;
    s.rotation.set(rx * DEG, ry * DEG, rz * DEG);
    s.position.set(px, py, pz);
    s.scale.setScalar(config.scale);
  }, [rx, ry, rz, px, py, pz, config.scale, ready]);

  return (
    <div
      ref={frameRef}
      className={cn(
        "relative overflow-hidden bg-ink",
        cssFullscreen
          ? "fixed inset-0 z-50"
          : cn("aspect-[4/3] rounded-card sm:aspect-[16/9]", className),
        isFullscreen && !cssFullscreen && "size-full",
      )}
    >
      <div ref={hostRef} aria-hidden="true" className="absolute inset-0" />
      <span className="sr-only">{`${label} 3D 實景`}</span>
      <ViewerOverlay loading={loading} progress={progress} error={error} />
      {!error && (
        <ViewerToolbar>
          <ViewerButton onClick={() => void toggle()}>
            {isFullscreen ? "離開全螢幕" : "全螢幕"}
          </ViewerButton>
        </ViewerToolbar>
      )}
    </div>
  );
}
