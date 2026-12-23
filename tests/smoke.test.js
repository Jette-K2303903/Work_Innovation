// 전체 메뉴 점검: 사무실(PC · 휴대폰 모드)과 현장(비로그인)에서 메뉴를 차례로 열고
// 저장 · 삭제 · 업로드 · 다운로드가 아닌 버튼을 눌러 보며 화면 오류가 나는지 확인.
// 오류가 하나라도 있으면 실패(종료 코드 1).
const { openSite } = require('./load-site.js');

const MENUS = ['menu-home', 'menu-pallet', 'menu-contacts', 'menu-upload-history', 'menu-issue', 'menu-special-notes',
  'menu-section-vehicle', 'menu-up-dispatch', 'menu-up-order', 'menu-up-store', 'menu-up-product', 'menu-up-history',
  'menu-cost-home', 'menu-cost-receipt', 'menu-cost-list', 'menu-safety-home', 'menu-safety-center', 'menu-safety-driver', 'menu-safety-sign'];
const FIELD_MENUS = ['menu-home', 'menu-pallet', 'menu-contacts', 'menu-upload-history'];
const SKIP = /삭제|저장|업로드|등록|전송|보내|delete|save|upload|submit|logout|로그아웃|초기화|reset|purge|remove|download|다운|엑셀|print|인쇄|확정|승인|revert|되돌/;
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const { dom, errs } = openSite();
  const w = dom.window;
  process.on('uncaughtException', e => errs.push('UNCAUGHT ' + String(e.message).slice(0, 200)));
  await wait(1500);
  const report = [];
  report.push(['시작', errs.length]);
  for (const mode of ['pc', 'mobile']) {
    w.eval(`isLoggedIn=true; currentRole='office'; officeDisplayMode='${mode}'; applyRoleState(); renderDynamicNavMenus();`);
    await wait(300);
    for (const id of MENUS) {
      const n0 = errs.length;
      try { w.eval(`navGo(${JSON.stringify(id)})`); } catch (e) { errs.push(id + ' ' + e.message); }
      await wait(500);
      const main = [...w.document.querySelectorAll('main')].find(m => !m.classList.contains('hidden'));
      if (main) {
        for (const b of [...main.querySelectorAll('button[onclick]')].slice(0, 60)) {
          const t = (b.textContent + b.getAttribute('onclick')).toLowerCase();
          if (SKIP.test(t)) continue;
          try { b.click(); } catch (e) { errs.push(id + ' 버튼 ' + e.message); }
          await wait(20);
        }
      }
      await wait(200);
      w.document.querySelectorAll('[id$="Modal"]:not(.hidden),[id$="Sheet"]:not(.hidden)').forEach(m => m.classList.add('hidden'));
      report.push([`사무실 ${mode} ${id}`, errs.length - n0]);
    }
  }
  w.eval("isLoggedIn=false; currentRole='field'; applyRoleState(); renderDynamicNavMenus();");
  await wait(300);
  for (const id of FIELD_MENUS) {
    const n0 = errs.length;
    w.eval(`navGo('${id}')`);
    await wait(500);
    report.push([`현장 ${id}`, errs.length - n0]);
  }
  for (const [name, n] of report) console.log(`${n ? '✗' : '✓'} ${name}${n ? ' 오류 ' + n : ''}`);
  if (errs.length) { console.log('\n오류 내용:'); errs.slice(0, 20).forEach(e => console.log(' - ' + e)); }
  console.log(`\n전체 오류 ${errs.length}건`);
  process.exit(errs.length ? 1 : 0);
})();
