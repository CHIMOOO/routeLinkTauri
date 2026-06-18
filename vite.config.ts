import { defineConfig } from "vite";

// Tauri 期望前端运行在固定端口 1420
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  clearScreen: false,
  server: {
    // 固定走 IPv4，避免 Windows 上 localhost 解析到 ::1 导致 Tauri 探测不到 dev server
    host: host || "127.0.0.1",
    port: 1420,
    strictPort: true,
    hmr: host
      ? { protocol: "ws", host, port: 1421 }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    target: "es2021",
    minify: "esbuild",
    sourcemap: false,
  },
});
