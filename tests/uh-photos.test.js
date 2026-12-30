// 업로드 내역 › 다운로드 : 사진이 있는 내역마다 시트에 사진을 넣는지 점검
// - v087 에서 비용 정산 costFetchImage 가 { path, url } 를 받게 바뀌면서, 업로드 내역이 주소(글자)만 넘겨
//   사진을 못 받고 '목록만' 엑셀로 내려가던 문제가 다시 생기지 않게
const { openSite } = require('./load-site.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, name) => { console.log(`${cond ? '✓' : '✗'} ${name}`); if (!cond) fail++; };

(async () => {
  const { dom, errs } = openSite();
  const w = dom.window;
  await wait(1500);
  w.eval(`(() => {
    window.__uh = { fetched: [], sheets: [], images: 0, plain: 0, toasts: [] };
    // 사진 받기 : 주소로 받음 (업로드 내역 사진 저장소는 공개)
    window.fetch = async (u) => { __uh.fetched.push(String(u)); return { ok: /^https:/.test(String(u)), status: /^https:/.test(String(u)) ? 200 : 404, blob: async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }) }; };
    window.createImageBitmap = async () => ({ width: 400, height: 300, close() {} });
    // 가짜 ExcelJS : 만든 시트 · 사진만 기록
    const sheet = (name) => { __uh.sheets.push(name); const cell = () => ({}); const row = () => ({ font: null, alignment: null, eachCell() {}, getCell: () => ({}) });
      return { columns: [], addRow: row, getCell: cell, addImage() { __uh.images++; } }; };
    window.ExcelJS = { Workbook: class { addWorksheet(n) { return sheet(n); } addImage() { return 1; } get xlsx() { return { writeBuffer: async () => new ArrayBuffer(4) }; } } };
    costLoadScript = async () => {};
    fetchOrderInfo = async () => ({});
    uhBuildExcelPlain = () => { __uh.plain++; return true; };
    showToastNotification = (t, m) => { __uh.toasts.push(t + ' ' + m); };
    URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
    showModal = () => {};
  })()`);
  const recs = `[
    { id: 'r1', docDate: '2026-12-29', storeCode: 'S1', storeName: '가게1', productCode: 'P1', productName: '제품1', reason: '파손',
      photos: [{ path: 'a/1.jpg', dataUrl: 'https://example.invalid/storage/v1/object/public/incident-photos/a/1.jpg' }, { path: 'a/2.jpg', dataUrl: 'https://example.invalid/storage/v1/object/public/incident-photos/a/2.jpg' }] },
    { id: 'r2', docDate: '2026-12-29', storeCode: 'S2', storeName: '가게2', productCode: 'P2', productName: '제품2', reason: '오배송', photos: [] }
  ]`;
  const res = await w.eval(`uhBuildExcel(${recs}, 'test')`);
  const st = w.__uh;
  ok(res === true, '엑셀 만들기 성공');
  ok(st.plain === 0, '목록만 엑셀로 내려가지 않음' + (st.toasts.length ? ' : ' + st.toasts.join(' | ') : ''));
  ok(st.fetched.length === 2 && st.fetched.every(u => u.includes('/incident-photos/')), '사진 2장을 저장된 주소로 받음');
  ok(st.sheets.length === 2 && st.sheets[0] === '업로드 내역', '목록 시트 + 사진 있는 내역 시트 1개');
  ok(st.images === 2, '사진 시트에 사진 2장');
  ok(errs.length === 0, '화면 오류 0건' + (errs.length ? ' : ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(`\n업로드 내역 사진 엑셀 점검 실패 ${fail}건`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
