// 2단계 변환 (2순위): 모델이 없거나 실패했을 때 쓰는 필터
// 양방향 필터로 결을 정리하고, 색 단계를 줄이고, 부드러운 윤곽선을 얹는다
function bilateral({ w, h, d }, R, range) {
  const o = new Float32Array(d.length), space = [], look = new Float32Array(766);
  for (let i = 0; i < 766; i++) look[i] = Math.exp(-((i / 3) ** 2) / (2 * range * range));
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= R * R) space.push([x, y, Math.exp(-(x * x + y * y) / (R * R))]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    let r = 0, g = 0, b = 0, t = 0;
    for (const [dx, dy, s] of space) {
      const k = (clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1)) * 3;
      const e = s * look[Math.abs(d[k] - d[i]) + Math.abs(d[k + 1] - d[i + 1]) + Math.abs(d[k + 2] - d[i + 2]) | 0];
      r += d[k] * e; g += d[k + 1] * e; b += d[k + 2] * e; t += e;
    }
    o[i] = r / t; o[i + 1] = g / t; o[i + 2] = b / t;
  }
  return { w, h, d: o };
}

function drawWithFilter(im) {
  const { w, h } = im;
  let s = { w, h, d: im.d.map(v => clamp(v, 0, 255)) };
  for (let i = 0; i < 2; i++) s = bilateral(s, 4, 22);
  // 윤곽선: 가는 흐림과 굵은 흐림의 차이 (DoG)
  const thin = blur(s, 1), wide = blur(s, 3), o = new Float32Array(s.d.length), steps = 9;
  for (let i = 0; i < o.length; i += 3) {
    const l = luma(s.d, i), q = l / 255 * steps, f = q - Math.floor(q), e = clamp((f - .35) / .3, 0, 1);
    const flat = (Math.floor(q) + e * e * (3 - 2 * e)) / steps * 255;   // 경계가 거칠지 않은 색 단계
    const line = clamp((luma(wide, i) - luma(thin, i) - 2) / 14, 0, 1) * .62;
    for (let k = 0; k < 3; k++) o[i + k] = (flat + (s.d[i + k] - l) * 1.18) * (1 - line) + [58, 44, 40][k] * line;
  }
  return { w, h, d: o };
}
