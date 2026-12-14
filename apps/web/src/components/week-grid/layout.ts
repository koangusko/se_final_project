/**
 * 週曆的純計算（沒有 React），有單元測試：layout.test.ts。
 */
import { addDays, minutesToTime, taipeiParts, toInstant, type DateStr } from "@class/shared/time";

export interface GridEventInput {
  id: string;
  start: Date;
  end: Date;
}

export interface PlacedEvent<E extends GridEventInput> {
  event: E;
  /** 0 = 週一 */
  dayIndex: number;
  startMinute: number;
  endMinute: number;
  /** 同時段重疊的事件並排顯示：第幾欄、共幾欄 */
  lane: number;
  lanes: number;
  /** 同一天互相重疊（含間接重疊）的一組事件共用的編號 */
  cluster: number;
}

/** 太擠而收起來的一組事件：顯示成一個「共 N 項」的方塊 */
export interface CrowdedGroup<E extends GridEventInput> {
  id: string;
  dayIndex: number;
  startMinute: number;
  endMinute: number;
  events: E[];
}

/** 把事件放進週曆格子；不在這週或不在顯示時段內的事件會被略過或截斷 */
export function placeEvents<E extends GridEventInput>(
  events: E[],
  weekStart: DateStr,
  dayStartMinute: number,
  dayEndMinute: number,
  days = 7,
): PlacedEvent<E>[] {
  const placed: PlacedEvent<E>[] = [];
  for (const event of events) {
    const s = taipeiParts(event.start);
    const e = taipeiParts(event.end);
    const dayIndex = dayDiff(weekStart, s.date);
    if (dayIndex < 0 || dayIndex >= days) continue;
    const endMinute = e.date === s.date ? e.minuteOfDay : 24 * 60;
    const startMinute = Math.max(s.minuteOfDay, dayStartMinute);
    const clippedEnd = Math.min(endMinute, dayEndMinute);
    if (clippedEnd <= startMinute) continue;
    placed.push({
      event,
      dayIndex,
      startMinute,
      endMinute: clippedEnd,
      lane: 0,
      lanes: 1,
      cluster: 0,
    });
  }
  assignLanes(placed);
  return placed;
}

function dayDiff(from: DateStr, to: DateStr): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** 同一天互相重疊的事件分組，組內每個事件分配一欄 */
function assignLanes<E extends GridEventInput>(placed: PlacedEvent<E>[]) {
  let clusterId = 0;
  const byDay = new Map<number, PlacedEvent<E>[]>();
  for (const p of placed) {
    const list = byDay.get(p.dayIndex) ?? [];
    list.push(p);
    byDay.set(p.dayIndex, list);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute);
    let cluster: PlacedEvent<E>[] = [];
    let clusterEnd = -1;
    const flush = () => {
      const laneEnds: number[] = [];
      for (const p of cluster) {
        let lane = laneEnds.findIndex((end) => end <= p.startMinute);
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(p.endMinute);
        } else {
          laneEnds[lane] = p.endMinute;
        }
        p.lane = lane;
      }
      for (const p of cluster) {
        p.lanes = laneEnds.length;
        p.cluster = clusterId;
      }
      clusterId += 1;
      cluster = [];
    };
    for (const p of list) {
      if (cluster.length > 0 && p.startMinute >= clusterEnd) flush();
      cluster.push(p);
      clusterEnd = Math.max(clusterEnd, p.endMinute);
    }
    if (cluster.length > 0) flush();
  }
}

/**
 * 同時重疊超過 maxLanes 欄的一組事件收成一個 CrowdedGroup，其他照常顯示。
 * 沒有篩選的全院課表一個時段可能疊幾十堂課，並排只會變成一排細條。
 */
export function collapseCrowded<E extends GridEventInput>(
  placed: PlacedEvent<E>[],
  maxLanes: number,
): { events: PlacedEvent<E>[]; groups: CrowdedGroup<E>[] } {
  const events: PlacedEvent<E>[] = [];
  const groups = new Map<number, CrowdedGroup<E>>();
  for (const p of placed) {
    if (p.lanes <= maxLanes) {
      events.push(p);
      continue;
    }
    const group = groups.get(p.cluster);
    if (group) {
      group.events.push(p.event);
      group.startMinute = Math.min(group.startMinute, p.startMinute);
      group.endMinute = Math.max(group.endMinute, p.endMinute);
    } else {
      groups.set(p.cluster, {
        id: `crowded-${p.dayIndex}-${p.startMinute}`,
        dayIndex: p.dayIndex,
        startMinute: p.startMinute,
        endMinute: p.endMinute,
        events: [p.event],
      });
    }
  }
  return { events, groups: [...groups.values()] };
}

/**
 * 拖拉結束後算出新時間：dayIndex 是放下的那一天，deltaMinutes 是垂直移動的分鐘數
 * （呼叫端已經對齊到 step）。保持原本的長度，並限制在顯示時段內。
 */
export function movedInterval(
  original: { start: Date; end: Date },
  weekStart: DateStr,
  dayIndex: number,
  deltaMinutes: number,
  dayStartMinute: number,
  dayEndMinute: number,
): { start: Date; end: Date } {
  const duration = Math.round((original.end.getTime() - original.start.getTime()) / 60_000);
  const startMinute = taipeiParts(original.start).minuteOfDay + deltaMinutes;
  const clamped = Math.min(Math.max(startMinute, dayStartMinute), dayEndMinute - duration);
  const date = addDays(weekStart, dayIndex);
  const start = toInstant(date, minutesToTime(clamped));
  return { start, end: new Date(start.getTime() + duration * 60_000) };
}

/** 週曆的一列：一小時，或一節課 */
export interface GridRow {
  key: string;
  /** 時間軸上的字：小時（"09:00"）或節次代碼（"B"） */
  label: string;
  /** 節次的開始時間；小時模式沒有 */
  sub?: string;
  from: number;
  to: number;
  top: number;
  height: number;
  /** 午休這種比較矮、顏色比較淡的列 */
  minor?: boolean;
}

/** 分鐘與畫面高度的對應。節次模式中午會縮短，所以不是等比例 */
export interface GridScale {
  rows: GridRow[];
  startMin: number;
  endMin: number;
  height: number;
  /** 列與列之間的空隙（px），小時模式是 0 */
  gap: number;
  y: (minute: number) => number;
  minuteAt: (y: number) => number;
}

function buildScale(rows: GridRow[], gap: number): GridScale {
  const first = rows[0]!;
  const last = rows.at(-1)!;
  const y = (minute: number) => {
    if (minute <= first.from) return first.top;
    for (const r of rows) {
      // 剛好在兩列交界時算下一列的開頭；最後一列的結尾才落在列尾
      if (minute < r.to || r === last) {
        return r.top + ((Math.min(minute, r.to) - r.from) / (r.to - r.from)) * r.height;
      }
    }
    return last.top + last.height;
  };
  const minuteAt = (py: number) => {
    if (py <= first.top) return first.from;
    for (const r of rows) {
      // 落在列與列的空隙裡就算下一列的開始
      if (py < r.top) return r.from;
      if (py <= r.top + r.height) return r.from + ((py - r.top) / r.height) * (r.to - r.from);
    }
    return last.to;
  };
  return {
    rows,
    startMin: first.from,
    endMin: last.to,
    height: last.top + last.height,
    gap,
    y,
    minuteAt,
  };
}

/** 下午第一節（E）開始的時間；之後每列從半點開始，和下午的節次對齊 */
const AFTERNOON_START = 13 * 60 + 30;

/** 下一條列線：上午在整點，午休 12:00–13:30 一列，下午在半點 */
function nextHourLine(m: number): number {
  if (m < 12 * 60) return Math.floor(m / 60) * 60 + 60;
  if (m < AFTERNOON_START) return AFTERNOON_START;
  return Math.floor((m - 30) / 60) * 60 + 90;
}

/** 每小時一列；下午的列從半點開始，讓 13:30–14:20 這類下午的課落在同一列裡 */
export function hourScale(startMin: number, endMin: number, hourHeight: number): GridScale {
  const rows: GridRow[] = [];
  const px = hourHeight / 60;
  for (let m = startMin; m < endMin; m = nextHourLine(m)) {
    const to = Math.min(nextHourLine(m), endMin);
    rows.push({
      key: String(m),
      label: minutesToTime(m),
      from: m,
      to,
      top: (m - startMin) * px,
      height: (to - m) * px,
    });
  }
  return buildScale(rows, 0);
}

/** 暨大節次：每節 50 分鐘，下一節在整點後 10 分開始；z 是午休 */
export const PERIODS = [
  { code: "A", start: 8 * 60 + 10 },
  { code: "B", start: 9 * 60 + 10 },
  { code: "C", start: 10 * 60 + 10 },
  { code: "D", start: 11 * 60 + 10 },
  { code: "Z", start: 12 * 60 + 10, lunch: true },
  { code: "E", start: 13 * 60 + 30 },
  { code: "F", start: 14 * 60 + 30 },
  { code: "G", start: 15 * 60 + 30 },
  { code: "H", start: 16 * 60 + 30 },
  { code: "I", start: 17 * 60 + 30 },
  { code: "J", start: 18 * 60 + 30 },
  { code: "K", start: 19 * 60 + 30 },
  { code: "L", start: 20 * 60 + 30 },
  { code: "M", start: 21 * 60 + 30 },
] as const;
const PERIODS_END = 22 * 60 + 20;

/** 每節一列；一列包含那節課和下課時間，所以 09:10–12:00 會剛好蓋住 B、C、D 三列 */
export function periodScale(rowHeight: number, gap: number): GridScale {
  const rows: GridRow[] = [];
  let top = 0;
  PERIODS.forEach((p, i) => {
    const lunch = "lunch" in p && p.lunch;
    const next = PERIODS[i + 1];
    const to = next ? next.start : PERIODS_END;
    const height = lunch ? Math.round(rowHeight * 0.4) : rowHeight;
    rows.push({
      key: p.code,
      label: lunch ? "午休" : p.code,
      sub: minutesToTime(p.start),
      from: p.start,
      to,
      top,
      height,
      ...(lunch ? { minor: true } : {}),
    });
    top += height + gap;
  });
  return buildScale(rows, gap);
}
