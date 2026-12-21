/* Cloud particle lab: physics only, no drawing. SI units inside (m, kg, s, K, Pa)
 * unless a name says otherwise. Sizes are radii here; the interface shows diameters.
 * Sources for every relation are listed in README.md. */
(function (root) {
  'use strict';
  const P = {};
  const C = P.C = {
    g: 9.81, Rd: 287.05, Rv: 461.5, cp: 1005, eps: 0.622, T0: 273.15,
    Lv: 2.501e6, Ls: 2.834e6, Lf: 3.337e5, rhow: 1000, rhoi: 917, Mw: 0.018015, R: 8.314
  };
  const { exp, log, sqrt, cbrt, pow, PI, min, max } = Math;
  const clamp = P.clamp = (x, a, b) => min(b, max(a, x));

  // Seeded random numbers, so every run of a station is reproducible.
  P.rng = seed => () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  P.normal = rnd => sqrt(-2 * log(1 - rnd())) * Math.cos(2 * PI * rnd());

  /* ---------- thermodynamics ---------- */
  // Murphy & Koop (2005) saturation vapor pressures, Pa
  P.esw = T => exp(54.842763 - 6763.22 / T - 4.21 * log(T) + 0.000367 * T +
    Math.tanh(0.0415 * (T - 218.8)) * (53.878 - 1331.22 / T - 9.44523 * log(T) + 0.014025 * T));
  P.esi = T => exp(9.550426 - 5723.265 / T + 3.53068 * log(T) - 0.00728332 * T);
  P.rhoAir = (T, p) => p / (C.Rd * T);
  P.diffusivity = (T, p) => 2.11e-5 * pow(T / C.T0, 1.94) * (101325 / p);
  P.conductivity = T => (5.69 + 0.017 * (T - C.T0)) * 4.184e-3;
  P.viscosity = T => 1.718e-5 + (T >= C.T0 ? 0.0049e-5 * (T - C.T0)
    : 0.0049e-5 * (T - C.T0) - 1.2e-10 * (T - C.T0) ** 2);
  P.sigma = T => 0.0761 - 1.55e-4 * (T - C.T0);

  // Growth coefficient G in r dr/dt = G (S - S_eq), m2/s (no kinetic correction)
  P.G = (T, p) => 1 / (C.rhow * (C.Rv * T / (P.esw(T) * P.diffusivity(T, p)) +
    C.Lv / (P.conductivity(T) * T) * (C.Lv / (C.Rv * T) - 1)));
  // Ice: dm/dt = 4 pi Cap Gi S_i, kg m-1 s-1
  P.Gi = (T, p) => 1 / (C.Rv * T / (P.esi(T) * P.diffusivity(T, p)) +
    C.Ls / (P.conductivity(T) * T) * (C.Ls / (C.Rv * T) - 1));

  /* ---------- 1. aerosol ---------- */
  // Three-mode lognormal fits: N (cm-3), number-median dry diameter (um), log10 sigma
  P.AIR = {
    marine: { name: 'Clean marine', kappa: 0.7, modes: [[133, .008, .657], [66.6, .266, .210], [3.1, .58, .396]] },
    rural: { name: 'Rural continental', kappa: 0.3, modes: [[6650, .015, .225], [147, .054, .557], [1990, .084, .266]] },
    urban: { name: 'Polluted urban', kappa: 0.2, modes: [[9.93e4, .013, .245], [1.11e3, .014, .666], [3.64e4, .05, .337]] },
    desert: { name: 'Desert dust', kappa: 0.05, modes: [[726, .002, .247], [114, .038, .770], [.178, 21.6, .438]] }
  };
  P.dNdlogD = (air, D) => air.modes.reduce((s, [N, Dm, ls]) =>
    s + N / (sqrt(2 * PI) * ls) * exp(-0.5 * (Math.log10(D / Dm) / ls) ** 2), 0);
  // Number (cm-3) and volume (um3 cm-3) between two dry diameters (um)
  P.aerosolTotals = (air, D1 = 0.01, D2 = 10) => {
    const n = 400, a = Math.log10(D1), h = (Math.log10(D2) - a) / n;
    let N = 0, V = 0;
    for (let i = 0; i < n; i++) {
      const D = pow(10, a + (i + .5) * h), f = P.dNdlogD(air, D) * h;
      N += f; V += f * PI / 6 * D ** 3;
    }
    return { N, V };
  };
  P.kelvinA = T => 2 * P.sigma(T) * C.Mw / (C.R * T * C.rhow);       // radius form, m
  // kappa-Kohler equilibrium supersaturation (fraction), Petters & Kreidenweis (2007)
  P.kohler = (r, rd, kappa, T) => {
    const r3 = r ** 3, d3 = rd ** 3;
    return (r3 - d3) / (r3 - d3 * (1 - kappa)) * exp(P.kelvinA(T) / r) - 1;
  };
  P.critical = (rd, kappa, T) => {
    let a = log(rd * 1.0001), b = log(max(rd * 4, 40 * rd * sqrt(rd * 1e7)) + 1e-7);
    const gr = (sqrt(5) - 1) / 2, f = x => P.kohler(exp(x), rd, kappa, T);
    let c = b - gr * (b - a), d = a + gr * (b - a);
    for (let i = 0; i < 70; i++) {
      if (f(c) > f(d)) b = d; else a = c;
      c = b - gr * (b - a); d = a + gr * (b - a);
    }
    const r = exp((a + b) / 2);
    return { r, S: P.kohler(r, rd, kappa, T) };
  };
  // Equilibrium wet radius on the stable (haze) branch for S below critical
  P.wetRadius = (rd, kappa, S, T) => {
    const c = P.critical(rd, kappa, T);
    if (S >= c.S) return c.r;
    let a = rd, b = c.r;
    for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (P.kohler(m, rd, kappa, T) < S) a = m; else b = m; }
    return (a + b) / 2;
  };

  /* ---------- 2. activation in a rising parcel ---------- */
  P.Parcel = class {
    constructor({ w = 1, N = 300, kappa = .6, Dmed = .1, sigma = 1.8, bins = 50, T = 283.15, p = 90000, S = -.01 } = {}) {
      Object.assign(this, { w, kappa, T, p, S, t: 0, z: 0, Smax: S, zmax: 0 });
      const ls = log(sigma), lo = log(Dmed / 2 * 1e-6) - 3 * ls, h = 6 * ls / bins, rhoa = P.rhoAir(T, p);
      this.bins = [];
      for (let i = 0; i < bins; i++) {
        const x = lo + (i + .5) * h, rd = exp(x), u = (x - log(Dmed / 2 * 1e-6)) / ls;
        const n = N * 1e6 * h / (ls * sqrt(2 * PI)) * exp(-u * u / 2) / rhoa;     // per kg air
        const crit = P.critical(rd, kappa, T);
        this.bins.push({ rd, n, crit, r: P.wetRadius(rd, kappa, S, T), active: false });
      }
      this.ql = this.liquid();
      this.qt = C.eps * (1 + S) * P.esw(T) / (p - (1 + S) * P.esw(T)) + this.ql;
      this.Ntot = this.bins.reduce((s, b) => s + b.n, 0);
    }
    liquid() { let q = 0; for (const b of this.bins) q += b.n * 4 / 3 * PI * C.rhow * (b.r ** 3 - b.rd ** 3); return q; }
    step(dt) {
      const G = P.G(this.T, this.p), S = this.S;
      for (const b of this.bins) {
        // Implicit step for r dr/dt = G (S - S_eq(r)): haze equilibrates much faster than dt.
        const r0 = b.r, f = r => r * r - r0 * r0 - 2 * dt * G * (S - P.kohler(r, b.rd, this.kappa, this.T));
        let a = r0, c = r0;
        if (f(r0) < 0) { do { a = c; c *= 1.03; } while (f(c) < 0); }
        else { do { c = a; a = max(b.rd * 1.0001, a / 1.03); } while (f(a) > 0 && a > b.rd * 1.0002); }
        for (let i = 0; i < 18; i++) { const m = (a + c) / 2; if (f(m) < 0) a = m; else c = m; }
        b.r = (a + c) / 2;
        b.active = b.r > b.crit.r;
      }
      const q = this.liquid(), dq = q - this.ql; this.ql = q;
      const dz = this.w * dt;
      this.p -= P.rhoAir(this.T, this.p) * C.g * dz;
      this.T += -C.g * dz / C.cp + C.Lv * dq / C.cp;
      const qv = this.qt - q;
      this.S = qv * this.p / (C.eps + qv) / P.esw(this.T) - 1;
      this.t += dt; this.z += dz;
      if (this.S > this.Smax) { this.Smax = this.S; this.zmax = this.z; }
    }
    stats() {
      let n = 0, r = 0;
      for (const b of this.bins) if (b.active) { n += b.n; r += b.n * b.r; }
      return { N: n * P.rhoAir(this.T, this.p) / 1e6, frac: n / this.Ntot, r: n ? r / n : 0 };
    }
  };

  /* ---------- 3. condensation ---------- */
  P.condense = (r0, S, t, T, p) => sqrt(max(0, r0 * r0 + 2 * P.G(T, p) * S * t));
  P.condenseTime = (r0, r1, S, T, p) => (r1 * r1 - r0 * r0) / (2 * P.G(T, p) * S);

  /* ---------- 4. collision-coalescence ---------- */
  // Beard (1976) terminal speed of a water drop, m/s
  P.vDrop = (r, T = 283.15, p = 90000) => {
    const D = 2 * r, ra = P.rhoAir(T, p), eta = P.viscosity(T), dr = C.rhow - ra;
    const l = 6.62e-8 * (eta / 1.818e-5) * (101325 / p) * sqrt(T / 293.15), Csc = 1 + 2.51 * l / D;
    if (D < 19e-6) return dr * C.g * D * D * Csc / (18 * eta);
    if (D < 1.07e-3) {
      const X = log(4 * ra * dr * C.g * D ** 3 / (3 * eta * eta));
      const b = [-.318657e1, .992696, -.153193e-2, -.987059e-3, -.578878e-3, .855176e-4, -.327815e-5];
      return eta * Csc * exp(b.reduceRight((s, c) => s * X + c, 0)) / (ra * D);
    }
    const d = min(D, 7e-3), sg = P.sigma(T), Np = sg ** 3 * ra * ra / (eta ** 4 * dr * C.g);
    const X = log(4 * dr * C.g * d * d / (3 * sg) * pow(Np, 1 / 6));
    const b = [-.500015e1, .523778e1, -.204914e1, .475294, -.542819e-1, .238449e-2];
    return eta * pow(Np, 1 / 6) * exp(b.reduceRight((s, c) => s * X + c, 0)) / (ra * d);
  };
  // Long (1974) collision efficiency
  P.longE = (R, r) => {
    const Rc = R * 100, rc = r * 100;
    if (R >= 50e-6) return 1;
    return clamp(4.5e4 * Rc * Rc * (1 - 3e-4 / rc), 1e-3, 1);
  };
  P.Collector = class {
    constructor({ R = 20e-6, r = 10e-6, L = 1e-3, T = 283.15, p = 90000 } = {}) {
      Object.assign(this, { R, r, L, T, p, t: 0, fallen: 0, hits: 0 });
    }
    get v() { return P.vDrop(this.R, this.T, this.p); }
    get E() { return P.longE(this.R, this.r); }
    // Continuous collection: dm/dt = pi (R+r)^2 E (V - v) L
    rate() { return (this.R + this.r) ** 2 * this.E * max(0, this.v - P.vDrop(this.r, this.T, this.p)) * this.L / (4 * C.rhow * this.R ** 2); }
    step(dt) {
      const n = Math.ceil(dt * this.rate() / (0.02 * this.R)) || 1, h = dt / n;
      for (let i = 0; i < n; i++) {
        const dR = this.rate() * h;
        this.hits += ((this.R + dR) ** 3 - this.R ** 3) / this.r ** 3;
        this.fallen += this.v * h; this.R += dR; this.t += h;
      }
    }
  };

  /* ---------- 5. freezing ---------- */
  // Koop et al. (2000), pure water (a_w = 1), m-3 s-1. Fit range: 0.26 < da_w < 0.34.
  // Uses the paper's own water activity of ice, which the fit was made with.
  P.Jhom = T => {
    const d = 1 - exp((210368 + 131.438 * T - 3.32373e6 / T - 41729.1 * log(T)) / (C.R * T));
    if (d < .26) return 0;
    const x = min(d, .34);
    return pow(10, -906.7 + 8502 * x - 26924 * x * x + 29180 * x ** 3) * 1e6;
  };
  // Niemand et al. (2012) desert-dust active site density, m-2
  P.nsDust = T => { const c = T - C.T0; return c > -12 ? 0 : exp(-.517 * max(c, -36) + 8.934); };
  P.FreezeArray = class {
    constructor({ n = 343, D = 40e-6, dustFrac = .5, Ddust = 1e-6, cooling = 1, seed = 7 } = {}) {
      const rnd = P.rng(seed);
      Object.assign(this, { D, Ddust, cooling, T: C.T0, t: 0, curve: [[0, 0]] });
      this.drops = Array.from({ length: n }, (_, i) => ({
        dust: (i * 0.61803398875) % 1 < dustFrac, uh: -log(1 - rnd()), ui: -log(1 - rnd()), H: 0, frozen: null, mode: null
      }));
    }
    step(dt) {                                   // cooling in K per minute
      this.t += dt; this.T -= this.cooling * dt / 60;
      const V = PI / 6 * this.D ** 3, A = PI * this.Ddust ** 2;
      const hom = P.Jhom(this.T) * V * dt, het = P.nsDust(this.T) * A;
      for (const d of this.drops) if (d.frozen === null) {
        d.H += hom;
        if (d.dust && het > d.ui) { d.frozen = this.T; d.mode = 'dust'; }
        else if (d.H > d.uh) { d.frozen = this.T; d.mode = 'homogeneous'; }
      }
      this.curve.push([this.T - C.T0, this.fraction()]);
    }
    fraction() { return this.drops.filter(d => d.frozen !== null).length / this.drops.length; }
    median() {
      const f = this.drops.map(d => d.frozen).filter(x => x !== null).sort((a, b) => b - a), k = Math.ceil(this.drops.length / 2);
      return f.length >= k ? f[k - 1] - C.T0 : null;
    }
  };

  /* ---------- 6. vapor growth and the Wegener-Bergeron-Findeisen process ---------- */
  // Habit by temperature (Magono-Lee / Nakaya scheme, simplified). phi = c/a, rho = effective density.
  P.habit = Tc => Tc > -4 ? { key: 'plate', name: 'Plate', phi: .12, rho: 700 }
    : Tc > -10 ? { key: 'column', name: 'Column', phi: 4, rho: 700 }
      : Tc > -12 ? { key: 'plate', name: 'Plate', phi: .08, rho: 700 }
        : Tc > -18 ? { key: 'dendrite', name: 'Dendrite', phi: .03, rho: 400 }
          : Tc > -22 ? { key: 'plate', name: 'Plate', phi: .1, rho: 700 }
            : { key: 'column', name: 'Thick plate or column', phi: 1.5, rho: 800 };
  // Spheroid of mass m: semi-axes a (equatorial), c (polar), capacitance
  P.crystal = (m, h) => {
    const a = cbrt(3 * m / (4 * PI * h.rho * h.phi)), c = a * h.phi;
    let cap;
    if (h.phi < 1) { const e = sqrt(1 - h.phi ** 2); cap = a * e / Math.asin(e); }
    else { const A = sqrt(c * c - a * a); cap = A / log((c + A) / a); }
    return { a, c, cap, Dmax: 2 * max(a, c) };
  };
  P.IceBox = class {                              // closed box, constant T and p
    constructor({ Tc = -15, NiL = 10, NdCm = 100, D = 20e-6, p = 60000 } = {}) {
      const T = Tc + C.T0;
      Object.assign(this, { T, p, t: 0, Ni: NiL * 1e3, Nd: NdCm * 1e6, r: D / 2, habit: P.habit(Tc), tGlac: null });
      this.m = 4 / 3 * PI * C.rhoi * (5e-6) ** 3; this.m0 = this.m;
      this.rhov = P.esw(T) / (C.Rv * T);
      this.total0 = this.total();
    }
    get lwc() { return this.Nd * 4 / 3 * PI * C.rhow * this.r ** 3; }
    get iwc() { return this.Ni * this.m; }
    get Sw() { return this.rhov * C.Rv * this.T / P.esw(this.T) - 1; }
    get Si() { return this.rhov * C.Rv * this.T / P.esi(this.T) - 1; }
    total() { return this.rhov + this.lwc + this.iwc; }
    step(dt) {
      const G = P.G(this.T, this.p), Gi = P.Gi(this.T, this.p);
      for (let left = dt; left > 1e-9;) {
        const cr = P.crystal(this.m, this.habit);
        const kw = 4 * PI * this.Nd * this.r * C.rhow * G / P.esw(this.T), ki = 4 * PI * this.Ni * cr.cap * Gi / P.esi(this.T);
        const h = min(left, .2 / ((kw + ki) * C.Rv * this.T + 1e-9), 1);
        const l0 = this.lwc, i0 = this.iwc;
        this.r = sqrt(max(0, this.r ** 2 + 2 * G * this.Sw * h));
        if (this.r < 5e-7) this.r = 0;
        this.m = max(this.m0 * .01, this.m + 4 * PI * cr.cap * Gi * this.Si * h);
        this.rhov -= this.lwc - l0 + this.iwc - i0;
        this.t += h; left -= h;
        if (this.r === 0 && this.tGlac === null) this.tGlac = this.t;
      }
    }
  };

  /* ---------- 7. riming and aggregation ---------- */
  // Locatelli & Hobbs (1974): m = a D^b (mg, mm), v = c D^d (m/s, mm)
  P.LH = {
    graupel: { a: .078, b: 2.8, c: 1.3, d: .66, range: [.5, 3], name: 'Lump graupel' },
    aggregate: { a: .073, b: 1.4, c: .8, d: .16, range: [2, 10], name: 'Dendrite aggregate' }
  };
  P.Dof = (m, k) => pow(m * 1e6 / P.LH[k].a, 1 / P.LH[k].b);        // kg -> mm
  P.mof = (D, k) => P.LH[k].a * pow(D, P.LH[k].b) * 1e-6;           // mm -> kg
  P.vIce = (D, k) => P.LH[k].c * pow(D, P.LH[k].d);
  P.IceCollector = class {
    constructor({ kind = 'graupel', W = .5e-3, E = 1, m0 = 5e-8, vSmall = .5, Dstop = 10 } = {}) {
      Object.assign(this, { kind, W, E, m: m0, m0, vSmall: kind === 'graupel' ? 0 : vSmall, Dstop, t: 0, fallen: 0 });
    }
    get D() { return P.Dof(this.m, this.kind); }
    get v() { return P.vIce(this.D, this.kind); }
    get density() { return this.m / (PI / 6 * (this.D * 1e-3) ** 3); }
    rate() { return this.E * this.W * PI / 4 * (this.D * 1e-3) ** 2 * max(0, this.v - this.vSmall); }
    step(dt) {
      for (let left = dt; left > 1e-9 && this.D < this.Dstop;) {
        const h = min(left, .02 * this.m / (this.rate() || 1e-30));
        this.m += this.rate() * h; this.fallen += this.v * h; this.t += h; left -= h;
      }
    }
  };

  /* ---------- 8. secondary ice production ---------- */
  // Rime splintering (Hallett-Mossop): splinters per mg of rime, 350 at -5 C, linear to 0 at -3 and -8 C
  P.splinters = Tc => 350 * clamp(Tc > -5 ? (-3 - Tc) / 2 : (Tc + 8) / 3, 0, 1);
  // Freezing-drop fragmentation, Phillips et al. (2018). Mean fragments per frozen drop (D in m, Tc in deg C).
  // Mode 1: the drop freezes by itself or on a smaller crystal (eqs 1 and 3, Tables 3 and 4).
  const smooth = (y, a, b) => { const s = clamp((y - a) / (b - a), 0, 1); return s * s * (3 - 2 * s); };
  const poly = (c, x) => c.reduce((s, k) => s * x + k, 0);
  P.dropMode1 = (D, Tc) => {
    const mm = D * 1e3, X = Math.log10(clamp(mm, .06, 1.6)), on = smooth(D, 50e-6, 60e-6) * smooth(-Tc, 3, 6);
    const peak = (z, h, T0) => z * h * h / ((Tc - T0) ** 2 + h * h);
    const b = mm < .4 ? 0 : poly([-.1839, -.2017, -.0512], X);
    const N = on * max(0, peak(pow(10, poly([2.4268, 3.3274, 2.0783, 1.2927], X)), pow(10, poly([.1242, -.2316, -.9874, -.0827], X)), poly([-1.3999, -5.3285, -3.9847, -15.0332], X)) + b * Tc) * max(1, mm / 1.6);
    const big = on * max(0, peak(poly([-.4651, -1.1072, -.4539, .5137], X), poly([28.5888, 49.8504, 22.4873, 8.0481], X), poly([13.3588, 15.7432, -2.6543, -18.4875], X)));
    return { N, big: min(big, N) };
  };
  // Mode 2: the drop hits a heavier ice particle of mass mi (kg) at relative speed dv (eqs 6 and 7)
  P.dropMode2 = (D, Tc, mi, dv) => {
    const m = PI / 6 * C.rhow * D ** 3; if (D <= .15e-3 || m >= mi) return 0;
    const DE = .5 * m * mi / (m + mi) * dv * dv / (.073 * PI * D * D), f = clamp(-4200 * Tc / 3.3e5, 0, 1);
    return 3 * min(4 * f, 1) * (1 - f) * max(DE - .2, 0);
  };
  // Ice-ice collision fragmentation, Phillips et al. (2017): fragments when graupel hits a crystal of size D (m)
  // with rimed fraction psi and collision kinetic energy K0 (J). Capped at 100.
  P.collisionFragments = (D, psi, K0, dendrite) => {
    const d = clamp(D, 5e-4, 5e-3), a = PI * d * d, [A0, k, c] = dendrite ? [1.41e6, 3.98e-5, 3.09e6] : [1.58e7, 1.33e-4, 7.08e6];
    const aA = a * A0 * (1 + 100 * psi * psi) * (1 + k / pow(d, 1.5));
    return min(100, aA * (1 - exp(-pow(c * 3.5e-3 * K0 / aA, .5 - .25 * psi))));
  };
  // Sublimation breakup, Deshmukh et al. (2022): fragments per second from one parent of size D (m) at humidity RHi (%)
  // over ice. Give rho (bulk density) for rimed ice, leave it out for dendrites. No breakup in air moister than the onset.
  P.sublimationRate = (D, RHi, fv, rho) => {
    const lam = clamp((D - 2e-4) / 1.8e-3, 0, 1), dry = 94 - 22 * lam, width = rho ? 6 * (1 + 2 * lam) : 6;
    return (rho ? .0836 * 300 / rho : .01577) * pow(D, .45) * max(0, 100 - RHi) * fv * (1 - .5 * smooth(D, 3e-4, 2e-3)) * (1 - smooth(RHi, dry, dry + width));
  };
  // Graupel and dendrites in dry air: both shrink, shed fragments, and the fragments sublimate away in turn.
  P.DryAir = class {
    constructor({ Tc = -15, RHi = 60, n0 = 100, NG = 100, Dg = 2, Ds = 2, p = 6e4 } = {}) {
      Object.assign(this, { Tc, T: Tc + C.T0, S: max(0, 1 - RHi / 100), RHi, p, t: 0, made: 0, cohorts: [] });
      this.graupel = { kind: 'graupel', n: NG, m: P.mof(Dg, 'graupel'), cap: .5 };
      this.snow = { kind: 'aggregate', n: n0, m: P.mof(Ds, 'aggregate'), cap: .25 };
      for (const q of [this.graupel, this.snow]) { q.m0 = q.m; this.rates(q); }
    }
    rates(q) {
      if (!q.m || !this.S) { q.loss = q.emit = q.life = 0; return; }
      const mm = P.Dof(q.m, q.kind), D = mm * 1e-3, ra = P.rhoAir(this.T, this.p), nu = P.viscosity(this.T) / ra, Gi = P.Gi(this.T, this.p);
      const X = cbrt(nu / P.diffusivity(this.T, this.p)) * sqrt(P.vIce(mm, q.kind) * D / nu), fv = X < 1 ? 1 + .14 * X * X : .86 + .28 * X;
      const psi = clamp(.567 * exp(-D / .003815), .07, .5), rimed = q.kind === 'graupel', mf = q.m * (rimed ? psi ** 3 / 10 : psi ** 2.3);
      q.loss = 4 * PI * q.cap * D * Gi * this.S * fv;                              // kg/s from one parent
      const able = rimed || (this.Tc >= -20 && this.Tc <= -10);                   // dendrites only between -20 and -10 C
      q.emit = able ? min(P.sublimationRate(D, this.RHi, fv, rimed ? q.m / (PI / 6 * D ** 3) : 0), q.loss / mf) : 0;   // no more mass than is lost
      q.life = C.rhoi * cbrt(3 * mf / (4 * PI * C.rhoi)) ** 2 / (2 * Gi * this.S);  // time for a compact fragment to vanish
      q.size = D;
    }
    step(dt) {
      for (let left = dt; left > 1e-9;) {
        const h = min(left, 2);
        for (const q of [this.graupel, this.snow]) {
          this.rates(q); if (!q.m) continue;
          if (q.emit) { this.cohorts.push([q.n * q.emit * h, this.t + q.life]); this.made += q.n * q.emit * h; }
          q.m -= q.loss * h; if (q.m < .01 * q.m0) q.m = 0;
        }
        this.t += h; left -= h; this.cohorts = this.cohorts.filter(c => c[1] > this.t);
      }
    }
    get n() { return (this.snow.m ? this.snow.n : 0) + this.cohorts.reduce((s, c) => s + c[0], 0); }
  };
  // Ice number (m-3) from each process on its own, all starting from the same primary ice
  P.SecondaryIce = class {
    constructor({ Tc = -5, primary = .1, graupel = .1, L = .5e-3, D = 1e-3, psi = .2, RHi = 60, rain = .5e-3, Dg = 2, Ds = 2 } = {}) {
      const n0 = primary * 1e3, NG = graupel * 1e3, A = PI / 4 * (Dg * 1e-3) ** 2, vG = P.vIce(Dg, 'graupel'), dvS = vG - P.vIce(Ds, 'aggregate');
      const mG = P.mof(Dg, 'graupel'), mS = P.mof(Ds, 'aggregate'), vD = P.vDrop(D / 2, Tc + C.T0, 6e4);
      Object.assign(this, { Tc, n0, D, t: 0, rime: n0, drop: n0, collision: n0, sublimation: n0, dry: new P.DryAir({ Tc, RHi, n0, NG, Dg, Ds }) });
      this.drops0 = this.drops = rain / (PI / 6 * C.rhow * D ** 3);
      this.rimeRate = NG * L * A * vG * 1e6 * P.splinters(Tc);                     // graupel sweeping cloud water
      this.perHit = P.collisionFragments(Ds * 1e-3, psi, .5 * mG * mS / (mG + mS) * dvS * dvS, P.habit(Tc).key === 'dendrite');
      this.hitRate = NG * n0 * A * dvS * this.perHit;                              // graupel sweeping primary crystals
      this.K1 = PI / 4 * D * D * vD;                                               // drops sweeping small crystals
      this.k2 = NG * PI / 4 * (Dg * 1e-3 + D) ** 2 * Math.abs(vD - vG);            // drops meeting graupel, per second
      this.mode1 = P.dropMode1(D, Tc);
      this.heavyIce = mG > PI / 6 * C.rhow * D ** 3;                               // otherwise the drop outweighs the graupel: mode 1
      this.mode2 = this.heavyIce ? P.dropMode2(D, Tc, mG, vD - vG) : this.mode1.N;
    }
    get byGraupel() { const a = this.K1 * this.drop; return this.k2 / (a + this.k2 || 1); }   // share of freezing drops
    step(dt) {
      this.dry.step(dt); this.sublimation = this.dry.n;
      for (let left = dt; left > 1e-9;) {
        const k = this.K1 * this.drop + this.k2, s = this.byGraupel, h = min(left, 1, .1 / (k || 1)), frozen = this.drops * (1 - exp(-k * h));
        this.drops -= frozen; this.drop += frozen * ((1 - s) * this.mode1.N + s * this.mode2);
        this.rime += this.rimeRate * h; this.collision += this.hitRate * h; this.t += h; left -= h;
      }
    }
  };

  /* ---------- 10. rain shaft: collision, coalescence and breakup of raindrops ---------- */
  // Low & List (1982), ported from PySDM: coalescence efficiency and the fragment-size distribution of one
  // collision of drops dl > ds (m) at relative speed dv (m/s). Sizes inside the fragment formulas are in cm.
  const erf = x => { const t = 1 / (1 + .3275911 * Math.abs(x)), y = 1 - t * (.254829592 + t * (-.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * exp(-x * x); return x < 0 ? -y : y; };
  P.lowList = (dl, ds, dv) => {
    const sg = .072, x = PI / 6 * dl ** 3, y = PI / 6 * ds ** 3, dc = cbrt(6 * (x + y) / PI);
    const CKE = 500 * x * y / (x + y) * dv * dv, Sc = PI * sg * dc * dc, St = PI * sg * (ds * ds + dl * dl), Et = CKE + St - Sc;
    const Ec = dl < .4e-3 ? 1 : .778 * (1 + ds / dl) ** -2 * exp(-2.61e6 * sg * Et * Et / Sc);
    const W = CKE / Sc, W2 = CKE / St, L = dl * 100, S = ds * 100;
    const Rf = CKE >= .893e-6 ? 1.11e-4 * CKE ** -.654 : 1, Rs = W >= .86 ? .685 * (1 - exp(-1.63 * (W2 - .86))) : 0, Rd = Rs + Rf > 1 ? 0 : 1 - Rs - Rf;
    const tail = (F, P0, Dm) => {                          // log-normal mode fitted to its fragment count F and peak P0
      let sd = 10 * Dm, mu = log(Dm) + sd * sd, H = P0 * Dm / exp(-.5 * sd * sd);
      for (let k = 0; k < 10; k++) { if (!sd || !H || H <= 0) return null; sd = sqrt(2 / PI) * F / H / (1 - erf((log(.01) - mu) / sqrt(2) / sd)); mu = log(Dm) + sd * sd; H = P0 * Dm / exp(-.5 * sd * sd); }
      return { H, mu, sd };
    };
    // Each mode keeps one large drop and adds small fragments: {p: probability, tails: [{n: number, mu, sd (cm), log}]}
    const modes = [];
    if (Rf > 0) {                                           // filament breakup
      const H2 = 4.18 * S ** -1.17, s2 = 1 / (sqrt(2 * PI) * H2);
      const Ff1 = max(0, (-2.25e4 * (L - .403) ** 2 - 37.9) * S ** 2.5 + 9.67 * (L - .17) ** 2 + 4.95), Ff2 = 1.02e4 * S ** 2.83 + 2;
      const ds0 = max(.04, (Ff1 / 2.83) ** (1 / 1.02e4)), Ff = S > ds0 ? max(2, Ff1) : max(2, Ff2), Dm = .241 * S + .0129;
      const P1 = 1.68e5 * S ** 2.33, P2 = max(0, (43.4 * (L + 1.81) ** 2 - 159) / S - 3870 * (L - .285) ** 2 - 58.1), al = (S - ds0) / (.2 * ds0);
      const t3 = tail(Ff - 2, S < ds0 ? P1 : S > 1.2 * ds0 ? P2 : al * P1 + (1 - al) * P2, Dm);
      modes.push({ p: Rf, tails: [{ n: 1, mu: S, sd: s2 }, ...(t3 ? [{ n: Ff - 2, mu: t3.mu, sd: t3.sd, log: true }] : [])] });
    }
    if (Rs > 0) {                                           // sheet breakup
      const Dm = .254 * S ** .413 * exp(3.53 * S ** 2.51 * (L - S));
      const t2 = tail(5 * erf((St - 2.52e-6) / 1.85e-6) + 5, .23 * S ** -3.93 * L ** (14.2 * exp(-17.2 * S)), Dm);
      modes.push({ p: Rs, tails: t2 ? [{ n: 5 * erf((St - 2.52e-6) / 1.85e-6) + 5, mu: t2.mu, sd: t2.sd, log: true }] : [] });
    }
    if (Rd > 0) {                                           // disk breakup
      const Dm = exp(-17.4 * S - .671 * (L - S)) * S, Fd = max(1, 297.5 + 23.7 * log(CKE));
      let t2 = null;
      if (Fd > 1) { const P0 = .0884 * S ** -2.52 * (L - S) ** (.007 * S ** -2.54); let sd = 10 * Dm, mu = log(Dm) + sd * sd, H = P0 * Dm / exp(-.5 * sd * sd); t2 = { H, mu, sd };
        for (let k = 0; k < 10; k++) { if (!sd || H <= .1 || sd >= 1) { t2 = null; break; } sd = sqrt(2 / PI) * (Fd - 1) / H / (1 - erf((log(.01) - mu) / sqrt(2) / sd)); mu = log(Dm) + sd * sd; H = P0 * Dm / exp(-.5 * sd * sd); t2 = { H, mu, sd }; } }
      modes.push({ p: Rd, tails: t2 ? [{ n: Fd - 1, mu: t2.mu, sd: t2.sd, log: true }] : [] });
    }
    return { Ec, CKE, W, Rf, Rs, Rd, modes, dc };
  };
  // Lifetime (s) of a drop before it bursts on its own: Komabayasi et al. (1964) measured 273, 63.4 and 10.1 s
  // at 5.5, 6.5 and 7.5 mm; interpolated in log space, extended at the end slopes. Below 4 mm it is ignored.
  P.burstLife = D => { const x = D * 1e3, L = [[5.5, log(273)], [6.5, log(63.4)], [7.5, log(10.1)]]; const [a, b] = x < 6.5 ? [L[0], L[1]] : [L[1], L[2]]; return exp(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])); };
  // A box of rain: drops 0.1-8 mm in 40 bins, collisions with efficiency 1, then coalescence or breakup (Low & List 1982).
  // Drops also burst on their own (spontaneous breakup), into two equal halves: a simplification.
  P.RainShaft = class {
    constructor({ W = 2e-3, start = 'mp', breakup = true, T = 288, p = 9e4, nb = 40, cfl = .2 } = {}) {
      const r = pow(80, 1 / (nb - 1)), D = Array.from({ length: nb }, (_, i) => 1e-4 * r ** i);
      const m = D.map(d => PI / 6 * C.rhow * d ** 3), v = D.map(d => P.vDrop(d / 2, T, p));
      Object.assign(this, { nb, D, m, v, W, t: 0, breakup, cfl, dD: D.map(d => d * (sqrt(r) - 1 / sqrt(r))) });
      let n = new Float64Array(nb);
      if (start === 'mp') { const N0 = 8e6, L = pow(C.rhow * PI * N0 / W, .25); D.forEach((d, i) => n[i] = N0 * exp(-L * d) * this.dD[i]); }
      else { const d0 = start === 'big' ? 3e-3 : 1e-3; D.forEach((d, i) => n[i] = exp(-.5 * (log(d / d0) / .2) ** 2)); }   // narrow log-normal
      const k = W / n.reduce((s, x, i) => s + x * m[i], 0); this.n = n.map(x => x * k); this.n0 = Float64Array.from(this.n);
      const put = (vec, M, count) => {                      // add `count` drops of mass M, keeping both number and mass
        if (M <= m[0]) { vec[0] += count * M / m[0]; return; }
        if (M >= m[nb - 1]) { vec[nb - 1] += count * M / m[nb - 1]; return; }
        let i = Math.floor(log(M / m[0]) / log(r ** 3)); i = clamp(i, 0, nb - 2); while (m[i + 1] < M) i++; while (m[i] > M) i--;
        const w = (m[i + 1] - M) / (m[i + 1] - m[i]); vec[i] += count * w; vec[i + 1] += count * (1 - w);
      };
      this.burst = D.map((d, i) => { if (d < 4e-3) return null; const half = new Float64Array(nb); put(half, m[i] / 2, 2); return { life: P.burstLife(d), half: [...half].map((x, q) => [q, x]).filter(a => a[1]) }; });
      this.pairs = [];
      for (let j = 1; j < nb; j++) for (let i = 0; i < j; i++) {
        const K = PI / 4 * (D[i] + D[j]) ** 2 * Math.abs(v[j] - v[i]), ll = P.lowList(D[j], D[i], Math.abs(v[j] - v[i]));
        const Ec = breakup ? ll.Ec : 1, join = new Float64Array(nb); put(join, m[i] + m[j], 1);
        let frag = null;
        if (breakup && Ec < 1) {
          // Fragment numbers per mode from Low & List; the large surviving drop takes whatever water is left.
          frag = new Float64Array(nb); const M = m[i] + m[j];
          for (const md of ll.modes) {
            let used = 0; const part = new Float64Array(nb);
            for (const c of md.tails) {
              if (!(c.n > 0)) continue; const pts = [];
              for (let q = -4; q <= 4.001; q += .1) { const d = (c.log ? exp(c.mu + q * c.sd) : c.mu + q * c.sd) / 100; if (d > 0 && d < ll.dc) pts.push([d, exp(-q * q / 2)]); }
              const sw = pts.reduce((s, z) => s + z[1], 0);
              for (const [d, w] of pts) { const mf = PI / 6 * C.rhow * d ** 3; put(part, mf, c.n * w / sw); used += c.n * w / sw * mf; }
            }
            if (used >= M) { for (let q = 0; q < nb; q++) frag[q] += md.p * part[q] * M / used; continue; }
            put(part, M - used, 1); for (let q = 0; q < nb; q++) frag[q] += md.p * part[q];
          }
          const fm = frag.reduce((s, x, q) => s + x * m[q], 0); if (fm > 0) { const k = M / fm; for (let q = 0; q < nb; q++) frag[q] *= k; } else frag = null;
        }
        this.pairs.push({ i, j, K, Ec, join: [...join].map((x, q) => [q, x]).filter(a => a[1]), frag: frag && [...frag].map((x, q) => [q, x]).filter(a => a[1] > 1e-12) });
      }
    }
    step(dt) {
      const nb = this.nb, n = this.n;
      for (let left = dt; left > 1e-9;) {
        const loss = new Float64Array(nb); for (const c of this.pairs) { loss[c.i] += c.K * n[c.j]; loss[c.j] += c.K * n[c.i]; }
        const h = min(left, 5, this.cfl / (max(...loss) || 1e-9), this.burst[nb - 1].life), add = new Float64Array(nb);
        let broke = 0, met = 0;
        for (const c of this.pairs) {
          const R = c.K * n[c.i] * n[c.j] * h; if (R <= 0) continue;
          add[c.i] -= R; add[c.j] -= R; met += R;
          for (const [q, x] of c.join) add[q] += c.Ec * R * x;
          if (c.frag) { broke += (1 - c.Ec) * R; for (const [q, x] of c.frag) add[q] += (1 - c.Ec) * R * x; }
        }
        for (let q = 0; q < nb; q++) n[q] = max(0, n[q] + add[q]);
        for (let q = 0; q < nb; q++) { const b = this.burst[q]; if (!b || !n[q]) continue; const k = n[q] * (1 - exp(-h / b.life)); n[q] -= k; for (const [s, x] of b.half) n[s] += k * x; }
        this.brokeShare = met ? broke / met : 0; this.t += h; left -= h;
      }
    }
    water() { return this.n.reduce((s, x, i) => s + x * this.m[i], 0); }
    // Median-volume diameter and the diameter below which 99 % of the water sits (m)
    quantile(f) { const W = this.water(); let s = 0; for (let i = 0; i < this.nb; i++) { s += this.n[i] * this.m[i]; if (s >= f * W) return this.D[i]; } return this.D[this.nb - 1]; }
    rainRate() { return this.n.reduce((s, x, i) => s + x * this.m[i] * this.v[i], 0) / C.rhow * 3.6e6; }   // mm/h
    spectrum(n = this.n) { return this.D.map((d, i) => [d * 1e3, n[i] / (this.dD[i] * 1e3)]); }             // per m3 per mm
  };

  /* ---------- 9. fall, melting and evaporation ---------- */
  // Hail fall speed, Heymsfield et al. (2018) as corrected in 2020: 8.39 (D in cm)^0.67 m/s, pressure-corrected
  P.vHail = (D, p) => 8.39 * pow(D * 100, .67) * pow(101325 / p, .545);
  // Temperature (deg C) with height (m). Simple case: 6.5 K/km lapse from the surface.
  // With a warm layer: surface air to 300 m, inversion up to `warm` deg C at 1300-1500 m, then 6.5 K/km.
  P.sounding = ({ Ts = 15, warm = null } = {}) => z => warm === null ? Ts - .0065 * z
    : z < 300 ? Ts : z < 1300 ? Ts + (warm - Ts) * (z - 300) / 1000 : z < 1500 ? warm : warm - .0065 * (z - 1500);
  P.fall = ({ Ts = 15, warm = null, RH = .8, m = 9e-7, kind = 'snow', z0 = 4000, base = 1000, dt = 1, ps = 101325 } = {}) => {
    const Tz = P.sounding({ Ts, warm }), path = [];
    const start = Tz(z0);
    // snow is the default; graupel and hail are given as ice and keep their own fall speeds
    let ice = kind !== 'snow' || start < 0 ? m : 0, liq = m - ice, z = z0, t = 0, partial = false, refroze = false, shed = 0;
    while (z > 0 && ice + liq > 1e-12 && t < 2e4) {
      const tot = ice + liq, f = liq / tot, Tc = Tz(z), T = Tc + C.T0, p = ps * exp(-z / 8000);
      const rd = cbrt(3 * tot / (4 * PI * C.rhow)), ra = P.rhoAir(T, p), corr = pow(1.2 / ra, .4);
      const vd = P.vDrop(rd, T, p);
      let D = 2 * rd, v = vd, Cap = rd;
      if (ice > 0 && kind === 'hail') {               // hail: dense ice with a water film
        D = cbrt(6 / PI * (ice / C.rhoi + liq / C.rhow)); v = P.vHail(D, p) * (1 - f) + vd * f; Cap = D / 2;
      } else if (ice > 0 && kind === 'graupel') {     // graupel soaks up meltwater and collapses to a drop
        const Dg = P.Dof(tot, 'graupel') * 1e-3; D = Dg + (2 * rd - Dg) * f; v = P.vIce(Dg * 1e3, 'graupel') * corr * (1 - f) + vd * f; Cap = D / 2;
      } else if (ice > 0) {                           // melting flake: collapse from flake size to drop size
        const pellet = refroze;
        const Df = pellet ? 2 * rd : P.Dof(tot, 'aggregate') * 1e-3, vf = pellet ? .8 * vd : min(vd, P.vIce(Df * 1e3, 'aggregate') * corr);
        D = Df + (2 * rd - Df) * f; v = vf + (vd - vf) * f * f;
        Cap = pellet ? rd : D * (.25 + .25 * f);      // aggregates: C = 0.25 D (Westbrook et al. 2008); drops: 0.5 D
      }
      const eta = P.viscosity(T), Dv = P.diffusivity(T, p), k = P.conductivity(T);
      const X = cbrt(eta / (ra * Dv)) * sqrt(v * D * ra / eta), fv = X < 1.4 ? 1 + .108 * X * X : .78 + .308 * X;
      const rh = z > base ? 1 : RH, e = rh * P.esw(T);
      path.push({ t, z, Tc, D, v, f, ice, liq, m: tot });
      const e0 = P.esw(C.T0), vap0 = Dv / C.Rv * (e / T - e0 / C.T0);
      if (ice > 0 && (Tc > 0 || liq > 0)) {           // wet ice surface held at 0 C
        const heat = 4 * PI * Cap * fv * (k * Tc + C.Lv * vap0);
        if (heat > 0 || liq > 0) {
          const dm = clamp(heat * dt / C.Lf, -liq, ice);
          ice -= dm; liq += dm;
          if (dm > 0) partial = true; else if (partial && Tc < 0 && f > .3) refroze = true;
          if (f < .999) liq = max(0, liq + 4 * PI * Cap * fv * vap0 * dt);
        } else ice = max(0, ice + 4 * PI * Cap * fv * Dv / C.Rv * (e / T - P.esi(C.T0) / C.T0) * dt);
        // hail wider than about 9 mm sheds its meltwater (Rasmussen and Heymsfield 1987)
        if (kind === 'hail' && D > 9e-3 && liq > 0) { shed += liq; liq = 0; }
        if (ice < 1e-3 * (ice + liq)) { liq += ice; ice = 0; }
      } else if (ice > 0) {                           // dry ice: deposition or sublimation (bulk cloud growth omitted)
        const Si = min(0, e / P.esi(T) - 1);
        ice = max(0, ice + 4 * PI * Cap * fv * P.Gi(T, p) * Si * dt);
      } else {                                        // drop: evaporation below cloud
        const r2 = rd * rd + 2 * P.G(T, p) * (rh - 1) * fv * dt;
        liq = r2 > 0 ? 4 / 3 * PI * C.rhow * pow(r2, 1.5) : 0;
      }
      z -= v * dt; t += dt;
    }
    const tot = ice + liq, f = tot > 0 ? liq / tot : 1, end = path[path.length - 1];
    let type;
    if (z > 0 || tot <= 1e-12) type = 'virga';
    else if (ice === 0) type = Ts < 0 ? 'freezing rain' : 2 * cbrt(3 * tot / (4 * PI * C.rhow)) < 5e-4 ? 'drizzle' : 'rain';
    else if (kind === 'hail') type = cbrt(6 / PI * ice / C.rhoi) >= 5e-3 ? 'hail' : 'small hail';
    else if (kind === 'graupel') type = 'graupel';
    else if (refroze) type = 'ice pellets';
    else type = f > .1 ? 'melting snow' : 'snow';
    return { path, type, zEnd: max(0, z), time: t, massLeft: tot / m, shed: shed / m, D: end.D, v: end.v };
  };

  root.Physics = P;
  if (typeof module !== 'undefined') module.exports = P;
})(globalThis);
