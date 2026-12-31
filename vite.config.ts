import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    command === "serve" &&
      mode === "reader-test" && {
        name: "reader-test",
        configureServer(server) {
          server.ws.on("test:result", ({ text }) =>
            console.log("Reader UI", text),
          );
        },
        transformIndexHtml: () => [
          {
            tag: "script",
            attrs: { type: "module", src: "/tests/reader-ui.js" },
            injectTo: "body" as const,
          },
        ],
      },
  ],
  server: { port: 1420, strictPort: true },
  build: { target: "safari15" },
}));
