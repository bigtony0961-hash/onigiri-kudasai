// 1단계 전처리: 얼굴 찾기, 기울기 맞춤, 역광 보정
async function faces(im) {
  const N = 640, k = N / Math.max(im.w, im.h), w = Math.round(im.w * k), h = Math.round(im.h * k), s = crop(im, 0, 0, im.w, im.h, w, h);
  const x = new Float32Array(3 * N * N);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) x[(2 - c) * N * N + j * N + i] = s.d[(j * w + i) * 3 + c];
  const r = await (await faceModel()).run({ input: new ort.Tensor('float32', x, [1, 3, N, N]) }), all = [];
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

// 얼굴 찾기 모델이 준 눈 위치 근처에서 가장 어두운 둥근 곳(눈동자)을 찾아 중심을 바로잡는다
function pupil(im, [ex, ey], u) {
  const r = u * .085, step = Math.max(1, u * .025), t = [0, 0, 0];
  let best = 1e9, X = ex, Y = ey;
  for (let dy = -u * .1; dy <= u * .12; dy += step) for (let dx = -u * .16; dx <= u * .16; dx += step) {
    let v = 0, n = 0;
    for (let y = -r; y <= r; y += r / 3) for (let x = -r; x <= r; x += r / 3) if (x * x + y * y <= r * r) { at(im, ex + dx + x, ey + dy + y, t); v += luma(t, 0); n++; }
    v = v / n + 45 * ((dx / (u * .16)) ** 2 + (dy / (u * .1)) ** 2) * .35;
    if (v < best) { best = v; X = ex + dx; Y = ey + dy; }
  }
  return [X, Y];
}

// 눈을 키우고, 코와 입은 줄이고, 턱은 갸름하게 한다. [눈 가로, 눈 세로, 코, 입, 턱]
const looks = { big: [1.42, 1.58, .94, .94, .2], char: [1.68, 1.95, .76, .8, .32] };
function character(im, fs, look) {
  const [ex, ey, no, mo, jaw] = looks[look] || looks.big;
  const o = { w: im.w, h: im.h, d: im.d.slice() }, t = [0, 0, 0];
  for (const f of fs) {
    const [a0, b0, nose, m1, m2] = f.p, u0 = Math.max(Math.hypot(b0[0] - a0[0], b0[1] - a0[1]), f.w * .42);
    const a = pupil(im, a0, u0), b = pupil(im, b0, u0), ed = Math.hypot(b[0] - a[0], b[1] - a[1]), u = Math.max(ed, f.w * .42), side = clamp(ed / (f.w * .42), .3, 1);
    const mx = (m1[0] + m2[0]) / 2, my = (m1[1] + m2[1]) / 2, s = v => 1 + (v - 1) * side;
    const spots = [[a[0], a[1], .5, .46, s(ex), s(ey)], [b[0], b[1], .5, .46, s(ex), s(ey)], [nose[0], nose[1], .43, .37, s(no), s(no)], [mx, my, .69, .37, s(mo), s(mo)]];
    const x0 = clamp(f.x - f.w | 0, 0, im.w), x1 = clamp(f.x + f.w | 0, 0, im.w), y0 = clamp(f.y - f.h | 0, 0, im.h), y1 = clamp(f.y + f.h | 0, 0, im.h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      let X = x, Y = y;
      const j = clamp((y - my + u * .34) / (u * .86), 0, 1) * clamp(1 - Math.abs(y - my - u * .3) / (u * .86), 0, 1);
      X += (X - mx) * jaw * side * j * Math.exp(-(((x - mx) / (u * 1.07)) ** 2));
      for (const [cx, cy, rx, ry, sx, sy] of spots) {
        const d = Math.hypot((X - cx) / (rx * u), (Y - cy) / (ry * u));
        if (d >= 1) continue;
        const v = Math.min(1, (1 - d) / .72), e = v * v * (3 - 2 * v);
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

// 눈 두 개를 기준으로 얼굴 중심, 크기, 기울기를 구한다
function align(f) {
  const [a, b] = f.p, ed = Math.hypot(b[0] - a[0], b[1] - a[1]), S = Math.max(3.43 * ed, 1.6 * Math.max(f.w, f.h));
  let turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (Math.abs(turn) > 1.2) turn = 0;
  const down = .14 * S - .28 * S;
  return { cx: (a[0] + b[0]) / 2 - down * Math.sin(turn), cy: (a[1] + b[1]) / 2 + down * Math.cos(turn), S, turn };
}

// 얼굴이 어두우면 AI가 눈코입을 놓친다. AI에 넣을 때만 밝히고, 결과의 피부색은 원래대로 돌린다.
// 배경보다 얼굴이 훨씬 어두운 역광 사진만 결과도 조금 밝게 남긴다
function relight(face, sceneLight) {
  const v = [], n = face.w;
  for (let y = n * .38 | 0; y < n * .8; y += 3) for (let x = n * .32 | 0; x < n * .68; x += 3) v.push(luma(face.d, (y * n + x) * 3));
  v.sort((a, b) => a - b);
  const light = clamp(v[v.length >> 1], 8, 250), goal = 145;
  if (light >= 120) return { input: face, ref: face, light, gamma: 1 };
  const gamma = clamp(Math.log(goal / 255) / Math.log(light / 255), .4, 1);
  const lit = g => ({ w: n, h: n, d: face.d.map(p => 255 * Math.pow(clamp(p, 0, 255) / 255, g)) });
  const back = clamp((sceneLight - light - 20) / 60, 0, 1);
  return { input: lit(gamma), ref: lit(1 - (1 - gamma) * .6 * back), light, gamma };
}

// 턱 아래부터 몸을 얼굴 중심선 쪽으로 모아 날씬하게 한다. 몸에서 멀어질수록 원래대로 돌아가 배경이 덜 휜다.
// 옆에 다른 사람이 있으면 그 사람을 건드리지 않게 범위를 줄인다
function slimBody(im, fs, amount = .2) {
  let cur = im;
  for (const f of fs) {
    const [a, b, , m1, m2] = f.p, mx = (m1[0] + m2[0]) / 2, my = (m1[1] + m2[1]) / 2, ex = (a[0] + b[0]) / 2;
    const tall = Math.max(f.h, f.w), near = Math.min(...fs.filter(g => g !== f).map(g => Math.abs(g.x - f.x)), Infinity);
    const cx = clamp(mx + (mx - ex) * .4, f.x - f.w * .3, f.x + f.w * .3), R = Math.min(3 * tall, near * .55);
    const left = Math.min(R, cx), right = Math.min(R, im.w - 1 - cx);   // 사진 가장자리에서는 움직임이 0이 된다
    if (R < tall * .7) continue;
    const o = { w: cur.w, h: cur.h, d: cur.d.slice() }, t = [0, 0, 0], y0 = Math.max(0, my + tall * .22 | 0);
    for (let y = y0; y < im.h; y++) {
      const k = clamp((y - y0) / (tall * .9), 0, 1), down = k * k * (3 - 2 * k) * amount;
      for (let x = Math.max(0, Math.ceil(cx - left)); x < cx + right; x++) {
        const side = x < cx ? left : right, v = clamp((side - Math.abs(x - cx)) / (side * .5), 0, 1);
        at(cur, cx + (x - cx) * (1 + down * v * v * (3 - 2 * v)), y, t);
        o.d.set(t, (y * im.w + x) * 3);
      }
    }
    cur = o;
  }
  return cur;
}
