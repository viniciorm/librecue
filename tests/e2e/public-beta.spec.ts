import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, resolve, sep } from "node:path";
import { expect, test } from "@playwright/test";

const siteDir = resolve(import.meta.dirname, "../../dist/site");
const standaloneDistPath = resolve(
  import.meta.dirname,
  "../../apps/web/dist/standalone/librecue.html"
);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

function startStaticSiteServer(): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolveServer, rejectServer) => {
    const srv = createServer(async (req, res) => {
      try {
        const u = new URL(req.url ?? "/", "http://127.0.0.1");
        let rel = decodeURIComponent(u.pathname).replace(/^\/+/, "");
        if (!rel || rel.endsWith("/")) {
          rel = `${rel}index.html`;
        }
        const candidate = resolve(siteDir, rel);
        const rootWithSep = siteDir.endsWith(sep) ? siteDir : `${siteDir}${sep}`;
        if (!candidate.startsWith(rootWithSep)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        const st = await stat(candidate);
        if (!st.isFile()) {
          res.writeHead(404);
          res.end("Not Found");
          return;
        }
        const bytes = await readFile(candidate);
        const ext = extname(candidate).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME[ext] ?? "application/octet-stream",
          "Content-Length": bytes.byteLength
        });
        res.end(bytes);
      } catch {
        res.writeHead(404);
        res.end("Not Found");
      }
    });
    srv.once("error", rejectServer);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        rejectServer(new Error("Could not bind ephemeral static server"));
        return;
      }
      resolveServer({ server: srv, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test.describe("Public Beta v0.2.1 — Unauthenticated Session Verification (Landing, OG Metadata, HTML Download & Web Permissions)", () => {
  test("serves bilingual ES/EN landing, validates 1200x630 Open Graph card, downloads verified librecue.html, and grants camera/mic in web app from an unauthenticated session", async ({
    browser
  }, testInfo) => {
    test.skip(!existsSync(siteDir), "dist/site not built yet");

    const { server, baseUrl } = await startStaticSiteServer();
    const expectedBytes = await readFile(standaloneDistPath);
    const expectedSha256 = createHash("sha256").update(expectedBytes).digest("hex").toUpperCase();

    const cleanContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      locale: "es-ES"
    });

    try {
      const page = await cleanContext.newPage();
      const externalRequests: string[] = [];
      page.on("request", (req) => {
        const u = req.url();
        if ((u.startsWith("http://") || u.startsWith("https://")) && !u.startsWith(baseUrl)) {
          externalRequests.push(u);
        }
      });

      // 1. Verificar landing pública en sesión limpia sin autenticar (ES y EN + taglines + cero CDNs)
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await expect(page).toHaveTitle(/LibreCue — Your words\. Your voice\. Your freedom\./);
      await expect(page.locator(".tagline-kicker")).toContainText(
        "Tus palabras. Tu voz. Tu libertad."
      );
      await page.click("#btn-en");
      await expect(page.locator(".tagline-kicker")).toContainText(
        "Your words. Your voice. Your freedom."
      );
      expect(externalRequests).toEqual([]);

      // 2. Verificar metadatos Open Graph / Twitter Card y dimensiones exactas 1200x630 de og-image.png
      const ogMeta = await page.evaluate(() => {
        const meta = (sel: string) =>
          document.querySelector<HTMLMetaElement>(sel)?.getAttribute("content") ?? "";
        return {
          ogTitle: meta('meta[property="og:title"]'),
          ogImage: meta('meta[property="og:image"]'),
          ogWidth: meta('meta[property="og:image:width"]'),
          ogHeight: meta('meta[property="og:image:height"]'),
          twitterCard: meta('meta[name="twitter:card"]')
        };
      });
      expect(ogMeta.ogTitle).toContain("LibreCue");
      expect(ogMeta.ogImage).toContain("/og-image.png");
      expect(ogMeta.ogWidth).toBe("1200");
      expect(ogMeta.ogHeight).toBe("630");
      expect(ogMeta.twitterCard).toBe("summary_large_image");

      const ogDimensions = await page.evaluate(async (imgUrl) => {
        const img = new Image();
        img.src = imgUrl;
        await img.decode();
        return { width: img.naturalWidth, height: img.naturalHeight };
      }, `${baseUrl}/og-image.png`);
      expect(ogDimensions).toEqual({ width: 1200, height: 630 });

      // 3. Comprobar descarga directa de librecue.html desde la landing y coincidencia exacta de SHA-256
      await expect(page.getByTestId("landing-sha256")).toContainText(expectedSha256);
      const [landingDownload] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("landing-download-html").click()
      ]);
      expect(landingDownload.suggestedFilename()).toBe("librecue.html");
      const downloadedPath = await landingDownload.path();
      if (!downloadedPath) throw new Error("Missing downloaded librecue.html path");
      const dlBytes = await readFile(downloadedPath);
      const dlSha256 = createHash("sha256").update(dlBytes).digest("hex").toUpperCase();
      expect(dlSha256).toBe(expectedSha256);

      // 4. Navegar a "Abrir teleprompter" (./app/) en la sesión sin autenticar y verificar app web + permisos de cámara/micrófono
      await page.getByTestId("landing-open-app-hero").click();
      await expect(page.locator("h1.brand-title")).toHaveText("LibreCue");

      if (testInfo.project.name.includes("chromium")) {
        await page.getByTestId("tab-studio").click();
        await page.getByTestId("enable-devices-btn").click();
        await expect(page.getByTestId("prepare-recording-btn")).toBeEnabled();
      }
    } finally {
      await cleanContext.close();
      await new Promise<void>((res) => server.close(() => res()));
    }
  });
});
