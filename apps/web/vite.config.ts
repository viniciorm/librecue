import { copyFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

function renameStandaloneArtifact(): Plugin {
  return {
    name: "openprompter-rename-standalone",
    closeBundle() {
      const outDir = resolve(import.meta.dirname, "dist/standalone");
      const srcHtml = resolve(outDir, "index.html");
      const targetHtml = resolve(outDir, "openprompter.html");
      if (existsSync(srcHtml)) {
        renameSync(srcHtml, targetHtml);
      }
      const webPublicCopyDir = resolve(import.meta.dirname, "dist/web");
      if (existsSync(targetHtml) && existsSync(webPublicCopyDir)) {
        mkdirSync(webPublicCopyDir, { recursive: true });
        copyFileSync(targetHtml, resolve(webPublicCopyDir, "openprompter.html"));
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const isSingleFile = mode === "singlefile";

  return {
    base: "./",
    plugins: isSingleFile ? [viteSingleFile(), renameStandaloneArtifact()] : [],
    build: {
      outDir: isSingleFile ? "dist/standalone" : "dist/web",
      emptyOutDir: true,
      assetsInlineLimit: isSingleFile ? 100_000_000 : 4096,
      cssCodeSplit: !isSingleFile
    }
  };
});
