/** 教室、樓層的查詢與 DTO 轉換 */
import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import {
  MeshViewConfig,
  SplatViewConfig,
  type FloorDto,
  type RoomDetailDto,
  type RoomDto,
  type RoomInput,
  type RoomListQuery,
  type RoomMediaDto,
  type RoomPatchInput,
} from "@class/shared/space";
import type { Db } from "../../db/client.ts";
import { floors, roomMedia, rooms } from "../../db/schema/index.ts";
import { isUniqueViolation } from "../../core/db-errors.ts";
import { AppError, notFound, validationError } from "../../core/errors.ts";
import { mediaUrl } from "../../core/media.ts";
import { mainBuildingFirst } from "../../core/ordering.ts";

type FloorRow = typeof floors.$inferSelect;
type RoomRow = typeof rooms.$inferSelect;
type MediaRow = typeof roomMedia.$inferSelect;

export function toFloorDto(f: FloorRow): FloorDto {
  return {
    id: f.id,
    building: f.building,
    level: f.level,
    name: f.name,
    planImageUrl: f.planImagePath ? mediaUrl(f.planImagePath) : null,
    planWidth: f.planWidth,
    planHeight: f.planHeight,
  };
}

export async function listFloors(db: Db): Promise<FloorDto[]> {
  const rows = await db
    .select()
    .from(floors)
    .orderBy(mainBuildingFirst(floors.building), asc(floors.building), asc(floors.level));
  return rows.map(toFloorDto);
}

export function toMediaDto(m: MediaRow): RoomMediaDto {
  return {
    id: m.id,
    roomId: m.roomId,
    kind: m.kind,
    url: mediaUrl(m.path),
    mimeType: m.mimeType,
    sizeBytes: m.sizeBytes,
    caption: m.caption,
    sortOrder: m.sortOrder,
    viewConfig: m.kind === "splat" ? (SplatViewConfig.safeParse(m.viewConfig).data ?? null) : null,
    meshConfig: m.kind === "mesh" ? (MeshViewConfig.safeParse(m.viewConfig).data ?? null) : null,
  };
}

/** media 需要已依 sortOrder 排好 */
export function toRoomDto(r: RoomRow, media: MediaRow[]): RoomDto {
  const cover = media.find((m) => m.kind === "photo") ?? media.find((m) => m.kind === "panorama");
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    floorId: r.floorId,
    type: r.type,
    capacity: r.capacity,
    equipment: r.equipment,
    description: r.description,
    isBookable: r.isBookable,
    managingUnit: r.managingUnit,
    hourlyFee: r.hourlyFee,
    placement:
      r.planX !== null && r.planY !== null && r.planW !== null && r.planH !== null
        ? { x: r.planX, y: r.planY, w: r.planW, h: r.planH }
        : null,
    coverUrl: cover ? mediaUrl(cover.path) : null,
    hasPanorama: media.some((m) => m.kind === "panorama"),
    hasMesh: media.some((m) => m.kind === "mesh"),
    hasSplat: media.some((m) => m.kind === "splat"),
    mediaCount: media.length,
  };
}

/** 取得多間教室的媒體，依 sortOrder 排序後依教室分組 */
export async function mediaByRoom(db: Db, roomIds: string[]): Promise<Map<string, MediaRow[]>> {
  const map = new Map<string, MediaRow[]>();
  if (roomIds.length === 0) return map;
  const rows = await db
    .select()
    .from(roomMedia)
    .where(inArray(roomMedia.roomId, roomIds))
    .orderBy(asc(roomMedia.sortOrder), asc(roomMedia.createdAt));
  for (const m of rows) {
    const list = map.get(m.roomId);
    if (list) list.push(m);
    else map.set(m.roomId, [m]);
  }
  return map;
}

/** LIKE 的 % _ \ 當一般字元 */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

export async function listRooms(db: Db, query: RoomListQuery): Promise<RoomDto[]> {
  const conds: (SQL | undefined)[] = [eq(rooms.isActive, true)];
  if (query.floorId) conds.push(eq(rooms.floorId, query.floorId));
  if (query.type) conds.push(eq(rooms.type, query.type));
  if (query.bookable) conds.push(eq(rooms.isBookable, query.bookable === "1"));
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    conds.push(
      or(
        ilike(rooms.code, pattern),
        ilike(rooms.name, pattern),
        sql`array_to_string(${rooms.equipment}, ' ') ilike ${pattern}`,
      ),
    );
  }
  const rows = await db
    .select({ room: rooms })
    .from(rooms)
    .leftJoin(floors, eq(rooms.floorId, floors.id))
    .where(and(...conds))
    .orderBy(
      mainBuildingFirst(floors.building),
      asc(floors.building),
      asc(floors.level),
      asc(rooms.code),
    );
  const media = await mediaByRoom(
    db,
    rows.map((r) => r.room.id),
  );
  return rows.map(({ room }) => toRoomDto(room, media.get(room.id) ?? []));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 取得啟用中的教室，找不到（含停用、格式不對的 id）丟 404 */
export async function getActiveRoom(db: Db, id: string): Promise<RoomRow> {
  if (!UUID.test(id)) throw notFound("教室");
  const [room] = await db
    .select()
    .from(rooms)
    .where(and(eq(rooms.id, id), eq(rooms.isActive, true)));
  if (!room) throw notFound("教室");
  return room;
}

export async function getRoomDetail(db: Db, id: string): Promise<RoomDetailDto> {
  const room = await getActiveRoom(db, id);
  const media = (await mediaByRoom(db, [room.id])).get(room.id) ?? [];
  return { ...toRoomDto(room, media), media: media.map(toMediaDto) };
}

async function assertFloorExists(db: Db, floorId: string | null | undefined) {
  if (!floorId) return;
  const [f] = await db.select({ id: floors.id }).from(floors).where(eq(floors.id, floorId));
  if (!f) throw validationError("找不到這個樓層", { floorId: "找不到這個樓層" });
}

/** 代碼的唯一約束（停用的教室仍占用代碼）轉成 409 DUPLICATE，details 帶欄位方便前端標在欄位上 */
async function withDuplicateCode<T>(code: string | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isUniqueViolation(err)) {
      const message = `代碼 ${code ?? ""} 已經有教室使用（包含已停用的教室）`;
      throw new AppError(409, "DUPLICATE", message, { code: message });
    }
    throw err;
  }
}

export async function createRoom(db: Db, input: RoomInput): Promise<RoomDto> {
  await assertFloorExists(db, input.floorId);
  const row = await withDuplicateCode(input.code, async () => {
    const [r] = await db.insert(rooms).values(input).returning();
    return r;
  });
  if (!row) throw new Error("insert room returned nothing");
  return toRoomDto(row, []);
}

export async function updateRoom(db: Db, id: string, patch: RoomPatchInput): Promise<RoomDto> {
  const current = await getActiveRoom(db, id);
  await assertFloorExists(db, patch.floorId);
  const movedFloor = patch.floorId !== undefined && patch.floorId !== current.floorId;
  const row = await withDuplicateCode(patch.code, async () => {
    const [r] = await db
      .update(rooms)
      .set({
        ...patch,
        // 換樓層時清掉在舊平面圖上的位置
        ...(movedFloor ? { planX: null, planY: null, planW: null, planH: null } : {}),
      })
      .where(eq(rooms.id, id))
      .returning();
    return r;
  });
  if (!row) throw notFound("教室");
  const media = (await mediaByRoom(db, [row.id])).get(row.id) ?? [];
  return toRoomDto(row, media);
}

/** 軟刪除：預約與課程紀錄仍然關聯得到 */
export async function deactivateRoom(db: Db, id: string): Promise<void> {
  await getActiveRoom(db, id);
  await db.update(rooms).set({ isActive: false }).where(eq(rooms.id, id));
}
