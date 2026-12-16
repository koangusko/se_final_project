import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { canEditCourse } from "@class/shared/permissions";
import { teacherLabel, type SessionDto } from "@class/shared/scheduling";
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
import { useNow } from "../../../lib/use-now.ts";
import { CourseFormDialog } from "../../../modules/scheduling/CourseFormDialog.tsx";
import { WeeklyText } from "../../../modules/scheduling/CourseSearch.tsx";
import { SessionFormDialog } from "../../../modules/scheduling/SessionFormDialog.tsx";
import { courseQuery, schedulingKey } from "../../../modules/scheduling/queries.ts";

const UPCOMING_LIMIT = 6;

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
  const [sessionForm, setSessionForm] = useState<SessionDto | "new" | null>(null);
  const [deletingSession, setDeletingSession] = useState<SessionDto | null>(null);
  const [showAll, setShowAll] = useState(false);
  const now = useNow();
  const removeSession = useMutation({
    mutationFn: (id: string) => unwrap(api.scheduling.sessions[":id"].$delete({ param: { id } })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: schedulingKey });
      setDeletingSession(null);
    },
  });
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
  // 預設只列接下來的幾個時段，時段多（一學期十幾二十週）時頁面才不會太長
  const upcoming = sessions.filter((s) => new Date(s.endsAt) > now);
  const shown = showAll ? sessions : upcoming.slice(0, UPCOMING_LIMIT);
  const hidden = sessions.length - shown.length;

  return (
    <div className="space-y-3">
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
                variant="ghost"
                className="text-danger!"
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
          <div className="sm:col-span-2">
            <dt className="text-sm text-ink-muted">每週上課</dt>
            <dd>
              <WeeklyText course={course} />
            </dd>
          </div>
          {course.description && (
            <div className="sm:col-span-2">
              <dt className="text-sm text-ink-muted">說明</dt>
              <dd className="whitespace-pre-wrap break-words">{course.description}</dd>
            </div>
          )}
        </dl>
      </Card>
      <Section
        title={`上課時段（共 ${sessions.length} 個）`}
        actions={canEdit && <Button onClick={() => setSessionForm("new")}>新增時段</Button>}
      >
        {sessions.length === 0 ? (
          <EmptyState
            title="目前沒有上課時段"
            {...(canEdit && {
              description: "按「新增時段」設定日期、時間與教室，課程才會出現在週曆上。",
              action: <Button onClick={() => setSessionForm("new")}>新增時段</Button>,
            })}
          />
        ) : shown.length === 0 ? (
          <EmptyState title="接下來沒有上課時段" />
        ) : (
          <DataTable
            rows={shown}
            rowKey={(session) => session.id}
            {...(canEdit
              ? {
                  actions: (session: SessionDto) => (
                    <>
                      <Button variant="secondary" onClick={() => setSessionForm(session)}>
                        編輯時段
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          removeSession.reset();
                          setDeletingSession(session);
                        }}
                      >
                        刪除時段
                      </Button>
                    </>
                  ),
                }
              : {})}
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
        {(hidden > 0 || showAll) && (
          <Button variant="ghost" className="mt-2 w-full" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "只看接下來的時段" : `顯示全部 ${sessions.length} 個時段（含已上過的）`}
          </Button>
        )}
      </Section>
      {editing && <CourseFormDialog course={course} onClose={() => setEditing(false)} />}
      {sessionForm && (
        <SessionFormDialog
          courseId={courseId}
          {...(course.preferredRoom ? { preferredRoom: course.preferredRoom.code } : {})}
          {...(sessionForm === "new" ? {} : { session: sessionForm })}
          onClose={() => setSessionForm(null)}
        />
      )}
      {deletingSession && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open && !removeSession.isPending) setDeletingSession(null);
          }}
          title="刪除時段？"
          description={`${formatDate(taipeiParts(deletingSession.startsAt).date)} ${formatTimeRange(deletingSession.startsAt, deletingSession.endsAt)}`}
          confirmLabel="刪除時段"
          danger
          loading={removeSession.isPending}
          error={removeSession.error}
          onConfirm={() => removeSession.mutate(deletingSession.id)}
        />
      )}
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
