// receipt/rows.py + extract.py 를 그대로 옮긴 것. 규칙을 바꿀 때는 파이썬을 먼저 바꾸고 test/compare 로 같은지 확인한다.
const FIX = { O: '0', o: '0', I: '1', l: '1', ';': ',', '，': ',' };
const fix = s => (s || '').replace(/[OoIl;，]/g, c => FIX[c]);
const AMT = /(?<![\d-])([1-9]\d{0,2}(?:[,.] ?\d{3})+|(?<![.,])(?<!\d:)[1-9]\d{2,6}(?= ?원))(?![\d-])/g;      // '000원', '.818원' 은 금액이 아니라 갈라진 조각
const WIDE = [/(?<![\d:.,/-])(\d{1,3}) ?: ?(\d{3})(?= ?[원월])/g, /(?<![\d:.,/-])(\d{1,3})[.,:] ?\| ?(\d{3})(?= ?[원월])/g];      // 쉼표를 쌍점으로 읽은 '108:000원', 갈라진 '98. | 182원'
const TOTAL = /총결제금액|결제금액|받[을은]금액|승인금액|^금액\d|신용카드|수납요금/, WEAK = /합계/;
const DATE = [/(20\d\d|(?<!\d)2\d)[-./년]\s?(\d\d?)[-./월]\s?(\d\d?)/g, /(?<!\d)(20\d\d)(\d\d)(\d\d)[-–]/g];
const APPR = [/승.?인.?번.?호[^\n]*?(?<![\d*-])(\d{8})(?![\d-])/, /\[(\d{8})\]?[ |]*K[I1lL|]?[CGc]/];
const VENDOR = /(?:판매자\s?상호|상\s?호\s?명?|매장\s?명|가맹점\s?명|업체\s?명|^상\S?(?=[:;]))[\]\s|:;.]*([^\n]*)/;
const DATE2 = [['ymd', /(?<!\d)(20\d\d)(0[1-9]|1[0-2])([0-3]\d)(?!\d)/g], ['mdy', /(?<!\d)(\d\d?)[-./](\d\d?)[-./](20\d\d)(?!\d)/g], ['md', /(?<!\d)(\d\d?)월 ?(\d\d?)일/g]];
const TIME = /(?<!\d)([01]?\d|2[0-3]):[0-5]\d|일시|일자|날짜|매출일|거래일|주문/;
const SUM = '공급가 + 부가세 = 합계로 확인', NOSUM = '합계라고 적힌 줄을 못 찾았어요';
const CARD = /카드|승인|할부|일시불|매출전표/;
const NOTAPPR = /가[맹멩]|기맹|전화|TEL|등기|접수|고객|사업자|주문|영수증번호|우편|회원|단말|일련|계좌/i;
const CHANGE = /거스름|거스른|잔돈/, GOT = /받[은을]|현금/, CUT = /할인|쿠폰|에누리/;
const UNREAD = '때때가 읽지 못했어요.', NAME_CUT = .85;      // 가게 이름 글자의 판독 확신이 이보다 낮으면 값으로 내지 않고 이 안내만 보낸다 (진수님 결정)
const NOTNAME = /영\s?수\s?증|전표|재인[쇄초]|주문|결제|사업자|대표|주\s?소|전화|고객|매출|TEL|승인|신용|카드|일시|번호|환영|감사/i;
const ADDRESS = /[가-힣](?:시|군|구|도|남|북) .*(?:로|길|동|읍|면|리)(?:\s|\d|\(|$)|(?:로|길)\s?\d+/;
const PLACEWORD = /등록|번호|주문|결제|검색|Search|메뉴|안내|완료|상세/i;

const all = (re, s) => [...s.matchAll(re)];
const digits = s => +s.replace(/\D/g, '');
const tight = s => s.replace(/[\s|:\[\]]/g, '');
const bare = s => s.replace(/\s/g, '');
const count = (s, re) => (s.match(re) || []).length;
const comma = a => String(a).replace(/\B(?=(\d{3})+$)/g, ',');
const F = (value = null, status = 'none', why = '') => ({ value, status, why });
const day = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };

export function bizOk(s) {
  if (!/^\d{10}$/.test(s || '')) return false;
  const d = [...s].map(Number), w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  return (10 - (w.reduce((a, x, i) => a + x * d[i], 0) + Math.floor(d[8] * 5 / 10)) % 10) % 10 === d[9];
}
export const amounts = t => all(AMT, WIDE.reduce((s, re) => s.replace(re, '$1,$2'), fix(t)).replace(/(\d), ?\|? ?(\d{3})/g, '$1,$2')).map(m => digits(m[1]));

export function rows(o) {
  const L = o.lines.filter(l => l.text.trim()).map(l => {
    const q = l.q, len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    return { ...l, c: [0, 1].map(k => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4), h: len(q[0], q[3]), w: len(q[0], q[1]) };
  }), out = [];
  const g = z => (z.q[1][1] + z.q[2][1] - z.q[0][1] - z.q[3][1]) / 2 / Math.max(1, z.w);
  for (const l of [...L].sort((a, b) => a.c[1] - b.c[1])) {
    let best = null;
    for (const r of out) for (const m of r) {
      const [a, b] = m.c[0] < l.c[0] ? [m, l] : [l, m], s = a.w > b.w ? g(a) : g(b);
      const d = Math.abs(b.c[1] - a.c[1] - s * (b.c[0] - a.c[0])), over = Math.min(a.q[1][0], b.q[1][0]) - Math.max(a.q[0][0], b.q[0][0]);
      if (d < .45 * Math.min(a.h, b.h) && over < .3 * Math.min(a.w, b.w) && (!best || d < best[0])) best = [d, r];
    }
    best ? best[1].push(l) : out.push([l]);
  }
  const mid = r => r.reduce((a, l) => a + l.c[1], 0) / r.length;
  return out.sort((a, b) => mid(a) - mid(b)).map(r => [...r].sort((a, b) => a.c[0] - b.c[0]));
}

function date(J, today) {
  const ds = DATE.flatMap(re => all(re, J)).map(m => day(2000 + +m[1].slice(-2), +m[2], +m[3])).filter(Boolean);
  if (!ds.length) return date2(J, today);
  let past = ds.filter(d => d <= today); if (!past.length) past = ds;
  const c = new Map(); past.forEach(d => c.set(d, (c.get(d) || 0) + 1));
  const v = [...c.keys()].reduce((a, b) => c.get(b) > c.get(a) ? b : a);          // 같은 횟수면 먼저 나온 날짜
  if (v > today) return F(v, 'check', '오늘보다 뒤 날짜예요');
  if ((Date.parse(today) - Date.parse(v)) / 864e5 > 366) return F(v, 'check', '1년이 넘은 날짜예요');
  if (c.size > 1 && c.get(v) === [...c.values()].sort((a, b) => a - b).at(-2)) return F(v, 'check', '다른 날짜도 적혀 있어요');
  return F(v, 'ok', '사진에 적힌 날짜');
}
function date2(J, today) {
  const out = [], Y = +today.slice(0, 4);
  for (const t of J.split('\n')) for (const [k, re] of DATE2) for (const m of all(re, t)) {
    const [a, b, c] = [+m[1], +m[2], +m[3]]; let d;
    if (k === 'md') { d = day(Y, a, b); if (d && d > today) d = day(Y - 1, a, b); }
    else if (k === 'mdy') d = a > 12 ? day(c, b, a) : day(c, a, b);
    else d = day(a, b, c);
    if (d && d <= today && (k !== 'md' || TIME.test(t))) out.push([TIME.test(t), d]);
  }
  if (!out.length) return F(null, 'none', '날짜를 못 찾았어요');
  return F((out.find(z => z[0]) || out[0])[1], 'check', '흔하지 않은 날짜 모양이라 확인이 필요해요');
}

function last(R) {
  const out = new Set(); let run = [];
  for (const t of [...R, '']) {
    const a = all(/\d{1,3}(?:[,.]\d{3})+|\d+(?= ?원)/g, fix(t)).map(m => digits(m[0]));
    if (new Set(a).size === 1 && /[가-힣]{2}|[A-Za-z]{3}/.test(t) && !/포인트|적립|잔액|\d[원 ]*\d+개/.test(t) && !CHANGE.test(t)) run.push(a[0]);
    else { if (run.length >= 3 && run.at(-1)) out.add(run.at(-1)); run = []; }
  }
  return out;
}
function paidBy(R, seen) {
  const num = t => all(/\d{1,3}(?:,\d{3})+|\d{2,}/g, fix(t)).map(m => digits(m[0])).filter(Boolean);
  const cut = new Set(R.filter(t => CUT.test(t)).flatMap(num)), back = new Set(R.filter(t => CHANGE.test(bare(t))).flatMap(num));
  const got = new Set(R.filter(t => GOT.test(bare(t))).flatMap(amounts)), after = new Set(), cash = new Set();
  for (const b of seen) for (const d of cut) if (b > d && seen.has(b - d)) after.add(b - d);
  for (const g of got) for (const c of back) if (g > c && seen.has(g - c)) cash.add(g);
  return [after, cash];
}
function payline(R, cash) {
  const f = re => new Set(R.filter(t => re.test(tight(t)) && !/포인트|적립|공급|부가세/.test(tight(t))).flatMap(amounts).filter(a => a && !cash.has(a)));
  return [f(/결제금액/), f(/승인금액/)];
}
/* 받을 금액이나 총합계 줄에 total 이 없고 다른 금액만 있는가 (할인 전 금액, 월별 명세서의 한 줄 금액) */
const grand = (R, total) => R.some(t => { if (!/받을금액|총합계/.test(t.replace(/[\s|:'’"\[\]]/g, ''))) return false; const a = amounts(t).filter(Boolean); return a.length > 0 && !a.includes(total); });
const agree = (lines, a) => lines.some(l => amounts(l.text).includes(a) && ((l.alt || '').match(/(?<![\d,.])\d{1,3}(?:,\d{3})+/g) || []).includes(comma(a)));
function money(R, lines) {
  const S = new Map(), strong = new Map(), seen = new Set(), add = (m, a, w) => m.set(a, (m.get(a) || 0) + w);
  for (const t of R) {
    const c = tight(t); if (c.includes('포인트') && !c.includes('사용')) continue;
    const w = TOTAL.test(c) ? 6 : WEAK.test(c) ? 4 : 1;
    for (const a of amounts(t)) { add(S, a, w); seen.add(a); add(strong, a, w > 1 ? 1 : 0); }
  }
  const sums = new Set(); for (const x of seen) for (const y of seen) if (x > y && Math.abs(y - (x + y) / 11) <= 2) sums.add(x + y);
  for (const a of S.keys()) if (sums.has(a)) add(S, a, 6);
  const [after, cash] = paidBy(R, seen);
  const pick = f => new Set(R.filter(t => f(tight(t))).flatMap(amounts));
  const paid = pick(c => /받은|현금(?!영수증)/.test(c)), other = pick(c => !/받은|현금/.test(c) && (TOTAL.test(c) || WEAK.test(c)));
  const only = new Set([...paid].filter(a => !other.has(a))); if (other.size) only.forEach(a => cash.add(a));
  const back = pick(c => CHANGE.test(c));
  for (const g of paid) for (const c of back) if (seen.has(g - c) && g > c) add(S, g - c, 6);
  cash.forEach(a => S.delete(a));
  for (const a of last(R)) if (S.has(a)) add(S, a, 4);
  for (const a of after) if (S.has(a)) add(S, a, 4);
  if (!S.size) return [F(null, 'none', '금액을 못 찾았어요'), F()];
  let total = [...S.keys()].reduce((a, b) => S.get(b) > S.get(a) || S.get(b) === S.get(a) && b > a ? b : a);
  const [pay, card] = payline(R, cash);
  if (pay.size === 1 && !pay.has(total) && !card.has(total) && S.has([...pay][0])) total = [...pay][0];
  const st = strong.get(total) || 0;
  let T = sums.has(total) ? F(total, 'ok', SUM) : st >= 2 ? F(total, 'ok', '합계·결제 줄 여러 곳에서 같은 금액')
    : st && agree(lines, total) ? F(total, 'ok', '합계 줄을 두 번 읽어 같은 금액') : F(total, 'check', st ? '한 곳에서만 읽힌 금액' : NOSUM);
  if (T.status === 'ok' && !sums.has(total) && only.has(total)) T = F(total, 'check', '받은 돈으로만 적힌 금액이에요');
  if (T.status === 'ok' && !sums.has(total) && R.some(t => CHANGE.test(bare(t))) && !cash.size) T = F(total, 'check', '거스름돈이 있는데 합계와 맞춰 보지 못했어요');
  if (T.status === 'ok' && [...pay, ...card].some(a => a !== total)) T = F(total, 'check', '결제·승인 줄에 다른 금액이 있어요');
  if (T.status === 'ok' && grand(R, total)) T = F(total, 'check', '총합계·받을 금액 줄에 다른 금액이 있어요');
  const near = Math.max(2, total * .002), kw = [];
  for (const t of R) if (/세\]?\s*[|:]/.test(t) || t.includes('부가세')) kw.push(...[...amounts(t), ...(t.match(/(?<![\d,.-])\d{2,3}(?![\d,.-])/g) || []).map(Number)].filter(a => Math.abs(a - total / 11) <= near));
  const tax = [...kw, ...[...seen].filter(a => Math.abs(a - total / 11) <= 2)][0];
  if (tax === undefined) return [T, F(null, 'none', '부가세가 안 보여요 (면세이거나 표시 없음)')];
  return [T, seen.has(total - tax) ? F(tax, 'ok', '공급가 + 부가세 = 합계로 확인') : F(tax, 'check', '공급가와 맞춰 보지 못했어요')];
}

function merge(lines) {
  const out = new Set();
  for (const l of lines) {
    const ps = ['text', 'alt'].map(k => fix(l[k]).match(/(?<!\d)(\d{1,3})-(\d{1,2})-(\d{3,5})(?!\d)/));
    if (!ps.every(Boolean)) continue;
    const [A, B, C] = [3, 2, 5].map((n, i) => ps.map(p => p[i + 1]).filter(x => x.length === n));
    for (const a of A) for (const b of B) for (const c of C) if (bizOk(a + b + c)) out.add(a + b + c);
  }
  return [...out];
}
function biz(J, lines) {
  const b = (fix(J).match(/(?<!\d)\d{3}-\d{2}-\d{5}|(?<!\d)\d{10}(?!\d)/g) || []).map(x => x.replace(/\D/g, '')), good = [...new Set(b.filter(bizOk))];
  if (good.length === 1) return F(good[0], 'ok', '검사 숫자가 맞아요');
  if (good.length) return F(good[0], 'check', '사업자번호가 여러 개예요');
  const two = merge(lines); if (two.length === 1) return F(two[0], 'check', '두 번 읽은 결과를 합친 번호예요');
  return F(null, 'none', b.length ? '검사 숫자가 맞는 사업자번호가 없어요' : '사업자번호를 못 찾았어요');
}
const APPRNAME = /승.?인.?번.?호/;
/* 승인번호가 있을 수 있는 줄만. 회원·고객 번호 줄(이름표만 있고 번호가 다음 줄에 있는 것도), 상품 코드와 가격이 있는 줄은 뺀다 */
const apprRows = R => R.map((t, i) => {
  const above = i && NOTAPPR.test(R[i - 1]) && !/\d{4}/.test(R[i - 1]) && !/[가-힣]{2}/.test(t);
  const goods = /(?<!\d)\d{8}(?!\d)/.test(t) && !t.includes('승인') && (amounts(t.replace(/\d{8}/g, ' ')).length || /(?<!\d)\d{8}\s*\|\s*\d{2,3}(?!\d)/.test(t));
  return NOTAPPR.test(t) || above || goods ? '' : t;
});
function appr(J) {
  const R = J.split('\n'), clean = apprRows(R); let m = J.match(APPR[0]); if (m) return F(m[1], 'ok', '승인번호 줄에서 읽음');
  const under = new Set(R.slice(0, -1).flatMap((t, i) => APPRNAME.test(t) && !/\d{6}/.test(t) && /^\d{8}$/.test(R[i + 1].trim()) ? [R[i + 1].trim()] : []));
  if (under.size === 1) return F([...under][0], 'check', '승인번호 이름표 아래 줄의 8자리예요');
  m = clean.join('\n').match(APPR[1]); if (m) return F(m[1], 'ok', '승인번호 줄에서 읽음');
  if (J.includes('카드')) {
    const z = new Set(clean.flatMap(t => t.split(' | ')).map(x => x.trim()).filter(x => /^\d{8}$/.test(x)));
    if (z.size === 1) return F([...z][0], 'check', '승인번호 이름표 없이 8자리만 읽혔어요');
  }
  const card = R.flatMap((t, i) => CARD.test(t) ? [i] : []), z = new Set();
  clean.forEach((t, i) => { if (card.some(c => Math.abs(i - c) <= 4)) for (const x of t.match(/(?<![\d*,.:-])\d{8}(?![\d*,.:×※-])/g) || []) if (!/^20\d\d(0[1-9]|1[0-2])[0-3]\d/.test(x)) z.add(x); });
  return z.size === 1 ? F([...z][0], 'check', '카드 결제 구역에 있는 8자리예요') : F(null, 'none', '승인번호를 못 찾았어요');
}

function name(t) {
  let best = '';
  for (let p of t.split(/[|(]/)) {
    p = p.replace(/^[^\p{L}]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '');
    const n = count(p, /[가-힣A-Za-z]/g);
    if (n >= 2 && !NOTNAME.test(p) && n > count(best, /[가-힣A-Za-z]/g)) best = p;
  }
  return [...best].slice(0, 30).join('');
}
/* 상호 후보 [이름, 이유, 또렷함]. 또렷함 = 그 이름이 나온 글줄의 가장 낮은 판독 확신, 못 찾으면 0 */
export function names(P) {
  const R = P.map(r => r.map(l => l.text).join(' | ')), out = [], ko = s => count(s, /[가-힣]/g), four = s => [...s].slice(0, 4).join('');
  const put = (n, why, r) => { const c = r.filter(l => l.text.includes(four(n)) || n.includes(four(l.text))).map(l => l.conf); out.push([n, why, c.length ? Math.min(...c) : 0]); };
  R.forEach((t, k) => { const m = t.match(VENDOR), n = m && name(m[1]); if (n) put(n, '상호 이름표 옆 글자', P[k]); });
  const i = R.findIndex(t => /(?<!\d)(\d{3}-\d{2}-\d{4}|\d{10}(?!\d))/.test(t));
  if (i >= 0) {
    const t = R[i].split(/\d{3}-\d{2}-\d{4}|\d{10}/)[0].replace(/^[^:;|]{1,5}[:;]\s*/, ''), n = name(t.replace(/\(\s*$/, ''));
    if (ko(n) >= 3 && !PLACEWORD.test(n)) put(n, '사업자번호와 같은 줄의 글자', P[i]);
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      const t = R[k], lab = t.match(/^\s*\[?([^\]|:]{1,6})[\]:]\s*/), n = ADDRESS.test(t) || lab && NOTNAME.test(lab[1]) ? '' : name(lab ? t.slice(lab[0].length) : t);
      if (ko(n) >= 3) put(n, '사업자번호 위의 글자', P[k]);
    }
  }
  if (P.length) {
    const hs = P.flat().map(l => l.h).sort((a, b) => a - b), k = hs.length >> 1, med = hs.length % 2 ? hs[k] : (hs[k - 1] + hs[k]) / 2;
    const big = P.slice(0, Math.max(3, P.length >> 2)).flatMap(r => r.map(l => [l, r])).filter(([l]) => l.h > 1.5 * med && l.conf >= .6).map(([l, r]) => [l.h, name(l.text), r]).filter(b => count(b[1], /[가-힣A-Za-z]/g) >= 3 && !PLACEWORD.test(b[1]));
    if (big.length) { const b = big.reduce((a, b) => b[0] > a[0] ? b : a); put(b[1], '맨 위의 큰 글자', b[2]); }
  }
  return out;
}

/* 같은 사진을 두 번 읽은 항목을 하나로. 합계와 부가세는 한 번에 읽은 짝을 쓴다. 두 번이 다르면 확인됨을 주지 않는다 */
export function best(a, b) {
  const rank = f => (f.total.status === 'ok') * 4 + (f.tax.value !== null) * 2 + (f.total.value !== null && f.total.why !== NOSUM), [one, two] = rank(b) > rank(a) ? [b, a] : [a, b], lv = { none: 0, check: 1, ok: 2 };
  const x = one.total, y = two.total, pick = k => { const [p, q] = lv[b[k].status] > lv[a[k].status] ? [b[k], a[k]] : [a[k], b[k]]; return p.status === 'ok' && q.status === 'ok' && p.value !== q.value ? { ...p, status: 'check', why: '두 번 읽은 값이 달라요' } : p; };
  const total = x.status === 'ok' && x.why !== SUM && y.value !== null && y.value !== x.value && y.why !== NOSUM ? F(x.value, 'check', '두 번 읽은 합계가 달라요') : x;
  return { date: pick('date'), total, tax: one.tax, biz: pick('biz'), appr: pick('appr'), vendor: pick('vendor') };
}
/* 사진 → { o: 글줄, f: 항목 }. 합계를 확인하지 못했을 때만, 글자 사이가 벌어진 글씨에 맞춰 한 번 더 읽는다 */
export async function readFields(reader, im, today, step) {
  const o = await reader.read(im, step), f = extract(o, today); if (f.total.status === 'ok') return { o, f };
  const p = await reader.read(im, step, .55, o.turned); return { o: { ...o, sec: Math.round((o.sec + p.sec) * 10) / 10, twice: true }, f: best(f, extract(p, today)) };
}
export function extract(o, today) {
  const P = rows(o), R = P.map(r => r.map(l => l.text).join(' | ')), J = R.join('\n'), [total, tax] = money(R, o.lines), c = names(P);
  return { date: date(J, today), total, tax, biz: biz(J, o.lines), appr: appr(J), vendor: c.length && c[0][2] >= NAME_CUT ? F(c[0][0], 'check', c[0][1]) : F(null, 'none', UNREAD) };
}
