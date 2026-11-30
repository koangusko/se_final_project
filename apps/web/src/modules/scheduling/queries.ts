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
};

export function parseCalendarSearch(search: Record<string, unknown>): Partial<CalendarFilters> {
  const { week, roomId, teacherId } = CalendarQuery.shape;
  return {
    week: week.optional().safeParse(search.week).data,
    roomId: roomId.safeParse(search.roomId).data,
    teacherId: teacherId.safeParse(search.teacherId).data,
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
