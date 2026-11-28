/** 樓層增刪改、平面圖、教室在平面圖上的位置（S4） */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  FLOOR_PLAN_LIMITS,
  type FloorDto,
  type FloorInput,
  type FloorPatchInput,
  type RoomDto,
  type RoomPlacement,
} from "@class/shared/space";
import type { Config } from "../../env.ts";
import { isUniqueViolation } from "../../core/db-errors.ts";
import { duplicate, invalidState, notFound, validationError } from "../../core/errors.ts";
import { deleteMedia, saveRequestBody } from "../../core/media.ts";
import type { Db } from "../../db/client.ts";
import { floors, rooms } from "../../db/schema/index.ts";
import { getActiveRoom, mediaByRoom, toFloorDto, toRoomDto } from "./rooms.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getFloor(db: Db, id: string) {
  if (!UUID.test(id)) throw notFound("樓層");
  const [f] = await db.select().from(floors).where(eq(floors.id, id));
  if (!f) throw notFound("樓層");
  return f;
}

async function withDuplicateLevel<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate("這棟建築已經有這個樓層");
    throw err;
  }
}

export async function createFloor(db: Db, input: FloorInput): Promise<FloorDto> {
  const row = await withDuplicateLevel(async () => {
    const [r] = await db.insert(floors).values(input).returning();
    return r;
  });
  if (!row) throw new Error("insert floor returned nothing");
  return toFloorDto(row);
}

export async function updateFloor(db: Db, id: string, patch: FloorPatchInput): Promise<FloorDto> {
  await getFloor(db, id);
  const row = await withDuplicateLevel(async () => {
    const [r] = await db.update(floors).set(patch).where(eq(floors.id, id)).returning();
    return r;
  });
  if (!row) throw notFound("樓層");
  return toFloorDto(row);
}

/** 還有啟用中教室的樓層不能刪；停用的教室樓層變成未指定（外鍵 on delete set null） */
export async function deleteFloor(db: Db, config: Config, id: string): Promise<void> {
  const floor = await getFloor(db, id);
  const [inUse] = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(eq(rooms.floorId, id), eq(rooms.isActive, true)))
    .limit(1);
  if (inUse) throw invalidState("這個樓層還有教室，請先把教室移到其他樓層或停用");
  await db.delete(floors).where(eq(floors.id, id));
  if (floor.planImagePath) await deleteMedia(config.mediaDir, floor.planImagePath);
}

const PLAN_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function savePlanImage(
  db: Db,
  config: Config,
  id: string,
  req: { contentType: string | undefined; body: ReadableStream<Uint8Array> | null },
  size: { width: number; height: number },
): Promise<FloorDto> {
  const floor = await getFloor(db, id);
  const type = (req.contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = FLOOR_PLAN_LIMITS.accept.includes(type) ? PLAN_EXT[type] : undefined;
  if (!ext) throw validationError("平面圖只接受 JPEG、PNG、WebP 圖片");

  const relPath = `floors/${floor.id}/${randomUUID()}.${ext}`;
  await saveRequestBody(config.mediaDir, relPath, req.body, FLOOR_PLAN_LIMITS.maxBytes);
  const [row] = await db
    .update(floors)
    .set({ planImagePath: relPath, planWidth: size.width, planHeight: size.height })
    .where(eq(floors.id, id))
    .returning();
  if (!row) {
    await deleteMedia(config.mediaDir, relPath);
    throw notFound("樓層");
  }
  if (floor.planImagePath) await deleteMedia(config.mediaDir, floor.planImagePath);
  return toFloorDto(row);
}

export async function setPlacement(
  db: Db,
  roomId: string,
  placement: RoomPlacement | null,
): Promise<RoomDto> {
  const room = await getActiveRoom(db, roomId);
  if (placement && !room.floorId) throw invalidState("教室還沒指定樓層，不能放到平面圖上");
  const [row] = await db
    .update(rooms)
    .set({
      planX: placement?.x ?? null,
      planY: placement?.y ?? null,
      planW: placement?.w ?? null,
      planH: placement?.h ?? null,
    })
    .where(eq(rooms.id, roomId))
    .returning();
  if (!row) throw notFound("教室");
  const media = (await mediaByRoom(db, [row.id])).get(row.id) ?? [];
  return toRoomDto(row, media);
}
