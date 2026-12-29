importScripts('ort.wasm.min.js');
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = 'error';

let ready;
async function bytes(names, report) {
  const parts = [];
  let got = 0;
  for (const n of names) {
    const r = await fetch(n);
    if (!r.ok) throw new Error(n + ' ' + r.status);
    const rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (report) postMessage({ type: 'load', got }); }
  }
  const b = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { b.set(p, at); at += p.length; }
  return b;
}
function load() {
  return ready ||= (async () => {
    const o = { executionProviders: ['wasm'] };
    const anime = await ort.InferenceSession.create(await bytes(['anime.part0.bin', 'anime.part1.bin'], true), o);
    const face = await ort.InferenceSession.create(await bytes(['face.bin']), o);
    return { anime, face };
  })().catch(e => { ready = null; throw e; });
}

// 그림은 {w, h, d: Float32Array(RGB, 0~255)} 로 다룬다
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function at(im, x, y, out) {
  x = clamp(x, 0, im.w - 1); y = clamp(y, 0, im.h - 1);
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, im.w - 1), y1 = Math.min(y0 + 1, im.h - 1), fx = x - x0, fy = y - y0;
  const a = (y0 * im.w + x0) * 3, b = (y0 * im.w + x1) * 3, c = (y1 * im.w + x0) * 3, e = (y1 * im.w + x1) * 3, d = im.d;
  for (let k = 0; k < 3; k++) out[k] = (d[a + k] * (1 - fx) + d[b + k] * fx) * (1 - fy) + (d[c + k] * (1 - fx) + d[e + k] * fx) * fy;
}
// 사각형 (x, y, sw, sh) 를 w×h 로 줄이거나 늘린다
function crop(im, x, y, sw, sh, w, h) {
  const o = { w, h, d: new Float32Array(w * h * 3) }, n = clamp(Math.ceil(sw / w), 1, 4), t = [0, 0, 0];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let r = 0, g = 0, b = 0;
    for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) {
      at(im, x + (i + (p + .5) / n) * sw / w - .5, y + (j + (q + .5) / n) * sh / h - .5, t);
      r += t[0]; g += t[1]; b += t[2];
    }
    const k = (j * w + i) * 3;
    o.d[k] = r / (n * n); o.d[k + 1] = g / (n * n); o.d[k + 2] = b / (n * n);
  }
  return o;
}
function blur({ w, h, d }, R) {
  const pass = (a, n, m, sx, sy) => {
    const o = new Float32Array(a.length), q = 2 * R + 1;
    for (let y = 0; y < m; y++) for (let k = 0; k < 3; k++) {
      const p = i => a[(y * sy + clamp(i, 0, n - 1) * sx) * 3 + k];
      let t = 0;
      for (let i = -R; i <= R; i++) t += p(i);
      for (let x = 0; x < n; x++) { o[(y * sy + x * sx) * 3 + k] = t / q; t += p(x + R + 1) - p(x - R); }
    }
    return o;
  };
  return pass(pass(d, w, h, 1, w), h, w, w, 1);
}

async function draw(im) {
  const x = im.d.map(v => v / 127.5 - 1), s = (await load()).anime;
  const y = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, im.h, im.w, 3]) }))[s.outputNames[0]].data;
  const o = { w: im.w, h: im.h, d: y.map(v => (v + 1) * 127.5) };
  // 모델이 색을 주황빛으로 바꾸므로 넓은 영역의 색은 원본에 맞춘다
  const R = Math.round(Math.max(im.w, im.h) / 40), a = blur(im, R), b = blur(o, R);
  for (let i = 0; i < y.length; i++) o.d[i] += .85 * (a[i] - b[i]);
  return o;
}

async function faces(im) {
  const N = 640, k = N / Math.max(im.w, im.h), w = Math.round(im.w * k), h = Math.round(im.h * k), s = crop(im, 0, 0, im.w, im.h, w, h);
  const x = new Float32Array(3 * N * N);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) x[(2 - c) * N * N + j * N + i] = s.d[(j * w + i) * 3 + c];
  const r = await (await load()).face.run({ input: new ort.Tensor('float32', x, [1, 3, N, N]) }), all = [];
  for (const st of [8, 16, 32]) {
    const n = N / st, c = r['cls_' + st].data, o = r['obj_' + st].data, b = r['bbox_' + st].data, p = r['kps_' + st].data;
    for (let i = 0; i < n * n; i++) {
      const score = Math.sqrt(clamp(c[i], 0, 1) * clamp(o[i], 0, 1));
      if (score < .7) continue;
      const cx = i % n, cy = i / n | 0, fw = Math.exp(b[i * 4 + 2]) * st / k, fh = Math.exp(b[i * 4 + 3]) * st / k;
      all.push({ score, x: (cx + b[i * 4]) * st / k, y: (cy + b[i * 4 + 1]) * st / k, w: fw, h: fh, p: Array.from({ length: 5 }, (_, q) => [(cx + p[i * 10 + q * 2]) * st / k, (cy + p[i * 10 + q * 2 + 1]) * st / k]) });
    }
  }
  const keep = [];
  for (const f of all.sort((a, b) => b.score - a.score)) if (!keep.some(g => Math.hypot(f.x - g.x, f.y - g.y) < Math.max(f.w, g.w) * .5)) keep.push(f);
  return keep.sort((a, b) => b.w - a.w).filter(f => f.w > Math.max(im.w, im.h) * .035).slice(0, 5);
}

// 큰 눈, 작은 코와 입, 갸름한 턱
function character(im, fs) {
  const o = { w: im.w, h: im.h, d: im.d.slice() }, t = [0, 0, 0];
  for (const f of fs) {
    const [a, b, nose, m1, m2] = f.p, ed = Math.hypot(b[0] - a[0], b[1] - a[1]), u = Math.max(ed, f.w * .42), side = clamp(ed / (f.w * .42), .3, 1);
    const mx = (m1[0] + m2[0]) / 2, my = (m1[1] + m2[1]) / 2, s = v => 1 + (v - 1) * side;
    const spots = [[a[0], a[1], .5, .43, s(1.62), s(1.8)], [b[0], b[1], .5, .43, s(1.62), s(1.8)], [nose[0], nose[1], .43, .37, s(.72), s(.72)], [mx, my, .69, .37, s(.76), s(.76)]];
    const x0 = clamp(f.x - f.w | 0, 0, im.w), x1 = clamp(f.x + f.w | 0, 0, im.w), y0 = clamp(f.y - f.h | 0, 0, im.h), y1 = clamp(f.y + f.h | 0, 0, im.h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      let X = x, Y = y;
      const j = clamp((y - my + u * .34) / (u * .86), 0, 1) * clamp(1 - Math.abs(y - my - u * .3) / (u * .86), 0, 1);
      X += (X - mx) * .2 * side * j * Math.exp(-(((x - mx) / (u * 1.07)) ** 2));
      for (const [cx, cy, rx, ry, sx, sy] of spots) {
        const d = Math.hypot((X - cx) / (rx * u), (Y - cy) / (ry * u));
        if (d >= 1) continue;
        const v = 1 - d, e = v * v * (3 - 2 * v);
        X = cx + (X - cx) * (1 + (1 / sx - 1) * e); Y = cy + (Y - cy) * (1 + (1 / sy - 1) * e);
      }
      if (X === x && Y === y) continue;
      at(im, X, Y, t);
      const k = (y * im.w + x) * 3;
      o.d[k] = t[0]; o.d[k + 1] = t[1]; o.d[k + 2] = t[2];
    }
  }
  return o;
}

let queue = Promise.resolve();
onmessage = ({ data }) => { queue = queue.then(() => work(data)); };
async function work({ warm, id, px, W, H, w, h, char }) {
  try {
    if (warm) { await load(); return postMessage({ type: 'ready', threads: ort.env.wasm.numThreads }); }
    const t0 = performance.now();
    await load();
    postMessage({ type: 'draw', id });
    let im = { w: W, h: H, d: new Float32Array(W * H * 3) };
    for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) im.d[i * 3 + c] = px[i * 4 + c];
    const fs = await faces(im);
    postMessage({ type: 'faces', id, n: fs.length });
    if (char && fs.length) im = character(im, fs);
    const out = await draw(crop(im, 0, 0, W, H, w, h)), kx = w / W, ky = h / H;
    for (const f of fs) {
      const [a, b] = f.p, ed = Math.hypot(b[0] - a[0], b[1] - a[1]), S = Math.max(3.43 * ed, 1.6 * Math.max(f.w, f.h));
      const X = (a[0] + b[0]) / 2 - S / 2, Y = (a[1] + b[1]) / 2 + .14 * S - S / 2 - .28 * S, n = 512, r = await draw(crop(im, X, Y, S, S, n, n));
      const s = S * kx, small = crop(r, 0, 0, n, n, Math.max(8, Math.round(s)), Math.max(8, Math.round(s))), ox = X * kx, oy = Y * ky, t = [0, 0, 0];
      for (let y = Math.max(0, Math.ceil(oy)); y < Math.min(h, oy + s); y++) for (let x = Math.max(0, Math.ceil(ox)); x < Math.min(w, ox + s); x++) {
        const v = clamp((1.12 - Math.hypot(((x - ox) / s - .5) / .4, ((y - oy) / s - .5) / .44)) / .3, 0, 1), m = v * v * (3 - 2 * v);
        if (!m) continue;
        at(small, (x - ox) * small.w / s, (y - oy) * small.h / s, t);
        const k = (y * w + x) * 3;
        for (let c = 0; c < 3; c++) out.d[k + c] += (t[c] - out.d[k + c]) * m;
      }
    }
    const o = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) o[i * 4 + c] = out.d[i * 3 + c];
    postMessage({ type: 'done', id, out: o, n: fs.length, ms: Math.round(performance.now() - t0) }, [o.buffer]);
  } catch (e) { postMessage({ type: 'error', id, warm, message: String(e && e.message || e) }); }
}
