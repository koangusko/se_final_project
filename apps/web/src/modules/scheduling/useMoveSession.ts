import { useMutation, useQueryClient } from "@tanstack/react-query";
import { can, type Actor } from "@class/shared/permissions";
import { addDays, taipeiParts } from "@class/shared/time";
import { api, unwrap } from "../../lib/api.ts";
import { calendarQuery, conflictsQuery, schedulingKey, type CalendarFilters } from "./queries.ts";

type Move = { id: string; start: Date; end: Date; filters: CalendarFilters };
type MoveReport = { warning?: string; conflictError?: unknown };

export function useMoveSession(me: Actor) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, start, end, filters }: Move): Promise<MoveReport> => {
      const { date, time: startTime } = taipeiParts(start);
      await unwrap(
        api.scheduling.sessions[":id"].$patch({
          param: { id },
          json: { date, startTime, endTime: taipeiParts(end).time },
        }),
      );
      if (!can(me, "course.viewConflicts")) return {};
      try {
        const conflicts = await qc.fetchQuery(
          conflictsQuery({ from: filters.week, to: addDays(filters.week, 7) }),
        );
        const labels = new Set<string>();
        for (const { a, b } of conflicts) {
          if (a.type === "course" && a.id === id) labels.add(b.label);
          if (b.type === "course" && b.id === id) labels.add(a.label);
        }
        return labels.size > 0 ? { warning: `已移動，但與 ${[...labels].join("、")} 衝突` } : {};
      } catch (conflictError) {
        return { conflictError };
      }
    },
    onMutate: async ({ id, start, end, filters }) => {
      const { queryKey } = calendarQuery(filters);
      await qc.cancelQueries({ queryKey });
      const previous = qc.getQueryData(calendarQuery(filters).queryKey);
      qc.setQueryData(queryKey, (sessions) =>
        sessions?.map((session) =>
          session.id === id
            ? Object.assign({}, session, {
                startsAt: start.toISOString(),
                endsAt: end.toISOString(),
              })
            : session,
        ),
      );
      return { queryKey, previous };
    },
    onError: (_error, _move, context) => {
      if (context) qc.setQueryData(context.queryKey, context.previous);
    },
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: schedulingKey });
    },
  });
}
