/**
 * 週曆格子（預約的教室週狀態、排課的週曆都用這個）。
 *
 *   <WeekGrid
 *     weekStart="2026-11-23"
 *     events={[{ id, start, end, title, tone: "course", draggable: true }]}
 *     onEventMove={(id, start, end) => ...}   // 有傳才能拖拉
 *     onSlotClick={(start) => ...}            // 點空白處
 *     onEventClick={(id) => ...}
 *   />
 *
 * 拖拉用 @dnd-kit/core v6（不是 @dnd-kit/react）。垂直方向對齊 stepMinutes，水平方向放到哪一天就是哪一天。
 *
 * scale="periods" 時每列是一節課（A–M，中午午休縮短），排課週曆用這個；預設每列一小時，
 * 下午的列從半點開始（13:30、14:30…），和下午的節次對齊。
 * 每天是一條淺灰的方磚（節次模式每節一塊），今天是淡橘色並畫出現在時間。
 * 課程用 color 指定一門一色（courseColor(課程 id)）。
 *
 * 手機（640px 以下）一樣一次顯示整週，欄位變窄：時間軸整點只寫小時，方塊只寫標題（點開看詳細）。
 * 觸控拖拉要長按 0.25 秒才開始，避免和捲動衝突。
 * 電腦上放在比 680px 窄的容器裡（例如半邊的面板）時，整個週曆等比例縮小到剛好放滿。
 *
 * 同一時段重疊超過 maxLanes（預設 3）個事件時，那一組收成一個「共 N 項」的方塊，點開是清單，
 * 從清單點項目等同點事件（onEventClick）。收起來的事件不能拖拉。
 */
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  addDays,
  formatTimeRange,
  minutesToTime,
  taipeiParts,
  todayInTaipei,
  toInstant,
  weekdayLabel,
  type DateStr,
} from "@class/shared/time";
import { cn } from "../../lib/cn.ts";
import { PHONE_QUERY, useMediaQuery } from "../../lib/use-media-query.ts";
import { useNow } from "../../lib/use-now.ts";
import { Dialog } from "../ui/index.ts";
import {
  collapseCrowded,
  hourScale,
  movedInterval,
  periodScale,
  placeEvents,
  type CrowdedGroup,
  type GridScale,
  type PlacedEvent,
} from "./layout.ts";

export type EventTone = "course" | "booking" | "pending" | "conflict" | "muted" | "highlight";

export interface WeekGridEvent {
  id: string;
  start: Date;
  end: Date;
  title: string;
  subtitle?: string;
  tone?: EventTone;
  /** 課程色 1–9（一門一色，用 courseColor() 算）；只對 tone 為 course 的事件有效 */
  color?: number;
  draggable?: boolean;
}

export interface WeekGridProps {
  weekStart: DateStr;
  events: WeekGridEvent[];
  /** hours：每小時一列（預設）；periods：暨大節次 A–M，中午午休縮短 */
  scale?: "hours" | "periods";
  /** 小時模式顯示的時段，預設 07:00–22:00 */
  dayStart?: string;
  dayEnd?: string;
  /** 小時模式拖拉對齊的分鐘數，預設 10。節次模式對齊到每節開始 */
  stepMinutes?: number;
  /** 小時模式點空白格時對齊的分鐘數，預設 30 */
  clickStepMinutes?: number;
  /** 小時模式每小時高度（px），預設 48 */
  hourHeight?: number;
  days?: number;
  /** 同時段最多並排幾個事件，超過就收成一塊，預設 3 */
  maxLanes?: number;
  /** 放在日期列上方，例如週次與上一週、下一週按鈕 */
  header?: ReactNode;
  /** 放在格子下方，例如圖例 */
  footer?: ReactNode;
  onEventMove?: (id: string, start: Date, end: Date) => void;
  onEventClick?: (id: string) => void;
  onSlotClick?: (start: Date) => void;
  /** 這天以前的日子畫成灰色、點空白格不會觸發 onSlotClick（例如預約要提前幾天申請） */
  minDate?: DateStr;
}

const toneClass: Record<EventTone, string> = {
  course: "",
  booking: "bg-surface text-event-booking ring-[1.5px] ring-inset ring-event-booking",
  pending: "bg-stripes-pending text-event-pending",
  conflict: "bg-surface/90 text-event-conflict ring-2 ring-inset ring-event-conflict",
  muted: "bg-neutral-soft text-ink-muted",
  highlight: "bg-highlight text-highlight-ink shadow-[0_4px_12px_-4px_var(--color-highlight)]",
};

/** 課程色：同一個 id 一定拿到同一個顏色（1–9） */
/** 要顯示幾天：週六日有事件才顯示整週（7），否則只顯示週一到週五（5） */
export function weekDays(events: WeekGridEvent[], weekStart: DateStr) {
  const weekend = new Set([addDays(weekStart, 5), addDays(weekStart, 6)]);
  return events.some((e) => weekend.has(taipeiParts(e.start).date)) ? 7 : 5;
}

export function courseColor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 9) + 1;
}

function courseStyle(event: WeekGridEvent): CSSProperties | undefined {
  if ((event.tone ?? "booking") !== "course") return undefined;
  const n = event.color ?? 1;
  return { background: `var(--color-course-${n})`, color: `var(--color-course-${n}-ink)` };
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function WeekGrid({
  weekStart,
  events,
  scale: scaleKind = "hours",
  dayStart = "07:00",
  dayEnd = "22:00",
  stepMinutes = 10,
  clickStepMinutes = 30,
  hourHeight = 48,
  days = 7,
  maxLanes = 3,
  header,
  footer,
  onEventMove,
  onEventClick,
  onSlotClick,
  minDate,
}: WeekGridProps) {
  const isPhone = useMediaQuery(PHONE_QUERY);
  const { ref: frameRef, zoom } = useFitZoom(isPhone ? 0 : MIN_GRID_WIDTH);
  const periods = scaleKind === "periods";
  const scale = useMemo(
    () =>
      periods
        ? periodScale(isPhone ? 44 : 50, isPhone ? 3 : 4)
        : hourScale(toMinutes(dayStart), toMinutes(dayEnd), hourHeight),
    [periods, isPhone, dayStart, dayEnd, hourHeight],
  );
  const { startMin, endMin } = scale;
  const today = todayInTaipei();
  const now = taipeiParts(useNow()).minuteOfDay;

  const placed = useMemo(
    () => placeEvents(events, weekStart, startMin, endMin, days),
    [events, weekStart, startMin, endMin, days],
  );
  const shown = useMemo(() => collapseCrowded(placed, maxLanes), [placed, maxLanes]);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const openGroup = shown.groups.find((g) => g.id === openGroupId);

  const visibleDays = Array.from({ length: days }, (_, i) => i);
  const columns = `${isPhone ? (periods ? "1.25rem" : "1.75rem") : "3.25rem"} repeat(${days}, minmax(0, 1fr))`;
  const colGap = isPhone ? "gap-x-1" : "gap-x-1.5";

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const stepPx = stepMinutes * (hourHeight / 60);
  const snapY: Modifier = ({ transform }) =>
    periods ? transform : { ...transform, y: Math.round(transform.y / stepPx) * stepPx };

  /** 畫面位置換成分鐘：小時模式對齊 step，節次模式對齊到最近一節的開始 */
  function snapMinute(minute: number, step: number) {
    if (!periods) return Math.round(minute / step) * step;
    let best = scale.rows[0]!.from;
    for (const r of scale.rows) {
      if (r.minor) continue;
      if (Math.abs(r.from - minute) < Math.abs(best - minute)) best = r.from;
    }
    return best;
  }

  function handleDragEnd(e: DragEndEvent) {
    if (!onEventMove) return;
    const item = shown.events.find((p) => p.event.id === e.active.id);
    if (!item) return;
    const overDay =
      typeof e.over?.id === "string" && e.over.id.startsWith("day-")
        ? Number(e.over.id.slice(4))
        : item.dayIndex;
    const target = snapMinute(scale.minuteAt(scale.y(item.startMinute) + e.delta.y), stepMinutes);
    const deltaMinutes = target - item.startMinute;
    if (overDay === item.dayIndex && deltaMinutes === 0) return;
    const next = movedInterval(item.event, weekStart, overDay, deltaMinutes, startMin, endMin);
    onEventMove(item.event.id, next.start, next.end);
  }

  return (
    <div className="rounded-card bg-surface p-3 sm:p-5">
      {header && <div className="mb-3 sm:mb-4">{header}</div>}
      <div ref={frameRef} className={isPhone ? "" : "overflow-x-auto"}>
        <div
          className={isPhone ? "" : "min-w-[680px]"}
          style={zoom < 1 ? { zoom, minWidth: MIN_GRID_WIDTH } : undefined}
        >
          <div
            className={cn("sticky top-0 z-10 grid bg-surface pb-2", colGap)}
            style={{ gridTemplateColumns: columns }}
          >
            <div />
            {visibleDays.map((i) => {
              const date = addDays(weekStart, i);
              const isToday = date === today;
              const closed = minDate !== undefined && date < minDate;
              return (
                <div key={date} className={cn("text-center leading-tight", closed && "opacity-40")}>
                  <div className="text-[13px] font-semibold text-ink-muted">
                    {isPhone ? "" : "週"}
                    {weekdayLabel(i + 1)}
                  </div>
                  <div
                    className={cn(
                      "mx-auto mt-1 grid size-8 place-items-center rounded-lg text-[17px] font-bold tabular",
                      isToday ? "bg-highlight text-highlight-ink" : "text-ink",
                    )}
                  >
                    {Number(date.slice(8, 10))}
                  </div>
                </div>
              );
            })}
          </div>

          <DndContext sensors={sensors} modifiers={[snapY]} onDragEnd={handleDragEnd}>
            <div
              className={cn("relative grid", colGap)}
              style={{ gridTemplateColumns: columns, height: scale.height }}
            >
              <div className="relative">
                {scale.rows.map((r) =>
                  periods ? (
                    <div
                      key={r.key}
                      className="absolute inset-x-0 flex flex-col items-center justify-center leading-none"
                      style={{ top: r.top, height: r.height }}
                    >
                      <span
                        className={cn(
                          "font-bold",
                          r.minor ? "text-[11px] text-ink-faint" : "text-[15px] text-ink",
                        )}
                      >
                        {r.minor && isPhone ? "" : r.label}
                      </span>
                      {!isPhone && !r.minor && (
                        <span className="mt-1 text-[12px] text-ink-faint tabular">{r.sub}</span>
                      )}
                    </div>
                  ) : (
                    <div
                      key={r.key}
                      className={cn(
                        "absolute text-ink-faint tabular",
                        isPhone ? "right-0.5 text-[11px] tracking-tighter" : "right-2 text-[12px]",
                        r.top === 0 ? "translate-y-0" : "-translate-y-1/2",
                      )}
                      style={{ top: r.top }}
                    >
                      {isPhone ? r.label.replace(/^0/, "").replace(":00", "") : r.label}
                    </div>
                  ),
                )}
              </div>
              {visibleDays.map((i) => {
                const date = addDays(weekStart, i);
                const isToday = date === today;
                const closed = minDate !== undefined && date < minDate;
                return (
                  <DayColumn
                    key={i}
                    index={i}
                    isToday={isToday}
                    closed={closed}
                    scale={scale}
                    periods={periods}
                    {...(isToday && now >= startMin && now <= endMin ? { nowY: scale.y(now) } : {})}
                    {...(onSlotClick && !closed
                      ? {
                          onClick: (e: MouseEvent<HTMLDivElement>) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const raw = scale.minuteAt(e.clientY - rect.top);
                            const minute = periods
                              ? (scale.rows.findLast((r) => r.from <= raw)?.from ?? startMin)
                              : Math.floor(raw / clickStepMinutes) * clickStepMinutes;
                            onSlotClick(toInstant(addDays(weekStart, i), minutesToTime(minute)));
                          },
                        }
                      : {})}
                  >
                    {shown.events
                      .filter((p) => p.dayIndex === i)
                      .map((p) => (
                        <EventBlock
                          key={p.event.id}
                          placed={p}
                          scale={scale}
                          draggable={Boolean(onEventMove && p.event.draggable)}
                          compact={isPhone}
                          {...(onEventClick ? { onClick: () => onEventClick(p.event.id) } : {})}
                        />
                      ))}
                    {shown.groups
                      .filter((g) => g.dayIndex === i)
                      .map((g) => (
                        <CrowdedBlock
                          key={g.id}
                          group={g}
                          scale={scale}
                          compact={isPhone}
                          onClick={() => setOpenGroupId(g.id)}
                        />
                      ))}
                  </DayColumn>
                );
              })}
            </div>
          </DndContext>
        </div>
      </div>
      {footer && <div className="mt-3 sm:mt-4">{footer}</div>}
      {openGroup && (
        <CrowdedDialog
          group={openGroup}
          weekStart={weekStart}
          onClose={() => setOpenGroupId(null)}
          {...(onEventClick
            ? {
                onPick: (id: string) => {
                  setOpenGroupId(null);
                  onEventClick(id);
                },
              }
            : {})}
        />
      )}
    </div>
  );
}

/** 事件的位置：y 用比例尺換算，中間跨過的空隙一起蓋住 */
function blockBox(scale: GridScale, startMinute: number, endMinute: number, min = 18) {
  const top = scale.y(startMinute) + 1;
  const bottom = scale.y(endMinute) - 1;
  return { top, height: Math.max(bottom - top, min) };
}

function CrowdedBlock({
  group,
  scale,
  compact,
  onClick,
}: {
  group: CrowdedGroup<WeekGridEvent>;
  scale: GridScale;
  compact: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={blockBox(scale, group.startMinute, group.endMinute, 40)}
      className="absolute inset-x-0.5 flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg bg-accent px-1 text-center text-xs text-accent-ink hover:bg-accent-hover"
    >
      {compact ? (
        <span className="font-bold">{group.events.length} 項</span>
      ) : (
        <>
          <span className="text-base font-bold">共 {group.events.length} 項</span>
          <span className="opacity-75">
            {minutesToTime(group.startMinute)}–{minutesToTime(group.endMinute)}
          </span>
          <span className="opacity-75">點開看清單</span>
        </>
      )}
    </button>
  );
}

function CrowdedDialog({
  group,
  weekStart,
  onClose,
  onPick,
}: {
  group: CrowdedGroup<WeekGridEvent>;
  weekStart: DateStr;
  onClose: () => void;
  onPick?: (id: string) => void;
}) {
  const date = addDays(weekStart, group.dayIndex);
  const events = group.events.toSorted(
    (a, b) => a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title, "zh-TW"),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`週${weekdayLabel(group.dayIndex + 1)} ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}，共 ${events.length} 項`}
      description={`${minutesToTime(group.startMinute)}–${minutesToTime(group.endMinute)} 同時段的項目太多，改用清單顯示。篩選後可以在週曆上看到個別方塊。`}
    >
      <ul className="divide-y divide-line">
        {events.map((event) => {
          const body = (
            <>
              <span className="block font-medium">{event.title}</span>
              <span className="block text-sm text-ink-muted">
                {formatTimeRange(event.start, event.end)}
                {event.subtitle && ` · ${event.subtitle}`}
              </span>
            </>
          );
          return (
            <li key={event.id}>
              {onPick ? (
                <button
                  type="button"
                  onClick={() => onPick(event.id)}
                  className="block min-h-11 w-full py-2 text-left hover:bg-surface-muted"
                >
                  {body}
                </button>
              ) : (
                <div className="py-2">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

function DayColumn({
  index,
  isToday,
  closed,
  scale,
  periods,
  nowY,
  onClick,
  children,
}: {
  index: number;
  isToday: boolean;
  closed: boolean;
  scale: GridScale;
  periods: boolean;
  nowY?: number;
  onClick?: (e: MouseEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `day-${index}` });
  const tile = isOver
    ? "bg-accent-soft"
    : closed
      ? "bg-stripes-closed"
      : isToday
        ? "bg-event-today"
        : "bg-event-slot";
  return (
    // 點空白格是滑鼠捷徑；鍵盤使用者用表單建立，所以這裡不提供鍵盤操作
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div ref={setNodeRef} onClick={onClick} className={cn("relative", onClick && "cursor-pointer")}>
      {periods ? (
        scale.rows.map((r) =>
          r.minor ? null : (
            <div
              key={r.key}
              className={cn("pointer-events-none absolute inset-x-0 rounded-md", tile)}
              style={{ top: r.top, height: r.height }}
            />
          ),
        )
      ) : (
        <div className={cn("pointer-events-none absolute inset-0 rounded-lg", tile)}>
          {scale.rows.slice(1).map((r) => (
            <div
              key={r.key}
              className="absolute inset-x-0 border-t border-surface"
              style={{ top: r.top }}
            />
          ))}
        </div>
      )}
      {nowY !== undefined && (
        <div
          className="pointer-events-none absolute -inset-x-1 z-10 h-0.5 bg-highlight"
          style={{ top: nowY }}
        >
          <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-highlight" />
        </div>
      )}
      {children}
    </div>
  );
}

function EventBlock({
  placed,
  scale,
  draggable,
  compact,
  onClick,
}: {
  placed: PlacedEvent<WeekGridEvent>;
  scale: GridScale;
  draggable: boolean;
  compact: boolean;
  onClick?: () => void;
}) {
  const { event, lane, lanes } = placed;
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: event.id,
    disabled: !draggable,
  });
  const box = blockBox(scale, placed.startMinute, placed.endMinute);
  const fit = fitLines(box.height, compact, event.subtitle !== undefined);
  const style: CSSProperties = {
    ...box,
    left: `calc(${(lane / lanes) * 100}% + ${lane === 0 ? 0 : 1}px)`,
    width: `calc(${100 / lanes}% - ${lanes === 1 ? 0 : 1}px)`,
    ...courseStyle(event),
    ...(transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : {}),
  };
  return (
    <button
      type="button"
      ref={setNodeRef}
      style={style}
      {...(draggable ? { ...attributes, ...listeners } : {})}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      title={`${event.title} ${formatTimeRange(event.start, event.end)}`}
      className={cn(
        "absolute flex flex-col items-center justify-center overflow-hidden rounded-lg text-center leading-snug [&>*]:max-w-full [&>*]:shrink-0",
        compact ? "px-1 py-1 text-[11px]" : "px-2.5 py-2 text-[13px]",
        toneClass[event.tone ?? "booking"],
        draggable && "cursor-grab touch-manipulation select-none active:cursor-grabbing",
        isDragging && "z-20 opacity-80 shadow-lg",
        !draggable && !onClick && "cursor-default",
      )}
    >
      {compact ? (
        <span className="line-clamp-1 font-bold" style={{ WebkitLineClamp: fit.titleLines }}>
          {event.title}
        </span>
      ) : (
        <>
          <span
            className="line-clamp-1 text-[15px] font-bold"
            style={{ WebkitLineClamp: fit.titleLines }}
          >
            {event.title}
          </span>
          {fit.showTime && (
            <span className="mt-1 truncate opacity-80 tabular">
              {isDragging
                ? "拖曳中"
                : `${taipeiParts(event.start).time}–${taipeiParts(event.end).time}`}
            </span>
          )}
          {event.subtitle && fit.showSubtitle && (
            <span className="block truncate opacity-70">{event.subtitle}</span>
          )}
        </>
      )}
    </button>
  );
}

/**
 * 依方塊高度決定放幾行：標題一定從第一個字開始，放不下的在行尾以「…」收掉，
 * 不會有半行字被方塊邊緣切掉。行高對應 EventBlock 的字級（leading-snug = 1.375）。
 */
function fitLines(height: number, compact: boolean, hasSubtitle: boolean) {
  if (compact) {
    const lines = Math.floor((height - 8) / (11 * 1.375));
    return { titleLines: Math.min(3, Math.max(1, lines)), showTime: false, showSubtitle: false };
  }
  const title = 15 * 1.375;
  const time = 13 * 1.375 + 4;
  const subtitle = 13 * 1.375;
  let room = height - 16;
  const showTime = room >= title + time;
  if (showTime) room -= time;
  const showSubtitle = hasSubtitle && room >= title + subtitle;
  if (showSubtitle) room -= subtitle;
  return { titleLines: Math.min(3, Math.max(1, Math.floor(room / title))), showTime, showSubtitle };
}

const MIN_GRID_WIDTH = 680;

/** 容器比 minWidth 窄時回傳縮放比例（用 CSS zoom，版面與點擊位置都跟著縮）；minWidth 為 0 時不縮放 */
function useFitZoom(minWidth: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || minWidth === 0) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [minWidth]);
  const zoom = minWidth > 0 && width !== null && width < minWidth ? width / minWidth : 1;
  return { ref, zoom };
}
