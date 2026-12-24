/**
 * 匯入平面圖、教室在圖上的位置、教室照片。要先執行過 seed.ts。可以重複執行。
 *
 *   本機：pnpm db:media
 *   正式：docker exec class-app-1 node apps/api/src/cli/import-media.ts
 *
 * 圖片在 seed-data/media/，對應關係在 seed-data/media/manifest.json。
 */
import { createDb } from "../db/client.ts";
import { rooms } from "../db/schema/index.ts";
import { loadConfig } from "../env.ts";
import { importSeedMedia } from "./media/import.ts";

const config = loadConfig();
const handle = await createDb(config);
await handle.migrate();

if ((await handle.db.$count(rooms)) === 0) {
  console.error("資料庫裡還沒有教室，先執行 pnpm db:seed");
  await handle.close();
  process.exit(1);
}

const n = await importSeedMedia(handle.db, config.mediaDir);
console.log(`平面圖 ${n.floors} 張、教室位置 ${n.positions} 間、照片 ${n.photos} 張`);
await handle.close();
