// 비용 정산 · 영수증을 때때 서버로 읽기 (관리자 설정 › API 관리에서 '영수증'을 켰을 때만 쓰임)
//  - receipt-reader.js 와 같은 모양 : prepare(onState) / read(file) / close()
//  - 사진은 1600px JPEG 로 줄여 Supabase 서버 함수 ttae-api 로 보냄 → 그 함수가 금고의 키로 때때를 부름. 키는 브라우저에 없음
//  - 서버가 답하지 않거나(꺼짐 · 바쁨 · 연결 안 됨) 25초 안에 못 읽으면, 이 사진은 폰 판독기로 읽고 2분 동안은 폰 판독기만 씀
//  - 사진이 깨졌거나 너무 크면(400 · 413) 폰으로 넘기지 않고 그대로 실패 → 화면은 '직접 입력' 안내
//  - 가게 이름의 또렷함(conf)은 서버 답 그대로 넘김 (아래 vendorConf)
let phonePath = './receipt-reader.js', phone = null, listener = null, downUntil = 0;
const SERVER_MS = 25000, DOWN_MS = 120000;

export function setPhone(path) { if (path) phonePath = path; }
function usePhone() {
  if (!phone) phone = import(phonePath).catch(e => { phone = null; throw e; });
  return phone;
}
export function prepare(onState) {
  if (onState) listener = onState;
  return Promise.resolve({ threads: 0, via: 'server' });
}
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 1.5e6 && /jpe?g/i.test(file.type)) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
    return b || file;
  } catch (e) { return file; }
}
async function byPhone(file) {
  const m = await usePhone();
  await m.prepare(listener || undefined);
  const r = await m.read(file);
  return r ? { ...r, via: 'phone' } : r;
}
// 때때(v1.26.12.089~)는 가게 이름에 또렷함 conf(0~1)를 함께 줌 → 폰 판독기와 같은 기준(cost.js COST_AI_VENDOR_MIN)에 그대로 씀
//  숫자가 아니면(옛 때때) null → 화면은 '때때가 읽지 못했어요.'
function vendorConf(f) {
  if (!f || !f.vendor) return f;
  const c = Number(f.vendor.conf);
  return { ...f, vendor: { ...f.vendor, conf: f.vendor.conf != null && f.vendor.conf !== '' && isFinite(c) && c >= 0 && c <= 1 ? c : null } };
}
export async function read(file) {
  const api = typeof window !== 'undefined' && window.ttaeApi;
  if (!api || Date.now() < downUntil) return byPhone(file);
  const t0 = Date.now();
  try {
    const j = await api.call('receipt/read', await shrink(file), { timeout: SERVER_MS });
    return { fields: vendorConf(j && j.fields), sec: typeof j.sec === 'number' ? j.sec : Math.round((Date.now() - t0) / 100) / 10, via: 'server' };
  } catch (e) {
    if (e && (e.status === 400 || e.status === 413)) throw new Error(e.message || '사진을 읽을 수 없어요');
    downUntil = Date.now() + DOWN_MS;
    return byPhone(file);
  }
}
export function close() {
  if (phone) phone.then(m => m.close()).catch(() => {});
}
