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

function Side({ side }: { side: ConflictSide }) {
  return (
    <div className="break-words">
      <div className="font-medium">{side.label}</div>
      <div className="text-sm text-ink-muted">
        {formatDate(taipeiParts(side.startsAt).date)} {formatTimeRange(side.startsAt, side.endsAt)}
      </div>
    </div>
  );
}

function ConflictTable({ rows }: { rows: ConflictDto[] }) {
  return (
    <DataTable
      rows={rows}
      rowKey={({ kind, a, b }) => `${kind}-${a.id}-${b.id}`}
      columns={[
        { header: "時段一", cell: (conflict) => <Side side={conflict.a} />, mobile: "title" },
        { header: "時段二", cell: (conflict) => <Side side={conflict.b} />, mobile: "subtitle" },
        {
          header: "教室或教師",
          cell: (conflict) => conflict.room?.code ?? conflict.teacher?.name ?? "—",
        },
      ]}
      actions={(conflict) => {
        const start =
          conflict.a.startsAt > conflict.b.startsAt ? conflict.a.startsAt : conflict.b.startsAt;
        return (
          <ButtonLink
            to="/scheduling/admin"
            variant="secondary"
            search={{
              week: weekStartOf(taipeiParts(start).date),
              ...(conflict.room ? { roomId: conflict.room.id } : {}),
            }}
          >
            到週曆調整
          </ButtonLink>
        );
      }}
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
      <div className="space-y-6">
        {CONFLICT_KINDS.map((kind) => {
          const rows = groups.get(kind);
          return (
            rows && (
              <Section title={CONFLICT_KIND_LABELS[kind]} key={kind}>
                <ConflictTable rows={rows} />
              </Section>
            )
          );
        })}
      </div>
    </>
  );
}
