// Floating Desmos graphing calculator panel.
const DEMO_KEY = 'dcb31709b452b1cf9dc26972add0fda6'; // Desmos' public demo key
let loading;
function loadDesmos(key) {
  if (window.Desmos) return Promise.resolve(window.Desmos);
  loading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = `https://www.desmos.com/api/v1.11/calculator.js?apiKey=${encodeURIComponent(key || DEMO_KEY)}`;
    s.onload = () => window.Desmos ? res(window.Desmos) : rej(new Error('no Desmos'));
    s.onerror = () => { loading = null; s.remove(); rej(new Error('offline')); };
    document.head.appendChild(s);
  });
  return loading;
}

export class CalcPanel {
  constructor(host, { apiKey, state, onState }) {
    this.docked = true; this.host = host; this.apiKey = apiKey; this.savedState = state; this.onState = onState;
    this.el = document.createElement('div');
    this.el.className = 'calc hidden';
    Object.assign(this.el.style, { left: '16px', top: '12px', width: '460px', height: 'calc(100% - 24px)' });
    this.el.innerHTML = `<div class="calc-head"><span class="t">Calculator</span><button data-a="dock" class="hidden" title="Put the calculator back on the left">Dock</button><button data-a="expand">Expand</button><button data-a="close" title="Close">✕</button></div><div class="calc-body"><div class="calc-msg">Loading calculator…</div></div>`;
    host.appendChild(this.el);
    this.body = this.el.querySelector('.calc-body');
    this.el.querySelector('[data-a=close]').onclick = () => this.toggle(false);
    this.el.querySelector('[data-a=expand]').onclick = e => this.expand(e.target);
    this.el.querySelector('[data-a=dock]').onclick = () => this.dock();
    this.el.querySelector('.calc-head').addEventListener('dblclick', e => { if (!e.target.closest('button')) this.dock(); });
    // keep the panel inside the test area if the window gets smaller
    new ResizeObserver(() => this.clamp()).observe(this.host);
    this.drag();
    new ResizeObserver(() => { this.calc?.resize(); this.host.style.setProperty('--calcw', this.el.offsetWidth + 'px'); }).observe(this.el);
  }
  get open() { return !this.el.classList.contains('hidden'); }
  saveNow() { if (this.calc) { clearTimeout(this.t); this.onState?.(this.calc.getState()); } }
  dock() {
    this.docked = true;
    Object.assign(this.el.style, { left: '16px', top: '12px', height: 'calc(100% - 24px)' });
    this.el.querySelector('[data-a=dock]').classList.add('hidden');
    this.onDockChange?.(true);
  }
  clamp() {
    if (this.docked || !this.open) return;
    const hw = this.host.clientWidth, hh = this.host.clientHeight;
    const h = Math.min(this.el.offsetHeight, hh - 8), w = Math.min(this.el.offsetWidth, hw - 8);
    if (h !== this.el.offsetHeight) this.el.style.height = h + 'px';
    if (w !== this.el.offsetWidth) this.el.style.width = w + 'px';
    this.el.style.left = Math.min(Math.max(0, this.el.offsetLeft), hw - w) + 'px';
    this.el.style.top = Math.min(Math.max(0, this.el.offsetTop), hh - h) + 'px';
  }
  async toggle(force) {
    const show = force ?? !this.open;
    if (!show) this.saveNow();
    this.el.classList.toggle('hidden', !show);
    this.onToggle?.(show);
    if (show && !this.calc) {
      try {
        const D = await loadDesmos(this.apiKey);
        if (this.calc) return;
        this.body.innerHTML = '';
        const div = document.createElement('div'); div.style.cssText = 'position:absolute;inset:0';
        this.body.appendChild(div);
        this.calc = D.GraphingCalculator(div, {
          keypad: true, expressions: true, settingsMenu: true, zoomButtons: true, expressionsTopbar: true,
          border: false, links: false, images: false, folders: true, notes: true, sliders: true,
          pointsOfInterest: true, trace: true, autosize: true,
        });
        if (this.savedState) try { this.calc.setState(this.savedState); } catch {}
        this.calc.observeEvent('change', () => { clearTimeout(this.t); this.t = setTimeout(() => this.onState?.(this.calc.getState()), 300); });
      } catch {
        this.body.innerHTML = `<div class="calc-msg"><b>The calculator couldn't load.</b><br>The Desmos calculator needs an internet connection. Check your connection, then close and reopen the calculator.</div>`;
      }
    }
  }
  expand(btn) {
    const big = btn.textContent === 'Expand';
    Object.assign(this.el.style, big ? { width: 'min(900px, calc(100% - 32px))' } : { width: '460px' });
    btn.textContent = big ? 'Collapse' : 'Expand';
  }
  drag() {
    const head = this.el.querySelector('.calc-head');
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      const r = this.el.getBoundingClientRect(), hr = this.host.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      if (this.docked) {
        // leaving the dock: become a smaller floating panel that can move around the test area
        this.docked = false;
        this.el.style.height = Math.min(this.el.offsetHeight, Math.round(this.host.clientHeight * 0.7)) + 'px';
        this.el.querySelector('[data-a=dock]').classList.remove('hidden');
        this.onDockChange?.(false);
      }
      const move = ev => {
        const x = Math.min(Math.max(0, ev.clientX - hr.left - dx), hr.width - this.el.offsetWidth);
        const y = Math.min(Math.max(0, ev.clientY - hr.top - dy), hr.height - this.el.offsetHeight);
        this.el.style.left = x + 'px'; this.el.style.top = y + 'px';
      };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); };
      head.addEventListener('pointermove', move); head.addEventListener('pointerup', up);
    });
  }
  destroy() { this.saveNow(); this.calc?.destroy(); this.el.remove(); }
}
