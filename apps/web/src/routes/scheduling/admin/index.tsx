import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { todayInTaipei, weekStartOf } from "@class/shared/time";
import {
  Button,
  ButtonLink,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  Section,
} from "../../../components/ui/index.ts";
import { requireRole } from "../../../lib/auth.ts";
import { CourseFormDialog } from "../../../modules/scheduling/CourseFormDialog.tsx";
import {
  coursesQuery,
  parseCalendarSearch,
  teachersQuery,
} from "../../../modules/scheduling/queries.ts";
import { ScheduleCalendar } from "../../../modules/scheduling/ScheduleCalendar.tsx";
import { TeacherPicker } from "../../../modules/scheduling/TeacherPicker.tsx";

export const Route = createFileRoute("/scheduling/admin/")({
  beforeLoad: requireRole(["admin"]),
  validateSearch: parseCalendarSearch,
  component: SchedulingAdminPage,
});

function SchedulingAdminPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const week = weekStartOf(search.week ?? todayInTaipei());
  const navigate = Route.useNavigate();
  const courses = useQuery(coursesQuery());
  const teachers = useQuery(teachersQuery);
  const [creating, setCreating] = useState(false);
  return (
    <div className="space-y-8">
      <PageHeader
        title="排課管理"
        actions={
          <ButtonLink to="/scheduling/admin/conflicts" variant="secondary">
            衝突清單
          </ButtonLink>
        }
      />
      <ScheduleCalendar
        filters={{ ...search, week }}
        me={me}
        onChange={(next) => void navigate({ search: next })}
      />
      <Section
        title="全部課程"
        actions={<Button onClick={() => setCreating(true)}>新增課程</Button>}
      >
        {(courses.isPending || teachers.isPending) && <LoadingBlock />}
        {courses.isError && (
          <ErrorBlock error={courses.error} onRetry={() => void courses.refetch()} />
        )}
        {teachers.isError && (
          <ErrorBlock error={teachers.error} onRetry={() => void teachers.refetch()} />
        )}
        {courses.data?.length === 0 && <EmptyState title="目前沒有課程" />}
        {courses.data && courses.data.length > 0 && teachers.data && (
          <DataTable
            rows={courses.data}
            rowKey={(course) => course.id}
            columns={[
              {
                header: "課名",
                mobile: "title",
                cell: (course) => (
                  <Link
                    className="inline-flex min-h-11 items-center break-all font-medium text-accent underline underline-offset-2 md:min-h-0"
                    to="/scheduling/courses/$courseId"
                    params={{ courseId: course.id }}
                  >
                    {course.name}
                  </Link>
                ),
              },
              { header: "課號", mobile: "subtitle", cell: (course) => course.code ?? "—" },
              {
                header: "教師",
                cell: (course) => <TeacherPicker course={course} teachers={teachers.data} />,
              },
              { header: "時段數", cell: (course) => course.sessionCount },
            ]}
          />
        )}
      </Section>
      {creating && <CourseFormDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
