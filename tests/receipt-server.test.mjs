// 영수증 서버 판독 모듈(assets/receipt-reader/server-reader.js) 점검
// - 서버가 읽으면 그 답 · 서버가 안 되면 폰 판독기로 넘어가고 2분 동안 폰만 · 사진이 잘못됐으면 폰으로 안 넘김
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

let fail = 0;
const ok = (c, n) => { console.log(`${c ? '✓' : '✗'} ${n}`); if (!c) fail++; };
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'assets', 'receipt-reader', 'server-reader.js');

// 가짜 폰 판독기 (임시 폴더에)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-'));
const phoneFile = path.join(dir, 'phone.mjs');
fs.writeFileSync(phoneFile, `export let reads = 0, preps = 0, closes = 0;
export async function prepare() { preps++; return {}; }
export async function read() { reads++; return { fields: { date: { value: '2026-12-01', status: 'ok' } }, sec: 3 }; }
export function close() { closes++; }`);
const phone = await import(phoneFile);

globalThis.createImageBitmap = undefined;      // 줄이기 건너뜀 (원본 그대로 보냄)
let mode = 'ok', calls = 0;
globalThis.window = { ttaeApi: { call: async (route, blob, opt) => {
  calls++;
  if (route !== 'receipt/read' || !opt || opt.timeout !== 25000) throw new Error('bad call');
  if (mode === 'ok') return { fields: { total: { value: 11000, status: 'ok' } }, sec: 7.1 };
  if (mode === 'bad') throw Object.assign(new Error('사진을 열 수 없어요'), { status: 400, code: 'bad_image' });
  throw Object.assign(new Error('꺼짐'), { status: 503, code: 'api_off' });
} } };

const m = await import(src);
m.setPhone(phoneFile);
const file = { size: 100, type: 'image/jpeg' };
ok((await m.prepare()).via === 'server', 'prepare 는 바로 끝남 (폰 판독기 안 켬)');
let r = await m.read(file);
ok(r.via === 'server' && r.fields.total.value === 11000 && r.sec === 7.1 && phone.reads === 0, '서버가 읽은 답을 그대로');

mode = 'bad';
let e = null; try { await m.read(file); } catch (x) { e = x; }
ok(e && phone.reads === 0, '사진이 잘못됐으면 폰으로 넘기지 않고 실패');

mode = 'off';
r = await m.read(file);
ok(r.via === 'phone' && phone.reads === 1 && phone.preps === 1, '서버가 안 되면 이 사진은 폰 판독기로');
const before = calls;
r = await m.read(file);
ok(r.via === 'phone' && calls === before, '그 뒤 2분 동안은 서버를 부르지 않음');
m.close(); await new Promise(res => setTimeout(res, 10));
ok(phone.closes === 1, 'close 는 폰 판독기도 끔');

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n영수증 서버 판독 점검 실패 ${fail}건`);
process.exit(fail ? 1 : 0);
