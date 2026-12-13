/**
 * 平面圖畫布：SVG，縮放只靠右下角的按鈕。放大時地圖變寬變高：左右在畫布裡捲動，上下跟著整頁捲動，
 * 所以在地圖上滑動永遠是捲動頁面。滑鼠可以拖曳移動（同樣是捲動）。座標系是平面圖圖片的像素。
 * 子元素若要自己處理拖拉（例如編輯教室矩形），在 pointerdown 時 stopPropagation，並傳 lockTouch 讓觸控不捲動。
 */
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "../../lib/cn.ts";

/** 沒有平面圖時的格線畫布大小 */
export const DEFAULT_PLAN_SIZE = { width: 1000, height: 600 } as const;

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const STEP = 1.5;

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
  lockTouch = false,
  children,
}: {
  width: number;
  height: number;
  imageUrl: string | null;
  className?: string;
  /** 觸控時不捲動（編輯器要拖拉教室框） */
  lockTouch?: boolean;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const [k, setK] = useState(1);
  /** 縮放前記下的錨點：縮放後把它留在畫面上同一個位置 */
  const anchor = useRef<{ f: number; x: number; y: number } | null>(null);
  /** 滑鼠按下的位置；移動超過幾個像素才算拖曳，否則讓點擊照常觸發在教室上 */
  const drag = useRef<{ x: number; y: number; dragging: boolean } | null>(null);

  // 換平面圖時回到原始大小
  const sizeKey = `${width}x${height}:${imageUrl ?? ""}`;
  const [prevKey, setPrevKey] = useState(sizeKey);
  if (prevKey !== sizeKey) {
    setPrevKey(sizeKey);
    setK(1);
  }

  const toPlan = useCallback<ToPlan>((clientX, clientY) => {
    const m = groupRef.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);

  const zoomTo = (next: number) => {
    const el = scrollRef.current;
    const svg = svgRef.current;
    const nk = clamp(next, MIN_SCALE, MAX_SCALE);
    if (!el || !svg || nk === k) return;
    const rect = svg.getBoundingClientRect();
    // 錨點用地圖上的座標：水平是畫布可見範圍的中心，垂直是畫面中線（限制在地圖內）
    const x = el.getBoundingClientRect().left + el.clientWidth / 2 - rect.left;
    const y = clamp(window.innerHeight / 2, rect.top, rect.bottom) - rect.top;
    anchor.current = { f: nk / k, x, y };
    setK(nk);
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const svg = svgRef.current;
    const a = anchor.current;
    if (!el || !svg || !a) return;
    anchor.current = null;
    const offset =
      svg.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = offset + a.x * a.f - el.clientWidth / 2;
    window.scrollBy(0, a.y * a.f - a.y);
  });

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, dragging: false };
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    const el = scrollRef.current;
    if (!d || !el) return;
    if (!d.dragging) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      d.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    el.scrollLeft -= e.clientX - d.x;
    window.scrollBy(0, d.y - e.clientY);
    d.x = e.clientX;
    d.y = e.clientY;
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  return (
    <div className={cn("relative", className)}>
      <div ref={scrollRef} className="overflow-x-auto overflow-y-hidden overscroll-x-contain">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className={cn(
            "mx-auto block h-auto max-w-none rounded-[0.875rem] bg-surface-muted select-none",
            lockTouch ? "touch-none" : "touch-pan-x touch-pan-y",
            k > 1 && "cursor-grab active:cursor-grabbing",
          )}
          // 原始大小：整張圖放進畫面（扣掉頁首與說明文字）並置中；放大時以這個寬度為基準
          style={{
            width: `calc(${k} * min(100%, (100dvh - 9rem) * ${width / height}))`,
            aspectRatio: `${width} / ${height}`,
          }}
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
          <g ref={groupRef}>
            {imageUrl ? (
              <image href={imageUrl} width={width} height={height} />
            ) : (
              <rect width={width} height={height} fill="url(#plan-grid)" />
            )}
            <PlanPointContext.Provider value={toPlan}>{children}</PlanPointContext.Provider>
          </g>
        </svg>
      </div>
      {/* 縮放按鈕在地圖右下方，不蓋住教室；地圖比畫面高時黏在畫面底部 */}
      <div className="pointer-events-none sticky bottom-3 z-10 mt-2 flex justify-end gap-1.5">
        {k > 1 && (
          <ZoomButton label="還原大小" onClick={() => zoomTo(1)}>
            還原
          </ZoomButton>
        )}
        <ZoomButton label="縮小" disabled={k <= MIN_SCALE} onClick={() => zoomTo(k / STEP)}>
          −
        </ZoomButton>
        <ZoomButton label="放大" disabled={k >= MAX_SCALE} onClick={() => zoomTo(k * STEP)}>
          +
        </ZoomButton>
      </div>
    </div>
  );
}

function ZoomButton({
  label,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full bg-surface px-3 text-base font-semibold text-ink shadow-md ring-1 ring-line disabled:text-ink-muted disabled:opacity-60"
    >
      {children}
    </button>
  );
}
