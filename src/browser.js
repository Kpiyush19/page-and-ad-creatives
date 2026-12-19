/* A headless browser for reading sites and taking screenshots. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

export const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function launch() {
  try {
    return await chromium.launch();
  } catch {
    // Use a browser Playwright already downloaded, else the installed Chrome.
    const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
    const shells = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse() : [];
    for (const dir of shells) {
      for (const arch of ["mac-arm64", "mac-x64"]) {
        const exe = path.join(cache, dir, `chrome-headless-shell-${arch}/chrome-headless-shell`);
        if (fs.existsSync(exe)) return chromium.launch({ executablePath: exe });
      }
    }
    return chromium.launch({ channel: "chrome" });
  }
}

const mime = (b) => (b[0] === 0x89 ? "image/png" : b[0] === 0xff ? "image/jpeg" : b.subarray(8, 12).toString() === "WEBP" ? "image/webp" : b.subarray(0, 3).toString() === "GIF" ? "image/gif" : b.subarray(4, 12).toString().includes("ftypavif") ? "image/avif" : /<svg/i.test(b.subarray(0, 2000).toString()) ? "image/svg+xml" : null);

export const dataUrl = (buf) => { const t = mime(buf); return t ? `data:${t};base64,${buf.toString("base64")}` : null; };
export const extOf = (buf) => ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/svg+xml": "svg" }[mime(buf)] || null);

/** A small JPEG of an image, plus what it looks like: size, how light its
    visible pixels are, and how much of it is see-through. */
export async function inspect(page, buf, max = 560) {
  const src = dataUrl(buf);
  if (!src) return null;
  const r = await page.evaluate(async ({ src, max }) => {
    const img = new Image();
    const ok = await new Promise((res) => { img.onload = () => res(true); img.onerror = () => res(false); img.src = src; });
    if (!ok) return null;
    const nw = img.naturalWidth || 300;
    const nh = img.naturalHeight || 150;
    const k = Math.min(1, max / Math.max(nw, nh));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(nw * k));
    c.height = Math.max(1, Math.round(nh * k));
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let lum = 0, n = 0, clear = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 40) { clear++; continue; }
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      lum += 0.2126 * f(px[i]) + 0.7152 * f(px[i + 1]) + 0.0722 * f(px[i + 2]);
      n++;
    }
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = n && lum / n > 0.6 && clear > n ? "#222" : "#fff";
    g.fillRect(0, 0, c.width, c.height);
    return { width: nw, height: nh, lum: n ? lum / n : 1, clear: clear / (px.length / 4), jpeg: c.toDataURL("image/jpeg", 0.82).split(",")[1] };
  }, { src, max }).catch(() => null);
  return r && { ...r, jpeg: Buffer.from(r.jpeg, "base64") };
}

/** A screenshot without its empty margin: the box around everything that
    differs from the background, with a little room left around it. */
export async function trim(page, buf, room = 0.035) {
  const src = dataUrl(buf);
  if (!src) return buf;
  const out = await page.evaluate(async ({ src, room }) => {
    const img = new Image();
    const ok = await new Promise((res) => { img.onload = () => res(true); img.onerror = () => res(false); img.src = src; });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!ok || w < 40 || h < 40) return null;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    const at = (x, y) => { const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
    const corners = [at(2, 2), at(w - 3, 2), at(2, h - 3), at(w - 3, h - 3)];
    const bg = [0, 1, 2].map((k) => corners.map((p) => p[k]).sort((a, b) => a - b)[1]);
    let l = w, t = h, r = -1, b = -1;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      // A faint glow is still background; a card, a word or an icon is not.
      if (Math.max(Math.abs(px[i] - bg[0]), Math.abs(px[i + 1] - bg[1]), Math.abs(px[i + 2] - bg[2])) < 28) continue;
      if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
    }
    if (r - l < 40 || b - t < 40) return null;
    const m = Math.round(Math.max(r - l, b - t) * room);
    l = Math.max(0, l - m); t = Math.max(0, t - m); r = Math.min(w, r + m); b = Math.min(h, b + m);
    if ((r - l) * (b - t) > w * h * 0.93) return null;
    const o = document.createElement("canvas");
    o.width = r - l; o.height = b - t;
    o.getContext("2d").drawImage(c, l, t, r - l, b - t, 0, 0, r - l, b - t);
    return o.toDataURL("image/png").split(",")[1];
  }, { src, room }).catch(() => null);
  return out ? Buffer.from(out, "base64") : buf;
}

/** Scroll through a page so lazy images load, then go back to the top. */
export async function settle(page, steps = 14) {
  await page.evaluate(async (steps) => {
    for (let i = 0; i < steps; i++) {
      window.scrollBy(0, window.innerHeight * 0.8);
      await new Promise((r) => setTimeout(r, 120));
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) break;
    }
    window.scrollTo(0, 0);
  }, steps).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
}
