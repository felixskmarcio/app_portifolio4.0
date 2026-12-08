import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  // caminhos relativos: o build roda em qualquer pasta/host estático
  base: "./",
  build: {
    target: "es2022",
    cssMinify: true,
    sourcemap: false,
    chunkSizeWarningLimit: 300,
    rollupOptions: {
      input: {
        // site público; o dashboard privado /vagas é a 2ª entrada.
        main: resolve(import.meta.dirname, "index.html"),
        vagas: resolve(import.meta.dirname, "vagas/index.html"),
      },
    },
  },
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173 },
});
