/** 預約審核與借還（B6、B7、B8）：頁籤待審核、待借出、借出中、全部。 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import type { BookingDto, ReviewBookingInput } from "@class/shared/booking";
import { addDays, formatTimeRange, overlaps, taipeiParts, todayInTaipei } from "@class/shared/time";
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  DataTable,
  Dialog,
  EmptyState,
  ErrorBlock,
  Field,
  fieldErrors,
  InlineError,
  LoadingBlock,
  PageHeader,
  Textarea,
} from "../../../components/ui/index.ts";
import { api, ApiError, unwrap } from "../../../lib/api.ts";
import { requireRole } from "../../../lib/auth.ts";
import {
  BookingStatusBadge,
  bookingWhen,
  itemsText,
  roomLabel,
} from "../../../modules/booking/parts.tsx";
import { adminBookingsQuery, bookingKeys } from "../../../modules/booking/queries.ts";
import { TabBar } from "../../../modules/booking/TabBar.tsx";

const TABS = [
  { value: "pending", label: "待審核" },
  { value: "approved", label: "待借出" },
  { value: "checked_out", label: "借出中" },
  { value: "all", label: "全部" },
] as const;
type TabValue = (typeof TABS)[number]["value"];

export const Route = createFileRoute("/booking/admin/")({
  validateSearch: z.object({
    tab: z.enum(["pending", "approved", "checked_out", "all"]).optional().catch(undefined),
  }),
  beforeLoad: requireRole(["admin"]),
  component: AdminBookingsPage,
});

function AdminBookingsPage() {
  const tab: TabValue = Route.useSearch().tab ?? "pending";
  const navigate = useNavigate({ from: Route.fullPath });
  const list = useQuery(adminBookingsQuery(tab === "all" ? undefined : tab));
  // 待審核的數量顯示在頁籤上，審核時也用來找同時段的其他申請
  const pending = useQuery(adminBookingsQuery("pending"));
  const [reviewing, setReviewing] = useState<BookingDto | null>(null);
  const [handover, setHandover] = useState<Handover | null>(null);
  const today = todayInTaipei();
  const label = TABS.find((t) => t.value === tab)?.label ?? "";

  return (
    <div>
      <PageHeader
        title="預約審核與借還"
        description="審核預約申請；借用人來領鑰匙或設備時按「借出」，歸還時按「歸還」。"
        actions={
          <ButtonLink to="/booking/admin/items" variant="secondary">
            物品管理
          </ButtonLink>
        }
      />
      <TabBar
        label="預約狀態"
        tabs={TABS.map((t) => ({
          value: t.value,
          label: t.label,
          count: t.value === "pending" ? (pending.data?.length ?? 0) : 0,
        }))}
        value={tab}
        onChange={(t) => void navigate({ search: t === "pending" ? {} : { tab: t } })}
      />

      {list.isPending ? (
        <LoadingBlock />
      ) : list.isError ? (
        <ErrorBlock error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState title={tab === "all" ? "還沒有預約" : `沒有${label}的預約`} />
      ) : (
        <DataTable
          rows={list.data}
          rowKey={(b) => b.id}
          columns={[
            { header: "教室", mobile: "title", cell: (b) => roomLabel(b.room) },
            {
              header: "時間",
              mobile: "subtitle",
              className: "whitespace-nowrap",
              cell: (b) => (
                <>
                  {bookingWhen(b)}
                  {taipeiParts(b.startsAt).date === today && (
                    <span className="ml-1.5 inline-flex h-5 items-center rounded-full bg-highlight px-2 text-[11px] font-bold text-highlight-ink">
                      今天
                    </span>
                  )}
                </>
              ),
            },
            {
              header: "狀態",
              mobile: "badge",
              cell: (b) => <BookingStatusBadge status={b.status} />,
            },
            { header: "借用人", cell: (b) => b.user.name },
            {
              header: "借用事由",
              cell: (b) => (
                <>
                  <span className="line-clamp-2 font-semibold break-words">{b.purpose}</span>
                  {b.status === "rejected" && b.reviewNote && (
                    <span className="mt-1 block text-danger">退件原因：{b.reviewNote}</span>
                  )}
                </>
              ),
              className: "max-w-64",
            },
            { header: "物品", cell: (b) => itemsText(b), className: "max-w-40" },
          ]}
          actions={(b) => (
            <>
              <ButtonLink
                to="/booking/$bookingId"
                params={{ bookingId: b.id }}
                size="sm"
                variant="ghost"
              >
                詳細
              </ButtonLink>
              {b.status === "pending" && (
                <Button size="sm" onClick={() => setReviewing(b)}>
                  審核
                </Button>
              )}
              {b.status === "approved" && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setHandover({ kind: "cancel", booking: b })}
                  >
                    取消
                  </Button>
                  <Button size="sm" onClick={() => setHandover({ kind: "checkout", booking: b })}>
                    借出
                  </Button>
                </>
              )}
              {b.status === "checked_out" && (
                <Button size="sm" onClick={() => setHandover({ kind: "return", booking: b })}>
                  歸還
                </Button>
              )}
            </>
          )}
        />
      )}

      {handover && <HandoverDialog {...handover} onClose={() => setHandover(null)} />}
      {reviewing && (
        <ReviewDialog
          booking={reviewing}
          others={(pending.data ?? []).filter(
            (o) =>
              o.id !== reviewing.id &&
              o.room.id === reviewing.room.id &&
              overlaps(
                { start: new Date(o.startsAt), end: new Date(o.endsAt) },
                { start: new Date(reviewing.startsAt), end: new Date(reviewing.endsAt) },
              ),
          )}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  );
}

function ReviewDialog({
  booking: b,
  others,
  onClose,
}: {
  booking: BookingDto;
  /** 同一間、時段重疊的其他待審核申請 */
  others: BookingDto[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const review = useMutation({
    mutationFn: (input: ReviewBookingInput) =>
      unwrap(api.booking.admin.bookings[":id"].review.$post({ param: { id: b.id }, json: input })),
    // 成功：對話框關閉，這筆移出「待審核」；失敗：錯誤顯示在對話框裡
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: bookingKeys.all });
      onClose();
    },
    onError: async (err) => {
      if (err instanceof ApiError && err.code === "VALIDATION") {
        setError(fieldErrors(err.details).note ?? err.message);
        return;
      }
      // 狀態或占用變了：重新抓列表
      await qc.invalidateQueries({ queryKey: bookingKeys.all });
    },
  });
  const failure =
    review.error instanceof ApiError && review.error.code === "VALIDATION" ? null : review.error;
  const deciding = review.isPending ? review.variables.decision : null;
  const trimmed = note.trim();
  // 已經占用這間教室、時段重疊的課程或已核准預約：有的話核准一定會失敗，先提示
  const day = taipeiParts(b.startsAt).date;
  const occupied = useQuery({
    queryKey: [...bookingKeys.all, "occupancy", b.room.id, day],
    queryFn: async () =>
      (
        await unwrap(
          api.occupancy.$get({ query: { roomId: b.room.id, from: day, to: addDays(day, 1) } }),
        )
      ).occupancy,
  });
  const blockers = (occupied.data ?? []).filter(
    (o) =>
      o.refId !== b.id &&
      overlaps(
        { start: new Date(o.startsAt), end: new Date(o.endsAt) },
        { start: new Date(b.startsAt), end: new Date(b.endsAt) },
      ),
  );

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`審核：${roomLabel(b.room)}`}
      description={bookingWhen(b)}
      footer={
        <>
          <Button
            variant="secondary"
            loading={deciding === "reject"}
            disabled={review.isPending}
            onClick={() => {
              if (trimmed === "") {
                setError("退件請填寫原因");
                return;
              }
              review.mutate({ decision: "reject", note: trimmed });
            }}
          >
            退件
          </Button>
          <Button
            loading={deciding === "approve"}
            disabled={review.isPending || blockers.length > 0}
            onClick={() =>
              review.mutate({ decision: "approve", ...(trimmed ? { note: trimmed } : {}) })
            }
          >
            核准
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-control bg-surface-muted px-3.5 py-3">
          <p className="text-xs font-semibold text-ink-muted">借用事由</p>
          <p className="mt-1 text-lg leading-snug font-extrabold break-words whitespace-pre-line">
            {b.purpose}
          </p>
        </div>
        <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
          <dt className="text-ink-muted">借用人</dt>
          <dd>{b.user.name}</dd>
          <dt className="text-ink-muted">人數</dt>
          <dd>{b.attendeeCount ?? "—"}</dd>
          <dt className="text-ink-muted">物品</dt>
          <dd>{itemsText(b)}</dd>
        </dl>
        {blockers.length > 0 && (
          <div className="rounded-control bg-danger-soft px-3.5 py-2.5 text-sm">
            <p className="font-medium text-danger">這個時段教室已被占用，不能核准</p>
            <ul className="mt-1 space-y-0.5 text-ink-muted">
              {blockers.map((o) => (
                <li key={o.refId}>
                  {`${formatTimeRange(o.startsAt, o.endsAt)}　${o.source === "course" ? `課程：${o.label}` : "已核准的預約"}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        {others.length > 0 && (
          <div className="rounded-control bg-warning-soft px-3.5 py-2.5 text-sm">
            <p className="font-medium text-warning">同時段還有 {others.length} 筆待審核的申請</p>
            <ul className="mt-1 space-y-0.5 text-ink-muted">
              {others.map((o) => (
                <li key={o.id}>
                  {bookingWhen(o)}　{o.user.name}　{o.purpose}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-ink-muted">核准這筆之後，重疊的申請就不能再核准。</p>
          </div>
        )}
        <InlineError error={failure} />
        <Field label="審核意見" hint="退件時必填，會當成退件原因顯示給借用人" error={error}>
          {(p) => (
            <Textarea
              {...p}
              className="min-h-20"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

interface Handover {
  kind: "checkout" | "return" | "cancel";
  booking: BookingDto;
}

const HANDOVER_TEXT = {
  checkout: { title: "確認借出", confirm: "借出" },
  return: { title: "確認歸還", confirm: "歸還" },
  cancel: { title: "取消這筆已核准的預約？", confirm: "取消預約" },
} as const;

/** 借出、歸還、取消前確認：教室、時間、借用人、物品 */
function HandoverDialog({ kind, booking: b, onClose }: Handover & { onClose: () => void }) {
  const qc = useQueryClient();
  const text = HANDOVER_TEXT[kind];
  const run = useMutation({
    mutationFn: () => {
      const param = { id: b.id };
      if (kind === "checkout") {
        return unwrap(api.booking.admin.bookings[":id"].checkout.$post({ param, json: {} }));
      }
      if (kind === "return") {
        return unwrap(api.booking.admin.bookings[":id"].return.$post({ param, json: {} }));
      }
      return unwrap(api.booking.bookings[":id"].cancel.$post({ param }));
    },
    // 成功：對話框關閉，這筆移到下一個頁籤；失敗：錯誤顯示在確認框裡
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: bookingKeys.all });
      onClose();
    },
    onError: () => qc.invalidateQueries({ queryKey: bookingKeys.all }),
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={text.title}
      description={`${roomLabel(b.room)}　${bookingWhen(b)}　借用人：${b.user.name}　物品：${itemsText(b)}`}
      confirmLabel={text.confirm}
      cancelLabel={kind === "cancel" ? "返回" : "取消"}
      danger={kind === "cancel"}
      loading={run.isPending}
      error={run.error}
      onConfirm={() => run.mutate()}
    />
  );
}
