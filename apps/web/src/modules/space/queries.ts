import { queryOptions } from "@tanstack/react-query";
import type { RoomListQuery } from "@class/shared/space";
import { api, ApiError, unwrap } from "../../lib/api.ts";

export const floorsQuery = queryOptions({
  queryKey: ["space", "floors"],
  queryFn: async () => (await unwrap(api.space.floors.$get())).floors,
  staleTime: 60_000,
});

export const roomsQuery = (query: RoomListQuery) =>
  queryOptions({
    queryKey: ["space", "rooms", query],
    queryFn: async () => (await unwrap(api.space.rooms.$get({ query }))).rooms,
  });

/** 樓層顯示名稱：管理學院只寫樓層，其他建築加上建築名 */
export function floorLabel(f: { building: string; name: string }) {
  return f.building === "管理學院" ? f.name : `${f.building} ${f.name}`;
}

export const roomDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ["space", "rooms", "detail", id],
    queryFn: async () => (await unwrap(api.space.rooms[":id"].$get({ param: { id } }))).room,
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  });
