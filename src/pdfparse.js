// Reads a PDF's text layout and turns it into questions, without the user marking anything.
// Supports: numbered questions (1, 2, 3 … resetting to 1 for each new module), one- or two-column pages,
// questions that run across columns/pages, A–D choices (stacked or side by side), grid-in questions,
// answer-key pages, and College Board question-bank exports ("Question ID …" / "Correct Answer: …").
// Pages with no readable text (scans) fall back to one page = one question.
import { pdfjsLib, loadPdf } from './pdf.js';

const CHOICE_RE = /^\(?([A-D])\s?[).:]\s*/;
const FURNITURE_RE = /^(stop|continue|go on|go on to the next page|unauthorized|©|copyright|page \d+)/i;
const SECTION_BREAK_RE = /^(stop\b|module\s*\d|section\s*\d|reading and writing\b|math\b|directions\b|answer key|answers?\b)/i;
const KEY_HEAD_RE = /^\s*(answer\s+key|answer\s+keys|answers|answer\s+explanations?|answers?\s+and\s+explanations?|scoring\s+key)\b/i;

// ---------- text layout ----------
function itemsToLines(items, viewport) {
  const its = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const t = pdfjsLib.Util.transform(viewport.transform, it.transform);
    const fh = Math.hypot(t[2], t[3]) || it.height || 10;
    const x = t[4], base = t[5];
    const w = it.width * viewport.scale;
    its.push({ str: it.str, x0: x, x1: x + w, base, fh, top: base - fh * 0.85, bottom: base + fh * 0.22 });
  }
  its.sort((a, b) => a.base - b.base || a.x0 - b.x0);
  const rows = [];
  for (const it of its) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(it.base - r.base) < Math.max(r.fh, it.fh) * 0.5) { r.items.push(it); r.fh = Math.max(r.fh, it.fh); }
    else rows.push({ base: it.base, fh: it.fh, items: [it] });
  }
  const lines = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x0 - b.x0);
    let cur = null;
    for (const it of r.items) {
      const gap = cur ? it.x0 - cur.x1 : 0;
      if (!cur || gap > Math.max(2.2 * r.fh, 22)) {
        cur = { items: [], text: '', x0: it.x0, x1: it.x1, top: it.top, bottom: it.bottom, fh: r.fh, base: r.base };
        lines.push(cur);
      } else if (gap > it.fh * 0.12 && !cur.text.endsWith(' ') && !it.str.startsWith(' ')) cur.text += ' ';
      cur.items.push(it);
      cur.text += it.str;
      cur.x1 = Math.max(cur.x1, it.x1); cur.top = Math.min(cur.top, it.top); cur.bottom = Math.max(cur.bottom, it.bottom);
    }
  }
  for (const l of lines) l.text = l.text.replace(/\s+/g, ' ').trim();
  return lines.filter(l => l.text);
}

export function singleColumn(pg) {
  for (const l of pg.lines) l.col = 0;
  const body = pg.lines.filter(l => !l.furniture);
  pg.gutter = null;
  pg.cols = [body.length ? { x0: Math.max(0, Math.min(...body.map(l => l.x0)) - 8), x1: Math.min(pg.W, Math.max(...body.map(l => l.x1)) + 8) } : null, null];
  pg.lines.sort((a, b) => a.top - b.top || a.x0 - b.x0);
}

function layoutPage(lines, W, H) {
  for (const l of lines) l.furniture = (l.top < H * 0.07 || l.bottom > H * 0.93) && l.text.length < 90 || FURNITURE_RE.test(l.text) && l.text.length < 60;
  const body = lines.filter(l => !l.furniture);
  // Two columns? Look for a vertical gutter that almost no line crosses.
  let gutter = null;
  if (body.length >= 10) {
    let best = null;
    for (let g = W * 0.3; g <= W * 0.7; g += 2) {
      let cross = 0, left = 0, right = 0;
      for (const l of body) { if (l.x0 < g - 2 && l.x1 > g + 2) cross++; else if (l.x1 <= g + 2) left++; else right++; }
      if (left < 4 || right < 4) continue;
      const score = cross * 1000 + Math.abs(g - W / 2);
      if (!best || score < best.score) best = { g, cross, score };
    }
    if (best && best.cross <= body.length * 0.08) {
      // Real columns: both sides hold some of the lines, and right-side lines share a left edge...
      const right = body.filter(l => l.x0 >= best.g), left = body.length - right.length;
      const edge = Math.min(...right.map(l => l.x0));
      const aligned = right.filter(l => l.x0 - edge < 8).length;
      // ...and the right column runs down a good part of the page (table cells only fill a thin strip).
      const span = ls => ls.length ? Math.max(...ls.map(l => l.bottom)) - Math.min(...ls.map(l => l.top)) : 0;
      const tall = span(right) >= span(body) * 0.3;
      if (right.length >= body.length * 0.12 && left >= body.length * 0.12 && aligned >= right.length * 0.5 && tall) gutter = best.g;
    }
  }
  for (const l of lines) l.col = gutter != null && l.x0 >= gutter ? 1 : 0;
  const cols = [0, 1].map(c => {
    const ls = body.filter(l => l.col === c);
    if (!ls.length) return null;
    return { x0: Math.max(0, Math.min(...ls.map(l => l.x0)) - 8), x1: Math.min(W, Math.max(...ls.map(l => l.x1)) + 8) };
  });
  const topF = lines.filter(l => l.furniture && l.top < H * 0.5), botF = lines.filter(l => l.furniture && l.top >= H * 0.5);
  const contentTop = topF.length ? Math.max(...topF.map(l => l.bottom)) + 3 : H * 0.03;
  const contentBottom = botF.length ? Math.min(...botF.filter(l => l.bottom > H * 0.9).map(l => l.top).concat([H * 0.97])) - 3 : H * 0.97;
  // reading order: column by column, top to bottom
  lines.sort((a, b) => a.col - b.col || a.top - b.top || a.x0 - b.x0);
  return { gutter, cols, contentTop, contentBottom };
}

export async function readLayout(data) {
  const doc = await loadPdf(data);
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const lines = itemsToLines(tc.items, vp);
    const info = layoutPage(lines, vp.width, vp.height);
    lines.forEach(l => { l.page = p; });
    pages.push({ page: p, W: vp.width, H: vp.height, lines, ...info });
  }
  return { doc, pages };
}

// ---------- helpers ----------
function labelMask(line, labelLen) {
  // walk text items until labelLen visible characters are covered (labels can be split, e.g. "D" + ".")
  let left = labelLen, x1 = line.items[0].x0;
  for (const it of line.items) {
    const n = it.str.replace(/\s/g, '').length || 1;
    if (left >= n) { x1 = it.x1; left -= n; if (left <= 0) break; continue; }
    x1 = it.x0 + (it.x1 - it.x0) * Math.min(1, (left + 0.45) / n); left = 0; break;
  }
  return { page: line.page, x0: line.items[0].x0 - 1, x1: x1 + 1.5, y0: line.top - 1, y1: line.bottom + 1 };
}
const leftEdge = (pg, l) => (pg.cols[l.col]?.x0 ?? 0) + 8;

// Build crop boxes for a run of lines [from, to) in the flat line list.
// startY: explicit top for the first piece; endY: explicit bottom for the last piece.
function segmentsFor(flat, pages, from, to, startY, endY) {
  const segs = [];
  for (let i = from; i < to; i++) {
    const l = flat[i]; if (l.furniture) continue;
    const pg = pages[l.page - 1];
    let s = segs[segs.length - 1];
    if (!s || s.page !== l.page || s.col !== l.col) {
      const col = pg.cols[l.col] || { x0: 0, x1: pg.W };
      s = { page: l.page, col: l.col, x0: col.x0, x1: col.x1, y0: segs.length ? pg.contentTop : l.top - 3, y1: pg.contentBottom, lastBottom: l.bottom };
      segs.push(s);
    }
    s.lastBottom = Math.max(s.lastBottom, l.bottom);
  }
  if (!segs.length) return segs;
  if (startY != null) segs[0].y0 = startY;
  if (endY != null) segs[segs.length - 1].y1 = endY;
  return segs.map(({ page, x0, x1, y0, y1 }) => ({ page, x0, x1, y0, y1: Math.max(y1, y0 + 4) }));
}

// Where does the content that belongs to flat[k] end, if the next thing is flat[next]?
function endBoundary(flat, pages, lastIdx, nextIdx) {
  const last = flat[lastIdx], next = flat[nextIdx];
  const pg = pages[last.page - 1];
  if (next && next.page === last.page && next.col === last.col) return next.top - 3;
  return pg.contentBottom;
}

function findChoices(flat, from, to) {
  // first A followed (in order) by B, C, D at the left of a line
  for (let i = from; i < to; i++) {
    const m = CHOICE_RE.exec(flat[i].text);
    if (!m || m[1] !== 'A' || flat[i].furniture) continue;
    const idx = [i]; let want = 1;
    for (let j = i + 1; j < to && want < 4; j++) {
      const mj = CHOICE_RE.exec(flat[j].text);
      if (mj && mj[1] === 'ABCD'[want] && !flat[j].furniture) { idx.push(j); want++; }
      else if (mj && mj[1] === 'A') break;
    }
    if (idx.length === 4) return idx.map(k => ({ k, m: CHOICE_RE.exec(flat[k].text) }));
  }
  return null;
}

// Turn one detected question (lines [s, e)) into crop data.
function buildQuestion(flat, pages, s, e, opts = {}) {
  const startLine = flat[opts.contentFrom ?? s];
  const masks = [];
  if (opts.numberMask) masks.push(opts.numberMask);
  const qEnd = endBoundary(flat, pages, e - 1, opts.nextIdx ?? e);
  const from = opts.contentFrom ?? s;
  const whole = segmentsFor(flat, pages, from, e, startLine.top - 3, qEnd);
  const q = { segments: whole, masks, type: 'spr', stem: whole, choices: null };
  // typical text size, so the app can show every PDF at about the same text size
  const sizes = flat.slice(from, e).filter(l => !l.furniture).map(l => l.fh).sort((a, b) => a - b);
  if (sizes.length) q.fs = Math.round(sizes[Math.floor(sizes.length / 2)] * 10) / 10;
  // where the question starts: math drawn above the first text line (e.g. a fraction) must not be cut
  for (let j = from - 1; j >= 0; j--) {
    const pj = flat[j]; if (pj.furniture) continue;
    if (pj.page === startLine.page && pj.col === startLine.col) {
      const col = pages[pj.page - 1].cols[pj.col] || { x0: 0, x1: pages[pj.page - 1].W };
      (q.cuts ??= []).push({ n: -1, page: pj.page, x0: col.x0, x1: col.x1, lo: pj.base + pj.fh * 0.25, hi: startLine.base });
    }
    break;
  }
  const ch = findChoices(flat, from, e);
  if (ch) {
    q.type = 'mc';
    for (const c of ch) masks.push(labelMask(flat[c.k], c.m[0].trimEnd().length));
    const lines = ch.map(c => flat[c.k]);
    // Some choices are pictures with the letter printed at their bottom-left (e.g. four graphs labelled A–D).
    // Then each choice runs from the end of the previous one down to its own label.
    const right = n => {
      const l = lines[n], out = [];
      for (let j = ch[n].k - 1; j >= from && j !== ch[n - 1]?.k; j--) {
        const pj = flat[j];
        if (pj.furniture) continue;
        if (pj.page !== l.page || pj.col !== l.col || pj.x0 < l.x1 + 10) break;
        out.push(pj);
      }
      return out;
    };
    const bare = lines.every((l, n) => l.text.replace(/\s/g, '').length <= ch[n].m[0].replace(/\s/g, '').length);
    if (bare && [0, 1, 2, 3].every(n => right(n).length >= 3)) {
      q.type = 'mc';
      q.choices = lines.map((l, n) => {
        const above = right(n), pg = pages[l.page - 1];
        const col = pg.cols[l.col] || { x0: 0, x1: pg.W };
        return [{ page: l.page, x0: col.x0, x1: col.x1, y0: Math.min(...above.map(o => o.top)) - 3, y1: l.bottom + 3 }];
      });
      q.stem = segmentsFor(flat, pages, from, ch[0].k, startLine.top - 3, q.choices[0][0].y0);
      q.text = flat.slice(from, e).map(l => l.text).join(' ');
      return q;
    }
    // boundary above each choice: midway between it and the previous line that starts at/left of the label
    const bounds = lines.map((l, n) => {
      let prev = null;
      for (let j = ch[n].k - 1; j >= from; j--) {
        const pj = flat[j];
        if (pj.furniture) continue;
        if (pj.page !== l.page || pj.col !== l.col) break;
        if (pj.x0 <= l.x0 + 3 || (n > 0 && j === ch[n - 1].k)) { prev = pj; break; }
      }
      const sideBySide = lines.slice(0, n).some(o => o.page === l.page && o.col === l.col && Math.abs(o.base - l.base) < l.fh * 0.5);
      if (prev && !sideBySide) {
        const col = pages[l.page - 1].cols[l.col] || { x0: 0, x1: pages[l.page - 1].W };
        (q.cuts ??= []).push({ n, page: l.page, x0: col.x0, x1: col.x1, lo: prev.base, hi: l.base });
      }
      return prev ? Math.max(prev.bottom, (prev.bottom + l.top) / 2 - 1) : l.top - 3;
    });
    q.stem = segmentsFor(flat, pages, from, ch[0].k, startLine.top - 3, bounds[0]);
    q.choices = ch.map((c, n) => {
      const l = lines[n], nx = lines[n + 1];
      const pg = pages[l.page - 1];
      const col = pg.cols[l.col] || { x0: 0, x1: pg.W };
      let x1 = col.x1, y1;
      if (nx && nx.page === l.page && nx.col === l.col && Math.abs(nx.base - l.base) < l.fh * 0.5) {
        x1 = nx.x0 - 3; // side by side
        // extend down to the next row of choices, if any
        const below = lines.slice(n + 1).find(o => o.page === l.page && o.col === l.col && o.top > l.bottom);
        y1 = below ? bounds[lines.indexOf(below)] : qEnd;
      } else if (nx && nx.page === l.page && nx.col === l.col) y1 = bounds[n + 1];
      else y1 = n === 3 ? qEnd : pg.contentBottom;
      // x0: a side-by-side choice on the right starts at its own label
      const sameRowLeft = lines.slice(0, n).some(o => o.page === l.page && o.col === l.col && Math.abs(o.base - l.base) < l.fh * 0.5);
      const x0 = sameRowLeft ? l.x0 - 3 : col.x0;
      return [{ page: l.page, x0, x1, y0: bounds[n], y1: Math.max(y1, bounds[n] + 4) }];
    });
    // only keep stem if it actually has content
    if (!q.stem.length) q.stem = [{ ...q.choices[0][0], y1: q.choices[0][0].y0, y0: q.choices[0][0].y0 - 1 }];
  }
  q.text = flat.slice(from, e).map(l => l.text).join(' ');
  return q;
}

function sectionOf(text) {
  const rw = (text.match(/reading\s+and\s+writing|reading|writing\s+and\s+language/gi) || []).length;
  const m = (text.match(/\bmath(ematics)?\b/gi) || []).length;
  if (rw > m) return 'rw';
  if (m > rw) return 'math';
  return null;
}

// ---------- answer keys ----------
const ANS = String.raw`(?:[A-D](?![A-Za-z])|-?\d*\.?\d+(?:\/\d+)?(?:\s*(?:,|or)\s*-?\d*\.?\d+(?:\/\d+)?)*)`;
export function parseKeyLines(lines) {
  const groups = []; let cur = null, expect = 1, qHead = null;
  const newGroup = () => { cur = { answers: {}, label: '' }; groups.push(cur); expect = 1; };
  const add = (n, a) => {
    if (!cur || (n === 1 && Object.keys(cur.answers).length)) newGroup();
    if (n !== expect && !(n > expect && n - expect <= 2)) return false;
    cur.answers[n] = a.replace(/\s*or\s*/g, ', ').trim(); expect = n + 1; return true;
  };
  for (const l of lines) {
    const t = l.text;
    if (/^(reading and writing|math|module\s*\d|section\s*\d)/i.test(t) && t.length < 60) {
      if (cur && Object.keys(cur.answers).length) newGroup();
      if (!cur) newGroup();
      cur.label += ' ' + t; continue;
    }
    const qh = /^question\s+(\d{1,3})\b/i.exec(t);
    if (qh) { qHead = +qh[1]; }
    const expl = /choice\s+([A-D])\s+is\s+the\s+(?:best|correct)\s+answer/i.exec(t) || /(?:the\s+)?correct\s+answer\s+is\s+(?:choice\s+)?([A-D](?![a-z])|-?\d*\.?\d+(?:\/\d+)?)/i.exec(t);
    if (expl && qHead) { add(qHead, expl[1]); qHead = null; continue; }
    const re = new RegExp(String.raw`(?:^|\s)(\d{1,3})\s*[.):\-–]?\s+(${ANS})(?=\s|$|[;])`, 'g');
    let m;
    while ((m = re.exec(t))) add(+m[1], m[2]);
  }
  return groups.filter(g => Object.keys(g.answers).length);
}

// ---------- main entry ----------
function minutesFor(section, n) {
  if (section === 'rw') return n === 27 ? 32 : Math.max(1, Math.round(n * 32 / 27));
  return n === 22 ? 35 : Math.max(1, Math.round(n * 35 / 22));
}

// The cut between two answer choices (or the stem and choice A) was first placed halfway between their text lines.
// Math is often drawn as graphics that reach past the text, so move each cut to the middle of the widest band
// of empty pixels between the two lines.
async function refineCuts(doc, modules) {
  const S = 2;
  let cached = null;
  const pageImg = async n => {
    if (cached?.n === n) return cached;
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: S });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return (cached = { n, ctx, w: c.width });
  };
  for (const m of modules) for (const q of m.questions) {
    if (!q.cuts) continue;
    for (const cut of q.cuts) {
      const { ctx, w } = await pageImg(cut.page);
      const x0 = Math.max(0, Math.floor(cut.x0 * S)), x1 = Math.min(w, Math.ceil(cut.x1 * S));
      const y0 = Math.floor(cut.lo * S), y1 = Math.ceil(cut.hi * S);
      if (y1 - y0 < 4 || x1 <= x0) continue;
      const { data } = ctx.getImageData(x0, y0, x1 - x0, y1 - y0);
      const rw = x1 - x0;
      // blank bands of pixel rows between the two lines
      const bands = []; let run = 0;
      for (let y = 0; y <= y1 - y0; y++) {
        let ink = y === y1 - y0;
        for (let x = 0; !ink && x < rw; x++) { const i = (y * rw + x) * 4; if (data[i] < 230 || data[i + 1] < 230 || data[i + 2] < 230) ink = true; }
        if (!ink) run++;
        else { if (run) bands.push({ len: run, end: y - 1 }); run = 0; }
      }
      if (!bands.length) continue;
      const widest = Math.max(...bands.map(b => b.len));
      if (widest < 2) continue;
      // Between two answer choices, a choice can run over several lines (e.g. a second equation drawn as graphics),
      // so take the last real gap above the next choice's label, not simply the widest one.
      const real = bands.filter(b => b.len >= Math.max(4, widest * 0.5));
      const best = cut.n >= 0 ? real.at(-1) : bands.find(b => b.len === widest);
      const y = (y0 + best.end - best.len / 2) / S;
      if (cut.n === -1) {
        for (const segs of [q.segments, q.stem]) if (segs[0]?.page === cut.page && y < segs[0].y0) segs[0].y0 = y;
        continue;
      }
      if (!q.choices) continue;
      const cur = q.choices[cut.n][0];
      if (cur.page !== cut.page) continue;
      cur.y0 = y;
      if (cut.n === 0) { const last = q.stem.at(-1); if (last?.page === cut.page) last.y1 = y; }
      else { const prev = q.choices[cut.n - 1][0]; if (prev.page === cut.page && prev.y1 <= cur.y0 + 40) prev.y1 = y; }
    }
    delete q.cuts;
  }
}

export async function parsePdf(data, fileIndex = 0) {
  const { doc, pages } = await readLayout(data);
  // Question-bank exports are one column; their header tables must not be mistaken for columns.
  // They have no page footers either, so text near the bottom of a page is part of a question.
  if (pages.some(p => p.lines.some(l => /^Question ID\b/i.test(l.text)))) pages.forEach(pg => {
    for (const l of pg.lines) if (l.furniture && !FURNITURE_RE.test(l.text) && !/^Question ID\b/i.test(l.text)) l.furniture = false;
    const id = pg.lines.find(l => /^Question ID\b/i.test(l.text));
    pg.contentTop = id ? id.bottom + 3 : pg.H * 0.03;
    pg.contentBottom = pg.H * 0.97;
    singleColumn(pg);
  });
  const flat = pages.flatMap(p => p.lines);
  const totalText = flat.length;
  // where do answer pages start?
  let keyFrom = flat.length;
  for (let i = 0; i < flat.length; i++) {
    const l = flat[i], pg = pages[l.page - 1];
    if (KEY_HEAD_RE.test(l.text) && l.text.length < 60 && l.top < pg.H * 0.35 && i > 0) { keyFrom = i; break; }
  }
  let modules = [];
  const isBank = flat.some(l => /^Question ID\b/i.test(l.text));
  if (isBank) modules = parseBank(flat, pages);
  else modules = parseNumbered(flat, pages, keyFrom);

  // answer key pages
  const keyGroups = parseKeyLines(flat.slice(keyFrom));
  if (!isBank) applyKey(modules, keyGroups);

  if (!modules.length) modules = pageMode(pages, totalText);
  else await refineCuts(doc, modules);
  for (const m of modules) {
    m.section ??= 'math';
    m.minutes = minutesFor(m.section, m.questions.length);
    for (const q of m.questions) q.file = fileIndex;
  }
  return { modules, keyFound: keyGroups.length > 0 || modules.some(m => m.questions.some(q => q.answer)), pageCount: pages.length };
}

export function applyKey(modules, groups) {
  if (!groups.length) return 0;
  let used = 0;
  // answer groups line up with modules in order
  const pool = [...groups];
  for (const m of modules) {
    if (!pool.length) break;
    const g = pool.shift();
    m.questions.forEach((q, n) => { if (g.answers[n + 1]) { q.answer = g.answers[n + 1]; used++; } });
  }
  return used;
}

function parseNumbered(flat, pages, keyFrom) {
  const starts = []; // {i, num}
  let expect = 1;
  for (let i = 0; i < keyFrom; i++) {
    const l = flat[i]; if (l.furniture) continue;
    const pg = pages[l.page - 1];
    const m = /^(?:question\s+)?(\d{1,3})(?:\s*[.)]|\s+(?=\S)|$)/i.exec(l.text);
    if (!m) continue;
    const n = +m[1];
    if (l.x0 > leftEdge(pg, l) + 4) continue;
    const numberOnly = m[0].trim().replace(/[.)]$/, '') === l.text.replace(/[.)]$/, '') || /[.)]/.test(m[0]) || /^question/i.test(m[0]);
    // A bare number at line start counts if it is its own text item (not "2x + 3").
    const ownItem = l.items[0].str.trim().replace(/[.)]$/, '') === String(n) || /^question/i.test(l.items[0].str);
    if (!numberOnly && !ownItem) continue;
    // Unless the line is just the number, it must not be the continuation of a paragraph.
    const bare = /^(?:question\s+)?\d{1,3}[.)]?$/i.test(l.text);
    const prev = flat[i - 1];
    if (!bare && prev && !prev.furniture && prev.page === l.page && prev.col === l.col && l.top - prev.bottom < l.fh * 0.45) continue;
    if (n === expect || (n === 1 && expect > 1)) {
      starts.push({ i, num: n, label: m[0].trimEnd().length, ownItem });
      expect = n + 1;
    }
  }
  const modules = []; let mod = null, lastEnd = 0;
  starts.forEach((st, k) => {
    const next = starts[k + 1];
    let e = next ? next.i : keyFrom;
    // a section/module heading ends the previous question
    for (let j = st.i + 1; j < e; j++) {
      const t = flat[j].text;
      if (!flat[j].furniture && SECTION_BREAK_RE.test(t) && t.length < 60 && !CHOICE_RE.test(t)) { e = j; break; }
    }
    if (st.num === 1) {
      const preface = flat.slice(lastEnd, st.i).map(l => l.text).join(' ');
      mod = { questions: [], section: sectionOf(preface) };
      modules.push(mod);
    }
    const l = flat[st.i];
    const numberMask = labelMask(l, st.ownItem ? l.items[0].str.length : st.label);
    const q = buildQuestion(flat, pages, st.i, Math.max(e, st.i + 1), { numberMask, nextIdx: e });
    mod.questions.push(q);
    lastEnd = e;
  });
  // guess unknown sections from the content
  for (const m of modules) {
    if (m.section) continue;
    const hasSpr = m.questions.some(q => q.type === 'spr');
    const avg = m.questions.reduce((s, q) => s + q.text.length, 0) / Math.max(1, m.questions.length);
    m.section = hasSpr ? 'math' : avg > 260 ? 'rw' : 'math';
  }
  return modules;
}

function parseBank(flat, pages) {
  const starts = [];
  flat.forEach((l, i) => { if (/^Question ID\b/i.test(l.text)) starts.push(i); });
  const qs = [];
  starts.forEach((s, k) => {
    const e = starts[k + 1] ?? flat.length;
    let content = -1, end = e, ansLine = -1, rat = -1; const hide = [];
    const meta = flat.slice(s, Math.min(e, s + 12)).map(l => l.text).join(' ');
    for (let j = s + 1; j < e; j++) {
      const t = flat[j].text;
      if (content < 0 && (/^ID:\s*\S+\s*$/i.test(t) || /^Question$/i.test(t))) { content = j + 1; continue; }
      if (content >= 0 && /^Answer$/i.test(t)) { hide.push({ page: flat[j].page, x0: flat[j].x0 - 2, x1: flat[j].x1 + 2, y0: flat[j].top - 2, y1: flat[j].bottom + 2 }); continue; }
      if (content >= 0 && end === e && (/^ID:\s*\S+\s+Answer/i.test(t) || /^Correct Answer:/i.test(t))) end = j;
      if (/Correct Answer:\s*(.+)/i.test(t) && ansLine < 0) ansLine = j;
      if (rat < 0 && /^Rationale\b/i.test(t)) rat = j + 1;
    }
    if (content < 0) content = s + 1;
    if (content >= end) return;
    const q = buildQuestion(flat, pages, content, end, { nextIdx: end });
    // Everything between the "Question" heading and the first line of text belongs to the question:
    // equations and graphs here are often drawn as shapes, not text.
    const head = flat[content - 1];
    if (head && content - 1 > s) {
      q.cuts = q.cuts?.filter(c => c.n !== -1);
      for (const segs of [q.segments, q.stem]) if (segs[0]?.page === head.page) segs[0].y0 = head.bottom + 1;
    }
    if (hide.length) { q.hide = hide; q.masks.push(...hide); }
    if (ansLine >= 0) {
      let a = /Correct Answer:\s*(.*)$/i.exec(flat[ansLine].text)[1].trim();
      if (!a && flat[ansLine + 1]) a = flat[ansLine + 1].text.trim();
      q.answer = a.replace(/\s*or\s*/g, ', ');
    }
    if (rat > 0 && rat < e) q.explanation = segmentsFor(flat, pages, rat, e, flat[rat].top - 3, endBoundary(flat, pages, e - 1, e));
    q.section = /Reading and Writing/i.test(meta) ? 'rw' : /\bMath\b/i.test(meta) ? 'math' : null;
    qs.push(q);
  });
  const modules = [];
  for (const q of qs) {
    const sec = q.section || (q.type === 'spr' ? 'math' : null) || modules.at(-1)?.section || 'math';
    let m = modules.at(-1);
    if (!m || m.section !== sec) { m = { section: sec, questions: [] }; modules.push(m); }
    delete q.section; m.questions.push(q);
  }
  // A question bank can hold hundreds of questions. Split long runs into Bluebook-sized modules
  // (22 math / 27 reading and writing), spread evenly so the last module isn't tiny.
  return modules.flatMap(m => {
    const size = m.section === 'rw' ? 27 : 22, n = m.questions.length;
    if (n <= size + 4) return [m];
    const parts = Math.ceil(n / size), out = [];
    for (let k = 0; k < parts; k++) {
      const a = Math.round(k * n / parts), b = Math.round((k + 1) * n / parts);
      out.push({ section: m.section, questions: m.questions.slice(a, b) });
    }
    return out;
  });
}

function pageMode(pages) {
  const qs = pages.map(pg => ({
    type: 'mc', pageMode: true, masks: [], choices: null, text: pg.lines.map(l => l.text).join(' '),
    segments: [{ page: pg.page, x0: 0, y0: 0, x1: pg.W, y1: pg.H }],
  }));
  qs.forEach(q => { q.stem = q.segments; });
  const text = qs.map(q => q.text).join(' ');
  return qs.length ? [{ section: sectionOf(text) || 'math', questions: qs, pageMode: true }] : [];
}
