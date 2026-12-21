/* Connects stations, controls, chart, size ruler and the 3D stage. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), make = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
  const { sig, fmtD, fmtT } = labFormat;
  let stage;
  try { stage = new Stage($('#view'), $('#labels')); } catch (e) { $('#no-gl').hidden = false; $('#no-gl small').textContent = e.message; return; }
  const chart = new Chart($('#chart')), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const params = STATIONS.map(s => ({ ...s.defaults })), answers = STATIONS.map(() => null);
  let at = 0, st = STATIONS[0], run = null, playing = !calm, speed = 1, ghost = null, finished = false, lastPanel = 0;

  /* ---------- navigation ---------- */
  STATIONS.forEach((s, i) => { const b = make('button'); b.type = 'button'; if (i) b.append(make('b', '', i)); b.append(s.nav); b.onclick = () => open(i); $('#nav').append(b); });
  function open(i, push = true) {
    at = i; st = STATIONS[i]; ghost = null; run = null; playing = !calm;
    if (push) history.replaceState(null, '', '#' + st.id);
    [...$('#nav').children].forEach((b, k) => k === i ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'));
    $('#nav').children[i].scrollIntoView({ block: 'nearest', inline: 'center' });
    document.body.classList.toggle('home', i === 0);
    $('#title').textContent = st.title; $('#lead').replaceChildren(...st.lead.map(t => make('p', '', t))); $('#note').textContent = st.note;
    $('#back').hidden = i === 0; $('#next').textContent = i === 0 ? 'Start with aerosol' : i < STATIONS.length - 1 ? 'Next: ' + STATIONS[i + 1].nav : 'Back to the cloud';
    stage.minPitch = st.minPitch ?? -1.2; stage.view(st.cam, true); $('#guide').scrollTop = $('#bench').scrollTop = 0;
    buildControls(); buildQuestion(); start();
  }
  $('#next').onclick = () => open((at + 1) % STATIONS.length); $('#back').onclick = () => open(at - 1);
  $('#labels').addEventListener('click', e => { const g = e.target.dataset.go; if (g) open(+g); });
  addEventListener('hashchange', () => { const i = STATIONS.findIndex(s => '#' + s.id === location.hash); if (i >= 0 && i !== at) open(i, false); });

  // On narrow windows the instruments sit in the guide column, right after the introduction.
  const narrow = matchMedia('(max-width: 1180px)');
  const place = () => { if (narrow.matches) $('#lead').after($('#bench')); else $('main').append($('#bench')); };
  narrow.addEventListener('change', place); place();

  /* ---------- controls ---------- */
  const show = (c, v) => (c.log ? sig(v, 2) : sig(v, 3)) + (c.unit ? (c.unit === '%' ? ' %' : ' ' + c.unit) : '');
  function buildControls() {
    const p = params[at], box = $('#controls'); box.replaceChildren();
    for (const c of st.params) {
      const w = make('div', 'control'); w.dataset.key = c.key; const id = 'c-' + c.key;
      if (c.options) {
        const f = make('fieldset'); f.append(make('legend', '', c.label)); const g = make('div', 'choices');
        for (const [v, n] of c.options) { const l = make('label'), r = make('input'); r.type = 'radio'; r.name = id; r.value = v; r.checked = p[c.key] === v; r.onchange = () => change(c, v); l.append(r, make('span', '', n)); g.append(l); }
        f.append(g); w.append(f);
      } else {
        const l = make('label', '', c.label); l.htmlFor = id; const o = make('output', '', show(c, p[c.key])); o.htmlFor = id;
        const r = make('input'); r.type = 'range'; r.id = id; const f = c.log ? Math.log10 : x => x;
        r.min = f(c.min); r.max = f(c.max); r.step = c.log ? .01 : c.step; r.value = f(p[c.key]);
        const val = () => c.log ? Math.min(c.max, Math.max(c.min, +(10 ** +r.value).toPrecision(2))) : +r.value;
        const text = () => { o.textContent = show(c, val()); r.setAttribute('aria-valuetext', o.textContent); r.style.setProperty('--f', (r.value - r.min) / (r.max - r.min)); };
        r.oninput = () => { text(); change(c, val()); }; text();
        const top = make('div', 'row'); top.append(l, o); w.append(top, r);
      }
      box.append(w);
    }
    gate();
  }
  const gate = () => { for (const c of st.params) if (c.when) $(`[data-key="${c.key}"]`).hidden = !c.when(params[at]); };
  function change(c, v) {
    params[at][c.key] = v; gate();
    if (st.live?.includes(c.key)) { panel(); return; }
    start();
  }

  /* ---------- question ---------- */
  function buildQuestion() {
    const q = st.q, box = $('#question'); box.hidden = !q; if (!q) return;
    box.replaceChildren(make('h3', '', 'Predict, then test'), make('p', '', q.text));
    const list = make('div', 'answers'), out = make('div', 'feedback'); out.setAttribute('aria-live', 'polite');
    const mark = k => {
      answers[at] = k; [...list.children].forEach((b, i) => { b.className = i === q.answer ? 'right' : i === k ? 'wrong' : ''; b.setAttribute('aria-pressed', i === k); });
      out.replaceChildren(make('p', '', (k === q.answer ? 'Yes. ' : `Not quite. The answer is “${q.options[q.answer]}”. `) + q.why));
      const t = make('button', 'primary', q.setLabel); t.type = 'button'; t.onclick = () => { params[at] = { ...q.set }; buildControls(); start(); $('#view').scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); }; out.append(t);
    };
    q.options.forEach((o, i) => { const b = make('button', '', o); b.type = 'button'; b.onclick = () => mark(i); list.append(b); });
    box.append(list, out); if (answers[at] !== null) mark(answers[at]);
  }

  /* ---------- running ---------- */
  function start() {
    if (st.compare && run) { const h = run.chart().series[0].pts; if (h.length > 12) ghost = h; }
    run = st.create(params[at]); finished = false;
    stage.sky({ ...st.sky, ...run.sky });
    $('#chart').hidden = !run.chart; $('#transport').hidden = at === 0; playing = playing || !calm; buttons(); panel();
  }
  const rateNow = () => (run.rate ?? (typeof st.rate === 'function' ? st.rate(params[at]) : st.rate ?? 1)) * speed;
  function buttons() {
    $('#play').textContent = finished ? 'Run again' : playing ? 'Pause' : 'Play';
    const r = rateNow(); $('#lapse').textContent = finished ? 'Run finished' : st.endless ? '' : r >= 1.5 ? `1 second here = ${fmtT(r)}` : r > .67 ? 'Real time' : `Slowed ${sig(1 / r, 2)} times`;
  }
  $('#play').onclick = () => { if (finished) { playing = true; start(); } else playing = !playing; buttons(); };
  $('#restart').onclick = () => { playing = true; start(); };
  $('#recenter').onclick = () => stage.view({ ...st.cam });
  document.querySelectorAll('[name=speed]').forEach(r => { r.onchange = () => { speed = +r.value; buttons(); }; });
  addEventListener('keydown', e => { if (e.key === ' ' && (e.target === document.body || e.target.id === 'view')) { e.preventDefault(); $('#play').click(); } });

  /* ---------- readouts, size ruler, scale bar ---------- */
  const LO = -8, HI = -1.8, pos = D => (Math.log10(D) - LO) / (HI - LO) * 100;
  for (const [D, n] of [[1e-7, 'Typical CCN'], [2e-5, 'Cloud droplet'], [2e-4, 'Drizzle'], [2e-3, 'Raindrop']]) { const t = make('span', 'known', n); t.style.left = pos(D) + '%'; t.append(make('small', '', fmtD(D))); $('#ruler').append(t); }
  const pins = [0, 1, 2].map(() => { const p = make('span', 'pin'); p.append(make('b')); $('#ruler').append(p); return p; });
  function panel() {
    if (run.chart) { const s = run.chart(); if (st.compare && ghost) s.ghost = ghost; chart.draw(s); }
    const rows = run.read(), box = $('#readouts');
    if (box.childElementCount !== rows.length) box.replaceChildren(...rows.map(() => { const d = make('div'); d.append(make('dt'), make('dd')); return d; }));
    rows.forEach(([k, v], i) => { const [a, b] = box.children[i].children; if (a.textContent !== k) a.textContent = k; if (b.textContent !== v) b.textContent = v; });
    const z = run.sizes(); pins.forEach((p, i) => { p.hidden = !z[i]; if (!z[i]) return; p.style.left = Math.min(100, Math.max(0, pos(z[i][0]))) + '%'; p.firstChild.textContent = z[i][1] ? `${z[i][1]}, ${fmtD(z[i][0])}` : ''; p.classList.toggle('late', pos(z[i][0]) > 78); p.classList.toggle('early', pos(z[i][0]) < 18); });
  }
  function scaleBar() {
    const m = run.mPerUnit; $('#scale').hidden = !m; if (!m) return;
    const px = stage.pxPerUnit() / m, raw = 130 / px, p = 10 ** Math.floor(Math.log10(raw)), v = [5, 2, 1].find(k => k * p <= raw) * p;
    $('#scale i').style.width = v * px + 'px'; $('#scale span').textContent = fmtD(v);
  }
  let last = performance.now();
  function frame(now) {
    // The first frame's timestamp can precede the start, so the step is never negative.
    const real = Math.max(0, Math.min(.05, (now - last) / 1000)); last = now; stage.now = now / 1000;
    if (playing && !finished) {
      run.step(real * rateNow(), real * Math.sqrt(speed));
      if (run.done?.()) { finished = true; buttons(); panel(); }
    }
    stage.begin(); run.draw(stage); stage.end(real); scaleBar();
    if (now - lastPanel > 120) { lastPanel = now; if (playing && !finished) panel(); }
    requestAnimationFrame(frame);
  }
  addEventListener('resize', () => panel());
  $('#view').addEventListener('webglcontextlost', () => { $('#no-gl').hidden = false; $('#no-gl small').textContent = 'The graphics context was lost. Reload the page.'; });
  window.lab = { get run() { return run; }, get station() { return st; }, stage, open, params, advance(s) { for (let k = 0; k < s * 20 && !run.done?.(); k++) run.step(.05 * rateNow(), .05); if (run.done?.()) { finished = true; buttons(); } panel(); } };
  open(Math.max(0, STATIONS.findIndex(s => '#' + s.id === location.hash)), false); requestAnimationFrame(frame);
})();
