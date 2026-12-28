// 읽는 일은 모두 여기서(화면이 멈추지 않게). 모델은 이 주소에서 한 번 받아 폰에 저장해 두고 다시 쓴다.
import * as ort from './vendor/ort.wasm.min.mjs';
import { Reader } from './ocr.js';
import { readFields } from './rules.js';
const KEEP = 'receipt-phone-1', MODELS = ['det', 'rec_ko', 'rec_num'], say = (type, v) => postMessage({ type, ...v });
let reader, info = { threads: 1, down: 0, load: 0 };
async function get(u, step) {
  const c = self.caches ? await caches.open(KEEP).catch(() => null) : null, hit = await c?.match(u); if (hit) return hit.arrayBuffer();
  const r = await fetch(u); if (!r.ok) throw new Error('판독기를 받지 못했어요');
  const parts = [], rd = r.body.getReader(); for (let x; !(x = await rd.read()).done;) { parts.push(x.value); info.down += x.value.length; step(); }
  const b = new Blob(parts); await c?.put(u, new Response(b)).catch(() => {}); return b.arrayBuffer();
}
async function start(want) {
  const t = performance.now();
  info.threads = ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(want || 4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.logLevel = 'error'; ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
  const S = {}; for (const k of MODELS) { const b = await get(`./models/${k}.onnx`, () => say('down', { mb: info.down / 1e6 })); S[k] = await ort.InferenceSession.create(new Uint8Array(b), { executionProviders: ['wasm'], enableCpuMemArena: false, logSeverityLevel: 3 }); }
  const [chars, chars2] = JSON.parse(new TextDecoder().decode(await get('./models/chars.json', () => {})));
  const run = async (k, x, dims) => { const s = S[k], i = new ort.Tensor('float32', x, dims), o = (await s.run({ [s.inputNames[0]]: i }))[s.outputNames[0]], r = { data: o.data, dims: o.dims }; i.dispose?.(); return r; };
  reader = new Reader({ run, chars, chars2 }); info.load = (performance.now() - t) / 1000; say('ready', { info });
}
onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'start') return await start(m.threads);
    if (m.side) reader.side = m.side;
    const { o, f } = await readFields(reader, m.im, m.today, (text, part) => say('step', { text, part })); say('done', { o, f, info });
  } catch (e) { say('fail', { text: e.message || '읽지 못했어요' }); }
};
