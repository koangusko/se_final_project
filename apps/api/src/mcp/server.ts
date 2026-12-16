/**
 * MCP 伺服器（Streamable HTTP，無狀態、只回 JSON）：POST /mcp。
 *
 * AI 工具先用 OAuth 取得使用者授權（auth/oauth.ts），之後每個請求帶 Authorization: Bearer。
 * 工具一律轉呼叫網站自己的 /api，用同一個 token，所以權限、驗證、衝突檢查都和網站完全一樣。
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { BOOKING_LEAD_DAYS } from "@class/shared/booking";
import type { RoomOptionDto } from "@class/shared/core";
import type { OccupancyDto } from "@class/shared/occupancy";
import {
  addDays,
  DateStrSchema,
  formatTimeRange,
  overlaps,
  taipeiParts,
  TimeStrSchema,
  toInstant,
  todayInTaipei,
  weekStartOf,
} from "@class/shared/time";
import { bearerToken, oauthUrls, validateAccessToken } from "../auth/oauth.ts";
import type { AppEnv } from "../core/http.ts";

/** 在同一個 app 裡呼叫 /api（不經過網路） */
export type CallApi = (path: string, init: RequestInit) => Response | Promise<Response>;

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

interface ApiResult {
  ok: boolean;
  status: number;
  data: unknown;
}

type Api = (
  method: string,
  path: string,
  options?: { query?: Record<string, string | number | boolean | undefined>; body?: unknown },
) => Promise<ApiResult>;

class ToolError extends Error {}

function apiClient(callApi: CallApi, authorization: string): Api {
  return async (method, path, options = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
    }
    const search = params.size > 0 ? `?${params.toString()}` : "";
    const headers: Record<string, string> = { authorization, accept: "application/json" };
    const init: RequestInit = { method, headers };
    if (options.body !== undefined && method !== "GET") {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    const res = await callApi(`${path}${search}`, init);
    const text = await res.text();
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // 不是 JSON 就原樣回傳
    }
    return { ok: res.ok, status: res.status, data };
  };
}

/** API 失敗時轉成給 AI 看的錯誤訊息 */
function expectOk(result: ApiResult): unknown {
  if (result.ok) return result.data;
  const parsed = z
    .object({
      error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
    })
    .safeParse(result.data);
  if (!parsed.success) throw new ToolError(`HTTP ${result.status}`);
  const { code, message, details } = parsed.data.error;
  throw new ToolError(
    `${message}（HTTP ${result.status} ${code}${details === undefined ? "" : `，${JSON.stringify(details)}`}）`,
  );
}

const roomsOf = (data: unknown) =>
  z.object({ rooms: z.array(z.custom<RoomOptionDto>()) }).parse(data).rooms;
const occupancyOf = (data: unknown) =>
  z.object({ occupancy: z.array(z.custom<OccupancyDto>()) }).parse(data).occupancy;

const compactRoom = (room: RoomOptionDto) => ({
  id: room.id,
  code: room.code,
  name: room.name,
  capacity: room.capacity,
  bookable: room.isBookable,
  floor: [room.building, room.floorName].filter(Boolean).join(" "),
});

/** 教室代碼（例如「管228」）或 id -> 教室 */
async function resolveRoom(api: Api, room: string): Promise<RoomOptionDto> {
  const rooms = roomsOf(expectOk(await api("GET", "/api/rooms")));
  const key = room.trim().toLowerCase();
  const found =
    rooms.find((r) => r.id === room) ??
    rooms.find((r) => r.code.toLowerCase() === key) ??
    rooms.find((r) => r.code.toLowerCase().includes(key) || r.name.toLowerCase().includes(key));
  if (!found) throw new ToolError(`找不到教室「${room}」，先用 list_rooms 查教室代碼`);
  return found;
}

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodType;
  readOnly: boolean;
  /** 驗證參數後執行；參數不對時回傳錯誤訊息 */
  invoke: (raw: unknown, api: Api) => Promise<{ data: unknown } | { invalid: string }>;
}

function defineTool<S extends z.ZodType>(tool: {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  readOnly: boolean;
  run: (args: z.infer<S>, api: Api) => Promise<unknown>;
}): Tool {
  const { run, ...rest } = tool;
  return {
    ...rest,
    invoke: async (raw, api) => {
      const args = tool.inputSchema.safeParse(raw);
      if (!args.success) return { invalid: z.prettifyError(args.error) };
      return { data: await run(args.data, api) };
    },
  };
}

const PERIOD_TABLE =
  "a 08:10–09:00、b 09:10–10:00、c 10:10–11:00、d 11:10–12:00、z 12:10–13:00、e 13:30–14:20、f 14:30–15:20、g 15:30–16:20、h 16:30–17:20、i 17:30–18:20、j 18:30–19:20、k 19:30–20:20、l 20:30–21:20、m 21:30–22:20";

const API_REFERENCE = `網站 API 一覽（時間一律台北時間；日期 YYYY-MM-DD；時間 HH:mm，以 10 分鐘為單位；id 是 UUID）。
回應格式是 { 名詞: 資料 }；錯誤是 { error: { code, message, details } }。

教室與占用（已登入）
- GET /api/rooms?bookable=1  教室清單（id、代碼、名稱、容量、樓層）
- GET /api/occupancy?from=日期&to=日期(不含)[&roomId]  課程與已核准預約占用的時段
- GET /api/space/floors、GET /api/space/rooms?q=關鍵字[&type][&floorId]、GET /api/space/rooms/:id  教室完整資料、設備、說明

預約借用（教室與物品，送出後由管理員審核）
- GET /api/booking/items[?roomId]  可借物品
- GET /api/booking/items/availability?date&startTime&endTime[&roomId]  該時段每個物品還能借幾個
- POST /api/booking/bookings  body { roomId, date, startTime, endTime, purpose(借用事由，必填), attendeeCount?, items?: [{ itemId, quantity }] }
  規則：管理員以外最早只能預約 ${BOOKING_LEAD_DAYS} 天後；08:00–21:00；單次最多 4 小時；教室被課程或已核准預約占用時會失敗
- GET /api/booking/bookings/mine[?status]  我的預約；GET /api/booking/bookings/:id  詳細（含退件原因 reviewNote）
- POST /api/booking/bookings/:id/cancel  取消預約
- 管理員：GET /api/booking/admin/bookings?status=pending|approved|rejected|cancelled|checked_out|returned[&roomId][&from][&to]
  POST /api/booking/admin/bookings/:id/review body { decision: "approve" } 或 { decision: "reject", note: 退件原因(必填) }
  POST /api/booking/admin/bookings/:id/checkout、/return  body { note? }  借出、歸還
  GET/POST /api/booking/admin/items、PATCH /api/booking/admin/items/:id  物品與數量 { name, category: key|pointer|laptop|other, roomId?, quantity, description, isActive }

課程排課（教師管自己的課，管理員管全部）
- GET /api/scheduling/semester[?date]  學期上課起訖與停課日
- GET /api/scheduling/courses[?mine=1]  課程清單（含 weekly 每週固定時間）；GET /api/scheduling/courses/:id  課程與所有時段
- POST /api/scheduling/courses  body { name, code?, preferredRoomId?, description?, weekly?: [{ weekday: 1(週一)–7, startTime, endTime, roomId? }] }
  weekly 會從今天排到學期結束（跳過停課日）。管理員可另外帶 teacherId
- PATCH /api/scheduling/courses/:id  body { name?, code?, preferredRoomId?, description? }；DELETE /api/scheduling/courses/:id（連同所有時段）
- POST /api/scheduling/courses/:id/sessions  body { date, startTime, endTime, roomId?, note?, repeatWeeks?(1–18), wholeSemester?(true=每週到學期結束) }
- PATCH /api/scheduling/sessions/:id  body { date, startTime, endTime, roomId?, note? }  改時間或教室；DELETE /api/scheduling/sessions/:id  刪一次（例如停課）
- GET /api/scheduling/calendar?week=週一日期[&roomId][&teacherId][&teacherName]  週曆
- 管理員：GET /api/scheduling/conflicts[?from&to]  衝突；GET /api/scheduling/teachers；PUT /api/scheduling/courses/:id/teacher body { teacherId|null }
  排課時間 07:00–22:00。暨大節次：${PERIOD_TABLE}

帳號（管理員）
- GET /api/admin/users[?status=pending]；POST /api/admin/users/:id/review body { decision: "approve", role } 或 { decision: "reject", note? }
- PATCH /api/admin/users/:id/role body { role: admin|teacher|user }`;

const INSTRUCTIONS = `這是國立暨南國際大學管理學院的空間查詢、教室與物品預約借用、課程排課系統。
你以授權的使用者身分操作，權限和使用者在網站上完全相同。
- 先用 whoami 確認身分（admin 管理員、teacher 教師、user 一般使用者）。
- 找空教室用 find_free_rooms；看某間教室一週的占用用 room_schedule；其他所有操作用 api_request，端點寫在它的說明裡。
- 會新增、修改、刪除資料的操作（預約、取消、排課、審核），先把內容（教室、日期、時間、事由、物品）整理給使用者確認再送出。
- 使用者說節次（例如「3、4 節」「ef 節」）時，對照節次表換成時間；數字節次不確定對應哪個代碼時先問使用者。
- 失敗時把錯誤訊息照實告訴使用者，不要自己繞過規則。`;

const tools: Tool[] = [
  defineTool({
    name: "whoami",
    title: "我是誰",
    description: "目前授權的使用者：姓名、身分（admin/teacher/user）、審核狀態。",
    inputSchema: z.object({}),
    readOnly: true,
    run: async (_args, api) => expectOk(await api("GET", "/api/auth/me")),
  }),
  defineTool({
    name: "list_rooms",
    title: "教室清單",
    description:
      "列出教室（id、代碼、名稱、容量、樓層、能不能預約）。keyword 比對代碼、名稱與樓層。",
    inputSchema: z.object({
      keyword: z.string().optional().describe("例如「管228」「演講廳」「3F」"),
      bookableOnly: z.boolean().optional().describe("只列開放預約的教室"),
    }),
    readOnly: true,
    run: async (args, api) => {
      const rooms = roomsOf(
        expectOk(
          await api("GET", "/api/rooms", {
            query: { bookable: args.bookableOnly ? "1" : undefined },
          }),
        ),
      );
      const key = args.keyword?.trim().toLowerCase();
      const matched = key
        ? rooms.filter((r) =>
            [r.code, r.name, r.building, r.floorName].join(" ").toLowerCase().includes(key),
          )
        : rooms;
      return { rooms: matched.map(compactRoom) };
    },
  }),
  defineTool({
    name: "find_free_rooms",
    title: "找空教室",
    description:
      "某一天某段時間沒有課程、也沒有已核准預約的開放預約教室。可以限制最少容納人數與關鍵字。",
    inputSchema: z.object({
      date: DateStrSchema.describe("YYYY-MM-DD"),
      startTime: TimeStrSchema.describe("HH:mm"),
      endTime: TimeStrSchema.describe("HH:mm"),
      minCapacity: z.int().min(0).optional(),
      keyword: z.string().optional().describe("比對教室代碼、名稱或樓層"),
    }),
    readOnly: true,
    run: async (args, api) => {
      const rooms = roomsOf(expectOk(await api("GET", "/api/rooms", { query: { bookable: "1" } })));
      const occupancy = occupancyOf(
        expectOk(
          await api("GET", "/api/occupancy", {
            query: { from: args.date, to: addDays(args.date, 1) },
          }),
        ),
      );
      const wanted = {
        start: toInstant(args.date, args.startTime),
        end: toInstant(args.date, args.endTime),
      };
      const busy = new Set(
        occupancy
          .filter((o) => overlaps(wanted, { start: new Date(o.startsAt), end: new Date(o.endsAt) }))
          .map((o) => o.roomId),
      );
      const key = args.keyword?.trim().toLowerCase();
      const free = rooms.filter(
        (r) =>
          !busy.has(r.id) &&
          r.capacity >= (args.minCapacity ?? 0) &&
          (!key || [r.code, r.name, r.building, r.floorName].join(" ").toLowerCase().includes(key)),
      );
      return {
        date: args.date,
        time: `${args.startTime}–${args.endTime}`,
        freeRooms: free.map(compactRoom),
      };
    },
  }),
  defineTool({
    name: "room_schedule",
    title: "教室一週占用",
    description: "某間教室某一週（週一到週日）被課程與已核准預約占用的時段。",
    inputSchema: z.object({
      room: z.string().describe("教室代碼（例如「管228」）或 id"),
      date: DateStrSchema.optional().describe("那一週的任何一天，預設今天"),
    }),
    readOnly: true,
    run: async (args, api) => {
      const room = await resolveRoom(api, args.room);
      const week = weekStartOf(args.date ?? todayInTaipei());
      const occupancy = occupancyOf(
        expectOk(
          await api("GET", "/api/occupancy", {
            query: { roomId: room.id, from: week, to: addDays(week, 7) },
          }),
        ),
      );
      return {
        room: compactRoom(room),
        week: `${week} 起`,
        busy: occupancy.map((o) => ({
          date: taipeiParts(o.startsAt).date,
          time: formatTimeRange(o.startsAt, o.endsAt),
          kind: o.source === "course" ? "課程" : "預約",
          label: o.label,
        })),
      };
    },
  }),
  defineTool({
    name: "api_request",
    title: "呼叫網站 API",
    description: `用使用者的身分呼叫網站 API，網站上能做的事都可以透過這裡完成。\n\n${API_REFERENCE}`,
    inputSchema: z.object({
      method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
      path: z.string().describe("以 /api/ 開頭，例如 /api/booking/bookings/mine"),
      query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      body: z.record(z.string(), z.unknown()).optional().describe("JSON body"),
    }),
    readOnly: false,
    run: async (args, api) => {
      const path = args.path.split("?")[0] ?? "";
      if (!/^\/api\/[\w\-/:.%]+$/.test(path) || path.includes("..")) {
        throw new ToolError("path 必須以 /api/ 開頭");
      }
      if (
        (path.startsWith("/api/auth/") && path !== "/api/auth/me") ||
        path.startsWith("/api/oauth/") ||
        path.endsWith("/media") ||
        path.endsWith("/plan")
      ) {
        throw new ToolError("登入、授權與檔案上傳請在網站上操作");
      }
      return expectOk(await api(args.method, path, { query: args.query, body: args.body }));
    },
  }),
];

const toolList = tools.map((tool) => ({
  name: tool.name,
  title: tool.title,
  description: tool.description,
  inputSchema: z.toJSONSchema(tool.inputSchema, { io: "input" }),
  annotations: {
    title: tool.title,
    readOnlyHint: tool.readOnly,
    destructiveHint: !tool.readOnly,
    openWorldHint: false,
  },
}));

const JsonRpcRequest = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const rpcError = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

async function callTool(params: Record<string, unknown> | undefined, api: Api) {
  const name = typeof params?.name === "string" ? params.name : "";
  const tool = tools.find((t) => t.name === name);
  if (!tool) return null;
  try {
    const result = await tool.invoke(params?.arguments ?? {}, api);
    if ("invalid" in result) {
      return { content: [{ type: "text", text: `參數不正確：${result.invalid}` }], isError: true };
    }
    return { content: [{ type: "text", text: JSON.stringify(result.data) }] };
  } catch (err) {
    if (err instanceof ToolError) {
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
    throw err;
  }
}

export function createMcpRoutes(callApi: CallApi) {
  return new Hono<AppEnv>()
    .use(
      "/mcp",
      cors({
        origin: "*",
        allowHeaders: ["authorization", "content-type", "mcp-protocol-version", "mcp-session-id"],
        exposeHeaders: ["www-authenticate", "mcp-session-id"],
      }),
    )
    .post("/mcp", async (c) => {
      const authorization = c.req.header("authorization");
      const token = bearerToken(authorization);
      const user = token ? await validateAccessToken(c.var.db, token) : null;
      if (!authorization || !user) {
        const metadata = oauthUrls(c.var.config.appOrigin).resourceMetadata;
        c.header(
          "www-authenticate",
          `Bearer resource_metadata="${metadata}"${token ? ', error="invalid_token"' : ""}`,
        );
        return c.json(rpcError(null, -32001, "請先授權：連線時會開啟網站登入頁"), 401);
      }

      const raw: unknown = await c.req.json().catch(() => undefined);
      const parsed = JsonRpcRequest.safeParse(raw);
      if (!parsed.success) return c.json(rpcError(null, -32600, "不是有效的 JSON-RPC 請求"), 400);
      const { id, method, params } = parsed.data;
      // 通知（沒有 id）不用回應
      if (id === undefined) return c.body(null, 202);

      const api = apiClient(callApi, authorization);
      switch (method) {
        case "initialize": {
          const requested =
            typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
          return c.json({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: PROTOCOL_VERSIONS.includes(requested)
                ? requested
                : PROTOCOL_VERSIONS[0],
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: "ncnu-class", title: "暨大管院空間系統", version: "1.0.0" },
              instructions: INSTRUCTIONS,
            },
          });
        }
        case "ping":
          return c.json({ jsonrpc: "2.0", id, result: {} });
        case "tools/list":
          return c.json({ jsonrpc: "2.0", id, result: { tools: toolList } });
        case "tools/call": {
          const result = await callTool(params, api);
          if (!result) return c.json(rpcError(id, -32602, "沒有這個工具"));
          return c.json({ jsonrpc: "2.0", id, result });
        }
        case "resources/list":
          return c.json({ jsonrpc: "2.0", id, result: { resources: [] } });
        case "prompts/list":
          return c.json({ jsonrpc: "2.0", id, result: { prompts: [] } });
        default:
          return c.json(rpcError(id, -32601, `不支援的方法：${method}`));
      }
    })
    .on(["GET", "DELETE"], "/mcp", (c) => {
      c.header("allow", "POST");
      return c.body(null, 405);
    });
}
