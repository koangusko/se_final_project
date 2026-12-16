import { useDeferredValue, useState } from "react";
import { teacherLabel, weeklyLabel, type CourseDto } from "@class/shared/scheduling";
import { weekdayLabel } from "@class/shared/time";
import { Field, Input, Select } from "../../components/ui/index.ts";

/** 課程清單的查詢：關鍵字（課名、課號、教師、系所、教室、上課時間）與每週上課的星期 */
export function useCourseSearch(courses: CourseDto[] | undefined) {
  const [keyword, setKeyword] = useState("");
  const [weekday, setWeekday] = useState("");
  const deferred = useDeferredValue(keyword);
  const words = deferred.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0 || weekday !== "";
  const filtered =
    courses && searching
      ? courses.filter((course) => {
          if (weekday && !course.weekly.some((p) => p.weekday === Number(weekday))) return false;
          const text = [
            course.name,
            course.code,
            teacherLabel(course),
            course.unitName,
            course.preferredRoom?.code,
            course.preferredRoom?.name,
            ...course.weekly.map(weeklyLabel),
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return words.every((word) => text.includes(word));
        })
      : courses;
  const input = (
    <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2 sm:grid-cols-[minmax(0,1fr)_9rem]">
      <Field label="搜尋課程">
        {(props) => (
          <Input
            {...props}
            type="search"
            placeholder="課名、課號、教師、教室或時間"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        )}
      </Field>
      <Field label="每週上課">
        {(props) => (
          <Select {...props} value={weekday} onChange={(event) => setWeekday(event.target.value)}>
            <option value="">不限</option>
            {[1, 2, 3, 4, 5, 6, 7].map((day) => (
              <option key={day} value={day}>
                週{weekdayLabel(day)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
  return { filtered, input, searching };
}

/** 每週固定上課時間，一行一個；沒有時顯示「不固定」 */
export function WeeklyText({ course }: { course: CourseDto }) {
  if (course.weekly.length === 0) {
    return <span className="text-ink-muted">{course.sessionCount > 0 ? "不固定" : "還沒排"}</span>;
  }
  return (
    <span className="flex flex-col">
      {course.weekly.map((p) => (
        <span key={`${p.weekday}-${p.startTime}-${p.room?.id}`} className="whitespace-nowrap">
          {weeklyLabel(p)}
        </span>
      ))}
    </span>
  );
}
