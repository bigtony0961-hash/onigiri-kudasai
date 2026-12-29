// 픽셀을 다루는 공통 함수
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

// 중심 (cx, cy), 한 변 S, 기울기 a 인 정사각형을 똑바로 세워 n×n 으로 잘라 낸다
function cropTurned(im, cx, cy, S, a, n) {
  const o = { w: n, h: n, d: new Float32Array(n * n * 3) }, t = [0, 0, 0], c = Math.cos(a), s = Math.sin(a);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = ((i + .5) / n - .5) * S, v = ((j + .5) / n - .5) * S;
    at(im, cx + u * c - v * s - .5, cy + u * s + v * c - .5, t);
    o.d.set(t, (j * n + i) * 3);
  }
  return o;
}
// cropTurned 로 잘랐던 조각을 부드러운 타원 모양으로 제자리에 붙인다
function pasteTurned(out, piece, cx, cy, S, a) {
  const c = Math.cos(a), s = Math.sin(a), R = S * .75, n = Math.max(8, Math.round(S)), t = [0, 0, 0];
  const small = n < piece.w ? crop(piece, 0, 0, piece.w, piece.h, n, n) : piece;
  for (let y = Math.max(0, cy - R | 0); y < Math.min(out.h, cy + R); y++) for (let x = Math.max(0, cx - R | 0); x < Math.min(out.w, cx + R); x++) {
    const dx = x + .5 - cx, dy = y + .5 - cy, u = (dx * c + dy * s) / S, v = (-dx * s + dy * c) / S;
    const e = clamp((1.12 - Math.hypot(u / .4, v / .44)) / .3, 0, 1), m = e * e * (3 - 2 * e);
    if (!m) continue;
    at(small, (u + .5) * small.w - .5, (v + .5) * small.h - .5, t);
    const k = (y * out.w + x) * 3;
    for (let q = 0; q < 3; q++) out.d[k + q] += (t[q] - out.d[k + q]) * m;
  }
}
const luma = (d, i) => .3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2];
// 결과의 넓은 영역 색을 기준 사진에 맞춘다. 선과 채색은 그대로 두고 피부색과 조명만 되돌린다
function matchColor(o, ref, amount) {
  const R = Math.round(Math.max(o.w, o.h) / 40), a = blur(ref, R), b = blur(o, R);
  for (let i = 0; i < o.d.length; i++) o.d[i] += amount * (a[i] - b[i]);
  return o;
}
// AI가 뭉갠 머리카락, 눈, 옷 주름의 가는 결을 기준 사진에서 되살린다
function restoreDetail(o, ref, amount) {
  const n = o.w * o.h, R = Math.max(1, Math.round(Math.max(o.w, o.h) / 300)), g = { w: o.w, h: o.h, d: new Float32Array(n * 3) };
  for (let i = 0; i < n * 3; i += 3) g.d[i] = luma(ref.d, i);
  const b = blur(g, R);
  for (let i = 0; i < n * 3; i += 3) { const v = clamp(g.d[i] - b[i], -28, 28) * amount; o.d[i] += v; o.d[i + 1] += v; o.d[i + 2] += v; }
  return o;
}
