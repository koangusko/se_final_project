/**
 * 空間查詢模組驗收測試。做任務時把對應的 it.todo 改成 it(...) 並實作，測試名稱不要改。
 * 規格：docs/modules/space.md
 */
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FLOOR_PLAN_LIMITS,
  MEDIA_LIMITS,
  MeshViewConfig,
  SplatViewConfig,
  type FloorDto,
  type MediaKind,
  type RoomDetailDto,
  type RoomDto,
  type RoomMediaDto,
} from "@class/shared/space";
import { eq } from "drizzle-orm";
import type { OccupancyDto } from "@class/shared/occupancy";
import { bookings, roomMedia, rooms } from "../src/db/schema/index.ts";
import { insertBooking, insertCourse, insertFloor, insertRoom, insertSession } from "./fixtures.ts";
import { createTestContext, type TestContext, type TestUser } from "./helpers.ts";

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

const media = (roomId: string, kind: MediaKind, relPath: string, sortOrder: number) => ({
  roomId,
  kind,
  path: relPath,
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
    const list = await getRooms();
    const ids = list.map((r) => r.id);
    expect(ids).toContain(active.id);
    expect(ids).not.toContain(inactive.id);
    expect(list.find((r) => r.id === active.id)).toMatchObject({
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
    const list = await getRooms();
    const get = (id: string) => list.find((r) => r.id === id);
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

const roomInput = (o: Record<string, unknown> = {}) => ({
  code: `S3-${Math.random().toString(36).slice(2, 8)}`,
  name: "新教室",
  floorId: null,
  type: "classroom",
  capacity: 30,
  ...o,
});

describe("S3 管理員教室增刪改", () => {
  it("管理員可以新增教室，回 201", async () => {
    const admin = await t.createUser({ role: "admin" });
    const floor = await insertFloor(t.db, { level: 22 });
    const res = await t.request("/api/space/rooms", {
      as: admin,
      json: roomInput({ code: "  S3-NEW  ", floorId: floor.id, equipment: ["投影機"] }),
    });
    expect(res.status).toBe(201);
    const { room } = (await res.json()) as { room: RoomDto };
    expect(room).toMatchObject({
      code: "S3-NEW",
      name: "新教室",
      floorId: floor.id,
      capacity: 30,
      equipment: ["投影機"],
      description: "",
      isBookable: true,
      mediaCount: 0,
    });
    const detail = await t.request(`/api/space/rooms/${room.id}`);
    expect(detail.status).toBe(200);
  });

  it("代碼重複回 409 DUPLICATE", async () => {
    const admin = await t.createUser({ role: "admin" });
    const existing = await insertRoom(t.db, { code: "S3-DUP" });
    const create = await t.request("/api/space/rooms", {
      as: admin,
      json: roomInput({ code: "S3-DUP" }),
    });
    expect(create.status).toBe(409);
    expect(await create.json()).toMatchObject({ error: { code: "DUPLICATE" } });

    const other = await insertRoom(t.db);
    const patch = await t.request(`/api/space/rooms/${other.id}`, {
      method: "PATCH",
      as: admin,
      json: { code: existing.code },
    });
    expect(patch.status).toBe(409);
    expect(await patch.json()).toMatchObject({ error: { code: "DUPLICATE" } });
  });

  it("欄位驗證失敗回 400 VALIDATION 並附欄位錯誤", async () => {
    const admin = await t.createUser({ role: "admin" });
    const res = await t.request("/api/space/rooms", {
      as: admin,
      json: roomInput({ code: "", capacity: -1, type: "nope" }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { code: string; details: Record<string, string> };
    };
    expect(body.error.code).toBe("VALIDATION");
    expect(Object.keys(body.error.details)).toEqual(
      expect.arrayContaining(["code", "capacity", "type"]),
    );

    // 不存在的樓層
    const noFloor = await t.request("/api/space/rooms", {
      as: admin,
      json: roomInput({ floorId: "00000000-0000-4000-8000-000000000000" }),
    });
    expect(noFloor.status).toBe(400);
    expect(await noFloor.json()).toMatchObject({
      error: { code: "VALIDATION", details: { floorId: expect.any(String) } },
    });
  });

  it("管理員可以修改部分欄位", async () => {
    const admin = await t.createUser({ role: "admin" });
    const floorA = await insertFloor(t.db, { level: 23 });
    const floorB = await insertFloor(t.db, { level: 24 });
    const room = await insertRoom(t.db, {
      floorId: floorA.id,
      equipment: ["白板"],
      description: "原本的說明",
      isBookable: false,
      planX: 1,
      planY: 2,
      planW: 3,
      planH: 4,
    });

    const res = await t.request(`/api/space/rooms/${room.id}`, {
      method: "PATCH",
      as: admin,
      json: { name: "改過的名稱", capacity: 80 },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { room: RoomDto }).room).toMatchObject({
      name: "改過的名稱",
      capacity: 80,
      code: room.code,
      equipment: ["白板"],
      description: "原本的說明",
      isBookable: false,
      placement: { x: 1, y: 2, w: 3, h: 4 },
    });

    // 換樓層會清掉舊平面圖上的位置
    const moved = await t.request(`/api/space/rooms/${room.id}`, {
      method: "PATCH",
      as: admin,
      json: { floorId: floorB.id },
    });
    expect(((await moved.json()) as { room: RoomDto }).room).toMatchObject({
      floorId: floorB.id,
      placement: null,
    });

    const missing = await t.request("/api/space/rooms/00000000-0000-4000-8000-000000000000", {
      method: "PATCH",
      as: admin,
      json: { name: "x" },
    });
    expect(missing.status).toBe(404);
  });

  it("刪除是軟刪除，之後清單看不到但預約紀錄仍可關聯", async () => {
    const admin = await t.createUser({ role: "admin" });
    const user = await t.createUser();
    const room = await insertRoom(t.db);
    const booking = await insertBooking(t.db, {
      userId: user.id,
      roomId: room.id,
      date: "2026-12-01",
      start: "10:00",
      end: "12:00",
    });

    const res = await t.request(`/api/space/rooms/${room.id}`, { method: "DELETE", as: admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    expect((await getRooms()).map((r) => r.id)).not.toContain(room.id);
    expect((await t.request(`/api/space/rooms/${room.id}`)).status).toBe(404);
    const [row] = await t.db.select().from(rooms).where(eq(rooms.id, room.id));
    expect(row?.isActive).toBe(false);
    const [b] = await t.db.select().from(bookings).where(eq(bookings.id, booking.id));
    expect(b?.roomId).toBe(room.id);

    // 已經停用的再刪一次是 404
    const again = await t.request(`/api/space/rooms/${room.id}`, { method: "DELETE", as: admin });
    expect(again.status).toBe(404);
  });

  it("非管理員新增、修改、刪除都回 403；未登入回 401", async () => {
    const room = await insertRoom(t.db);
    const teacher = await t.createUser({ role: "teacher" });
    const user = await t.createUser();
    const calls = (as?: TestUser) => [
      t.request("/api/space/rooms", { ...(as ? { as } : {}), json: roomInput() }),
      t.request(`/api/space/rooms/${room.id}`, {
        method: "PATCH",
        ...(as ? { as } : {}),
        json: { name: "x" },
      }),
      t.request(`/api/space/rooms/${room.id}`, { method: "DELETE", ...(as ? { as } : {}) }),
    ];
    for (const as of [teacher, user]) {
      for (const call of calls(as)) expect((await call).status).toBe(403);
    }
    for (const call of calls()) expect((await call).status).toBe(401);
    const [row] = await t.db.select().from(rooms).where(eq(rooms.id, room.id));
    expect(row).toMatchObject({ name: room.name, isActive: true });
  });
});

describe("S4 樓層與平面圖", () => {
  it("管理員可以新增、修改樓層；同建築同樓層重複回 409", async () => {
    const admin = await t.createUser({ role: "admin" });
    const res = await t.request("/api/space/floors", {
      as: admin,
      json: { level: 9, name: "9F" },
    });
    expect(res.status).toBe(201);
    const { floor } = (await res.json()) as { floor: FloorDto };
    expect(floor).toMatchObject({ building: "管理學院", level: 9, name: "9F", planImageUrl: null });

    // 不同建築同樓層可以
    const other = await t.request("/api/space/floors", {
      as: admin,
      json: { building: "教學大樓B", level: 9, name: "B9F" },
    });
    expect(other.status).toBe(201);

    const dup = await t.request("/api/space/floors", {
      as: admin,
      json: { level: 9, name: "又一個 9F" },
    });
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: "DUPLICATE" } });

    const patched = await t.request(`/api/space/floors/${floor.id}`, {
      method: "PATCH",
      as: admin,
      json: { name: "九樓" },
    });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { floor: FloorDto }).floor).toMatchObject({
      building: "管理學院",
      level: 9,
      name: "九樓",
    });

    const dupPatch = await t.request(`/api/space/floors/${floor.id}`, {
      method: "PATCH",
      as: admin,
      json: { building: "教學大樓B" },
    });
    expect(dupPatch.status).toBe(409);

    const user = await t.createUser();
    const forbidden = await t.request("/api/space/floors", {
      as: user,
      json: { level: 10, name: "10F" },
    });
    expect(forbidden.status).toBe(403);
  });

  it("還有教室的樓層不能刪除，回 409 INVALID_STATE", async () => {
    const admin = await t.createUser({ role: "admin" });
    const floor = await insertFloor(t.db, { level: 25 });
    const room = await insertRoom(t.db, { floorId: floor.id });
    const blocked = await t.request(`/api/space/floors/${floor.id}`, {
      method: "DELETE",
      as: admin,
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ error: { code: "INVALID_STATE" } });

    // 只剩停用的教室時可以刪，那些教室的樓層變成未指定
    await t.request(`/api/space/rooms/${room.id}`, { method: "DELETE", as: admin });
    const ok = await t.request(`/api/space/floors/${floor.id}`, { method: "DELETE", as: admin });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    const [row] = await t.db.select().from(rooms).where(eq(rooms.id, room.id));
    expect(row?.floorId).toBeNull();
    const list = (await (await t.request("/api/space/floors")).json()) as { floors: FloorDto[] };
    expect(list.floors.map((f) => f.id)).not.toContain(floor.id);

    const missing = await t.request(`/api/space/floors/${floor.id}`, {
      method: "DELETE",
      as: admin,
    });
    expect(missing.status).toBe(404);
  });

  it("上傳平面圖後樓層回傳 planImageUrl 與寬高", async () => {
    const admin = await t.createUser({ role: "admin" });
    const floor = await insertFloor(t.db, { level: 26 });
    const upload = (body: Uint8Array, type: string, query = "?width=1200&height=800") =>
      t.request(`/api/space/floors/${floor.id}/plan${query}`, {
        method: "PUT",
        as: admin,
        body,
        headers: { "content-type": type },
      });

    const res = await upload(new Uint8Array([1, 2, 3]), "image/png");
    expect(res.status).toBe(200);
    const { floor: f } = (await res.json()) as { floor: FloorDto };
    expect(f).toMatchObject({ planWidth: 1200, planHeight: 800 });
    expect(f.planImageUrl).toMatch(new RegExp(`^/media/floors/${floor.id}/[0-9a-f-]+\\.png$`));
    const first = path.join(t.config.mediaDir, f.planImageUrl!.replace("/media/", ""));
    expect(await readFile(first)).toEqual(Buffer.from([1, 2, 3]));

    // 換一張：舊檔案刪掉
    const again = await upload(new Uint8Array([4, 5]), "image/webp", "?width=10&height=20");
    const { floor: f2 } = (await again.json()) as { floor: FloorDto };
    expect(f2).toMatchObject({ planWidth: 10, planHeight: 20 });
    expect(f2.planImageUrl).toMatch(/\.webp$/);
    await expect(stat(first)).rejects.toThrow(/ENOENT/);

    expect((await upload(new Uint8Array([1]), "image/gif")).status).toBe(400);
    expect((await upload(new Uint8Array([1]), "image/png", "?width=0&height=5")).status).toBe(400);
    const big = new Uint8Array(FLOOR_PLAN_LIMITS.maxBytes + 1);
    expect((await upload(big, "image/png")).status).toBe(413);
  });

  it("可以設定與清除教室在平面圖上的位置", async () => {
    const admin = await t.createUser({ role: "admin" });
    const floor = await insertFloor(t.db, { level: 27 });
    const room = await insertRoom(t.db, { floorId: floor.id });
    const put = (placement: unknown, as: TestUser = admin, id = room.id) =>
      t.request(`/api/space/rooms/${id}/placement`, {
        method: "PUT",
        as,
        json: { placement },
      });

    const set = await put({ x: 100, y: 50, w: 80, h: 60 });
    expect(set.status).toBe(200);
    expect(((await set.json()) as { room: RoomDto }).room.placement).toEqual({
      x: 100,
      y: 50,
      w: 80,
      h: 60,
    });
    const listed = (await getRooms(`?floorId=${floor.id}`)).find((r) => r.id === room.id);
    expect(listed?.placement).toEqual({ x: 100, y: 50, w: 80, h: 60 });

    const cleared = await put(null);
    expect(((await cleared.json()) as { room: RoomDto }).room.placement).toBeNull();

    expect((await put({ x: -1, y: 0, w: 1, h: 1 })).status).toBe(400);
    // 沒有樓層的教室不能放
    const noFloor = await insertRoom(t.db);
    const res = await put({ x: 1, y: 1, w: 1, h: 1 }, admin, noFloor.id);
    expect(res.status).toBe(409);
    expect((await put(null, await t.createUser())).status).toBe(403);
  });
});

async function uploadMedia(
  roomId: string,
  query: Record<string, string>,
  body: Uint8Array,
  type = "application/octet-stream",
  as?: TestUser,
) {
  const admin = as ?? (await t.createUser({ role: "admin" }));
  return t.request(`/api/space/rooms/${roomId}/media?${new URLSearchParams(query).toString()}`, {
    method: "PUT",
    as: admin,
    body,
    headers: { "content-type": type },
  });
}
const fileOf = (url: string) => path.join(t.config.mediaDir, url.replace(/^\/media\//, ""));

describe("S5 媒體上傳", () => {
  it("管理員可以上傳照片，檔案寫入媒體資料夾並回傳網址", async () => {
    const room = await insertRoom(t.db);
    const res = await uploadMedia(
      room.id,
      { kind: "photo", caption: "前門" },
      new Uint8Array([9, 8, 7]),
      "image/jpeg",
    );
    expect(res.status).toBe(201);
    const { media: m } = (await res.json()) as { media: RoomMediaDto };
    expect(m).toMatchObject({
      roomId: room.id,
      kind: "photo",
      mimeType: "image/jpeg",
      sizeBytes: 3,
      caption: "前門",
      viewConfig: null,
      meshConfig: null,
    });
    expect(m.url).toMatch(new RegExp(`^/media/rooms/${room.id}/[0-9a-f-]+\\.jpg$`));
    expect(await readFile(fileOf(m.url))).toEqual(Buffer.from([9, 8, 7]));

    // 第二張排在後面，清單的封面是第一張
    const second = await uploadMedia(room.id, { kind: "photo" }, new Uint8Array([1]), "image/png");
    const { media: m2 } = (await second.json()) as { media: RoomMediaDto };
    expect(m2.sortOrder).toBeGreaterThan(m.sortOrder);
    expect(m2.url).toMatch(/\.png$/);
    const listed = (await getRooms()).find((r) => r.id === room.id);
    expect(listed).toMatchObject({ coverUrl: m.url, mediaCount: 2 });

    const user = await t.createUser();
    const forbidden = await uploadMedia(
      room.id,
      { kind: "photo" },
      new Uint8Array([1]),
      "image/png",
      user,
    );
    expect(forbidden.status).toBe(403);
    const missing = await uploadMedia(
      "00000000-0000-4000-8000-000000000000",
      { kind: "photo" },
      new Uint8Array([1]),
      "image/png",
    );
    expect(missing.status).toBe(404);
  });

  it("全景圖格式不對回 400，超過大小上限回 413", async () => {
    const room = await insertRoom(t.db);
    const png = await uploadMedia(room.id, { kind: "panorama" }, new Uint8Array([1]), "image/png");
    expect(png.status).toBe(400);
    expect(await png.json()).toMatchObject({ error: { code: "VALIDATION" } });

    const big = new Uint8Array(MEDIA_LIMITS.panorama.maxBytes + 1);
    const tooBig = await uploadMedia(room.id, { kind: "panorama" }, big, "image/jpeg");
    expect(tooBig.status).toBe(413);

    const ok = await uploadMedia(room.id, { kind: "panorama" }, new Uint8Array([1]), "image/webp");
    expect(ok.status).toBe(201);
    // 失敗的上傳不留資料列與檔案
    const rows = await t.db.select().from(roomMedia).where(eq(roomMedia.roomId, room.id));
    expect(rows).toHaveLength(1);
    const files = await readdir(path.join(t.config.mediaDir, "rooms", room.id));
    expect(files).toHaveLength(1);

    const badKind = await uploadMedia(
      room.id,
      { kind: "video" },
      new Uint8Array([1]),
      "image/jpeg",
    );
    expect(badKind.status).toBe(400);
  });

  it("3D 格局只接受 .glb，上傳後有預設設定，可以修改", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const bad = await uploadMedia(
      room.id,
      { kind: "mesh", filename: "room.obj" },
      new Uint8Array([1]),
    );
    expect(bad.status).toBe(400);
    const none = await uploadMedia(room.id, { kind: "mesh" }, new Uint8Array([1]));
    expect(none.status).toBe(400);

    const res = await uploadMedia(
      room.id,
      { kind: "mesh", filename: "Room.GLB" },
      new Uint8Array([1, 2]),
    );
    expect(res.status).toBe(201);
    const { media: m } = (await res.json()) as { media: RoomMediaDto };
    expect(m.url).toMatch(/\.glb$/);
    expect(m.mimeType).toBe("model/gltf-binary");
    expect(m.meshConfig).toEqual(MeshViewConfig.parse({}));
    expect(m.viewConfig).toBeNull();
    expect((await getRooms()).find((r) => r.id === room.id)?.hasMesh).toBe(true);

    const meshConfig = {
      rotationY: 90,
      ceilingCut: null,
      cameraPosition: [1, 2, 3],
      cameraTarget: [0, 0, 0],
    };
    const patched = await t.request(`/api/space/media/${m.id}`, {
      method: "PATCH",
      as: admin,
      json: { meshConfig },
    });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { media: RoomMediaDto }).media.meshConfig).toEqual(
      meshConfig,
    );

    // mesh 不能設 splat 的 viewConfig
    const wrong = await t.request(`/api/space/media/${m.id}`, {
      method: "PATCH",
      as: admin,
      json: { viewConfig: SplatViewConfig.parse({}) },
    });
    expect(wrong.status).toBe(400);
  });

  it("3D 模型只接受 .spz", async () => {
    const room = await insertRoom(t.db);
    for (const filename of ["model.ply", "model.splat", "spz"]) {
      const res = await uploadMedia(room.id, { kind: "splat", filename }, new Uint8Array([1]));
      expect(res.status).toBe(400);
    }
    const ok = await uploadMedia(
      room.id,
      { kind: "splat", filename: "model.spz" },
      new Uint8Array([1]),
    );
    expect(ok.status).toBe(201);
    const { media: m } = (await ok.json()) as { media: RoomMediaDto };
    expect(m.url).toMatch(/\.spz$/);
    expect(m.viewConfig).toEqual(SplatViewConfig.parse({}));
    expect(m.meshConfig).toBeNull();
  });

  it("可以修改說明與 viewConfig", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const res = await uploadMedia(
      room.id,
      { kind: "splat", filename: "a.spz" },
      new Uint8Array([1]),
    );
    const { media: m } = (await res.json()) as { media: RoomMediaDto };
    const viewConfig = {
      rotation: [0, 90, 0],
      position: [0, -1, 0],
      scale: 2,
      cameraPosition: [0, 1, 5],
      cameraTarget: [0, 1, 0],
    };
    const patched = await t.request(`/api/space/media/${m.id}`, {
      method: "PATCH",
      as: admin,
      json: { caption: "  新說明  ", sortOrder: 7, viewConfig },
    });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { media: RoomMediaDto }).media).toMatchObject({
      caption: "新說明",
      sortOrder: 7,
      viewConfig,
    });

    const photo = await uploadMedia(room.id, { kind: "photo" }, new Uint8Array([1]), "image/jpeg");
    const { media: p } = (await photo.json()) as { media: RoomMediaDto };
    const wrong = await t.request(`/api/space/media/${p.id}`, {
      method: "PATCH",
      as: admin,
      json: { viewConfig },
    });
    expect(wrong.status).toBe(400);

    const invalid = await t.request(`/api/space/media/${m.id}`, {
      method: "PATCH",
      as: admin,
      json: { viewConfig: { ...viewConfig, scale: -1 } },
    });
    expect(invalid.status).toBe(400);

    const missing = await t.request("/api/space/media/00000000-0000-4000-8000-000000000000", {
      method: "PATCH",
      as: admin,
      json: { caption: "x" },
    });
    expect(missing.status).toBe(404);
    const user = await t.createUser();
    const forbidden = await t.request(`/api/space/media/${m.id}`, {
      method: "PATCH",
      as: user,
      json: { caption: "x" },
    });
    expect(forbidden.status).toBe(403);
  });

  it("刪除媒體會一併刪除檔案", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const res = await uploadMedia(room.id, { kind: "photo" }, new Uint8Array([1]), "image/jpeg");
    const { media: m } = (await res.json()) as { media: RoomMediaDto };
    const del = await t.request(`/api/space/media/${m.id}`, { method: "DELETE", as: admin });
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ ok: true });
    await expect(stat(fileOf(m.url))).rejects.toThrow(/ENOENT/);
    expect(await t.db.select().from(roomMedia).where(eq(roomMedia.id, m.id))).toHaveLength(0);
    const again = await t.request(`/api/space/media/${m.id}`, { method: "DELETE", as: admin });
    expect(again.status).toBe(404);
  });

  it("多間教室共用的檔案，最後一筆刪掉才刪檔案", async () => {
    const admin = await t.createUser({ role: "admin" });
    const a = await insertRoom(t.db);
    const b = await insertRoom(t.db);
    const rel = "rooms/shared/demo.glb";
    await mkdir(path.join(t.config.mediaDir, "rooms", "shared"), { recursive: true });
    await writeFile(path.join(t.config.mediaDir, rel), "demo");
    const [ma, mb] = await t.db
      .insert(roomMedia)
      .values([media(a.id, "mesh", rel, 0), media(b.id, "mesh", rel, 0)])
      .returning();

    await t.request(`/api/space/media/${ma!.id}`, { method: "DELETE", as: admin });
    expect((await stat(path.join(t.config.mediaDir, rel))).isFile()).toBe(true);
    await t.request(`/api/space/media/${mb!.id}`, { method: "DELETE", as: admin });
    await expect(stat(path.join(t.config.mediaDir, rel))).rejects.toThrow(/ENOENT/);
  });
});

describe("S9 與預約整合", () => {
  it("教室詳細頁需要的本週占用可以由 /api/occupancy 依 roomId 取得（已登入）", async () => {
    const admin = await t.createUser({ role: "admin" });
    const viewer = await t.createUser();
    const room = await insertRoom(t.db);
    const other = await insertRoom(t.db);
    const approved = await insertBooking(t.db, {
      userId: viewer.id,
      roomId: room.id,
      date: "2026-11-24",
      start: "10:00",
      end: "12:00",
      status: "approved",
      purpose: "不該外洩的用途",
    });
    // 待審核的預約不算占用；別間教室、別週的也不算
    await insertBooking(t.db, {
      userId: viewer.id,
      roomId: room.id,
      date: "2026-11-25",
      start: "10:00",
      end: "12:00",
    });
    await insertBooking(t.db, {
      userId: viewer.id,
      roomId: other.id,
      date: "2026-11-24",
      start: "10:00",
      end: "12:00",
      status: "approved",
    });
    const course = await insertCourse(t.db, { createdBy: admin.id, name: "資料庫系統" });
    const session = await insertSession(t.db, {
      courseId: course.id,
      roomId: room.id,
      date: "2026-11-26",
      start: "13:10",
      end: "15:00",
    });
    await insertSession(t.db, {
      courseId: course.id,
      roomId: room.id,
      date: "2026-12-03",
      start: "13:10",
      end: "15:00",
    });

    const url = `/api/occupancy?roomId=${room.id}&from=2026-11-23&to=2026-11-30`;
    const res = await t.request(url, { as: viewer });
    expect(res.status).toBe(200);
    const { occupancy } = (await res.json()) as { occupancy: OccupancyDto[] };
    const byRef = new Map(occupancy.map((o) => [o.refId, o]));
    expect([...byRef.keys()].toSorted()).toEqual([approved.id, session.id].toSorted());
    expect(byRef.get(approved.id)).toMatchObject({ source: "booking", label: "已預約" });
    expect(byRef.get(session.id)).toMatchObject({ source: "course", label: "資料庫系統" });
    expect(JSON.stringify(occupancy)).not.toContain("不該外洩的用途");

    expect((await t.request(url)).status).toBe(401);
  });
});
