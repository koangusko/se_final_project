/**
 * 空間查詢模組驗收測試。做任務時把對應的 it.todo 改成 it(...) 並實作，測試名稱不要改。
 * 規格：docs/modules/space.md
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SplatViewConfig,
  type FloorDto,
  type MediaKind,
  type RoomDetailDto,
  type RoomDto,
} from "@class/shared/space";
import { roomMedia } from "../src/db/schema/index.ts";
import { insertFloor, insertRoom } from "./fixtures.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

let t: TestContext;
beforeAll(async () => {
  t = await createTestContext();
});
afterAll(() => t?.close());

async function getRooms(query = "") {
  const res = await t.request(`/api/space/rooms${query}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { rooms: RoomDto[] }).rooms;
}

const media = (roomId: string, kind: MediaKind, path: string, sortOrder: number) => ({
  roomId,
  kind,
  path,
  mimeType: "application/octet-stream",
  sizeBytes: 1,
  sortOrder,
});

describe("S1 教室清單", () => {
  it("未登入也能取得樓層清單，依建築與樓層排序", async () => {
    const other = await insertFloor(t.db, { building: "教學大樓A", level: 1, name: "A1F" });
    const main2 = await insertFloor(t.db, { building: "管理學院", level: 2, name: "2F" });
    const main1 = await insertFloor(t.db, { building: "管理學院", level: -1, name: "B1" });
    const res = await t.request("/api/space/floors");
    expect(res.status).toBe(200);
    const { floors } = (await res.json()) as { floors: FloorDto[] };
    const ids = floors.map((f) => f.id).filter((id) => [other.id, main2.id, main1.id].includes(id));
    expect(ids).toEqual([main1.id, main2.id, other.id]);
    expect(floors.find((f) => f.id === main2.id)).toMatchObject({
      building: "管理學院",
      level: 2,
      name: "2F",
      planImageUrl: null,
    });
  });

  it("未登入也能取得教室清單，不包含停用的教室", async () => {
    const active = await insertRoom(t.db, { code: "S1-ACT" });
    const inactive = await insertRoom(t.db, { code: "S1-OFF", isActive: false });
    const rooms = await getRooms();
    const ids = rooms.map((r) => r.id);
    expect(ids).toContain(active.id);
    expect(ids).not.toContain(inactive.id);
    expect(rooms.find((r) => r.id === active.id)).toMatchObject({
      code: "S1-ACT",
      type: "classroom",
      capacity: 40,
      equipment: [],
      placement: null,
      coverUrl: null,
      hasPanorama: false,
      hasMesh: false,
      hasSplat: false,
      mediaCount: 0,
    });
  });

  it("可以依樓層、類型篩選", async () => {
    const floor = await insertFloor(t.db, { level: 20 });
    const a = await insertRoom(t.db, { floorId: floor.id, type: "computer_lab" });
    const b = await insertRoom(t.db, { floorId: floor.id, type: "meeting_room" });
    const c = await insertRoom(t.db, { type: "computer_lab" });

    const byFloor = (await getRooms(`?floorId=${floor.id}`)).map((r) => r.id);
    expect(byFloor.toSorted()).toEqual([a.id, b.id].toSorted());

    const byType = (await getRooms("?type=computer_lab")).map((r) => r.id);
    expect(byType).toContain(a.id);
    expect(byType).toContain(c.id);
    expect(byType).not.toContain(b.id);

    const both = (await getRooms(`?floorId=${floor.id}&type=computer_lab`)).map((r) => r.id);
    expect(both).toEqual([a.id]);

    const bad = await t.request("/api/space/rooms?type=nope");
    expect(bad.status).toBe(400);
  });

  it("q 可以搜尋代碼、名稱與設備", async () => {
    const byCode = await insertRoom(t.db, { code: "QX-201", name: "甲" });
    const byName = await insertRoom(t.db, { name: "量子研討室" });
    const byEquip = await insertRoom(t.db, { equipment: ["投影機", "Smart Board"] });

    expect((await getRooms("?q=qx-2")).map((r) => r.id)).toEqual([byCode.id]);
    expect((await getRooms(`?q=${encodeURIComponent("量子")}`)).map((r) => r.id)).toEqual([
      byName.id,
    ]);
    expect((await getRooms("?q=smart")).map((r) => r.id)).toEqual([byEquip.id]);
    // LIKE 的萬用字元要當一般字元
    expect(await getRooms(`?q=${encodeURIComponent("%")}`)).toEqual([]);
  });

  it("bookable=1 只回可預約的教室", async () => {
    const yes = await insertRoom(t.db, { isBookable: true });
    const no = await insertRoom(t.db, { isBookable: false });
    const ids = (await getRooms("?bookable=1")).map((r) => r.id);
    expect(ids).toContain(yes.id);
    expect(ids).not.toContain(no.id);
    const ids0 = (await getRooms("?bookable=0")).map((r) => r.id);
    expect(ids0).toContain(no.id);
    expect(ids0).not.toContain(yes.id);
  });

  it("coverUrl、hasPanorama、hasSplat 依媒體正確計算", async () => {
    const withPhoto = await insertRoom(t.db);
    const panoOnly = await insertRoom(t.db);
    const splatOnly = await insertRoom(t.db);
    const meshOnly = await insertRoom(t.db);
    await t.db
      .insert(roomMedia)
      .values([
        media(withPhoto.id, "panorama", "rooms/a/pano.jpg", 0),
        media(withPhoto.id, "photo", "rooms/a/second.jpg", 2),
        media(withPhoto.id, "photo", "rooms/a/first.jpg", 1),
        media(panoOnly.id, "panorama", "rooms/b/pano.jpg", 0),
        media(splatOnly.id, "splat", "rooms/c/model.spz", 0),
        media(meshOnly.id, "mesh", "rooms/d/model.glb", 0),
      ]);
    const rooms = await getRooms();
    const get = (id: string) => rooms.find((r) => r.id === id);
    expect(get(withPhoto.id)).toMatchObject({
      coverUrl: "/media/rooms/a/first.jpg",
      hasPanorama: true,
      hasSplat: false,
      mediaCount: 3,
    });
    expect(get(panoOnly.id)).toMatchObject({
      coverUrl: "/media/rooms/b/pano.jpg",
      hasPanorama: true,
      hasSplat: false,
      mediaCount: 1,
    });
    expect(get(splatOnly.id)).toMatchObject({
      coverUrl: null,
      hasPanorama: false,
      hasMesh: false,
      hasSplat: true,
      mediaCount: 1,
    });
    expect(get(meshOnly.id)).toMatchObject({ coverUrl: null, hasMesh: true, hasSplat: false });
  });
});

describe("S2 教室詳細", () => {
  it("未登入可以取得教室詳細資料與媒體清單", async () => {
    const floor = await insertFloor(t.db, { level: 21 });
    const room = await insertRoom(t.db, {
      floorId: floor.id,
      type: "seminar_room",
      equipment: ["投影機", "白板"],
      description: "適合小組討論",
      planX: 10,
      planY: 20,
      planW: 30,
      planH: 40,
    });
    const [, , splat] = await t.db
      .insert(roomMedia)
      .values([
        { ...media(room.id, "photo", "rooms/s2/b.jpg", 2), caption: "後方" },
        { ...media(room.id, "photo", "rooms/s2/a.jpg", 1), caption: "前方" },
        { ...media(room.id, "splat", "rooms/s2/m.spz", 3), viewConfig: SplatViewConfig.parse({}) },
      ])
      .returning();

    const res = await t.request(`/api/space/rooms/${room.id}`);
    expect(res.status).toBe(200);
    const { room: detail } = (await res.json()) as { room: RoomDetailDto };
    expect(detail).toMatchObject({
      id: room.id,
      code: room.code,
      floorId: floor.id,
      type: "seminar_room",
      equipment: ["投影機", "白板"],
      description: "適合小組討論",
      placement: { x: 10, y: 20, w: 30, h: 40 },
      coverUrl: "/media/rooms/s2/a.jpg",
      hasSplat: true,
      mediaCount: 3,
    });
    expect(detail.media.map((m) => m.caption)).toEqual(["前方", "後方", ""]);
    expect(detail.media[2]).toMatchObject({
      id: splat!.id,
      kind: "splat",
      url: "/media/rooms/s2/m.spz",
      viewConfig: { rotation: [180, 0, 0] },
      meshConfig: null,
    });
    expect(detail.media[0]).toMatchObject({ viewConfig: null, meshConfig: null });
  });

  it("停用或不存在的教室回 404", async () => {
    const inactive = await insertRoom(t.db, { isActive: false });
    for (const id of [inactive.id, "00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
      const res = await t.request(`/api/space/rooms/${id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    }
  });
});

describe("S3 管理員教室增刪改", () => {
  it.todo("管理員可以新增教室，回 201");
  it.todo("代碼重複回 409 DUPLICATE");
  it.todo("欄位驗證失敗回 400 VALIDATION 並附欄位錯誤");
  it.todo("管理員可以修改部分欄位");
  it.todo("刪除是軟刪除，之後清單看不到但預約紀錄仍可關聯");
  it.todo("非管理員新增、修改、刪除都回 403；未登入回 401");
});

describe("S4 樓層與平面圖", () => {
  it.todo("管理員可以新增、修改樓層；同建築同樓層重複回 409");
  it.todo("還有教室的樓層不能刪除，回 409 INVALID_STATE");
  it.todo("上傳平面圖後樓層回傳 planImageUrl 與寬高");
  it.todo("可以設定與清除教室在平面圖上的位置");
});

describe("S5 媒體上傳", () => {
  it.todo("管理員可以上傳照片，檔案寫入媒體資料夾並回傳網址");
  it.todo("全景圖格式不對回 400，超過大小上限回 413");
  it.todo("3D 格局只接受 .glb，上傳後有預設設定，可以修改");
  it.todo("3D 模型只接受 .spz");
  it.todo("可以修改說明與 viewConfig");
  it.todo("刪除媒體會一併刪除檔案");
  it.todo("多間教室共用的檔案，最後一筆刪掉才刪檔案");
});

describe("S9 與預約整合", () => {
  it.todo("教室詳細頁需要的本週占用可以由 /api/occupancy 依 roomId 取得（已登入）");
});
