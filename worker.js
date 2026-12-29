const CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const files = {}, sessions = {};
let engine;

// GPU를 쓸 수 있으면 GPU로, 아니면 CPU 코어 여러 개로 그린다
function boot() {
  return engine ||= (async () => {
    let gpu = false;
    try { if (!self.name.includes('cpu')) {
        const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
        gpu = !!a && !(a.isFallbackAdapter || a.info?.isFallbackAdapter);
      } } catch {}
    importScripts(gpu ? CDN + 'ort.webgpu.min.js' : 'ort.wasm.min.js');
    ort.env.wasm.wasmPaths = CDN;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    ort.env.logLevel = 'error';
    return gpu ? 'webgpu' : 'wasm';
  })();
}

function model(name) {
  return files[name] ||= download(name).catch(e => { delete files[name]; throw e; });
}

async function download(name) {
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
  return buf;
}

// 모델을 읽고 작은 그림을 한 번 그려 둔다. 첫 그리기가 특히 느리기 때문이다
function load(name) {
  return sessions[name] ||= (async () => {
    const [ep, buf] = await Promise.all([boot(), model(name)]);
    postMessage({ type: 'prepare', gpu: ep === 'webgpu' });
    const s = await ort.InferenceSession.create(buf, { executionProviders: [ep] });
    if (ep === 'webgpu') (await s.run({ x: new ort.Tensor('float32', new Float32Array(3 * 448 * 352), [1, 3, 448, 352]) })).y.dispose();
    return s;
  })().catch(e => { delete sessions[name]; throw e; });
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

onmessage = async ({ data: { warm, id, model: name, w, h, px } }) => {
  if (warm) return load(warm).then(async () => postMessage({ type: 'ready', ep: await engine, threads: ort.env.wasm.numThreads }), e => postMessage({ type: 'ready', ep: 'none', message: String(e) }));
  try {
    const sketch = paint(px, w, h);
    postMessage({ type: 'preview', id, out: sketch }, [sketch.buffer]);
    let session;
    try { session = await load(name); }
    catch (e) {
      if (await engine === 'webgpu') throw e;
      postMessage({ type: 'draw' });
      const out = paint(px, w, h);
      return postMessage({ type: 'done', id, out, lite: String(e && e.message || e) }, [out.buffer]);
    }
    postMessage({ type: 'draw', gpu: await engine === 'webgpu' });
    const n = w * h, x = new Float32Array(n * 3), t = performance.now();
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = px[i * 4 + c] / 127.5 - 1;
    const { y } = await session.run({ x: new ort.Tensor('float32', x, [1, 3, h, w]) });
    const d = y.data, out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = (d[c * n + i] + 1) * 127.5;
      out[i * 4 + 3] = 255;
    }
    y.dispose();
    postMessage({ type: 'done', id, out, ms: performance.now() - t }, [out.buffer]);
  } catch (e) {
    postMessage({ type: 'error', gpu: await Promise.resolve(engine).catch(() => 0) === 'webgpu', message: String(e && e.message || e) });
  }
};
