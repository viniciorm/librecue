import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const standalonePath = resolve(
  import.meta.dirname,
  "../apps/web/dist/standalone/openprompter.html"
);

if (!existsSync(standalonePath)) {
  console.error(`[verify-singlefile] FAIL: Missing artifact at ${standalonePath}`);
  process.exit(1);
}

const html = readFileSync(standalonePath, "utf8");
const sizeBytes = statSync(standalonePath).size;

const errors = [];

if (sizeBytes < 500) {
  errors.push(`Artifact suspiciously small (${sizeBytes} bytes).`);
}

// 1. Verificar que no existan scripts externos ni hojas de estilo externas
if (/<script\b[^>]*\bsrc\s*=/i.test(html)) {
  errors.push("Found external <script src=...> tag; standalone HTML must inline all JS.");
}

if (/<link\b[^>]*\brel\s*=\s*["'](?:stylesheet|modulepreload)["']/i.test(html)) {
  errors.push(
    "Found external stylesheet or modulepreload <link>; standalone HTML must be self-contained."
  );
}

// 2. Verificar que no existan URLs a CDNs o fuentes externas
if (
  /https?:\/\/(?:cdn\.|unpkg\.com|jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)/i.test(
    html
  )
) {
  errors.push("Found external CDN or remote font reference.");
}

// 3. Verificar ausencia total de branding heredado (TRAMA / CulturaGO / Stellar)
if (/\b(?:TRAMA|CulturaGO|Stellar|Trustless\s*Work)\b/i.test(html)) {
  errors.push("Found legacy branding/script leakage (TRAMA/CulturaGO/Stellar) in build output.");
}

if (errors.length > 0) {
  console.error("[verify-singlefile] FAIL:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[verify-singlefile] PASS: openprompter.html is 100% self-contained (${(sizeBytes / 1024).toFixed(2)} KB, zero external assets, zero legacy branding).`
);
