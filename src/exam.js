// The test-taking screen: Bluebook-style header, question area, navigator, review page, breaks and timer.
import { RENDER_SCALE } from './pdf.js';
import { CalcPanel } from './calc.js';
import { isCorrect, sprAllowed } from './grade.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
export const SECTION_NAME = { rw: 'Reading and Writing', math: 'Math' };

const ICON = {
  calc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="2.5" width="14" height="19" rx="2"/><rect x="7.5" y="5" width="9" height="4" rx=".5"/><circle cx="8.5" cy="12.5" r=".9" fill="currentColor"/><circle cx="12" cy="12.5" r=".9" fill="currentColor"/><circle cx="15.5" cy="12.5" r=".9" fill="currentColor"/><circle cx="8.5" cy="16" r=".9" fill="currentColor"/><circle cx="12" cy="16" r=".9" fill="currentColor"/><circle cx="15.5" cy="16" r=".9" fill="currentColor"/><circle cx="8.5" cy="19" r=".9" fill="currentColor"/><circle cx="12" cy="19" r=".9" fill="currentColor"/><circle cx="15.5" cy="19" r=".9" fill="currentColor"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 20h5L20 9l-5-5L4 15v5z"/><path d="M13.5 5.5l5 5"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
  mark: '<svg viewBox="0 0 16 20" fill="none"><path d="M2 1.5h12v17l-6-4.5-6 4.5z" stroke="#1e1e1e" stroke-width="1.6" stroke-linejoin="round"/></svg>',
};

const DIRECTIONS = {
  rw: `<p>This module measures reading and writing skills. Each question comes with one or more short passages, which may include a table or graph.</p>
<p>Read each passage and its question carefully, then choose the one best answer based on the passage(s). Every question in this module is multiple-choice with four answer choices.</p>`,
  math: `<p>This module measures math skills. You may use the calculator (top right) on every question.</p>
<p>For multiple-choice questions, choose the one best answer. For questions without answer choices, type your answer in the box; see the instructions next to the question.</p>
<p>Unless a question says otherwise, figures are drawn to scale and lie in a plane, all variables and expressions stand for real numbers, and the domain of any function f is every real number x for which f(x) is a real number.</p>`,
};
const SPR_DIRECTIONS = `<h3>Student-produced response directions</h3>
<ul>
<li>If you find more than one correct answer, enter just one.</li>
<li>A positive answer can use up to 5 characters; a negative answer up to 6, including the minus sign.</li>
<li>If your answer is a fraction that doesn't fit, enter it as a decimal.</li>
<li>If your answer is a decimal that doesn't fit, round it or cut it off, but fill every space.</li>
<li>Enter a mixed number such as 3½ as an improper fraction (7/2) or a decimal (3.5).</li>
<li>Don't type symbols such as %, $ or commas.</li>
</ul>
<p><b>Examples of acceptable entries:</b> 3.5 &nbsp;·&nbsp; 7/2 &nbsp;·&nbsp; -12 &nbsp;·&nbsp; .667 (for 2/3) &nbsp;·&nbsp; 0.75</p>`;

export class Exam {
  constructor({ root, test, attempt, pages, settings, save, onFinish, onExit }) {
    Object.assign(this, { root, test, a: attempt, pages, settings, save, onFinish, onExit });
    this.zoom = { S: 1.25, M: 1.45, L: 1.7 }[settings.zoom || 'M'];
  }

  // ---------- model helpers ----------
  get order() { return this.a.moduleOrder; }
  mod(mi = this.a.pos.mi) { return this.test.modules[this.order[mi]]; }
  q(qi = this.a.pos.qi) { return this.mod().questions[qi]; }
  st(q = this.q()) { return (this.a.answers[q.id] ??= { a: null, mk: false, el: [], hl: [], t: 0 }); }
  sectionNo(mi = this.a.pos.mi) { const secs = []; for (let i = 0; i <= mi; i++) { const s = this.mod(i).section; if (!secs.includes(s)) secs.push(s); } return secs.length; }
  moduleNo(mi = this.a.pos.mi) { let n = 0; for (let i = 0; i <= mi; i++) if (this.mod(i).section === this.mod(mi).section) n++; return n; }
  title(mi) { const m = this.mod(mi); return `Section ${this.sectionNo(mi)}, Module ${this.moduleNo(mi)}: ${SECTION_NAME[m.section]}`; }
  limit(mi = this.a.pos.mi) { return this.mod(mi).minutes * 60 * (this.a.options.timeFactor || 1); }
  get untimed() { return this.a.options.timing === 'untimed'; }

  // ---------- lifecycle ----------
  start() {
    this.last = Date.now();
    this.tick = setInterval(() => this.onTick(), 250);
    this.saveT = setInterval(() => this.persist(), 5000);
    this.keyH = e => this.onKey(e);
    window.addEventListener('keydown', this.keyH);
    if (this.a.phase === 'break') this.renderBreak(); else this.renderShell();
  }
  destroy() {
    clearInterval(this.tick); clearInterval(this.saveT);
    window.removeEventListener('keydown', this.keyH);
    this.calc?.destroy();
    this.notePop?.remove();
  }
  persist() { this.a.updatedAt = Date.now(); this.save(this.a); }

  onTick() {
    const now = Date.now(), dt = (now - this.last) / 1000; this.last = now;
    if (this.a.phase === 'break') {
      this.a.breakLeft -= dt;
      const el = this.root.querySelector('.break-screen .big');
      if (el) el.textContent = fmt(this.a.breakLeft);
      if (this.a.breakLeft <= 0) this.endBreak();
      return;
    }
    if (this.a.phase !== 'question' && this.a.phase !== 'review') return;
    if (this.paused) return;
    const mi = this.a.pos.mi;
    this.a.used[mi] = (this.a.used[mi] || 0) + dt;
    if (this.a.phase === 'question') this.st().t += dt;
    this.updateTimer();
    if (!this.untimed && this.a.used[mi] >= this.limit()) { this.toastMsg('Time is up for this module.'); this.finishModule(); }
  }
  remaining() { return this.limit() - (this.a.used[this.a.pos.mi] || 0); }
  updateTimer() {
    const t = this.root.querySelector('.timer'); if (!t) return;
    const rem = this.remaining();
    if (!this.untimed && rem <= 300 && this.limit() > 360 && !this.a.warned?.[this.a.pos.mi]) {
      (this.a.warned ??= {})[this.a.pos.mi] = true;
      this.timerHidden = false; this.renderTimerBox();
      this.toastMsg('5 minutes remaining in this module.');
    }
    if (this.timerHidden) return;
    t.textContent = this.untimed ? fmt(this.a.used[this.a.pos.mi] || 0) : fmt(rem);
    t.classList.toggle('warn', !this.untimed && rem <= 300);
  }

  // ---------- shell ----------
  renderShell() {
    this.root.innerHTML = '';
    const m = this.mod();
    const el = h(`<div class="exam">
      <header class="ex-head">
        <div><div class="ex-title">${esc(this.title(this.a.pos.mi))}</div><button class="dir-btn">Directions <svg class="car" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 4.5l4 4 4-4"/></svg></button></div>
        <div class="timer-box"></div>
        <div class="ex-tools">
          ${m.section === 'rw' ? `<button class="tool" data-tool="annot">${ICON.pen}Highlights &amp; Notes</button>` : `<button class="tool" data-tool="calc">${ICON.calc}Calculator</button>`}
          <button class="tool" data-tool="more">${ICON.more}More</button>
        </div>
      </header>
      <div class="dash"></div>
      <main class="ex-body"></main>
      <div class="dash"></div>
      <footer class="ex-foot">
        <div class="who">${esc(this.settings.name || 'Student')}</div>
        <button class="qnav-btn"></button>
        <div class="nav"><button class="btn" data-nav="back">Back</button><button class="btn" data-nav="next">Next</button></div>
      </footer>
    </div>`);
    this.root.appendChild(el);
    this.el = el; this.body = el.querySelector('.ex-body');
    el.querySelector('.dir-btn').onclick = () => this.toggleDirections();
    el.querySelector('.qnav-btn').onclick = () => this.toggleNav();
    el.querySelector('[data-nav=back]').onclick = () => this.go(-1);
    el.querySelector('[data-nav=next]').onclick = () => this.go(1);
    el.querySelector('[data-tool=more]').onclick = e => { e.stopPropagation(); this.toggleMore(); };
    const calcBtn = el.querySelector('[data-tool=calc]');
    if (calcBtn) {
      // Like Bluebook, the calculator keeps your work for the whole Math section, across modules.
      const key = 'section' + this.sectionNo();
      this.calc = new CalcPanel(this.body, { apiKey: this.settings.desmosKey, state: this.a.calcState?.[key], onState: st => { (this.a.calcState ??= {})[key] = st; this.persist(); } });
      this.calc.onToggle = on => { calcBtn.classList.toggle('on', on); this.body.classList.toggle('calc-open', on && this.calc.docked); };
      this.calc.onDockChange = docked => this.body.classList.toggle('calc-open', docked && this.calc.open);
      calcBtn.onclick = () => this.calc.toggle();
    }
    const annBtn = el.querySelector('[data-tool=annot]');
    if (annBtn) annBtn.onclick = () => { this.annot = !this.annot; annBtn.classList.toggle('on', this.annot); this.body.classList.toggle('annot-mode', this.annot); if (this.annot) this.toastMsg('Drag across the passage to highlight. Click a highlight to add a note.'); };
    el.addEventListener('click', e => {
      if (!e.target.closest('.menu, [data-tool=more]')) el.querySelector('.menu')?.remove();
      if (!e.target.closest('.qnav-pop, .qnav-btn')) this.closeNav();
    });
    this.renderTimerBox();
    if (this.a.phase === 'review') this.renderReview(); else this.renderQuestion();
    if (!this.a.seenDirections?.[this.a.pos.mi] && this.moduleNo() === 1) { (this.a.seenDirections ??= {})[this.a.pos.mi] = true; this.toggleDirections(true); }
  }

  renderTimerBox() {
    const box = this.el?.querySelector('.timer-box'); if (!box) return;
    const canPause = this.a.options.allowPause;
    box.innerHTML = `${this.timerHidden ? '<div class="timer clock-icon" title="Timer hidden">⏱</div>' : '<div class="timer"></div>'}
      <div class="timer-btns"><button class="tiny-pill" data-t="hide">${this.timerHidden ? 'Show' : 'Hide'}</button>${canPause ? `<button class="tiny-pill" data-t="pause">${this.paused ? 'Resume' : 'Pause'}</button>` : ''}</div>`;
    box.querySelector('[data-t=hide]').onclick = () => { this.timerHidden = !this.timerHidden; this.renderTimerBox(); };
    const p = box.querySelector('[data-t=pause]');
    if (p) p.onclick = () => { this.paused = !this.paused; this.renderTimerBox(); this.body.style.filter = this.paused ? 'blur(8px)' : ''; this.body.style.pointerEvents = this.paused ? 'none' : ''; };
    this.updateTimer();
  }

  toggleDirections(force) {
    const btn = this.el.querySelector('.dir-btn');
    let d = this.el.querySelector('.directions');
    const show = force ?? !d;
    if (!show) { d?.remove(); btn.classList.remove('open'); return; }
    if (d) return;
    d = h(`<div class="directions"><div>${DIRECTIONS[this.mod().section]}</div><div class="foot"><button class="btn">Close</button></div></div>`);
    d.querySelector('button').onclick = () => this.toggleDirections(false);
    this.el.querySelector('.ex-head').after(d);
    btn.classList.add('open');
  }

  toggleMore() {
    const ex = this.el.querySelector('.menu'); if (ex) { ex.remove(); return; }
    const menu = h(`<div class="menu">
      <button data-m="help">Help</button>
      <button data-m="shortcuts">Shortcuts</button>
      <button data-m="reader">Line Reader${this.reader ? ' ✓' : ''}</button>
      <button data-m="zoom">Question Size: ${{ S: 'Small', M: 'Medium', L: 'Large' }[this.settings.zoom || 'M']}</button>
      <hr style="border:0;border-top:1px solid #e3e5ea;margin:4px 0">
      <button data-m="end">End Test and Score It</button>
      <button data-m="exit">Save and Exit</button>
    </div>`);
    this.el.querySelector('.ex-head').appendChild(menu);
    menu.onclick = async e => {
      const k = e.target.dataset.m; if (!k) return;
      menu.remove();
      if (k === 'exit') { this.persist(); this.onExit(); }
      if (k === 'end' && await this.confirm('End the test now?', 'Your remaining modules will be skipped and the test will be scored with the answers you have.')) this.finishTest();
      if (k === 'zoom') { const n = { S: 'M', M: 'L', L: 'S' }[this.settings.zoom || 'M']; this.settings.zoom = n; this.zoom = { S: 1.25, M: 1.45, L: 1.7 }[n]; this.onZoom?.(n); this.renderQuestion(); }
      if (k === 'reader') this.toggleReader();
      if (k === 'help') this.modal('Help', `<p><b>Moving around.</b> Use <b>Back</b> and <b>Next</b>, or select <b>Question X of Y</b> at the bottom to jump to any question. After the last question you'll see the review page.</p><p><b>Mark for Review</b> flags a question so it stands out in the navigator.</p><p><b>ABC</b> turns on the answer eliminator so you can cross out choices.</p><p><b>Timer.</b> Select <b>Hide</b> to hide it. It shows again automatically when 5 minutes are left.</p><p><b>Line Reader</b> (More menu) shades the screen except for a band you can drag.</p>`);
      if (k === 'shortcuts') this.modal('Keyboard shortcuts', `<table class="results"><tr><td><b>${/Mac/.test(navigator.platform) ? 'Option' : 'Alt'} + →</b></td><td>Next question</td></tr><tr><td><b>${/Mac/.test(navigator.platform) ? 'Option' : 'Alt'} + ←</b></td><td>Previous question</td></tr><tr><td><b>A, B, C, D</b></td><td>Choose an answer (when not typing)</td></tr><tr><td><b>${/Mac/.test(navigator.platform) ? 'Option' : 'Alt'} + M</b></td><td>Mark for review</td></tr><tr><td><b>${/Mac/.test(navigator.platform) ? 'Option' : 'Alt'} + C</b></td><td>Open or close the calculator</td></tr><tr><td><b>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} + / ${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} −</b></td><td>Zoom the whole window</td></tr></table>`);
    };
  }

  toggleReader() {
    this.reader = !this.reader;
    this.el.querySelector('.line-reader')?.remove();
    if (!this.reader) return;
    const lr = h(`<div class="line-reader"><div class="lr-top"></div><div class="lr-band"><span class="lr-grip">═</span><button class="lr-x" title="Close line reader">✕</button></div><div class="lr-bot"></div></div>`);
    this.body.appendChild(lr);
    const band = lr.querySelector('.lr-band'), top = lr.querySelector('.lr-top');
    let y = this.readerY ?? 140;
    const place = () => { top.style.height = y + 'px'; };
    place();
    lr.querySelector('.lr-x').onclick = () => this.toggleReader();
    band.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      band.setPointerCapture(e.pointerId);
      const start = e.clientY - y;
      const mv = ev => { y = Math.max(0, Math.min(this.body.clientHeight - band.offsetHeight, ev.clientY - start)); this.readerY = y; place(); };
      const up = () => { band.removeEventListener('pointermove', mv); band.removeEventListener('pointerup', up); };
      band.addEventListener('pointermove', mv); band.addEventListener('pointerup', up);
    });
  }

  onKey(e) {
    if (this.a.phase !== 'question' || this.paused) return;
    const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName) || document.activeElement?.closest?.('.calc');
    if (e.altKey && e.code === 'ArrowRight') { e.preventDefault(); this.go(1); }
    else if (e.altKey && e.code === 'ArrowLeft') { e.preventDefault(); this.go(-1); }
    else if (e.altKey && e.code === 'KeyM') { e.preventDefault(); this.toggleMark(); }
    else if (e.altKey && e.code === 'KeyC') { e.preventDefault(); this.calc?.toggle(); }
    else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && /^[a-dA-D]$/.test(e.key) && this.q().type === 'mc') this.choose('ABCD'['abcd'.indexOf(e.key.toLowerCase())]);
  }

  toastMsg(text) {
    this.el?.querySelector('.toast')?.remove();
    const t = h(`<div class="toast">${esc(text)}</div>`);
    (this.el || this.root).appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  modal(title, html, buttons = [{ label: 'Close', primary: true, value: true }]) {
    return new Promise(res => {
      const back = h(`<div class="modal-back"><div class="modal"><h2>${esc(title)}</h2><div>${html}</div><div class="foot"></div></div></div>`);
      const foot = back.querySelector('.foot');
      for (const b of buttons) {
        const btn = h(`<button class="btn ${b.primary ? '' : 'secondary'}">${esc(b.label)}</button>`);
        btn.onclick = () => { back.remove(); res(b.value); };
        foot.appendChild(btn);
      }
      document.getElementById('modal-root').appendChild(back);
    });
  }
  confirm(title, text) { return this.modal(title, `<p>${esc(text)}</p>`, [{ label: 'Cancel', value: false }, { label: 'Continue', primary: true, value: true }]); }

  // ---------- navigation ----------
  go(d) {
    this.closeNav();
    if (this.a.phase === 'review') {
      if (d < 0) { this.a.phase = 'question'; this.a.pos.qi = this.mod().questions.length - 1; this.renderQuestion(); }
      else this.finishModule();
      return;
    }
    const n = this.mod().questions.length, qi = this.a.pos.qi + d;
    if (qi < 0) return;
    if (qi >= n) { this.a.phase = 'review'; this.renderReview(); }
    else { this.a.pos.qi = qi; this.renderQuestion(); }
    this.persist();
  }
  jump(qi) { this.closeNav(); this.a.phase = 'question'; this.a.pos.qi = qi; this.renderQuestion(); this.persist(); }

  updateFooter() {
    const n = this.mod().questions.length;
    const b = this.el.querySelector('.qnav-btn');
    b.innerHTML = this.a.phase === 'review' ? `Review <svg class="car" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8l4-4 4 4"/></svg>` : `Question ${this.a.pos.qi + 1} of ${n} <svg class="car" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 8l4-4 4 4"/></svg>`;
    b.classList.toggle('hidden', this.a.phase === 'review');
    this.el.querySelector('[data-nav=back]').disabled = this.a.phase === 'question' && this.a.pos.qi === 0;
  }

  numGrid(onPick) {
    const grid = h('<div class="numgrid"></div>');
    this.mod().questions.forEach((q, i) => {
      const s = this.a.answers[q.id];
      const b = h(`<button class="nb${s?.a ? ' ans' : ''}${s?.mk ? ' mk' : ''}${this.a.phase === 'question' && i === this.a.pos.qi ? ' cur' : ''}">${i + 1}</button>`);
      b.onclick = () => onPick(i);
      grid.appendChild(b);
    });
    return grid;
  }
  legend() {
    return `<div class="legend"><span>📍 Current</span><span><i class="lg-box"></i> Unanswered</span><span><i class="lg-box" style="border:0;background:var(--red);clip-path:polygon(0 0,100% 0,100% 100%,50% 75%,0 100%);width:11px"></i> For Review</span></div>`;
  }
  toggleNav() {
    if (this.el.querySelector('.qnav-pop')) return this.closeNav();
    const pop = h(`<div class="qnav-pop"><button class="close" title="Close">✕</button><h4>${esc(this.title(this.a.pos.mi))} Questions</h4>${this.legend()}</div>`);
    pop.appendChild(this.numGrid(i => this.jump(i)));
    const gr = h(`<button class="btn secondary go-review">Go to Review Page</button>`);
    gr.onclick = () => { this.closeNav(); this.a.phase = 'review'; this.renderReview(); };
    pop.appendChild(gr);
    pop.querySelector('.close').onclick = () => this.closeNav();
    this.el.querySelector('.ex-foot').appendChild(pop);
    this.el.querySelector('.qnav-btn').classList.add('open');
  }
  closeNav() { this.el?.querySelector('.qnav-pop')?.remove(); this.el?.querySelector('.qnav-btn')?.classList.remove('open'); }

  // ---------- question ----------
  smart(q) { return this.test.display !== 'whole' && !q.pageMode; }

  async img(q, segs, masks) {
    const c = await this.pages.crop(q.file, segs, masks);
    // Show text at about Bluebook's size whatever the PDF's font size; older tests fall back to a fixed zoom.
    const mult = { S: 0.88, M: 1, L: 1.15 }[this.settings.zoom || 'M'];
    const zoom = q.fs ? Math.min(2.6, Math.max(1.1, 17 * mult / q.fs)) : this.zoom;
    const w = (c.width / RENDER_SCALE) * zoom;
    const wrap = h('<div class="qimg-wrap"></div>');
    wrap.style.width = w + 'px';
    if (c.dataset.empty) wrap.style.display = 'none';
    wrap.appendChild(c);
    return wrap;
  }

  async renderQuestion() {
    this.a.phase = 'question';
    const token = this.renderToken = {};
    const q = this.q(), m = this.mod(), s = this.st(q);
    const smart = this.smart(q);
    const stemSegs = smart ? q.stem : q.segments;
    const masks = smart ? q.masks : (q.hide || []);
    const stem = await this.img(q, stemSegs, masks);
    let choiceImgs = null;
    if (q.type === 'mc' && smart && q.choices) choiceImgs = await Promise.all(q.choices.map(c => this.img(q, c, q.masks)));
    if (token !== this.renderToken) return;

    const bar = h(`<div class="q-bar"><div class="q-num">${this.a.pos.qi + 1}</div><button class="mark-btn${s.mk ? ' on' : ''}">${ICON.mark} Mark for Review</button><span class="grow"></span>${q.type === 'mc' ? `<button class="abc-btn${this.elimOn ? ' on' : ''}" title="Answer eliminator">ABC</button>` : ''}</div>`);
    bar.querySelector('.mark-btn').onclick = () => this.toggleMark();
    const abc = bar.querySelector('.abc-btn');
    if (abc) abc.onclick = () => { this.elimOn = !this.elimOn; this.renderQuestion(); };

    const stemBox = h('<div class="stem"></div>'); stemBox.appendChild(stem);
    this.attachHighlights(stem, s);

    let answerArea;
    if (q.type === 'mc') {
      answerArea = h(`<div class="choices${choiceImgs ? '' : ' mini-bubbles'}"></div>`);
      'ABCD'.split('').forEach((L, k) => {
        const row = h(`<div class="choice-row"><button class="choice"><span class="letter">${L}</span><span class="content"></span></button></div>`);
        const btn = row.querySelector('.choice');
        if (choiceImgs) btn.querySelector('.content').appendChild(choiceImgs[k]);
        else btn.querySelector('.content').remove();
        const struck = s.el.includes(L);
        btn.classList.toggle('sel', s.a === L);
        btn.classList.toggle('struck', struck);
        btn.onclick = () => this.choose(L);
        if (this.elimOn) {
          const e = struck ? h('<button class="undo">Undo</button>') : h(`<button class="elim" title="Cross out choice ${L}">${L}</button>`);
          e.onclick = () => { s.el = struck ? s.el.filter(x => x !== L) : [...s.el, L]; if (!struck && s.a === L) s.a = null; this.renderQuestion(); };
          row.appendChild(e);
        }
        if (this.a.options.instant && s.a && q.answer) {
          const ok = isCorrect(q, L);
          if (ok) btn.classList.add('correct'); else if (s.a === L) btn.classList.add('wrong');
        }
        answerArea.appendChild(row);
      });
    } else {
      answerArea = h(`<div><input class="spr-input" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="Answer"><div class="spr-preview">Answer Preview: <b></b></div></div>`);
      const inp = answerArea.querySelector('input'), prev = answerArea.querySelector('b');
      inp.value = s.a || ''; prev.textContent = s.a || '';
      let last = inp.value;
      inp.oninput = () => {
        if (!sprAllowed(inp.value)) { inp.value = last; return; }
        last = inp.value; s.a = inp.value || null; prev.textContent = inp.value;
        this.feedback(q, s);
      };
    }

    this.body.querySelectorAll(':scope > :not(.calc):not(.line-reader)').forEach(n => n.remove());
    let layout;
    if (q.type === 'spr') {
      // The answer-entry directions fold away to a thin tab so the question gets the room.
      if (this.sprDirOpen) {
        const dir = h(`<div class="spr-dir"><button class="spr-hide">‹ Hide directions</button>${SPR_DIRECTIONS}</div>`);
        dir.querySelector('.spr-hide').onclick = () => { this.sprDirOpen = false; this.renderQuestion(); };
        layout = this.split(dir, [bar, stemBox, answerArea], 30);
      } else {
        layout = h('<div class="spr-folded"><button class="spr-rail" title="Show the directions for entering your answer"><span>Directions</span></button><div class="single"><div class="col"></div></div></div>');
        layout.querySelector('.col').append(bar, stemBox, answerArea);
        layout.querySelector('.spr-rail').onclick = () => { this.sprDirOpen = true; this.renderQuestion(); };
      }
    } else if (m.section === 'rw') {
      layout = this.split(stemBox, [bar, answerArea]);
    } else {
      layout = h('<div class="single"><div class="col"></div></div>');
      layout.querySelector('.col').append(bar, stemBox, answerArea);
    }
    this.body.prepend(layout);
    this.answerArea = answerArea;
    this.feedback(q, s);
    this.updateFooter();
    if (q.type === 'spr') answerArea.querySelector('input').focus({ preventScroll: true });
  }

  feedback(q, s) {
    if (!this.a.options.instant || !q.answer) return;
    const area = this.answerArea; if (!area) return;
    area.parentElement?.querySelector('.feedback')?.remove();
    if (!s.a) return;
    const ok = isCorrect(q, s.a);
    if (q.type === 'spr') {
      const f = h(`<div class="feedback ${ok ? 'ok' : 'no'}">${ok ? 'Correct' : `Not quite. Accepted answer: ${esc(q.answer)}`}</div>`);
      area.after(f);
    } else {
      const f = h(`<div class="feedback ${ok ? 'ok' : 'no'}">${ok ? 'Correct' : `Incorrect. The correct answer is ${esc(q.answer)}.`}</div>`);
      area.after(f);
    }
  }

  split(left, rightNodes, defaultPct) {
    const wrap = h('<div class="split"><div class="pane left"></div><div class="divider"><div class="grip">⟷</div></div><div class="pane right"></div></div>');
    wrap.querySelector('.left').append(left);
    wrap.querySelector('.right').append(...rightNodes);
    const L = wrap.querySelector('.left'), R = wrap.querySelector('.right');
    const pct = this.splitPct || defaultPct;
    if (pct) { L.style.flex = `0 0 ${pct}%`; R.style.flex = '1 1 0'; }
    const div = wrap.querySelector('.divider');
    div.addEventListener('pointerdown', e => {
      div.setPointerCapture(e.pointerId);
      const r = wrap.getBoundingClientRect();
      const mv = ev => { const pct = Math.min(80, Math.max(20, (ev.clientX - r.left) / r.width * 100)); this.splitPct = pct; L.style.flex = `0 0 ${pct}%`; R.style.flex = '1 1 0'; };
      const up = () => { div.removeEventListener('pointermove', mv); div.removeEventListener('pointerup', up); };
      div.addEventListener('pointermove', mv); div.addEventListener('pointerup', up);
    });
    return wrap;
  }

  choose(L) {
    const s = this.st();
    s.a = L;
    s.el = s.el.filter(x => x !== L);
    this.renderQuestion(); this.persist();
  }
  toggleMark() { const s = this.st(); s.mk = !s.mk; this.el.querySelector('.mark-btn')?.classList.toggle('on', s.mk); this.persist(); }

  // ---------- highlights & notes ----------
  attachHighlights(wrap, s) {
    const draw = () => {
      wrap.querySelectorAll('.hl').forEach(n => n.remove());
      s.hl.forEach((r, i) => {
        const d = h(`<div class="hl${r.note ? ' has-note' : ''}" title="${esc(r.note || 'Click to add a note')}"></div>`);
        Object.assign(d.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
        d.addEventListener('pointerdown', e => e.stopPropagation());
        d.onclick = e => { e.stopPropagation(); this.openNote(s, i, e, draw); };
        wrap.appendChild(d);
      });
    };
    draw();
    wrap.addEventListener('pointerdown', e => {
      if (!this.annot || e.button !== 0) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect();
      const x0 = (e.clientX - r.left) / r.width, y0 = (e.clientY - r.top) / r.height;
      const box = h('<div class="hl drawing"></div>'); wrap.appendChild(box);
      let cur = null;
      const mv = ev => {
        const x1 = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y1 = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
        cur = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
        Object.assign(box.style, { left: cur.x * 100 + '%', top: cur.y * 100 + '%', width: cur.w * 100 + '%', height: cur.h * 100 + '%' });
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        box.remove();
        if (cur && cur.w * r.width > 6 && cur.h * r.height > 4) { s.hl.push(cur); this.persist(); }
        draw();
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
  }
  openNote(s, i, e, redraw) {
    this.notePop?.remove();
    const r = s.hl[i];
    const pop = h(`<div class="note-pop"><b>Note</b><textarea placeholder="Type a note for this highlight…"></textarea><div class="row"><button class="linkish" data-a="del" style="color:var(--red)">Delete highlight</button><button class="btn small" data-a="save">Save</button></div></div>`);
    pop.querySelector('textarea').value = r.note || '';
    pop.style.left = Math.min(window.innerWidth - 320, e.clientX) + 'px';
    pop.style.top = Math.min(window.innerHeight - 200, e.clientY + 12) + 'px';
    pop.querySelector('[data-a=save]').onclick = () => { r.note = pop.querySelector('textarea').value.trim(); pop.remove(); redraw(); this.persist(); };
    pop.querySelector('[data-a=del]').onclick = () => { s.hl.splice(i, 1); pop.remove(); redraw(); this.persist(); };
    document.body.appendChild(pop); this.notePop = pop;
    pop.querySelector('textarea').focus();
  }

  // ---------- review page ----------
  renderReview() {
    this.a.phase = 'review';
    this.body.querySelectorAll(':scope > :not(.calc):not(.line-reader)').forEach(n => n.remove());
    const last = this.a.pos.mi === this.order.length - 1;
    const page = h(`<div class="review-page"><h1>Check Your Work</h1>
      <p class="sub">This is your chance to look over your answers before you move on.<br>Select any question number to go back to it. When you're ready, select <b>${last ? 'Submit' : 'Next'}</b>.</p>
      <div class="box"><h4>${esc(this.title(this.a.pos.mi))} Questions</h4>${this.legend()}</div></div>`);
    page.querySelector('.box').appendChild(this.numGrid(i => this.jump(i)));
    this.body.prepend(page);
    this.updateFooter();
    this.el.querySelector('[data-nav=next]').textContent = last ? 'Submit' : 'Next';
    this.persist();
  }

  // ---------- module / section transitions ----------
  async finishModule() {
    if (this.finishing) return; this.finishing = true;
    this.calc?.toggle(false);
    const mi = this.a.pos.mi;
    if (mi >= this.order.length - 1) { this.finishing = false; return this.finishTest(); }
    const nextSection = this.mod(mi + 1).section !== this.mod(mi).section;
    this.a.pos = { mi: mi + 1, qi: 0 };
    this.timerHidden = false; this.paused = false; this.elimOn = false; this.annot = false;
    if (nextSection && this.a.options.breaks) {
      this.a.phase = 'break'; this.a.breakLeft = 10 * 60;
      this.calc?.destroy(); this.calc = null;
      this.persist(); this.renderBreak();
    } else {
      this.a.phase = 'question';
      this.calc?.destroy(); this.calc = null;
      this.persist();
      await this.interstitial();
      this.renderShell();
    }
    this.finishing = false;
  }
  interstitial() {
    this.root.innerHTML = `<div class="center-screen light"><div class="spinner"></div><h2>Loading the next module…</h2></div>`;
    return new Promise(r => setTimeout(r, 1200));
  }
  renderBreak() {
    this.root.innerHTML = '';
    const el = h(`<div class="break-screen">
      <div class="clock"><div>Remaining break time:</div><div class="big">${fmt(this.a.breakLeft)}</div></div>
      <button class="btn">Resume Testing</button>
      <div style="max-width:520px;line-height:1.6;opacity:.9"><h2>Take a break</h2>
      <p>You can leave your desk, but keep this window open. The next section starts when the break ends or when you select <b>Resume Testing</b>.</p></div></div>`);
    el.querySelector('.btn').onclick = () => this.endBreak();
    this.root.appendChild(el);
  }
  endBreak() { if (this.a.phase !== 'break') return; this.a.phase = 'question'; this.persist(); this.renderShell(); }

  finishTest() {
    this.a.phase = 'done'; this.a.status = 'done'; this.a.finishedAt = Date.now();
    this.persist();
    this.onFinish(this.a);
  }
}
