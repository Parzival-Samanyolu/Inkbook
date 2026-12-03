// pdf.js loader + cropped rendering of question regions.
import * as pdfjsLib from '../node_modules/pdfjs-dist/build/pdf.mjs';
export { pdfjsLib };
const base = new URL('../node_modules/pdfjs-dist/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'build/pdf.worker.mjs';

export function loadPdf(data) {
  return pdfjsLib.getDocument({
    data: data.slice(0), cMapUrl: base + 'cmaps/', cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/', isEvalSupported: false,
  }).promise;
}

export const RENDER_SCALE = 3; // pixels per PDF point (sharp on Retina)

// Renders pages on demand and keeps a few in memory.
export class PageCache {
  constructor(docs) { this.docs = docs; this.cache = new Map(); this.limit = 14; }
  async page(file, n) {
    const key = file + ':' + n;
    if (this.cache.has(key)) { const v = this.cache.get(key); this.cache.delete(key); this.cache.set(key, v); return v; }
    const p = (async () => {
      const page = await this.docs[file].getPage(n);
      const vp = page.getViewport({ scale: RENDER_SCALE });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      return c;
    })();
    this.cache.set(key, p);
    while (this.cache.size > this.limit) this.cache.delete(this.cache.keys().next().value);
    return p;
  }
  // Crop one or more boxes (in PDF points) into a single canvas, blanking masks and trimming white margins.
  async crop(file, segs, masks = [], { trim = true } = {}) {
    const S = RENDER_SCALE, parts = [];
    for (const s of segs) {
      const src = await this.page(file, s.page);
      const sx = Math.max(0, Math.floor(s.x0 * S)), sy = Math.max(0, Math.floor(s.y0 * S));
      const w = Math.min(src.width - sx, Math.ceil((s.x1 - s.x0) * S)), h = Math.min(src.height - sy, Math.ceil((s.y1 - s.y0) * S));
      if (w <= 0 || h <= 0) continue;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(src, sx, sy, w, h, 0, 0, w, h);
      ctx.fillStyle = '#fff';
      for (const m of masks) if (m.page === s.page) ctx.fillRect(m.x0 * S - sx, m.y0 * S - sy, (m.x1 - m.x0) * S, (m.y1 - m.y0) * S);
      parts.push(trim ? trimCanvas(c) : c);
    }
    const valid = parts.filter(Boolean);
    if (!valid.length) { const c = document.createElement('canvas'); c.width = c.height = 1; c.dataset.empty = '1'; return c; }
    if (valid.length === 1) return valid[0];
    const gap = 8 * S, W = Math.max(...valid.map(c => c.width)), H = valid.reduce((a, c) => a + c.height, 0) + gap * (valid.length - 1);
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const ctx = out.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    let y = 0; for (const c of valid) { ctx.drawImage(c, 0, y); y += c.height + gap; }
    return out;
  }
}

function trimCanvas(c) {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const { data, width: w, height: h } = ctx.getImageData(0, 0, c.width, c.height);
  const ink = i => data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235;
  let top = -1, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) {
    let any = false;
    for (let x = 0; x < w; x++) if (ink((y * w + x) * 4)) { any = true; if (x < left) left = x; if (x > right) right = x; }
    if (any) { if (top < 0) top = y; bottom = y; }
  }
  if (top < 0) return null;
  const pad = 6 * RENDER_SCALE / 3;
  top = Math.max(0, top - pad); bottom = Math.min(h - 1, bottom + pad);
  left = Math.max(0, left - pad); right = Math.min(w - 1, right + pad);
  const out = document.createElement('canvas'); out.width = right - left + 1; out.height = bottom - top + 1;
  out.getContext('2d').drawImage(c, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
