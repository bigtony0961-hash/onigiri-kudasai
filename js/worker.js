// 화면이 멈추지 않도록 변환은 전부 여기서 한다
importScripts('model.js', 'image.js', 'face.js', 'fallback.js');

let queue = Promise.resolve();
onmessage = ({ data }) => { queue = queue.then(() => work(data)); };

async function work({ warm, id, px, W, H, w, h, look, body }) {
  if (warm) return Promise.all([animeModel(), faceModel()]).then(() => postMessage({ type: 'ready', threads: ort.env.wasm.numThreads }), e => postMessage({ type: 'ready', error: String(e) }));
  try {
    const t0 = performance.now(), im = { w: W, h: H, d: new Float32Array(W * H * 3) };
    for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) im.d[i * 3 + c] = px[i * 4 + c];
    let photo = im, found = [], engine = 'model', reason = '';
    try { await animeModel(); } catch (e) { engine = 'filter'; reason = String(e && e.message || e); }
    postMessage({ type: 'draw', id });

    // 1. 전처리: 얼굴 찾기
    try { found = await faces(im); } catch (e) { reason ||= 'face: ' + e; }
    postMessage({ type: 'faces', id, n: found.length });
    if (body === 'slim' && found.length) photo = slimBody(photo, found);
    if (look !== 'plain' && found.length) photo = character(photo, found, look);

    // 2. 변환: 모델이 실패하면 처음부터 필터로 다시 그린다
    let out;
    if (engine === 'model') try { out = await render(photo, found, w, h, drawWithModel); } catch (e) { engine = 'filter'; reason = String(e && e.message || e); }
    out ||= await render(photo, found, w, h, drawWithFilter, true);

    const o = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) o[i * 4 + c] = out.d[i * 3 + c];
    postMessage({ type: 'done', id, out: o, n: found.length, engine, reason, ms: Math.round(performance.now() - t0) }, [o.buffer]);
  } catch (e) { postMessage({ type: 'error', id, message: String(e && e.message || e) }); }
}

// 전체를 그린 다음, 얼굴마다 크게 잘라 따로 그려서 제자리에 붙인다
async function render(photo, found, w, h, draw, filter) {
  const small = crop(photo, 0, 0, photo.w, photo.h, w, h), detail = filter ? .4 : .85;
  const out = restoreDetail(matchColor(await draw(small), small, filter ? .3 : .85), small, detail);
  let scene = 0;
  for (let i = 0; i < small.d.length; i += 3) scene += luma(small.d, i);
  scene /= w * h;
  const k = w / photo.w, ky = h / photo.h;
  for (const f of found) {
    const { cx, cy, S, turn } = align(f), big = S * k, n = filter ? clamp(Math.round(big), 64, 512) : clamp(Math.round(big / 32) * 32, 512, 768);
    const { input, ref, gamma } = relight(cropTurned(photo, cx, cy, S, turn, n), scene);
    if (big > 460 && gamma === 1 && Math.abs(turn) < .3) continue;   // 이미 크고 또렷하게 그려진 얼굴
    pasteTurned(out, restoreDetail(matchColor(await draw(input), ref, .85), ref, detail), cx * k, cy * ky, S * k, turn);
  }
  return out;
}
