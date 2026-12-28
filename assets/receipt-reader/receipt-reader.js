// 비용 정산 · 영수증 자동 읽기 연결 파일 (때때 판독기 ocr/receipt-phone CONNECT.md 방식 그대로)
//  - 사진은 이 브라우저 안에서만 읽음. 서버로 보내는 코드 없음
//  - 모델은 처음 한 번 받아 브라우저 저장소(Cache 'receipt-phone-1')에 두고 다시 씀
//  - prepare(onState) : 판독기 켜기(여러 번 불러도 한 번) / read(file) : 한 장 읽기 / close() : 메모리 돌려주기
import { loadImage } from './ocr.js';
import { rows } from './rules.js';
let w = null, ready = null, job = null, listener = () => {};

export function prepare(onState) {
  if (onState) listener = onState;
  if (ready) return ready;
  ready = new Promise((ok, no) => {
    w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const fail = text => { const e = new Error(text); if (job) { job.no(e); job = null; } else { close(); no(e); } };
    w.onmessage = ({ data: m }) => {
      if (m.type === 'ready') ok(m.info);
      else if (m.type === 'done') { if (job) job.ok({ fields: withVendorConf(m.f, m.o), sec: m.o.sec }); job = null; }
      else if (m.type === 'fail') fail(m.text);
      else { try { listener(m); } catch (e) { /* 화면 표시 오류는 무시 */ } }
    };
    w.onerror = () => { const e = new Error('이 브라우저에서는 판독기를 켤 수 없어요'); if (job) { job.no(e); job = null; } close(); no(e); };
    w.postMessage({ type: 'start', threads: 0 });          // 0 = 알아서 (교차 출처 격리가 없으면 1개)
  });
  ready.catch(() => {});
  return ready;
}

// 가게 이름의 또렷함(conf): 이름이 나온 줄에서, 이름과 겹치는 글 조각들의 읽기 점수 중 가장 낮은 값 (노트북 판독기 extract.py names() 와 같은 방식)
//  - 0~1, 이름을 못 찾았거나 줄을 못 찾으면 null. 화면은 이 값이 기준보다 낮으면 '때때가 읽지 못했어요.'로 보여 줌
export function vendorConf(f, o) {
  const n = f && f.vendor && f.vendor.value;
  if (!n || !o || !Array.isArray(o.lines)) return null;
  let P; try { P = rows(o); } catch (e) { return null; }
  const head = String(n).slice(0, 4);
  for (const r of P) {
    if (!r.map(l => l.text).join(' | ').includes(n)) continue;
    const c = r.filter(l => l.text.includes(head) || String(n).includes(l.text.slice(0, 4))).map(l => l.conf).filter(x => typeof x === 'number');
    return c.length ? Math.min(...c) : 0;
  }
  return null;
}
function withVendorConf(f, o) {
  if (f && f.vendor) f.vendor = { ...f.vendor, conf: vendorConf(f, o) };
  return f;
}

export async function read(file) {
  await prepare();
  if (job) throw new Error('앞 사진을 아직 읽고 있어요');
  const p = new Promise((ok, no) => { job = { ok, no }; });
  try {
    const im = await loadImage(file), d = new Date();
    const today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
    w.postMessage({ type: 'read', im, today }, [im.d.buffer]);
  } catch (e) { job = null; throw new Error('사진을 열 수 없어요'); }
  return p;
}

export function close() {
  if (w) w.terminate();
  w = ready = null;
  if (job) { job.no(new Error('읽기를 멈췄어요')); job = null; }
}

export function isOpen() { return !!w; }
