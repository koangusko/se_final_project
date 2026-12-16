/** 預約詳細（B5、B8）：借用事由與退件原因在最上方，接著是時間、人數、物品、審核意見、歷程；可以取消時有「取消預約」。 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { canCancelBooking } from "@class/shared/permissions";
import { formatDate, formatDateTime, formatTimeRange, taipeiParts } from "@class/shared/time";
import {
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
} from "../../components/ui/index.ts";
import { api, ApiError, unwrap } from "../../lib/api.ts";
import { requireApproved, useMe } from "../../lib/auth.ts";
import {
  BookingStatusBadge,
  bookingWhen,
  EventTimeline,
  itemsText,
  roomLabel,
} from "../../modules/booking/parts.tsx";
import { bookingDetailQuery, bookingKeys } from "../../modules/booking/queries.ts";

export const Route = createFileRoute("/booking/$bookingId")({
  beforeLoad: requireApproved,
  component: BookingDetailPage,
});

function BookingDetailPage() {
  const { bookingId } = Route.useParams();
  const me = useMe();
  const detail = useQuery(bookingDetailQuery(bookingId));
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const cancel = useMutation({
    mutationFn: () =>
      unwrap(api.booking.bookings[":id"].cancel.$post({ param: { id: bookingId } })),
    // 成功：頁面狀態變成「已取消」；失敗：錯誤顯示在確認框裡
    onSuccess: async () => {
      setConfirming(false);
      await qc.invalidateQueries({ queryKey: bookingKeys.all });
    },
    onError: () => qc.invalidateQueries({ queryKey: bookingKeys.all }),
  });

  if (detail.isPending) return <LoadingBlock />;
  if (detail.isError) {
    return (
      <div className="space-y-4">
        {detail.error instanceof ApiError && detail.error.code === "NOT_FOUND" ? (
          <ErrorBlock error={detail.error} />
        ) : (
          <ErrorBlock error={detail.error} onRetry={() => void detail.refetch()} />
        )}
        <ButtonLink to="/booking" variant="secondary">
          回我的預約
        </ButtonLink>
      </div>
    );
  }
  const b = detail.data;
  // 管理員看別人的預約時，回到審核頁
  const isMine = me?.id === b.user.id;
  const canCancel = me !== null && canCancelBooking(me, { userId: b.user.id, status: b.status });

  return (
    <div className="space-y-3">
      <PageHeader
        title={roomLabel(b.room)}
        description={bookingWhen(b)}
        actions={
          isMine ? (
            <ButtonLink to="/booking" variant="secondary">
              回我的預約
            </ButtonLink>
          ) : (
            <ButtonLink to="/booking/admin" variant="secondary">
              回預約審核
            </ButtonLink>
          )
        }
      />
      <div className="grid gap-3 md:grid-cols-[3fr_2fr] md:items-start">
        <div className="rounded-card bg-accent p-5 text-accent-ink sm:p-6 md:col-start-2 md:row-start-1">
          <p className="text-xs font-semibold opacity-75">借用時段</p>
          <p className="mt-1 text-3xl font-extrabold tracking-[-0.03em] tabular">
            {formatTimeRange(b.startsAt, b.endsAt)}
          </p>
          <p className="mt-1 text-sm font-semibold opacity-85">
            {formatDate(taipeiParts(b.startsAt).date)}
          </p>
        </div>
        <div className="space-y-3 md:col-start-1 md:row-span-2 md:row-start-1">
          <Card>
            <div className="mb-4 flex items-center gap-2">
              <BookingStatusBadge status={b.status} />
              {b.status === "pending" && (
                <span className="text-sm text-ink-muted">等待管理員審核</span>
              )}
            </div>
            <div className="mb-4">
              <p className="text-xs font-semibold text-ink-muted">借用事由</p>
              <p className="mt-1 text-xl leading-snug font-extrabold break-words whitespace-pre-line">
                {b.purpose}
              </p>
            </div>
            {b.status === "rejected" && b.reviewNote && (
              <div className="mb-4 rounded-control bg-danger-soft px-3.5 py-3">
                <p className="text-xs font-semibold text-danger">退件原因</p>
                <p className="mt-1 font-bold break-words whitespace-pre-line">{b.reviewNote}</p>
              </div>
            )}
            <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 text-sm [&_dd]:font-semibold">
              <Row label="借用人">{b.user.name}</Row>
              <Row label="人數">{b.attendeeCount ?? "—"}</Row>
              <Row label="借用物品">{itemsText(b)}</Row>
              <Row label="申請時間">{formatDateTime(b.createdAt)}</Row>
              {b.reviewedAt && <Row label="審核時間">{formatDateTime(b.reviewedAt)}</Row>}
              {b.reviewNote && b.status !== "rejected" && (
                <Row label="審核意見">{b.reviewNote}</Row>
              )}
              {b.checkedOutAt && <Row label="借出時間">{formatDateTime(b.checkedOutAt)}</Row>}
              {b.returnedAt && <Row label="歸還時間">{formatDateTime(b.returnedAt)}</Row>}
            </dl>
          </Card>
          {canCancel && (
            <div className="flex flex-col gap-3 rounded-card bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p className="text-sm text-ink-muted">
                {isMine ? "不需要這個時段了？可以取消預約。" : "取消後借用人會在紀錄裡看到。"}
              </p>
              <Button
                variant="secondary"
                className="text-danger!"
                onClick={() => {
                  cancel.reset();
                  setConfirming(true);
                }}
              >
                取消預約
              </Button>
            </div>
          )}
        </div>
        <Card className="md:col-start-2">
          <h2 className="mb-4 text-lg font-extrabold">歷程</h2>
          <EventTimeline events={b.events} pending={b.status === "pending"} />
        </Card>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="取消這筆預約？"
        description={`${roomLabel(b.room)}　${bookingWhen(b)}。取消後如果還需要，要重新申請。`}
        confirmLabel="取消預約"
        cancelLabel="返回"
        danger
        loading={cancel.isPending}
        error={cancel.error}
        onConfirm={() => cancel.mutate()}
      />
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="break-words">{children}</dd>
    </>
  );
}
