import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";

/**
 * HTML -> PDF through headless Chromium, which shapes Hindi (Devanagari)
 * correctly. Fonts are embedded from @fontsource/noto-sans-devanagari so the
 * output does not depend on fonts installed on the server.
 */
export type PaperSize = "A4" | "A5" | "THERMAL_80";

let browser: Promise<Browser> | null = null;
let fontCss: Promise<string> | null = null;

async function getBrowser(): Promise<Browser> {
  browser ??= chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  return browser;
}

async function fonts(): Promise<string> {
  fontCss ??= (async () => {
    const dir = path.resolve("node_modules/@fontsource/noto-sans-devanagari/files");
    const faces: string[] = [];
    for (const weight of [400, 700]) {
      for (const subset of ["devanagari", "latin", "latin-ext"]) {
        const file = path.join(dir, `noto-sans-devanagari-${subset}-${weight}-normal.woff2`);
        try {
          const b64 = (await readFile(file)).toString("base64");
          faces.push(`@font-face{font-family:"Setu Noto";font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format("woff2");}`);
        } catch {
          /* subset not shipped */
        }
      }
    }
    return faces.join("\n");
  })();
  return fontCss;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function renderPdf(bodyHtml: string, size: PaperSize = "A4", extraCss = ""): Promise<Uint8Array> {
  const css = await fonts();
  const pageCss = size === "THERMAL_80" ? "@page{size:80mm auto;margin:3mm}" : `@page{size:${size};margin:12mm}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}${pageCss}
    *{box-sizing:border-box}body{font-family:"Setu Noto",sans-serif;font-size:${size === "THERMAL_80" ? 10 : 11.5}pt;color:#000;margin:0}
    h1{font-size:15pt;margin:0}h2{font-size:12pt;margin:10px 0 4px}table{width:100%;border-collapse:collapse}
    th,td{border-bottom:1px solid #999;padding:3px 4px;text-align:left;vertical-align:top}.r{text-align:right}.muted{color:#444}
    .hdr{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px}
    .box{border:1px solid #000;padding:6px;margin:6px 0}.allergy{border:2px solid #000;padding:4px;font-weight:700}${extraCss}</style></head>
    <body>${bodyHtml}</body></html>`;
  const b = await getBrowser();
  const context = await b.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    // No network: everything is inline.
    await page.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf(
      size === "THERMAL_80" ? { width: "80mm", printBackground: true, preferCSSPageSize: true } : { format: size, printBackground: true, preferCSSPageSize: true },
    );
    return new Uint8Array(pdf);
  } finally {
    await context.close();
  }
}

export async function closePdfBrowser() {
  if (browser) await (await browser).close();
  browser = null;
}
