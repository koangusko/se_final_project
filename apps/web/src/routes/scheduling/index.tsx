import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { can } from "@class/shared/permissions";
import { CalendarQuery } from "@class/shared/scheduling";
import { todayInTaipei, weekStartOf } from "@class/shared/time";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  PageHeader,
  Section,
} from "../../components/ui/index.ts";
import { requireApproved } from "../../lib/auth.ts";
import { CourseFormDialog } from "../../modules/scheduling/CourseFormDialog.tsx";
import { coursesQuery, type CalendarFilters } from "../../modules/scheduling/queries.ts";
import { ScheduleCalendar } from "../../modules/scheduling/ScheduleCalendar.tsx";

export const Route = createFileRoute("/scheduling/")({
  beforeLoad: requireApproved,
  validateSearch: (search): Partial<CalendarFilters> => {
    const { week, roomId, teacherId } = CalendarQuery.shape;
    return {
      week: week.optional().safeParse(search.week).data,
      roomId: roomId.safeParse(search.roomId).data,
      teacherId: teacherId.safeParse(search.teacherId).data,
    };
  },
  component: SchedulingPage,
});

function SchedulingPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const week = weekStartOf(search.week ?? todayInTaipei());
  return (
    <>
      <PageHeader title="課程排課" />
      <div className="space-y-8">
        <ScheduleCalendar
          filters={{ ...search, week }}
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
            { header: "希望的教室", cell: (course) => course.preferredRoom?.code ?? "未指定" },
            { header: "時段數", cell: (course) => course.sessionCount },
          ]}
        />
      )}
      {creating && <CourseFormDialog onClose={() => setCreating(false)} />}
    </Section>
  );
}
