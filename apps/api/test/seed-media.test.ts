/** 平面圖與教室照片的匯入（pnpm db:media） */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { importSeedMedia, readManifest, SEED_MEDIA_DIR } from "../src/cli/media/import.ts";
import { floors, roomMedia, rooms } from "../src/db/schema/index.ts";
import { insertFloor, insertRoom } from "./fixtures.ts";
import { createTestContext } from "./helpers.ts";

const t = await createTestContext();
afterAll(() => t.close());

describe("匯入平面圖與教室照片", () => {
  it("清單列的檔案和資料夾裡的檔案一致", async () => {
    const manifest = await readManifest();
    const listed = [...manifest.floors, ...manifest.photos].map((f) => f.file);
    const onDisk = (
      await Promise.all(
        ["floors", "photos"].map(async (dir) =>
          (await readdir(path.join(SEED_MEDIA_DIR, dir))).map((f) => `${dir}/${f}`),
        ),
      )
    ).flat();
    expect(onDisk.toSorted()).toEqual(listed.toSorted());
  });

  it("只補空的樓層與教室，重複執行不會重複新增", async () => {
    const f1 = await insertFloor(t.db, { building: "管理學院", level: 1, name: "1F" });
    const f2 = await insertFloor(t.db, {
      building: "管理學院",
      level: 2,
      name: "2F",
      planImagePath: "floors/custom.png",
    });
    const r112 = await insertRoom(t.db, { code: "管112", floorId: f1.id });
    const r203 = await insertRoom(t.db, { code: "管203", floorId: f2.id });

    expect(await importSeedMedia(t.db, t.config.mediaDir)).toEqual({
      floors: 1,
      positions: 1,
      photos: 4,
    });
    expect(await importSeedMedia(t.db, t.config.mediaDir)).toEqual({
      floors: 0,
      positions: 0,
      photos: 0,
    });

    const [plan1] = await t.db.select().from(floors).where(eq(floors.id, f1.id));
    const [plan2] = await t.db.select().from(floors).where(eq(floors.id, f2.id));
    expect(plan1?.planImagePath).toBe("seed/floors/cm-1f.png");
    expect(plan2?.planImagePath).toBe("floors/custom.png");
    const [pos1] = await t.db.select().from(rooms).where(eq(rooms.id, r112.id));
    const [pos2] = await t.db.select().from(rooms).where(eq(rooms.id, r203.id));
    expect(pos1?.planX).not.toBeNull();
    expect(pos2?.planX).toBeNull();

    const [photo] = await t.db.select().from(roomMedia).where(eq(roomMedia.roomId, r112.id));
    const file = await stat(path.join(t.config.mediaDir, photo!.path));
    expect(file.size).toBe(photo!.sizeBytes);
    const res = await t.request(`/media/${photo!.path}`);
    expect(res.status).toBe(200);
  });
});
