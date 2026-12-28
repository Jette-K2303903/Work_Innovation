// 영수증 사진 기한 있는 링크 점검 (비용 정산 › 목록 · 크게 보기 · 엑셀)
// - 영수증 사진 저장소(expense-receipts)를 비공개로 바꿔도 화면 · 엑셀이 되도록
//   저장된 공개 주소 대신 로그인 상태로 만든 기한 있는 링크 · 저장소 바로 받기를 쓰는지 확인
// - 링크를 못 만들면(지금 공개 저장소 · 통신 오류) 저장된 주소를 그대로 쓰는지 확인
const { openSite } = require('./load-site.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, name) => { console.log(`${cond ? '✓' : '✗'} ${name}`); if (!cond) fail++; };

(async () => {
  const { dom, errs } = openSite();
  const w = dom.window;
  await wait(1500);
  w.eval(`(() => {
    const PUB = 'https://example.invalid/storage/v1/object/public/expense-receipts/';
    const row = (id, n) => ({ id, receipt_date: '2026-12-2' + n, vendor: '예시가게' + n, total: 11000, memo: '', tax_free: false, excluded: false,
      card_id: 'k1', card_label: '법인카드 1234', account_name: '소모품비', created_at: '2026-12-28T00:00:00Z', updated_at: '2026-12-28T00:00:00Z', deleted_at: null, budget_off: false,
      photos: [{ path: id + '/a.jpg', thumb_path: id + '/a_t.jpg', url: PUB + id + '/a.jpg', thumb_url: PUB + id + '/a_t.jpg', name: '' }] });
    const rows = [row('rc1', 1), row('rc2', 2)];
    const chain = (data) => { const c = { select: () => c, order: () => c, limit: () => Promise.resolve({ data, error: null }), lt: () => c, eq: () => c, in: () => c, then: (f, g) => Promise.resolve({ data, error: null }).then(f, g) }; return c; };
    const f = supabaseClient.from.bind(supabaseClient);
    supabaseClient.from = t => t === 'expense_receipts' ? chain(rows) : f(t);
    window.__st = { mode: 'ok', signCalls: [], downloads: [] };
    const sf = supabaseClient.storage.from.bind(supabaseClient.storage);
    supabaseClient.storage.from = b => {
      if (b !== 'expense-receipts') return sf(b);
      return { ...sf(b),
        createSignedUrls: async (paths, sec) => {
          __st.signCalls.push({ paths: paths.slice(), sec });
          if (__st.mode === 'fail') return { data: null, error: { message: 'Bucket not found' } };
          return { data: paths.map(p => ({ path: p, signedUrl: 'https://example.invalid/sign/' + p + '?token=t' + sec, error: null })), error: null };
        },
        download: async (p) => { __st.downloads.push(p); return { data: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }, error: null }; } };
    };
  })()`);
  w.eval(`isLoggedIn=true; currentRole='office'; officeDisplayMode='mobile'; applyRoleState(); renderDynamicNavMenus(); navGo('menu-cost-list');`);
  await wait(300);
  await w.eval(`costReloadReceipts()`);
  await wait(200);
  const imgs = [...w.document.querySelectorAll('#costListBody img')].map(i => i.getAttribute('src'));
  ok(imgs.length === 2, '목록에 영수증 사진 2장');
  ok(imgs.every(s => s.includes('/sign/') && s.includes('_t.jpg')), '목록 작은 사진은 기한 있는 링크(작은 사진)');
  const st = w.__st;
  ok(st.signCalls.length === 1 && st.signCalls[0].sec === 6 * 3600 && st.signCalls[0].paths.length === 4, '링크는 한 번에 6시간짜리로 (사진 · 작은 사진 4개)');
  const rec = w.eval(`costReceipts.find(r => r.id === 'rc1')`);
  ok(rec.photos[0].dataUrl.includes('/sign/rc1/a.jpg'), '크게 보기 사진도 기한 있는 링크');

  // 다시 불러와도 기한이 넉넉하면 새로 만들지 않음
  await w.eval(`costReloadReceipts()`);
  ok(st.signCalls.length === 1, '기한이 남은 링크는 다시 만들지 않음');

  // 사진 누르면 크게 보기 (링크 그대로)
  let viewed = null;
  w.openPhotoViewer = (i, list) => { viewed = { i, list }; };
  w.eval(`openPhotoViewer = window.openPhotoViewer`);
  await w.eval(`costOpenReceiptPhoto('rc2', 0)`);
  ok(viewed && viewed.list[0].dataUrl.includes('/sign/rc2/a.jpg'), '사진을 누르면 기한 있는 링크로 크게 보기');

  // 엑셀 : 저장소에서 바로 받기
  const img = await w.eval(`costFetchImage({ path: 'rc1/a.jpg', url: 'https://example.invalid/x.jpg' })`);
  ok(st.downloads.includes('rc1/a.jpg') && img && img.buf && img.buf.byteLength > 0, '엑셀 사진은 저장소에서 로그인 상태로 바로 받음');

  // 사진 링크 엑셀 : 7일짜리 링크
  const long = await w.eval(`costSignPaths(['rc1/a.jpg'], COST_SIGN_XLSX_SEC)`);
  ok(long.get('rc1/a.jpg') && long.get('rc1/a.jpg').includes('t604800'), '사진 링크 엑셀은 7일 동안 열리는 링크');

  // 링크를 못 만들면 저장된 주소 그대로 (지금 공개 저장소에서도 계속 보임)
  st.mode = 'fail';
  w.eval(`costSigned.clear()`);
  await w.eval(`costReloadReceipts()`);
  await wait(100);
  const imgs2 = [...w.document.querySelectorAll('#costListBody img')].map(i => i.getAttribute('src'));
  ok(imgs2.length === 2 && imgs2.every(s => s.includes('/object/public/expense-receipts/')), '링크를 못 만들면 저장된 주소 그대로');

  ok(errs.length === 0, '화면 오류 0건' + (errs.length ? ' : ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(`\n영수증 사진 링크 점검 실패 ${fail}건`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
