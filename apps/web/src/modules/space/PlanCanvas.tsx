/**
 * 平面圖畫布：SVG + 滑鼠滾輪/雙指縮放、拖曳平移。座標系是平面圖圖片的像素。
 * 子元素若要自己處理拖拉（例如編輯教室矩形），在 pointerdown 時 stopPropagation，畫布就不會平移。
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "../../lib/cn.ts";

/** 沒有平面圖時的格線畫布大小 */
export const DEFAULT_PLAN_SIZE = { width: 1000, height: 600 } as const;

const MIN_SCALE = 1;
const MAX_SCALE = 8;

interface View {
  k: number;
  x: number;
  y: number;
}

type ToPlan = (clientX: number, clientY: number) => { x: number; y: number };
const PlanPointContext = createContext<ToPlan>(() => ({ x: 0, y: 0 }));

/** 把螢幕座標換成平面圖座標（給子元素拖拉用） */
export const usePlanPoint = () => useContext(PlanPointContext);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function PlanCanvas({
  width,
  height,
  imageUrl,
  className,
  children,
}: {
  width: number;
  height: number;
  imageUrl: string | null;
  className?: string;
  children: ReactNode;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  /** 按下時的螢幕座標；移動超過幾個像素才算拖曳（才 capture），否則讓點擊照常觸發在教室上 */
  const starts = useRef(new Map<number, { x: number; y: number; dragging: boolean }>());
  const gesture = useRef<{ dist: number; mid: { x: number; y: number } } | null>(null);

  // 換平面圖時回到原始大小
  const sizeKey = `${width}x${height}:${imageUrl ?? ""}`;
  const [prevKey, setPrevKey] = useState(sizeKey);
  if (prevKey !== sizeKey) {
    setPrevKey(sizeKey);
    setView({ k: 1, x: 0, y: 0 });
  }

  /** 螢幕座標 → SVG viewBox 座標（尚未套用縮放平移） */
  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const toPlan = useCallback<ToPlan>((clientX, clientY) => {
    const m = groupRef.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);

  /** 以 SVG 座標 (cx, cy) 為中心縮放，並限制不能平移出畫布 */
  const zoomAt = (v: View, factor: number, cx: number, cy: number): View => {
    const k = clamp(v.k * factor, MIN_SCALE, MAX_SCALE);
    const f = k / v.k;
    return bound({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f });
  };
  const bound = (v: View): View => ({
    k: v.k,
    x: clamp(v.x, width - width * v.k, 0),
    y: clamp(v.y, height - height * v.k, 0),
  });

  // wheel 要用 passive: false 才能 preventDefault（React 的 onWheel 是 passive）
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = toSvg(e.clientX, e.clientY);
      setView((v) => zoomAt(v, Math.exp(-e.deltaY * 0.002), p.x, p.y));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  });

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.current.set(e.pointerId, toSvg(e.clientX, e.clientY));
    starts.current.set(e.pointerId, { x: e.clientX, y: e.clientY, dragging: false });
    gesture.current = null;
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    const start = starts.current.get(e.pointerId);
    if (!prev || !start) return;
    if (!start.dragging) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      start.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const cur = toSvg(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, cur);
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      setView((v) => bound({ k: v.k, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }));
    } else if (pts.length === 2 && pts[0] && pts[1]) {
      const [a, b] = [pts[0], pts[1]];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const last = gesture.current;
      gesture.current = { dist, mid };
      if (last && last.dist > 0) {
        setView((v) => {
          const panned = { k: v.k, x: v.x + mid.x - last.mid.x, y: v.y + mid.y - last.mid.y };
          return zoomAt(panned, dist / last.dist, mid.x, mid.y);
        });
      }
    }
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    starts.current.delete(e.pointerId);
    gesture.current = null;
  };

  const zoomButton = (factor: number) => setView((v) => zoomAt(v, factor, width / 2, height / 2));

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-card border border-line bg-surface",
        className,
      )}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full touch-none select-none"
        style={{ aspectRatio: `${width} / ${height}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <pattern id="plan-grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M 50 0 L 0 0 0 50" fill="none" className="stroke-line" strokeWidth="1" />
          </pattern>
        </defs>
        <g ref={groupRef} transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {imageUrl ? (
            <image href={imageUrl} width={width} height={height} />
          ) : (
            <rect width={width} height={height} fill="url(#plan-grid)" />
          )}
          <PlanPointContext.Provider value={toPlan}>{children}</PlanPointContext.Provider>
        </g>
      </svg>
      <div className="absolute right-2 bottom-2 flex gap-1">
        <ZoomButton label="放大" onClick={() => zoomButton(1.5)}>
          +
        </ZoomButton>
        <ZoomButton label="縮小" onClick={() => zoomButton(1 / 1.5)}>
          −
        </ZoomButton>
        {view.k > 1 && (
          <ZoomButton label="還原大小" onClick={() => setView({ k: 1, x: 0, y: 0 })}>
            還原
          </ZoomButton>
        )}
      </div>
    </div>
  );
}

function ZoomButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-surface/90 px-2 text-sm text-ink shadow-sm sm:min-h-9 sm:min-w-9"
    >
      {children}
    </button>
  );
}
