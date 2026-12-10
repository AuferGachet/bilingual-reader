import { defineConfig } from "vite";
export default defineConfig({
  base: "/reader/",
  server: { port: 3030, proxy: { "/reader/api": "http://127.0.0.1:3031" } },
});
