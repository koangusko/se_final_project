import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = process.env.API_URL ?? "http://localhost:3000";

export default defineConfig({
  plugins: [
    // 必須在 react() 前面
    tanstackRouter({ target: "react", autoCodeSplitting: true, quoteStyle: "double" }),
    react(),
    tailwindcss(),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: api },
      "/media": { target: api },
      // AI 連線：MCP 與 OAuth（/oauth/authorize 是前端頁面，不轉）
      "/mcp": { target: api },
      "/oauth/register": { target: api },
      "/oauth/token": { target: api },
      "/.well-known": { target: api },
      "/llms.txt": { target: api },
    },
  },
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 1200,
  },
});
