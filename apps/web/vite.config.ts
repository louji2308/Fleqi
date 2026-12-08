import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SPA only: no SSR (ARCH §4.5 / §13.8, TT §3).
// `/v1` is proxied to the product API in development, so the browser calls a
// same-origin path and the SPA needs no server imports at runtime.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/v1": {
        target: "http://localhost:4000",
        changeOrigin: true
      }
    }
  }
});
