import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { canEditCourse } from "@class/shared/permissions";
import { teacherLabel } from "@class/shared/scheduling";
import { formatDate, formatTimeRange, taipeiParts } from "@class/shared/time";
import {
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  Section,
} from "../../../components/ui/index.ts";
import { api, unwrap } from "../../../lib/api.ts";
import { requireApproved } from "../../../lib/auth.ts";
import { CourseFormDialog } from "../../../modules/scheduling/CourseFormDialog.tsx";
import { courseQuery, schedulingKey } from "../../../modules/scheduling/queries.ts";

export const Route = createFileRoute("/scheduling/courses/$courseId")({
  beforeLoad: requireApproved,
  component: CoursePage,
});

function CoursePage() {
  const { courseId } = Route.useParams();
  const { me } = Route.useRouteContext();
  const query = useQuery(courseQuery(courseId));
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const remove = useMutation({
    mutationFn: () => unwrap(api.scheduling.courses[":id"].$delete({ param: { id: courseId } })),
    onSuccess: async () => {
      await navigate({ to: "/scheduling" });
      qc.removeQueries({ queryKey: courseQuery(courseId).queryKey });
      await qc.invalidateQueries({ queryKey: schedulingKey });
    },
  });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorBlock error={query.error} onRetry={() => void query.refetch()} />;
  const { course, sessions } = query.data;
  const canEdit = canEditCourse(me, { teacherId: course.teacher?.id ?? null });

  return (
    <div className="space-y-6">
      <PageHeader
        title={course.name}
        description={course.code ?? undefined}
        actions={
          <>
            <ButtonLink to="/scheduling" variant="secondary">
              返回排課
            </ButtonLink>
            {canEdit && <Button onClick={() => setEditing(true)}>編輯課程</Button>}
            {canEdit && (
              <Button
                variant="danger"
                onClick={() => {
                  remove.reset();
                  setDeleting(true);
                }}
              >
                刪除課程
              </Button>
            )}
          </>
        }
      />
      <Card>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-ink-muted">授課教師</dt>
            <dd>{teacherLabel(course)}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">希望的教室</dt>
            <dd>{course.preferredRoom?.name ?? "未指定"}</dd>
          </div>
          {course.description && (
            <div className="sm:col-span-2">
              <dt className="text-sm text-ink-muted">說明</dt>
              <dd className="whitespace-pre-wrap break-words">{course.description}</dd>
            </div>
          )}
        </dl>
      </Card>
      <Section title="上課時段">
        {sessions.length === 0 ? (
          <EmptyState title="目前沒有上課時段" />
        ) : (
          <DataTable
            rows={sessions}
            rowKey={(session) => session.id}
            columns={[
              {
                header: "日期",
                mobile: "title",
                cell: (session) => formatDate(taipeiParts(session.startsAt).date),
              },
              {
                header: "時間",
                mobile: "subtitle",
                cell: (session) => formatTimeRange(session.startsAt, session.endsAt),
              },
              { header: "教室", cell: (session) => session.room?.code ?? "未指定" },
              {
                header: "狀態",
                cell: (session) => (session.status === "scheduled" ? "已排定" : "已取消"),
              },
            ]}
          />
        )}
      </Section>
      {editing && <CourseFormDialog course={course} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={deleting}
        onOpenChange={(open) => {
          if (!remove.isPending) setDeleting(open);
        }}
        title="刪除課程？"
        description="課程和所有上課時段都會一併刪除。"
        confirmLabel="刪除課程"
        danger
        loading={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
