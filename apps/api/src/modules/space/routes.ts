/**
 * /api/space/*：管院空間查詢。
 *
 * 規格與任務清單：docs/modules/space.md
 * 這個檔案是模組的 API 入口，已經掛在 apps/api/src/routes.ts，不需要改那裡。
 * 路由要用串接寫法（new Hono().get(...).post(...)），前端的型別才推得出來。
 */
import { Hono } from "hono";
import { RoomInput, RoomListQuery, RoomPatchInput } from "@class/shared/space";
import { requireAction } from "../../core/guards.ts";
import type { AppEnv } from "../../core/http.ts";
import { validate } from "../../core/validate.ts";
import {
  createRoom,
  deactivateRoom,
  getRoomDetail,
  listFloors,
  listRooms,
  updateRoom,
} from "./rooms.ts";

export const spaceRoutes = new Hono<AppEnv>()
  .get("/floors", async (c) => {
    const floors = await listFloors(c.var.db);
    return c.json({ floors });
  })
  .get("/rooms", validate("query", RoomListQuery), async (c) => {
    const rooms = await listRooms(c.var.db, c.req.valid("query"));
    return c.json({ rooms });
  })
  .get("/rooms/:id", async (c) => {
    const room = await getRoomDetail(c.var.db, c.req.param("id"));
    return c.json({ room });
  })

  // ---- S3 管理員教室增刪改 ----
  .post("/rooms", requireAction("space.manage"), validate("json", RoomInput), async (c) => {
    const room = await createRoom(c.var.db, c.req.valid("json"));
    return c.json({ room }, 201);
  })
  .patch(
    "/rooms/:id",
    requireAction("space.manage"),
    validate("json", RoomPatchInput),
    async (c) => {
      const room = await updateRoom(c.var.db, c.req.param("id"), c.req.valid("json"));
      return c.json({ room });
    },
  )
  .delete("/rooms/:id", requireAction("space.manage"), async (c) => {
    await deactivateRoom(c.var.db, c.req.param("id"));
    return c.json({ ok: true as const });
  });
