import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { can } from "@class/shared/permissions";
import { todayInTaipei, weekStartOf } from "@class/shared/time";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Section,
} from "../../components/ui/index.ts";
import { requireApproved } from "../../lib/auth.ts";
import { CourseFormDialog } from "../../modules/scheduling/CourseFormDialog.tsx";
import { useCourseSearch, WeeklyText } from "../../modules/scheduling/CourseSearch.tsx";
import { coursesQuery, parseCalendarSearch } from "../../modules/scheduling/queries.ts";
import { ScheduleCalendar } from "../../modules/scheduling/ScheduleCalendar.tsx";

export const Route = createFileRoute("/scheduling/")({
  beforeLoad: requireApproved,
  validateSearch: parseCalendarSearch,
  component: SchedulingPage,
});

function SchedulingPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const week = weekStartOf(search.week ?? todayInTaipei());
  return (
    <>
      <div className="space-y-6">
        <ScheduleCalendar
          search={{ ...search, week }}
          me={me}
          onChange={(next) => void navigate({ search: next })}
        />
        {can(me, "course.create") && <CourseList mine={me.role === "teacher"} />}
      </div>
    </>
  );
}

function CourseList({ mine }: { mine: boolean }) {
  const courses = useQuery(coursesQuery(mine));
  const [creating, setCreating] = useState(false);
  const search = useCourseSearch(courses.data);
  return (
    <Section
      title={mine ? "我的課程" : "全部課程"}
      actions={<Button onClick={() => setCreating(true)}>新增課程</Button>}
    >
      {courses.isPending && <LoadingBlock />}
      {courses.isError && (
        <ErrorBlock error={courses.error} onRetry={() => void courses.refetch()} />
      )}
      {courses.data?.length === 0 && <EmptyState title="目前沒有課程" />}
      {courses.data && courses.data.length > 0 && (
        <div className="mb-3 space-y-1">
          {search.input}
          {search.searching && (
            <p className="text-sm text-ink-muted">找到 {search.filtered?.length ?? 0} 門課</p>
          )}
        </div>
      )}
      {search.searching && search.filtered?.length === 0 && <EmptyState title="沒有符合的課程" />}
      {search.filtered && search.filtered.length > 0 && (
        <DataTable
          rows={search.filtered}
          rowKey={(course) => course.id}
          columns={[
            {
              header: "課名",
              mobile: "title",
              cell: (course) => (
                <Link
                  className="inline-flex min-h-11 items-center font-bold break-all hover:underline md:min-h-0"
                  to="/scheduling/courses/$courseId"
                  params={{ courseId: course.id }}
                >
                  {course.name}
                </Link>
              ),
            },
            { header: "課號", mobile: "subtitle", cell: (course) => course.code ?? "—" },
            { header: "希望的教室", cell: (course) => course.preferredRoom?.code ?? "未指定" },
            {
              header: "每週上課",
              mobile: "meta",
              cell: (course) => <WeeklyText course={course} />,
            },
            { header: "時段數", cell: (course) => course.sessionCount },
          ]}
        />
      )}
      {creating && <CourseFormDialog onClose={() => setCreating(false)} />}
    </Section>
  );
}
