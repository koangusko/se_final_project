/**
 * 新增預約（B3、B4）。網址與參數先定好，讓其他模組可以連過來：
 *   <ButtonLink to="/booking/new" search={{ roomId }}>預約這間</ButtonLink>
 * 實作時保留 validateSearch 的欄位（可以加，不要改名或刪除）。
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  BOOKING_CLOSE_TIME,
  BOOKING_LEAD_DAYS,
  BOOKING_MAX_MINUTES,
  BOOKING_OPEN_TIME,
  BOOKING_RULES_URL,
  BOOKING_STEP_MINUTES,
  ITEM_CATEGORY_LABELS,
  type CreateBookingInput,
} from "@class/shared/booking";
import {
  addDays,
  addMinutes,
  DateStrSchema,
  formatDate,
  overlaps,
  taipeiParts,
  timeToMinutes,
  todayInTaipei,
  toInstant,
  weekStartOf,
} from "@class/shared/time";
import {
  Button,
  Card,
  Checkbox,
  ErrorBlock,
  Field,
  fieldErrors,
  InlineError,
  Input,
  LoadingBlock,
  PageHeader,
  revealFirstError,
  Select,
  Textarea,
} from "../../components/ui/index.ts";
import {
  courseColor,
  WeekGrid,
  WeekLegend,
  WeekNav,
  weekDays,
  type WeekGridEvent,
} from "../../components/week-grid/index.ts";
import { cn } from "../../lib/cn.ts";
import { api, ApiError, unwrap } from "../../lib/api.ts";
import { requireApproved, useMe } from "../../lib/auth.ts";
import {
  availabilityQuery,
  bookableRoomsQuery,
  bookingKeys,
  roomWeekQuery,
} from "../../modules/booking/queries.ts";
import { RoomOptions } from "../../modules/booking/RoomOptions.tsx";

export const Route = createFileRoute("/booking/new")({
  validateSearch: z.object({
    roomId: z.string().optional(),
    /** 該週週一 */
    week: DateStrSchema.optional(),
  }),
  beforeLoad: requireApproved,
  component: NewBookingPage,
});

interface Draft {
  date: string;
  startTime: string;
  endTime: string;
  purpose: string;
  attendeeCount: string;
  /** itemId -> 數量 */
  items: Record<string, number>;
}

const EMPTY_DRAFT: Draft = {
  date: "",
  startTime: "",
  endTime: "",
  purpose: "",
  attendeeCount: "",
  items: {},
};

/** 後端回來的欄位錯誤裡，表單上有顯示位置的欄位 */
const FORM_FIELDS = new Set(["date", "startTime", "endTime", "purpose", "attendeeCount"]);

function NewBookingPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const qc = useQueryClient();
  const me = useMe();
  // 管理要點：使用日 3 天前申請；管理員代為登記不受限
  const today = todayInTaipei();
  const isAdmin = me?.role === "admin";
  const minDate = isAdmin ? today : addDays(today, BOOKING_LEAD_DAYS);
  const week = weekStartOf(search.week ?? minDate);
  const roomId = search.roomId ?? "";

  const rooms = useQuery(bookableRoomsQuery);
  const room = rooms.data?.find((r) => r.id === roomId);
  const roomWeek = useQuery({ ...roomWeekQuery(roomId, week), enabled: roomId !== "" });

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** 後端擋下的錯誤，顯示在相關的位置：時段被占用在時間下方、物品不足在物品下方 */
  const [failure, setFailure] = useState<{ at: "time" | "items" | "form"; error: unknown } | null>(
    null,
  );
  const formRef = useRef<HTMLDivElement>(null);

  const timeReady =
    roomId !== "" &&
    draft.date !== "" &&
    draft.startTime !== "" &&
    draft.endTime !== "" &&
    timeToMinutes(draft.endTime) > timeToMinutes(draft.startTime);
  const draftInterval = useMemo(
    () =>
      timeReady
        ? {
            start: toInstant(draft.date, draft.startTime),
            end: toInstant(draft.date, draft.endTime),
          }
        : null,
    [timeReady, draft.date, draft.startTime, draft.endTime],
  );

  const availability = useQuery({
    ...availabilityQuery({
      roomId,
      date: draft.date,
      startTime: draft.startTime,
      endTime: draft.endTime,
    }),
    enabled: timeReady,
  });

  const clash = useMemo(() => {
    if (!draftInterval) return null;
    return (roomWeek.data?.occupancy ?? []).find((o) =>
      overlaps(draftInterval, { start: new Date(o.startsAt), end: new Date(o.endsAt) }),
    );
  }, [roomWeek.data, draftInterval]);

  const events: WeekGridEvent[] = useMemo(() => {
    const list: WeekGridEvent[] = [];
    for (const o of roomWeek.data?.occupancy ?? []) {
      list.push({
        id: `occ-${o.refId}`,
        start: new Date(o.startsAt),
        end: new Date(o.endsAt),
        title: o.label,
        tone: o.source === "course" ? "course" : "booking",
        color: courseColor(o.label),
      });
    }
    for (const b of roomWeek.data?.mine ?? []) {
      list.push({
        id: `mine-${b.id}`,
        start: new Date(b.startsAt),
        end: new Date(b.endsAt),
        title: "我的申請",
        subtitle: "待審核",
        tone: "pending",
      });
    }
    if (draftInterval) {
      list.push({ id: "draft", ...draftInterval, title: "這次預約", tone: "highlight" });
    }
    return list;
  }, [roomWeek.data, draftInterval]);
  const days = weekDays(events, week);

  const submit = useMutation({
    mutationFn: (input: CreateBookingInput) => unwrap(api.booking.bookings.$post({ json: input })),
    onSuccess: async ({ booking }) => {
      // 詳細頁會顯示「待審核」，不用另外提示
      await qc.invalidateQueries({ queryKey: bookingKeys.all });
      await navigate({ to: "/booking/$bookingId", params: { bookingId: booking.id } });
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.code === "VALIDATION") {
        const fields = fieldErrors(err.details);
        setErrors(fields);
        const shown = Object.keys(fields).some((k) => FORM_FIELDS.has(k) || k.startsWith("items"));
        if (shown) revealFirstError(formRef.current);
        else setFailure({ at: "form", error: err });
        return;
      }
      const at =
        err instanceof ApiError && err.code === "ROOM_OCCUPIED"
          ? "time"
          : err instanceof ApiError && err.code === "ITEM_UNAVAILABLE"
            ? "items"
            : "form";
      setFailure({ at, error: err });
      // 占用或物品數量變了：重新抓週曆與可借數量
      await qc.invalidateQueries({ queryKey: bookingKeys.all });
    },
  });

  function goWeek(w: string) {
    void navigate({ search: { ...search, week: w } });
  }

  /** 改日期或時間時，清掉「時段被占用」的錯誤 */
  function changeTime(patch: Partial<Pick<Draft, "date" | "startTime" | "endTime">>) {
    setDraft((d) => ({ ...d, ...patch }));
    setFailure((f) => (f?.at === "time" ? null : f));
  }

  function setDate(date: string) {
    changeTime({ date });
    if (DateStrSchema.safeParse(date).success && weekStartOf(date) !== week) {
      goWeek(weekStartOf(date));
    }
  }

  function pickSlot(start: Date) {
    const p = taipeiParts(start);
    setFailure(null);
    if (p.date < minDate) {
      // 不帶入，在日期欄位下方說明最早可以預約哪天（管理員不受 3 天限制，只是不能選過去）
      const why = isAdmin ? "不能預約已經過去的時段" : `請在使用日 ${BOOKING_LEAD_DAYS} 天前申請`;
      setErrors({ date: `${why}，最早可以預約 ${formatDate(minDate)}` });
    } else {
      const end = taipeiParts(addMinutes(start, 60));
      const endTime =
        end.date === p.date && end.time <= BOOKING_CLOSE_TIME ? end.time : BOOKING_CLOSE_TIME;
      changeTime({ date: p.date, startTime: p.time, endTime });
      setErrors({});
    }
    // 週曆和表單上下排列時，捲到表單
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFailure(null);
    submit.mutate({
      roomId,
      date: draft.date,
      startTime: draft.startTime,
      endTime: draft.endTime,
      purpose: draft.purpose,
      ...(draft.attendeeCount ? { attendeeCount: Number(draft.attendeeCount) } : {}),
      items: Object.entries(draft.items)
        .filter(([, q]) => q > 0)
        .map(([itemId, quantity]) => ({ itemId, quantity })),
    });
  }

  const step = BOOKING_STEP_MINUTES * 60;
  const itemsMessage = Object.entries(errors).find(([k]) => k.startsWith("items"))?.[1];
  // 同一個錯誤只建立一次，InlineError 才不會每次重繪都捲動
  const itemsError = useMemo(() => (itemsMessage ? new Error(itemsMessage) : null), [itemsMessage]);

  return (
    <div className="space-y-3">
      <PageHeader
        title="新增預約"
        description="選教室，看這週的使用狀況，點空白時段或直接填時間。"
      />

      <div className="rounded-card bg-info-soft p-4 text-sm sm:px-6 sm:py-5">
        <p className="font-bold text-info">借用須知（管理學院場所管理要點）</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-info/90">
          <li>請在使用日 {BOOKING_LEAD_DAYS} 天前申請，核准後才能借鑰匙與設備。</li>
          <li>
            開放時間 {BOOKING_OPEN_TIME}–{BOOKING_CLOSE_TIME}，單次最多 {BOOKING_MAX_MINUTES / 60}{" "}
            小時。
          </li>
          <li>學生社團需先經課外活動組核准；與教學使用衝突時以教學優先。</li>
          <li>
            收費、保證金與校外單位借用，請見
            <a
              href={BOOKING_RULES_URL}
              target="_blank"
              rel="noreferrer"
              className="mx-1 text-info underline underline-offset-2"
            >
              管院教室租借規範
            </a>
            。
          </li>
        </ul>
      </div>

      <Card className="flex flex-wrap items-end gap-4 sm:justify-between">
        <div className="w-full sm:w-80">
          <Field label="教室" required>
            {(p) => (
              <Select
                {...p}
                value={roomId}
                onChange={(e) => {
                  // 鑰匙跟著教室，換教室時清掉已選的物品
                  setDraft((d) => ({ ...d, items: {} }));
                  void navigate({ search: { ...search, roomId: e.target.value || undefined } });
                }}
              >
                <option value="">請選擇教室</option>
                <RoomOptions rooms={rooms.data ?? []} showCapacity />
              </Select>
            )}
          </Field>
        </div>
        <WeekNav weekStart={week} onChange={goWeek} days={days} className="w-full sm:w-auto" />
      </Card>

      {rooms.isError && <ErrorBlock error={rooms.error} />}
      {roomId === "" ? (
        <p className="text-sm text-ink-muted">先選擇教室，就會顯示這週的使用狀況。</p>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
          <div className="min-w-0 space-y-2">
            {roomWeek.isPending ? (
              <LoadingBlock />
            ) : roomWeek.isError ? (
              <ErrorBlock error={roomWeek.error} />
            ) : (
              <WeekGrid
                weekStart={week}
                events={events}
                days={days}
                dayStart={BOOKING_OPEN_TIME}
                dayEnd={BOOKING_CLOSE_TIME}
                onSlotClick={pickSlot}
                minDate={minDate}
                header={
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <p className="text-xs font-semibold text-ink-muted">
                      點空白時段直接帶入時間，斜線的日子不能預約
                    </p>
                    <WeekLegend items={LEGEND} />
                  </div>
                }
              />
            )}
          </div>

          <div ref={formRef} className="scroll-mt-4 xl:sticky xl:top-4">
            <Card>
              <form onSubmit={onSubmit} className="space-y-4">
                <h2 className="text-xl font-extrabold tracking-[-0.01em]">
                  {room ? `預約 ${room.code}` : "預約資料"}
                </h2>
                <Field label="日期" required error={errors.date}>
                  {(p) => (
                    <Input
                      {...p}
                      type="date"
                      min={minDate}
                      value={draft.date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  )}
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="開始" required error={errors.startTime}>
                    {(p) => (
                      <Input
                        {...p}
                        type="time"
                        step={step}
                        min={BOOKING_OPEN_TIME}
                        max={BOOKING_CLOSE_TIME}
                        value={draft.startTime}
                        onChange={(e) => changeTime({ startTime: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="結束" required error={errors.endTime}>
                    {(p) => (
                      <Input
                        {...p}
                        type="time"
                        step={step}
                        min={BOOKING_OPEN_TIME}
                        max={BOOKING_CLOSE_TIME}
                        value={draft.endTime}
                        onChange={(e) => changeTime({ endTime: e.target.value })}
                      />
                    )}
                  </Field>
                </div>
                {clash && (
                  <p className="text-sm text-danger">
                    這個時段和「{clash.label}」重疊，請換一個時段。
                  </p>
                )}
                {failure?.at === "time" && <InlineError error={failure.error} />}
                <Field label="借用事由" required error={errors.purpose}>
                  {(p) => (
                    <Textarea
                      {...p}
                      className="min-h-20"
                      placeholder="例：專題討論、社團幹部會議"
                      value={draft.purpose}
                      onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
                    />
                  )}
                </Field>
                <Field
                  label="人數"
                  {...(room ? { hint: `這間可容納 ${room.capacity} 人` } : {})}
                  error={errors.attendeeCount}
                >
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={draft.attendeeCount}
                      onChange={(e) => setDraft({ ...draft, attendeeCount: e.target.value })}
                    />
                  )}
                </Field>

                <div>
                  <p className="mb-2 text-sm font-medium">借用物品</p>
                  {!timeReady ? (
                    <p className="text-sm text-ink-muted">
                      填好日期與時間後，會列出這個時段還能借的物品。
                    </p>
                  ) : availability.isPending ? (
                    <LoadingBlock label="查詢可借數量" />
                  ) : availability.isError ? (
                    <ErrorBlock error={availability.error} />
                  ) : availability.data.length === 0 ? (
                    <p className="text-sm text-ink-muted">沒有可借的物品。</p>
                  ) : (
                    <ul className="space-y-2">
                      {availability.data.map((item) => {
                        const qty = draft.items[item.id] ?? 0;
                        const soldOut = item.available === 0;
                        const setQty = (n: number) =>
                          setDraft((d) => ({ ...d, items: { ...d.items, [item.id]: n } }));
                        return (
                          <li
                            key={item.id}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-control px-3 py-1 ring-inset",
                              qty > 0
                                ? "bg-highlight-soft ring-[1.5px] ring-highlight"
                                : "bg-surface-muted",
                            )}
                          >
                            <Checkbox
                              className="min-w-0 flex-1 sm:min-h-10"
                              disabled={soldOut && qty === 0}
                              checked={qty > 0}
                              onChange={(e) => setQty(e.target.checked ? 1 : 0)}
                              label={
                                <span className="min-w-0">
                                  <span className="block truncate">{item.name}</span>
                                  <span
                                    className={
                                      qty > item.available
                                        ? "text-xs text-danger"
                                        : "text-xs text-ink-muted"
                                    }
                                  >
                                    {ITEM_CATEGORY_LABELS[item.category]}・
                                    {soldOut ? "已借完" : `可借 ${item.available}`}
                                  </span>
                                </span>
                              }
                            />
                            {qty > 0 && item.available > 1 && (
                              <div className="w-20 shrink-0">
                                <Input
                                  type="number"
                                  inputMode="numeric"
                                  aria-label={`${item.name} 數量`}
                                  min={1}
                                  max={item.available}
                                  value={qty}
                                  onChange={(e) =>
                                    setQty(
                                      Math.min(Math.max(1, Number(e.target.value)), item.available),
                                    )
                                  }
                                />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="mt-2 space-y-2">
                    <InlineError error={itemsError} />
                    {failure?.at === "items" && <InlineError error={failure.error} />}
                  </div>
                </div>

                {failure?.at === "form" && <InlineError error={failure.error} />}
                <Button type="submit" className="w-full" loading={submit.isPending}>
                  送出預約
                </Button>
              </form>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

const LEGEND = [
  { tone: "course" as const, label: "課程" },
  { tone: "booking" as const, label: "已核准的預約" },
  { tone: "pending" as const, label: "我的待審核申請" },
  { tone: "highlight" as const, label: "這次預約" },
];
