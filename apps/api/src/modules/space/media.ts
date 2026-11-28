/** 教室媒體上傳、修改、刪除（S5） */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  MEDIA_LIMITS,
  MeshViewConfig,
  SplatViewConfig,
  type MediaKind,
  type MediaUploadQuery,
  type RoomMediaDto,
  type UpdateMediaInput,
} from "@class/shared/space";
import type { Config } from "../../env.ts";
import { notFound, validationError } from "../../core/errors.ts";
import { deleteMedia, saveRequestBody } from "../../core/media.ts";
import type { Db } from "../../db/client.ts";
import { roomMedia } from "../../db/schema/index.ts";
import { getActiveRoom, toMediaDto } from "./rooms.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IMAGE_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const KIND_LABEL: Record<MediaKind, string> = {
  photo: "照片",
  panorama: "全景圖",
  mesh: "3D 格局",
  splat: "3D 實景",
};

/** 檢查格式，回傳副檔名與要存的 mime type */
function checkFormat(
  kind: MediaKind,
  contentType: string | undefined,
  filename: string | undefined,
): { ext: string; mimeType: string } {
  const accept = MEDIA_LIMITS[kind].accept;
  if (kind === "photo" || kind === "panorama") {
    const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    const ext = accept.includes(type) ? IMAGE_EXT[type] : undefined;
    if (!ext) {
      const names = accept.map((a) => a.replace("image/", "").toUpperCase()).join("、");
      throw validationError(`${KIND_LABEL[kind]}只接受 ${names}`);
    }
    return { ext, mimeType: type };
  }
  // GLB / SPZ 沒有可靠的 content-type，看原始檔名的副檔名
  const want = accept[0] ?? "";
  const lower = (filename ?? "").toLowerCase();
  if (!lower.endsWith(want) || lower.length <= want.length) {
    throw validationError(`${KIND_LABEL[kind]}只接受 ${want} 檔案`);
  }
  return {
    ext: want.slice(1),
    mimeType: kind === "mesh" ? "model/gltf-binary" : "application/octet-stream",
  };
}

export async function uploadRoomMedia(
  db: Db,
  config: Config,
  roomId: string,
  query: MediaUploadQuery,
  req: { contentType: string | undefined; body: ReadableStream<Uint8Array> | null },
): Promise<RoomMediaDto> {
  const room = await getActiveRoom(db, roomId);
  const { ext, mimeType } = checkFormat(query.kind, req.contentType, query.filename);
  const relPath = `rooms/${room.id}/${randomUUID()}.${ext}`;
  const sizeBytes = await saveRequestBody(
    config.mediaDir,
    relPath,
    req.body,
    MEDIA_LIMITS[query.kind].maxBytes,
  );

  try {
    // sortOrder 是整間教室共用的序號，新的排最後
    const [row] = await db
      .insert(roomMedia)
      .values({
        roomId: room.id,
        kind: query.kind,
        path: relPath,
        mimeType,
        sizeBytes,
        caption: query.caption ?? "",
        viewConfig:
          query.kind === "mesh"
            ? MeshViewConfig.parse({})
            : query.kind === "splat"
              ? SplatViewConfig.parse({})
              : null,
        sortOrder: sql`(select coalesce(max(${roomMedia.sortOrder}) + 1, 0) from ${roomMedia} where ${roomMedia.roomId} = ${room.id})`,
      })
      .returning();
    if (!row) throw new Error("insert media returned nothing");
    return toMediaDto(row);
  } catch (err) {
    await deleteMedia(config.mediaDir, relPath);
    throw err;
  }
}

async function getMedia(db: Db, id: string) {
  if (!UUID.test(id)) throw notFound("媒體");
  const [m] = await db.select().from(roomMedia).where(eq(roomMedia.id, id));
  if (!m) throw notFound("媒體");
  return m;
}

export async function updateRoomMedia(
  db: Db,
  id: string,
  input: UpdateMediaInput,
): Promise<RoomMediaDto> {
  const current = await getMedia(db, id);
  if (input.viewConfig && current.kind !== "splat") {
    throw validationError("只有 3D 實景（SPZ）可以設定 viewConfig", {
      viewConfig: "只有 3D 實景可以設定",
    });
  }
  if (input.meshConfig && current.kind !== "mesh") {
    throw validationError("只有 3D 格局（GLB）可以設定 meshConfig", {
      meshConfig: "只有 3D 格局可以設定",
    });
  }
  const config = input.viewConfig ?? input.meshConfig;
  const [row] = await db
    .update(roomMedia)
    .set({
      ...(input.caption !== undefined ? { caption: input.caption } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(config ? { viewConfig: config } : {}),
    })
    .where(eq(roomMedia.id, id))
    .returning();
  if (!row) throw notFound("媒體");
  return toMediaDto(row);
}

/** 刪資料列；沒有其他資料列共用同一個檔案時才刪檔案（示範檔可能被多間教室共用） */
export async function deleteRoomMedia(db: Db, config: Config, id: string): Promise<void> {
  const current = await getMedia(db, id);
  const remaining = await db.transaction(async (tx) => {
    await tx.delete(roomMedia).where(eq(roomMedia.id, id));
    const [r] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(roomMedia)
      .where(eq(roomMedia.path, current.path));
    return r?.n ?? 0;
  });
  if (remaining === 0) await deleteMedia(config.mediaDir, current.path);
}
