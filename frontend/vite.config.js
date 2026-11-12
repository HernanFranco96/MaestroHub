import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const proxyTarget =
  process.env.VITE_DEV_PROXY_TARGET || "http://localhost:3000";

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    proxy: {
      // Sin changeOrigin: el backend compara Host con Origin para aceptar escrituras y Socket.IO.
      "/api": { target: proxyTarget },
      "/socket.io": { target: proxyTarget, ws: true },
    },
  },
  // Sin fuentes en data: (la CSP no las permite): todo archivo del build se sirve como archivo.
  build: { assetsInlineLimit: 0 },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": "/src",
    },
  },
});
