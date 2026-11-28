/** 平面圖矩形的拖拉計算（純函式） */
import type { RoomPlacement } from "@class/shared/space";

export type Corner = "nw" | "ne" | "sw" | "se";
export type Mode = "move" | Corner;

const MIN_SIZE = 10;

/** 依拖拉模式算出新位置，並限制在畫布內、不小於最小尺寸 */
export function transform(
  o: RoomPlacement,
  mode: Mode,
  dx: number,
  dy: number,
  width: number,
  height: number,
): RoomPlacement {
  if (mode === "move") {
    return {
      x: round(clamp(o.x + dx, 0, width - o.w)),
      y: round(clamp(o.y + dy, 0, height - o.h)),
      w: o.w,
      h: o.h,
    };
  }
  let left = o.x;
  let top = o.y;
  let right = o.x + o.w;
  let bottom = o.y + o.h;
  if (mode === "nw" || mode === "sw") left = clamp(left + dx, 0, right - MIN_SIZE);
  if (mode === "ne" || mode === "se") right = clamp(right + dx, left + MIN_SIZE, width);
  if (mode === "nw" || mode === "ne") top = clamp(top + dy, 0, bottom - MIN_SIZE);
  if (mode === "sw" || mode === "se") bottom = clamp(bottom + dy, top + MIN_SIZE, height);
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}

/** 把矩形放進畫布內（畫布比矩形小時縮小矩形） */
export function fit(p: RoomPlacement, width: number, height: number): RoomPlacement {
  const w = Math.min(p.w, width);
  const h = Math.min(p.h, height);
  return {
    x: round(clamp(p.x, 0, width - w)),
    y: round(clamp(p.y, 0, height - h)),
    w: round(w),
    h: round(h),
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 10) / 10;
