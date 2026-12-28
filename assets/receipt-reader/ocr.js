// receipt/ocr.py 를 그대로 옮긴 것 (OpenCV 없이). run(이름, Float32Array, 모양) → {data, dims} 만 바꿔 끼우면 어디서든 돈다.
const H = 48, NUM = /\d[,.] ?\d{3}|\d{3,} ?원|\d{3}-\d{1,2}-\d{3}/;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tick = () => new Promise(r => setTimeout(r));

// 그림은 {w, h, d: RGBA}. 크기 바꾸기는 cv2 INTER_LINEAR 와 같은 방식(픽셀 가운데 기준), 바로 텐서로 쓴다.
function toTensor(im, w, h, out, at, planeW, scale) {
  const { w: W, h: Hh, d } = im, plane = planeW * h, xs = new Int32Array(w * 2), fx = new Float32Array(w);
  for (let x = 0; x < w; x++) { const s = (x + .5) * W / w - .5, a = Math.floor(s); fx[x] = a < 0 || a >= W - 1 ? 0 : s - a; xs[2 * x] = Math.min(W - 1, Math.max(0, a)) * 4; xs[2 * x + 1] = Math.min(W - 1, Math.max(0, a + 1)) * 4; }
  for (let y = 0; y < h; y++) {
    const s = (y + .5) * Hh / h - .5, a = Math.floor(s), fy = a < 0 || a >= Hh - 1 ? 0 : s - a, r0 = Math.min(Hh - 1, Math.max(0, a)) * W * 4, r1 = Math.min(Hh - 1, Math.max(0, a + 1)) * W * 4;
    for (let x = 0; x < w; x++) {
      const p = xs[2 * x], q = xs[2 * x + 1], f = fx[x], o = at + y * planeW + x;
      for (let c = 0; c < 3; c++) {                         // 파이썬 쪽이 BGR 이라 파랑부터 넣는다
        const k = 2 - c, t = d[r0 + p + k] * (1 - f) + d[r0 + q + k] * f, b = d[r1 + p + k] * (1 - f) + d[r1 + q + k] * f;
        out[o + c * plane] = (Math.round(t * (1 - fy) + b * fy) / 255 - scale[c][0]) / scale[c][1];
      }
    }
  }
}
const DET = [[.485, .229], [.456, .224], [.406, .225]], REC = [[.5, .5], [.5, .5], [.5, .5]];

function warp(im, q) {
  const w = Math.floor(Math.max(dist(q[0], q[1]), dist(q[3], q[2]), 2)), h = Math.floor(Math.max(dist(q[0], q[3]), dist(q[1], q[2]), 2)), d = new Uint8ClampedArray(w * h * 4), s = im.d, W = im.w, Y = im.h;
  const ux = (q[1][0] - q[0][0]) / w, uy = (q[1][1] - q[0][1]) / w, vx = (q[3][0] - q[0][0]) / h, vy = (q[3][1] - q[0][1]) / h;
  const cx = v => v < 0 ? 0 : v >= W ? W - 1 : v, cy = v => v < 0 ? 0 : v >= Y ? Y - 1 : v;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const X = q[0][0] + x * ux + y * vx, Z = q[0][1] + x * uy + y * vy, a = Math.floor(X), b = Math.floor(Z), f = X - a, g = Z - b;
    const i = (cy(b) * W + cx(a)) * 4, j = (cy(b) * W + cx(a + 1)) * 4, k = (cy(b + 1) * W + cx(a)) * 4, l = (cy(b + 1) * W + cx(a + 1)) * 4;
    for (let c = 0; c < 3; c++) d[o + c] = (s[i + c] * (1 - f) + s[j + c] * f) * (1 - g) + (s[k + c] * (1 - f) + s[l + c] * f) * g;
    d[o + 3] = 255;
  }
  return { w, h, d };
}
export function turn(im, t) {                                 // 시계 방향 90도씩 t 번
  t = ((t % 4) + 4) % 4; if (!t) return im;
  const { w, h } = im, s = new Uint32Array(im.d.buffer, im.d.byteOffset, w * h), W = t % 2 ? h : w, Y = t % 2 ? w : h, o = new Uint32Array(W * Y);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[t === 1 ? x * W + h - 1 - y : t === 2 ? (h - 1 - y) * W + w - 1 - x : (w - 1 - x) * W + y] = s[y * w + x];
  return { w: W, h: Y, d: new Uint8ClampedArray(o.buffer) };
}

function hull(P) {                                             // 볼록 껍질
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P;
  const X = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = Q => { const s = []; for (const p of Q) { while (s.length > 1 && X(s.at(-2), s.at(-1), p) <= 0) s.pop(); s.push(p); } s.pop(); return s; };
  return [...half(P), ...half([...P].reverse())];
}
// 글자 자리 지도 → 네모들
export function boxesFrom(p, nw, nh, w, h) {
  const seen = new Uint8Array(nw * nh), stack = new Int32Array(nw * nh), out = [];
  for (let i0 = 0; i0 < p.length; i0++) {
    if (seen[i0] || !(p[i0] > .3)) continue;
    let n = 0, top = 1, sum = 0; const L = new Map(), put = i => { const y = i / nw | 0, x = i - y * nw, r = L.get(y); r ? (x < r[0] && (r[0] = x), x > r[1] && (r[1] = x)) : L.set(y, [x, x]); };
    stack[0] = i0; seen[i0] = 1;
    while (top) {
      const i = stack[--top], x = i % nw, y = i / nw | 0; n++; sum += p[i]; put(i);
      for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const X = x + dx, Y = y + dy, j = Y * nw + X; if (X >= 0 && Y >= 0 && X < nw && Y < nh && !seen[j] && p[j] > .3) { seen[j] = 1; stack[top++] = j; } }
    }
    if (n < 6 || sum / n < .55) continue;
    const Q = hull([...L].flatMap(([y, [a, b]]) => a === b ? [[a, y]] : [[a, y], [b, y]])); let m = null;
    for (let i = 0; i < Q.length; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length], l = dist(a, b); if (!l) continue;
      const c = (b[0] - a[0]) / l, s = (b[1] - a[1]) / l; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const [x, y] of Q) { const u = x * c + y * s, v = y * c - x * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const A = (u1 - u0) * (v1 - v0); if (!m || A < m.A) m = { A, c, s, u0, u1, v0, v1 };
    }
    const bw = m ? m.u1 - m.u0 : 0, bh = m ? m.v1 - m.v0 : 0; if (Math.min(bw, bh) < 3) continue;
    const d = bw * bh * 1.5 / (2 * (bw + bh)), pt = (u, v) => [(u * m.c - v * m.s) * w / nw, (u * m.s + v * m.c) * h / nh];
    const q = [pt(m.u0 - d, m.v0 - d), pt(m.u1 + d, m.v0 - d), pt(m.u1 + d, m.v1 + d), pt(m.u0 - d, m.v1 + d)].sort((a, b) => a[0] - b[0]);
    const l = q.slice(0, 2).sort((a, b) => a[1] - b[1]), r = q.slice(2).sort((a, b) => a[1] - b[1]);
    out.push([l[0], r[0], r[1], l[1]]);
  }
  return out;
}

export class Reader {
  constructor({ run, chars, chars2, side = 1600, minW = 320 }) { Object.assign(this, { run, chars, chars2, side, minW }); }
  /* narrow < 1: 가로를 좁힌 사진에서 자리를 찾는다. 글자 사이가 벌어진 단말기 글씨가 조각나지 않는다 */
  async boxes(im, narrow = 1) {
    const W = Math.round(im.w * narrow), r = Math.min(this.side / Math.max(im.h, W), 1.6), [nh, nw] = [im.h, W].map(v => Math.max(32, Math.round(v * r / 32) * 32)), x = new Float32Array(3 * nh * nw);
    toTensor(im, nw, nh, x, 0, nw, DET);
    return boxesFrom((await this.run('det', x, [1, 3, nh, nw])).data, nw, nh, im.w, im.h);
  }
  async texts(crops, second = false, step = () => {}, slim = 1) {
    const chars = second ? this.chars2 : this.chars, res = Array(crops.length), order = crops.map((_, i) => i).sort((a, b) => crops[a].w / crops[a].h - crops[b].w / crops[b].h);
    for (let b = 0; b < order.length; b += 8) {
      const idx = order.slice(b, b + 8), ws = idx.map(i => Math.max(1, Math.ceil(H * crops[i].w * slim / crops[i].h))), W = Math.max(this.minW, ...ws), x = new Float32Array(idx.length * 3 * H * W);
      idx.forEach((i, k) => toTensor(crops[i], ws[k], H, x, k * 3 * H * W, W, REC));
      const { data, dims: [, T, C] } = await this.run(second ? 'rec_num' : 'rec_ko', x, [idx.length, 3, H, W]);
      idx.forEach((i, k) => {
        let t = '', s = 0, n = 0, prev = 0;
        for (let j = 0; j < T; j++) {
          const o = (k * T + j) * C; let m = 0; for (let c = 1; c < C; c++) if (data[o + c] > data[o + m]) m = c;
          if (m && m !== prev) { t += m <= chars.length ? chars[m - 1] : ' '; s += data[o + m]; n++; }
          prev = m;
        }
        res[i] = [t, n ? s / n : 0];
      });
      step(Math.min(1, (b + 8) / order.length)); await tick();
    }
    return res;
  }
  async upright(im, qs) {
    const size = q => [dist(q[0], q[1]), dist(q[0], q[3])], long = qs.filter(q => Math.max(...size(q)) > 3 * Math.min(...size(q)));
    if (long.length < 4) return [im, qs, 0];
    const tall = q => size(q)[1] > size(q)[0], side = long.filter(tall).length > long.length / 2;
    const crops = long.filter(q => tall(q) === side).sort((a, b) => Math.max(...size(b)) - Math.max(...size(a))).slice(0, 8).map(q => warp(im, q));
    const score = {}; for (const t of side ? [1, 3] : [0, 2]) { const r = await this.texts(crops.map(c => turn(c, t))); score[t] = r.reduce((a, z) => a + z[1], 0) / r.length + (t ? 0 : .05); }
    const best = +Object.keys(score).reduce((a, b) => score[b] > score[a] ? b : a);
    if (!best) return [im, qs, 0];
    im = turn(im, best); return [im, await this.boxes(im), best * 90];
  }
  /* turned: 앞서 읽어 방향을 아는 사진이면 그 각도 */
  async read(im, step = () => {}, narrow = 1, turned) {
    const t0 = performance.now(); step('글자 자리를 찾고 있어요', .1);
    if (turned) im = turn(im, turned / 90);
    let qs = await this.boxes(im, narrow); if (turned === undefined) { step('방향을 보고 있어요', .3); [im, qs, turned] = await this.upright(im, qs); }
    const slim = narrow < 1 ? .75 : 1, crops = qs.map(q => warp(im, q)), res = await this.texts(crops, false, f => step('글자를 읽고 있어요', .4 + f * .45), slim);      // 넓은 글씨는 읽을 때도 조금 좁혀야 쉼표를 쌍점으로 잘못 읽지 않는다
    const lines = qs.map((q, i) => ({ q, text: res[i][0], conf: Math.round(res[i][1] * 1e3) / 1e3 })), again = lines.flatMap((l, i) => NUM.test(l.text) ? [i] : []);
    step('숫자를 한 번 더 읽고 있어요', .9); (await this.texts(again.map(i => crops[i]), true, undefined, slim)).forEach((r, k) => { lines[again[k]].alt = r[0]; });
    return { lines, turned, size: [im.h, im.w], sec: Math.round((performance.now() - t0) / 100) / 10 };
  }
}

// 사진 파일 → {w,h,d}. 폰 회전 정보는 브라우저가 적용하고, 긴 변은 2400 까지만 쓴다. 사진은 이 기기 밖으로 나가지 않는다.
export async function loadImage(file) {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), r = Math.min(1, 2400 / Math.max(b.width, b.height)), w = Math.round(b.width * r), h = Math.round(b.height * r), c = document.createElement('canvas');
  c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(b, 0, 0, w, h); b.close();
  const d = g.getImageData(0, 0, w, h).data; c.width = c.height = 0; return { w, h, d };
}
