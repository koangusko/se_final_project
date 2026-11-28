/** 3D 檢視器給管理頁用的操作介面（存視角、產生全景） */
import type * as THREE from "three";

export type Vec3 = [number, number, number];

export interface ViewerHandle {
  /** 目前相機位置與注視點（模型座標） */
  getView: () => { cameraPosition: Vec3; cameraTarget: Vec3 };
  /** 從目前相機位置拍六面 cube map（S8 產生全景用） */
  captureCube: (size: number) => Promise<{
    THREE: typeof THREE;
    renderer: THREE.WebGLRenderer;
    cube: THREE.CubeTexture;
    dispose: () => void;
  }>;
}

export const toVec3 = (v: { x: number; y: number; z: number }): Vec3 => [
  Math.round(v.x * 1000) / 1000,
  Math.round(v.y * 1000) / 1000,
  Math.round(v.z * 1000) / 1000,
];

/** 讀 CSS 的語意色當 3D 場景背景，跟著主題 */
export function cssColor(token: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return v || fallback;
}
