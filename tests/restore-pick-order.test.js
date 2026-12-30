// 11/10 사이트 교체 때 빠졌던 두 기능 되살림 점검
// 1) 업로드 내역 : 체크해서 골라 받기 · 골라 지우기 (사무실)
// 2) 연락처 : 끌어서 순서 바꾸기 (순서는 app_settings 'contact_order')
const { openSite } = require('./load-site.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, name) => { console.log(`${cond ? '✓' : '✗'} ${name}`); if (!cond) fail++; };

(async () => {
  const { dom, errs } = openSite();
  const w = dom.window, doc = w.document;
  await wait(1500);
  w.eval(`(() => {
    window.__t = { built: null, deleted: [], upserts: [], order: { office: ['c3', 'c1'] } };
    const f = supabaseClient.from.bind(supabaseClient);
    supabaseClient.from = t => {
      if (t !== 'app_settings') return f(t);
      const c = { _k: null,
        select() { return c; }, eq(k, v) { c._k = v; return c; },
        maybeSingle: async () => ({ data: c._k === 'contact_order' ? { value: __t.order } : null, error: null }),
        limit: async () => ({ data: [], error: null }),
        upsert: async (row) => { __t.upserts.push(row); if (row.key === 'contact_order') __t.order = row.value; return { error: null }; },
        then: (res, rej) => Promise.resolve({ data: [], error: null }).then(res, rej) };
      return c;
    };
    uhBuildExcel = async (recs, tag) => { __t.built = { ids: recs.map(r => r.id), tag }; return true; };
    incidentPersistDelete = async (rec) => { __t.deleted.push(rec.id); return { ok: rec.id !== 'u5' }; };
    showConfirmModal = (cb) => cb();
  })()`);
  w.eval(`isLoggedIn=true; currentRole='office'; officeDisplayMode='pc'; applyRoleState(); renderDynamicNavMenus(); navGo('menu-upload-history');`);
  await wait(400);

  // ---- 1) 업로드 내역 골라 받기 · 지우기 ----
  const bar = doc.getElementById('uhPickBar');
  ok(bar && !bar.classList.contains('hidden'), '사무실이면 골라 받기 줄이 보임');
  const boxes = [...doc.querySelectorAll('[data-uh-pick]')];
  ok(boxes.length > 3, `카드마다 체크칸 (${boxes.length}개)`);
  ok(doc.getElementById('uhPickDl').disabled && doc.getElementById('uhPickDel').disabled, '아무것도 안 고르면 버튼 꺼짐');
  ['u1', 'u5'].forEach(id => { const b = doc.querySelector(`[data-uh-pick="${id}"]`); b.checked = true; b.dispatchEvent(new w.Event('change')); });
  ok(doc.getElementById('uhPickCount').textContent.includes('2건'), '2건 선택 표시');
  ok(!doc.getElementById('uhPickDl').disabled, '고르면 버튼 켜짐');
  w.eval('uhPickDownload()');
  await wait(50);
  ok(w.__t.built && w.__t.built.ids.sort().join() === 'u1,u5' && /^선택2건_/.test(w.__t.built.tag), '선택 다운로드는 고른 2건만 사진 엑셀로');
  await w.eval('uhPickDelete()');
  await wait(100);
  const left = w.eval('uploadHistoryRecords.map(r => r.id)');
  ok(w.__t.deleted.sort().join() === 'u1,u5', '선택 삭제는 고른 2건만 지움');
  ok(!left.includes('u1') && left.includes('u5'), '지운 건은 목록에서 빠지고 실패한 건은 남음');
  ok(w.eval(`uhPick.has('u5') && !uhPick.has('u1')`), '실패한 건은 체크된 채로 남음');
  w.eval(`uhPickAllToggle(true)`);
  ok(doc.querySelectorAll('[data-uh-pick]:checked').length === doc.querySelectorAll('[data-uh-pick]').length, '전체 선택');
  w.eval(`uhPickClear()`);
  ok(doc.querySelectorAll('[data-uh-pick]:checked').length === 0, '해제');
  w.eval(`isLoggedIn=false; currentRole=null; renderUploadHistoryList();`);
  ok(doc.getElementById('uhPickBar').classList.contains('hidden') && !doc.querySelector('[data-uh-pick]'), '로그인 전에는 체크칸 · 줄 없음');

  // ---- 2) 연락처 순서 ----
  w.eval(`isLoggedIn=true; currentRole='office'; applyRoleState(); navGo('menu-contacts');`);
  await wait(400);
  await w.eval('contactsLoadAll()'); w.eval(`switchContactTab('office'); renderContactsTable();`);
  let ids = [...doc.querySelectorAll('#contactTableBody tr[data-contact-id]')].map(r => r.dataset.contactId);
  ok(ids.slice(-2).join() === 'c3,c1', '저장된 순서대로 (순서에 없는 새 연락처는 위)');
  ok(doc.querySelectorAll('[data-ct-drag]').length === ids.length, '줄마다 끌기 손잡이');
  ok([...doc.querySelectorAll('[data-ct-drag]')].every(h => h.querySelectorAll('svg rect').length === 3), '손잡이는 줄 세 개 아이콘 (글꼴 없이도 보임)');
  ok(/순서/.test(doc.getElementById('contactTableHeaderRow').textContent), '머리줄에 순서 표시');
  // 끌기 흉내 : 맨 아래 c1 을 맨 위로
  const rowOf = id => doc.querySelector(`#contactTableBody tr[data-contact-id="${id}"]`);
  const target = rowOf(ids[0]);
  w.document.elementFromPoint = () => target;
  target.getBoundingClientRect = () => ({ top: 100, height: 40 });
  const h = rowOf('c1').querySelector('[data-ct-drag]');
  const ev = (type, y) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y }); e.pointerId = 1; return e; };
  h.dispatchEvent(ev('pointerdown', 500)); h.dispatchEvent(ev('pointermove', 105)); h.dispatchEvent(ev('pointerup', 105));
  await wait(100);
  ids = [...doc.querySelectorAll('#contactTableBody tr[data-contact-id]')].map(r => r.dataset.contactId);
  ok(ids[0] === 'c1', '끌어서 맨 위로 옮겨짐');
  const up = w.__t.upserts.find(u => u.key === 'contact_order');
  ok(up && up.value.office[0] === 'c1' && up.value.office.length === ids.length && Array.isArray(up.value.field), '바뀐 순서를 설정 표에 저장 (현장 순서는 그대로)');
  w.eval(`contactSearchQuery='홍'; renderContactsTable();`);
  ok(doc.querySelectorAll('[data-ct-drag]').length === 0, '검색 중에는 손잡이 없음');
  w.eval(`contactSearchQuery=''; switchContactTab('driver'); renderContactsTable();`);
  ok(doc.querySelectorAll('[data-ct-drag]').length === 0, '배송기사(자동) 탭에는 손잡이 없음');

  ok(errs.length === 0, '화면 오류 0건' + (errs.length ? ' : ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(`\n되살린 기능 점검 실패 ${fail}건`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
