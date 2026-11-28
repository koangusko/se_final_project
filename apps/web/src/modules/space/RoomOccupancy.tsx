/** 教室詳細頁的本週占用（S9）：已登入且核准才看得到，課程與預約都不能拖拉 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { addDays, todayInTaipei, weekStartOf, type DateStr } from "@class/shared/time";
import { ButtonLink, ErrorBlock, LoadingBlock } from "../../components/ui/index.ts";
import { WeekGrid, WeekNav, type WeekGridEvent } from "../../components/week-grid/index.ts";
import { api, unwrap } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.ts";

const occupancyQuery = (roomId: string, week: DateStr) =>
  queryOptions({
    queryKey: ["space", "occupancy", roomId, week],
    queryFn: async () =>
      (await unwrap(api.occupancy.$get({ query: { roomId, from: week, to: addDays(week, 7) } })))
        .occupancy,
  });

export function RoomOccupancy({ roomId }: { roomId: string }) {
  const me = useMe();
  const location = useLocation();

  if (!me || me.status !== "approved") {
    return (
      <div className="rounded-card border border-dashed border-line-strong px-4 py-6 text-center">
        <p className="text-sm text-ink-muted">
          {me ? "帳號通過審核後可查看借用狀況。" : "登入後可查看借用狀況。"}
        </p>
        {!me && (
          <div className="mt-3">
            <ButtonLink to="/login" search={{ redirect: location.href }} variant="secondary">
              登入
            </ButtonLink>
          </div>
        )}
      </div>
    );
  }
  return <OccupancyWeek roomId={roomId} />;
}

function OccupancyWeek({ roomId }: { roomId: string }) {
  const [week, setWeek] = useState(() => weekStartOf(todayInTaipei()));
  const occupancy = useQuery({ ...occupancyQuery(roomId, week), placeholderData: (p) => p });

  const events: WeekGridEvent[] = (occupancy.data ?? []).map((o) => ({
    id: `${o.source}:${o.refId}`,
    start: new Date(o.startsAt),
    end: new Date(o.endsAt),
    title: o.label,
    tone: o.source === "course" ? "course" : "booking",
  }));

  return (
    <div className="space-y-3">
      <WeekNav weekStart={week} onChange={setWeek} />
      <div className="flex flex-wrap gap-3 text-xs text-ink-muted">
        <span className="flex items-center gap-1">
          <span className="size-3 rounded-sm border border-event-course bg-event-course/12" />
          課程
        </span>
        <span className="flex items-center gap-1">
          <span className="size-3 rounded-sm border border-event-booking bg-event-booking/12" />
          已核准的預約
        </span>
      </div>
      {occupancy.isPending ? (
        <LoadingBlock />
      ) : occupancy.isError ? (
        <ErrorBlock error={occupancy.error} onRetry={() => void occupancy.refetch()} />
      ) : (
        <WeekGrid weekStart={week} events={events} />
      )}
    </div>
  );
}
