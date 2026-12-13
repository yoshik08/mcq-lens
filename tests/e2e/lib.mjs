// Shared helpers for the browser tests.
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const extPath = path.resolve(here, '../../.output/chrome-mv3');
export const artifacts = path.join(here, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
export const MAGENTA = '#ff00ff';

export function findChromium() {
  try { const p = chromium.executablePath(); if (fs.existsSync(p)) return p; } catch {}
  const pw = path.join(os.homedir(), 'AppData/Local/ms-playwright');
  if (!fs.existsSync(pw)) return undefined;
  for (const d of fs.readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
    const p = path.join(pw, d, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(p)) return p;
  }
}

/** Launch Chromium with the built extension. headed=true puts the window off-screen. */
export async function launch({ headed = false } = {}) {
  if (!fs.existsSync(path.join(extPath, 'manifest.json'))) throw new Error('Build first: npm run build');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-lens-e2e-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: findChromium(),
    headless: !headed,
    viewport: { width: 1100, height: 800 },
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      ...(headed ? ['--window-position=-20000,-20000', '--disable-features=CalculateNativeWinOcclusion'] : []),
    ],
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const close = async () => {
    await context.close().catch(() => {});
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };
  return { context, sw, close };
}

export function settingsSetter(getSw) {
  return (patch) =>
    getSw().evaluate(async (p) => {
      const cur = (await chrome.storage.local.get('settings')).settings ?? {};
      await chrome.storage.local.set({ settings: { ...cur, ...p } });
    }, patch);
}

export function reporter() {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok: !!ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  };
  return { results, check, failed: () => results.filter((r) => !r.ok).length };
}

// ---------- tiny PNG decoder (8-bit RGB/RGBA, non-interlaced: what Chromium emits)
export function decodePng(buf) {
  let pos = 8, w = 0, h = 0, ct = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let p = v;
      if (f === 1) p = v + a;
      else if (f === 2) p = v + b;
      else if (f === 3) p = v + ((a + b) >> 1);
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[y * stride + x] = p & 255;
    }
  }
  return { w, h, px: (x, y) => { const i = (Math.round(y) * w + Math.round(x)) * bpp; return [out[i], out[i + 1], out[i + 2]]; } };
}

export const isMagenta = ([r, g, b]) => r > 170 && b > 170 && g < 120;

/** True when the overlay box border is drawn just left of the element. */
export async function isHighlighted(page, locator) {
  // pages that re-render can detach the node mid-check: treat as "not this sample"
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 3000 });
  } catch {
    return false;
  }
  await page.waitForTimeout(120);
  const box = await locator.boundingBox({ timeout: 1000 }).catch(() => null);
  if (!box) return false;
  const img = decodePng(await page.screenshot());
  // the box's 2px border starts 4px left of the element; sample a few rows
  const x = box.x - 3;
  const ys = [0.3, 0.5, 0.7].map((f) => box.y + box.height * f);
  return ys.filter((y) => isMagenta(img.px(x, y))).length >= 2;
}

export async function waitHighlighted(page, locator, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await isHighlighted(page, locator)) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

