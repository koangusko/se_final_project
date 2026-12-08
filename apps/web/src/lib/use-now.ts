import { useEffect, useState } from "react";

/** 現在時間，每 intervalMs 更新一次（預設一分鐘），給「現在時間線」「下一堂」這類顯示用 */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
