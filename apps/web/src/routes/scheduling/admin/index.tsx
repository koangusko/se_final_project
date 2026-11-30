import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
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
import { coursesQuery, teachersQuery } from "../../../modules/scheduling/queries.ts";
import { TeacherPicker } from "../../../modules/scheduling/TeacherPicker.tsx";

export const Route = createFileRoute("/scheduling/admin/")({
  beforeLoad: requireRole(["admin"]),
  component: SchedulingAdminPage,
});

function SchedulingAdminPage() {
  const courses = useQuery(coursesQuery());
  const teachers = useQuery(teachersQuery);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title="排課管理"
        actions={
          <ButtonLink to="/scheduling/admin/conflicts" variant="secondary">
            衝突清單
          </ButtonLink>
        }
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
    </>
  );
}
