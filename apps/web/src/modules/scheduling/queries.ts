import { queryOptions } from "@tanstack/react-query";
import { CalendarQuery } from "@class/shared/scheduling";
import { addDays } from "@class/shared/time";
import { api, unwrap } from "../../lib/api.ts";

export const schedulingKey = ["scheduling"] as const;

export const coursesQuery = (mine = false) =>
  queryOptions({
    queryKey: [...schedulingKey, "courses", mine],
    queryFn: async () =>
      (await unwrap(api.scheduling.courses.$get({ query: mine ? { mine: "1" } : {} }))).courses,
  });

export const courseQuery = (id: string) =>
  queryOptions({
    queryKey: [...schedulingKey, "course", id],
    queryFn: () => unwrap(api.scheduling.courses[":id"].$get({ param: { id } })),
  });

export const bookableRoomsQuery = queryOptions({
  queryKey: [...schedulingKey, "rooms"],
  queryFn: async () => (await unwrap(api.rooms.$get({ query: { bookable: "1" } }))).rooms,
});

export const activeRoomsQuery = queryOptions({
  queryKey: [...schedulingKey, "active-rooms"],
  queryFn: async () => (await unwrap(api.rooms.$get({ query: {} }))).rooms,
});

/** date 所在（或下一個）學期的行事曆；沒有登錄時是 null */
export const semesterQuery = (date: string) =>
  queryOptions({
    queryKey: [...schedulingKey, "semester", date],
    queryFn: async () => (await unwrap(api.scheduling.semester.$get({ query: { date } }))).semester,
    staleTime: Infinity,
  });

export const teachersQuery = queryOptions({
  queryKey: [...schedulingKey, "teachers"],
  queryFn: async () => (await unwrap(api.scheduling.teachers.$get())).teachers,
});

export const conflictsQuery = (range: { from?: string; to?: string } = {}) =>
  queryOptions({
    queryKey: [...schedulingKey, "conflicts", range],
    queryFn: async () => (await unwrap(api.scheduling.conflicts.$get({ query: range }))).conflicts,
  });

export type CalendarFilters = {
  week: string;
  roomId?: string | undefined;
  teacherId?: string | undefined;
  teacherName?: string | undefined;
};

/** 週曆的頁籤：教室週曆（預設）或全院總覽 */
export type CalendarTab = "week" | "overview";

export type CalendarSearch = Partial<CalendarFilters> & {
  tab?: "overview" | undefined;
};

export function parseCalendarSearch(search: Record<string, unknown>): CalendarSearch {
  const { week, roomId, teacherId, teacherName } = CalendarQuery.shape;
  return {
    week: week.optional().safeParse(search.week).data,
    roomId: roomId.safeParse(search.roomId).data,
    teacherId: teacherId.safeParse(search.teacherId).data,
    teacherName: teacherName.safeParse(search.teacherName).data,
    tab: search.tab === "overview" ? "overview" : undefined,
  };
}

/** 只留有值的篩選條件（queryKey 與網址都不要出現 undefined 的欄位） */
export function compactFilters(filters: CalendarFilters): CalendarFilters {
  return {
    week: filters.week,
    ...(filters.roomId ? { roomId: filters.roomId } : {}),
    ...(filters.teacherId ? { teacherId: filters.teacherId } : {}),
    ...(filters.teacherName ? { teacherName: filters.teacherName } : {}),
  };
}

export const calendarQuery = (filters: CalendarFilters) =>
  queryOptions({
    queryKey: [...schedulingKey, "calendar", filters],
    queryFn: async () => (await unwrap(api.scheduling.calendar.$get({ query: filters }))).sessions,
  });

export const bookingOverlayQuery = (week: string, roomId: string | undefined) =>
  queryOptions({
    queryKey: [...schedulingKey, "booking-overlay", week, roomId ?? null],
    queryFn: async () => {
      const { occupancy } = await unwrap(
        api.occupancy.$get({
          query: { from: week, to: addDays(week, 7), ...(roomId ? { roomId } : {}) },
        }),
      );
      return occupancy.filter((entry) => entry.source === "booking");
    },
  });
