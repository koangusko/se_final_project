import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  CONFLICT_KIND_LABELS,
  CONFLICT_KINDS,
  type ConflictDto,
  type ConflictSide,
} from "@class/shared/scheduling";
import { formatDate, formatTimeRange, taipeiParts, weekStartOf } from "@class/shared/time";
import {
  ButtonLink,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  Section,
} from "../../../components/ui/index.ts";
import { requireRole } from "../../../lib/auth.ts";
import { conflictsQuery } from "../../../modules/scheduling/queries.ts";

export const Route = createFileRoute("/scheduling/admin/conflicts")({
  beforeLoad: requireRole(["admin"]),
  component: ConflictsPage,
});

/** 兩邊實際重疊的那一段 */
function overlapOf({ a, b }: ConflictDto) {
  const startsAt = a.startsAt > b.startsAt ? a.startsAt : b.startsAt;
  const endsAt = a.endsAt < b.endsAt ? a.endsAt : b.endsAt;
  return { startsAt, endsAt };
}

function sideName(side: ConflictSide) {
  return side.type === "booking" ? `預約（${side.label}）` : side.label;
}

function ConflictTable({ rows }: { rows: ConflictDto[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={({ kind, a, b }) => `${kind}-${a.id}-${b.id}`}
      columns={[
        {
          header: "重疊的兩項",
          mobile: "title",
          cell: ({ a, b }) => (
            <span className="break-words">
              {sideName(a)}
              <span className="mx-1.5 text-ink-faint">與</span>
              {sideName(b)}
            </span>
          ),
        },
        {
          header: "重疊時段",
          mobile: "subtitle",
          className: "whitespace-nowrap",
          cell: (conflict) => {
            const o = overlapOf(conflict);
            return `${formatDate(taipeiParts(o.startsAt).date)} ${formatTimeRange(o.startsAt, o.endsAt)}`;
          },
        },
        {
          header: "衝突在",
          cell: ({ room, teacher }) =>
            room ? `教室 ${room.code}` : teacher ? `教師 ${teacher.name}` : "—",
        },
        {
          header: "各自時間",
          mobile: "hide",
          cell: ({ a, b }) => (
            <div className="text-sm text-ink-muted">
              <div>{formatTimeRange(a.startsAt, a.endsAt)}</div>
              <div>{formatTimeRange(b.startsAt, b.endsAt)}</div>
            </div>
          ),
        },
      ]}
      actions={(conflict) => (
        <ButtonLink
          to="/scheduling/admin"
          variant="secondary"
          size="sm"
          search={{
            week: weekStartOf(taipeiParts(overlapOf(conflict).startsAt).date),
            ...(conflict.room ? { roomId: conflict.room.id } : {}),
          }}
        >
          到週曆調整
        </ButtonLink>
      )}
    />
  );
}

function ConflictsPage() {
  const query = useQuery(conflictsQuery());
  const groups = Map.groupBy(query.data ?? [], (conflict) => conflict.kind);
  return (
    <>
      <PageHeader
        title="衝突清單"
        description="從今天起八週的排課衝突"
        actions={
          <ButtonLink to="/scheduling/admin" variant="secondary">
            返回排課管理
          </ButtonLink>
        }
      />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorBlock error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.length === 0 && <EmptyState title="這段期間沒有排課衝突" />}
      <div className="space-y-3">
        {CONFLICT_KINDS.map((kind) => {
          const rows = groups.get(kind);
          return (
            rows && (
              <Section title={`${CONFLICT_KIND_LABELS[kind]}（${rows.length}）`} key={kind}>
                <ConflictTable rows={rows} />
              </Section>
            )
          );
        })}
      </div>
    </>
  );
}
