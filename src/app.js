// Inkbook app shell: home, import, setup, options before each test, results.
import { store, pickPdfs, uid } from './storage.js';
import { parsePdf, readLayout, parseKeyLines, applyKey } from './pdfparse.js';
import { loadPdf, PageCache, RENDER_SCALE } from './pdf.js';
import { Exam, SECTION_NAME } from './exam.js';
import { isCorrect } from './grade.js';

const app = document.getElementById('app');
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtDate = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtTime = s => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

let settings = { name: '', desmosKey: '', zoom: 'M' };
let current = null; // running Exam

// ---------- updates ----------
const upd = window.inkbookNative?.update;
let updState = null;
function renderUpdate() {
  const box = document.getElementById('upd-banner');
  if (!box) return;
  const u = updState;
  if (!u || !['available', 'downloading', 'ready'].includes(u.status)) { box.innerHTML = ''; return; }
  if (u.status === 'downloading') box.innerHTML = `<div class="banner info">Downloading Inkbook ${esc(u.version)}… ${Math.round((u.progress || 0) * 100)}%</div>`;
  else if (u.status === 'ready') {
    box.innerHTML = `<div class="banner info" style="display:flex;align-items:center;gap:14px"><span style="flex:1"><b>Inkbook ${esc(u.version)} is ready.</b> Restart to update. Your tests and results stay as they are.</span><button class="btn small">Restart and Update</button></div>`;
    box.querySelector('button').onclick = () => upd.install();
  } else box.innerHTML = `<div class="banner warn"><b>Inkbook ${esc(u.version)} is available.</b> ${esc(u.note || '')} ${u.url ? `<a href="${esc(u.url)}" target="_blank">Open the download page</a>` : ''}</div>`;
}
if (upd) { upd.onState(st => { updState = st; renderUpdate(); }); upd.get().then(st => { updState = st; renderUpdate(); }); }

// ---------- data ----------
async function listTests() { return (await Promise.all((await store.list('tests/')).map(k => store.get(k)))).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt); }
async function listAttempts() { return (await Promise.all((await store.list('attempts/')).map(k => store.get(k)))).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); }
const saveTest = t => store.set('tests/' + t.id, t);
const saveAttempt = a => store.set('attempts/' + a.id, a);
async function openDocs(test) { return Promise.all(test.files.map(async f => loadPdf(await store.getBin(f.key)))); }

function modal(title, html, buttons = [{ label: 'Close', primary: true, value: true }], cls = '') {
  return new Promise(res => {
    const back = h(`<div class="modal-back"><div class="modal ${cls}"><h2>${esc(title)}</h2><div class="mbody">${html}</div><div class="foot"></div></div></div>`);
    for (const b of buttons) {
      const btn = h(`<button class="btn ${b.primary ? '' : b.danger ? 'danger' : 'secondary'}">${esc(b.label)}</button>`);
      btn.onclick = () => { const v = typeof b.value === 'function' ? b.value(back) : b.value; back.remove(); res(v); };
      back.querySelector('.foot').appendChild(btn);
    }
    document.getElementById('modal-root').appendChild(back);
    back.querySelector('input')?.focus();
  });
}
const topbar = (extra = '') => `<div class="topbar"><div class="brand"><img class="logo" src="logo.svg" alt="">Inkbook</div><span class="spacer"></span>${extra}</div>`;

// ---------- home ----------
async function home() {
  current?.destroy(); current = null;
  const [tests, attempts] = await Promise.all([listTests(), listAttempts()]);
  app.innerHTML = '';
  const el = h(`<div style="height:100%;display:flex;flex-direction:column">${topbar('<button class="linkish" data-a="settings">Settings</button>')}
    <div class="page" style="flex:1;width:100%">
      <div id="upd-banner"></div>
      <h1>Welcome${settings.name ? ', ' + esc(settings.name.split(' ')[0]) : ''}</h1>
      <p class="sub">Add a practice test PDF and take it in a Bluebook-style testing screen with the Desmos calculator.</p>
      <h2>Your Practice Tests</h2><div class="cards"></div>
      <h2>Past Results</h2><div class="past"></div>
    </div></div>`);
  app.appendChild(el);
  el.querySelector('[data-a=settings]').onclick = settingsDialog;
  renderUpdate();
  const cards = el.querySelector('.cards');
  const add = h(`<div class="card add"><div class="plus">+</div><div>Add PDF practice test</div><div class="meta" style="font-weight:400">or drag PDFs onto this window</div></div>`);
  add.onclick = async () => importFiles(await pickPdfs());
  cards.appendChild(add);
  for (const t of tests) {
    const inprog = attempts.find(a => a.testId === t.id && a.status !== 'done');
    const nq = t.modules.reduce((s, m) => s + m.questions.length, 0);
    const keyed = t.modules.flatMap(m => m.questions).filter(q => q.answer).length;
    const secs = [...new Set(t.modules.map(m => SECTION_NAME[m.section]))].join(' · ');
    const c = h(`<div class="card"><h3>${esc(t.name)}</h3>
      <div class="meta">${esc(secs)}<br>${t.modules.length} module${t.modules.length === 1 ? '' : 's'} · ${nq} questions</div>
      <div>${keyed === nq ? '<span class="tag ok">Answer key ready</span>' : keyed ? `<span class="tag warn">Answer key: ${keyed}/${nq}</span>` : '<span class="tag">No answer key</span>'} ${inprog ? '<span class="tag warn">In progress</span>' : ''}</div>
      <div class="actions">${inprog ? '<button class="btn small" data-a="resume">Resume</button>' : ''}<button class="btn small ${inprog ? 'secondary' : ''}" data-a="start">${inprog ? 'Start Over' : 'Start'}</button><button class="btn small secondary" data-a="edit">Edit</button><button class="linkish" data-a="del" style="color:var(--red);margin-left:auto">Delete</button></div></div>`);
    c.querySelector('[data-a=start]').onclick = () => preTest(t, inprog);
    c.querySelector('[data-a=resume]')?.addEventListener('click', () => runExam(t, inprog));
    c.querySelector('[data-a=edit]').onclick = () => setup(t, false);
    c.querySelector('[data-a=del]').onclick = async () => {
      if (!await modal('Delete this test?', `<p>“${esc(t.name)}” and its results will be removed from Inkbook. Your original PDF files are not touched.</p>`, [{ label: 'Cancel', value: false }, { label: 'Delete', danger: true, value: true }])) return;
      for (const f of t.files) await store.del(f.key);
      for (const a of attempts.filter(a => a.testId === t.id)) await store.del('attempts/' + a.id);
      await store.del('tests/' + t.id); home();
    };
    cards.appendChild(c);
  }
  const past = el.querySelector('.past');
  const done = attempts.filter(a => a.status === 'done');
  if (!done.length) past.innerHTML = '<p class="sub">Finished tests will show up here.</p>';
  else {
    const tb = h('<table class="results"><tr><th>Date</th><th>Test</th><th>Score</th><th></th></tr></table>');
    for (const a of done) {
      const t = tests.find(t => t.id === a.testId);
      const sc = t ? scoreOf(t, a) : null;
      const tr = h(`<tr class="click"><td>${fmtDate(a.finishedAt)}</td><td>${esc(a.testName)}</td><td>${sc?.graded ? `${sc.correct} / ${sc.graded} correct` : '—'}</td><td style="text-align:right"><button class="linkish" data-a="del" style="color:var(--muted)">Remove</button></td></tr>`);
      tr.onclick = e => { if (e.target.dataset.a === 'del') { e.stopPropagation(); store.del('attempts/' + a.id).then(home); return; } if (t) results(t, a); };
      tb.appendChild(tr);
    }
    past.appendChild(tb);
  }
}

async function settingsDialog() {
  const ver = upd ? await window.inkbookNative.version() : '';
  setTimeout(() => {
    const b = document.getElementById('upd-check'); if (!b) return;
    const msg = document.getElementById('upd-msg');
    const say = st => { msg.textContent = { checking: 'Checking…', none: 'You have the latest version.', downloading: 'Downloading the update…', ready: `Version ${st.version} is ready. Close Settings and select Restart and Update.`, available: `Version ${st.version} is available.`, error: `Couldn't check: ${st.error}`, dev: st.note }[st.status] || ''; };
    b.onclick = async () => { b.disabled = true; say({ status: 'checking' }); say(await upd.check()); b.disabled = false; };
  });
  const v = await modal('Settings', `
    <label class="field">Your name (shown at the bottom of the test screen)<input type="text" id="s-name" value="${esc(settings.name)}"></label>
    <label class="field">Question size<select id="s-zoom">${['S', 'M', 'L'].map(z => `<option value="${z}" ${settings.zoom === z ? 'selected' : ''}>${{ S: 'Small', M: 'Medium', L: 'Large' }[z]}</option>`).join('')}</select></label>
    <label class="field">Desmos API key (optional)<input type="text" id="s-key" value="${esc(settings.desmosKey)}" placeholder="Leave blank to use Desmos' public demo key"></label>
    <p class="sub" style="font-size:13px">The calculator is the Desmos graphing calculator, loaded from desmos.com, so it needs an internet connection.</p>
    ${upd ? `<div style="border-top:1px solid #e3e5ea;margin-top:16px;padding-top:14px;display:flex;align-items:center;gap:12px"><span style="flex:1">Inkbook version <b>${esc(ver)}</b><br><span class="sub" id="upd-msg" style="font-size:13px"></span></span><button class="btn small secondary" id="upd-check">Check for Updates</button></div>` : ''}`,
    [{ label: 'Cancel', value: null }, { label: 'Save', primary: true, value: b => ({ name: b.querySelector('#s-name').value.trim(), zoom: b.querySelector('#s-zoom').value, desmosKey: b.querySelector('#s-key').value.trim() }) }]);
  if (!v) return;
  settings = { ...settings, ...v }; await store.set('settings', settings); home();
}

// ---------- import ----------
async function importFiles(files) {
  files = files.filter(f => /\.pdf$/i.test(f.name) || f.data?.[0] === 0x25);
  if (!files.length) return;
  app.innerHTML = `<div class="center-screen light"><div class="spinner"></div><h2>Reading your PDF…</h2><p class="sub">Finding questions, answer choices, modules and the answer key.</p></div>`;
  const id = uid();
  const test = { id, name: files[0].name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '), createdAt: Date.now(), display: 'smart', files: [], modules: [] };
  const notes = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const key = `pdfs/${id}_${i}`;
      await store.setBin(key, files[i].data);
      test.files.push({ key, name: files[i].name });
      const r = await parsePdf(files[i].data, i);
      if (r.modules.some(m => m.pageMode)) notes.push(`“${files[i].name}” has no readable text (it may be a scan), so each page is shown as one question. You can set each page's answer type below.`);
      test.modules.push(...r.modules);
    }
  } catch (e) {
    console.error(e);
    await modal('This PDF could not be opened', `<p>${esc(e.message || e)}</p>`);
    return home();
  }
  test.modules.forEach(m => m.questions.forEach(q => { q.id = uid(); }));
  await setup(test, true, notes);
}

// ---------- setup / edit ----------
async function setup(test, isNew, notes = []) {
  app.innerHTML = '';
  const nq = test.modules.reduce((s, m) => s + m.questions.length, 0);
  const keyed = test.modules.flatMap(m => m.questions).filter(q => q.answer).length;
  const el = h(`<div style="height:100%;display:flex;flex-direction:column">${topbar()}<div class="page" style="flex:1;width:100%">
    <h1>${isNew ? 'Check your test' : 'Edit test'}</h1>
    <p class="sub">Inkbook found <b>${nq}</b> questions in <b>${test.modules.length}</b> module${test.modules.length === 1 ? '' : 's'}${keyed ? ` and answers for <b>${keyed}</b> of them` : ', but no answer key'}. Fix anything that looks wrong, then save. The answer key is optional.</p>
    ${notes.map(n => `<div class="banner warn">${esc(n)}</div>`).join('')}
    <label class="field">Test name<input type="text" id="t-name" value="${esc(test.name)}"></label>
    <label class="field">How questions are shown<select id="t-display">
      <option value="smart" ${test.display !== 'whole' ? 'selected' : ''}>Bluebook layout: question and each answer choice cut out separately (recommended)</option>
      <option value="whole" ${test.display === 'whole' ? 'selected' : ''}>Whole question as one picture, with A–D buttons below (use if choices look cut off)</option></select></label>
    <div style="display:flex;gap:10px;margin-bottom:22px"><button class="btn small secondary" data-a="key">Add answer key from another PDF</button><button class="btn small secondary" data-a="paste">Type or paste an answer key</button></div>
    <div class="mods"></div>
    <div class="sticky-actions"><button class="btn secondary" data-a="cancel">${isNew ? 'Discard' : 'Cancel'}</button><button class="btn" data-a="save">Save test</button></div>
  </div></div>`);
  app.appendChild(el);
  let docs = null;
  const getPages = async () => (docs ??= new PageCache(await openDocs(test)));

  const drawMods = () => {
    const box = el.querySelector('.mods'); box.innerHTML = '';
    test.modules.forEach((m, mi) => {
      const mb = h(`<div class="module-box"><div class="module-head">
        <h3>Module ${mi + 1} · ${m.questions.length} questions</h3>
        <label class="field">Section<select data-k="section"><option value="rw" ${m.section === 'rw' ? 'selected' : ''}>Reading and Writing</option><option value="math" ${m.section === 'math' ? 'selected' : ''}>Math</option></select></label>
        <label class="field">Time (minutes)<input type="number" min="1" max="300" data-k="minutes" value="${m.minutes}" style="width:110px"></label>
        <button class="linkish" data-a="rm" style="color:var(--red)">Remove module</button></div><div class="qgrid"></div></div>`);
      mb.querySelector('[data-k=section]').onchange = e => { m.section = e.target.value; };
      mb.querySelector('[data-k=minutes]').onchange = e => { m.minutes = Math.max(1, +e.target.value || 1); };
      mb.querySelector('[data-a=rm]').onclick = () => { if (test.modules.length > 1) { test.modules.splice(mi, 1); drawMods(); } };
      const grid = mb.querySelector('.qgrid');
      m.questions.forEach((q, qi) => {
        const t = h(`<div class="qtile"><div class="row"><span class="n">${qi + 1}</span><select><option value="mc" ${q.type === 'mc' ? 'selected' : ''}>Multiple choice</option><option value="spr" ${q.type === 'spr' ? 'selected' : ''}>Grid-in</option></select></div>
          <input placeholder="${q.type === 'mc' ? 'Answer (A–D)' : 'Answer, e.g. 3/4, .75'}" value="${esc(q.answer || '')}">
          <div class="tools"><button class="linkish" data-a="view">Preview</button><button class="linkish" data-a="del" style="color:var(--muted)">Delete</button></div></div>`);
        t.querySelector('select').onchange = e => { q.type = e.target.value; drawMods(); };
        t.querySelector('input').onchange = e => { const v = e.target.value.trim(); q.answer = q.type === 'mc' ? v.toUpperCase().slice(0, 1) : v; e.target.value = q.answer; };
        t.querySelector('[data-a=del]').onclick = () => { m.questions.splice(qi, 1); if (!m.questions.length) test.modules.splice(mi, 1); drawMods(); };
        t.querySelector('[data-a=view]').onclick = async () => preview(test, q, await getPages());
        grid.appendChild(t);
      });
      box.appendChild(mb);
    });
  };
  drawMods();

  el.querySelector('[data-a=key]').onclick = async () => {
    const files = await pickPdfs(); if (!files.length) return;
    const lines = [];
    for (const f of files) { const { pages } = await readLayout(f.data); for (const p of pages) lines.push(...p.lines); }
    const used = applyKey(test.modules, parseKeyLines(lines));
    await modal('Answer key', `<p>${used ? `Filled in ${used} answers.` : 'No answers were found in that PDF. Answers need to look like “1. B” or “Choice B is the best answer”.'}</p>`);
    drawMods();
  };
  el.querySelector('[data-a=paste]').onclick = async () => {
    const txt = await modal('Type or paste an answer key', `<p class="sub">One answer per question, like <b>1. B</b> or <b>1 B 2 D 3 3/4</b>. Start each module with a line such as “Module 2” or begin again at 1.</p><textarea id="k-txt" style="width:100%;height:240px;border:1px solid #b9bdc7;border-radius:8px;padding:10px"></textarea>`,
      [{ label: 'Cancel', value: null }, { label: 'Apply', primary: true, value: b => b.querySelector('#k-txt').value }]);
    if (!txt) return;
    const used = applyKey(test.modules, parseKeyLines(txt.split('\n').map(text => ({ text: text.trim() })).filter(l => l.text)));
    await modal('Answer key', `<p>Filled in ${used} answers.</p>`); drawMods();
  };
  el.querySelector('[data-a=cancel]').onclick = async () => {
    if (isNew) for (const f of test.files) await store.del(f.key);
    home();
  };
  el.querySelector('[data-a=save]').onclick = async () => {
    test.name = el.querySelector('#t-name').value.trim() || 'Practice test';
    test.display = el.querySelector('#t-display').value;
    if (!test.modules.length) return modal('Nothing to save', '<p>This test has no questions left.</p>');
    await saveTest(test); home();
  };
}

async function preview(test, q, pages) {
  const smart = test.display !== 'whole' && !q.pageMode;
  const box = h('<div></div>');
  const add = async (segs, masks, label) => {
    const c = await pages.crop(q.file, segs, masks);
    c.style.width = (c.width / RENDER_SCALE * 1.3) + 'px'; c.style.maxWidth = '100%'; c.style.border = '1px solid #e3e5ea'; c.style.display = 'block'; c.style.margin = '6px 0 12px';
    if (label) box.appendChild(h(`<div style="font-weight:700;font-size:13px;color:var(--muted)">${label}</div>`));
    box.appendChild(c);
  };
  if (smart && q.type === 'mc' && q.choices) { await add(q.stem, q.masks, 'Question'); for (let k = 0; k < 4; k++) await add(q.choices[k], q.masks, 'Choice ' + 'ABCD'[k]); }
  else await add(q.segments, smart ? q.masks : (q.hide || []), null);
  await modal('Preview', '', undefined, 'review-q').catch(() => {});
}

// ---------- options before every test ----------
function preTest(test, inprog) {
  app.innerHTML = '';
  const el = h(`<div style="height:100%;display:flex;flex-direction:column">${topbar()}<div class="page" style="flex:1;width:100%;max-width:820px">
    <h1>${esc(test.name)}</h1>
    <p class="sub">Everything starts out set up exactly like Bluebook. Options marked <span class="badge-x">NOT BLUEBOOK</span> change that for this test only.</p>
    ${inprog ? '<div class="banner warn">Starting over will replace your unfinished attempt at this test.</div>' : ''}
    <div class="opt-list">
      <div class="opt"><div><div class="t">Timing</div><div class="d">Standard time is the same as Bluebook. Extended time works like the testing accommodation.</div></div>
        <select id="o-timing"><option value="std">Standard</option><option value="1.5">Extended time (+50%)</option><option value="2">Extended time (+100%)</option><option value="untimed">Untimed (stopwatch) — not Bluebook</option></select></div>
      <label class="opt"><input type="checkbox" id="o-breaks" checked><div><div class="t">10-minute break between sections <span class="badge-bb">BLUEBOOK</span></div><div class="d">Uncheck to go straight to the next section.</div></div></label>
      <label class="opt"><input type="checkbox" id="o-pause"><div><div class="t">Allow pausing the timer <span class="badge-x">NOT BLUEBOOK</span></div><div class="d">Adds a Pause button next to Hide.</div></div></label>
      <label class="opt"><input type="checkbox" id="o-instant"><div><div class="t">Show if each answer is right as you go <span class="badge-x">NOT BLUEBOOK</span></div><div class="d">Needs an answer key. Shows correct or incorrect as soon as you answer.</div></div></label>
    </div>
    <h2 style="margin-top:10px">Modules to take</h2>
    <div class="opt-list mods"></div>
    <div class="sticky-actions"><button class="btn secondary" data-a="back">Back</button><button class="btn" data-a="go">Start Test</button></div>
  </div></div>`);
  app.appendChild(el);
  const mods = el.querySelector('.mods');
  test.modules.forEach((m, i) => mods.appendChild(h(`<label class="opt"><input type="checkbox" data-mi="${i}" checked><div><div class="t">Module ${i + 1}: ${SECTION_NAME[m.section]}</div><div class="d">${m.questions.length} questions · ${m.minutes} minutes</div></div></label>`)));
  el.querySelector('[data-a=back]').onclick = home;
  el.querySelector('[data-a=go]').onclick = async () => {
    const order = [...mods.querySelectorAll('input:checked')].map(i => +i.dataset.mi);
    if (!order.length) return modal('Choose a module', '<p>Select at least one module to take.</p>');
    const timing = el.querySelector('#o-timing').value;
    if (inprog) await store.del('attempts/' + inprog.id);
    const a = {
      id: uid(), testId: test.id, testName: test.name, startedAt: Date.now(), updatedAt: Date.now(), status: 'active',
      moduleOrder: order, pos: { mi: 0, qi: 0 }, phase: 'intro', used: {}, answers: {},
      options: { timing, timeFactor: timing === 'untimed' ? 1 : timing === 'std' ? 1 : +timing, breaks: el.querySelector('#o-breaks').checked, allowPause: el.querySelector('#o-pause').checked, instant: el.querySelector('#o-instant').checked },
    };
    await saveAttempt(a);
    runExam(test, a);
  };
}

// ---------- run ----------
async function runExam(test, attempt) {
  app.innerHTML = `<div class="center-screen light"><div class="spinner"></div><h2>Getting your test ready…</h2></div>`;
  const pages = new PageCache(await openDocs(test));
  const run = () => {
    current = new Exam({
      root: app, test, attempt, pages, settings,
      save: a => saveAttempt(a),
      onExit: () => home(),
      onFinish: a => allFinished(test, a),
    });
    current.onZoom = z => { settings.zoom = z; store.set('settings', settings); };
    current.start();
  };
  if (attempt.phase === 'intro') {
    attempt.phase = 'question';
    const first = test.modules[attempt.moduleOrder[0]];
    const mins = attempt.moduleOrder.reduce((s, i) => s + test.modules[i].minutes, 0) * (attempt.options.timeFactor || 1);
    app.innerHTML = '';
    const el = h(`<div class="center-screen light"><div style="max-width:620px;text-align:left">
      <h1 style="text-align:center">${esc(test.name)}</h1>
      <div class="box" style="border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.14);padding:24px 28px;line-height:1.6">
        <p><b>Timing.</b> ${attempt.options.timing === 'untimed' ? 'This test is untimed. A stopwatch shows how long you take.' : `You'll have about ${Math.round(mins)} minutes of testing time. Each module has its own timer in the top bar, and a module ends when its time runs out.`}</p>
        <p><b>Scores.</b> ${test.modules.some(m => m.questions.some(q => q.answer)) ? 'When you finish, you\'ll see which questions you got right.' : 'This test has no answer key, so your answers will be saved but not scored.'}</p>
        <p><b>Tools.</b> Use Mark for Review, the answer eliminator (ABC), the question navigator at the bottom, ${first.section === 'rw' ? 'and Highlights & Notes' : 'and the Desmos calculator'}.</p>
      </div>
      <div style="text-align:center;margin-top:24px"><button class="btn">Begin</button></div></div></div>`);
    el.querySelector('.btn').onclick = () => { saveAttempt(attempt); run(); };
    app.appendChild(el);
  } else run();
}

function allFinished(test, a) {
  current?.destroy(); current = null;
  app.innerHTML = '';
  const el = h(`<div class="center-screen light"><h1 style="font-size:34px;margin:0">You're All Finished!</h1>
    <p class="sub" style="max-width:520px">Your answers have been saved.${test.modules.some(m => m.questions.some(q => q.answer)) ? ' Your score report is ready.' : ''}</p>
    <div style="display:flex;gap:12px"><button class="btn secondary" data-a="home">Return to Home</button><button class="btn" data-a="res">View Results</button></div></div>`);
  el.querySelector('[data-a=home]').onclick = home;
  el.querySelector('[data-a=res]').onclick = () => results(test, a);
  app.appendChild(el);
}

// ---------- results ----------
function scoreOf(test, a) {
  let correct = 0, graded = 0;
  const bySec = {};
  for (const mi of a.moduleOrder) {
    const m = test.modules[mi]; if (!m) continue;
    const s = (bySec[m.section] ??= { correct: 0, graded: 0, total: 0 });
    for (const q of m.questions) {
      s.total++;
      if (!q.answer) continue;
      s.graded++; graded++;
      if (isCorrect(q, a.answers[q.id]?.a)) { s.correct++; correct++; }
    }
  }
  return { correct, graded, bySec };
}

async function results(test, a) {
  current?.destroy(); current = null;
  const sc = scoreOf(test, a);
  app.innerHTML = '';
  const el = h(`<div style="height:100%;display:flex;flex-direction:column">${topbar('<button class="btn small secondary" data-a="home">Home</button>')}<div class="page" style="flex:1;width:100%">
    <h1>${esc(test.name)}</h1><p class="sub">Finished ${fmtDate(a.finishedAt || a.updatedAt)}</p>
    <div class="score-row">${sc.graded ? `<div class="score"><div class="k">Total</div><div class="v">${sc.correct} / ${sc.graded}</div><div class="k">correct</div></div>` : ''}
      ${Object.entries(sc.bySec).map(([k, s]) => `<div class="score"><div class="k">${SECTION_NAME[k]}</div><div class="v">${s.graded ? `${s.correct} / ${s.graded}` : `${s.total}`}</div><div class="k">${s.graded ? 'correct' : 'questions, no key'}</div></div>`).join('')}</div>
    ${sc.graded < Object.values(sc.bySec).reduce((x, s) => x + s.total, 0) ? '<p class="sub" style="margin-top:14px">Questions without an answer key are not scored. You can add answers with Edit on the home screen; past results update automatically.</p>' : ''}
    <div class="mods"></div>
    <div style="margin-top:26px;display:flex;gap:10px"><button class="btn" data-a="retake">Take Again</button><button class="btn secondary" data-a="home2">Home</button></div>
  </div></div>`);
  app.appendChild(el);
  el.querySelector('[data-a=home]').onclick = home; el.querySelector('[data-a=home2]').onclick = home;
  el.querySelector('[data-a=retake]').onclick = () => preTest(test, null);
  let pages = null;
  const box = el.querySelector('.mods');
  const secN = {};
  for (const mi of a.moduleOrder) {
    const m = test.modules[mi]; if (!m) continue;
    secN[m.section] = (secN[m.section] || 0) + 1;
    box.appendChild(h(`<h2>${SECTION_NAME[m.section]} · Module ${secN[m.section]}</h2>`));
    const tb = h('<table class="results"><tr><th>Question</th><th>Correct answer</th><th>Your answer</th><th>Result</th><th>Time</th><th></th></tr></table>');
    m.questions.forEach((q, qi) => {
      const s = a.answers[q.id] || {};
      const ok = isCorrect(q, s.a);
      const tr = h(`<tr class="click"><td><b>${qi + 1}</b>${s.mk ? ' <span title="Marked for review" style="color:var(--red)">🔖</span>' : ''}</td><td>${esc(q.answer || '—')}</td><td>${esc(s.a || 'Omitted')}</td>
        <td>${ok === true ? '<span class="mark-ok">✓ Correct</span>' : ok === false ? '<span class="mark-no">✗ Incorrect</span>' : !q.answer ? '<span class="sub">No key</span>' : '<span class="mark-no">Omitted</span>'}</td><td>${fmtTime(s.t)}</td><td class="linkish">Review</td></tr>`);
      tr.onclick = async () => reviewQuestion(test, q, s, qi, pages ??= new PageCache(await openDocs(test)));
      tb.appendChild(tr);
    });
    box.appendChild(tb);
  }
}

async function reviewQuestion(test, q, s, qi, pages) {
  const smart = test.display !== 'whole' && !q.pageMode;
  const box = h('<div></div>');
  const img = async segs => { const c = await pages.crop(q.file, segs, smart ? q.masks : (q.hide || [])); c.style.width = (c.width / RENDER_SCALE * 1.3) + 'px'; c.style.maxWidth = '100%'; c.style.display = 'block'; return c; };
  if (smart && q.type === 'mc' && q.choices) {
    box.appendChild(await img(q.stem));
    const ch = h('<div class="choices" style="margin-top:14px"></div>');
    for (let k = 0; k < 4; k++) {
      const L = 'ABCD'[k];
      const b = h(`<div class="choice-row"><div class="choice"><span class="letter">${L}</span><span class="content"></span></div></div>`);
      b.querySelector('.content').appendChild(await img(q.choices[k]));
      if (q.answer && isCorrect(q, L)) b.firstChild.classList.add('correct'); else if (s.a === L) b.firstChild.classList.add('wrong');
      ch.appendChild(b);
    }
    box.appendChild(ch);
  } else {
    box.appendChild(await img(q.segments));
  }
  box.appendChild(h(`<p style="margin-top:16px"><b>Your answer:</b> ${esc(s.a || 'Omitted')} &nbsp; · &nbsp; <b>Correct answer:</b> ${esc(q.answer || 'not in the key')}</p>`));
  if (q.explanation?.length) { box.appendChild(h('<h3>Explanation</h3>')); box.appendChild(await img(q.explanation)); }
  const back = h(`<div class="modal-back"><div class="modal review-q"><h2>Question ${qi + 1}</h2><div class="mb"></div><div class="foot"><button class="btn">Close</button></div></div></div>`);
  back.querySelector('.mb').appendChild(box);
  back.querySelector('.btn').onclick = () => back.remove();
  document.getElementById('modal-root').appendChild(back);
}

// ---------- drag & drop ----------
let dragDepth = 0, hint = null;
window.addEventListener('dragenter', e => { if (current || !e.dataTransfer?.types.includes('Files')) return; dragDepth++; if (!hint) { hint = h('<div class="drop-hint">Drop PDFs to add a practice test</div>'); document.body.appendChild(hint); } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; hint?.remove(); hint = null; } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', async e => {
  e.preventDefault(); dragDepth = 0; hint?.remove(); hint = null;
  if (current) return;
  const files = await Promise.all([...e.dataTransfer.files].map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  importFiles(files);
});

// ---------- boot ----------
(async () => {
  settings = { ...settings, ...(await store.get('settings') || {}) };
  if (!settings.name) {
    const name = await modal('Welcome to Inkbook', `<p>Practice with your own PDF tests in a Bluebook-style testing app.</p><label class="field">What's your name?<input type="text" id="w-name" placeholder="Your name"></label>`, [{ label: 'Continue', primary: true, value: b => b.querySelector('#w-name').value.trim() }]);
    settings.name = name || 'Student'; await store.set('settings', settings);
  }
  home();
})();
