import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const rootDir = resolve(import.meta.dirname, "..");
const webDistDir = resolve(rootDir, "apps/web/dist/web");
const standaloneSrcPath = resolve(rootDir, "apps/web/dist/standalone/openprompter.html");
const landingTemplatePath = resolve(rootDir, "site/index.html");
const ogImageSrcPath = resolve(rootDir, "docs/assets/og-image.png");
const screenshotsSrcDir = resolve(rootDir, "docs/assets/screenshots");
const outDir = resolve(rootDir, "dist/site");

function resolvePublicSiteOrigin() {
  const explicit = process.env.PUBLIC_SITE_ORIGIN?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "https://viniciorm.github.io/openprompter";
}

const standaloneBytes = await readFile(standaloneSrcPath);
const standaloneSha256 = createHash("sha256").update(standaloneBytes).digest("hex").toUpperCase();

await rm(outDir, { recursive: true, force: true });
await mkdir(resolve(outDir, "app"), { recursive: true });
await mkdir(resolve(outDir, "screenshots"), { recursive: true });

// 1. Copy compiled modular Web Teleprompter into /app/
await cp(webDistDir, resolve(outDir, "app"), { recursive: true });

// 2. Copy byte-identical standalone offline openprompter.html into /openprompter.html
await cp(standaloneSrcPath, resolve(outDir, "openprompter.html"));

// 3. Copy Open Graph card (1200x630) and real UI screenshots
await cp(ogImageSrcPath, resolve(outDir, "og-image.png"));
await cp(screenshotsSrcDir, resolve(outDir, "screenshots"), { recursive: true });

// 4. Render bilingual landing page at /index.html with verified SHA-256 and canonical OG origin
const siteOrigin = resolvePublicSiteOrigin();
const rawLanding = await readFile(landingTemplatePath, "utf8");
const renderedLanding = rawLanding
  .replaceAll("__PUBLIC_SITE_ORIGIN__", siteOrigin)
  .replaceAll("__STANDALONE_SHA256__", standaloneSha256);

await writeFile(resolve(outDir, "index.html"), renderedLanding, "utf8");
await writeFile(resolve(outDir, ".nojekyll"), "", "utf8");

// 5. Verify byte-for-byte SHA-256 parity of copied standalone openprompter.html
const copiedBytes = await readFile(resolve(outDir, "openprompter.html"));
const copiedSha256 = createHash("sha256").update(copiedBytes).digest("hex").toUpperCase();
if (copiedSha256 !== standaloneSha256) {
  throw new Error(`SHA-256 mismatch on dist/site/openprompter.html: ${copiedSha256}`);
}

console.log(
  `[build-public-site] OK -> dist/site (origin=${siteOrigin}, openprompter.html SHA-256=${copiedSha256})`
);
