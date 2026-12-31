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
