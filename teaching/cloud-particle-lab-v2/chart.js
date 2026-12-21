/* One small line-chart component: linear or log axes, reference lines, moving dots,
 * a faint previous run, hover readout and a data table. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (t, a = {}, text) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (text !== undefined) e.textContent = text; return e; };
  const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
  const num = v => { const a = Math.abs(v); return a === 0 ? '0' : a >= 1000 ? Math.round(v).toLocaleString('en-US') : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : String(+v.toPrecision(2)); };
  const tickText = v => v >= 1e6 ? v / 1e6 + 'M' : v >= 1e4 ? v / 1e3 + 'K' : Math.abs(v) >= 1000 ? v.toLocaleString('en-US') : String(+v.toPrecision(3)).replace('-', '−');
  function ticks(ax, want) {
    if (ax.log) { const o = []; for (let e = Math.ceil(Math.log10(ax.min) - 1e-9); e <= Math.log10(ax.max) + 1e-9; e++) o.push(+(10 ** e).toPrecision(1)); return o; }
    const raw = (ax.max - ax.min) / want, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 5, 10].find(k => k * p >= raw) * p, o = [];
    for (let v = Math.ceil(ax.min / s - 1e-9) * s; v <= ax.max + 1e-9; v += s) o.push(Math.abs(v) < s * 1e-6 ? 0 : v);
    return o;
  }
  class Chart {
    constructor(root) {
      this.root = root; this.svg = root.querySelector('svg'); this.legend = root.querySelector('.legend'); this.tip = root.querySelector('.tip');
      this.title = root.querySelector('h3'); this.table = root.querySelector('table'); this.details = root.querySelector('details'); this.hover = null;
      this.svg.addEventListener('pointermove', e => { const b = this.svg.getBoundingClientRect(); this.hover = [(e.clientX - b.left) * this.W / b.width, (e.clientY - b.top) * this.H / b.height]; this.draw(this.spec); });
      this.svg.addEventListener('pointerleave', () => { this.hover = null; this.draw(this.spec); });
      this.details.addEventListener('toggle', () => this.draw(this.spec));
    }
    draw(spec) {
      if (!spec) return; this.spec = spec;
      const W = this.W = Math.max(260, this.svg.clientWidth), H = this.H = 224, L = 46, R = 14, T = 10, B = 36, { x, y } = spec;
      this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const map = (ax, a, b) => { const f = ax.log ? Math.log10 : v => v, lo = f(ax.min), hi = f(ax.max); return v => a + (f(v) - lo) / (hi - lo) * (b - a); };
      const X = map(x, L, W - R), Y = map(y, H - B, T), out = [];
      const clip = el('clipPath', { id: 'plot' }); clip.append(el('rect', { x: L, y: T - 3, width: W - L - R + 5, height: H - B - T + 6 })); out.push(clip);
      for (const v of ticks(y, 4)) { out.push(el('line', { class: 'grid', x1: L, x2: W - R, y1: Y(v), y2: Y(v) })); out.push(el('text', { class: 'tick', x: L - 7, y: Y(v) + 4, 'text-anchor': 'end' }, tickText(v))); }
      for (const v of ticks(x, 5)) out.push(el('text', { class: 'tick', x: X(v), y: H - B + 16, 'text-anchor': 'middle' }, tickText(v)));
      out.push(el('line', { class: 'axis', x1: L, x2: W - R, y1: H - B, y2: H - B }));
      out.push(el('text', { class: 'axis-name', x: (L + W - R) / 2, y: H - 4, 'text-anchor': 'middle' }, x.label));
      const g = el('g', { 'clip-path': 'url(#plot)' });
      const path = pts => { let d = ''; for (const [a, b] of pts) if (isFinite(a) && isFinite(b) && (!y.log || b > 0) && (!x.log || a > 0)) d += (d ? 'L' : 'M') + X(a).toFixed(1) + ' ' + Math.max(-999, Math.min(1999, Y(b))).toFixed(1); return d; };
      for (const r of spec.refs || []) {
        const v = r.axis === 'x', q = v ? X(r.value) : Y(r.value); if (v ? q < L || q > W - R : q < T - 1 || q > H - B + 1) continue;
        g.append(el('line', v ? { class: 'ref', x1: q, x2: q, y1: T, y2: H - B } : { class: 'ref', x1: L, x2: W - R, y1: q, y2: q }));
        const flip = v && q > W - 130;
        g.append(el('text', v ? { class: 'ref-name', x: q + (flip ? -5 : 5), y: T + (r.low ? 130 : 10), 'text-anchor': flip ? 'end' : 'start' } : { class: 'ref-name', x: r.left ? L + 5 : W - R - 3, y: q - 5, 'text-anchor': r.left ? 'start' : 'end' }, r.label));
      }
      if (spec.ghost) g.append(el('path', { class: 'ghost', d: path(spec.ghost) }));
      spec.series.forEach((s, i) => {
        g.append(el('path', { class: 'line', d: path(s.pts), stroke: COLORS[i] }));
        const e = s.pts[s.pts.length - 1]; if (s.end && e && (!y.log || e[1] > 0)) g.append(el('circle', { class: 'dot', cx: X(e[0]), cy: Y(e[1]), r: 4.5, fill: COLORS[i] }));
      });
      for (const d of spec.dots || []) {
        g.append(el('circle', { class: 'dot', cx: X(d.x), cy: Y(d.y), r: 5, fill: d.s === undefined ? 'var(--ink)' : COLORS[d.s] }));
        if (d.label) { const right = X(d.x) > W * .6; g.append(el('text', { class: 'ref-name strong', x: X(d.x) + (right ? -9 : 9), y: Y(d.y) + 4, 'text-anchor': right ? 'end' : 'start' }, d.label)); }
      }
      out.push(g);
      this.tip.hidden = true;
      if (this.hover && this.hover[0] >= L && this.hover[0] <= W - R) {
        const hx = this.hover[0], rows = []; let at = null;
        spec.series.forEach((s, i) => { let best = null, bd = 1e9; for (const p of s.pts) { const d = Math.abs(X(p[0]) - hx); if (d < bd) { bd = d; best = p; } } if (best && bd < 24) { rows.push([i, s.name, best]); if (at === null) at = best[0]; } });
        if (rows.length) {
          out.push(el('line', { class: 'cross', x1: hx, x2: hx, y1: T, y2: H - B }));
          this.tip.hidden = false; this.tip.replaceChildren();
          const line = (t, c) => { const d = document.createElement('div'); if (c !== undefined) { const k = document.createElement('i'); k.style.background = COLORS[c]; d.append(k); } d.append(t); this.tip.append(d); };
          line(`${x.short || x.label}: ${num(at)}`); for (const [i, n, p] of rows) line(`${n}: ${num(p[1])}`, i);
          const left = hx / W * 100; this.tip.style.left = left + '%'; this.tip.style.transform = `translateX(${left > 55 ? '-108%' : '8%'})`;
        }
      }
      this.svg.replaceChildren(...out);
      this.title.textContent = spec.title; this.svg.setAttribute('aria-label', `${spec.title}. ${y.label} against ${x.label}. Values are in the data table below.`);
      const key = JSON.stringify([spec.series.map(s => s.name), spec.ghost && (spec.ghostName || 1)]);
      if (key !== this.key) {
        this.key = key; this.legend.replaceChildren();
        const add = (n, c, cls = '') => { const s = document.createElement('span'), k = document.createElement('i'); k.style.background = c; k.className = cls; s.append(k, n); this.legend.append(s); };
        if (spec.series.length > 1) spec.series.forEach((s, i) => add(s.name, COLORS[i]));
        if (spec.ghost) add(spec.ghostName || 'Previous run', 'var(--ghost)');
      }
      if (this.details.open) {
        const tr = (cells, t) => { const r = document.createElement('tr'); for (const c of cells) { const d = document.createElement(t); d.textContent = c; r.append(d); } return r; };
        const rows = [tr([x.label, ...spec.series.map(s => s.name)], 'th')];
        const base = spec.series.reduce((a, s) => s.pts.length > a.length ? s.pts : a, []), n = Math.min(12, base.length);
        for (let k = 0; k < n; k++) { const i = Math.round(k * (base.length - 1) / Math.max(1, n - 1)); rows.push(tr([num(base[i][0]), ...spec.series.map(s => s.pts[i] ? num(s.pts[i][1]) : '')], 'td')); }
        this.table.replaceChildren(...rows);
      }
    }
  }
  window.Chart = Chart;
})();
