import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SPA only: no SSR (ARCH §4.5 / §13.8, TT §3).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 }
});
