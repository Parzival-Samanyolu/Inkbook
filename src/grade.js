// Grading for multiple-choice and grid-in (student-produced response) answers.
function num(s) {
  s = String(s).trim().replace(/\s+/g, '');
  if (!s) return NaN;
  if (/^-?\d+\/\d+$/.test(s)) { const [a, b] = s.split('/').map(Number); return b ? a / b : NaN; }
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return Number(s);
  return NaN;
}
export const keyParts = key => String(key ?? '').split(/\s*(?:,|\bor\b|;)\s*/i).map(s => s.trim()).filter(Boolean);

export function isCorrect(q, ans) {
  if (q.answer == null || q.answer === '' || ans == null || ans === '') return null;
  const parts = keyParts(q.answer);
  if (q.type === 'mc') return parts.some(p => p.toUpperCase() === String(ans).toUpperCase());
  const u = num(ans);
  for (const p of parts) {
    if (p.replace(/\s/g, '') === String(ans).replace(/\s/g, '')) return true;
    const k = num(p);
    if (isNaN(u) || isNaN(k)) continue;
    if (Math.abs(u - k) < 1e-9) return true;
    // A decimal that fills every space may be rounded or cut off.
    const dec = /\.(\d+)$/.exec(String(ans));
    if (dec && String(ans).replace('-', '').length >= 4) {
      const d = dec[1].length, f = 10 ** d;
      if (Math.abs(u - Math.round(k * f) / f) < 1e-9 || Math.abs(u - Math.trunc(k * f) / f) < 1e-9) return true;
    }
  }
  return false;
}

// Validates what is typed in a grid-in box (Bluebook-style limits).
export function sprAllowed(v) {
  if (!/^-?[\d./]*$/.test(v)) return false;
  if ((v.match(/\./g) || []).length > 1 || (v.match(/\//g) || []).length > 1) return false;
  return v.length <= (v.startsWith('-') ? 6 : 5);
}
