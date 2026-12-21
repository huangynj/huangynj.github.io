/* The overview and the nine stations. Each station describes its controls, text and question, and
 * create(params) returns one run: step(simulated seconds), draw(stage), chart(), read(), sizes(). */
(function () {
  'use strict';
  const P = Physics, C = P.C, V = V3, Q = Quat, { PI, sin, cos, sqrt, log, exp, min, max, pow, cbrt } = Math;
  const hex = hexColor;
  const COL = { water: hex('#b9dcf2'), cold: hex('#b6c6f5'), ice: hex('#f3f9ff'), frost: hex('#ffffff'), dust: hex('#a4713c'), salt: hex('#ffffff'), sulfate: hex('#f0e3b4'), organic: hex('#7c9a54'), soot: hex('#2a2a2c'), sun: hex('#f2b705'), white: [1, 1, 1], ink: hex('#1d2a36'), vapor: hex('#ffffff'), up: hex('#f7f3e6') };

  /* ---------- number formats ---------- */
  const sig = (v, n = 2) => { const s = +v.toPrecision(n); return Math.abs(s) >= 1000 ? Math.round(s).toLocaleString('en-US') : String(s).replace('-', '−'); };
  const fmtD = d => d < 1e-6 ? sig(d * 1e9, 2) + ' nm' : d < 1e-3 ? sig(d * 1e6, d < 1e-4 ? 2 : 3) + ' µm' : sig(d * 1e3, 2) + ' mm';
  const fmtT = s => s < 90 ? Math.round(s) + ' s' : s < 5400 ? sig(s / 60, 2) + ' min' : s < 1.3e5 ? sig(s / 3600, 2) + ' h' : sig(s / 86400, 2) + ' days';
  const deg = (t, n = 1) => t.toFixed(n).replace('-', '−') + ' °C';
  const thin = (a, n = 160) => { if (a.length <= n) return a; const o = []; for (let i = 0; i < n; i++) o.push(a[Math.round(i * (a.length - 1) / (n - 1))]); return o; };
  const cloudPuffs = (rnd, blobs, n) => Array.from({ length: n }, () => {
    let k = rnd() * blobs.reduce((s, b) => s + b[6], 0), b = blobs[0]; for (b of blobs) { k -= b[6]; if (k < 0) break; }
    const d = V.unit([P.normal(rnd), P.normal(rnd), P.normal(rnd)]), r = pow(rnd(), .28);
    return { p: [b[0] + d[0] * r * b[3], b[1] + d[1] * r * b[4], b[2] + d[2] * r * b[5]], n: d, s: (.55 + rnd() * .6) * b[7] };
  });

  /* ================= overview ================= */
  const JOURNEY = [[-9, .5, 3], [-4.6, .8, 1.6], [-1.6, 1.8, .6], [-.8, 3.0, .4], [-.3, 4.3, .5], [0, 7.6, .4], [1.2, 10.6, .6], [2.6, 8.7, .9], [3.5, 6.7, 1], [4.2, 4.2, 1.1], [4.7, 1.6, 1.2], [5, .1, 1.2]];
  const MARK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => JOURNEY[i]);
  function spline(pts, t) {
    const n = pts.length - 1, u = min(n - 1e-6, max(0, t * n)), i = Math.floor(u), f = u - i, g = k => pts[min(n, max(0, k))];
    return [0, 1, 2].map(a => { const [p0, p1, p2, p3] = [g(i - 1)[a], g(i)[a], g(i + 1)[a], g(i + 2)[a]]; return .5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3); });
  }
  const overview = {
    id: 'overview', nav: 'The cloud', title: 'From a speck to a raindrop',
    lead: ['Every raindrop starts on a particle too small to see. To fall as rain it must gain about a million times the volume of a cloud droplet.',
      'Follow the yellow path through the storm. Each number is a station where you can zoom in, change the conditions, and test what makes the particle grow.'],
    sky: { top: '#2c6cab', mid: '#d6e6ef', low: '#7f929c', dir: [.55, .6, .6], fog: .008 },
    cam: { yaw: .2, pitch: .08, dist: 26, target: [1, 7, 0], limits: [14, 48] }, minPitch: .02,
    note: 'A sketch of a deep convective cloud, about 12 km tall. The cloud, the path and where the particles sit are drawn, not simulated. Particles are greatly enlarged and shown through the cloud. Amber: aerosol. Blue: liquid drops (darker blue: supercooled). White: ice crystals, snow and graupel.',
    params: [], defaults: {},
    create() {
      const rnd = P.rng(11), n = JOURNEY.length - 1, LOOP = 40;
      const puffs = cloudPuffs(rnd, [[-.4, 2.9, 0, 3.4, 1, 2.8, 70, 1.5], [3.6, 3.6, .4, 2.2, .9, 2.2, 48, 1.4], [0, 5.4, 0, 2.5, 2.2, 2.3, 80, 1.5], [.2, 8.6, 0, 2.3, 2.3, 2.2, 80, 1.45], [.6, 11.6, 0, 3, 1.5, 2.6, 80, 1.5], [4.6, 12.6, 0, 5.4, .65, 3.2, 110, 1.35], [-2.8, 12.4, 0, 2.6, .6, 2.4, 45, 1.2], [.4, 13.6, 0, 1.5, .9, 1.4, 26, 1.1]], 520);
      const path = Array.from({ length: 91 }, (_, i) => spline(JOURNEY, i / 90));
      // Background particles where each kind typically lives. Positions are illustrative, not simulated.
      const many = (k, f) => Array.from({ length: k }, () => ({ ...f(), f: rnd() * 6.3, rot: Q.random(rnd), u: rnd() }));
      const tower = (y0, y1, R) => () => { const r = R * sqrt(rnd()), a = rnd() * 2 * PI; return { p: [r * cos(a) - .2, y0 + (y1 - y0) * rnd(), .9 * r * sin(a)], y0, y1 }; };
      const aerosol = many(70, () => ({ p: [-10 + 10 * rnd(), .15 + .9 * rnd(), -3 + 6 * rnd()] }));
      const warm = many(70, tower(1.4, 4.7, 2.3)), cold = many(55, tower(4.9, 10.6, 2.1));
      const ice = many(75, () => ({ p: [-2.6 + 10.5 * rnd(), 9.8 + 3.6 * rnd(), -2.4 + 4.8 * rnd()] }));
      const graupel = many(22, () => ({ p: [2.2 + 2.4 * rnd(), 5.2 + 3.8 * rnd(), -1 + 2.4 * rnd()] }));
      const rain = many(240, () => ({ p: [2.6 + 3.6 * rnd(), 2.9 * rnd(), -1.3 + 4 * rnd()] }));
      const seen = { alpha: .97 };                         // drawn after the cloud, so it shows through it
      // The traveling particle: what it is at each part of the path (k counts path points, stations at 1-10)
      const STAGES = [[0, 'Aerosol particle'], [1.5, 'Haze droplet'], [2.5, 'Cloud droplet'], [3.5, 'Drizzle drop'], [4.6, 'Supercooled drop freezes'], [5.4, 'Ice crystal grows'], [6.6, 'Graupel'], [7.6, 'Graupel sheds splinters'], [8.6, 'Graupel melts'], [9.6, 'Raindrop']];
      let t = 0;
      const traveler = (s0, q, k) => {
        const s = { add: (m, x, r, c, o) => s0.add(m, x, typeof r === 'number' ? r * 1.5 : r.map(v => v * 1.5), c, o), label: (...a) => s0.label(...a) };   // drawn 1.5 times larger to stay easy to follow
        const stage = STAGES.filter(x => k >= x[0]).length - 1, f = min(1, (k - STAGES[stage][0]) / ((STAGES[stage + 1] || [n])[0] - STAGES[stage][0]));
        const rot = Q.axis([.3, 1, .2], t * .8), o = { ...seen, rot };
        switch (stage) {
          case 0: s.add('dust', q, .13, COL.dust, o); break;
          case 1: s.add('dust', q, .1, COL.dust, o); s.add('dot', q, .13 + .05 * f, COL.water, { mat: 'shell', alpha: .8 }); break;
          case 2: s.add('sphere', q, .17, COL.water, { mat: 'water', ...seen }); break;
          case 3: s.add('sphere', q, .2 + .05 * f, COL.water, { mat: 'water', ...seen }); break;
          case 4: s.add(f < .5 ? 'sphere' : 'rough', q, .25, f < .5 ? COL.cold : COL.ice, { mat: f < .5 ? 'water' : 'ice', ...o, glow: f > .5 ? .5 * (1 - f) : 0 }); break;
          case 5: { const r = .22 + .3 * f; s.add('dendrite', q, [r, .03, r], COL.ice, { mat: 'ice', ...o }); break; }
          case 6: s.add('rough', q, .3 + .05 * f, COL.frost, { mat: 'ice', ...o }); break;
          case 7: s.add('rough', q, .36, COL.frost, { mat: 'ice', ...o });
            for (let i = 0; i < 6; i++) { const ph = (t * .9 + i / 6) % 1, a = i * 1.05; s.add('hex', V.add(q, [cos(a) * (.4 + ph * .9), (ph - .3) * .6, sin(a) * (.4 + ph * .9)]), [.04, .1, .04], COL.ice, { mat: 'ice', alpha: .97 * (1 - ph), glow: .3 }); }
            break;
          case 8: s.add('rough', q, .36 - .1 * f, COL.frost, { mat: 'ice', ...o }); s.add('dot', q, .38 - .06 * f, COL.water, { mat: 'shell', alpha: .9 }); break;
          default: s.add('sphere', q, [.26, .21, .26], COL.water, { mat: 'water', ...seen });
        }
        s0.add('sphere', q, .8, COL.sun, { mat: 'shell', alpha: .6 });
        s.label(STAGES[stage][1], V.add(q, [-2.1, .7, 0]), 'lead');
      };
      return {
        step(d) { t += d; },
        draw(s) {
          s.add('disc', [0, -.06, 0], [70, .05, 70], hex('#6f8a5c'));
          for (const p of puffs) s.puff(p.p, p.s, [1, 1, 1].map(() => .84 + .16 * min(1, p.p[1] / 9)), .5, p.n);
          const wrap = (v, lo, hi) => lo + (((v - lo) % (hi - lo)) + (hi - lo)) % (hi - lo);
          for (const a of aerosol) s.add(a.u < .7 ? 'dust' : 'grain', [wrap(a.p[0] + t * .22, -10, 0), a.p[1] + .1 * sin(t * .7 + a.f), a.p[2]], .065, a.u < .7 ? COL.dust : COL.sulfate, { rot: a.rot });
          for (const c of warm) s.add('dot', [c.p[0] + .05 * sin(t + c.f), wrap(c.p[1] + t * .12, c.y0, c.y1), c.p[2]], .075, COL.water, { mat: 'water', ...seen });
          for (const c of cold) s.add('dot', [c.p[0] + .05 * sin(t + c.f), wrap(c.p[1] + t * .15, c.y0, c.y1), c.p[2]], .075, COL.cold, { mat: 'water', ...seen });
          for (const c of ice) { const r = c.u < .7 ? [.1, .025, .1] : [.16, .02, .16]; s.add(c.u < .7 ? 'hex' : 'dendrite', [wrap(c.p[0] + t * .08, -2.6, 7.9), c.p[1] + .1 * sin(t * .5 + c.f), c.p[2]], r, COL.ice, { mat: 'ice', ...seen, rot: Q.mul(Q.axis([0, 1, 0], t * .3 + c.f), c.rot) }); }
          for (const g of graupel) s.add('rough', [g.p[0], wrap(g.p[1] - t * .35, 5.2, 9), g.p[2]], .1, COL.frost, { mat: 'ice', ...seen, rot: g.rot });
          for (const r of rain) { const h = wrap(r.p[1] - t * 1.6, 0, 2.9); s.add('sphere', [r.p[0], h, r.p[2]], [.05, .042, .05], COL.water, { mat: 'water' }); s.add('rod', [r.p[0], h + .16, r.p[2]], [.008, .28, .008], hex('#e6f1f9'), { mat: 'flat', alpha: .35 }); }
          for (let i = 0; i < 90; i++) s.line(path[i], path[i + 1], .05, COL.sun, { alpha: .85 });
          const u = (t / LOOP) % 1; traveler(s, spline(JOURNEY, u), u * n);
          s.line([-6, 4.8, 0], [7, 4.8, 0], .018, COL.ink, { alpha: .4 }); s.label('0 °C, about 4 km', [7.6, 4.8, 0], 'quiet');
          s.line([-6, 11.8, 0], [7, 11.8, 0], .018, COL.ink, { alpha: .4 }); s.label('−38 °C, about 10 km', [7.6, 11.4, 0], 'quiet');
          MARK.forEach((m, i) => s.label(String(i + 1), m, 'stop', String(i + 1)));
        },
        read: () => [], sizes: () => []
      };
    }
  };

  /* ================= 1 aerosol ================= */
  const AIR_SKY = {
    marine: { top: '#3f86bf', mid: '#dcebf2', low: '#3c7f96' }, rural: { top: '#5f98c6', mid: '#e3ebe4', low: '#7f9a76' },
    urban: { top: '#8794a0', mid: '#ded6c6', low: '#75695c' }, desert: { top: '#90a3ac', mid: '#efdcb6', low: '#b58a52' }
  };
  const MIX = { marine: [['cube', 'salt', .6], ['grain', 'sulfate', 1]], rural: [['grain', 'sulfate', .5], ['grain', 'organic', 1]], urban: [['grain', 'soot', .45], ['grain', 'sulfate', .8], ['grain', 'organic', 1]], desert: [['dust', 'dust', .92], ['grain', 'sulfate', 1]] };
  const aerosol = {
    id: 'aerosol', nav: 'Aerosol', title: 'Aerosol: the air is never empty',
    lead: ['Sea spray, smoke, dust and chemical haze leave hundreds to many thousands of particles in every cubic centimeter of air. Water vapor needs these surfaces: without them, droplets would not form until the air held several times its normal limit of vapor.',
      'The box holds a real number of particles for its volume. Raise the humidity and watch soluble particles take up water.'],
    cam: { yaw: .55, pitch: .2, dist: 28, target: [0, 0, 0], limits: [8, 45] },
    note: 'Box: 3.4 mm wide (0.04 cm³), with the true number of particles. Their sizes are enlarged and compressed so the smallest stay visible.',
    params: [
      { key: 'air', label: 'Air mass', options: Object.entries(P.AIR).map(([k, a]) => [k, a.name]) },
      { key: 'RH', label: 'Relative humidity', min: 40, max: 99, step: 1, unit: '%' }],
    defaults: { air: 'rural', RH: 60 }, live: ['RH'], rate: 1, endless: true,
    q: { text: 'City air has far more particles than desert air. Which one carries the larger volume of particles (counting those below 10 µm)?', options: ['City air', 'Desert air', 'About the same'], answer: 1,
      why: 'Volume grows with the cube of diameter. One 10 µm dust grain has the volume of a million 0.1 µm particles, so a few large grains outweigh a huge number of small ones.', set: { air: 'desert', RH: 60 }, setLabel: 'Show desert air' },
    create(p) {
      const air = P.AIR[p.air], rnd = P.rng(5), L = 12, tot = P.aerosolTotals(air), n = Math.round(tot.N * .04);
      const cdf = []; let acc = 0; for (let i = 0; i < 300; i++) { const D = pow(10, -2 + 3 * (i + .5) / 300); acc += P.dNdlogD(air, D); cdf.push([acc, D]); }
      const parts = Array.from({ length: n }, () => {
        const u = rnd() * acc, D = cdf.find(c => c[0] >= u)[1], k = rnd(), m = MIX[p.air].find(x => k < x[2]);
        return { D, mesh: D < .05 ? 'grain' : m[0], col: COL[m[1]], p: [0, 1, 2].map(() => (rnd() - .5) * L), f: [0, 1, 2].map(() => rnd() * 6.3), rot: Q.random(rnd) };
      });
      const T = 293.15; let gf = null, gRH = null, t = 0;
      const growth = () => { if (gRH !== p.RH) { gRH = p.RH; gf = Array.from({ length: 61 }, (_, i) => { const rd = pow(10, -2 + i / 20) / 2 * 1e-6; return P.wetRadius(rd, air.kappa, p.RH / 100 - 1, T) / rd; }); } return gf; };
      const g = D => { const a = growth(), x = min(59.99, max(0, (Math.log10(D) + 2) * 20)), i = Math.floor(x); return a[i] + (a[i + 1] - a[i]) * (x - i); };
      const show = D => max(.055, .3 * pow(D, .42)), big = cdf.map(c => c[1]);
      const wetPts = () => { const o = []; for (let i = 0; i <= 120; i++) { const D = pow(10, -2 + 3 * i / 120), h = 1.01, gD = g(D); o.push([D * gD, max(1e-9, P.dNdlogD(air, D) / (1 + Math.log(g(min(10, D * h)) / g(D)) / Math.log(h)))]); } return o; };
      return {
        sky: { ...AIR_SKY[p.air], fog: .006 },
        step(d) { t += d; },
        draw(s) {
          const h = L / 2, c = [-h, h], ln = { alpha: .45 };
          for (const a of c) for (const b of c) { s.line([-h, a, b], [h, a, b], .03, COL.white, ln); s.line([a, -h, b], [a, h, b], .03, COL.white, ln); s.line([a, b, -h], [a, b, h], .03, COL.white, ln); }
          for (const q of parts) {
            const w = min(.5, .05 / sqrt(q.D)), x = q.p.map((v, i) => { const u = v + w * sin(t * (.5 + i * .17) + q.f[i]) + (i === 1 ? .25 * sin(t * .2 + q.p[0]) : 0); return max(-h, min(h, u)); });
            const G = g(q.D), r = show(q.D); s.add(q.mesh, x, r, q.col, { rot: q.rot });
            if (G > 1.12 && q.D > .04) s.add('dot', x, show(q.D) * pow(G, .9) * 1.05, COL.water, { mat: 'shell', alpha: .75 });
          }
        },
        chart: () => ({ title: 'Size distribution', x: { min: .01, max: 30, log: true, label: 'Diameter (µm)' }, y: { min: .01, max: 1e6, log: true, label: 'dN/dlog₁₀D (per cm³)' },
          series: [{ name: 'Dry particles', pts: big.filter((_, i) => i % 3 === 0).map(D => [D, P.dNdlogD(air, D)]) }, { name: `At ${p.RH} % humidity`, pts: wetPts() }] }),
        read: () => [['Particles', sig(tot.N, 2) + ' per cm³'], ['Dry volume', sig(tot.V, 2) + ' µm³ per cm³'], ['0.1 µm particle swells', '× ' + g(.1).toFixed(2)], ['In the box', n.toLocaleString('en-US')]],
        sizes: () => [[1e-7 * g(.1), '0.1 µm particle']]
      };
    }
  };

  /* ================= 2 activation ================= */
  const KAPPA = { sulfate: ['Ammonium sulfate', .61], salt: ['Sea salt', 1.1], organic: ['Organic haze', .1], dust: ['Mineral dust', .03] };
  const activation = {
    id: 'activation', nav: 'Activation', title: 'Activation: which particles become droplets?',
    lead: ['As air rises it expands and cools, and relative humidity passes 100 %. The excess is the supersaturation. Curvature makes tiny droplets evaporate; dissolved salt holds water back. Each particle has a tipping point set by these two effects.',
      'A particle that passes the peak of its curve grows freely into a cloud droplet. The rest stay as haze.'],
    sky: { top: '#7fb0d3', mid: '#e1eaee', low: '#5d7c8f', fog: .012 },
    cam: { yaw: .4, pitch: .12, dist: 21, target: [0, 0, 0], limits: [8, 40] },
    note: 'A sample of 150 particles drawn from the parcel. Sizes are compressed: droplets are really about 100 times wider than the dry particles.',
    params: [
      { key: 'w', label: 'Updraft speed', min: .1, max: 10, log: true, unit: 'm/s' },
      { key: 'N', label: 'Aerosol number', min: 50, max: 5000, log: true, unit: 'per cm³' },
      { key: 'Dmed', label: 'Median dry diameter', min: .04, max: .25, step: .01, unit: 'µm' },
      { key: 'mat', label: 'Particle material', options: Object.entries(KAPPA).map(([k, a]) => [k, a[0]]) }],
    defaults: { w: 1, N: 300, Dmed: .1, mat: 'sulfate' }, rate: p => 130 / p.w / 24, compare: false,
    q: { text: 'Keep the updraft the same and raise the aerosol number from 300 to 3,000 per cm³. What happens to the highest supersaturation?', options: ['It rises', 'It falls', 'It stays the same'], answer: 1,
      why: 'More droplets share the same vapor, so they use it up sooner. The peak falls and a smaller fraction of particles activates, but the cloud still ends with more and smaller droplets.', set: { w: 1, N: 3000, Dmed: .1, mat: 'sulfate' }, setLabel: 'Run 3,000 per cm³' },
    create(p) {
      const kappa = KAPPA[p.mat][1], S = new P.Parcel({ w: p.w, N: p.N, kappa, Dmed: p.Dmed }), rnd = P.rng(3), n = 150;
      const pick = u => { let a = u * S.Ntot; for (const b of S.bins) { a -= b.n; if (a <= 0) return b; } return S.bins[S.bins.length - 1]; };
      const parts = Array.from({ length: n }, (_, i) => ({ b: pick((i + .5) / n), p: [(rnd() - .5) * 14, (rnd() - .5) * 12, (rnd() - .5) * 12], f: rnd() * 6, rot: Q.random(rnd), since: null }));
      const motes = Array.from({ length: 110 }, () => [(rnd() - .5) * 24, rnd(), (rnd() - .5) * 18]);
      const col = { sulfate: 'sulfate', salt: 'salt', organic: 'organic', dust: 'dust' }[p.mat], mesh = { salt: 'cube', dust: 'dust' }[p.mat] || 'grain';
      const size = r => .085 * pow(r * 1e7, .45), sDry = [40, 100, 250], sBin = sDry.map(d => S.bins.reduce((a, b) => Math.abs(log(b.rd / (d * .5e-9))) < Math.abs(log(a.rd / (d * .5e-9))) ? b : a));
      const curves = sDry.map(d => Array.from({ length: 110 }, (_, i) => { const r = d * .5e-9 * 1.02 * pow(3e4 / d, i / 109); return [2e6 * r, 100 * P.kohler(r, d * .5e-9, kappa, S.T)]; }));
      let vis = 0, zLCL = null; const dt = min(.1, .05 * max(1, 1 / p.w));
      let left = 0;
      return {
        step(d, real) { vis += real; left += d; while (left > dt) { left -= dt; S.step(dt); if (zLCL === null && S.S > 0) zLCL = S.z; } },
        done: () => S.z > 130,
        draw(s) {
          const v = 1.2 + 1.1 * log(p.w / .1);
          for (const [x, y, z] of motes) { const h = 16 * (((y - vis * v / 16) % 1 + 1) % 1) - 8; s.add('rod', [x, h, z], [.012, .12 + v * .09, .012], COL.up, { mat: 'flat', alpha: .5 }); }
          for (const q of parts) {
            const x = [q.p[0] + .12 * sin(vis * .7 + q.f), q.p[1] + .15 * sin(vis * .5 + q.f * 2), q.p[2]], R = size(q.b.r);
            if (q.b.active && q.since === null) q.since = vis; if (!q.b.active) q.since = null;
            if (q.since !== null) {
              const a = vis - q.since; s.add('sphere', x, R, COL.water, { mat: 'water' });
              if (a < .8) s.add('sphere', x, R * (1.2 + a * 1.6), COL.sun, { mat: 'shell', alpha: .8 * (1 - a / .8) });
            } else { s.add(mesh, x, size(q.b.rd), COL[col], { rot: q.rot }); s.add('dot', x, R * 1.06, COL.water, { mat: 'shell', alpha: .7 }); }
          }
          s.label(`↑ Rising at ${sig(p.w, 2)} m/s`, [0, -7, 0], 'quiet');
        },
        chart: () => ({ title: 'Köhler curves and the air around them', x: { min: .04, max: 30, log: true, label: 'Wet diameter (µm)' }, y: { min: -.3, max: max(.8, 130 * S.Smax), label: 'Supersaturation (%)' },
          series: curves.map((c, i) => ({ name: sDry[i] + ' nm dry', pts: c })), refs: [{ axis: 'y', value: 100 * S.S, label: `Air now: ${sig(100 * S.S, 2)} %` }],
          dots: sBin.map((b, i) => ({ s: i, x: 2e6 * b.r, y: 100 * P.kohler(b.r, b.rd, kappa, S.T) })) }),
        read: () => { const a = S.stats(); return [['Height above cloud base', zLCL === null ? 'below base' : Math.round(S.z - zLCL) + ' m'], ['Peak supersaturation', S.Smax > 0 ? sig(100 * S.Smax, 2) + ' %' : 'not yet reached'], ['Droplets formed', sig(a.N, 2) + ' per cm³'], ['Share activated', Math.round(100 * a.frac) + ' %'], ['Mean droplet', a.r ? fmtD(2 * a.r) : 'none yet']]; },
        sizes: () => { const a = S.stats(); return [a.r ? [2 * a.r, 'new droplets'] : [2 * P.wetRadius(p.Dmed * .5e-6, kappa, min(0, S.S), S.T), 'haze']]; }
      };
    }
  };

  /* ================= 3 condensation ================= */
  const condensation = {
    id: 'condensation', nav: 'Condensation', title: 'Condensation: fast start, slow finish',
    lead: ['Vapor diffuses to each droplet and condenses. Surface area grows at a constant rate, so diameter grows ever more slowly: a droplet twice as wide widens half as fast.',
      'Small droplets catch up with large ones, and the sizes crowd together. Condensation alone makes a cloud, not rain.'],
    sky: { top: '#4f88b8', mid: '#dbe7ee', low: '#3f6379', fog: .01 },
    cam: { yaw: 0, pitch: .1, dist: 24, target: [0, 0, 0], limits: [10, 45] },
    note: 'Droplets are to scale with each other. White specks stand for water vapor; the thin outline is the starting size.',
    params: [
      { key: 'S', label: 'Supersaturation', min: .05, max: 1, step: .05, unit: '%' },
      { key: 'Tc', label: 'Temperature', min: -10, max: 25, step: 1, unit: '°C' }],
    defaults: { S: .3, Tc: 10 }, rate: 70,
    q: { text: 'Three droplets start at 4, 10 and 20 µm across in the same air. After 30 minutes, how have their sizes changed relative to one another?', options: ['They are further apart', 'They are closer together', 'The gaps are the same'], answer: 1,
      why: 'Growth in diameter is inversely proportional to diameter. The smallest droplet gains the most, so the size spectrum narrows. That makes it harder for droplets to collide, which is the next problem to solve.', set: { S: .5, Tc: 10 }, setLabel: 'Run at 0.5 %' },
    create(p) {
      const T = p.Tc + C.T0, pr = 9e4, S = p.S / 100, D0 = [4, 10, 20].map(d => d * 1e-6), rnd = P.rng(9), X = [-6.2, 0, 6.2];
      const D = t => D0.map(d => 2 * P.condense(d / 2, S, t, T, pr)), hist = D0.map(d => [[0, d * 1e6]]);
      const spec = Array.from({ length: 330 }, (_, i) => ({ k: i % 3, d: V.unit([P.normal(rnd), P.normal(rnd), P.normal(rnd)]), u: rnd(), v: .07 + .1 * rnd() }));
      let t = 0, vis = 0, flux = .5 + S * 100, U = 1e-5;
      return {
        get mPerUnit() { return U; }, done: () => t >= 1800,
        step(d, real) { t = min(1800, t + d); vis += real; D(t).forEach((x, i) => hist[i].push([t / 60, x * 1e6])); },
        draw(s) {
          U = max(1e-5, D(t)[2] / 5.2);                        // zoom out once droplets would touch
          D(t).forEach((x, i) => {
            s.add('sphere', [X[i], 0, 0], x / 2 / U, COL.water, { mat: 'water' });
            const r = D0[i] / 2 / U; for (let k = 0; k < 40; k++) { const a = k / 40 * 2 * PI, b = (k + .55) / 40 * 2 * PI, c = s.cam.yaw, e = s.eye || [0, 0, 24], o = [X[i], 0, 0], k2 = 1 - x / 2 / U * 1.12 / V.len(V.sub(o, e)); const at = q => V.add(e, V.mul(V.sub([X[i] + r * cos(q) * cos(c), r * sin(q), -r * cos(q) * sin(c)], e), k2)); s.line(at(a), at(b), .02, COL.ink, { alpha: .75 }); }
            s.label(fmtD(x), [X[i], -x / 2 / U - 1, 0]);
          });
          const dd = D(t);
          for (const q of spec) { q.u += q.v * flux * .016; if (q.u > 1) q.u -= 1; const R = dd[q.k] / 2 / U, r = R + 3.2 * (1 - q.u), w = .18 * sin(vis * 3 + q.v * 90); s.add('dot', [X[q.k] + q.d[0] * r + w, q.d[1] * r - w, q.d[2] * r + w], .045, COL.vapor, { mat: 'flat', alpha: min(1, q.u * 4) * .85 }); }
        },
        chart: () => ({ title: 'Droplet diameter over time', x: { min: 0, max: 30, label: 'Time (min)' }, y: { min: 0, max: max(40, 1.1 * dmax()), label: 'Diameter (µm)' }, series: hist.map((h, i) => ({ name: 'Starts at ' + D0[i] * 1e6 + ' µm', pts: thin(h), end: true })) }),
        read: () => { const d = D(t); return [['Time', fmtT(t)], ['Gap, largest to smallest', fmtD(d[2] - d[0])], ['20 µm to drizzle, 0.2 mm', fmtT(P.condenseTime(1e-5, 1e-4, S, T, pr))], ['20 µm to raindrop, 2 mm', fmtT(P.condenseTime(1e-5, 1e-3, S, T, pr))]]; },
        sizes: () => D(t).map((d, i) => [d, i === 2 ? 'droplets' : ''])
      };
      function dmax() { return 2e6 * P.condense(1e-5, S, 1800, T, pr); }
    }
  };

  /* ================= 4 collision-coalescence ================= */
  const coalescence = {
    id: 'coalescence', nav: 'Coalescence', title: 'Collision and coalescence: rain without ice',
    lead: ['A slightly larger drop falls faster than its neighbors and sweeps them up. At first few collisions succeed: small droplets are carried around the collector in the airflow.',
      'Once the collector passes about 100 µm across, it falls fast, hits nearly everything in its path, and growth runs away.'],
    sky: { top: '#39699a', mid: '#c3d6e2', low: '#2a475e', fog: .014 },
    cam: { yaw: .35, pitch: .05, dist: 15, target: [0, 0, 0], limits: [7, 32] },
    note: 'The view follows the falling collector and zooms out as it grows (watch the scale bar). Droplets are drawn closer together than in a real cloud, and no smaller than a visible dot.',
    params: [
      { key: 'D0', label: 'Collector diameter at start', min: 30, max: 120, step: 2, unit: 'µm' },
      { key: 'd', label: 'Cloud droplet diameter', min: 8, max: 28, step: 1, unit: 'µm' },
      { key: 'L', label: 'Cloud liquid water', min: .2, max: 3, step: .1, unit: 'g/m³' }],
    defaults: { D0: 50, d: 20, L: 1 }, rate: 90, compare: true,
    q: { text: 'A 50 µm collector starts falling through 20 µm cloud droplets. Why is its growth so slow at first?', options: ['Surface tension stops the drops merging', 'It falls slowly, and most droplets slip around it', 'The cloud contains too little water'], answer: 1,
      why: 'Both its fall speed and its collision efficiency are small. As the collector grows, both rise together, so growth speeds up. Turbulence, giant salt particles and broad size spectra can help real clouds past this bottleneck.', set: { D0: 100, d: 20, L: 1 }, setLabel: 'Start at 100 µm instead' },
    create(p) {
      const S = new P.Collector({ R: p.D0 * .5e-6, r: p.d * .5e-6, L: p.L * 1e-3 }), rnd = P.rng(21), hist = [[0, p.D0]], N = 240, RS = 1.7, flashes = [];
      const spawn = (q, y) => { q.rho = 5.2 * sqrt(rnd()); q.a = rnd() * 2 * PI; q.y = y; q.u = rnd(); q.hit = null; return q; };
      const drops = Array.from({ length: N }, () => spawn({}, (rnd() - .5) * 18)), shown = rs => min(N, Math.round(26 / pow(rs, 1.1)));
      let pulse = 0;
      const deflect = (rho0, y) => { let r = rho0; for (let i = 0; i < 6; i++) { const d2 = r * r + y * y; r = sqrt(rho0 * rho0 + r * r * min(.97, pow(RS * RS / max(d2, RS * RS), 1.5))); } return r; };
      const finished = () => S.R > 2.4e-3 || S.t > 7200;
      return {
        get mPerUnit() { return S.R / RS; }, done: finished,
        step(d, real) {
          pulse = max(0, pulse - real * 3);
          if (finished()) return; S.step(d); hist.push([S.t / 60, 2e6 * S.R]);
          const v = 2.6 + 1.1 * log(max(1, S.v / .05)), rs = min(1, S.r / S.R) * RS;
          for (const q of drops.slice(0, shown(max(.05, rs)))) {
            q.y += v * real; if (q.hit === null && q.y > -6) q.hit = q.rho < RS + rs && q.u < S.E;
            if (q.hit && q.rho < RS && q.y > -sqrt(RS * RS - q.rho * q.rho) - rs * .6) { flashes.push({ p: [q.rho * cos(q.a), -sqrt(RS * RS - q.rho * q.rho), q.rho * sin(q.a)], t: 0 }); pulse = min(1, pulse + .5); spawn(q, -9 - rnd() * 2); }
            else if (q.y > 9) spawn(q, -9);
          }
        },
        draw(s) {
          // Flashes age by the clock, so they also fade once the run has finished and stepping stops.
          for (const f of flashes) { f.at ??= s.now; f.t = s.now - f.at; } while (flashes.length && flashes[0].t > .45) flashes.shift();
          const rs = max(.05, S.r / S.R * RS), w = 1 + .03 * pulse * sin(s.now * 30), flatD = 2e3 * S.R, ax = max(.6, 1.03 - .062 * flatD);   // axis ratio of large drops
          s.add('sphere', [0, 0, 0], [RS * w * pow(ax, -1 / 3), RS / w * pow(ax, 2 / 3), RS * w * pow(ax, -1 / 3)], COL.water, { mat: 'water' });
          s.add('sphere', [0, 0, 0], [RS * w * pow(ax, -1 / 3), RS / w * pow(ax, 2 / 3), RS * w * pow(ax, -1 / 3)].map(v => v * 1.015), COL.white, { mat: 'shell', alpha: .95 });   // rim: keeps a large drop visible against the sky
          for (const q of drops.slice(0, shown(rs))) { const r = q.hit ? q.rho : deflect(q.rho, q.y); s.add(rs > .2 ? 'sphere' : 'dot', [r * cos(q.a), q.y, r * sin(q.a)], rs, COL.water, { mat: 'water', glow: q.hit && q.y < 0 && q.rho < RS ? .22 : 0 }); }
          for (const f of flashes) s.add('sphere', f.p, .25 + f.t * 1.6, COL.sun, { mat: 'shell', alpha: .8 * (1 - f.t / .45) });
          for (let i = 0; i < 36; i++) { const a = i / 36 * 2 * PI, b = (i + .5) / 36 * 2 * PI, R = RS + rs; s.line([R * cos(a), -4.2, R * sin(a)], [R * cos(b), -4.2, R * sin(b)], .025, COL.sun, { alpha: .9 }); }
          s.label('Swept path', [RS + rs + 1.4, -4.2, 0], 'quiet'); s.label(fmtD(2 * S.R), [0, RS + .9, 0]);
        },
        chart: () => ({ title: 'Collector diameter over time', x: { min: 0, max: max(30, Math.ceil(S.t / 600) * 10), label: 'Time (min)' }, y: { min: 20, max: 6000, log: true, label: 'Diameter (µm)' }, series: [{ name: 'Collector', pts: thin(hist), end: true }], refs: [{ axis: 'y', value: 200, label: 'Drizzle, 200 µm', left: true }, { axis: 'y', value: 1000, label: 'Rain, 1 mm', left: true }] }),
        read: () => [['Time', fmtT(S.t)], ['Fall speed', S.v < 1 ? sig(S.v * 100, 2) + ' cm/s' : sig(S.v, 2) + ' m/s'], ['Collision efficiency', Math.round(S.E * 100) + ' %'], ['Droplets collected', sig(S.hits, 2)], ['Distance fallen in still air', S.fallen < 1000 ? Math.round(S.fallen) + ' m' : sig(S.fallen / 1000, 2) + ' km']],
        sizes: () => [[2 * S.r, ''], [2 * S.R, 'collector']]
      };
    }
  };

  /* ================= 5 ice nucleation ================= */
  const nucleation = {
    id: 'nucleation', nav: 'Ice nucleation', title: 'Ice nucleation: water that will not freeze',
    lead: ['Below 0 °C ice is stable, but a drop still needs a first crystal seed. In a pure droplet molecules must form one by chance, and that only becomes likely near −36 °C.',
      'A dust grain inside the drop can act as a template and start freezing much earlier. Such ice-nucleating particles are rare in real air: often fewer than one per liter at −15 °C.'],
    sky: { top: '#173a63', mid: '#8fb2cf', low: '#1b3450', fog: .011 },
    cam: { yaw: .6, pitch: .3, dist: 24, target: [0, 0, 0], limits: [9, 42] },
    note: '216 drops cooled together. Brown grains mark drops that contain dust; white drops have frozen. Dust grains are drawn larger than scale.',
    params: [
      { key: 'frac', label: 'Drops containing dust', min: 0, max: 100, step: 5, unit: '%' },
      { key: 'Ddust', label: 'Dust diameter', min: .2, max: 10, log: true, unit: 'µm' },
      { key: 'D', label: 'Drop diameter', min: 20, max: 120, step: 5, unit: 'µm' },
      { key: 'cool', label: 'Cooling rate', min: .5, max: 10, step: .5, unit: '°C/min' }],
    defaults: { frac: 50, Ddust: 2, D: 40, cool: 1 }, rate: p => 100 / p.cool, compare: true,
    q: { text: 'A cloud of pure water droplets, 40 µm across, is cooled steadily. Near what temperature do most of them freeze?', options: ['0 °C', '−15 °C', '−36 °C'], answer: 2,
      why: 'Without a foreign surface, freezing waits for molecules inside the drop to form an ice embryo by chance. The rate rises more than tenfold per degree, so nearly all drops freeze within a narrow band close to −36 °C.', set: { frac: 0, Ddust: 2, D: 40, cool: 1 }, setLabel: 'Run pure droplets' },
    create(p) {
      const S = new P.FreezeArray({ n: 216, D: p.D * 1e-6, dustFrac: p.frac / 100, Ddust: p.Ddust * 1e-6, cooling: p.cool }), rnd = P.rng(2);
      const pos = S.drops.map((_, i) => [i % 6, Math.floor(i / 6) % 6, Math.floor(i / 36)].map(k => (k - 2.5) * 2.25 + (rnd() - .5) * .9)), rot = S.drops.map(() => Q.random(rnd)), R = .3 + p.D * .0052, g = min(R * .62, .07 + .07 * sqrt(p.Ddust));
      const at = S.drops.map(() => null); let vis = 0;
      return {
        done: () => S.T < C.T0 - 40,
        step(d, real) { vis += real; let k = d; while (k > 0) { const h = min(k, 60 / p.cool * .05); S.step(h); k -= h; } S.drops.forEach((q, i) => { if (q.frozen !== null && at[i] === null) at[i] = vis; }); },
        draw(s) {
          S.drops.forEach((q, i) => {
            const x = [pos[i][0], pos[i][1] + .08 * sin(vis * .8 + i), pos[i][2]];
            if (q.frozen !== null) { const a = min(1, (vis - at[i]) / .5); s.add('rough', x, R * (1 + .12 * sin(a * PI)), COL.ice, { mat: 'ice', rot: rot[i], glow: .5 * (1 - a) }); }
            else if (q.dust) { s.add('dust', x, g, COL.dust, { rot: rot[i] }); s.add('sphere', x, R, COL.cold, { mat: 'shell', alpha: .95 }); }
            else s.add('sphere', x, R, COL.cold, { mat: 'water' });
          });
        },
        chart: () => ({ title: 'Share of drops frozen', x: { min: -40, max: 0, label: 'Temperature (°C)' }, y: { min: 0, max: 100, label: 'Frozen (%)' }, series: [{ name: 'This run', pts: thin(S.curve, 400).map(([a, b]) => [a, 100 * b]), end: true }], refs: [{ axis: 'x', value: -35.6, label: 'Pure 40 µm drops', low: false }] }),
        read: () => { const f = S.drops.filter(d => d.frozen !== null), m = S.median(); return [['Temperature', deg(S.T - C.T0)], ['Frozen', `${f.length} of ${S.drops.length}`], ['Frozen on dust', String(f.filter(d => d.mode === 'dust').length)], ['Half frozen at', m === null ? 'not yet' : deg(m)]]; },
        sizes: () => [[p.D * 1e-6, 'drops'], [p.Ddust * 1e-6, 'dust']]
      };
    }
  };

  /* ================= 6 vapor growth / WBF ================= */
  const vapor = {
    id: 'vapor', nav: 'Vapor growth', title: 'Vapor growth: ice takes water from droplets',
    lead: ['Ice holds its molecules more tightly than liquid water does. Air that is just saturated for a droplet is therefore supersaturated for a crystal next to it.',
      'The crystal grows, the air dries, and the droplets evaporate to feed it. This is the Wegener–Bergeron–Findeisen process. Temperature also sets the crystal’s shape.'],
    sky: { top: '#1c4478', mid: '#9dbcd9', low: '#223f63', fog: .012 },
    cam: { yaw: .5, pitch: .45, dist: 17, target: [0, 0, 0], limits: [6, 36] },
    note: 'One crystal and some of its neighboring droplets. Sizes are compressed. The air is a closed box with no updraft, starting with 100 droplets per cm³ of 20 µm.',
    params: [
      { key: 'Tc', label: 'Temperature', min: -30, max: -2, step: 1, unit: '°C' },
      { key: 'Ni', label: 'Ice crystals', min: .1, max: 100, log: true, unit: 'per liter' }],
    defaults: { Tc: -15, Ni: 20 }, rate: 60, compare: false,
    q: { text: 'At −15 °C the air is exactly saturated with respect to liquid water. What does an ice crystal in this air experience?', options: ['Saturated air, so no growth', 'Air about 16 % supersaturated, so fast growth', 'Subsaturated air, so it sublimates'], answer: 1,
      why: 'At −15 °C the saturation vapor pressure is 191 Pa over water but only 165 Pa over ice. The ratio is 1.16. That is hundreds of times the supersaturation a cloud droplet sees, so crystals outgrow droplets quickly.', set: { Tc: -15, Ni: 20 }, setLabel: 'Run at −15 °C' },
    create(p) {
      const S = new P.IceBox({ Tc: p.Tc, NiL: p.Ni }), rnd = P.rng(8), h = S.habit, lw = [[0, S.lwc * 1e3]], iw = [[0, S.iwc * 1e3]];
      const near = Array.from({ length: 130 }, () => { const d = V.unit([P.normal(rnd), P.normal(rnd), P.normal(rnd)]); return { p: V.mul(d, 4.2 + 5.5 * rnd()), f: rnd() * 6 }; });
      const specs = Array.from({ length: 260 }, () => ({ i: Math.floor(rnd() * near.length), u: rnd(), v: .25 + .25 * rnd(), j: [rnd() - .5, rnd() - .5, rnd() - .5] }));
      const comp = d => .42 * pow(d / 1e-5, .45), limit = 5400; let vis = 0;
      const ended = () => S.t >= limit || (S.tGlac !== null && S.t > S.tGlac * 1.15 + 60);
      return {
        done: ended,
        step(d, real) { vis += real; if (ended()) return; S.step(d); lw.push([S.t / 60, S.lwc * 1e3]); iw.push([S.t / 60, S.iwc * 1e3]); },
        draw(s) {
          const c = P.crystal(S.m, h), L = comp(c.Dmax) / 1.6, rot = Q.mul(Q.axis([1, .2, 0], .35 + .06 * sin(vis * .6)), Q.axis([0, 1, 0], vis * .12));
          if (h.key === 'dendrite' && c.Dmax > 6e-5) s.add('dendrite', [0, 0, 0], [L, max(.05, L * .035), L], COL.ice, { mat: 'ice', rot });
          else if (h.phi < 1) s.add('hex', [0, 0, 0], [L, max(.06, L * max(h.phi, .07)), L], COL.ice, { mat: 'ice', rot });
          else s.add('hex', [0, 0, 0], [L / h.phi, L, L / h.phi], COL.ice, { mat: 'ice', rot: Q.mul(Q.axis([0, 0, 1], 1.2), rot) });
          const R = comp(2 * S.r) * .4;
          const place = q => [q.p[0] + .1 * sin(vis * .5 + q.f), q.p[1] + .1 * cos(vis * .4 + q.f), q.p[2]];
          if (S.r > 0) for (const q of near) s.add('sphere', place(q), R, COL.cold, { mat: 'water' });
          if (S.Si > .005 && S.r > 0) for (const q of specs) { q.u += q.v * .016; if (q.u > 1) { q.u = 0; q.i = Math.floor(rnd() * near.length); } const a = place(near[q.i]), k = 1 - q.u, w = sin(q.u * PI) * .9; s.add('dot', [a[0] * k + q.j[0] * w, a[1] * k * 1 + q.j[1] * w, a[2] * k + q.j[2] * w], .035, COL.vapor, { mat: 'flat', alpha: .9 * sin(q.u * PI) }); }
          s.label(`${h.name}, ${fmtD(c.Dmax)}`, [0, L + .9, 0]);
        },
        chart: () => ({ title: 'Where the condensed water is', x: { min: 0, max: max(10, Math.ceil(S.t / 600) * 10), label: 'Time (min)' }, y: { min: 0, max: .9 * 1.15 * max(lw[0][1], iw[iw.length - 1][1], lw[0][1] + .1), label: 'Water content (g/m³)' }, series: [{ name: 'Liquid droplets', pts: thin(lw), end: true }, { name: 'Ice', pts: thin(iw), end: true }] }),
        read: () => [['Time', fmtT(S.t)], ['Humidity over water', (100 * (1 + S.Sw)).toFixed(1) + ' %'], ['Humidity over ice', (100 * (1 + S.Si)).toFixed(1) + ' %'], ['Droplets', S.r > 0 ? fmtD(2 * S.r) : 'evaporated'], ['Last droplet gone after', S.tGlac === null ? 'not yet' : fmtT(S.tGlac)]],
        sizes: () => { const o = [[P.crystal(S.m, h).Dmax, 'crystal']]; if (S.r > 0) o.push([2 * S.r, 'droplets']); return o; }
      };
    }
  };

  /* ================= 7 riming and aggregation ================= */
  const riming = {
    id: 'riming', nav: 'Riming', title: 'Riming and aggregation: ice becomes graupel or snow',
    lead: ['A falling crystal can sweep up supercooled droplets, which freeze on contact. This is riming, and it packs ice into dense graupel. Or crystals can collide and lock together into a fluffy snowflake: aggregation.',
      'Both gain mass quickly. They end with very different densities and fall speeds.'],
    sky: { top: '#2a5485', mid: '#b3cadc', low: '#2c4863', fog: .013 },
    cam: { yaw: .4, pitch: .15, dist: 15, target: [0, 0, 0], limits: [7, 32] },
    note: 'The view follows the particle and zooms out as it grows. Each bead or crystal stuck to it stands for many. Both start at 0.05 mg.',
    params: [
      { key: 'kind', label: 'Watch', options: [['graupel', 'Riming'], ['aggregate', 'Aggregation']] },
      { key: 'L', label: 'Supercooled liquid water', min: .1, max: 2, step: .1, unit: 'g/m³' },
      { key: 'I', label: 'Small-crystal ice', min: .1, max: 2, step: .1, unit: 'g/m³' },
      { key: 'E', label: 'Crystal sticking efficiency', min: .1, max: 1, step: .05, unit: '' }],
    defaults: { kind: 'graupel', L: .5, I: .5, E: .6 }, rate: 45, compare: false,
    q: { text: 'A graupel pellet and a snowflake aggregate have the same mass. Which falls faster, and why?', options: ['The snowflake, because it is larger', 'The graupel, because it is compact and meets less drag', 'Neither: equal mass means equal speed'], answer: 1,
      why: 'The weight is the same, but the snowflake spreads it over a much larger area, so drag balances it at a lower speed. Measured snowflakes fall near 1 m/s; millimeter graupel falls at 1 to 3 m/s.', set: { kind: 'aggregate', L: .5, I: .5, E: .6 }, setLabel: 'Watch aggregation' },
    create(p) {
      const G = new P.IceCollector({ kind: 'graupel', W: p.L * 1e-3, E: 1, Dstop: 5 }), A = new P.IceCollector({ kind: 'aggregate', W: p.I * 1e-3, E: p.E, Dstop: 12 }), S = p.kind === 'graupel' ? G : A, rime = S === G;
      const rnd = P.rng(17), hist = [[[0, G.D]], [[0, A.D]]], stuck = [], N = rime ? 190 : 60, R0 = 1.15, R1 = 2.7, full = log(P.mof(rime ? 5 : 12, p.kind) / S.m0), want = rime ? 620 : 70;
      const spawn = (q, y) => { q.rho = 5.5 * sqrt(rnd()); q.a = rnd() * 2 * PI; q.y = y; q.rot = Q.random(rnd); q.s = .5 + .5 * rnd(); return q; };
      const near = Array.from({ length: N }, () => spawn({}, (rnd() - .5) * 18)); let vis = 0;
      const prog = () => min(1, log(S.m / S.m0) / full), rad = () => R0 + (R1 - R0) * prog();
      const ended = () => (G.D >= 5 && A.D >= 12) || S.D >= S.Dstop || S.t > 5400;
      const stick = () => {
        const r = rad(), d = V.unit([P.normal(rnd), P.normal(rnd) - .45, P.normal(rnd)]), k = rime ? .72 + .28 * rnd() : .35 + .6 * rnd();
        stuck.push({ p: V.mul(d, r * k * (rime ? 1 : .95)), s: rime ? .17 + .1 * rnd() : .75 + .45 * rnd(), rot: Q.random(rnd), t: vis });
      };
      return {
        get mPerUnit() { return S.D * 1e-3 / 2 / (rad() + .15); }, done: ended,
        step(d, real) {
          vis += real; if (ended()) return; G.step(d); A.step(d);
          hist[0].push([G.t / 60, G.D]); hist[1].push([A.t / 60, A.D]);
          while (stuck.length < want * prog()) stick();
          const r = rad(), v = 2.5 + 2 * S.v;
          for (const q of near) { q.y += v * real * (rime ? 1 : .8); if ((q.rho < r && q.y > -sqrt(r * r - q.rho * q.rho)) || q.y > 9) spawn(q, -9 - rnd()); }
        },
        draw(s) {
          const tumble = rime ? Q.axis([.2, 1, .1], vis * .5) : Q.axis([.1, 1, .2], vis * .25);
          s.add('dendrite', [0, 0, 0], [R0, .06, R0], COL.ice, { mat: 'ice', rot: tumble });
          for (const b of stuck) { const g = .5 * max(0, 1 - (vis - b.t) * 2.5); s.add(rime ? 'dot' : 'dendrite', Q.rot(tumble, b.p), rime ? b.s : [b.s, .045, b.s], rime ? COL.frost : COL.ice, { mat: 'ice', rot: Q.mul(tumble, b.rot), glow: g }); }
          for (const q of near) { const x = [q.rho * cos(q.a), q.y, q.rho * sin(q.a)]; if (rime) s.add('dot', x, .075, COL.cold, { mat: 'water' }); else s.add('dendrite', x, [.5 * q.s, .03, .5 * q.s], COL.ice, { mat: 'ice', rot: Q.mul(Q.axis([1, 0, 0], .25 * sin(vis + q.a)), Q.axis([0, 1, 0], q.a)) }); }
          s.label(`${rime ? 'Graupel' : 'Snowflake'}, ${fmtD(S.D * 1e-3)}`, [0, rad() + 1.2, 0]);
        },
        chart: () => ({ title: 'Diameter over time, both processes', x: { min: 0, max: max(10, Math.ceil(S.t / 300) * 5), label: 'Time (min)' }, y: { min: 0, max: max(3, 1.15 * max(G.D, A.D)), label: 'Diameter (mm)' }, series: [{ name: 'Graupel (riming)', pts: thin(hist[0]), end: true }, { name: 'Snowflake (aggregation)', pts: thin(hist[1]), end: true }] }),
        read: () => [['Time', fmtT(S.t)], ['Mass', `${sig(S.m * 1e6, 2)} mg`], ['Fall speed', S.v.toFixed(1) + ' m/s'], ['Bulk density', sig(S.density, 2) + ' kg/m³'], ['Compare: the other one', `${fmtD((rime ? A : G).D * 1e-3)}, ${(rime ? A : G).v.toFixed(1)} m/s`]],
        sizes: () => [[S.D * 1e-3, rime ? 'graupel' : 'snowflake']]
      };
    }
  };

  /* ================= 8 secondary ice ================= */
  const SIP = { rime: 'Rime splintering', drop: 'Freezing drops', collision: 'Ice–ice collisions', sublimation: 'Sublimation breakup' }, SHORT = [['rime', 'Riming'], ['drop', 'Freezing drops'], ['collision', 'Collisions'], ['sublimation', 'Sublimation']];
  const secondary = {
    id: 'secondary-ice', nav: 'Secondary ice', title: 'Secondary ice: one crystal becomes many',
    lead: ['Aircraft often find hundreds to thousands of times more ice crystals than there are ice-nucleating particles. Ice that already exists must be making more ice.',
      'Compare four ways: splinters thrown off as graupel rimes (Hallett–Mossop), large drops that shatter as they freeze, crystals that break when graupel hits them, and ice that falls apart as it dries out. Each starts from the same primary ice.'],
    sky: { top: '#21497a', mid: '#a3bfd8', low: '#274463', fog: .013 },
    cam: { yaw: .35, pitch: .1, dist: 17, target: [0, 0, 0], limits: [8, 34] },
    note: 'The box starts with 0.5 g/m³ of large drops and gets no more, so the ranking here can differ from a real storm, where updrafts keep supplying them. Background crystals: one for each per liter of air, up to 400. Sublimation runs in dry air outside the cloud; the other three run in cloud. The close-up shows sample events, not their true rate.',
    params: [
      { key: 'kind', label: 'Watch', options: SHORT },
      { key: 'Tc', label: 'Temperature', min: -25, max: -3, step: .5, unit: '°C' },
      { key: 'N0', label: 'Primary ice', min: .01, max: 10, log: true, unit: 'per liter' },
      { key: 'NG', label: 'Graupel, 2 mm', min: .01, max: 1, log: true, unit: 'per liter' },
      { key: 'L', label: 'Cloud liquid water', min: 0, max: 2, step: .1, unit: 'g/m³', when: p => p.kind === 'rime' },
      { key: 'D', label: 'Large-drop diameter', min: .1, max: 2, step: .1, unit: 'mm', when: p => p.kind === 'drop' },
      { key: 'psi', label: 'Rime on the crystals', min: 0, max: 45, step: 5, unit: '%', when: p => p.kind === 'collision' },
      { key: 'RHi', label: 'Humidity over ice', min: 40, max: 100, step: 2, unit: '%', when: p => p.kind === 'sublimation' }],
    defaults: { kind: 'rime', Tc: -5, N0: .1, NG: .1, L: .5, D: 1, psi: 20, RHi: 60 }, rate: p => p.kind === 'drop' ? 20 : 60,
    q: { text: 'Graupel is riming at −5 °C and throwing off splinters. The same graupel and cloud water move to −15 °C. What happens to rime splintering?', options: ['It speeds up, because colder air freezes drops faster', 'It stops', 'It carries on at the same rate'], answer: 1,
      why: 'Riming continues, but splinters were measured only between about −3 and −8 °C, with a peak near −5 °C. Near −15 °C it is freezing drops that shatter most. The splinter rate itself is debated: laboratory values range from none to thousands per milligram, and a 2024 study found no evidence that the process is efficient.', set: { kind: 'rime', Tc: -15, N0: .1, NG: .1, L: .5, D: 1, psi: 20, RHi: 60 }, setLabel: 'Run at −15 °C' },
    create(p) {
      const S = new P.SecondaryIce({ Tc: p.Tc, primary: p.N0, graupel: p.NG, L: p.L * 1e-3, D: p.D * 1e-3, psi: p.psi / 100, RHi: p.RHi }), rnd = P.rng(41), keys = Object.keys(SIP), kind = p.kind;
      const hist = keys.map(() => [[0, p.N0]]), dir = () => V.unit([P.normal(rnd), P.normal(rnd), P.normal(rnd)]), RG = 2;
      const crowd = Array.from({ length: 400 }, () => ({ p: [(rnd() - .5) * 20, (rnd() - .5) * 15, (rnd() - .5) * 16 - 2], rot: Q.random(rnd), f: rnd() * 6 }));
      const beads = Array.from({ length: 330 }, () => ({ p: V.mul(dir(), RG * (.74 + .24 * rnd())), s: .24 + .12 * rnd() }));
      const shards = [], burst = (at, n, size, speed, mesh) => { for (let i = 0; i < n; i++) { const d = dir(); shards.push({ p: V.add(at, V.mul(d, size)), v: V.mul(d, speed * (.5 + rnd())), rot: Q.random(rnd), ax: dir(), t: 0, mesh }); } };
      const stream = (q, y) => { q.rho = (kind === 'rime' ? 5 : 4.2) * sqrt(rnd()); q.a = rnd() * 2 * PI; q.y = y; q.out = null; q.rot = Q.random(rnd); return q; };
      const flow = Array.from({ length: kind === 'rime' ? (p.L > 0 ? Math.round(40 + 90 * p.L) : 0) : kind === 'collision' ? 13 : 0 }, () => stream({}, (rnd() - .5) * 18));
      const R = .25 + .33 * p.D, drops = Array.from({ length: 24 }, (_, i) => ({ p: [(i % 4 - 1.5) * 3.1 + rnd() - .5, (Math.floor(i / 4) % 3 - 1) * 2.9 - .5 + rnd() * .8, (Math.floor(i / 12) - .5) * 5 + rnd() - .5], rot: Q.random(rnd), at: null, burst: false, u: [rnd(), rnd(), rnd()] }));
      const whole = (x, u) => Math.floor(x) + (u < x % 1 ? 1 : 0), yieldHit = S.perHit, f = P.splinters(p.Tc) / 350; const loose = Array.from({ length: kind === 'sublimation' ? 9 : 0 }, (_, i) => ({ p: [4.6 * cos(i * .7) + rnd(), (i % 3 - 1) * 3.4 + rnd(), 4.2 * sin(i * .7) - 1], rot: Q.random(rnd) }));
      const steam = Array.from({ length: kind === 'sublimation' ? 170 : 0 }, () => ({ d: dir(), u: rnd(), v: .25 + .3 * rnd() })), width = q => q.m ? q.size / 2e-3 : 0;
      let vis = 0, due = 0;
      const ended = () => S.t >= 1800 || (kind === 'drop' && S.drops < .01 * S.drops0), place = q => [q.rho * cos(q.a), q.y, q.rho * sin(q.a)];
      return {
        done: ended,
        step(d, real) {
          vis += real; if (ended()) return; S.step(min(d, 1800 - S.t)); keys.forEach((k, i) => hist[i].push([S.t / 60, S[k] / 1e3]));
          for (const s of shards) { s.t += real; s.p = V.add(s.p, V.mul(s.v, real)); s.v = V.mul(s.v, 1 - .7 * real); }
          while (shards.length && (shards[0].t > 2.4 || shards.length > 260)) shards.shift();
          if (kind === 'rime') { due += real * 14 * f * min(1, p.L / .5); while (due > 1) { due--; const u = dir(); u[1] = -Math.abs(u[1]) * .8; burst(V.mul(V.unit(u), RG), 1, .05, 2, 'hex'); } }
          if (kind === 'sublimation') { due += real * 14 * min(1, S.dry.graupel.emit / .3); while (due > 1) { due--; burst(V.mul(dir(), RG * width(S.dry.graupel)), 1, .05, 1.5, 'rod'); } for (const q of steam) q.u = (q.u + q.v * real * 3 * S.dry.S) % 1; }
          if (kind === 'drop') { const gone = Math.floor(24 * (1 - S.drops / S.drops0) + .02); drops.forEach((q, i) => { if (q.at === null && i < gone) { const hit = S.heavyIce && q.u[0] < S.byGraupel; q.at = vis; q.n = min(60, whole(hit ? S.mode2 : S.mode1.N, q.u[1])); q.half = !hit && q.u[2] < S.mode1.big; } if (q.at !== null && !q.burst && q.n > 0 && vis - q.at > 1.1) { q.burst = true; burst(q.p, q.n, R * .8, 2.6, 'hex'); } }); }
          else for (const q of flow) {
            q.y += real * (kind === 'rime' ? 5.5 : 3); if (q.out !== null) q.rho += real * 2.6;
            const reach = RG + (kind === 'rime' ? 0 : .35);
            if (q.out === null && q.rho < reach && q.y > -sqrt(reach * reach - q.rho * q.rho)) {
              if (kind === 'collision') { const n = whole(yieldHit, rnd()); if (n) burst(place(q), n, .15, 2.2, 'rod'); q.out = 1; } else stream(q, -9 - rnd());
            }
            if (q.y > 9) stream(q, -9 - rnd() * 2);
          }
        },
        draw(s) {
          const n = min(400, Math.round(S[kind] / 1e3));
          for (let i = 0; i < n; i++) { const q = crowd[i]; s.add('hex', [q.p[0] + .15 * sin(vis * .4 + q.f), q.p[1] + .15 * cos(vis * .3 + q.f), q.p[2]], [.045, .13, .045], COL.ice, { mat: 'ice', rot: Q.mul(Q.axis([0, 0, 1], vis * .2 + q.f), q.rot) }); }
          const g = kind === 'sublimation' ? width(S.dry.graupel) : 1;
          if (kind !== 'drop' && g) { const r = Q.axis([.2, 1, .1], vis * .35); for (const b of beads) s.add('dot', Q.rot(r, V.mul(b.p, g)), b.s * g, COL.frost, { mat: 'ice' }); s.add('sphere', [0, 0, 0], RG * .86 * g, COL.frost, { mat: 'ice' }); }
          const w = width(S.dry.snow); if (w) for (const q of loose) s.add('dendrite', [q.p[0], q.p[1] + .12 * sin(vis * .6 + q.p[0]), q.p[2]], [.8 * w, .04, .8 * w], COL.ice, { mat: 'ice', rot: Q.mul(Q.axis([0, 1, 0], vis * .2), q.rot) });
          if (g && S.dry.S) for (const q of steam) s.add('dot', V.mul(q.d, RG * g + 2.6 * q.u), .035, COL.vapor, { mat: 'flat', alpha: .8 * (1 - q.u) });
          if (kind === 'rime') for (const q of flow) s.add('dot', place(q), .08, COL.cold, { mat: 'water' });
          if (kind === 'collision') for (const q of flow) s.add('dendrite', place(q), [.8, .04, .8], COL.ice, { mat: 'ice', rot: Q.mul(Q.axis([1, 0, .4], .3 * sin(vis + q.a)), Q.axis([0, 1, 0], q.a)) });
          if (kind === 'drop') for (const q of drops) {
            const a = q.at === null ? -1 : vis - q.at, x = [q.p[0], q.p[1] + .1 * sin(vis * .7 + q.p[0]) - (a > 1.6 && !(q.burst && q.half) ? (a - 1.6) ** 2 * .5 : 0), q.p[2]];
            if (a < 0) s.add('sphere', x, R, COL.cold, { mat: 'water' });
            else if (!(q.burst && q.half)) { if (x[1] > -12) s.add('rough', x, R * (1 + .06 * min(1, a)), COL.ice, { mat: 'ice', rot: q.rot, glow: .45 * max(0, 1 - a) }); }
            else { const g = a - 1.1; if (g < 3) for (const k of [-1, 1]) s.add('rough', V.add(x, Q.rot(q.rot, [k * (.35 + g * .7), -g * g * .5, 0])), [R * .5, R * .85, R * .85], COL.ice, { mat: 'ice', rot: q.rot }); }
          }
          for (const q of shards) { const k = min(1, (2.4 - q.t) * 2), g = .45 * max(0, 1 - q.t * 1.2); s.add(q.mesh, q.p, V.mul(q.mesh === 'rod' ? [.07, .42, .07] : [.06, .2, .06], k), COL.ice, { mat: 'ice', rot: Q.mul(Q.axis(q.ax, q.t * 4), q.rot), glow: g }); }
          s.label(`Ice: ${sig(S[kind] / 1e3, 2)} per liter`, [0, kind === 'drop' ? 4.7 : RG + 1.1, 0]);
        },
        chart: () => { const top = max(...hist.map(h => h[h.length - 1][1]), p.N0 * 10); return { title: 'Ice crystals, one process at a time', x: { min: 0, max: 30, label: 'Time (min)' }, y: { min: p.N0 / 2, max: pow(10, Math.ceil(Math.log10(top) + .05)), log: true, label: 'Ice crystals per liter' }, series: hist.map((h, i) => ({ name: SIP[keys[i]], pts: thin(h), end: true })), refs: [{ axis: 'y', value: p.N0, label: 'Primary ice only' }] }; },
        read: () => {
          const best = keys.reduce((a, b) => S[b] > S[a] ? b : a);
          const each = { rime: ['Splinters per mg of rime', sig(P.splinters(p.Tc), 2)], drop: ['Fragments per drop, hit by a crystal', sig(S.mode1.N, 2)], collision: ['Fragments per collision', sig(yieldHit, 2)], sublimation: ['Fragments per graupel, each minute', sig(60 * S.dry.graupel.emit, 2)] }[kind];
          const rows = [['Time', fmtT(S.t)], ['Compared with primary ice', '× ' + sig(S[kind] / S.n0, 2)], each];
          if (kind === 'drop') rows.push(['Fragments per drop, hit by graupel', sig(S.mode2, 2)], ['Large drops left', Math.round(100 * S.drops / S.drops0) + ' %']);
          if (kind === 'sublimation') rows.push(['Each graupel fragment lasts', S.dry.graupel.emit ? fmtT(S.dry.graupel.life) : 'none forming'], ['Graupel mass left', Math.round(100 * S.dry.graupel.m / S.dry.graupel.m0) + ' %']);
          rows.push(['Most ice now from', S[best] > 1.05 * S.n0 ? SIP[best] : 'none yet']); return rows;
        },
        sizes: () => kind === 'drop' ? [[p.D * 1e-3, 'large drops']] : kind === 'sublimation' && !S.dry.graupel.m ? [] : [[kind === 'sublimation' ? S.dry.graupel.size : 2e-3, 'graupel']]
      };
    }
  };

  /* ================= 9 precipitation ================= */
  const TYPES = { rain: ['Rain', '#6f8a5c'], drizzle: ['Drizzle', '#6f8a5c'], snow: ['Snow', '#eef3f6'], 'melting snow': ['Wet, melting snow', '#c9d2cf'], 'freezing rain': ['Freezing rain', '#9fb3b8'], 'ice pellets': ['Ice pellets (sleet)', '#d5dfe5'], virga: ['Nothing: it evaporates on the way (virga)', '#a59a76'], graupel: ['Graupel (soft hail)', '#d4dbdd'], hail: ['Hail', '#dfe5e8'], 'small hail': ['Small hail, under 5 mm', '#d4dbdd'] };
  const precipitation = {
    id: 'precipitation', nav: 'Precipitation', title: 'Precipitation: the last few kilometers decide',
    lead: ['Most rain outside the tropics begins as snow. What lands depends on the air it falls through: warm layers melt it, cold layers near the ground can refreeze it, and dry air evaporates it.',
      'Set the temperature and humidity below the cloud, then see what reaches the ground.'],
    sky: { top: '#557a99', mid: '#dce2e2', low: '#66756a', fog: .006 },
    cam: { yaw: .3, pitch: .1, dist: 27, target: [0, 7.2, 0], limits: [10, 44] }, minPitch: .02,
    note: 'A 4 km deep column, with cloud base at 1 km. Particles are enlarged. Snow crowds together aloft because it falls slowly. Graupel and hail start as ice even when the air at 4 km is above 0 °C.',
    params: [
      { key: 'kind', label: 'Falling from the cloud', options: [['snow', 'Snow'], ['graupel', 'Graupel'], ['hail', 'Hail']] },
      { key: 'Ts', label: 'Surface temperature', min: -10, max: 28, step: 1, unit: '°C' },
      { key: 'layer', label: 'Warm layer aloft', options: [['none', 'None'], ['yes', 'Yes, at 1.4 km']] },
      { key: 'warm', label: 'Warm layer temperature', min: 0, max: 8, step: .2, unit: '°C', when: p => p.layer === 'yes' },
      { key: 'RH', label: 'Humidity below cloud', min: 20, max: 100, step: 5, unit: '%' },
      { key: 'D', label: 'Size when melted', min: .1, max: 3, step: .1, unit: 'mm', when: p => p.kind === 'snow' },
      { key: 'Dg', label: 'Graupel diameter', min: 1, max: 5, step: .5, unit: 'mm', when: p => p.kind === 'graupel' },
      { key: 'Dh', label: 'Hailstone diameter', min: 5, max: 40, step: 1, unit: 'mm', when: p => p.kind === 'hail' }],
    defaults: { kind: 'snow', Ts: 15, layer: 'none', warm: 5, RH: 80, D: 1.4, Dg: 2, Dh: 15 }, rate: null,
    q: { text: 'The ground is at −3 °C, but a layer 1.4 km up is at +5 °C. Snow falls from above. What lands?', options: ['Snow', 'Freezing rain', 'Ordinary rain'], answer: 1,
      why: 'The snow melts fully in the warm layer. The cold air near the ground is too shallow to refreeze the drops, so they arrive supercooled and freeze on contact with roads, trees and power lines. Lower the warm layer towards 0 °C and flakes melt only partly, refreezing as ice pellets.', set: { kind: 'snow', Ts: -3, layer: 'yes', warm: 5, RH: 80, D: 1.4, Dg: 2, Dh: 15 }, setLabel: 'Run this sounding' },
    create(p) {
      const o = { Ts: p.Ts, warm: p.layer === 'yes' ? p.warm : null, RH: p.RH / 100, kind: p.kind, m: p.kind === 'graupel' ? P.mof(p.Dg, 'graupel') : p.kind === 'hail' ? PI / 6 * C.rhoi * (p.Dh * 1e-3) ** 3 : PI / 6 * 1e3 * (p.D * 1e-3) ** 3 }, F = P.fall(o), path = F.path, TT = path.length, rnd = P.rng(31), H = 15 / 4000, Tz = P.sounding(o);
      const parts = Array.from({ length: p.kind === 'hail' ? 40 : p.kind === 'graupel' ? 140 : 210 }, () => ({ u: rnd(), x: 6.5 * sqrt(rnd()), a: rnd() * 6.3, rot: Q.random(rnd), spin: rnd() - .5 }));
      const puffs = Array.from({ length: 110 }, (_, i) => { const a = i * 2.4, r = 7 + 3.5 * rnd(); return { p: [r * cos(a), 4.6 + 12 * rnd() * rnd(), r * sin(a)], n: [cos(a), .3, sin(a)], s: 1.9 + rnd() }; }), zeros = []; let t = 0, vis = 0;
      for (let z = 5; z < 3995; z += 5) if (Tz(z) * Tz(z + 5) < 0 || Tz(z) === 0) zeros.push(z);
      const at = i => path[min(TT - 1, max(0, Math.floor(i)))], rate = TT / 24;
      const phase = q => p.kind !== 'snow' && q.ice > 0 ? (q.f < .01 ? (p.kind === 'hail' ? (q.Tc > 0 && q.D > 9e-3 ? 'Hailstone, shedding meltwater' : 'Hailstone') : 'Graupel') : `Melting, ${Math.round(q.f * 100)} % liquid`) : q.ice === 0 ? (q.Tc < 0 ? 'Supercooled drop' : 'Drop') : q.f < .01 ? 'Snowflake' : q.Tc < 0 && F.type === 'ice pellets' && q.z < 1400 ? 'Ice pellet' : `Melting, ${Math.round(q.f * 100)} % liquid`;
      const ended = () => t >= TT - 1;
      const one = (s, q, x, rot, big) => {
        const R = max(.04, (p.kind === 'hail' ? .09 : .17) * pow(q.D * 1e3, .62)) * big;
        if (q.ice === 0) s.add('sphere', x, R, q.Tc < 0 ? COL.cold : COL.water, { mat: 'water' });
        else if (p.kind !== 'snow') { s.add('rough', x, R, COL.ice, { mat: 'ice', rot }); if (q.f > .03) s.add('dot', x, R * 1.05, COL.water, { mat: 'shell', alpha: .9 }); }
        else if (F.type === 'ice pellets' && q.z < 1300 && q.Tc < 0) s.add('rough', x, R * 1.1, COL.ice, { mat: 'ice', rot });
        else { s.add('dendrite', x, [R, max(.02, R * .07), R], COL.ice, { mat: 'ice', rot }); if (q.f > .03) s.add('dot', x, R * (.25 + .6 * q.f), COL.water, { mat: 'shell', alpha: .95 }); }
      };
      return {
        rate, done: ended,
        step(d, real) { vis += real; t = min(TT - 1, t + d); },
        draw(s) {
          const g = TYPES[F.type];
          s.add('disc', [0, -.12, 0], [60, .1, 60], hex(g[1]));
          for (const c of puffs) s.puff(c.p, c.s, [.95, .97, .99], .17, c.n);
          zeros.forEach((z, i) => { for (let k = 0; k < 48; k++) { const a = k / 48 * 2 * PI, b = (k + .55) / 48 * 2 * PI; s.line([8 * cos(a), z * H, 8 * sin(a)], [8 * cos(b), z * H, 8 * sin(b)], .025, COL.ink, { alpha: .65 }); } s.label(`0 °C at ${sig(z / 1000, 2)} km`, [6.6, z * H + .5, 5], 'quiet'); });
          s.label('Cloud base, 1 km', [-6.6, 1000 * H, 5], 'quiet');
          for (const q of parts) {
            const i = (q.u * TT + vis * rate) % TT, w = at(i); if (w.m < 1e-11) continue;
            one(s, w, [q.x * cos(q.a) + .15 * sin(vis + q.a), w.z * H, q.x * sin(q.a)], Q.mul(Q.axis([1, 0, 0], .5 * sin(vis * 1.3 + q.a)), q.rot), 1);
          }
          const w = at(t), x = [0, w.z * H, 0], gone = ended() && F.type === 'virga';
          if (!gone) { one(s, w, x, Q.axis([0, 1, 0], vis), 2.1); s.add('sphere', x, .75, COL.sun, { mat: 'shell', alpha: .75 }); }
          s.label(ended() ? g[0] : phase(w), [0, w.z * H + 1.15, 0], 'lead');
        },
        chart: () => { const w = at(t), lo = min(-12, Math.floor(Tz(4000) - 1)), hi = max(6, Math.ceil(max(p.Ts, o.warm ?? -99) + 2)); return { title: 'Temperature along the fall', x: { min: lo, max: hi, label: 'Air temperature (°C)' }, y: { min: 0, max: 4, label: 'Height (km)' }, series: [{ name: 'Height (km)', pts: Array.from({ length: 81 }, (_, i) => [Tz(i * 50), i * .05]) }], refs: [{ axis: 'x', value: 0, label: '0 °C' }], dots: [{ x: w.Tc, y: w.z / 1000, label: phase(w).split(',')[0] }] }; },
        read: () => { const w = at(t); return [['What lands', ended() ? g0() : 'still falling'], ['Time falling', fmtT(t)], ['Height', Math.round(ended() ? F.zEnd : w.z).toLocaleString('en-US') + ' m'], ['Size and fall speed', `${fmtD(w.D)}, ${w.v < .1 ? '< 0.1' : w.v.toFixed(1)} m/s`], ['Mass, share of start', Math.round(100 * (ended() ? F.massLeft : w.m / o.m)) + ' %'], ...(p.kind === 'hail' && ended() ? [['Meltwater shed on the way', Math.round(100 * F.shed) + ' % of the start']] : [])]; },
        sizes: () => [[at(t).D, 'falling particle']], result: F
      };
      function g0() { return TYPES[F.type][0]; }
    }
  };

  /* ================= 10 rain shaft ================= */
  const rainShaft = {
    id: 'rain-shaft', nav: 'Rain shaft', title: 'Rain shaft: why raindrops stop growing',
    lead: ['Below the cloud, raindrops keep colliding. A large drop that hits another can merge with it, or tear apart into a spray of smaller drops.',
      'Growth and breakup soon balance. Whatever sizes the rain starts with, the spectrum settles to nearly the same shape, and drops wider than about 5 mm become rare.'],
    sky: { top: '#6c8094', mid: '#c8cfd3', low: '#56626a', fog: .012 },
    cam: { yaw: .3, pitch: .05, dist: 21, target: [0, 0, 0], limits: [8, 40] },
    note: 'A box of rain with no updraft, evaporation or fallout. Each drawn drop stands for an equal share of the water, and drops are drawn far closer together than in real rain. Sample collisions use the same breakup rules as the plot.',
    params: [
      { key: 'start', label: 'Starting raindrops', options: [['big', 'Near 3 mm'], ['narrow', 'Near 1 mm'], ['mp', 'Mixed sizes']] },
      { key: 'W', label: 'Rain water', min: .5, max: 3, step: .1, unit: 'g/m³' }],
    defaults: { start: 'big', W: 2 }, rate: 90,
    q: { text: 'Heavy rain keeps colliding for an hour. Why are drops wider than about 5 mm still rare?', options: ['Large drops evaporate first', 'Collisions tear large drops apart faster than they can grow', 'Water cannot hold together beyond 2 mm'], answer: 1,
      why: 'Compare the two lines. Without collisional breakup, drops grow until they burst on their own, near 6 to 8 mm. With it, collisions break large drops long before that, and every start settles to the same equilibrium with little water in drops above 3 mm.', set: { start: 'big', W: 2 }, setLabel: 'Start from 3 mm drops' },
    create(p) {
      const A = new P.RainShaft({ start: p.start, W: p.W * 1e-3 }), B = new P.RainShaft({ start: p.start, W: p.W * 1e-3, breakup: false }), start = A.spectrum(A.n0), rnd = P.rng(51), END = 3600;
      const pick = () => { const w = A.n.map((x, i) => x * A.m[i]), tot = w.reduce((a, b) => a + b, 0); let u = rnd() * tot; for (let i = 0; i < w.length; i++) { u -= w[i]; if (u <= 0) return A.D[i] * 1e3 * (.92 + .16 * rnd()); } return A.D[A.nb - 1] * 1e3; };
      const vOf = D => P.vDrop(D / 2e3, 288, 9e4), drop = (q, y) => { q.D = pick(); q.p = [(rnd() - .5) * 15, y, (rnd() - .5) * 9]; q.temp = false; return q; };
      const drops = Array.from({ length: 64 }, () => drop({}, (rnd() - .5) * 18)), flashes = [], notes = [];
      let vis = 0, due = .6;
      const shape = D => { const ax = max(.6, 1.03 - .062 * D); return [D / 2 * pow(ax, -1 / 3), D / 2 * pow(ax, 2 / 3), D / 2 * pow(ax, -1 / 3)]; };
      const collide = (L, s) => {                  // one sample collision with the Low & List rules
        const r = P.lowList(L.D / 1e3, s.D / 1e3, Math.abs(vOf(L.D) - vOf(s.D))), at = V.add(L.p, [0, -L.D / 2, 0]);
        if (rnd() < r.Ec) { L.D = cbrt(L.D ** 3 + s.D ** 3); notes.push({ p: at, text: 'Merged', t: 0 }); }
        else {
          let u = rnd(), md = r.modes[0]; for (md of r.modes) { u -= md.p; if (u <= 0) break; }
          let left = L.D ** 3 + s.D ** 3;
          for (const c of md.tails) for (let k = 0; k < min(14, Math.round(c.n)); k++) {
            const d = 10 * (c.log ? exp(c.mu + c.sd * P.normal(rnd)) : max(.05, c.mu + c.sd * P.normal(rnd)));
            if (d ** 3 >= left) continue; left -= d ** 3; const dir = V.unit([P.normal(rnd), .4 * P.normal(rnd), P.normal(rnd)]);
            drops.push({ D: d, p: V.add(at, V.mul(dir, L.D / 2)), v: V.mul(dir, 2.5 + 2 * rnd()), temp: true });
          }
          L.D = cbrt(left); notes.push({ p: at, text: ['Broke up: filament', 'Broke up: sheet', 'Broke up: disk'][r.modes.indexOf(md) + (r.Rf > 0 ? 0 : r.Rs > 0 ? 1 : 2)] || 'Broke up', t: 0 });
        }
        flashes.push({ p: at, t: 0 }); s.gone = true;
      };
      return {
        mPerUnit: 1e-3, done: () => A.t >= END - 1e-6,
        step(d, real) {
          vis += real; if (A.t < END - 1e-6) { const h = min(d, END - A.t); A.step(h); B.step(h); }
          const mean = 5;
          for (const q of drops) {
            if (q.v) { q.p = V.add(q.p, V.mul(q.v, real)); q.v = V.mul(q.v, 1 - 2.5 * real); if (V.len(q.v) < .2) q.v = null; }
            q.p[1] -= (vOf(q.D) - mean) * 1.3 * real;
            if (q.p[1] < -10 || q.p[1] > 10) { if (q.temp) q.gone = true; else drop(q, q.p[1] < -10 ? 9.5 : -9.5); }
            if (q.chase && !q.chase.gone && V.len(V.sub(q.p, q.chase.p)) < (q.D + q.chase.D) / 2) { collide(q, q.chase); q.chase = null; }
          }
          for (let i = drops.length - 1; i >= 0; i--) if (drops[i].gone) drops.splice(i, 1);
          due -= real;
          if (due < 0) { due = 1.4; const big = drops.filter(q => !q.temp && q.D > 1.3 && q.p[1] > -2 && q.p[1] < 6 && !q.chase); if (big.length) { const L = big[Math.floor(rnd() * big.length)], s = { D: max(.3, min(L.D * .6, .4 + 1.2 * rnd())), p: [L.p[0] + .15, L.p[1] - L.D - 2.2, L.p[2]], temp: true }; drops.push(s); L.chase = s; } }
          for (const f of flashes) f.t += real; while (flashes.length && flashes[0].t > .5) flashes.shift();
          for (const n of notes) n.t += real; while (notes.length && notes[0].t > 1.6) notes.shift();
        },
        draw(s) {
          for (const q of drops) s.add('sphere', q.p, shape(q.D), COL.water, { mat: 'water', glow: q.chase ? .12 : 0 });
          for (const f of flashes) s.add('sphere', f.p, .4 + f.t * 3, COL.sun, { mat: 'shell', alpha: .8 * (1 - f.t / .5) });
          if (notes.length) { const n = notes[notes.length - 1]; s.label(n.text, V.add(n.p, [0, 2.2, 0])); }
        },
        chart: () => ({ title: 'Raindrop size distribution', x: { min: .1, max: 8, log: true, label: 'Diameter (mm)' }, y: { min: .01, max: 1e5, log: true, label: 'Drops per m³ per mm' },
          series: [{ name: 'With collisional breakup', pts: A.spectrum() }, { name: 'Without', pts: B.spectrum() }], ghost: start, ghostName: 'Start' }),
        read: () => [['Time', fmtT(A.t)], ['Median-volume diameter, with / without', `${fmtD(A.quantile(.5))} / ${fmtD(B.quantile(.5))}`], ['99 % of water in drops under', `${fmtD(A.quantile(.99))} / ${fmtD(B.quantile(.99))}`],
          ['Rain rate, with / without', `${sig(A.rainRate(), 2)} / ${sig(B.rainRate(), 2)} mm/h`], ['Collisions that break up', Math.round(100 * (A.brokeShare || 0)) + ' %']],
        sizes: () => [[A.quantile(.5), 'median-volume'], [A.quantile(.99), '']]
      };
    }
  };

  window.STATIONS = [overview, aerosol, activation, condensation, coalescence, nucleation, vapor, riming, secondary, precipitation, rainShaft];
  window.labFormat = { sig, fmtD, fmtT };
})();
