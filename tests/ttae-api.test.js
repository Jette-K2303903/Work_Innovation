// 관리자 설정 › API 관리 화면 점검 (가짜 서버 함수로)
// - 키는 화면에 다시 안 보이고 끝 4자리만 · 입력칸은 저장 뒤 비움 · 스위치 저장 · 연결 확인 표시
// - 현장 로그인은 못 바꿈 · 키가 없으면 기능이 꺼진 것으로 · 영수증 스위치가 꺼져 있으면 폰 판독기 그대로
const { openSite } = require('./load-site.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (cond, name) => { console.log(`${cond ? '✓' : '✗'} ${name}`); if (!cond) fail++; };

(async () => {
  const { dom, errs } = openSite();
  const w = dom.window;
  await wait(1500);
  // 가짜 서버 함수 ttae-api
  const srv = { role: 'office', key: '', features: { text: false, receipt: false, digit: false }, last_test: null, calls: [] };
  const view = () => { const b = { features: { ...srv.features }, key_set: !!srv.key }; return srv.role === 'office' ? { ...b, key_tail: srv.key ? srv.key.slice(-4) : null, key_set_at: srv.key ? '2026-12-28T05:00:00Z' : null, last_test: srv.last_test, app_name: 'x' } : b; };
  const res = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  w.fetch = async (url, init) => {
    const m = /\/functions\/v1\/ttae-api\/(.+)$/.exec(String(url));
    if (!m) return res(200, {});
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : init && init.body;
    srv.calls.push({ route: m[1], body, auth: init.headers.Authorization });
    if (m[1] === 'status') return res(200, view());
    if (m[1] === 'admin/save') {
      if (srv.role !== 'office') return res(403, { error: 'office_only', message: '사무실 로그인으로만 바꿀 수 있어요.' });
      if (body.key) srv.key = body.key; if (body.clear_key) srv.key = '';
      if (body.features) srv.features = { ...srv.features, ...body.features };
      return res(200, view());
    }
    if (m[1] === 'admin/test') { srv.last_test = { at: '2026-12-28T05:01:00Z', results: { text: { ok: true, status: 405 }, receipt: { ok: false, status: 403, error: 'key_not_allowed', message: 'x' }, digit: { ok: false, status: 403, error: 'origin_not_allowed', message: 'y' } } }; return res(200, { ...view(), test: srv.last_test }); }
    return res(404, { error: 'not_found', message: '없는 주소' });
  };
  w.eval(`supabaseClient.auth.getSession = async () => ({ data: { session: { access_token: 'tok.en.x' } }, error: null })`);
  w.eval(`isLoggedIn=true; currentRole='office'; officeDisplayMode='pc'; applyRoleState();`);
  const $ = id => w.document.getElementById(id);
  const txt = () => ($('ttaeApiModal') || { textContent: '' }).textContent;

  // 메뉴에 있음
  ok([...$('adminSettingsModal').querySelectorAll('button')].some(b => b.textContent.includes('API 관리')), '관리자 설정에 API 관리 항목');
  w.handleAdminMenu('API 관리');
  await wait(500);
  ok(!!$('ttaeApiModal') && txt().includes('아직 키가 없어요'), 'API 관리 화면 열림 · 키 없음 안내');
  ok(srv.calls[0] && srv.calls[0].auth === 'Bearer tok.en.x', '직원 로그인 토큰으로 서버 함수를 부름');

  // 잘못된 키
  $('ttaeApiKeyIn').value = 'abc';
  w.ttaeApi._saveKey(); await wait(50);
  ok(txt().includes('ak_ 로 시작') && !srv.calls.some(c => c.route === 'admin/save'), '형식이 틀린 키는 보내지 않음');

  // 키 저장
  const KEY = 'ak_' + '0123456789abcdef'.repeat(3);
  $('ttaeApiKeyIn').value = KEY;
  w.ttaeApi._saveKey(); await wait(100);
  const save = srv.calls.find(c => c.route === 'admin/save');
  ok(save && save.body.key === KEY, '키를 서버 함수로 보냄');
  ok($('ttaeApiKeyIn').value === '' && !$('ttaeApiModal').innerHTML.includes(KEY) && txt().includes('ak_••••cdef'), '저장 뒤 키는 화면에 없음 · 끝 4자리만');

  // 스위치
  w.ttaeApi._toggle('text'); await wait(100);
  ok(srv.features.text === true && srv.features.receipt === false, '글 읽기 스위치만 켜짐');
  ok($('ttaeApiModal').querySelector('[aria-label="글 읽기 켜기"]').classList.contains('on'), '스위치 켜진 모양');

  // 연결 확인
  w.ttaeApi._test(); await wait(150);
  ok(txt().includes('연결됨') && txt().includes('이 키로는 쓸 수 없는 기능') && txt().includes('연결되지 않은 기능이 있어요'), '연결 확인 결과 기능마다 표시');
  ok(txt().includes('이 키에 연결된 주소가 아니에요') && !txt().includes('웹페이지용') && !txt().includes('서버(프로그램)'), '주소 오류 안내 · 웹페이지용 키 안내 없음 (때때 v1.26.12.089)');

  // 다른 화면이 쓰는 on()
  ok(await w.ttaeApi.status(true) && await w.ttaeApi.on('text') === true && await w.ttaeApi.on('receipt') === false, 'on(): 켠 기능만 true');
  ok(await w.ttaeApi.receiptReader('/x.js') === null, '영수증 꺼짐 → 폰 판독기 그대로(null)');

  // 키 지우기 : 두 번 눌러야
  w.ttaeApi._clearKey(); await wait(50);
  ok(srv.key && txt().includes('정말 지울까요'), '키 지우기는 한 번 더 확인');
  w.ttaeApi._clearKey(); await wait(100);
  ok(!srv.key && txt().includes('아직 키가 없어요'), '키 지움');
  await w.ttaeApi.status(true);
  ok(await w.ttaeApi.on('text') === false, '키가 없으면 켠 기능도 꺼진 것으로');

  // call(): 실패 모양
  let e1 = null; try { await w.ttaeApi.call('nope', {}); } catch (e) { e1 = e; }
  ok(e1 && e1.code === 'not_found' && e1.message, 'call() 실패는 code · message');
  w.ttaeApi.close();
  ok(!$('ttaeApiModal'), '닫기');

  // 현장 로그인
  srv.role = 'field';
  w.ttaeApi.open(); await wait(150);
  ok(txt().includes('사무실 로그인으로만') && !$('ttaeApiKeyIn'), '현장 로그인은 설정 화면을 못 씀');
  w.ttaeApi.close();

  // 서버 함수가 아직 없음(배포 전)
  w.fetch = async () => ({ ok: false, status: 404, json: async () => ({ code: 'NOT_FOUND', message: 'Requested function was not found' }) });
  w.ttaeApi.open(); await wait(150);
  ok(txt().includes('아직 준비되지 않았어요'), '서버 함수 없으면 준비 안 됨 안내');
  w.ttaeApi.close();
  await w.ttaeApi.status(true);
  ok(await w.ttaeApi.on('receipt') === false, '서버 함수가 없으면 모든 기능 꺼진 것으로');

  ok(errs.length === 0, '화면 오류 0건' + (errs.length ? ' : ' + errs.join(' | ') : ''));
  console.log(`\nAPI 관리 점검 실패 ${fail}건`);
  process.exit(fail ? 1 : 0);
})();
