// =====================================================================
// 관리자 설정 › API 관리 + 때때 API 부르기 (모든 화면이 같이 씀)
//  - 때때 API 키는 브라우저에 없습니다. Supabase 서버 함수 ttae-api 가 금고(Vault)에서 꺼내 때때를 부릅니다.
//    화면은 직원 로그인 토큰으로 그 함수만 부르고, 키는 끝 4자리만 봅니다.
//  - 기능 스위치 : text(글 읽기 · 서명부 교육 요약) / receipt(영수증 · 비용 정산) / digit(숫자 · 아직 쓰는 화면 없음)
//  - 다른 화면에서 쓰는 법
//      await ttaeApi.on('text')                       → 스위치가 켜져 있고 키가 있으면 true
//      await ttaeApi.call('text/pick', { text, count }) → 때때 답(JSON). 실패하면 { code, message } 오류를 던짐
//      await ttaeApi.call('receipt/read', 사진Blob)     → 사진은 Blob 그대로
//  - 서버 함수 · 설정 표 : supabase/functions/ttae-api, supabase/ttae_api.sql
// =====================================================================
(function () {
  const FN = () => String(typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : '').replace(/\/$/, '') + '/functions/v1/ttae-api/';
  const FEATS = [
    { id: 'text', name: '글 읽기', icon: 'ph-text-aa', where: '서명관리 › 서명부 출력의 교육 요약 \'때때 초안 받기\'에 써요. 끄면 눌러도 꺼져 있다고 알려 주고 직접 적기만 돼요.' },
    { id: 'receipt', name: '영수증', icon: 'ph-receipt', where: '비용 정산 › 영수증 사진을 폰 대신 때때 서버가 읽어요. 서버가 답하지 않으면 2분 동안은 폰 판독기로 읽어요. 끄면 지금처럼 폰에서 읽어요.' },
    { id: 'digit', name: '숫자', icon: 'ph-list-numbers', where: '아직 이 홈페이지에 숫자 칸을 읽는 화면이 없어요. 켜 두면 나중에 붙일 화면이 바로 쓸 수 있어요.' }
  ];
  const MSG = {
    login_required: '홈페이지에 다시 로그인해 주세요.', staff_only: '직원 로그인으로만 쓸 수 있어요.', office_only: '사무실 로그인으로만 바꿀 수 있어요.',
    feature_off: 'API 관리에서 이 기능이 꺼져 있어요.', no_key: 'API 관리에 때때 API 키가 아직 없어요.', bad_key: '키는 ak_ 로 시작하는 때때 API 키여야 해요.',
    network: '때때에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.', engine_timeout: '때때가 너무 오래 걸렸어요.',
    not_ready: 'API 관리 서버가 아직 준비되지 않았어요. 관리자에게 알려 주세요.', setup: 'API 관리 설정 표가 아직 없어요. 관리자에게 알려 주세요.',
    invalid_key: '때때가 이 키를 모른대요. 키를 다시 확인해 주세요.', key_not_allowed: '이 키로는 쓸 수 없는 기능이래요. 때때에서 키의 기능을 확인해 주세요.',
    api_off: '때때 쪽에서 이 기능이 꺼져 있어요.', origin_not_allowed: '이 키에 연결된 주소가 아니에요.', origin_waiting: '관리자 승인을 기다려요.', consent_required: '동의를 철회한 키예요. 때때 신청 화면에서 다시 동의해 주세요.',
    server_not_ready: '때때 노트북이 꺼져 있어요.', busy: '때때가 바빠요. 잠시 뒤 다시 해 주세요.'
  };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fail = (code, message) => Object.assign(new Error(code), { code, message: message || MSG[code] || '처리하지 못했어요. 잠시 뒤 다시 해 주세요.' });

  async function token() {
    try {
      const ses = typeof supabaseClient !== 'undefined' && supabaseClient && supabaseClient.auth ? (await supabaseClient.auth.getSession()).data.session : null;
      return ses && ses.access_token || '';
    } catch (e) { return ''; }
  }
  // 서버 함수 부르기 : body 가 Blob 이면 그대로, 아니면 JSON
  async function post(route, body, timeoutMs) {
    const tk = await token();
    if (!tk) throw fail('login_required');
    const raw = typeof Blob !== 'undefined' && body instanceof Blob;
    const headers = { Authorization: 'Bearer ' + tk, 'Content-Type': raw ? (body.type || 'application/octet-stream') : 'application/json' };
    if (typeof SUPABASE_ANON_KEY !== 'undefined') headers.apikey = SUPABASE_ANON_KEY;
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeoutMs || 30000);
    let r;
    try { r = await fetch(FN() + route, { method: 'POST', headers, body: raw ? body : JSON.stringify(body || {}), signal: ctl.signal }); }
    catch (e) { throw fail(e && e.name === 'AbortError' ? 'engine_timeout' : 'network'); }
    finally { clearTimeout(tm); }
    let j = null; try { j = await r.json(); } catch (e) { /* 아래 */ }
    if (!r.ok || !j || j.error) {
      if (!j || (r.status === 404 && (!j.error || j.error === 'NOT_FOUND'))) throw fail(r.status === 404 ? 'not_ready' : 'network');   // 함수가 아직 없거나 JSON 이 아닌 답
      throw Object.assign(fail(j.error, j.message), { status: r.status, body: j });
    }
    return j;
  }

  let cache = null, cacheAt = 0, pending = null;
  async function status(force) {
    if (!force && cache && Date.now() - cacheAt < 60000) return cache;
    if (pending) return pending;
    pending = post('status', {}, 15000).then(j => { cache = j; cacheAt = Date.now(); return j; }).catch(() => null).finally(() => { pending = null; });
    return pending;
  }
  async function on(feature) {
    const s = await status();
    return !!(s && s.key_set && s.features && s.features[feature]);
  }
  const ROUTE_MS = { 'text/summary': 110000, 'text/pick': 100000, 'text/check': 100000, 'receipt/read': 80000, 'digit/read': 65000 };
  function call(route, body, opt) {
    return post(route, body, (opt && opt.timeout) || ROUTE_MS[route] || 60000);
  }
  // 비용 정산 영수증 : 스위치가 켜져 있으면 서버 판독 모듈(안 되면 폰 판독기로 넘어감), 아니면 null(폰 판독기 그대로)
  async function receiptReader(phonePath) {
    if (!(await on('receipt'))) return null;
    try {
      const m = await import('/assets/receipt-reader/server-reader.js?v=a47e449b');
      m.setPhone(phonePath);
      return m;
    } catch (e) { return null; }
  }

  // ---------------- 관리자 설정 › API 관리 화면 ----------------
  const UI = { st: null, busy: '', msg: '', err: false, test: null, clearAsk: false };
  function box() {
    let el = document.getElementById('ttaeApiModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ttaeApiModal';
    el.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-md';
    el.innerHTML = '<div id="ttaeApiBox" class="bg-white/95 backdrop-blur-xl rounded-[28px] w-full max-w-[560px] p-5 shadow-2xl border border-gray-100 flex flex-col max-h-[90vh]"></div>';
    el.addEventListener('mousedown', e => { el._down = e.target === el; });
    el.addEventListener('click', e => { if (e.target === el && el._down) close(); });
    document.body.appendChild(el);
    return el;
  }
  function close() { const el = document.getElementById('ttaeApiModal'); if (el) el.remove(); }
  const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function testLine(f) {
    const t = UI.st && UI.st.last_test && UI.st.last_test.results && UI.st.last_test.results[f];
    if (!t) return '';
    if (t.ok === null) return '<span class="text-[11px] text-gray-400">확인 안 함 (꺼짐)</span>';
    return t.ok ? '<span class="text-[11px] font-bold text-green-700"><i class="ph-fill ph-check-circle"></i> 연결됨</span>'
      : `<span class="text-[11px] font-bold text-red-600"><i class="ph-fill ph-warning-circle"></i> ${esc(MSG[t.error] || t.message || t.error)}</span>`;
  }
  function render() {
    const b = document.getElementById('ttaeApiBox'); if (!b) return;
    const s = UI.st, dis = UI.busy ? 'disabled style="opacity:.5"' : '';
    let body;
    if (!s) {
      body = `<div class="p-4 rounded-2xl bg-gray-50 border border-gray-200 text-[13px] text-gray-700 leading-relaxed">${UI.busy ? '불러오는 중이에요…' : esc(UI.msg || MSG.not_ready)}</div>`;
    } else {
      const keyLine = s.key_set
        ? `<div class="text-[13px] text-gray-800">저장된 키 : <b class="font-mono">ak_••••${esc(s.key_tail || '')}</b> <span class="text-gray-500">· ${esc(when(s.key_set_at))} 저장</span></div>`
        : '<div class="text-[13px] font-semibold text-[#B25000]">아직 키가 없어요. 키를 넣기 전에는 모든 기능이 꺼진 것처럼 동작해요.</div>';
      const feats = FEATS.map(f => {
        const onNow = !!(s.features && s.features[f.id]);
        return `<div class="flex items-start gap-3 px-3.5 py-3 rounded-2xl bg-gray-50 border border-gray-200/80">
          <span class="w-8 h-8 rounded-lg bg-white text-[#5856D6] flex items-center justify-center flex-none"><i class="ph-bold ${f.icon} text-base"></i></span>
          <span class="flex-1 min-w-0"><span class="flex items-center gap-2"><b class="text-[14px] text-gray-900">${esc(f.name)}</b>${testLine(f.id)}</span><span class="block text-[12px] text-gray-500 leading-snug mt-0.5">${esc(f.where)}</span></span>
          <button type="button" role="switch" aria-checked="${onNow}" aria-label="${esc(f.name)} 켜기" onclick="ttaeApi._toggle('${f.id}')" ${dis} class="ios-switch ${onNow ? 'on' : ''} mt-0.5"></button>
        </div>`;
      }).join('');
      body = `
        <div class="space-y-2">
          <div class="text-[12px] font-bold text-gray-500">때때 API 키</div>
          ${keyLine}
          <div class="flex items-center gap-2">
            <input id="ttaeApiKeyIn" type="password" autocomplete="off" spellcheck="false" placeholder="ak_ 로 시작하는 키 붙여넣기" class="flex-1 min-w-0 px-3 py-2.5 bg-gray-100 rounded-xl text-[14px] border border-gray-200 font-mono" onkeydown="if(event.key==='Enter')ttaeApi._saveKey()">
            <button type="button" onclick="ttaeApi._saveKey()" ${dis} class="ios-btn-tap px-3.5 py-2.5 rounded-xl bg-[#007AFF] text-white text-[13px] font-bold flex-none">${s.key_set ? '바꾸기' : '저장'}</button>
          </div>
          <div class="text-[11px] text-gray-500 leading-snug">키는 서버 금고에만 저장되고 다시 볼 수 없어요. 때때 소개 홈페이지에서 받은 키를 넣어 주세요.
            ${s.key_set ? `<button type="button" onclick="ttaeApi._clearKey()" ${dis} class="ml-1 font-bold ${UI.clearAsk ? 'text-red-600' : 'text-gray-500'} underline">${UI.clearAsk ? '정말 지울까요? 한 번 더 누르면 지워요' : '키 지우기'}</button>` : ''}</div>
        </div>
        <div class="space-y-2 mt-4">
          <div class="text-[12px] font-bold text-gray-500">기능 켜기 · 끄기</div>
          ${feats}
        </div>
        <div class="flex items-center gap-2 mt-4">
          <button type="button" onclick="ttaeApi._test()" ${dis} ${s.key_set ? '' : 'disabled style="opacity:.5"'} class="ios-btn-tap px-3.5 py-2.5 rounded-xl bg-gray-900 text-white text-[13px] font-bold flex items-center gap-1.5"><i class="ph-bold ph-arrows-clockwise"></i>연결 확인</button>
          <span class="text-[11px] text-gray-500">${s.last_test && s.last_test.at ? '마지막 확인 ' + esc(when(s.last_test.at)) + ' · ' : ''}켠 기능만 확인하고, 읽기 횟수는 쓰지 않아요.</span>
        </div>`;
    }
    const note = UI.busy && s ? `<div class="mt-3 text-[12px] text-gray-600"><i class="ph-bold ph-spinner-gap"></i> ${esc(UI.busy)}</div>`
      : UI.msg && s ? `<div class="mt-3 px-3 py-2 rounded-xl text-[12px] ${UI.err ? 'bg-red-50 text-red-700 border border-red-100' : 'bg-green-50 text-green-800 border border-green-100'}">${esc(UI.msg)}</div>` : '';
    b.innerHTML = `
      <div class="flex items-center justify-between pb-3 border-b border-gray-100 flex-shrink-0">
        <div class="flex items-center space-x-2.5">
          <div class="w-8 h-8 rounded-xl bg-indigo-50 text-[#5856D6] flex items-center justify-center"><i class="ph-bold ph-lock-key text-lg"></i></div>
          <div><h3 class="text-[17px] font-bold text-gray-900 tracking-tight">API 관리</h3><p class="text-[12px] text-gray-500">때때 API 키와 기능 스위치</p></div>
        </div>
        <button type="button" onclick="ttaeApi.close()" class="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500"><i class="ph-bold ph-x text-base"></i></button>
      </div>
      <div class="flex-1 overflow-y-auto no-scrollbar py-3">${body}${note}</div>`;
  }
  async function act(label, fn, okMsg) {
    if (UI.busy) return;
    UI.busy = label; UI.msg = ''; UI.err = false; render();
    try { const j = await fn(); if (j) { UI.st = j; cache = j; cacheAt = Date.now(); } UI.msg = okMsg || ''; }
    catch (e) { UI.msg = e.message || '처리하지 못했어요.'; UI.err = true; }
    finally { UI.busy = ''; render(); }
  }
  async function open() {
    box(); UI.st = null; UI.msg = ''; UI.err = false; UI.clearAsk = false; UI.busy = '불러오는 중'; render();
    try { UI.st = await post('status', {}, 15000); if (UI.st && !('key_tail' in UI.st)) { UI.st = null; UI.msg = MSG.office_only; } }
    catch (e) { UI.msg = e.code === 'network' ? 'API 관리 서버에 연결하지 못했어요. 서버 함수가 아직 없거나 인터넷이 끊겼어요.' : e.message; }
    finally { UI.busy = ''; render(); }
  }
  function saveKey() {
    const inp = document.getElementById('ttaeApiKeyIn'), k = inp ? inp.value.trim() : '';
    if (!/^ak_[A-Za-z0-9_-]{16,128}$/.test(k)) { UI.msg = MSG.bad_key; UI.err = true; render(); return; }
    if (inp) inp.value = '';                                  // 화면에 남기지 않음
    act('키를 저장하는 중', () => post('admin/save', { key: k }, 20000), '키를 저장했어요. 연결 확인을 눌러 보세요.');
  }
  function clearKey() {
    if (!UI.clearAsk) { UI.clearAsk = true; render(); return; }
    UI.clearAsk = false;
    act('키를 지우는 중', () => post('admin/save', { clear_key: true }, 20000), '키를 지웠어요.');
  }
  function toggle(f) {
    if (!UI.st) return;
    const next = Object.assign({}, UI.st.features, { [f]: !(UI.st.features && UI.st.features[f]) });
    act('저장하는 중', () => post('admin/save', { features: next }, 20000), '');
  }
  function test() {
    act('때때에 확인하는 중', async () => {
      const j = await post('admin/test', {}, 70000);
      const r = j.test && j.test.results || {}, ids = Object.keys(r).filter(k => r[k] && r[k].ok !== null);
      UI.lastOk = ids.length ? ids.every(k => r[k].ok) : null;
      return j;
    }).then(() => {
      if (UI.err) return;
      UI.msg = UI.lastOk === null ? '켠 기능이 없어 확인할 것이 없어요.' : UI.lastOk ? '켠 기능 모두 때때에 연결됐어요.' : '연결되지 않은 기능이 있어요. 빨간 글씨를 확인해 주세요.';
      UI.err = UI.lastOk === false; render();
    });
  }

  window.ttaeApi = { status, on, call, receiptReader, open, close, FEATS, _toggle: toggle, _saveKey: saveKey, _clearKey: clearKey, _test: test };
})();
