importScripts('ort.wasm.min.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const cache = {};

async function load(name) {
  if (cache[name]) return cache[name];
  const parts = [];
  let got = 0;
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${name}.part${i}.bin`);
    if (!res.ok) throw new Error('model ' + res.status);
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      postMessage({ type: 'load', got });
    }
  }
  const buf = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { buf.set(p, at); at += p.length; }
  postMessage({ type: 'prepare' });
  return cache[name] = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
}

// AI 모델을 받을 수 없을 때 쓰는 붓질 필터 (Kuwahara)
function paint(s, w, h) {
  const n = w * h, R = 4, L = new Float32Array(n), out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) L[i] = .3 * s[i * 4] + .59 * s[i * 4 + 1] + .11 * s[i * 4 + 2];
  const cl = (v, m) => v < 0 ? 0 : v > m ? m : v, N = (R + 1) ** 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = 1e9, A = 0, B = 0, C = 0;
    for (let z = 0; z < 4; z++) {
      let m = 0, v = 0, a = 0, b = 0, c = 0;
      for (let j = 0; j <= R; j++) for (let i = 0; i <= R; i++) {
        const t = cl(y + (z & 2 ? j : -j), h - 1) * w + cl(x + (z & 1 ? i : -i), w - 1), l = L[t];
        m += l; v += l * l; a += s[t * 4]; b += s[t * 4 + 1]; c += s[t * 4 + 2];
      }
      v = v / N - (m / N) ** 2;
      if (v < best) { best = v; A = a / N; B = b / N; C = c / N; }
    }
    const l = .3 * A + .59 * B + .11 * C, t = (y * w + x) * 4;
    const e = Math.abs(L[y * w + cl(x + 1, w - 1)] - L[y * w + cl(x - 1, w - 1)]) + Math.abs(L[cl(y + 1, h - 1) * w + x] - L[cl(y - 1, h - 1) * w + x]);
    const d = 1 - .4 * cl((e - 40) / 60, 1);
    out[t] = (l + (A - l) * 1.35 + 10) * d; out[t + 1] = (l + (B - l) * 1.35 + 8) * d; out[t + 2] = (l + (C - l) * 1.35 + 6) * d; out[t + 3] = 255;
  }
  return out;
}

onmessage = async ({ data: { model, w, h, px } }) => {
  try {
    let session;
    try { session = await load(model); }
    catch (e) {
      postMessage({ type: 'draw' });
      const out = paint(px, w, h);
      return postMessage({ type: 'done', out, lite: String(e && e.message || e) }, [out.buffer]);
    }
    postMessage({ type: 'draw' });
    const n = w * h, x = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = px[i * 4 + c] / 127.5 - 1;
    const { y } = await session.run({ x: new ort.Tensor('float32', x, [1, 3, h, w]) });
    const out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = (y.data[c * n + i] + 1) * 127.5;
      out[i * 4 + 3] = 255;
    }
    y.dispose();
    postMessage({ type: 'done', out }, [out.buffer]);
  } catch (e) {
    postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
