/** 帳號與 session。擁有者：整合者。 */
import { sql } from "drizzle-orm";
import {
  customType,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { ROLES, USER_STATUSES } from "@class/shared/permissions";

export const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

export const roleEnum = pgEnum("role", ROLES);
export const userStatusEnum = pgEnum("user_status", USER_STATUSES);
export const requestedRoleEnum = pgEnum("requested_role", ["user", "teacher"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
export { timestamps };

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  lineUserId: text("line_user_id").notNull().unique(),
  lineDisplayName: text("line_display_name").notNull(),
  linePictureUrl: text("line_picture_url"),
  name: text("name"),
  affiliation: text("affiliation"),
  phone: text("phone"),
  requestedRole: requestedRoleEnum("requested_role"),
  role: roleEnum("role").notNull().default("user"),
  status: userStatusEnum("status").notNull().default("unregistered"),
  reviewNote: text("review_note"),
  reviewedBy: uuid("reviewed_by"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  ...timestamps,
});

export const sessions = pgTable(
  "sessions",
  {
    /** token 的前半段（公開識別碼） */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** SHA-256(token 的後半段)。原始 secret 不存 */
    secretHash: bytea("secret_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

/** 透過 OAuth 動態註冊（或 Client ID Metadata Document）連進來的 AI 工具 */
export const oauthClients = pgTable("oauth_clients", {
  /** 動態註冊時是隨機字串；用 metadata document 時是那份文件的 https 網址 */
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 使用者授權某個 AI 工具代表自己操作：一筆就是一個連線，可以在「AI 連線」頁撤銷。
 * 授權碼、access token、refresh token 都只存 SHA-256 雜湊。
 */
export const oauthGrants = pgTable(
  "oauth_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: bytea("code_hash"),
    codeChallenge: text("code_challenge"),
    redirectUri: text("redirect_uri"),
    codeExpiresAt: timestamp("code_expires_at", { withTimezone: true }),
    accessHash: bytea("access_hash"),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
    refreshHash: bytea("refresh_hash"),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("oauth_grants_user_id_idx").on(t.userId),
    uniqueIndex("oauth_grants_code_hash_idx").on(t.codeHash),
    uniqueIndex("oauth_grants_access_hash_idx").on(t.accessHash),
    uniqueIndex("oauth_grants_refresh_hash_idx").on(t.refreshHash),
  ],
);
