/**
 * 把 seed-data/media 的平面圖、教室位置、教室照片寫進資料庫，檔案複製到 MEDIA_DIR/seed/。
 * 只補空的：已經有平面圖的樓層、已經有位置或照片的教室都不會被改動，所以可以重複執行。
 */
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../../db/client.ts";
import { floors, roomMedia, rooms } from "../../db/schema/index.ts";

export const SEED_MEDIA_DIR = path.join(import.meta.dirname, "../seed-data/media");

const Manifest = z.object({
  floors: z.array(
    z.object({
      building: z.string(),
      level: z.int(),
      file: z.string(),
      width: z.int(),
      height: z.int(),
    }),
  ),
  /** 教室在平面圖上的位置（圖片像素） */
  positions: z.array(
    z.object({ room: z.string(), x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  ),
  photos: z.array(z.object({ room: z.string(), file: z.string(), caption: z.string() })),
});

export async function readManifest() {
  return Manifest.parse(
    JSON.parse(await readFile(path.join(SEED_MEDIA_DIR, "manifest.json"), "utf8")),
  );
}

/** 存在資料庫裡的路徑（相對於 MEDIA_DIR） */
const seedPath = (file: string) => `seed/${file}`;

export async function importSeedMedia(db: Db, mediaDir: string) {
  const manifest = await readManifest();

  for (const { file } of [...manifest.floors, ...manifest.photos]) {
    const dest = path.join(mediaDir, seedPath(file));
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(path.join(SEED_MEDIA_DIR, file), dest);
  }

  const count = { floors: 0, positions: 0, photos: 0 };
  await db.transaction(async (tx) => {
    for (const f of manifest.floors) {
      const updated = await tx
        .update(floors)
        .set({ planImagePath: seedPath(f.file), planWidth: f.width, planHeight: f.height })
        .where(
          and(
            eq(floors.building, f.building),
            eq(floors.level, f.level),
            isNull(floors.planImagePath),
          ),
        )
        .returning({ id: floors.id });
      count.floors += updated.length;
    }

    // 位置是照這批平面圖量的，樓層換成別的圖時不能套用
    const seedFloors = tx
      .select({ id: floors.id })
      .from(floors)
      .where(
        inArray(
          floors.planImagePath,
          manifest.floors.map((f) => seedPath(f.file)),
        ),
      );
    for (const p of manifest.positions) {
      const updated = await tx
        .update(rooms)
        .set({ planX: p.x, planY: p.y, planW: p.w, planH: p.h })
        .where(and(eq(rooms.code, p.room), isNull(rooms.planX), inArray(rooms.floorId, seedFloors)))
        .returning({ id: rooms.id });
      count.positions += updated.length;
    }

    const roomIds = new Map(
      (await tx.select({ id: rooms.id, code: rooms.code }).from(rooms)).map((r) => [r.code, r.id]),
    );
    const withPhotos = new Set(
      (
        await tx
          .select({ roomId: roomMedia.roomId })
          .from(roomMedia)
          .where(eq(roomMedia.kind, "photo"))
      ).map((m) => m.roomId),
    );
    const rows: (typeof roomMedia.$inferInsert)[] = [];
    for (const [i, p] of manifest.photos.entries()) {
      const roomId = roomIds.get(p.room);
      if (!roomId || withPhotos.has(roomId)) continue;
      const { size } = await stat(path.join(SEED_MEDIA_DIR, p.file));
      rows.push({
        roomId,
        kind: "photo",
        path: seedPath(p.file),
        mimeType: "image/jpeg",
        sizeBytes: size,
        caption: p.caption,
        sortOrder: i,
      });
    }
    if (rows.length > 0) await tx.insert(roomMedia).values(rows);
    count.photos = rows.length;
  });
  return count;
}
