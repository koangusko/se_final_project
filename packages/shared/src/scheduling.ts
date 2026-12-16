/** 課程排課的共用契約。擁有者：課程排課模組。 */
import { z } from "zod";
import type { UserRef } from "./core.ts";
import type { RoomRef } from "./space.ts";
import {
  addDays,
  DateStrSchema,
  TimeStrSchema,
  timeToMinutes,
  weekdayLabel,
  weekStartOf,
  type DateStr,
} from "./time.ts";

/**
 * PATCH /courses/:id：只送要改的欄位。
 * 不能用 CourseInput.partial()：Zod 4 的 partial 仍會套用 default，沒送的欄位會被清空。
 */
export const UpdateCourseInput = z.object({
  code: z.string().trim().max(20).nullable().optional(),
  name: z.string().trim().min(1, "請填課程名稱").max(100).optional(),
  /** 教師只能送自己的 id（或不送）；管理員可以改 */
  teacherId: z.uuid().nullable().optional(),
  preferredRoomId: z.uuid().nullable().optional(),
  description: z.string().max(2000).optional(),
});
export type UpdateCourseInput = z.infer<typeof UpdateCourseInput>;

export const CourseListQuery = z.object({
  /** "1"：只回自己教的課 */
  mine: z.literal("1").optional(),
});

export const AssignTeacherInput = z.object({ teacherId: z.uuid().nullable() });
export type AssignTeacherInput = z.infer<typeof AssignTeacherInput>;

const timeRange = (v: { startTime: string; endTime: string }) =>
  timeToMinutes(v.endTime) > timeToMinutes(v.startTime);

export const SCHEDULE_STEP_MINUTES = 10;
export const SCHEDULE_START_TIME = "07:00";
export const SCHEDULE_END_TIME = "22:00";

const withinScheduleHours = (v: { startTime: string; endTime: string }) =>
  v.startTime >= SCHEDULE_START_TIME && v.endTime <= SCHEDULE_END_TIME;
const hoursMessage = {
  message: `時段必須介於 ${SCHEDULE_START_TIME} 和 ${SCHEDULE_END_TIME} 之間`,
  path: ["startTime"],
};

const onStep = (v: { startTime: string; endTime: string }) =>
  timeToMinutes(v.startTime) % SCHEDULE_STEP_MINUTES === 0 &&
  timeToMinutes(v.endTime) % SCHEDULE_STEP_MINUTES === 0;
const stepMessage = {
  message: `時間要以 ${SCHEDULE_STEP_MINUTES} 分鐘為單位`,
  path: ["startTime"],
};

/** 每週固定上課的一個時段（weekday：1 = 週一 ... 7 = 週日） */
export const WeeklySlotInput = z
  .object({
    weekday: z.int().min(1, "請選星期").max(7),
    startTime: TimeStrSchema,
    endTime: TimeStrSchema,
    /** null 表示還沒排教室；省略時用課程的偏好教室 */
    roomId: z.uuid().nullable().optional(),
  })
  .refine(timeRange, { message: "結束時間要晚於開始時間", path: ["endTime"] })
  .refine(withinScheduleHours, hoursMessage)
  .refine(onStep, stepMessage);
export type WeeklySlotInput = z.infer<typeof WeeklySlotInput>;

export const CourseInput = z.object({
  code: z.string().trim().max(20).nullable().default(null),
  name: z.string().trim().min(1, "請填課程名稱").max(100),
  /** 只有管理員能指定；教師建立時後端一律設成自己 */
  teacherId: z.uuid().nullable().optional(),
  preferredRoomId: z.uuid().nullable().default(null),
  description: z.string().max(2000).default(""),
  /** 建立時一起排的每週固定時段：從今天（或學期開始日）起到學期結束每週一次，跳過停課日 */
  weekly: z.array(WeeklySlotInput).max(7).default([]),
});
export type CourseInput = z.infer<typeof CourseInput>;

export const CreateSessionsInput = z
  .object({
    date: z.iso.date(),
    startTime: TimeStrSchema,
    endTime: TimeStrSchema,
    /** null 表示還沒排教室；省略時用課程的偏好教室 */
    roomId: z.uuid().nullable().optional(),
    /** 從 date 起每週同一時間重複幾次（含第一次） */
    repeatWeeks: z.int().min(1).max(18).default(1),
    /** true：從 date 起每週一次到學期結束（跳過停課日），忽略 repeatWeeks */
    wholeSemester: z.boolean().default(false),
    note: z.string().trim().max(200).optional(),
  })
  .refine(timeRange, { message: "結束時間要晚於開始時間", path: ["endTime"] })
  .refine(withinScheduleHours, hoursMessage)
  .refine(onStep, stepMessage);
export type CreateSessionsInput = z.infer<typeof CreateSessionsInput>;

/** 改時間（拖拉）或改教室 */
export const UpdateSessionInput = z
  .object({
    date: z.iso.date(),
    startTime: TimeStrSchema,
    endTime: TimeStrSchema,
    roomId: z.uuid().nullable().optional(),
    note: z.string().trim().max(200).optional(),
  })
  .refine(timeRange, { message: "結束時間要晚於開始時間", path: ["endTime"] })
  .refine(withinScheduleHours, hoursMessage)
  .refine(onStep, stepMessage);
export type UpdateSessionInput = z.infer<typeof UpdateSessionInput>;

export const CalendarQuery = z.object({
  /** 該週週一（不是週一時後端會換成那週的週一） */
  week: DateStrSchema,
  roomId: z.uuid().optional(),
  teacherId: z.uuid().optional(),
  /** 匯入課程的教師姓名（還沒有帳號的教師用這個篩選；合授課符合其中一位就算） */
  teacherName: z.string().trim().min(1).max(100).optional(),
});

/** 衝突清單的範圍：from 含、to 不含。省略時預設今天起 8 週 */
export const ConflictQuery = z
  .object({ from: DateStrSchema.optional(), to: DateStrSchema.optional() })
  .refine((v) => !v.from || !v.to || v.from < v.to, {
    message: "結束日期要晚於開始日期",
    path: ["to"],
  });
export const CONFLICT_DEFAULT_WEEKS = 8;

export const SESSION_STATUSES = ["scheduled", "cancelled"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface CourseDto {
  id: string;
  code: string | null;
  name: string;
  teacher: UserRef | null;
  /** 匯入課程的教師姓名；teacher 為 null 時顯示這個 */
  teacherName: string | null;
  /** 開課系所（匯入課程才有） */
  unitName: string | null;
  source: "manual" | "incnu";
  preferredRoom: RoomRef | null;
  description: string;
  sessionCount: number;
  /** 每週固定的上課時間（同一星期、時間、教室出現兩次以上才算），依星期與時間排序 */
  weekly: WeeklyPattern[];
}

export interface WeeklyPattern {
  weekday: number;
  startTime: string;
  endTime: string;
  room: RoomRef | null;
  /** 這個固定時段一共幾次 */
  count: number;
}

/** 例：週二 13:10–15:00 管228 */
export function weeklyLabel(p: Omit<WeeklyPattern, "count">): string {
  return `週${weekdayLabel(p.weekday)} ${p.startTime}–${p.endTime}${p.room ? ` ${p.room.code}` : ""}`;
}

/** 顯示用的教師名稱：有帳號用帳號名稱，否則用匯入的姓名 */
export function teacherLabel(x: { teacher: UserRef | null; teacherName: string | null }): string {
  return x.teacher?.name ?? x.teacherName ?? "未指派";
}

export interface SessionDto {
  id: string;
  courseId: string;
  courseCode: string | null;
  courseName: string;
  teacher: UserRef | null;
  teacherName: string | null;
  room: RoomRef | null;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  note: string | null;
}

export const CONFLICT_KINDS = ["room_course", "room_booking", "teacher"] as const;
export type ConflictKind = (typeof CONFLICT_KINDS)[number];

export const CONFLICT_KIND_LABELS: Record<ConflictKind, string> = {
  room_course: "同教室課程重疊",
  room_booking: "課程與已核准預約重疊",
  teacher: "同一位教師時間重疊",
};

export interface ConflictSide {
  type: "course" | "booking";
  /** course 時是 session id，booking 時是 booking id */
  id: string;
  label: string;
  startsAt: string;
  endsAt: string;
}

export interface ConflictDto {
  kind: ConflictKind;
  a: ConflictSide;
  b: ConflictSide;
  room: RoomRef | null;
  teacher: UserRef | null;
}

/** 學期行事曆：上課起訖日與停課日 */
export const SemesterCalendar = z.object({
  semester: z.string(),
  classStart: DateStrSchema,
  classEnd: DateStrSchema,
  holidays: z.array(z.object({ date: DateStrSchema, name: z.string() })),
});
export type SemesterCalendar = z.infer<typeof SemesterCalendar>;

/** 從 from 起（含，早於開學日時從開學日起）到學期結束，每週 weekday 的上課日期，跳過停課日 */
export function semesterDates(
  calendar: SemesterCalendar,
  weekday: number,
  from: DateStr = calendar.classStart,
): DateStr[] {
  const start = from > calendar.classStart ? from : calendar.classStart;
  const holidays = new Set(calendar.holidays.map((h) => h.date));
  const out: DateStr[] = [];
  for (
    let d = addDays(weekStartOf(start), weekday - 1);
    d <= calendar.classEnd;
    d = addDays(d, 7)
  ) {
    if (d >= start && !holidays.has(d)) out.push(d);
  }
  return out;
}
