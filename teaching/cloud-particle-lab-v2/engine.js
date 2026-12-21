/* 3D stage on three.js: instanced lit meshes with shadows, soft cloud sprites, an orbit camera and projected labels.
 * Nothing here knows about cloud physics. One scene unit has no fixed size; each station sets its own scale. */
(function () {
  'use strict';
  const { sin, cos, PI, sqrt, hypot, max, min, abs } = Math;

  /* ---------- vectors and quaternions ---------- */
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => hypot(a[0], a[1], a[2]),
    unit: a => { const l = hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  };
  const Q = {
    axis: (a, t) => { const s = sin(t / 2), u = V.unit(a); return [u[0] * s, u[1] * s, u[2] * s, cos(t / 2)]; },
    mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
    rot: (q, v) => { const u = [q[0], q[1], q[2]], t = V.mul(V.cross(u, v), 2); return V.add(V.add(v, V.mul(t, q[3])), V.cross(u, t)); },
    fromY: d => { const u = V.unit(d); return u[1] < -.9999 ? [1, 0, 0, 0] : (() => { const c = V.cross([0, 1, 0], u), w = 1 + u[1], l = hypot(...c, w); return [c[0] / l, c[1] / l, c[2] / l, w / l]; })(); },
    random: r => { const a = r() * 2 * PI, b = r() * 2 * PI, u = r(); return [sqrt(1 - u) * sin(a), sqrt(1 - u) * cos(a), sqrt(u) * sin(b), sqrt(u) * cos(b)]; }
  };

  /* ---------- meshes: flat triangle lists [position, normal] ---------- */
  const flat = tris => {
    const o = [];
    for (const [a, b, c] of tris) { const n = V.unit(V.cross(V.sub(b, a), V.sub(c, a))); o.push(...a, ...n, ...b, ...n, ...c, ...n); }
    return o;
  };
  function ico(sub) {
    const t = (1 + sqrt(5)) / 2;
    const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.unit);
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(i => i.map(k => v[k]));
    while (sub--) f = f.flatMap(([a, b, c]) => { const m = (p, q) => V.unit(V.add(p, q)), x = m(a, b), y = m(b, c), z = m(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; });
    return f;
  }
  const smooth = f => f.flatMap(t => t.flatMap(p => [...p, ...p]));
  const bump = (p, k, s) => 1 + k * (sin(p[0] * 3.1 + s) * cos(p[1] * 4.3 + s * 2) + .6 * sin(p[2] * 6.7 + p[0] * 5 + s) + .35 * cos(p[1] * 11 + p[2] * 9 + s));
  const lumpy = (sub, k, s) => flat(ico(sub).map(t => t.map(p => V.mul(p, bump(p, k, s)))));
  function prism(pts, h) {                                   // convex outline in xz, half height h
    const o = [], n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], A = [a[0], h, a[1]], B = [b[0], h, b[1]], C = [a[0], -h, a[1]], D = [b[0], -h, b[1]];
      o.push([A, B, D], [A, D, C]);
      if (i > 0 && i < n - 1) o.push([[pts[0][0], h, pts[0][1]], B, A], [[pts[0][0], -h, pts[0][1]], C, D]);
    }
    return o;
  }
  const ring = (n, r = 1, r2 = r) => Array.from({ length: n }, (_, i) => [cos(-i / n * 2 * PI) * (i % 2 ? r2 : r), sin(-i / n * 2 * PI) * (i % 2 ? r2 : r)]);
  function dendrite() {
    const o = prism(ring(6, .2), 1);
    const bar = (x, y, ang, len, w, h) => {
      const c = cos(ang), s = sin(ang), m = (u, v) => [x + u * c - v * s, y + u * s + v * c];
      o.push(...prism([m(0, w), m(len - w, w), m(len, 0), m(len - w, -w), m(0, -w)], h));
    };
    for (let i = 0; i < 6; i++) {
      const a = i * PI / 3, c = cos(a), s = sin(a);
      bar(0, 0, a, 1, .045, 1);
      for (const [d, l] of [[.3, .2], [.46, .31], [.62, .25], [.78, .14]]) for (const g of [-1, 1]) bar(c * d, s * d, a + g * PI / 3, l, .032, .8);
    }
    return flat(o);
  }
  const MESH = {
    dot: () => smooth(ico(1)), sphere: () => smooth(ico(3)),
    grain: () => lumpy(1, .22, 1), dust: () => lumpy(2, .2, 4), rough: () => lumpy(3, .07, 2),
    cube: () => flat(prism([[.7, .7], [.7, -.7], [-.7, -.7], [-.7, .7]], .7)),
    hex: () => flat(prism(ring(6), 1)), dendrite,
    rod: () => flat(prism(ring(8), .5)), disc: () => flat(prism(ring(48), 1)),
    cone: () => flat(ring(14).flatMap((a, i, r) => { const b = r[(i + 1) % 14]; return [[[a[0], 0, a[1]], [0, 1, 0], [b[0], 0, b[1]]], [[a[0], 0, a[1]], [b[0], 0, b[1]], [0, 0, 0]]]; }))
  };

  /* ---------- three.js materials ---------- */
  const T = window.THREE;
  if (!T) throw new Error('three.js did not load');
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = c => new T.Color().setRGB(c[0], c[1], c[2], T.SRGBColorSpace);
  const IDENT = [0, 0, 0, 1];
  // Per-instance opacity and glow, added to three's own shaders
  // Water: the sky seen through a drop, upside down like a lens, from the same sky gradient
  const ENV_GLSL = `uniform vec3 uTop,uMid,uLow,uSun,uSunDir;
    vec3 skyEnv(vec3 d){ vec3 c = mix(uMid, d.y>0.?uTop:uLow, (1.-exp(-abs(d.y)*(d.y>0.?2.:4.)))*(d.y>0.?1.156:1.019));
      float s = max(dot(d,uSunDir),0.); return c + uSun*(.35*pow(s,6.)+.9*pow(s,180.)); }`;
  // Same shading as the original lab: refracted sky, Fresnel reflection and a sun glint, written as display colour
  const REFRACT = `{ vec3 nW = inverseTransformDirection(normal, viewMatrix), vW = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
      float nv = clamp(dot(nW, vW), 0., 1.), fr = .02 + .98 * pow(1. - nv, 5.), sp = pow(max(dot(reflect(-uSunDir, nW), vW), 0.), 70.);
      vec3 d = refract(-vW, nW, 1./1.33); vec3 q = normalize(nW - 2.*dot(nW,d)*d); vec3 e = refract(d, -q, 1.33);
      if (dot(e,e) < .01) e = reflect(d, -q);
      vec3 col = pow(diffuseColor.rgb, vec3(1./2.2));
      vec3 c = skyEnv(e) * col * mix(.62, 1.12, nv) + skyEnv(reflect(-vW, nW)) * fr + sp * .9 * uSun + col * .07;
      outgoingLight = pow(max(c, 0.), vec3(2.2)); }\n`;
  // Thin shells (haze, meltwater, flashes) as in the original lab: tinted, reflecting the sky, edges brighter
  const SHELL = `{ vec3 nW = inverseTransformDirection(normal, viewMatrix), vW = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
      float nv = abs(dot(nW, vW)), sp = pow(max(dot(reflect(-uSunDir, nW), vW), 0.), 70.);
      vec3 c = mix(pow(diffuseColor.rgb, vec3(1./2.2)), skyEnv(reflect(-vW, nW)), .35) + sp * uSun;
      outgoingLight = pow(max(c, 0.), vec3(2.2)); diffuseColor.a *= .22 + .78 * pow(1. - nv, 1.6); diffuseColor.a += sp * .6; }\n`;
  const extra = (m, shell, sky) => {
    m.onBeforeCompile = sh => {
      if (sky) { Object.assign(sh.uniforms, sky); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + ENV_GLSL); }
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 iExtra; varying vec2 vExtra;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvExtra = iExtra;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vExtra;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vExtra.x;')
        .replace(/#include <(opaque|output)_fragment>/, (s) => (shell ? SHELL : sky ? REFRACT : '') + s)
        // glow is added after tone mapping, so it keeps the warm yellow of the original lab
        .replace('#include <tonemapping_fragment>', '#include <tonemapping_fragment>\ngl_FragColor.rgb += vExtra.y * vec3(1., .72, .18);');
    };
    m.customProgramCacheKey = () => (shell ? 'shell' : 'extra') + (sky ? 'water' : '') + m.type + m.transparent;
    return m;
  };
  function material(kind, clear, sky) {
    const t = { transparent: clear, depthWrite: !clear, side: T.DoubleSide };
    let m;
    if (kind === 'water') m = new T.MeshPhysicalMaterial({ ...t, roughness: .04, ior: 1.33, toneMapped: false });   // shaded by REFRACT, as in the original lab
    else if (kind === 'ice') m = new T.MeshPhysicalMaterial({ ...t, roughness: .22, metalness: 0, clearcoat: .6, clearcoatRoughness: .2, sheen: .4, sheenColor: new T.Color(.8, .9, 1), envMapIntensity: 1.1 });
    else if (kind === 'flat') m = new T.MeshBasicMaterial({ ...t, toneMapped: false });
    else if (kind === 'shell') m = new T.MeshPhysicalMaterial({ transparent: true, depthWrite: false, side: T.FrontSide, roughness: .08, toneMapped: false });   // shaded by SHELL
    else m = new T.MeshStandardMaterial({ ...t, roughness: .72, metalness: 0 });
    return extra(m, kind === 'shell', kind === 'water' || kind === 'shell' ? sky : null);
  }

  /* ---------- sky: a gradient dome with a sun, also used for reflections ---------- */
  const SKY_VS = `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position = p.xyww; }`;
  const SKY_FS = `uniform vec3 uTop,uMid,uLow,uSun,uSunDir; varying vec3 vD;
    void main(){ vec3 d = normalize(vD);
      vec3 c = mix(uMid, d.y>0.?uTop:uLow, (1.-exp(-abs(d.y)*(d.y>0.?2.:4.)))*(d.y>0.?1.156:1.019));
      float s = max(dot(d,uSunDir),0.); gl_FragColor = vec4(c + uSun*(.35*pow(s,6.)+.9*pow(s,180.)), 1.); }`;
  const PUFF_VS = `attribute vec4 iP; attribute vec4 iC; attribute vec3 iN; uniform vec3 uR,uU; varying vec2 p; varying vec4 vC; varying vec3 vN, vW;
    void main(){ p = position.xy; vC = iC; vN = iN; vW = iP.xyz + (uR*position.x + uU*position.y)*iP.w; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.); }`;
  const PUFF_FS = `uniform vec3 uTop,uMid,uLow,uSun,uSunDir,uR,uU,uF,uEye; uniform float uFog; varying vec2 p; varying vec4 vC; varying vec3 vN, vW;
    float h(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
    float ns(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    void main(){ float r = length(p); if(r>1.) discard; vec2 s = vec2(vN.x*17.+vN.z*9., vN.y*13.+vN.z*31.);
      float n = .55*ns(p*2.2+s)+.3*ns(p*5.+s)+.15*ns(p*11.+s), a = smoothstep(1.,.15,r+(n-.5)*.9)*vC.a; if(a<.004) discard;
      vec3 nn = normalize(vN*1.1+(uR*p.x+uU*p.y)*.8-uF*.35); float l = .5+.5*dot(nn,uSunDir);
      vec3 c = vC.rgb*(mix(uLow,uMid,.55)*.55+uSun*.78*l*l+uTop*.16)+(n-.5)*.08;
      float f = 1.-exp(-pow(length(uEye-vW)*uFog*.6,2.)); gl_FragColor = vec4(mix(c,uMid,f),a); }`;

  class Stage {
    constructor(canvas, labels) {
      this.canvas = canvas; this.labelRoot = labels; this.pool = [];
      const R = this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.gl = R.getContext();
      R.outputColorSpace = T.SRGBColorSpace; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
      R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
      this.scene = new T.Scene(); this.camera = new T.PerspectiveCamera(40, 1, .1, 600);
      this.skyUni = { uTop: { value: new T.Vector3() }, uMid: { value: new T.Vector3() }, uLow: { value: new T.Vector3() }, uSun: { value: new T.Vector3() }, uSunDir: { value: new T.Vector3() } };
      const skyMat = () => new T.ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: this.skyUni, side: T.BackSide, depthWrite: false, toneMapped: false });
      this.dome = new T.Mesh(new T.SphereGeometry(500, 32, 16), skyMat()); this.dome.renderOrder = -10; this.dome.frustumCulled = false; this.scene.add(this.dome);
      this.envScene = new T.Scene(); this.envScene.add(new T.Mesh(new T.SphereGeometry(10, 32, 16), skyMat()));
      this.pmrem = new T.PMREMGenerator(R);
      this.hemi = new T.HemisphereLight(0xffffff, 0x444444, .9); this.scene.add(this.hemi);
      const sun = this.sun = new T.DirectionalLight(0xffffff, 2.2); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0015; sun.shadow.normalBias = .06; sun.shadow.radius = 4;
      this.scene.add(sun, sun.target);
      this.geo = {};
      for (const k in MESH) {
        const d = new Float32Array(MESH[k]()), n = d.length / 6, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { pos[i * 3 + a] = d[i * 6 + a]; nor[i * 3 + a] = d[i * 6 + 3 + a]; }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3));
        g.boundingSphere = new T.Sphere(new T.Vector3(), 1e9); this.geo[k] = g;
      }
      this.sets = new Map(); this.mats = {};
      this.buildPuffs();
      this.cam = { yaw: .6, pitch: .2, dist: 24, target: [0, 0, 0] };
      this.goal = { ...this.cam }; this.limits = [6, 60];
      this.sky({});
      this.controls();
      this.m4 = new T.Matrix4(); this.qt = new T.Quaternion(); this.v3 = new T.Vector3(); this.s3 = new T.Vector3(); this.col = new T.Color();
    }
    buildPuffs() {
      const g = new T.InstancedBufferGeometry(), quad = new T.PlaneGeometry(2, 2);
      g.index = quad.index; g.setAttribute('position', quad.getAttribute('position'));
      this.puffCap = 0; this.puffGeo = g;
      this.puffUni = { ...this.skyUni, uR: { value: new T.Vector3() }, uU: { value: new T.Vector3() }, uF: { value: new T.Vector3() }, uEye: { value: new T.Vector3() }, uFog: { value: 0 } };
      this.puffMesh = new T.Mesh(g, new T.ShaderMaterial({ vertexShader: PUFF_VS, fragmentShader: PUFF_FS, uniforms: this.puffUni, transparent: true, depthWrite: false, toneMapped: false }));
      this.puffMesh.frustumCulled = false; this.puffMesh.renderOrder = 1; this.scene.add(this.puffMesh);
    }
    sky({ top = '#3d7fc0', mid = '#cfe0ea', low = '#5f7f8c', sun = '#fff2d6', dir = [.5, .75, .45], fog = 0 }) {
      const u = this.skyUni, set = (k, c) => u[k].value.set(...c);
      set('uTop', hex(top)); set('uMid', hex(mid)); set('uLow', hex(low)); set('uSun', hex(sun)); set('uSunDir', V.unit(dir));
      this.sunDir = V.unit(dir); this.fogDensity = fog;
      this.scene.fog = fog ? new T.FogExp2(lin(hex(mid)), fog) : null;
      this.hemi.color = lin(hex(top)).lerp(new T.Color(1, 1, 1), .35); this.hemi.groundColor = lin(hex(low));
      this.sun.color = lin(hex(sun));
      if (this.envTarget) this.envTarget.dispose();
      this.envTarget = this.pmrem.fromScene(this.envScene, 0, .1, 100); this.scene.environment = this.envTarget.texture;
    }
    view(c, jump) { Object.assign(this.goal, c); if (c.limits) this.limits = c.limits; if (jump) this.cam = { ...this.goal, target: [...this.goal.target] }; }

    /* ---------- pointer, wheel and keyboard orbit ---------- */
    controls() {
      const c = this.canvas, pts = new Map(); let pinch = 0;
      const zoom = k => { this.goal.dist = min(this.limits[1], max(this.limits[0], this.goal.dist * k)); };
      const turn = (x, y) => { this.goal.yaw -= x; this.goal.pitch = min(1.45, max(this.minPitch ?? -1.2, this.goal.pitch + y)); };
      c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
      c.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId); if (!p) return;
        if (pts.size === 1) turn((e.clientX - p[0]) * .006, (e.clientY - p[1]) * .006);
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (pts.size === 2) { const [a, b] = [...pts.values()], d = hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; }
      });
      for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, e => { pts.delete(e.pointerId); pinch = 0; });
      c.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * .001)); }, { passive: false });
      c.addEventListener('keydown', e => {
        const k = { ArrowLeft: () => turn(-.1, 0), ArrowRight: () => turn(.1, 0), ArrowUp: () => turn(0, .1), ArrowDown: () => turn(0, -.1), '+': () => zoom(.9), '=': () => zoom(.9), '-': () => zoom(1.1) }[e.key];
        if (k) { e.preventDefault(); k(); }
      });
    }

    /* ---------- drawing list (same interface as before) ---------- */
    begin() { for (const s of this.sets.values()) s.rows.length = 0; this.puffs = []; this.labels = []; }
    // size: number or [x,y,z]; mat: matte | water | ice | flat | shell
    add(mesh, p, size, color, { mat = 'matte', rot = IDENT, alpha = 1, glow = 0 } = {}) {
      const s = typeof size === 'number' ? [size, size, size] : size, clear = alpha < 1 || mat === 'shell', key = mesh + '|' + mat + '|' + (clear ? 1 : 0);
      let set = this.sets.get(key);
      if (!set) {
        const mk = mat + (clear ? '+' : ''); this.mats[mk] ||= material(mat === 'matte' ? 'matte' : mat, clear, this.skyUni);
        set = { mesh, mat, clear, rows: [], cap: 0, obj: null, material: this.mats[mk] }; this.sets.set(key, set);
      }
      set.rows.push([p[0], p[1], p[2], s[0], s[1], s[2], rot[0], rot[1], rot[2], rot[3], color[0], color[1], color[2], alpha, glow]);
    }
    line(a, b, w, color, o) { const d = V.sub(b, a); this.add('rod', V.mul(V.add(a, b), .5), [w, V.len(d), w], color, { mat: 'flat', rot: Q.fromY(d), ...o }); }
    arrow(a, b, w, color, o) {
      const d = V.sub(b, a), l = V.len(d), n = V.mul(d, 1 / l), h = min(l * .4, w * 7), m = V.add(a, V.mul(n, l - h));
      this.line(a, m, w, color, o); this.add('cone', m, [w * 3, h, w * 3], color, { mat: 'flat', rot: Q.fromY(d), ...o });
    }
    puff(p, size, color, alpha, n = [0, 1, 0]) { this.puffs.push([p[0], p[1], p[2], size, color[0], color[1], color[2], alpha, n[0], n[1], n[2]]); }
    label(text, p, cls = '', go = '') { this.labels.push({ text, p, cls, go }); }

    upload(set, eye, F) {
      const n = set.rows.length;
      if (n > set.cap) {
        if (set.obj) { this.scene.remove(set.obj); set.obj.dispose(); }
        set.cap = Math.max(64, 2 ** Math.ceil(Math.log2(n)));
        const o = set.obj = new T.InstancedMesh(this.geo[set.mesh], set.material, set.cap);
        o.instanceMatrix.setUsage(T.DynamicDrawUsage);
        o.instanceColor = new T.InstancedBufferAttribute(new Float32Array(set.cap * 3), 3); o.instanceColor.setUsage(T.DynamicDrawUsage);
        o.geometry = this.geo[set.mesh].clone(); o.geometry.setAttribute('iExtra', new T.InstancedBufferAttribute(new Float32Array(set.cap * 2), 2).setUsage(T.DynamicDrawUsage));
        o.frustumCulled = false; o.renderOrder = set.clear ? 2 : 0;
        o.castShadow = !set.clear && (set.mat === 'matte' || set.mat === 'ice'); o.receiveShadow = !set.clear && set.mat !== 'flat' && set.mesh !== 'disc';   // no particle shadows on the ground
        this.scene.add(o);
      }
      if (!set.obj) return;
      if (set.clear) set.rows.sort((a, b) => ((b[0] - eye[0]) * F[0] + (b[1] - eye[1]) * F[1] + (b[2] - eye[2]) * F[2]) - ((a[0] - eye[0]) * F[0] + (a[1] - eye[1]) * F[1] + (a[2] - eye[2]) * F[2]));
      const o = set.obj, ex = o.geometry.getAttribute('iExtra');
      for (let i = 0; i < n; i++) {
        const r = set.rows[i];
        this.m4.compose(this.v3.set(r[0], r[1], r[2]), this.qt.set(r[6], r[7], r[8], r[9]), this.s3.set(r[3], r[4], r[5]));
        o.setMatrixAt(i, this.m4); o.setColorAt(i, this.col.setRGB(r[10], r[11], r[12], T.SRGBColorSpace));
        ex.array[i * 2] = r[13]; ex.array[i * 2 + 1] = r[14];
      }
      o.count = n; o.instanceMatrix.needsUpdate = true; o.instanceColor.needsUpdate = true; ex.needsUpdate = true;
    }
    size() {
      const c = this.canvas, r = min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
      if (this.w !== w || this.h !== h || this.r !== r) { this.w = w; this.h = h; this.r = r; this.renderer.setPixelRatio(r); this.renderer.setSize(w, h, false); }
    }
    project(p) {
      const v = this.v3.set(p[0], p[1], p[2]).project(this.camera), w = this.camera.matrixWorldInverse.elements;
      const z = -(w[2] * p[0] + w[6] * p[1] + w[10] * p[2] + w[14]);
      return [(.5 + .5 * v.x) * this.canvas.clientWidth, (.5 - .5 * v.y) * this.canvas.clientHeight, z];
    }
    pxPerUnit() { return this.canvas.clientHeight / (2 * this.tan * this.cam.dist); }
    end(dt) {
      const c = this.cam, g = this.goal, k = 1 - Math.exp(-dt * 9);
      c.yaw += (g.yaw - c.yaw) * k; c.pitch += (g.pitch - c.pitch) * k; c.dist += (g.dist - c.dist) * k;
      c.target = c.target.map((x, i) => x + (g.target[i] - x) * k);
      this.size();
      const asp = this.w / max(1, this.h), tan = this.tan = .36 * max(1, 1.05 / asp);   // keep the scene in frame on tall screens
      const back = [sin(c.yaw) * cos(c.pitch), sin(c.pitch), cos(c.yaw) * cos(c.pitch)];
      const eye = this.eye = V.add(c.target, V.mul(back, c.dist)), F = V.mul(back, -1), R = V.unit(V.cross(F, [0, 1, 0])), U = V.cross(R, F);
      const cam = this.camera; cam.fov = 2 * Math.atan(tan) * 180 / PI; cam.aspect = asp; cam.updateProjectionMatrix();
      cam.position.set(...eye); cam.up.set(0, 1, 0); cam.lookAt(...c.target); cam.updateMatrixWorld();
      this.dome.position.copy(cam.position);
      // Sun and its shadow box follow the view
      const S = this.sun, reach = c.dist * .9, L = this.sunDir;
      S.target.position.set(...c.target); S.position.set(c.target[0] + L[0] * reach * 2, c.target[1] + L[1] * reach * 2, c.target[2] + L[2] * reach * 2);
      const sc = S.shadow.camera; sc.left = sc.bottom = -reach; sc.right = sc.top = reach; sc.near = .1; sc.far = reach * 4; sc.updateProjectionMatrix();
      for (const set of this.sets.values()) this.upload(set, eye, F);
      // cloud puffs, back to front
      const pf = this.puffs.sort((p, q) => ((q[0] - eye[0]) * F[0] + (q[1] - eye[1]) * F[1] + (q[2] - eye[2]) * F[2]) - ((p[0] - eye[0]) * F[0] + (p[1] - eye[1]) * F[1] + (p[2] - eye[2]) * F[2]));
      if (pf.length > this.puffCap) {
        this.puffCap = Math.max(64, 2 ** Math.ceil(Math.log2(pf.length))); const G = this.puffGeo;
        for (const [nm, sz] of [['iP', 4], ['iC', 4], ['iN', 3]]) G.setAttribute(nm, new T.InstancedBufferAttribute(new Float32Array(this.puffCap * sz), sz).setUsage(T.DynamicDrawUsage));
      }
      const G = this.puffGeo;
      if (this.puffCap) {
        const A = G.getAttribute('iP').array, B = G.getAttribute('iC').array, N = G.getAttribute('iN').array;
        pf.forEach((p, i) => { A.set(p.slice(0, 4), i * 4); B.set(p.slice(4, 8), i * 4); N.set(p.slice(8, 11), i * 3); });
        for (const nm of ['iP', 'iC', 'iN']) G.getAttribute(nm).needsUpdate = true;
      }
      G.instanceCount = pf.length; this.puffMesh.visible = pf.length > 0;
      const u = this.puffUni; u.uR.value.set(...R); u.uU.value.set(...U); u.uF.value.set(...F); u.uEye.value.set(...eye); u.uFog.value = this.fogDensity;
      this.renderer.render(this.scene, cam);
      this.placeLabels();
    }
    placeLabels() {
      while (this.pool.length < this.labels.length) { const d = document.createElement('span'); this.labelRoot.append(d); this.pool.push(d); }
      this.pool.forEach((d, i) => {
        const l = this.labels[i]; if (!l) { d.hidden = true; return; }
        const [x, y, w] = this.project(l.p); d.hidden = w < .1;
        if (d.textContent !== l.text) d.textContent = l.text;
        if (d.className !== 'tag ' + l.cls) d.className = 'tag ' + l.cls;
        if (d.dataset.go !== l.go) d.dataset.go = l.go;
        d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
      });
    }
  }
  window.Stage = Stage; window.V3 = V; window.Quat = Q; window.hexColor = hex;
})();
