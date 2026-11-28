/**
 * /api/space/*：管院空間查詢。
 *
 * 規格與任務清單：docs/modules/space.md
 * 這個檔案是模組的 API 入口，已經掛在 apps/api/src/routes.ts，不需要改那裡。
 * 路由要用串接寫法（new Hono().get(...).post(...)），前端的型別才推得出來。
 */
import { Hono } from "hono";
import {
  FloorInput,
  FloorPatchInput,
  FloorPlanQuery,
  MediaUploadQuery,
  RoomInput,
  RoomListQuery,
  RoomPatchInput,
  UpdateMediaInput,
  UpdatePlacementInput,
} from "@class/shared/space";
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
import { deleteRoomMedia, updateRoomMedia, uploadRoomMedia } from "./media.ts";
import { createFloor, deleteFloor, savePlanImage, setPlacement, updateFloor } from "./floors.ts";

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
  })
  // ---- S4 樓層與平面圖 ----
  .post("/floors", requireAction("space.manage"), validate("json", FloorInput), async (c) => {
    const floor = await createFloor(c.var.db, c.req.valid("json"));
    return c.json({ floor }, 201);
  })
  .patch(
    "/floors/:id",
    requireAction("space.manage"),
    validate("json", FloorPatchInput),
    async (c) => {
      const floor = await updateFloor(c.var.db, c.req.param("id"), c.req.valid("json"));
      return c.json({ floor });
    },
  )
  .delete("/floors/:id", requireAction("space.manage"), async (c) => {
    await deleteFloor(c.var.db, c.var.config, c.req.param("id"));
    return c.json({ ok: true as const });
  })
  .put(
    "/floors/:id/plan",
    requireAction("space.manage"),
    validate("query", FloorPlanQuery),
    async (c) => {
      const floor = await savePlanImage(
        c.var.db,
        c.var.config,
        c.req.param("id"),
        { contentType: c.req.header("content-type"), body: c.req.raw.body },
        c.req.valid("query"),
      );
      return c.json({ floor });
    },
  )
  .put(
    "/rooms/:id/placement",
    requireAction("space.manage"),
    validate("json", UpdatePlacementInput),
    async (c) => {
      const room = await setPlacement(c.var.db, c.req.param("id"), c.req.valid("json").placement);
      return c.json({ room });
    },
  )
  // ---- S5 媒體 ----
  .put(
    "/rooms/:id/media",
    requireAction("space.manage"),
    validate("query", MediaUploadQuery),
    async (c) => {
      const media = await uploadRoomMedia(
        c.var.db,
        c.var.config,
        c.req.param("id"),
        c.req.valid("query"),
        { contentType: c.req.header("content-type"), body: c.req.raw.body },
      );
      return c.json({ media }, 201);
    },
  )
  .patch(
    "/media/:mediaId",
    requireAction("space.manage"),
    validate("json", UpdateMediaInput),
    async (c) => {
      const media = await updateRoomMedia(c.var.db, c.req.param("mediaId"), c.req.valid("json"));
      return c.json({ media });
    },
  )
  .delete("/media/:mediaId", requireAction("space.manage"), async (c) => {
    await deleteRoomMedia(c.var.db, c.var.config, c.req.param("mediaId"));
    return c.json({ ok: true as const });
  });
