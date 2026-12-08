/**
 * 360 全景檢視器（S6）：three.js 動態載入，全景圖當 scene.background。
 * 拖曳轉視角、滾輪/雙指縮放（改 FOV），手機可以啟用陀螺儀，有全螢幕按鈕。
 */
import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.ts";
import { useMediaQuery } from "../../lib/use-media-query.ts";
import { useFullscreen } from "./useFullscreen.ts";
import { ViewerButton, ViewerOverlay, ViewerToolbar } from "./ViewerChrome.tsx";

const MIN_FOV = 30;
const MAX_FOV = 90;
const MAX_PITCH = (85 * Math.PI) / 180;
const DEG = Math.PI / 180;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 這台裝置有沒有陀螺儀可用（觸控裝置且支援 DeviceOrientationEvent） */
const canUseGyro = () =>
  typeof window !== "undefined" &&
  "DeviceOrientationEvent" in window &&
  window.matchMedia("(pointer: coarse)").matches;

/** iOS 13+ 要在使用者點擊時呼叫 requestPermission() */
async function requestGyroPermission(): Promise<boolean> {
  const req: unknown = Reflect.get(DeviceOrientationEvent, "requestPermission");
  if (typeof req !== "function") return true;
  const result: unknown = await req.call(DeviceOrientationEvent);
  return result === "granted";
}

interface Controls {
  setGyro: (on: boolean) => void;
}

export function PanoramaViewer({ url, label }: { url: string; label: string }) {
  const { ref: frameRef, isFullscreen, cssFullscreen, toggle } = useFullscreen<HTMLDivElement>();
  const hostRef = useRef<HTMLDivElement>(null);
  const controls = useRef<Controls | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [gyro, setGyro] = useState(false);
  const [gyroError, setGyroError] = useState<string | null>(null);
  const [gyroAvailable] = useState(canUseGyro);
  const coarse = useMediaQuery("(pointer: coarse)");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let frame = 0;
    const cleanups: (() => void)[] = [];
    setLoading(true);
    setError(null);

    void (async () => {
      const THREE = await import("three");
      if (disposed) return;

      const renderer = new THREE.WebGLRenderer({ antialias: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const canvas = renderer.domElement;
      canvas.className = "block size-full touch-none";
      host.append(canvas);
      cleanups.push(() => {
        renderer.dispose();
        canvas.remove();
      });

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 10);
      camera.rotation.order = "YXZ";

      let yaw = 0;
      let pitch = 0;
      let gyroQuat: InstanceType<typeof THREE.Quaternion> | null = null;
      const yAxis = new THREE.Vector3(0, 1, 0);
      const zAxis = new THREE.Vector3(0, 0, 1);
      const euler = new THREE.Euler();
      const q0 = new THREE.Quaternion();
      // 裝置朝上時相機看向 -Z：繞 X 軸轉 -90 度
      const q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
      const yawQuat = new THREE.Quaternion();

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

      const setFov = (fov: number) => {
        camera.fov = clamp(fov, MIN_FOV, MAX_FOV);
        camera.updateProjectionMatrix();
      };

      // ---- 拖曳、雙指縮放 ----
      const pointers = new Map<number, { x: number; y: number }>();
      let pinchDist = 0;
      const onDown = (e: PointerEvent) => {
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        pinchDist = 0;
      };
      const onMove = (e: PointerEvent) => {
        const prev = pointers.get(e.pointerId);
        if (!prev) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...pointers.values()];
        if (pts.length === 1) {
          // 拖一個畫面高度約等於轉一個 FOV
          const perPx = (camera.fov * DEG) / Math.max(host.clientHeight, 1);
          yaw += (e.clientX - prev.x) * perPx;
          pitch = clamp(pitch + (e.clientY - prev.y) * perPx, -MAX_PITCH, MAX_PITCH);
        } else if (pts.length === 2 && pts[0] && pts[1]) {
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (pinchDist > 0) setFov(camera.fov * (pinchDist / d));
          pinchDist = d;
        }
      };
      const onUp = (e: PointerEvent) => {
        pointers.delete(e.pointerId);
        pinchDist = 0;
      };
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        setFov(camera.fov + e.deltaY * 0.05);
      };
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);
      canvas.addEventListener("wheel", onWheel, { passive: false });
      cleanups.push(() => {
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
        canvas.removeEventListener("wheel", onWheel);
      });

      // ---- 陀螺儀 ----
      const onOrientation = (e: DeviceOrientationEvent) => {
        if (e.alpha === null || e.beta === null || e.gamma === null) return;
        const orient = (screen.orientation?.angle ?? 0) * DEG;
        euler.set(e.beta * DEG, e.alpha * DEG, -e.gamma * DEG, "YXZ");
        gyroQuat ??= new THREE.Quaternion();
        gyroQuat.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zAxis, -orient));
      };
      controls.current = {
        setGyro: (on) => {
          if (on) {
            window.addEventListener("deviceorientation", onOrientation);
          } else {
            window.removeEventListener("deviceorientation", onOrientation);
            gyroQuat = null;
          }
        },
      };
      cleanups.push(() => {
        window.removeEventListener("deviceorientation", onOrientation);
        controls.current = null;
      });

      // ---- 載入全景圖 ----
      let texture: InstanceType<typeof THREE.Texture>;
      try {
        texture = await new THREE.TextureLoader().loadAsync(url);
      } catch {
        if (!disposed) {
          setError("全景圖載入失敗");
          setLoading(false);
        }
        return;
      }
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      scene.background = texture;
      cleanups.push(() => texture.dispose());
      setLoading(false);

      const loop = () => {
        frame = requestAnimationFrame(loop);
        if (gyroQuat) {
          // 陀螺儀決定方向，水平拖曳仍可以加上偏移
          yawQuat.setFromAxisAngle(yAxis, yaw);
          camera.quaternion.copy(yawQuat).multiply(gyroQuat);
        } else {
          camera.rotation.set(pitch, yaw, 0, "YXZ");
        }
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
  }, [url]);

  async function toggleGyro() {
    setGyroError(null);
    if (gyro) {
      controls.current?.setGyro(false);
      setGyro(false);
      return;
    }
    try {
      if (!(await requestGyroPermission())) {
        setGyroError("沒有取得陀螺儀權限");
        return;
      }
    } catch {
      setGyroError("沒有取得陀螺儀權限");
      return;
    }
    controls.current?.setGyro(true);
    setGyro(true);
  }

  return (
    <div className="space-y-1">
      <div
        ref={frameRef}
        className={cn(
          "relative overflow-hidden bg-black",
          cssFullscreen ? "fixed inset-0 z-50" : "aspect-[16/9] rounded-card",
          isFullscreen && !cssFullscreen && "size-full",
        )}
      >
        <div ref={hostRef} aria-hidden="true" className="absolute inset-0" />
        <span className="sr-only">{`${label} 360 全景`}</span>
        <ViewerOverlay loading={loading} error={error} />
        {!error && (
          <ViewerToolbar>
            {gyroAvailable && (
              <ViewerButton onClick={() => void toggleGyro()} pressed={gyro}>
                {gyro ? "關閉陀螺儀" : "啟用陀螺儀"}
              </ViewerButton>
            )}
            <ViewerButton onClick={() => void toggle()}>
              {isFullscreen ? "離開全螢幕" : "全螢幕"}
            </ViewerButton>
          </ViewerToolbar>
        )}
      </div>
      {gyroError && (
        <p role="alert" className="text-sm text-danger">
          {gyroError}
        </p>
      )}
      <p className="text-xs text-ink-muted">
        {coarse ? "拖曳轉換視角，雙指縮放。" : "拖曳轉換視角，滾輪縮放。"}
      </p>
    </div>
  );
}
