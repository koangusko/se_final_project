import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { UserRef } from "@class/shared/core";
import type { CourseDto } from "@class/shared/scheduling";
import { InlineError, Select } from "../../components/ui/index.ts";
import { api, unwrap } from "../../lib/api.ts";
import { schedulingKey } from "./queries.ts";

export function TeacherPicker({ course, teachers }: { course: CourseDto; teachers: UserRef[] }) {
  const qc = useQueryClient();
  const assign = useMutation({
    mutationFn: (teacherId: string | null) =>
      unwrap(
        api.scheduling.courses[":id"].teacher.$put({
          param: { id: course.id },
          json: { teacherId },
        }),
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: schedulingKey });
    },
  });
  const teacher = course.teacher;
  const current = assign.isPending ? assign.variables : teacher?.id;
  return (
    <div className="space-y-1">
      <Select
        aria-label={`${course.name}的授課教師`}
        value={current ?? ""}
        disabled={assign.isPending}
        onChange={(event) => assign.mutate(event.target.value || null)}
      >
        <option value="">
          {course.teacherName ? `未指派（匯入：${course.teacherName}）` : "未指派"}
        </option>
        {teacher && !teachers.some((option) => option.id === teacher.id) && (
          <option value={teacher.id} disabled>
            {teacher.name}
          </option>
        )}
        {teachers.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </Select>
      <InlineError error={assign.error} />
    </div>
  );
}
