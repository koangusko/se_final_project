import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { can } from "@class/shared/permissions";
import { ModulePlaceholder } from "../../components/ModulePlaceholder.tsx";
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
import { coursesQuery } from "../../modules/scheduling/queries.ts";

export const Route = createFileRoute("/scheduling/")({
  beforeLoad: requireApproved,
  component: SchedulingPage,
});

function SchedulingPage() {
  const { me } = Route.useRouteContext();
  if (!can(me, "course.create")) {
    return <ModulePlaceholder title="課程排課" task="docs/modules/scheduling.md" />;
  }
  return (
    <>
      <PageHeader title="課程排課" />
      <CourseList mine={me.role === "teacher"} />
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
