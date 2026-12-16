/**
 * 課程排課模組驗收測試。做任務時把對應的 it.todo 改成 it(...) 並實作，測試名稱不要改。
 * 規格：docs/modules/scheduling.md
 */
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { semesterDates } from "@class/shared/scheduling";
import { todayInTaipei } from "@class/shared/time";
import { semesterFor } from "../src/modules/scheduling/semester.ts";
import { courses, courseSessions } from "../src/db/schema/index.ts";
import { insertBooking, insertCourse, insertRoom, insertSession } from "./fixtures.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

let t: TestContext;
beforeAll(async () => {
  t = await createTestContext();
});
afterAll(() => t?.close());

const coursesUrl = "/api/scheduling/courses";
const sessionsUrl = (id: string) => `${coursesUrl}/${id}/sessions`;
const conflictsUrl = (from: string, to: string) =>
  `/api/scheduling/conflicts?from=${from}&to=${to}`;
const slot = { date: "2026-11-30", start: "09:00", end: "10:00" } as const;

describe("C1 課程增刪改", () => {
  it("未登入回 401，待審核回 403", async () => {
    const pending = await t.createUser({ role: "teacher", status: "pending" });
    const url = `${coursesUrl}/${randomUUID()}`;
    for (const request of [
      { url: coursesUrl, method: "GET" },
      { url, method: "GET" },
      { url: coursesUrl, method: "POST", json: { name: "排課" } },
      { url, method: "PATCH", json: { name: "排課" } },
      { url, method: "DELETE" },
    ]) {
      expect((await t.request(request.url, request)).status).toBe(401);
      expect((await t.request(request.url, { ...request, as: pending })).status).toBe(403);
    }
  });

  it("教師建立課程時 teacherId 一律是自己", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const res = await t.request(coursesUrl, {
      as: teacher,
      json: { name: "排課", teacherId: randomUUID() },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      course: { name: "排課", teacher: { id: teacher.id, name: teacher.name }, sessionCount: 0 },
    });
  });

  it("一般使用者不能建立課程", async () => {
    const user = await t.createUser();
    expect((await t.request(coursesUrl, { as: user, json: { name: "排課" } })).status).toBe(403);
  });

  it("管理員可以建立未指派教師的課程", async () => {
    const admin = await t.createUser({ role: "admin" });
    const teacher = await t.createUser({ role: "teacher" });
    const pending = await t.createUser({ role: "teacher", status: "pending" });
    const room = await insertRoom(t.db);
    const inactiveRoom = await insertRoom(t.db, { isActive: false });
    const res = await t.request(coursesUrl, {
      as: admin,
      json: { name: "排課", preferredRoomId: room.id },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      course: { teacher: null, preferredRoom: { id: room.id } },
    });
    const assigned = await t.request(coursesUrl, {
      as: admin,
      json: { name: "排課", teacherId: teacher.id },
    });
    expect(assigned.status).toBe(201);
    expect(await assigned.json()).toMatchObject({ course: { teacher: { id: teacher.id } } });
    for (const fields of [
      { teacherId: admin.id },
      { teacherId: pending.id },
      { teacherId: randomUUID() },
      { preferredRoomId: inactiveRoom.id },
      { preferredRoomId: randomUUID() },
    ]) {
      const invalid = await t.request(coursesUrl, {
        as: admin,
        json: { name: "排課", ...fields },
      });
      expect(invalid.status).toBe(400);
    }
  });

  it("mine=1 只回自己教的課，含 sessionCount", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const viewer = await t.createUser();
    const own = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const other = await insertCourse(t.db, { createdBy: teacher.id });
    const room = await insertRoom(t.db);
    const session = await insertSession(t.db, { ...slot, courseId: own.id, roomId: room.id });
    await insertSession(t.db, { ...slot, courseId: own.id, roomId: null, status: "cancelled" });
    const mine = await t.request(`${coursesUrl}?mine=1`, { as: teacher });
    expect(mine.status).toBe(200);
    expect(await mine.json()).toMatchObject({ courses: [{ id: own.id, sessionCount: 1 }] });
    const all = await t.request(coursesUrl, { as: viewer });
    expect(all.status).toBe(200);
    expect(await all.json()).toMatchObject({
      courses: expect.arrayContaining([expect.objectContaining({ id: other.id, sessionCount: 0 })]),
    });
    const detail = await t.request(`${coursesUrl}/${own.id}`, { as: viewer });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      course: { id: own.id, sessionCount: 1 },
      sessions: expect.arrayContaining([
        expect.objectContaining({
          id: session.id,
          courseId: own.id,
          courseName: own.name,
          teacher: { id: teacher.id, name: teacher.name },
          room: { id: room.id, code: room.code, name: room.name },
          startsAt: "2026-11-30T01:00:00.000Z",
        }),
      ]),
    });
  });

  it("教師只能修改、刪除自己的課，改別人的回 403", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const other = await t.createUser({ role: "teacher" });
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const course = await insertCourse(t.db, {
      teacherId: teacher.id,
      createdBy: teacher.id,
      preferredRoomId: room.id,
    });
    const url = `${coursesUrl}/${course.id}`;
    const patch = { method: "PATCH", json: { name: "改名" } };
    expect((await t.request(url, { ...patch, as: other })).status).toBe(403);
    expect((await t.request(url, { method: "DELETE", as: other })).status).toBe(403);
    const edited = await t.request(url, { ...patch, as: teacher });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      course: { name: "改名", preferredRoom: { id: room.id }, teacher: { id: teacher.id } },
    });
    expect((await t.request(url, { ...patch, as: admin })).status).toBe(200);
    expect((await t.request(url, { method: "DELETE", as: teacher })).status).toBe(200);
    expect((await t.request(url, { as: teacher })).status).toBe(404);
  });

  it("教師不能把課程改成別的教師", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const other = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { teacherId: teacher.id, createdBy: teacher.id });
    const url = `${coursesUrl}/${course.id}`;
    for (const teacherId of [other.id, null, teacher.id]) {
      const res = await t.request(url, { method: "PATCH", as: teacher, json: { teacherId } });
      expect(res.status).toBe(teacherId === teacher.id ? 200 : 403);
    }
  });

  it("刪除課程會一併刪除時段", async () => {
    const admin = await t.createUser({ role: "admin" });
    const course = await insertCourse(t.db, { createdBy: admin.id });
    await insertSession(t.db, { ...slot, courseId: course.id, roomId: null });
    const res = await t.request(`${coursesUrl}/${course.id}`, { method: "DELETE", as: admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const remaining = await t.db
      .select()
      .from(courseSessions)
      .where(eq(courseSessions.courseId, course.id));
    expect(remaining).toHaveLength(0);
  });
});

describe("C3 時段", () => {
  const input = { date: slot.date, startTime: slot.start, endTime: slot.end };

  it("建立時段時 repeatWeeks=3 產生三週同一時間的時段（台北時間正確）", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const res = await t.request(sessionsUrl(course.id), {
      as: teacher,
      json: { ...input, repeatWeeks: 3 },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      sessions: ["2026-11-30", "2026-12-07", "2026-12-14"].map((date) => ({
        courseId: course.id,
        startsAt: `${date}T01:00:00.000Z`,
        endsAt: `${date}T02:00:00.000Z`,
        status: "scheduled",
      })),
    });
  });

  it("roomId 省略時使用課程的希望教室", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const inactive = await insertRoom(t.db, { isActive: false });
    const course = await insertCourse(t.db, { createdBy: admin.id, preferredRoomId: room.id });
    for (const roomId of [undefined, null]) {
      const res = await t.request(sessionsUrl(course.id), {
        as: admin,
        json: { ...input, roomId },
      });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        sessions: [{ room: roomId === null ? null : { id: room.id } }],
      });
    }
    const invalid = await t.request(sessionsUrl(course.id), {
      as: admin,
      json: { ...input, roomId: inactive.id },
    });
    expect(invalid.status).toBe(400);
  });

  it("結束時間早於開始時間回 400", async () => {
    const admin = await t.createUser({ role: "admin" });
    const course = await insertCourse(t.db, { createdBy: admin.id });
    for (const fields of [
      { endTime: "08:00" },
      { startTime: "06:50" },
      { endTime: "22:10" },
      { startTime: "09:01" },
      { date: "2026-02-30" },
    ]) {
      const res = await t.request(sessionsUrl(course.id), {
        as: admin,
        json: { ...input, ...fields },
      });
      expect(res.status).toBe(400);
    }
    expect(
      await t.db.select().from(courseSessions).where(eq(courseSessions.courseId, course.id)),
    ).toHaveLength(0);
  });

  it("教師不能新增、修改、刪除別人課程的時段", async () => {
    const owner = await t.createUser({ role: "teacher" });
    const other = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: owner.id, teacherId: owner.id });
    const session = await insertSession(t.db, { ...slot, courseId: course.id, roomId: null });
    const url = `/api/scheduling/sessions/${session.id}`;
    expect((await t.request(sessionsUrl(course.id), { as: other, json: input })).status).toBe(403);
    expect((await t.request(url, { method: "PATCH", as: other, json: input })).status).toBe(403);
    expect((await t.request(url, { method: "DELETE", as: other })).status).toBe(403);
    const patch = await t.request(url, {
      method: "PATCH",
      as: owner,
      json: { ...input, note: "教學演練" },
    });
    expect(patch.status).toBe(200);
    expect(await patch.json()).toMatchObject({ session: { id: session.id, note: "教學演練" } });
    expect((await t.request(url, { method: "DELETE", as: owner })).status).toBe(200);
    expect((await t.request(url, { method: "DELETE", as: owner })).status).toBe(404);
  });

  it("建立時段不受教室占用限制（與已核准預約重疊仍可建立）", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const course = await insertCourse(t.db, { createdBy: admin.id });
    await insertBooking(t.db, { ...slot, userId: admin.id, roomId: room.id, status: "approved" });
    const res = await t.request(sessionsUrl(course.id), {
      as: admin,
      json: { ...input, roomId: room.id },
    });
    expect(res.status).toBe(201);
  });
});

describe("C4 排課週曆", () => {
  const url = "/api/scheduling/calendar?week=2027-01-06";

  it("回傳該週（週一 00:00 到下週一 00:00）的 scheduled 時段，不含 cancelled", async () => {
    const user = await t.createUser();
    const course = await insertCourse(t.db, { createdBy: user.id });
    const monday = await insertSession(t.db, {
      courseId: course.id,
      roomId: null,
      date: "2027-01-04",
      start: "00:00",
      end: "01:00",
    });
    const sunday = await insertSession(t.db, {
      ...slot,
      courseId: course.id,
      roomId: null,
      date: "2027-01-10",
    });
    await insertSession(t.db, {
      ...slot,
      courseId: course.id,
      roomId: null,
      date: "2027-01-04",
      status: "cancelled",
    });
    await insertSession(t.db, { ...slot, courseId: course.id, roomId: null, date: "2027-01-03" });
    await insertSession(t.db, {
      courseId: course.id,
      roomId: null,
      date: "2027-01-11",
      start: "00:00",
      end: "01:00",
    });
    const res = await t.request(url, { as: user });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sessions: [{ id: monday.id }, { id: sunday.id }] });
  });

  it("可以依 roomId、teacherId 篩選", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const other = await t.createUser({ role: "teacher" });
    const room = await insertRoom(t.db);
    const otherRoom = await insertRoom(t.db);
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const otherCourse = await insertCourse(t.db, { createdBy: other.id, teacherId: other.id });
    const when = { ...slot, date: "2027-02-01" };
    const matching = await insertSession(t.db, { ...when, courseId: course.id, roomId: room.id });
    await insertSession(t.db, { ...when, courseId: course.id, roomId: otherRoom.id });
    await insertSession(t.db, { ...when, courseId: otherCourse.id, roomId: room.id });
    const res = await t.request(
      `/api/scheduling/calendar?week=${when.date}&roomId=${room.id}&teacherId=${teacher.id}`,
      { as: teacher },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sessions: [{ id: matching.id }] });
  });

  it("可以依匯入課程的教師姓名篩選（只含還沒指派帳號的課）", async () => {
    const admin = await t.createUser({ role: "admin" });
    const teacher = await t.createUser({ role: "teacher" });
    const imported = await insertCourse(t.db, { createdBy: admin.id });
    const assigned = await insertCourse(t.db, { createdBy: admin.id, teacherId: teacher.id });
    const otherName = await insertCourse(t.db, { createdBy: admin.id });
    const coTaught = await insertCourse(t.db, { createdBy: admin.id });
    await t.db
      .update(courses)
      .set({ teacherName: "李大華,王小明" })
      .where(eq(courses.id, coTaught.id));
    await t.db
      .update(courses)
      .set({ teacherName: "王小明" })
      .where(inArray(courses.id, [imported.id, assigned.id]));
    await t.db.update(courses).set({ teacherName: "李大華" }).where(eq(courses.id, otherName.id));
    const when = { ...slot, date: "2027-02-08" };
    const matching = await insertSession(t.db, { ...when, courseId: imported.id, roomId: null });
    const shared = await insertSession(t.db, {
      ...when,
      start: "13:00",
      end: "14:00",
      courseId: coTaught.id,
      roomId: null,
    });
    await insertSession(t.db, { ...when, courseId: assigned.id, roomId: null });
    await insertSession(t.db, { ...when, courseId: otherName.id, roomId: null });
    const res = await t.request(
      `/api/scheduling/calendar?week=${when.date}&teacherName=${encodeURIComponent("王小明")}`,
      { as: admin },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sessions: [{ id: matching.id }, { id: shared.id }] });
  });

  it("SessionDto 含課名、教師與教室", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const room = await insertRoom(t.db);
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const when = { ...slot, date: "2027-03-01" };
    const session = await insertSession(t.db, { ...when, courseId: course.id, roomId: room.id });
    const res = await t.request(`/api/scheduling/calendar?week=${when.date}`, { as: teacher });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      sessions: [
        {
          id: session.id,
          courseName: course.name,
          teacher: { id: teacher.id, name: teacher.name },
          room: { id: room.id, code: room.code, name: room.name },
        },
      ],
    });
  });
});

describe("C5 指派教師", () => {
  const teachersUrl = "/api/scheduling/teachers";

  it("管理員可以指派與取消指派教師", async () => {
    const admin = await t.createUser({ role: "admin" });
    const teacher = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: admin.id });
    for (const teacherId of [teacher.id, null]) {
      const res = await t.request(`${coursesUrl}/${course.id}/teacher`, {
        as: admin,
        method: "PUT",
        json: { teacherId },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        course: {
          id: course.id,
          teacher: teacherId ? { id: teacher.id, name: teacher.name } : null,
        },
      });
      const mine = await t.request(`${coursesUrl}?mine=1`, { as: teacher });
      expect(await mine.json()).toMatchObject({ courses: teacherId ? [{ id: course.id }] : [] });
    }
  });

  it("指派的對象必須是已核准的教師，否則回 400", async () => {
    const admin = await t.createUser({ role: "admin" });
    const pending = await t.createUser({ role: "teacher", status: "pending" });
    const user = await t.createUser();
    const course = await insertCourse(t.db, { createdBy: admin.id });
    for (const teacherId of [admin.id, pending.id, user.id, randomUUID()]) {
      const res = await t.request(`${coursesUrl}/${course.id}/teacher`, {
        as: admin,
        method: "PUT",
        json: { teacherId },
      });
      expect(res.status).toBe(400);
    }
  });

  it("teachers 只列已核准的教師", async () => {
    const admin = await t.createUser({ role: "admin" });
    const teacher = await t.createUser({ role: "teacher" });
    const pending = await t.createUser({ role: "teacher", status: "pending" });
    const rejected = await t.createUser({ role: "teacher", status: "rejected" });
    const user = await t.createUser();
    const res = await t.request(teachersUrl, { as: admin });
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(body).toMatchObject({
      teachers: expect.arrayContaining([{ id: teacher.id, name: teacher.name }]),
    });
    for (const { id } of [admin, pending, rejected, user]) {
      expect(body).not.toMatchObject({
        teachers: expect.arrayContaining([expect.objectContaining({ id })]),
      });
    }
  });

  it("非管理員回 403", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    expect((await t.request(teachersUrl, { as: teacher })).status).toBe(403);
    expect(
      (
        await t.request(`${coursesUrl}/${course.id}/teacher`, {
          as: teacher,
          method: "PUT",
          json: { teacherId: null },
        })
      ).status,
    ).toBe(403);
  });
});

describe("C6 衝突清單", () => {
  it("同教室時段重疊列為 room_course，每組只列一次", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const a = await insertCourse(t.db, { createdBy: admin.id });
    const b = await insertCourse(t.db, { createdBy: admin.id });
    const date = "2027-05-01";
    const first = await insertSession(t.db, { ...slot, date, courseId: a.id, roomId: room.id });
    const second = await insertSession(t.db, { ...slot, date, courseId: b.id, roomId: room.id });
    const res = await t.request(conflictsUrl(date, "2027-05-02"), { as: admin });
    expect(res.status).toBe(200);
    const [aId, bId] = [first.id, second.id].toSorted();
    expect(await res.json()).toMatchObject({
      conflicts: [{ kind: "room_course", room: { id: room.id }, a: { id: aId }, b: { id: bId } }],
    });
  });

  it("同教師時段重疊列為 teacher", async () => {
    const admin = await t.createUser({ role: "admin" });
    const teacher = await t.createUser({ role: "teacher" });
    const room = await insertRoom(t.db);
    const a = await insertCourse(t.db, { createdBy: admin.id, teacherId: teacher.id });
    const b = await insertCourse(t.db, { createdBy: admin.id, teacherId: teacher.id });
    const date = "2027-05-02";
    await insertSession(t.db, { ...slot, date, courseId: a.id, roomId: room.id });
    await insertSession(t.db, { ...slot, date, courseId: b.id, roomId: room.id });
    const res = await t.request(conflictsUrl(date, "2027-05-03"), { as: admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      conflicts: [
        { kind: "room_course", room: { id: room.id } },
        { kind: "teacher", teacher: { id: teacher.id } },
      ],
    });
  });

  it("與已核准預約重疊列為 room_booking；待審核的預約不算", async () => {
    const admin = await t.createUser({ role: "admin" });
    const course = await insertCourse(t.db, { createdBy: admin.id });
    const room = await insertRoom(t.db);
    const date = "2027-05-03";
    const session = await insertSession(t.db, {
      ...slot,
      date,
      courseId: course.id,
      roomId: room.id,
    });
    const booking = await insertBooking(t.db, {
      ...slot,
      date,
      userId: admin.id,
      roomId: room.id,
      status: "approved",
    });
    await insertBooking(t.db, {
      ...slot,
      date,
      userId: admin.id,
      roomId: room.id,
      status: "pending",
    });
    const res = await t.request(conflictsUrl(date, "2027-05-04"), { as: admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      conflicts: [
        {
          kind: "room_booking",
          room: { id: room.id },
          a: { type: "course", id: session.id },
          b: { type: "booking", id: booking.id, label: "已預約" },
        },
      ],
    });
  });

  it("剛好接在一起不算衝突", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const course = await insertCourse(t.db, { createdBy: admin.id });
    const date = "2027-05-04";
    await insertSession(t.db, { ...slot, date, courseId: course.id, roomId: room.id });
    await insertSession(t.db, {
      date,
      start: "10:00",
      end: "11:00",
      courseId: course.id,
      roomId: room.id,
    });
    await insertBooking(t.db, {
      date,
      start: "11:00",
      end: "12:00",
      userId: admin.id,
      roomId: room.id,
      status: "approved",
    });
    const res = await t.request(conflictsUrl(date, "2027-05-05"), { as: admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conflicts: [] });
  });

  it("cancelled 的時段不列入", async () => {
    const admin = await t.createUser({ role: "admin" });
    const teacher = await t.createUser({ role: "teacher" });
    const room = await insertRoom(t.db);
    const course = await insertCourse(t.db, { createdBy: admin.id, teacherId: teacher.id });
    const date = "2027-05-05";
    await insertSession(t.db, {
      ...slot,
      date,
      courseId: course.id,
      roomId: room.id,
      status: "cancelled",
    });
    await insertSession(t.db, {
      date,
      start: "09:00",
      end: "09:30",
      courseId: course.id,
      roomId: room.id,
    });
    await insertBooking(t.db, {
      date,
      start: "09:30",
      end: "10:00",
      userId: admin.id,
      roomId: room.id,
      status: "approved",
    });
    const res = await t.request(conflictsUrl(date, "2027-05-06"), { as: admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conflicts: [] });
  });

  it("非管理員回 403", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    expect(
      (await t.request(conflictsUrl("2027-05-01", "2027-05-02"), { as: teacher })).status,
    ).toBe(403);
  });
});

describe("C7 拖拉調整", () => {
  it("PATCH 時段可以改日期、時間與教室", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const room = await insertRoom(t.db);
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const session = await insertSession(t.db, { ...slot, courseId: course.id, roomId: null });
    const res = await t.request(`/api/scheduling/sessions/${session.id}`, {
      as: teacher,
      method: "PATCH",
      json: { date: "2027-06-08", startTime: "14:20", endTime: "15:20", roomId: room.id },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      session: {
        id: session.id,
        startsAt: "2027-06-08T06:20:00.000Z",
        endsAt: "2027-06-08T07:20:00.000Z",
        room: { id: room.id },
      },
    });
  });

  it("移動後造成的衝突會出現在衝突清單", async () => {
    const admin = await t.createUser({ role: "admin" });
    const room = await insertRoom(t.db);
    const first = await insertCourse(t.db, { createdBy: admin.id });
    const second = await insertCourse(t.db, { createdBy: admin.id });
    const date = "2027-06-09";
    const a = await insertSession(t.db, { ...slot, date, courseId: first.id, roomId: room.id });
    const b = await insertSession(t.db, {
      date,
      start: "10:00",
      end: "11:00",
      courseId: second.id,
      roomId: room.id,
    });
    const url = conflictsUrl(date, "2027-06-10");
    const before = await t.request(url, { as: admin });
    expect(await before.json()).toEqual({ conflicts: [] });
    const move = await t.request(`/api/scheduling/sessions/${b.id}`, {
      as: admin,
      method: "PATCH",
      json: { date, startTime: "09:30", endTime: "10:30" },
    });
    expect(move.status).toBe(200);
    const after = await t.request(url, { as: admin });
    const [aId, bId] = [a.id, b.id].toSorted();
    expect(await after.json()).toMatchObject({
      conflicts: [{ kind: "room_course", a: { id: aId }, b: { id: bId } }],
    });
  });
});

describe("整學期每週上課", () => {
  it("wholeSemester 從指定日期每週一次到學期結束，跳過停課日", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const res = await t.request(sessionsUrl(course.id), {
      as: teacher,
      json: { date: "2026-12-04", startTime: "09:10", endTime: "11:00", wholeSemester: true },
    });
    expect(res.status).toBe(201);
    const { sessions } = (await res.json()) as { sessions: { startsAt: string }[] };
    // 1151 學期到 12/26，12/25 停課
    expect(sessions.map((s) => s.startsAt.slice(0, 10))).toEqual([
      "2026-12-04",
      "2026-12-11",
      "2026-12-18",
    ]);
  });

  it("日期之後沒有登錄的學期時 wholeSemester 回 400", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const res = await t.request(sessionsUrl(course.id), {
      as: teacher,
      json: { date: "2099-01-05", startTime: "09:10", endTime: "11:00", wholeSemester: true },
    });
    expect(res.status).toBe(400);
  });

  // 依今天所在的學期計算；還沒有登錄學期行事曆時略過
  const today = todayInTaipei();
  const semester = semesterFor(today);
  const tuesdays = semester ? semesterDates(semester, 2, today).length : 0;
  it.runIf(semester !== null)(
    "建立課程時帶 weekly 會排好整學期的時段，課程有每週固定時間",
    async () => {
      const teacher = await t.createUser({ role: "teacher" });
      const room = await insertRoom(t.db);
      const res = await t.request(coursesUrl, {
        as: teacher,
        json: {
          name: "整學期的課",
          preferredRoomId: room.id,
          weekly: [{ weekday: 2, startTime: "13:10", endTime: "15:00" }],
        },
      });
      expect(res.status).toBe(201);
      const { course } = (await res.json()) as { course: { id: string } };
      const detail = await t.request(`${coursesUrl}/${course.id}`, { as: teacher });
      expect(await detail.json()).toMatchObject({
        course: {
          sessionCount: tuesdays,
          // 只剩一次週二時不算每週固定
          weekly:
            tuesdays >= 2
              ? [
                  {
                    weekday: 2,
                    startTime: "13:10",
                    endTime: "15:00",
                    room: { id: room.id },
                    count: tuesdays,
                  },
                ]
              : [],
        },
      });
    },
  );

  it("每週固定時間只列出現兩次以上的時段", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    await t.request(sessionsUrl(course.id), {
      as: teacher,
      json: { date: "2026-11-30", startTime: "09:00", endTime: "10:00", repeatWeeks: 3 },
    });
    await t.request(sessionsUrl(course.id), {
      as: teacher,
      json: { date: "2026-12-02", startTime: "14:00", endTime: "15:00" },
    });
    const res = await t.request(`${coursesUrl}/${course.id}`, { as: teacher });
    const { course: dto } = (await res.json()) as { course: { weekly: unknown[] } };
    expect(dto.weekly).toEqual([
      { weekday: 1, startTime: "09:00", endTime: "10:00", room: null, count: 3 },
    ]);
  });
});
