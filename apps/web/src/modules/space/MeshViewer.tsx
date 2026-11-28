/**
 * 3D 格局（GLB）檢視器（S7）：LiDAR 掃描的網格，GLTFLoader 載入、OrbitControls 操作。
 * 材質換成不打光的 MeshBasicMaterial；模型移到地板中心在原點；用 clipping plane 掀開天花板。
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type * as THREE from "three";
import type { MeshViewConfig } from "@class/shared/space";
import { cn } from "../../lib/cn.ts";
import { useFullscreen } from "./useFullscreen.ts";
import { cssColor, toVec3, type ViewerHandle } from "./viewer-handle.ts";
import { ViewerButton, ViewerOverlay, ViewerToolbar } from "./ViewerChrome.tsx";

const DEG = Math.PI / 180;
/** 天花板至少比模型頂端低這麼多，才真的切得到 */
const CEILING_MARGIN = 0.15;

interface Live {
  pivot: THREE.Group;
  plane: THREE.Plane;
  height: number;
}

export function MeshViewer({
  url,
  config,
  label,
  handleRef,
  className,
}: {
  url: string;
  config: MeshViewConfig;
  label: string;
  handleRef?: RefObject<ViewerHandle | null>;
  className?: string;
}) {
  const { ref: frameRef, isFullscreen, cssFullscreen, toggle } = useFullscreen<HTMLDivElement>();
  const hostRef = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ceilingOpen, setCeilingOpen] = useState(true);
  const [ready, setReady] = useState(false);

  // 相機設定只在載入時套用；之後改 rotationY / ceilingCut 即時更新，不重新載入
  const initial = useRef(config);
  useEffect(() => {
    initial.current = config;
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
      const [THREE, { GLTFLoader }, { OrbitControls }] = await Promise.all([
        import("three"),
        import("three/addons/loaders/GLTFLoader.js"),
        import("three/addons/controls/OrbitControls.js"),
      ]);
      if (disposed) return;
      const cfg = initial.current;

      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.localClippingEnabled = true;
      const canvas = renderer.domElement;
      canvas.className = "block size-full touch-none";
      host.append(canvas);
      cleanups.push(() => {
        renderer.dispose();
        canvas.remove();
      });

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(cssColor("--color-surface-muted", "#efece5"));
      const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500);
      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      // 不能轉到地板下面
      controls.maxPolarAngle = Math.PI / 2 - 0.05;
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

      let gltf;
      try {
        gltf = await new GLTFLoader().loadAsync(url, (e) => {
          if (!disposed && e.lengthComputable) setProgress(e.loaded / e.total);
        });
      } catch {
        if (!disposed) {
          setError("3D 格局載入失敗");
          setLoading(false);
        }
        return;
      }
      if (disposed) return;

      const model = gltf.scene;
      const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), Infinity);
      const disposables: { dispose: () => void }[] = [];
      model.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const geometry: THREE.BufferGeometry = obj.geometry;
        const olds: THREE.Material[] = Array.isArray(obj.material) ? obj.material : [obj.material];
        const replaced = olds.map((old) => {
          const map = "map" in old && old.map instanceof THREE.Texture ? old.map : null;
          const m = new THREE.MeshBasicMaterial({
            map,
            side: THREE.FrontSide,
            clippingPlanes: [plane],
            vertexColors: !map && geometry.hasAttribute("color"),
          });
          if (map) disposables.push(map);
          old.dispose();
          disposables.push(m);
          return m;
        });
        obj.material = replaced.length === 1 ? replaced[0] : replaced;
        disposables.push(geometry);
      });
      cleanups.push(() => {
        for (const d of disposables) d.dispose();
      });

      // 地板中心移到原點
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
      const size = box.getSize(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.add(model);
      scene.add(pivot);
      live.current = { pivot, plane, height: size.y };
      cleanups.push(() => {
        live.current = null;
      });

      // 視角：存過就用存的，沒有就從斜上方看整間
      const radius = Math.max(size.x, size.z, 1) / 2;
      controls.minDistance = 0.2;
      controls.maxDistance = radius * 8 + size.y * 4;
      const autoView = () => {
        camera.position.set(radius * 1.1, size.y + radius * 1.6, radius * 1.5);
        controls.target.set(0, size.y * 0.25, 0);
      };
      if (cfg.cameraPosition && cfg.cameraTarget) {
        camera.position.set(...cfg.cameraPosition);
        controls.target.set(...cfg.cameraTarget);
      } else {
        autoView();
      }
      controls.update();

      if (handleRef) {
        handleRef.current = {
          getView: () => ({
            cameraPosition: toVec3(camera.position),
            cameraTarget: toVec3(controls.target),
          }),
          captureCube: async (cubeSize) => {
            const target = new THREE.WebGLCubeRenderTarget(cubeSize, {
              colorSpace: THREE.SRGBColorSpace,
            });
            const cubeCamera = new THREE.CubeCamera(0.05, 500, target);
            cubeCamera.position.copy(camera.position);
            scene.add(cubeCamera);
            cubeCamera.update(renderer, scene);
            scene.remove(cubeCamera);
            return {
              THREE,
              renderer,
              cube: target.texture,
              dispose: () => target.dispose(),
            };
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
    // camKey：管理員「改回自動視角」或存了新視角時重新擺相機
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- 存了新視角（camKey 改變）時要重擺相機
  }, [url, camKey, handleRef]);

  // 轉向與天花板即時更新
  useEffect(() => {
    const l = live.current;
    if (!l || !ready) return;
    l.pivot.rotation.y = config.rotationY * DEG;
    l.plane.constant =
      ceilingOpen && config.ceilingCut !== null
        ? Math.min(config.ceilingCut, l.height - CEILING_MARGIN)
        : Infinity;
  }, [config.rotationY, config.ceilingCut, ceilingOpen, ready]);

  return (
    <div
      ref={frameRef}
      className={cn(
        "relative overflow-hidden bg-surface-muted",
        cssFullscreen
          ? "fixed inset-0 z-50"
          : cn("aspect-[4/3] rounded-card sm:aspect-[16/9]", className),
        isFullscreen && !cssFullscreen && "size-full",
      )}
    >
      <div ref={hostRef} aria-hidden="true" className="absolute inset-0" />
      <span className="sr-only">{`${label} 3D 格局`}</span>
      <ViewerOverlay loading={loading} progress={progress} error={error} />
      {!error && (
        <ViewerToolbar>
          {config.ceilingCut !== null && (
            <ViewerButton onClick={() => setCeilingOpen((o) => !o)} pressed={ceilingOpen}>
              {ceilingOpen ? "蓋回天花板" : "掀開天花板"}
            </ViewerButton>
          )}
          <ViewerButton onClick={() => void toggle()}>
            {isFullscreen ? "離開全螢幕" : "全螢幕"}
          </ViewerButton>
        </ViewerToolbar>
      )}
    </div>
  );
}
