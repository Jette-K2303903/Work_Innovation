// 판독기 파일 미리 받기(assets/receipt-reader/receipt-reader.js warm) 점검: 가짜 브라우저 저장소 · 가짜 내려받기로
// - 모델은 worker.js 가 찾는 것과 같은 주소 · 같은 저장소 이름으로 들어가는지, 두 번째에는 다시 안 받는지, 옛 저장소는 지우는지
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'receipt-reader');
const dir = mkdtempSync(join(tmpdir(), 'rr-'));
for (const f of ['receipt-reader.js', 'ocr.js', 'rules.js']) copyFileSync(join(SRC, f), join(dir, f));
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
const store = new Map([['receipt-phone-0', new Map()]]), got = [];
globalThis.caches = {
  keys: async () => [...store.keys()],
  delete: async k => store.delete(k),
  open: async k => { if (!store.has(k)) store.set(k, new Map()); const m = store.get(k); return { match: async u => m.get(u), put: async (u, r) => { m.set(u, r); } }; },
};
globalThis.fetch = async (u, o) => { got.push([u, o && o.priority]); return { ok: true, arrayBuffer: async () => new ArrayBuffer(1), blob: async () => new Blob(["x"]) }; };
const m = await import(pathToFileURL(join(dir, 'receipt-reader.js')).href);
let bad = 0; const ok = (c, n) => { if (!c) bad++; console.log(`${c ? '✓' : '✗'} ${n}`); };
const KEEP = (readFileSync(join(SRC, 'worker.js'), 'utf8').match(/const KEEP = '([^']+)'/) || [])[1];
const r1 = await m.warm();
const keys = [...(store.get(KEEP) || new Map()).keys()];
const workerUrl = pathToFileURL(join(dir, 'worker.js')).href;
ok(KEEP && store.has(KEEP), `worker.js 와 같은 저장소 이름 (${KEEP})`);
ok(r1.ok && r1.got === 4 && keys.length === 4, '모델 4개를 저장소에 넣음');
ok(['det', 'rec_ko', 'rec_num'].every(k => keys.includes(new URL(`./models/${k}.onnx`, workerUrl).href)) && keys.includes(new URL('./models/chars.json', workerUrl).href), 'worker 가 찾는 주소와 같음');
ok(!store.has('receipt-phone-0'), '옛 이름 저장소는 지움');
ok(got.every(g => g[1] === 'low'), '내려받기는 낮은 우선순위');
ok(got.some(g => g[0].endsWith('vendor/ort-wasm-simd-threaded.wasm')) && got.some(g => g[0].endsWith('worker.js')), '실행기 · 코드 파일도 미리 받음');
got.length = 0;
const r2 = await m.warm();
ok(r2.ok && r2.got === 0 && !got.some(g => /models\//.test(g[0])), '두 번째에는 모델을 다시 받지 않음');
globalThis.fetch = async () => ({ ok: false, status: 404 });
store.clear();
let threw = false; try { await m.warm(); } catch (e) { threw = true; }
ok(threw, '파일이 없으면(404) 실패로 알림 → 다음에 다시');
console.log(`\n미리 받기 점검 실패 ${bad}건`);
process.exit(bad ? 1 : 0);
