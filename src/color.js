/* Small colour helpers on [r,g,b] arrays and #hex. */
export const toRgb = (h) => { const s = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)); };
export const toHex = (c) => `#${c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const lum = (h) => { const [r, g, b] = toRgb(h); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
export const mix = (a, b, t) => { const x = toRgb(a), y = toRgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
export const saturation = (h) => { const c = toRgb(h); const hi = Math.max(...c); return hi ? (hi - Math.min(...c)) / hi : 0; };
/** Move `fg` toward black or white until it reads on `bg`. */
export function readable(fg, bg, min = 4.5) {
  const toward = lum(bg) > 0.4 ? "#000000" : "#ffffff";
  for (let t = 0; t <= 1.001; t += 0.05) { const c = mix(fg, toward, t); if (contrast(c, bg) >= min) return c; }
  return toward;
}
export const onColor = (bg, prefer) => {
  if (prefer && contrast(prefer, bg) >= 3) return prefer; // their own button text, if it can be read
  return contrast("#ffffff", bg) >= contrast("#111111", bg) || contrast("#ffffff", bg) >= 4.5 ? "#ffffff" : "#111111";
};
