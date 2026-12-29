// 2단계 변환 (1순위): ONNX Runtime 으로 AnimeGANv3 모델을 기기 안에서 실행
importScripts('ort.wasm.min.js');
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/'; // 서비스 워커가 기기에 저장해 둔다
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = 'error';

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
const sessions = {};
const session = (name, files, report) => sessions[name] ||= bytes(files, report)
  .then(b => ort.InferenceSession.create(b, { executionProviders: ['wasm'] }))
  .catch(e => { delete sessions[name]; throw e; });
const animeModel = () => session('anime', ['../models/anime.part0.bin', '../models/anime.part1.bin'], true);
const faceModel = () => session('face', ['../models/face.bin']);

// 입력과 출력 모두 [1, 세로, 가로, RGB], 값의 범위는 -1 ~ 1
async function drawWithModel(im) {
  const s = await animeModel(), x = im.d.map(v => v / 127.5 - 1);
  const y = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, im.h, im.w, 3]) }))[s.outputNames[0]].data;
  return { w: im.w, h: im.h, d: y.map(v => (v + 1) * 127.5) };
}
