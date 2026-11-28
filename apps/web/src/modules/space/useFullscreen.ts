/**
 * 全螢幕：優先用 element.requestFullscreen()；iPhone Safari 不支援時改用 CSS 固定全螢幕
 * （cssFullscreen 為 true 時，呼叫端把容器加上 fixed inset-0）。
 */
import { useCallback, useEffect, useRef, useState } from "react";

export function useFullscreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [native, setNative] = useState(false);
  const [css, setCss] = useState(false);

  useEffect(() => {
    const onChange = () => setNative(document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // CSS 全螢幕時鎖住背後頁面的捲動，Esc 可以離開
  useEffect(() => {
    if (!css) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setCss(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [css]);

  const toggle = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    if (css) {
      setCss(false);
      return;
    }
    const el = ref.current;
    if (el && document.fullscreenEnabled && typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // 不允許時改用 CSS
      }
    }
    setCss(true);
  }, [css]);

  return { ref, isFullscreen: native || css, cssFullscreen: css, toggle };
}
