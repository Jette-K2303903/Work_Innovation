// 안전관리 > 서명관리 : 교육 서명 공지 (edu_notices · edu_notice_versions · edu_resign_requests · edu_signatures)
//  · 교육 공지(서명 필요)는 일반 기사 공지(app_settings.popup_notices)와 사진 업로드 설정과 따로 관리
//  · 기사 화면(safety/)은 edu_pending · edu_sign 함수로만 읽고 씀 · 이 화면은 직원 로그인(is_staff)만
//  · 한 명이라도 서명한 판은 내용을 못 고침 → 고치면 새 판, 대상 전원 다시 서명 (기간 · 대상만 바꾸면 판 그대로)
//  · 서명 그림은 비공개 표(edu_signatures.sign_png) · 서명 기록은 고치거나 지울 수 없음 (사무실 확인 표시만)
    const ED = { list: [], sel: null, filter: 'all', q: '', checked: new Set(), png: new Map(), loading: false, loaded: false, listFilter: 'all', zoom: null };
    const edEsc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const edKst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    const edYmd = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[1]}.${m[2]}.${m[3]}` : ''; };
    const edMd = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${+m[2]}.${String(+m[3]).padStart(2, '0')}` : ''; };
    const edWhen = (v) => { if (!v) return ''; try { return new Date(v).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16).replace(/-/g, '.'); } catch (e) { return ''; } };
    const edWho = () => { try { return sfWho(); } catch (e) { return '사무실'; } };
    const edAddDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00+09:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }); };
    const ED_REASONS = ['기간 안에 서명하지 않았어요', '서명이 흐리게 저장되었어요', '본인 서명이 맞는지 다시 확인이 필요해요'];

    // 선만 긋거나 점만 찍은 서명 (참고 표시 · 사무실에서 '정상 서명으로 확인'하면 지움)
    function edSuspect(sig) {
      if (!sig) return false;
      if (sig.review === 'ok') return false;
      if (sig.review === 'suspect') return true;
      const m = sig.meta || {};
      if (m.strokes == null) return false;
      return (m.strokes <= 1 && (m.height_ratio ?? 1) < 0.12) || (m.length ?? 999) < 80 || (m.ms ?? 9999) < 400;
    }
    // 기사 한 명의 상태
    function edRowState(r, cur) {
      if (r.excluded) return 'excluded';
      if (r.request) return 'request';
      const s = r.signature;
      if (s && s.version === cur && (s.in_period || s.by_request)) return 'signed';
      if (s && s.version < cur) return 'old';
      return 'none';
    }
    function edStats(item) {
      const cur = item.n.current_version, c = { target: 0, signed: 0, none: 0, request: 0, excluded: 0 };
      (item.rows || []).forEach(r => {
        const st = edRowState(r, cur);
        if (st === 'excluded') { c.excluded++; return; }
        c.target++;
        if (st === 'signed') c.signed++; else if (st === 'request') c.request++; else c.none++;
      });
      return c;
    }
    const edPhase = (n) => { const t = edKst(); return t < n.start_date ? 'soon' : t > n.end_date ? 'closed' : 'live'; };

    async function edLoad(force) {
      if (!supabaseClient) return;
      if (ED.loading || (ED.loaded && !force)) { edRender(); return; }
      ED.loading = true; edRender();
      try {
        if (!SF.drivers || !SF.drivers.length) { try { SF.drivers = await sfLoadDrivers(); } catch (e) { /* 목록 없이도 진행 */ } }
        const { data: ns, error } = await supabaseClient.from('edu_notices').select('*').is('deleted_at', null).order('start_date', { ascending: false }).limit(40);
        if (error) throw error;
        const ids = (ns || []).map(n => n.id);
        let vs = [];
        if (ids.length) {
          const r = await supabaseClient.from('edu_notice_versions').select('notice_id,version,title,content,photos,agree_items,content_sha,created_at,created_by').in('notice_id', ids);
          if (r.error) throw r.error;
          vs = r.data || [];
        }
        const out = [];
        await Promise.all((ns || []).map(async n => {
          const versions = vs.filter(v => v.notice_id === n.id).sort((a, b) => a.version - b.version);
          const v = versions.find(x => x.version === n.current_version);
          if (!v) return;                                              // 내용 저장 중 끊긴 공지는 건너뜀
          const st = await supabaseClient.rpc('edu_status', { p_notice: n.id });
          out.push({ n, v, versions, rows: (st.data && st.data.rows) || [] });
        }));
        out.sort((a, b) => (b.n.start_date || '').localeCompare(a.n.start_date || '') || b.n.id - a.n.id);
        await edSumRows(out);                                          // 서버에 둔 교육 요약 (표가 없으면 건너뜀)
        ED.list = out; ED.loaded = true;
        if (!ED.sel || !out.some(x => x.n.id === ED.sel)) ED.sel = out.length ? out[0].n.id : null;
        ED.checked = new Set();
      } catch (e) {
        console.warn('[서명관리] 불러오기 실패', e);
        showToastNotification('서명관리', '교육 공지를 불러오지 못했어요. ' + dbErrorMessage(e), 'warning');
      } finally { ED.loading = false; }
      edRender();
      edLoadPng();
      edLiveStart();
      edSumAutoSoon();
    }
    const edCur = () => ED.list.find(x => x.n.id === ED.sel) || null;

    // 서명 그림은 보이는 공지의 것만 받아 둠
    async function edLoadPng(ids) {
      const item = edCur(); if (!item && !ids) return;
      const need = (ids || item.rows.map(r => r.signature && r.signature.id)).filter(id => id && !ED.png.has(id));
      if (!need.length) return;
      for (let i = 0; i < need.length; i += 40) {
        const { data, error } = await supabaseClient.from('edu_signatures').select('id,sign_png').in('id', need.slice(i, i + 40));
        if (error) { console.warn('[서명관리] 서명 그림 불러오기 실패', error); return; }
        (data || []).forEach(r => ED.png.set(r.id, r.sign_png));
      }
      edRender(true);
    }

    function edRender(keepScroll) {
      const pane = document.getElementById('sfSignPane'); if (!pane) return;
      const sc = keepScroll ? (document.getElementById('edTableBox') || {}).scrollTop : 0;
      const pill = (on) => `px-3 py-1.5 rounded-full text-[12px] font-bold border ${on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200'}`;
      const phaseChip = { live: '<span class="px-2 py-0.5 rounded-full bg-green-50 text-green-700 text-[12px] font-extrabold">게시 중</span>', soon: '<span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[12px] font-extrabold">예정</span>', closed: '<span class="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[12px] font-extrabold">마감</span>' };
      const list = ED.list.filter(x => ED.listFilter === 'all' || edPhase(x.n) === ED.listFilter);
      const cards = list.map(x => {
        const c = edStats(x), ph = edPhase(x.n), pct = c.target ? Math.round(c.signed / c.target * 100) : 0, on = x.n.id === ED.sel;
        return `<button type="button" onclick="edSelect(${x.n.id})" class="w-full text-left bg-white rounded-[18px] p-3.5 flex flex-col gap-2 ${on ? 'border-2 border-[#007AFF]' : 'border border-gray-200/80'}">
          <div class="flex items-center gap-1.5">${phaseChip[ph]}<span class="text-[12px] font-semibold text-gray-500">${edMd(x.n.start_date)} ~ ${edMd(x.n.end_date)}</span></div>
          <div class="text-[14px] font-extrabold text-gray-900 leading-snug">${edEsc(x.v.title)}</div>
          ${ph === 'soon' ? '<div class="text-[12px] text-gray-500">아직 게시 전이에요.</div>' : `<div class="h-2 rounded bg-gray-100 overflow-hidden"><div class="h-full ${ph === 'closed' ? 'bg-gray-400' : 'bg-[#34C759]'}" style="width:${pct}%"></div></div>
          <div class="flex justify-between text-[12px] font-semibold text-gray-600"><span>서명 ${c.signed} / 대상 ${c.target}</span><span class="${c.request ? 'text-purple-700' : 'text-amber-700'}">${c.request ? `다시 요청 ${c.request} · ` : ''}미서명 ${c.none}</span></div>`}
        </button>`;
      }).join('') || `<div class="bg-white rounded-[18px] border border-gray-200/80 p-6 text-center text-[13px] text-gray-500">${ED.loading ? '불러오는 중…' : '교육 공지가 없어요. 새 교육 공지를 만들어 주세요.'}</div>`;
      const left = `<section class="flex-1 min-w-0 sm:max-w-[340px] flex flex-col gap-2.5" style="flex-basis:280px">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-[15px] font-extrabold text-gray-900">교육 공지 <span class="text-gray-400 font-semibold">${ED.list.length}건</span></h3>
            <div class="flex gap-1.5"><button type="button" onclick="edLoad(true)" class="ios-btn-tap px-2.5 py-2 rounded-xl bg-gray-100 text-gray-700 text-[12px] font-bold">새로고침</button>
            <button type="button" onclick="edOpenEdit()" class="ios-btn-tap px-3 py-2 rounded-xl bg-[#007AFF] text-white text-[13px] font-bold">+ 새 교육 공지</button></div>
          </div>
          <div class="flex gap-1.5 flex-wrap">${[['all', '전체'], ['live', '게시 중'], ['soon', '예정'], ['closed', '마감']].map(([k, t]) => `<button type="button" onclick="edListFilter('${k}')" class="${pill(ED.listFilter === k)}">${t}</button>`).join('')}</div>
          <div class="flex flex-col gap-2">${cards}</div>
          <p class="text-[12px] text-gray-400 leading-relaxed">일반 기사 공지는 기사 관리 › 설정의 '기사 공지(안전) 설정'에서, 업로드 시간은 같은 설정 창에서 따로 관리해요.</p>
        </section>`;
      pane.innerHTML = `<div class="flex flex-wrap gap-3 items-start">${left}${edDetailHtml()}</div>`;
      if (keepScroll && sc) { const b = document.getElementById('edTableBox'); if (b) b.scrollTop = sc; }
    }

    function edDetailHtml() {
      const item = edCur();
      if (!item) return `<section class="bg-white rounded-[22px] border border-gray-200/80 p-6 min-w-0 text-center text-[13px] text-gray-500" style="flex:999 1 520px">${ED.loading ? '불러오는 중…' : '왼쪽에서 교육 공지를 고르거나 새로 만들어 주세요.'}</section>`;
      const n = item.n, v = item.v, cur = n.current_version, c = edStats(item);
      const oldSigners = item.rows.filter(r => r.signature && r.signature.version < cur && edRowState(r, cur) !== 'signed').length;
      const q = ED.q.trim();
      const carOf = (name) => { const d = (SF.drivers || []).find(x => x.name === name); return d ? d.car : ''; };
      const rows = item.rows.filter(r => {
        const st = edRowState(r, cur);
        if (ED.filter === 'none' && !(st === 'none' || st === 'old')) return false;
        if (ED.filter === 'signed' && st !== 'signed') return false;
        if (ED.filter === 'request' && st !== 'request') return false;
        if (ED.filter === 'excluded' && st !== 'excluded') return false;
        if (ED.filter === 'suspect' && !edSuspect(r.signature)) return false;
        return !q || r.name.includes(q);
      });
      const chip = { signed: ['bg-green-50 text-green-700', '서명'], none: ['bg-amber-50 text-amber-800', '미서명'], old: ['bg-amber-50 text-amber-800', '미서명 (바뀌기 전 내용에 서명)'], request: ['bg-purple-50 text-purple-700', '다시 요청 중'], excluded: ['bg-gray-100 text-gray-500', '대상 제외'] };
      const suspectN = item.rows.filter(r => edRowState(r, cur) === 'signed' && edSuspect(r.signature)).length;
      const pill = (on) => `px-3 py-1.5 rounded-full text-[12px] font-bold border ${on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200'}`;
      const nm = (s) => edEsc(s).replace(/'/g, '&#39;');
      const trs = rows.map(r => {
        const st = edRowState(r, cur), s = r.signature, sus = s && edSuspect(s);
        const png = s && ED.png.get(s.id);
        const sigCell = s ? `<button type="button" onclick="edOpenZoom(${s.id})" aria-label="${nm(r.name)} 서명 크게 보기" class="inline-flex items-center justify-center w-[120px] h-[44px] rounded-[10px] bg-white overflow-hidden ${sus ? 'border-2 border-[#FF9500]' : 'border border-gray-200'} ${s.version < cur ? 'opacity-50' : ''}">${png ? `<img src="${png}" alt="" class="max-w-full max-h-full object-contain">` : '<span class="text-[12px] text-gray-400">불러오는 중</span>'}</button>` : '<span class="text-[12px] text-gray-300">없음</span>';
        const when = st === 'request' ? `<span class="text-gray-500">요청 ${edWhen(r.request.requested_at)}${r.request.due_date ? ` · ${edYmd(r.request.due_date)} 까지` : ''}</span>`
          : s ? `${edWhen(s.signed_at)}${s.version < cur ? ' <span class="text-gray-400">(바뀌기 전 내용)</span>' : ''}` : '<span class="text-gray-300">-</span>';
        const note = [
          sus && st === 'signed' ? '<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[12px] font-extrabold">선만 그음?</span>' : '',
          s && s.by_request && st === 'signed' ? '<span class="text-[12px] text-purple-700">다시 요청 후 서명</span>' : '',
          s && !s.in_period && !s.by_request ? '<span class="text-[12px] text-gray-500">기간 후 서명</span>' : '',
          r.excluded ? `<span class="text-[12px] text-gray-500">${edEsc(r.excluded.reason || '')}</span>` : ''
        ].filter(Boolean).join(' ');
        const act = r.excluded ? `<button type="button" onclick="edExclude('${nm(r.name)}', false)" class="text-[12px] font-bold text-gray-600 px-2 py-1 rounded-lg border border-gray-200 bg-white">제외 취소</button>`
          : r.request ? `<button type="button" onclick="edCancelReq('${nm(r.name)}')" class="text-[12px] font-bold text-purple-700 px-2 py-1 rounded-lg border border-purple-100 bg-white">요청 취소</button>`
          : `<button type="button" onclick="edExclude('${nm(r.name)}', true)" class="text-[12px] font-bold text-gray-500 px-2 py-1 rounded-lg border border-gray-200 bg-white">대상 제외</button>`;
        return `<tr>
          <td class="ed-td"><input type="checkbox" ${ED.checked.has(r.name) ? 'checked' : ''} ${r.excluded ? 'disabled' : ''} onchange="edCheck('${nm(r.name)}', this.checked)" aria-label="${nm(r.name)} 선택"></td>
          <th scope="row" class="ed-td text-left font-bold text-gray-900">${edEsc(r.name)}</th>
          <td class="ed-td text-gray-600">${edEsc((s && s.vehicle_no) || carOf(r.name))}</td>
          <td class="ed-td"><span class="px-2 py-0.5 rounded-full text-[12px] font-extrabold ${chip[st][0]}">${chip[st][1]}</span></td>
          <td class="ed-td text-[12.5px]">${when}</td>
          <td class="ed-td">${sigCell}</td>
          <td class="ed-td">${note || '<br>'}</td>
          <td class="ed-td text-right">${act}</td>
        </tr>`;
      }).join('') || `<tr><td class="ed-td text-center text-gray-400 py-6" colspan="8">해당하는 기사가 없어요.</td></tr>`;
      const sel = [...ED.checked].filter(x => item.rows.some(r => r.name === x && !r.excluded));
      const stat = (bg, fg, label, val, unit) => `<div class="rounded-2xl p-3 ${bg}"><div class="text-[12px] font-bold ${fg}">${label}</div><div class="text-[24px] font-black ${fg === 'text-gray-500' ? 'text-gray-900' : fg}">${val}<span class="text-[13px] font-bold">${unit}</span></div></div>`;
      return `<section class="bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-4 sm:p-5 min-w-0 flex flex-col gap-3.5" style="flex:999 1 520px">
        <div class="flex justify-between gap-3 flex-wrap items-start">
          <div class="min-w-0">
            <h3 class="text-[18px] font-black text-gray-900 tracking-tight">${edEsc(v.title)}</h3>
            <p class="text-[13px] text-gray-500 mt-1 leading-relaxed">게시 ${edYmd(n.start_date)} ~ ${edYmd(n.end_date)}${cur > 1 ? ` · ${edWhen(v.created_at)} 내용 수정` : ''}${oldSigners ? ` · 바뀌기 전 내용에 서명한 ${oldSigners}명은 다시 서명해야 해요` : ''}${edSumTag(item)}</p>
          </div>
          <div class="flex gap-1.5 flex-wrap">
            <button type="button" onclick="edOpenEdit(${n.id})" class="ios-btn-tap px-3 py-2 rounded-xl border border-gray-300 bg-white text-[13px] font-bold text-gray-800">공지 보기 · 수정</button>
            <button type="button" onclick="edOpenPrint()" class="ios-btn-tap px-3 py-2 rounded-xl border border-gray-300 bg-white text-[13px] font-bold text-gray-800">서명부 출력</button>
            <button type="button" onclick="edExcel()" class="ios-btn-tap px-3 py-2 rounded-xl border border-gray-300 bg-white text-[13px] font-bold text-gray-800">엑셀 받기</button>
          </div>
        </div>
        <div class="grid gap-2" style="grid-template-columns:repeat(4,minmax(0,1fr))">
          ${stat('bg-gray-50', 'text-gray-500', '대상', c.target, '명')}
          ${stat('bg-green-50', 'text-green-700', '서명', c.signed, `명 · ${c.target ? Math.round(c.signed / c.target * 100) : 0}%`)}
          ${stat('bg-amber-50', 'text-amber-800', '미서명', c.none, '명')}
          ${stat('bg-purple-50', 'text-purple-700', '다시 요청 중', c.request, '명')}
        </div>
        <div class="flex justify-between items-center gap-2 flex-wrap">
          <div class="flex gap-1.5 flex-wrap items-center">
            ${[['all', `전체 ${item.rows.length}`], ['none', `미서명 ${c.none}`], ['signed', `서명 ${c.signed}`], ['request', `다시 요청 ${c.request}`], ['suspect', `선만 그음? ${suspectN}`], ['excluded', `제외 ${c.excluded}`]].map(([k, t]) => `<button type="button" onclick="edFilter('${k}')" class="${pill(ED.filter === k)}">${t}</button>`).join('')}
            <input type="search" value="${edEsc(ED.q)}" oninput="edSearch(this.value)" placeholder="성함 검색" aria-label="성함 검색" class="w-[110px] px-3 py-1.5 rounded-full bg-gray-100 text-[12px] outline-none">
          </div>
          <button type="button" onclick="edOpenResign()" ${sel.length ? '' : 'disabled style="opacity:.4"'} class="ios-btn-tap px-3.5 py-2 rounded-xl bg-[#AF52DE] text-white text-[13px] font-extrabold">${sel.length ? `선택한 ${sel.length}명 다시 서명 요청` : '기사를 골라 다시 서명 요청'}</button>
        </div>
        <div id="edTableBox" class="border border-gray-200 rounded-2xl overflow-auto max-h-[60vh]">
          <table class="ed-t w-full text-[13px]" style="border-collapse:separate;border-spacing:0">
            <thead><tr>
              <th scope="col" class="ed-th" style="width:5%"><input type="checkbox" onchange="edCheckAll(this.checked)" aria-label="모두 선택"></th>
              <th scope="col" class="ed-th" style="width:13%">성함</th>
              <th scope="col" class="ed-th" style="width:12%">차량번호</th>
              <th scope="col" class="ed-th" style="width:13%">상태</th>
              <th scope="col" class="ed-th" style="width:17%">서명 시각</th>
              <th scope="col" class="ed-th" style="width:15%">서명 (누르면 크게)</th>
              <th scope="col" class="ed-th" style="width:14%">비고</th>
              <th scope="col" class="ed-th" style="width:11%"><br></th>
            </tr></thead>
            <tbody>${trs}</tbody>
          </table>
        </div>
        <p class="text-[12px] text-gray-500 leading-relaxed">대상은 게시 기간(오늘까지) 중 월임 배차가 있는 기사예요. 선 하나만 긋거나 점만 찍은 것처럼 보이는 서명은 주황 테두리와 '선만 그음?' 표시가 붙어요(참고용).</p>
      </section>`;
    }

    function edSelect(id) { ED.sel = id; ED.checked = new Set(); ED.filter = 'all'; ED.q = ''; edRender(); edLoadPng(); }
    function edListFilter(k) { ED.listFilter = k; edRender(); }
    function edFilter(k) { ED.filter = k; edRender(); }
    // 성함 검색 : 검색 칸은 그대로 두고 표 줄만 바꿈
    //  (칸까지 다시 그리면 한글 조합이 끊겨 '홍길동'이 'ㅎㅗㅇㄱㅣㄹㄷㅗㅇ'으로 들어감)
    function edSearch(v) {
      ED.q = v;
      const tb = document.querySelector('#edTableBox tbody');
      if (!tb) { edRender(); return; }
      const tmp = document.createElement('div'); tmp.innerHTML = edDetailHtml();
      const nb = tmp.querySelector('#edTableBox tbody');
      if (nb) tb.innerHTML = nb.innerHTML;
    }
    function edCheck(name, on) { on ? ED.checked.add(name) : ED.checked.delete(name); edRender(true); }
    function edCheckAll(on) {
      const item = edCur(); if (!item) return;
      const cur = item.n.current_version;
      ED.checked = new Set(on ? item.rows.filter(r => !r.excluded && (ED.filter === 'all' || edRowState(r, cur) !== 'signed' || ED.filter === 'signed' || ED.filter === 'suspect')).map(r => r.name) : []);
      edRender(true);
    }
    // ---------- 실시간 갱신 : 기사가 서명하면 F5 없이 바로 반영 ----------
    // · 서명관리 화면이 보이는 동안 5초마다 지금 고른 공지의 서명 현황, 30초마다 왼쪽 목록 전체를 다시 받음
    // · DB 실시간 알림(Supabase Realtime)이 켜져 있으면 서명 저장 즉시 반영 (꺼져 있으면 위 주기로만)
    // · 바뀐 게 있을 때만 다시 그림 · 성함 검색 칸에 입력 중이면 끝날 때까지 기다림 · 체크한 기사와 스크롤 위치는 그대로
    const ED_LIVE_MS = 5000, ED_LIVE_ALL_EVERY = 6;
    function edVisible() {
      const pane = document.getElementById('sfSignPane'), area = document.getElementById('safetyViewArea');
      return !!(pane && area && !pane.classList.contains('hidden') && !area.classList.contains('hidden') && !document.hidden);
    }
    const edRowsKey = (rows) => JSON.stringify((rows || []).map(r => [r.name, r.signature && r.signature.id, r.signature && r.signature.review, r.request && r.request.id, r.excluded ? 1 : 0]));
    function edLiveStart() {
      if (!ED.liveTimer) {
        ED.liveTick = 0;
        ED.liveTimer = setInterval(() => { if (edVisible()) edLiveTick(++ED.liveTick % ED_LIVE_ALL_EVERY === 0); }, ED_LIVE_MS);
        document.addEventListener('visibilitychange', () => { if (edVisible()) edLiveTick(true); });
      }
      if (!ED.liveCh && supabaseClient && supabaseClient.channel) {
        try {
          ED.liveCh = supabaseClient.channel('edu-sign-live')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'edu_signatures' }, () => edLiveKick(false))
            .on('postgres_changes', { event: '*', schema: 'public', table: 'edu_resign_requests' }, () => edLiveKick(false))
            .on('postgres_changes', { event: '*', schema: 'public', table: 'edu_notices' }, () => edLiveKick(true))
            .subscribe();
        } catch (e) { ED.liveCh = null; }
      }
    }
    function edLiveKick(all) {
      clearTimeout(ED.kickT);
      ED.kickT = setTimeout(() => { if (edVisible()) edLiveTick(true); else ED.liveStale = true; }, 400);
    }
    async function edLiveTick(all) {
      if (ED.loading || ED.liveBusy || !ED.loaded || !supabaseClient) return;
      ED.liveBusy = true;
      try {
        if (all || ED.liveStale) {                                   // 새 공지 · 바뀐 공지 · 내린 공지까지 보려면 목록 전체
          ED.liveStale = false;
          const { data: ns, error } = await supabaseClient.from('edu_notices').select('id,current_version,updated_at').is('deleted_at', null).limit(40);
          if (!error && Array.isArray(ns)) {
            const have = new Map(ED.list.map(x => [x.n.id, x.n]));
            const same = ns.length === have.size && ns.every(n => have.has(n.id) && have.get(n.id).current_version === n.current_version && have.get(n.id).updated_at === n.updated_at);
            if (!same) { ED.liveBusy = false; await edLoadQuiet(); return; }
          }
          for (const x of ED.list) { if (x.n.id !== ED.sel) await edLiveOne(x, false); }
        }
        const cur = edCur(); if (cur) await edLiveOne(cur, true);
        if (ED.liveDirty) edLiveRender();
      } catch (e) { console.warn('[서명관리] 실시간 갱신 실패', e); }
      finally { ED.liveBusy = false; }
    }
    async function edLiveOne(item, isCur) {
      const st = await supabaseClient.rpc('edu_status', { p_notice: item.n.id });
      if (st.error || !st.data) return;
      const rows = st.data.rows || [];
      if (edRowsKey(rows) === edRowsKey(item.rows)) return;
      if (isCur) {                                                    // 새로 서명한 기사 알림
        const before = new Set(item.rows.filter(r => r.signature).map(r => r.signature.id));
        const fresh = rows.filter(r => r.signature && !before.has(r.signature.id)).map(r => r.name);
        if (fresh.length) showToastNotification('서명관리', fresh.length === 1 ? `${fresh[0]} 기사님이 서명했어요.` : `${fresh[0]} 기사님 외 ${fresh.length - 1}명이 서명했어요.`, 'success');
      }
      item.rows = rows; ED.liveDirty = true;
    }
    function edLiveRender() {
      const q = document.querySelector('#sfSignPane input[type="search"]');
      if (q && document.activeElement === q) return;                  // 검색어 입력 중 → 다음 차례에
      ED.liveDirty = false; edRender(true); edLoadPng();
    }
    async function edLoadQuiet() {                                     // 공지가 새로 생기거나 바뀌었을 때 · 고른 공지와 체크는 유지
      const keepSel = ED.sel, keepChecked = ED.checked, keepFilter = ED.filter, keepQ = ED.q;
      await edLoad(true);
      if (ED.list.some(x => x.n.id === keepSel)) { ED.sel = keepSel; ED.checked = keepChecked; ED.filter = keepFilter; ED.q = keepQ; edRender(true); edLoadPng(); }
    }
    async function edRefreshCur() {
      const item = edCur(); if (!item) return;
      const st = await supabaseClient.rpc('edu_status', { p_notice: item.n.id });
      if (!st.error && st.data) item.rows = st.data.rows || [];
      const r = await supabaseClient.from('edu_notices').select('*').eq('id', item.n.id).maybeSingle();
      if (!r.error && r.data) item.n = r.data;
      edRender(true); edLoadPng();
    }

    // ---------- 대상 제외 · 다시 넣기 ----------
    async function edExclude(name, on) {
      const item = edCur(); if (!item) return;
      let ex = Array.isArray(item.n.excluded) ? item.n.excluded.filter(e => e && e.name !== name) : [];
      if (on) {
        const reason = prompt(`'${name}' 기사님을 이 교육 대상에서 뺄까요?\n사유를 적어 주세요 (예: 휴가, 퇴사). 서명부 비고에 남아요.`, '');
        if (reason === null) return;
        ex.push({ name, reason: reason.trim().slice(0, 60) || '사무실 판단', by: edWho(), at: new Date().toISOString() });
      }
      const { error } = await supabaseClient.from('edu_notices').update({ excluded: ex, updated_by: edWho() }).eq('id', item.n.id);
      if (error) { showToastNotification('저장 실패', dbErrorMessage(error), 'warning'); return; }
      ED.checked.delete(name);
      showToastNotification('서명관리', on ? `${name} 기사님을 대상에서 뺐어요.` : `${name} 기사님을 다시 대상에 넣었어요.`, 'success');
      edRefreshCur();
    }

    // ---------- 다시 서명 요청 ----------
    // 창은 서명관리 화면 밖(body)에 따로 둠 → 목록을 다시 그려도 쓰던 창이 지워지지 않음
    function edHost() {
      let h = document.getElementById('edModalHost');
      if (!h) {
        h = document.createElement('div'); h.id = 'edModalHost'; document.body.appendChild(h);
        // 바깥을 눌러 닫기는 누르기 시작한 곳과 뗀 곳이 모두 바깥일 때만 (글자를 드래그하다 바깥에서 떼면 닫히지 않게)
        h.addEventListener('mousedown', (e) => { ED.downOnBack = !!(e.target && e.target.dataset && e.target.dataset.edBack); });
        h.addEventListener('click', (e) => { if (e.target && e.target.dataset && e.target.dataset.edBack === '1' && ED.downOnBack) edCloseModal(); ED.downOnBack = false; });
        h.addEventListener('input', edDraftQueue); h.addEventListener('change', edDraftQueue);
      }
      return h;
    }
    // backdrop : true 면 바깥을 눌러 닫힘 (크게 보기) · 글을 쓰는 창(공지 작성 · 다시 서명 요청)은 바깥을 눌러도 닫히지 않음
    function edModal(html, maxW, backdrop) {
      const host = edHost();
      host.innerHTML = `<div data-ed-back="${backdrop ? '1' : '0'}" class="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
        <div class="bg-[#F2F2F7] rounded-[24px] shadow-2xl w-full max-h-[92vh] flex flex-col overflow-hidden" style="max-width:${maxW || 560}px" role="dialog" aria-modal="true">${html}</div></div>`;
    }
    function edCloseModal() { edDraftFlush(); const h = document.getElementById('edModalHost'); if (h) h.innerHTML = ''; ED.zoom = null; ED.edit = null; ED.sum = null; document.removeEventListener('keydown', edZoomKey, true); }
    function edModalHead(title, sub) {
      return `<div class="flex items-center justify-between gap-3 px-5 py-3.5 bg-white border-b border-gray-200/80">
        <div class="min-w-0"><h3 class="text-[17px] font-black text-gray-900">${title}</h3>${sub ? `<div class="text-[12px] text-gray-500 font-semibold truncate">${sub}</div>` : ''}</div>
        <button type="button" onclick="edCloseModal()" aria-label="닫기" class="w-9 h-9 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center flex-none"><i class="ph-bold ph-x"></i></button></div>`;
    }
    function edOpenResign(names) {
      const item = edCur(); if (!item) return;
      const list = (names || [...ED.checked]).filter(x => item.rows.some(r => r.name === x && !r.excluded));
      if (!list.length) { showToastNotification('서명관리', '다시 서명받을 기사를 먼저 골라 주세요.', 'info'); return; }
      ED.resign = list;
      const cur = item.n.current_version;
      const tag = (name) => { const r = item.rows.find(x => x.name === name), st = edRowState(r, cur); return `${edEsc(name)} · ${{ signed: '서명함', none: '미서명', old: '바뀌기 전 내용에만 서명', request: '이미 요청 중' }[st] || ''}`; };
      const inp = 'w-full px-3 py-2.5 rounded-xl bg-gray-100 text-[14px] font-semibold text-gray-900 outline-none';
      edModal(edModalHead('다시 서명 요청', edEsc(item.v.title)) + `
        <div class="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-3">
          <div class="bg-white rounded-[18px] p-3.5"><div class="text-[12px] font-extrabold text-gray-600 mb-2">요청할 기사 ${list.length}명</div>
            <div class="flex flex-wrap gap-1.5">${list.map(n => `<span class="px-2.5 py-1.5 rounded-full bg-purple-50 text-purple-700 text-[13px] font-extrabold">${tag(n)}</span>`).join('')}</div></div>
          <div class="bg-white rounded-[18px] p-3.5 flex flex-col gap-2.5">
            <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">사유 (기사님 화면에 보여요)
              <select id="edRsReason" class="${inp}" onchange="document.getElementById('edRsReasonTx').classList.toggle('hidden', this.value !== '__')">${ED_REASONS.map(t => `<option>${t}</option>`).join('')}<option value="__">직접 입력</option></select></label>
            <input id="edRsReasonTx" type="text" maxlength="100" placeholder="사유를 적어 주세요" class="hidden ${inp}">
            <div class="grid gap-2.5" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <div class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">요청일시<div class="px-3 py-2.5 rounded-xl bg-gray-100 text-[14px] text-gray-900 font-semibold">보낼 때 자동</div></div>
              <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">요청기간 (이 날까지)<input id="edRsDue" type="date" value="${edAddDays(edKst(), 3)}" min="${edKst()}" class="${inp}"></label>
            </div>
            <div class="px-3 py-2.5 rounded-xl bg-purple-50 border border-purple-100 text-[13px] text-gray-700 leading-relaxed">기사님 화면에는 <b class="text-purple-700">"다시 서명해주세요."</b>와 함께 사유, 요청일시, <b>요청기간 : yyyy.mm.dd 까지</b>로 보여요. 게시 기간이 지났어도 서명할 때까지 떠요. 이미 받은 서명 기록은 그대로 남고 새 서명을 따로 받아요.</div>
          </div>
        </div>
        <div class="flex justify-end gap-2 px-5 py-3 bg-white border-t border-gray-200/80">
          <button type="button" onclick="edCloseModal()" class="px-4 py-2.5 rounded-xl border border-gray-300 bg-white text-[13px] font-bold text-gray-700">취소</button>
          <button type="button" onclick="edSaveResign()" class="px-4 py-2.5 rounded-xl bg-[#AF52DE] text-white text-[13px] font-extrabold">${list.length}명에게 요청 보내기</button>
        </div>`);
    }
    async function edSaveResign() {
      const item = edCur(); if (!item || !ED.resign || !ED.resign.length) return;
      const sel = document.getElementById('edRsReason').value;
      const reason = (sel === '__' ? document.getElementById('edRsReasonTx').value : sel).trim();
      const due = document.getElementById('edRsDue').value || null;
      if (!reason) { showToastNotification('다시 서명 요청', '사유를 적어 주세요.', 'warning'); return; }
      showBusy('요청 보내는 중...');
      try {
        const now = new Date().toISOString(), who = edWho();
        const c = await supabaseClient.from('edu_resign_requests').update({ cancelled_at: now, cancelled_by: who + ' (새 요청)' })
          .eq('notice_id', item.n.id).in('driver_name', ED.resign).is('done_signature_id', null).is('cancelled_at', null);
        if (c.error) throw c.error;
        const { error } = await supabaseClient.from('edu_resign_requests').insert(ED.resign.map(name => ({ notice_id: item.n.id, driver_name: name, reason, due_date: due, requested_by: who })));
        if (error) throw error;
        hideBusy(); edCloseModal();
        showToastNotification('서명관리', `${ED.resign.length}명에게 다시 서명을 요청했어요.`, 'success');
        ED.checked = new Set(); edRefreshCur();
      } catch (e) { hideBusy(); showToastNotification('요청 실패', dbErrorMessage(e), 'warning'); }
    }
    async function edCancelReq(name) {
      const item = edCur(); if (!item) return;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from('edu_resign_requests').update({ cancelled_at: new Date().toISOString(), cancelled_by: edWho() })
          .eq('notice_id', item.n.id).eq('driver_name', name).is('done_signature_id', null).is('cancelled_at', null);
        if (error) { showToastNotification('취소 실패', dbErrorMessage(error), 'warning'); return; }
        showToastNotification('서명관리', `${name} 기사님 요청을 취소했어요.`, 'success');
        edRefreshCur();
      }, '요청 취소', `${name} 기사님께 보낸 다시 서명 요청을 취소할까요? 기사님 화면에서 공지가 사라져요.`);
    }

    // ---------- 서명 크게 보기 ----------
    function edZoomList() { const item = edCur(); return item ? item.rows.filter(r => r.signature).map(r => ({ name: r.name, sig: r.signature })) : []; }
    async function edOpenZoom(id) {
      const item = edCur(); if (!item) return;
      const list = edZoomList(), i = list.findIndex(x => x.sig.id === id); if (i < 0) return;
      ED.zoom = { i, scale: 2, past: [] };
      document.removeEventListener('keydown', edZoomKey, true); document.addEventListener('keydown', edZoomKey, true);
      edZoomRender();
      if (!ED.png.has(id)) await edLoadPng([id]);
      const name = list[i].name;
      const { data } = await supabaseClient.from('edu_signatures').select('id,notice_id,version,signed_at,sign_png').eq('driver_name', name).neq('id', id).order('signed_at', { ascending: false }).limit(3);
      if (ED.zoom && edZoomList()[ED.zoom.i] && edZoomList()[ED.zoom.i].sig.id === id) { ED.zoom.past = data || []; edZoomRender(); }
    }
    function edZoomKey(e) { if (!ED.zoom) return; if (e.key === 'Escape') { e.stopPropagation(); edCloseModal(); } else if (e.key === 'ArrowLeft') edZoomGo(-1); else if (e.key === 'ArrowRight') edZoomGo(1); }
    function edZoomGo(k) { if (!ED.zoom) return; const list = edZoomList(); const j = ED.zoom.i + k; if (j < 0 || j >= list.length) return; edOpenZoom(list[j].sig.id); }
    function edZoomScale(k) { if (!ED.zoom) return; ED.zoom.scale = Math.max(1, Math.min(6, +(ED.zoom.scale + k).toFixed(1))); edZoomRender(); }
    function edZoomRender() {
      const item = edCur(), z = ED.zoom; if (!item || !z) return;
      const list = edZoomList(), cur = list[z.i]; if (!cur) return;
      const s = cur.sig, m = s.meta || {}, sus = edSuspect(s), png = ED.png.get(s.id);
      const titleOf = (nid) => { const x = ED.list.find(y => y.n.id === nid); return x ? x.v.title : '다른 교육'; };
      const row = (k, v, warn) => `<span class="text-gray-600">${k}</span><b class="${warn ? 'text-amber-700' : 'text-gray-900'}">${v}</b>`;
      edModal(edModalHead(`${edEsc(cur.name)} 기사님 서명`, `${edEsc(item.v.title)}${s.version < item.n.current_version ? ' (바뀌기 전 내용)' : ''} · ${edWhen(s.signed_at)}${s.vehicle_no ? ' · ' + edEsc(s.vehicle_no) : ''}`) + `
        <div class="flex-1 min-h-0 flex flex-wrap gap-3 p-4 overflow-y-auto">
          <div class="flex-1 min-w-[280px] flex flex-col gap-2">
            <div class="relative rounded-[18px] bg-white ${sus ? 'border-2 border-[#FF9500]' : 'border border-gray-200'} overflow-auto" style="height:min(52vh,420px);background-image:linear-gradient(#F2F2F7 1px,transparent 1px),linear-gradient(90deg,#F2F2F7 1px,transparent 1px);background-size:24px 24px"
              id="edZoomBox" onwheel="event.preventDefault(); edZoomScale(event.deltaY < 0 ? 0.5 : -0.5)">
              <div style="width:${z.scale * 50}%;min-width:100%;height:${z.scale * 50}%;min-height:100%;display:flex;align-items:center;justify-content:center">
                ${png ? `<img src="${png}" alt="${edEsc(cur.name)} 서명 원본" style="width:100%;height:100%;object-fit:contain;image-rendering:auto">` : '<span class="text-gray-400 text-[13px]">불러오는 중…</span>'}
              </div>
              ${sus ? '<span class="absolute left-3 top-3 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 text-[12px] font-extrabold">선만 그은 서명으로 보여요</span>' : ''}
            </div>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[12px] text-gray-500">휠 · 버튼으로 확대, 끌어서 옮겨 보세요. 기사님이 쓴 그대로의 원본이에요.</span>
              <div class="flex items-center gap-1 bg-white border border-gray-200 rounded-xl p-1">
                <button type="button" onclick="edZoomScale(-0.5)" aria-label="축소" class="w-8 h-8 rounded-lg bg-gray-100 text-[16px]">−</button>
                <span class="min-w-[52px] text-center text-[12px] font-extrabold">${Math.round(z.scale * 100)}%</span>
                <button type="button" onclick="edZoomScale(0.5)" aria-label="확대" class="w-8 h-8 rounded-lg bg-gray-100 text-[16px]">+</button>
              </div>
            </div>
          </div>
          <div class="w-full sm:w-[260px] flex flex-col gap-2.5">
            <div class="bg-white rounded-[18px] p-3.5">
              <div class="text-[13px] font-black mb-2">자동 점검</div>
              ${m.strokes == null ? '<div class="text-[12px] text-gray-500">점검 정보가 없어요.</div>' : `<div class="grid gap-y-1.5 text-[13px]" style="grid-template-columns:1fr auto">
                ${row('획 수', `${m.strokes}획`, m.strokes <= 1)}
                ${row('세로 높이', (m.height_ratio ?? 0) < 0.12 ? '거의 없음' : `${Math.round((m.height_ratio || 0) * 100)}%`, (m.height_ratio ?? 1) < 0.12)}
                ${row('그린 시간', `${((m.ms || 0) / 1000).toFixed(1)}초`, (m.ms ?? 9999) < 400)}
              </div>`}
              <p class="mt-2 text-[12px] text-gray-500 leading-relaxed">참고용 표시예요. 맞는 서명인지는 직접 보고 정해 주세요.${s.review === 'ok' ? ' <b class="text-green-700">정상 확인함</b>' : ''}</p>
            </div>
            <div class="bg-white rounded-[18px] p-3.5">
              <div class="text-[13px] font-black mb-2">이 기사님의 지난 서명</div>
              ${(z.past || []).length ? z.past.map(p => `<div class="flex items-center gap-2 mb-1.5"><div class="w-[110px] h-[40px] rounded-lg border border-gray-200 bg-white flex items-center justify-center overflow-hidden flex-none"><img src="${p.sign_png}" alt="" class="max-w-full max-h-full object-contain"></div><span class="text-[12px] text-gray-500 min-w-0 truncate">${edEsc(titleOf(p.notice_id))} · ${edMd(edWhen(p.signed_at).replace(/\./g, '-'))}</span></div>`).join('') : '<div class="text-[12px] text-gray-400">지난 서명이 없어요.</div>'}
            </div>
            <div class="flex items-center justify-between gap-2"><button type="button" onclick="edZoomGo(-1)" ${z.i ? '' : 'disabled style="opacity:.4"'} class="w-10 h-10 rounded-xl border border-gray-300 bg-white text-[18px]" aria-label="이전 기사">‹</button>
              <span class="text-[12px] font-bold text-gray-500">${z.i + 1} / ${list.length}</span>
              <button type="button" onclick="edZoomGo(1)" ${z.i < list.length - 1 ? '' : 'disabled style="opacity:.4"'} class="w-10 h-10 rounded-xl border border-gray-300 bg-white text-[18px]" aria-label="다음 기사">›</button></div>
            <button type="button" onclick="edZoomResign()" class="h-11 rounded-[14px] bg-[#AF52DE] text-white text-[14px] font-extrabold">이 기사님께 다시 서명 요청</button>
            <button type="button" onclick="edReview(${s.id}, '${s.review === 'ok' ? 'suspect' : 'ok'}')" class="h-11 rounded-[14px] border border-gray-300 bg-white text-[14px] font-bold text-gray-900">${s.review === 'ok' ? '확인 표시 지우기 (다시 점검)' : '정상 서명으로 확인'}</button>
          </div>
        </div>`, 980, true);
      edZoomDrag();
    }
    // 크게 본 서명을 끌어서 옮기기 (마우스 · 손가락)
    function edZoomDrag() {
      const box = document.getElementById('edZoomBox'); if (!box) return;
      let st = null;
      box.style.cursor = 'grab';
      box.addEventListener('pointerdown', (e) => { st = { x: e.clientX, y: e.clientY, l: box.scrollLeft, t: box.scrollTop }; box.style.cursor = 'grabbing'; try { box.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ } });
      box.addEventListener('pointermove', (e) => { if (!st) return; box.scrollLeft = st.l - (e.clientX - st.x); box.scrollTop = st.t - (e.clientY - st.y); });
      const end = () => { st = null; box.style.cursor = 'grab'; };
      box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
      requestAnimationFrame(() => { box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2; box.scrollTop = (box.scrollHeight - box.clientHeight) / 2; });
    }
    function edZoomResign() { const cur = edZoomList()[ED.zoom ? ED.zoom.i : -1]; if (!cur) return; edCloseModal(); edOpenResign([cur.name]); }
    async function edReview(id, val) {
      const { error } = await supabaseClient.from('edu_signatures').update({ review: val, reviewed_by: edWho() }).eq('id', id);
      if (error) { showToastNotification('저장 실패', dbErrorMessage(error), 'warning'); return; }
      const item = edCur(); const r = item && item.rows.find(x => x.signature && x.signature.id === id); if (r) r.signature.review = val;
      showToastNotification('서명관리', val === 'ok' ? '정상 서명으로 표시했어요.' : '확인 표시를 지웠어요.', 'success');
      edRender(true); if (ED.zoom) edZoomRender();
    }

    // ---------- 교육 공지 만들기 · 고치기 ----------
    function edOpenEdit(id) {
      const item = id ? ED.list.find(x => x.n.id === id) : null;
      const n = item ? item.n : { start_date: edKst(), end_date: edAddDays(edKst(), 7), target_mode: 'auto', target_names: [], trainer: '', method: '서면 (모바일 공지)' };
      const v = item ? item.v : { title: '', content: '', photos: [], agree_items: ['위 안전 교육 내용을 읽고 이해했습니다.', '교육 내용대로 안전수칙을 지키겠습니다.'] };
      const signedCur = item ? item.rows.filter(r => r.signature && r.signature.version === n.current_version).length : 0;
      ED.edit = { draftKey: 'edu_draft_v1|' + (item ? `${n.id}|${n.current_version}` : 'new'), id: item ? n.id : null, photos: (Array.isArray(v.photos) ? v.photos : []).map(p => ({ id: p.path, path: p.path, thumbPath: p.thumb_path, dataUrl: p.url, thumb: p.thumb_url || p.url, name: p.name || '' })), pick: new Set(n.target_names || []), signedCur };
      const inp = 'w-full px-3 py-2.5 rounded-xl bg-gray-100 text-[14px] font-semibold text-gray-900 outline-none';
      const agree = [0, 1, 2].map(i => `<input type="text" id="edAgree${i}" maxlength="80" value="${edEsc((v.agree_items || [])[i] || '')}" placeholder="${i ? '동의 문구 (선택)' : '동의 문구 (필수)'}" class="${inp}">`).join('');
      const hist = item && item.versions.length > 1 ? `<div class="text-[12px] text-gray-500">내용 수정 기록: ${item.versions.map((x, i) => `${edMd(edWhen(x.created_at).replace(/\./g, '-'))} ${i ? '수정' : '처음 작성'}`).join(' · ')}</div>` : '';
      edModal(edModalHead(item ? '교육 공지 수정' : '새 교육 공지', '안전관리 › 서명관리 · 일반 공지와 업로드 설정은 따로 있어요') + `
        <div class="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-3">
          ${signedCur ? `<div class="flex gap-2.5 px-3.5 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-[13px] text-amber-900 leading-relaxed"><i class="ph-bold ph-lock-simple text-[18px] flex-none"></i><div><b>${signedCur}명이 서명해서 내용이 잠겨 있어요.</b> 제목 · 내용 · 사진 · 동의 문구를 바꾸면 새 내용으로 저장되고, 대상 전원이 다시 서명해요. 이전 서명은 기록으로 남아요. 게시 기간 · 대상만 바꾸면 다시 서명할 필요가 없어요.</div></div>` : ''}
          <div class="bg-white rounded-[18px] p-3.5 flex flex-col gap-2.5">
            <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">교육 제목<input id="edTitle" type="text" maxlength="120" value="${edEsc(v.title)}" class="${inp}"></label>
            <div class="grid gap-2.5" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">게시 시작 (서명 받기 시작)<input id="edStart" type="date" value="${edEsc(n.start_date)}" class="${inp}"></label>
              <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">게시 종료 (서명 마감)<input id="edEnd" type="date" value="${edEsc(n.end_date)}" class="${inp}"></label>
            </div>
            <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">교육 내용<textarea id="edContent" rows="7" maxlength="8000" class="${inp} leading-relaxed resize-y" style="font-family:inherit">${edEsc(v.content)}</textarea></label>
            <div class="flex items-center gap-2 flex-wrap"><span id="edPhotoCnt" class="text-[12px] font-extrabold text-gray-600 w-[72px]"></span><div id="edThumbs" class="flex gap-2 flex-wrap"></div>
              <label class="w-[52px] h-[52px] rounded-xl border border-dashed border-gray-300 bg-white text-gray-400 text-[20px] flex items-center justify-center cursor-pointer" aria-label="사진 추가">+<input type="file" accept="image/*" multiple class="hidden" onchange="edAddPhotos(this)"></label></div>
            <p class="text-[12px] text-gray-500">사진이 있으면 기사님이 사진을 모두 눌러 봐야 '확인하였습니다'가 켜져요.</p>
          </div>
          <div class="bg-white rounded-[18px] p-3.5 flex flex-col gap-2"><div class="text-[12px] font-extrabold text-gray-600">동의 문구 (기사님이 체크하는 항목, 1~3개)</div>${agree}</div>
          <div class="bg-white rounded-[18px] p-3.5 flex flex-col gap-2">
            <div class="text-[12px] font-extrabold text-gray-600">서명 대상</div>
            <label class="flex gap-2 items-center text-[13px] font-bold"><input type="radio" name="edTg" value="auto" ${n.target_mode !== 'pick' ? 'checked' : ''} onchange="edTgMode()">게시 기간 중 월임 배차가 있는 기사 전체</label>
            <label class="flex gap-2 items-center text-[13px] font-bold"><input type="radio" name="edTg" value="pick" ${n.target_mode === 'pick' ? 'checked' : ''} onchange="edTgMode()">기사 직접 고르기</label>
            <div id="edPickBox" class="${n.target_mode === 'pick' ? '' : 'hidden'} flex flex-wrap gap-1.5 max-h-[22vh] overflow-y-auto p-1">${(SF.drivers || []).map(d => d.name).concat((n.target_names || []).filter(x => !(SF.drivers || []).some(d => d.name === x))).sort((a, b) => a.localeCompare(b, 'ko')).map(nm => `<label class="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-gray-100 text-[12px] font-bold"><input type="checkbox" value="${edEsc(nm)}" ${ED.edit.pick.has(nm) ? 'checked' : ''} onchange="edPick(this)">${edEsc(nm)}</label>`).join('')}</div>
            <div class="grid gap-2.5 mt-1" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">교육 담당 (서명부에 표시)<input id="edTrainer" type="text" maxlength="40" value="${edEsc(n.trainer || '')}" class="${inp}"></label>
              <label class="flex flex-col gap-1 text-[12px] font-extrabold text-gray-600">교육 방법<input id="edMethod" type="text" maxlength="40" value="${edEsc(n.method || '서면 (모바일 공지)')}" class="${inp}"></label>
            </div>
          </div>
          ${hist}
        </div>
        <div class="flex justify-between items-center gap-2 px-5 py-3 bg-white border-t border-gray-200/80">
          ${item ? `<button type="button" onclick="edDelete(${n.id})" class="px-3.5 py-2.5 rounded-xl border border-red-200 bg-white text-[13px] font-bold text-[#FF3B30]">공지 내리기</button>` : '<span></span>'}
          <div class="flex gap-2"><button type="button" onclick="edCloseModal()" class="px-4 py-2.5 rounded-xl border border-gray-300 bg-white text-[13px] font-bold text-gray-700">취소</button>
          <button type="button" onclick="edSave()" class="px-4 py-2.5 rounded-xl bg-[#007AFF] text-white text-[13px] font-extrabold">저장</button></div>
        </div>`, 720);
      edThumbs();
      edDraftRestore();
    }
    // ---------- 작성 중인 내용 임시 저장 (이 컴퓨터 브라우저에만 · 저장하면 지움) ----------
    function edFormRead() {
      const g = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
      if (!ED.edit || !document.getElementById('edTitle')) return null;
      return { title: g('edTitle'), content: g('edContent'), start: g('edStart'), end: g('edEnd'), agree: [0, 1, 2].map(i => g('edAgree' + i)),
        mode: (document.querySelector('input[name="edTg"]:checked') || {}).value || 'auto', pick: [...ED.edit.pick], trainer: g('edTrainer'), method: g('edMethod'),
        photos: ED.edit.photos.filter(p => p.path).map(p => ({ id: p.id, path: p.path, thumbPath: p.thumbPath, dataUrl: p.dataUrl, thumb: p.thumb, name: p.name })), at: Date.now() };
    }
    function edDraftQueue() { if (!ED.edit) return; clearTimeout(ED.draftTimer); ED.draftTimer = setTimeout(edDraftFlush, 400); }
    function edDraftFlush() {
      clearTimeout(ED.draftTimer); if (!ED.edit || ED.edit.saved) return;
      const f = edFormRead(); if (!f) return;
      if (ED.edit.base && JSON.stringify({ ...f, at: 0 }) === JSON.stringify({ ...ED.edit.base, at: 0 })) { try { localStorage.removeItem(ED.edit.draftKey); } catch (e) { /* 무시 */ } return; }
      try { localStorage.setItem(ED.edit.draftKey, JSON.stringify(f)); } catch (e) { /* 저장 공간 부족 등은 무시 */ }
    }
    function edDraftRestore() {
      if (!ED.edit) return;
      ED.edit.base = edFormRead();
      let d = null; try { d = JSON.parse(localStorage.getItem(ED.edit.draftKey) || 'null'); } catch (e) { d = null; }
      if (!d || !d.at) return;
      const set = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
      set('edTitle', d.title); set('edContent', d.content); set('edStart', d.start); set('edEnd', d.end); (d.agree || []).forEach((v, i) => set('edAgree' + i, v));
      set('edTrainer', d.trainer); set('edMethod', d.method);
      const r = document.querySelector(`input[name="edTg"][value="${d.mode === 'pick' ? 'pick' : 'auto'}"]`); if (r) r.checked = true;
      ED.edit.pick = new Set(d.pick || []); document.querySelectorAll('#edPickBox input[type="checkbox"]').forEach(cb => { cb.checked = ED.edit.pick.has(cb.value); });
      edTgMode();
      if (Array.isArray(d.photos)) { const keepNew = ED.edit.photos.filter(p => !p.path); ED.edit.photos = d.photos.concat(keepNew).slice(0, 5); edThumbs(); }
      const body = document.querySelector('#edModalHost .overflow-y-auto');
      if (body) body.insertAdjacentHTML('afterbegin', `<div id="edDraftNote" class="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-blue-50 border border-blue-100 text-[13px] text-blue-900"><span>작성 중이던 내용을 불러왔어요 (${edEsc(edWhen(new Date(d.at).toISOString()))}). 새로 추가했던 사진은 다시 넣어 주세요.</span><button type="button" onclick="edDraftDiscard()" class="flex-none px-2.5 py-1.5 rounded-lg bg-white border border-blue-200 text-[12px] font-bold">처음 내용으로</button></div>`);
    }
    function edDraftDiscard() {
      if (!ED.edit) return; const id = ED.edit.id;
      try { localStorage.removeItem(ED.edit.draftKey); } catch (e) { /* 무시 */ }
      ED.edit.saved = true; const h = document.getElementById('edModalHost'); if (h) h.innerHTML = ''; ED.edit = null;
      edOpenEdit(id || undefined);
    }
    function edTgMode() { const pick = (document.querySelector('input[name="edTg"]:checked') || {}).value === 'pick'; document.getElementById('edPickBox').classList.toggle('hidden', !pick); }
    function edPick(cb) { cb.checked ? ED.edit.pick.add(cb.value) : ED.edit.pick.delete(cb.value); }
    function edThumbs() {
      const box = document.getElementById('edThumbs'); if (!box || !ED.edit) return;
      document.getElementById('edPhotoCnt').textContent = `사진 ${ED.edit.photos.length} / 5`;
      box.innerHTML = ED.edit.photos.map((p, i) => `<div class="relative"><img src="${edEsc(p.thumb || p.dataUrl)}" alt="교육 사진 ${i + 1}" class="w-[52px] h-[52px] rounded-xl object-cover border border-gray-200"><button type="button" onclick="edDelPhoto(${i})" aria-label="사진 빼기" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white text-[11px] flex items-center justify-center"><i class="ph-bold ph-x"></i></button></div>`).join('');
    }
    function edDelPhoto(i) { ED.edit.photos.splice(i, 1); edThumbs(); }
    function edAddPhotos(input) {
      const files = Array.from(input.files || []), remain = 5 - ED.edit.photos.length;
      if (remain <= 0) { showToastNotification('사진 한도', '사진은 5장까지 넣을 수 있어요.', 'warning'); input.value = ''; return; }
      files.slice(0, remain).forEach(f => { const rd = new FileReader(); rd.onload = (e) => { ED.edit.photos.push({ id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), dataUrl: e.target.result, name: f.name }); edThumbs(); }; rd.readAsDataURL(f); });
      input.value = '';
    }
    const edPhotoSer = (list) => list.map(p => ({ path: p.path, thumb_path: p.thumbPath, url: p.dataUrl, thumb_url: p.thumb, name: p.name || '' }));
    async function edSave() {
      const e = ED.edit; if (!e) return;
      const title = document.getElementById('edTitle').value.trim(), content = document.getElementById('edContent').value.trim();
      const start = document.getElementById('edStart').value, end = document.getElementById('edEnd').value;
      const agree = [0, 1, 2].map(i => document.getElementById('edAgree' + i).value.trim()).filter(Boolean);
      const mode = (document.querySelector('input[name="edTg"]:checked') || {}).value === 'pick' ? 'pick' : 'auto';
      const trainer = document.getElementById('edTrainer').value.trim() || null, method = document.getElementById('edMethod').value.trim() || '서면 (모바일 공지)';
      if (!title || !content || !start || !end) { showToastNotification('교육 공지', '제목, 기간, 내용을 모두 적어 주세요.', 'warning'); return; }
      if (end < start) { showToastNotification('교육 공지', '게시 종료일이 시작일보다 빨라요.', 'warning'); return; }
      if (!agree.length) { showToastNotification('교육 공지', '동의 문구를 하나 이상 적어 주세요.', 'warning'); return; }
      if (mode === 'pick' && !e.pick.size) { showToastNotification('교육 공지', '서명받을 기사를 골라 주세요.', 'warning'); return; }
      const item = e.id ? ED.list.find(x => x.n.id === e.id) : null;
      const who = edWho(), meta = { start_date: start, end_date: end, target_mode: mode, target_names: mode === 'pick' ? [...e.pick] : [], trainer, method, updated_by: who };
      const keyOf = (t, c, ph, ag) => JSON.stringify([t, c, (ph || []).map(p => p.path || p.url || p.dataUrl), ag]);
      const changed = !item || keyOf(item.v.title, item.v.content, (item.v.photos || []).map(p => ({ path: p.path })), item.v.agree_items) !== keyOf(title, content, e.photos.map(p => ({ path: p.path || p.dataUrl })), agree);
      const go = async () => {
        showBusy('저장 중...');
        const uploaded = [];
        try {
          let nid = e.id, ver = item ? item.n.current_version : 1;
          if (!item) {
            const r = await supabaseClient.from('edu_notices').insert(Object.assign({ created_by: who }, meta)).select('id').single();
            if (r.error) throw r.error; nid = r.data.id;
          }
          if (changed) {
            const photos = edPhotoSer(await incidentUploadPhotos('edu/' + nid, e.photos, uploaded));
            const row = { title, content, photos, agree_items: agree, created_by: who };
            if (!item) {
              const r = await supabaseClient.from('edu_notice_versions').insert(Object.assign({ notice_id: nid, version: 1 }, row)); if (r.error) throw r.error;
            } else if (e.signedCur) {
              ver = item.n.current_version + 1;
              const r = await supabaseClient.from('edu_notice_versions').insert(Object.assign({ notice_id: nid, version: ver }, row)); if (r.error) throw r.error;
            } else {
              const r = await supabaseClient.from('edu_notice_versions').update(row).eq('notice_id', nid).eq('version', ver);
              if (r.error) { if (/EDU_VERSION_LOCKED/.test(r.error.message || '')) throw new Error('방금 누군가 서명했어요. 창을 닫고 다시 열어 저장해 주세요.'); throw r.error; }
              const stale = (item.v.photos || []).flatMap(p => [p.path, p.thumb_path]).filter(x => x && !photos.some(q => q.path === x || q.thumb_path === x));
              if (stale.length) incidentRemoveFiles(stale);
            }
          }
          if (item) {
            const r = await supabaseClient.from('edu_notices').update(Object.assign({ current_version: ver }, meta)).eq('id', nid); if (r.error) throw r.error;
          }
          try { localStorage.removeItem(e.draftKey); } catch (x) { /* 무시 */ }
          e.saved = true; hideBusy(); edCloseModal();
          showToastNotification('교육 공지', !item ? '교육 공지를 만들었어요. 게시 기간이 되면 기사님 화면에 떠요.' : (changed && e.signedCur) ? '바뀐 내용으로 저장했어요. 대상 전원이 다시 서명해요.' : '저장했어요.', 'success');
          ED.sel = nid; edLoad(true);
        } catch (err) {
          hideBusy(); if (uploaded.length) incidentRemoveFiles(uploaded);
          showToastNotification('저장 실패', err && err.message && !err.code ? err.message : dbErrorMessage(err), 'warning');
        }
      };
      if (item && changed && e.signedCur) showConfirmModal(go, '바뀐 내용으로 저장', `이미 ${e.signedCur}명이 서명한 공지예요. 내용을 바꾸면 대상 전원이 다시 서명해야 해요. 계속할까요?`);
      else go();
    }
    function edDelete(id) {
      const item = ED.list.find(x => x.n.id === id); if (!item) return;
      const signed = item.rows.filter(r => r.signature).length;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from('edu_notices').update({ deleted_at: new Date().toISOString(), updated_by: edWho() }).eq('id', id);
        if (error) { showToastNotification('실패', dbErrorMessage(error), 'warning'); return; }
        edCloseModal(); showToastNotification('교육 공지', '공지를 내렸어요. 기사님 화면에 더 뜨지 않아요.', 'success');
        ED.sel = null; edLoad(true);
      }, '공지 내리기', signed ? `서명 ${signed}건이 있는 공지예요. 공지를 내려도 서명 기록은 지워지지 않고 보관돼요. 내릴까요?` : '이 교육 공지를 내릴까요? 기사님 화면에 더 뜨지 않아요.');
    }

    // ---------- 서명부 교육 요약 : 사람이 확인 · 고친 뒤 출력 ----------
    // · '때때 초안 받기'는 때때 글 읽기 요약(POST /api/text/summary, 때때 v1.26.12.094~)을 받아 넣음
    //    - 데스크탑 4B(model main)가 답하면 핵심을 짧게 다시 쓴 요약 → 600자까지
    //    - 노트북 2B(model sub)가 답하면 원문에서 고른 문장 + 안내(note) → 300자까지, 안내는 창에만 보이고 출력하지 않음
    //    - 서버 함수가 아직 text/summary 를 모르면(배포 전) 예전처럼 text/pick 으로 문장을 고름
    // · 때때 한 번에 2,000자 · 100줄까지 → 글을 나누어 보냄
    // · 직원 로그인 토큰(Authorization: Bearer)으로 부름 · 키를 코드에 넣지 않음 · 실패하면 직접 적기로
    // · 때때 초안은 '확인했어요'를 체크해야 출력 · 고친 요약은 이 브라우저에만 저장 (공지 · 판마다)
    const ED_SUM_MAX = 300, ED_SUM_MAX_MAIN = 600, ED_TTAE_MAX = 1900, ED_TTAE_LINES = 90, ED_TTAE_PER = 250;
    const ED_SUB_NOTE = '서브 모델(2B)로 동작되었어요. 추가 확인이 필요해요.';
    const edSumMax = (m) => (m && m.model === 'main') ? ED_SUM_MAX_MAIN : ED_SUM_MAX;
    // 서버에 남긴 초안의 모델 (draft_engine: 'text/summary:main' · 'text/summary:sub' · 예전 'ttae text/pick')
    const edModelOf = (eng) => /summary:main/.test(eng || '') ? 'main' : /summary:sub/.test(eng || '') ? 'sub' : 'pick';
    const edSumKey = (item) => `edu_sum_v1|${item.n.id}|${item.n.current_version}`;
    const edSumDefault = (item) => { const t = String(item.v.content || '').replace(/\s+/g, ' ').trim(); return t.length > 220 ? t.slice(0, 220) + '…' : t; };
    function edSumLoad(item) { try { const v = JSON.parse(localStorage.getItem(edSumKey(item)) || 'null'); if (v && typeof v.text === 'string') return v; } catch (e) { /* 무시 */ } return null; }
    function edSumSave(item, text, from) { try { localStorage.setItem(edSumKey(item), JSON.stringify({ text, from, model: (ED.sum && ED.sum.model) || 'pick', at: new Date().toISOString() })); } catch (e) { /* 저장 못 해도 출력은 됨 */ } }
    // 때때와 같은 문장 나누기 (ocr/text number_check sentences)
    const edSentences = (t) => String(t || '').split(/(?<=[가-힣)][.!?])\s+|\n+/).map(x => x.trim()).filter(x => /[\p{L}\p{N}_]/u.test(x));
    // 2,000자 · 100줄 안으로 묶음 (문장 단위 · 한 문장이 너무 길면 잘라 냄)
    function edTtaeChunks(text) {
      const out = []; let cur = [], len = 0;
      edSentences(text).forEach(sn => {
        const s1 = sn.length > ED_TTAE_MAX ? sn.slice(0, ED_TTAE_MAX) : sn;
        if (cur.length && (len + s1.length + 1 > ED_TTAE_MAX || cur.length >= ED_TTAE_LINES)) { out.push(cur.join('\n')); cur = []; len = 0; }
        cur.push(s1); len += s1.length + 1;
      });
      if (cur.length) out.push(cur.join('\n'));
      return out.map(t => ({ text: t, count: Math.max(1, Math.min(5, Math.round(t.length / ED_TTAE_PER))) }));
    }
    const ED_TTAE_MSG = { api_off: '때때 글 읽기가 지금 꺼져 있어요.', low_memory: '때때 노트북 메모리가 모자라요.', server_not_ready: '때때 노트북이 꺼져 있어요.', engine_unavailable: '때때 글 읽기가 아직 준비되지 않았어요.', busy: '때때가 바빠요. 잠시 뒤 다시 해 주세요.', login_required: '홈페이지에 다시 로그인해 주세요.', staff_only: '이 계정으로는 때때 글 읽기를 쓸 수 없어요.', engine_timeout: '때때가 너무 오래 걸렸어요.', engine_failed: '때때가 글을 읽지 못했어요.', feature_off: '관리자 설정 › API 관리에서 글 읽기가 꺼져 있어요.', no_key: '관리자 설정 › API 관리에 때때 API 키가 아직 없어요.', invalid_key: 'API 관리의 때때 키를 확인해 주세요.', key_not_allowed: 'API 관리의 키로는 글 읽기를 쓸 수 없어요.' };
    async function edTtaePick(text, onStep) {
      const conn = typeof ibLoadConn === 'function' ? await ibLoadConn() : { url: 'https://ttaettae-brain.jette-miryang.workers.dev' };
      const base = String((conn && conn.url) || 'https://ttaettae-brain.jette-miryang.workers.dev').replace(/\/$/, '');
      const ses = supabaseClient && supabaseClient.auth ? (await supabaseClient.auth.getSession()).data.session : null;
      if (!ses || !ses.access_token) throw Object.assign(new Error('login'), { code: 'login_required' });
      // 관리자 설정 › API 관리(서버 함수 ttae-api)가 있으면 그 길로 부름: 키는 서버 금고에, 스위치가 꺼져 있으면 안 부름
      //  서버 함수가 아직 없으면(배포 전) 예전처럼 직원 로그인 토큰으로 때때를 바로 부름
      const viaApi = !!(window.ttaeApi && window.ttaeApi.status && await window.ttaeApi.status());
      if (viaApi && !(await window.ttaeApi.on('text'))) throw Object.assign(new Error('off'), { code: 'feature_off' });
      const parts = edTtaeChunks(text), picked = [];
      for (let i = 0; i < parts.length; i++) {
        if (onStep) onStep(i + 1, parts.length);
        let r = { ok: true, status: 200 }, j = null;
        if (viaApi) {
          try { j = await window.ttaeApi.call('text/pick', { text: parts[i].text, count: parts[i].count }); }
          catch (e) { throw Object.assign(new Error('pick'), { code: e.code || 'network', msg: e.message }); }
        } else {
          const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 100000);
          try { r = await fetch(base + '/api/text/pick', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ses.access_token }, body: JSON.stringify({ text: parts[i].text, count: parts[i].count }), signal: ctl.signal }); }
          catch (e) { throw Object.assign(new Error('net'), { code: e.name === 'AbortError' ? 'engine_timeout' : 'network' }); } finally { clearTimeout(tm); }
          try { j = await r.json(); } catch (e) { /* 아래에서 처리 */ }
        }
        if (!r.ok || !j || j.error) throw Object.assign(new Error('pick'), { code: (j && j.error) || 'http_' + r.status, msg: j && j.message });
        (j.picked || []).slice().sort((a, b) => (a.no || 0) - (b.no || 0)).forEach(p => { if (p && typeof p.text === 'string' && parts[i].text.includes(p.text)) picked.push(p.text.trim()); });
      }
      return picked;
    }
    // 요약 받기 → { lines, model: 'main'|'sub'|'pick', note }
    async function edTtaeSummary(text, onStep) {
      const conn = typeof ibLoadConn === 'function' ? await ibLoadConn() : { url: 'https://ttaettae-brain.jette-miryang.workers.dev' };
      const base = String((conn && conn.url) || 'https://ttaettae-brain.jette-miryang.workers.dev').replace(/\/$/, '');
      const ses = supabaseClient && supabaseClient.auth ? (await supabaseClient.auth.getSession()).data.session : null;
      if (!ses || !ses.access_token) throw Object.assign(new Error('login'), { code: 'login_required' });
      const viaApi = !!(window.ttaeApi && window.ttaeApi.status && await window.ttaeApi.status());
      if (viaApi && !(await window.ttaeApi.on('text'))) throw Object.assign(new Error('off'), { code: 'feature_off' });
      const parts = edTtaeChunks(text), lines = [], models = [];
      let note = '';
      const old = async () => ({ lines: await edTtaePick(text, onStep), model: 'pick', note: '' });
      for (let i = 0; i < parts.length; i++) {
        if (onStep) onStep(i + 1, parts.length);
        let j = null;
        if (viaApi) {
          try { j = await window.ttaeApi.call('text/summary', { text: parts[i].text }); }
          catch (e) { if (e.code === 'not_found' && !i) return old(); throw Object.assign(new Error('summary'), { code: e.code || 'network', msg: e.message }); }
        } else {
          const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 110000);
          let r;
          try { r = await fetch(base + '/api/text/summary', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ses.access_token }, body: JSON.stringify({ text: parts[i].text }), signal: ctl.signal }); }
          catch (e) { throw Object.assign(new Error('net'), { code: e.name === 'AbortError' ? 'engine_timeout' : 'network' }); } finally { clearTimeout(tm); }
          try { j = await r.json(); } catch (e) { /* 아래에서 처리 */ }
          if (r.status === 404 && !i) return old();
          if (!r.ok || !j || j.error) throw Object.assign(new Error('summary'), { code: (j && j.error) || 'http_' + r.status, msg: j && j.message });
        }
        if (!j || j.error) throw Object.assign(new Error('summary'), { code: (j && j.error) || 'engine_failed' });
        (Array.isArray(j.lines) ? j.lines : []).forEach(l => { const t = l && typeof l.text === 'string' ? l.text.replace(/\s+/g, ' ').trim() : ''; if (t) lines.push(t); });
        models.push(j.model === 'main' ? 'main' : 'sub');
        if (!note && typeof j.note === 'string' && j.note.trim()) note = j.note.trim().slice(0, 120);
      }
      const model = models.length && models.every(m => m === 'main') ? 'main' : 'sub';
      return { lines, model, note: model === 'sub' ? (note || ED_SUB_NOTE) : note };
    }
    function edOpenPrint() {
      const item = edCur(); if (!item) return;
      const row = edSumRow(item), saved = edSumLoad(item);
      const model = row ? edModelOf(row.draft_engine) : 'pick', note = model === 'sub' ? ED_SUB_NOTE : '';
      if (row && row.summary) ED.sum = { text: row.summary, from: 'saved', ok: true, busy: false, msg: '', model, note: '' };
      else if (row && row.draft) ED.sum = { text: row.draft, from: 'ttae', ok: false, busy: false, msg: '', model, note };
      else ED.sum = { text: saved ? saved.text : edSumDefault(item), from: saved ? saved.from : 'auto', ok: !!saved && saved.from !== 'ttae', busy: false, msg: '', model: saved && saved.model || 'pick', note: '' };
      edSumRender();
    }
    function edSumRender() {
      const item = edCur(), m = ED.sum; if (!item || !m) return;
      const max = edSumMax(m), len = m.text.length, over = len > max, needOk = m.from === 'ttae';
      const canPrint = !m.busy && !over && (!needOk || m.ok);
      const note = m.from === 'ttae' ? `<div class="px-3 py-2.5 rounded-xl bg-orange-50 border border-orange-200 text-[13px] text-orange-900 leading-relaxed">${m.model === 'main' ? '<b>때때가 정리한 요약이에요.</b> 원문과 뜻이 같은지, 빠진 핵심이 없는지 읽어 보고 고친 뒤 출력해 주세요.' : '<b>때때가 원문에서 고른 문장이에요.</b> 빠진 핵심이 없는지 읽어 보고 고친 뒤 출력해 주세요.'}${m.note ? `<div class="mt-1.5 pt-1.5 border-t border-orange-200 text-[12px] text-orange-800">때때 안내: ${edEsc(m.note)} <span class="text-orange-600">(서명부에는 나오지 않아요)</span></div>` : ''}</div>`
        : m.from === 'saved' ? `<div class="text-[12px] text-gray-500">${edEsc(edSumWho(edSumRow(item)))} 확인한 요약이에요. 고쳐서 다시 출력할 수 있어요.</div>`
        : m.from === 'auto' ? '<div class="text-[12px] text-gray-500">지금은 교육 내용 앞부분이 들어가 있어요. 직접 고치거나 때때 초안을 받아 보세요.</div>' : '';
      edModal(edModalHead('서명부 출력', edEsc(item.v.title)) + `
        <div class="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-3">
          <div class="bg-white rounded-[18px] p-3.5 flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-2"><span class="text-[13px] font-extrabold text-gray-800">교육 내용 요약 <span class="text-gray-400 font-semibold">(서명부 첫 쪽에 들어가요)</span></span>
              <button type="button" onclick="edSumTtae()" ${m.busy ? 'disabled style="opacity:.5"' : ''} class="ios-btn-tap px-3 py-2 rounded-xl bg-orange-500 text-white text-[12px] font-extrabold flex-none">${m.busy ? edEsc(m.busy) : '때때 초안 받기'}</button></div>
            ${note}
            <textarea id="edSumTx" rows="6" oninput="edSumInput(this.value)" class="w-full px-3 py-2.5 rounded-xl bg-gray-100 text-[14px] text-gray-900 outline-none leading-relaxed resize-y ${m.from === 'ttae' && !m.ok ? 'ring-2 ring-orange-300' : ''}" style="font-family:inherit">${edEsc(m.text)}</textarea>
            <div class="flex items-center justify-between gap-2 text-[12px]"><span id="edSumMsg" class="${m.msg ? 'text-[#C2410C] font-bold' : 'text-gray-400'}">${edEsc(m.msg || '전문은 서명부 마지막 쪽에 그대로 붙어요.')}</span><span id="edSumCnt" class="${over ? 'text-[#FF3B30] font-extrabold' : 'text-gray-500 font-semibold'}">${len} / ${max}자</span></div>
            ${needOk ? `<label class="flex items-center gap-2 text-[13px] font-bold text-gray-800"><input type="checkbox" ${m.ok ? 'checked' : ''} onchange="edSumOk(this.checked)" class="w-4 h-4"> 요약을 읽고 확인했어요</label>` : ''}
          </div>
        </div>
        <div class="flex justify-between gap-2 px-5 py-3 bg-white border-t border-gray-200/80">
          <button type="button" onclick="edSumReset()" class="px-3 py-2.5 rounded-xl text-[13px] font-bold text-gray-500">앞부분으로 되돌리기</button>
          <div class="flex gap-2"><button type="button" onclick="edCloseModal()" class="px-4 py-2.5 rounded-xl border border-gray-300 bg-white text-[13px] font-bold text-gray-700">취소</button>
          <button type="button" id="edSumGo" onclick="edSumPrint()" ${canPrint ? '' : 'disabled style="opacity:.4"'} class="px-4 py-2.5 rounded-xl bg-[#007AFF] text-white text-[13px] font-extrabold">출력</button></div>
        </div>`, 620);
    }
    function edSumInput(v) {
      const m = ED.sum; if (!m) return;
      m.text = v; if (m.from === 'auto') m.from = 'hand';
      const max = edSumMax(m), over = v.length > max, c = document.getElementById('edSumCnt'), go = document.getElementById('edSumGo');
      if (c) { c.textContent = `${v.length} / ${max}자`; c.className = over ? 'text-[#FF3B30] font-extrabold' : 'text-gray-500 font-semibold'; }
      const can = !m.busy && !over && (m.from !== 'ttae' || m.ok);
      if (go) { go.disabled = !can; go.style.opacity = can ? '' : '.4'; }
    }
    function edSumOk(on) { if (!ED.sum) return; ED.sum.ok = !!on; edSumInput(ED.sum.text); }
    function edSumReset() { const item = edCur(); if (!item || !ED.sum) return; ED.sum = { text: edSumDefault(item), from: 'auto', ok: true, busy: false, msg: '', model: 'pick', note: '' }; try { localStorage.removeItem(edSumKey(item)); } catch (e) { /* 무시 */ } edSumRender(); }
    async function edSumTtae() {
      const item = edCur(), m = ED.sum; if (!item || !m || m.busy) return;
      m.busy = '때때가 읽는 중…'; m.msg = ''; edSumRender();
      try {
        const got = await edTtaeSummary(item.v.content, (i, n) => { if (ED.sum && n > 1) { ED.sum.busy = `때때가 읽는 중… ${i}/${n}`; edSumRender(); } });
        if (!ED.sum) return;
        if (!got.lines.length) { ED.sum.msg = '때때가 요약을 만들지 못했어요. 직접 적어 주세요.'; }
        else {
          Object.assign(ED.sum, { text: got.lines.join('\n'), from: 'ttae', ok: false, model: got.model, note: got.note });
          if (ED.sum.text.length > edSumMax(ED.sum)) ED.sum.msg = `${edSumMax(ED.sum)}자를 넘어요. 줄여 주세요.`;
          edSumUpsert(item, { draft: ED.sum.text.slice(0, 4000), draft_engine: 'text/summary:' + got.model, draft_error: null, draft_at: new Date().toISOString() });   // 다른 컴퓨터에서도 같은 초안
        }
      } catch (e) {
        if (!ED.sum) return;
        ED.sum.msg = (ED_TTAE_MSG[e.code] || (e.code === 'network' ? '때때에 연결하지 못했어요.' : '때때 초안을 받지 못했어요.')) + ' 직접 적어 주세요.';
      } finally { if (ED.sum) { ED.sum.busy = false; edSumRender(); } }
    }
    function edSumPrint() {
      const item = edCur(), m = ED.sum; if (!item || !m) return;
      const text = m.text.trim();
      if (text.length > edSumMax(m) || (m.from === 'ttae' && !m.ok)) return;
      if (m.from !== 'auto') { edSumSave(item, text, m.from === 'ttae' ? 'ttae_ok' : m.from); edSumConfirm(item, text, m.from); }
      edCloseModal(); ED.sum = null;
      edPrint(text);
    }

    // ---------- 교육 요약 서버 기록 (edu_summaries · supabase/edu_summaries.sql) ----------
    // · 공지를 저장하거나 서명관리를 열면, 요약이 없는 공지는 때때 초안을 뒤에서 자동으로 받아 서버에 남김 (누를 필요 없음)
    // · 서명부 출력 때 사람이 확인한 요약을 서버에 남김 → 다른 컴퓨터에서도 같은 요약
    // · 판 내용이 바뀌면(content_sha) 초안을 새로 받음 · 표가 아직 없으면 예전처럼 이 브라우저에만 저장
    ED.sumDb = null;                                  // null 모름 · true 표 있음 · false 표 없음
    ED.sumTried = new Set();
    const edSumKeyOf = (x) => `${x.n.id}|${x.n.current_version}|${x.v.content_sha || ''}`;
    function edSumRow(item) { const r = item && item.sumRow; return r && (!item.v.content_sha || r.content_sha === item.v.content_sha) ? r : null; }
    const edSumWho = (r) => r ? `${r.confirmed_by || ''}${r.confirmed_at ? ' · ' + edWhen(r.confirmed_at) : ''}`.replace(/^ · /, '') : '';
    function edSumTag(item) {
      const r = edSumRow(item); if (!r) return '';
      if (r.summary) return ' · <span class="text-green-700 font-bold">교육 요약 확인됨</span>';
      if (r.draft) return ' · <span class="text-orange-600 font-bold">때때 요약 초안 있음 (확인 전)</span>';
      return '';
    }
    const edNoTable = (e) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /edu_summaries/.test(e.message || '') && /(not exist|schema cache|could not find)/i.test(e.message || ''));
    async function edSumRows(list) {
      if (ED.sumDb === false || !list.length) return;
      const { data, error } = await supabaseClient.from('edu_summaries').select('*').in('notice_id', list.map(x => x.n.id));
      if (error) { if (edNoTable(error)) ED.sumDb = false; else console.warn('[서명관리] 교육 요약 불러오기 실패', error); return; }
      ED.sumDb = true;
      list.forEach(x => { x.sumRow = (data || []).find(r => r.notice_id === x.n.id && r.version === x.n.current_version) || null; });
    }
    async function edSumUpsert(item, patch) {
      if (ED.sumDb !== true) return false;
      const row = Object.assign({ notice_id: item.n.id, version: item.n.current_version, content_sha: item.v.content_sha || '' }, patch);
      const { data, error } = await supabaseClient.from('edu_summaries').upsert(row, { onConflict: 'notice_id,version' }).select('*').single();
      if (error) { if (edNoTable(error)) ED.sumDb = false; ED.sumErr = error; console.warn('[서명관리] 교육 요약 저장 실패', error); return false; }
      item.sumRow = data || Object.assign({}, item.sumRow || {}, row);
      return true;
    }
    // 서명부 출력 때: 사람이 확인한 요약
    async function edSumConfirm(item, text, from) {
      ED.sumErr = null;
      const ok = await edSumUpsert(item, { summary: text, summary_from: from === 'ttae' ? 'ttae' : from === 'saved' ? ((edSumRow(item) || {}).summary_from || 'hand') : 'hand', confirmed_by: edWho(), confirmed_at: new Date().toISOString() });
      if (ok) edRender(true);
      else if (ED.sumErr && ED.sumErr.code === '23514' && text.length > ED_SUM_MAX) showToastNotification('서명관리', `요약이 ${ED_SUM_MAX}자를 넘어 서버에는 남기지 못했어요. 이 컴퓨터에만 남겼어요.`, 'warning');
    }
    // 요약 · 초안이 없는(또는 내용이 바뀐) 공지는 뒤에서 때때 초안을 받아 둠 · 같은 공지는 이 화면에서 한 번만 시도
    function edSumAutoSoon() { clearTimeout(ED.sumAutoT); ED.sumAutoT = setTimeout(edSumAuto, 1500); }
    async function edSumAuto() {
      if (ED.sumDb !== true || ED.sumAutoBusy || !supabaseClient) return;
      // 예전 문장 고르기(text/pick) 초안만 있고 아직 확인 전이면 새 요약으로 다시 받음
      const todo = ED.list.filter(x => { const r = x.sumRow, same = r && r.content_sha === (x.v.content_sha || ''); return !ED.sumTried.has(edSumKeyOf(x)) && !(same && (r.summary || (r.draft && edModelOf(r.draft_engine) !== 'pick'))); });
      if (!todo.length) return;
      if (!(window.ttaeApi && window.ttaeApi.on && await window.ttaeApi.on('text').catch(() => false))) return;   // API 관리에서 글 읽기가 꺼져 있으면 받지 않음
      ED.sumAutoBusy = true;
      try {
        for (const x of todo) {
          ED.sumTried.add(edSumKeyOf(x));
          const stale = x.sumRow && x.sumRow.content_sha !== (x.v.content_sha || '');
          const reset = stale ? { summary: null, summary_from: null, confirmed_by: null, confirmed_at: null } : {};
          try {
            const got = await edTtaeSummary(x.v.content);
            if (!got.lines.length) { if (!(x.sumRow && x.sumRow.draft)) await edSumUpsert(x, Object.assign({ draft: null, draft_error: 'empty', draft_at: new Date().toISOString() }, reset)); continue; }
            await edSumUpsert(x, Object.assign({ draft: got.lines.join('\n').slice(0, 4000), draft_engine: got.model === 'pick' ? 'ttae text/pick' : 'text/summary:' + got.model, draft_error: null, draft_at: new Date().toISOString() }, reset));
          } catch (e) {
            await edSumUpsert(x, Object.assign({ draft_error: String(e.code || 'error').slice(0, 60) }, reset));   // 예전 초안이 있으면 그대로 둠
            if (['feature_off', 'no_key', 'invalid_key', 'login_required', 'api_off'].includes(e.code)) break;   // 다른 공지도 같은 이유로 안 될 것
          }
        }
      } finally { ED.sumAutoBusy = false; }
      ED.liveDirty = true; edLiveRender();                             // 검색어 입력 중이면 다음 차례에 그림
    }

    // ---------- 출력 · 엑셀 ----------
    function edRowsForOut(item) {
      const cur = item.n.current_version, carOf = (name) => { const d = (SF.drivers || []).find(x => x.name === name); return d ? d.car : ''; };
      return item.rows.slice().sort((a, b) => (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) || a.name.localeCompare(b.name, 'ko')).map(r => {
        const st = edRowState(r, cur), s = r.signature, ok = st === 'signed';
        const note = r.excluded ? `대상 제외: ${r.excluded.reason || ''}` : st === 'request' ? `다시 요청 중${r.request.due_date ? ` (${edYmd(r.request.due_date)} 까지)` : ''}` : st === 'old' ? '바뀌기 전 내용에만 서명' : ok && s.by_request ? '다시 요청 후 서명' : '';
        return { name: r.name, car: (s && s.vehicle_no) || carOf(r.name), when: ok ? edWhen(s.signed_at) : '', sigId: ok ? s.id : null, state: { signed: '서명', none: '미서명', old: '미서명', request: '다시 요청 중', excluded: '대상 제외' }[st], ver: s ? s.version : '', note, exReason: r.excluded ? (r.excluded.reason || '') : '' };
      });
    }
    // 서명부 비고칸 : 대상 제외 사유만 넣고 그 밖에는 비움 (다시 요청 · 바뀌기 전 내용은 화면과 엑셀에만)
    async function edPrint(summary) {
      const item = edCur(); if (!item) return;
      const sumText = typeof summary === 'string' ? summary : edSumDefault(item);
      const rows = edRowsForOut(item), need = rows.map(r => r.sigId).filter(id => id && !ED.png.has(id));
      if (need.length) await edLoadPng(need);
      const c = edStats(item), per = 22, pages = [];
      for (let i = 0; i < Math.max(rows.length, 1); i += per) pages.push(rows.slice(i, i + per));
      const total = pages.length + 1, printed = edWhen(new Date().toISOString());
      const head = (pi) => `<div class="hd"><h1>안전교육 서명부</h1><span>${edEsc(item.n.method || '서면 (모바일 공지)')}</span></div>
        <table class="info"><tbody>
          <tr><th style="width:16%">교육명</th><td style="width:50%">${edEsc(item.v.title)}</td><th style="width:14%">교육 방법</th><td style="width:20%">${edEsc(item.n.method || '')}</td></tr>
          <tr><th>교육 기간</th><td>${edYmd(item.n.start_date)} ~ ${edYmd(item.n.end_date)}</td><th>교육 담당</th><td>${edEsc(item.n.trainer || '')}</td></tr>
          <tr><th>대상 / 서명</th><td>대상 ${c.target}명 · 서명 ${c.signed}명 · 미서명 ${c.none + c.request}명</td><th>출력</th><td>${printed}</td></tr>
        </tbody></table>
        ${pi === 0 ? `<div class="sum${sumText.length > ED_SUM_MAX ? ' long' : ''}"><b>교육 내용 요약</b> · ${edEsc(sumText.split(/\n+/).map(x => x.trim()).filter(Boolean).join(' · '))} <span class="g">(전문은 마지막 쪽에 붙임)</span></div>` : ''}`;
      const body = pages.map((pg, pi) => `<section class="page">${head(pi)}
        <table class="sg"><thead><tr><th style="width:7%">번호</th><th style="width:15%">성명</th><th style="width:16%">차량번호</th><th style="width:16%">서명 일시</th><th style="width:20%">서명</th><th style="width:26%">비고</th></tr></thead><tbody>
        ${Array.from({ length: per }, (_, k) => { const r = pg[k], no = pi * per + k + 1; if (!r) return `<tr><td class="c">${no}</td><td></td><td></td><td></td><td></td><td></td></tr>`;
          const png = r.sigId && ED.png.get(r.sigId);
          return `<tr><td class="c">${no}</td><td>${edEsc(r.name)}</td><td>${edEsc(r.car)}</td><td>${edEsc(r.when)}</td><td class="c">${png ? `<img src="${png}" alt="">` : (r.state === '서명' ? '' : `<span class="g">${edEsc(r.state)}</span>`)}</td><td class="n">${edEsc(r.exReason)}</td></tr>`; }).join('')}
        </tbody></table>
        <div class="ft"><span>서명은 본인이 휴대폰으로 직접 입력함 · 서명 일시는 서버 기준</span><span>${pi + 1} / ${total}쪽</span></div></section>`).join('')
        + `<section class="page full">${head(1)}<h2>교육 내용 전문</h2><div class="txt">${edEsc(item.v.content)}</div>
        <div class="agree"><b>동의 문구</b>${(item.v.agree_items || []).map(t => `<div>☑ ${edEsc(t)}</div>`).join('')}</div><div class="ft"><span>내용 확인값 ${edEsc((item.v.content_sha || '').slice(0, 12))}</span><span>${total} / ${total}쪽</span></div></section>`;
      const w = window.open('', '_blank');
      if (!w) { showToastNotification('출력', '팝업이 막혀 있어요. 이 사이트의 팝업을 허용해 주세요.', 'warning'); return; }
      w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>안전교육 서명부 - ${edEsc(item.v.title)}</title><style>
        @page { size: A4; margin: 0; }
        * { box-sizing: border-box; } body { margin: 0; font-family: Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; color: #111; background: #eee; }
        .page { width: 210mm; height: 297mm; padding: 11mm 12mm 10mm; margin: 0 auto 8mm; background: #fff; display: flex; flex-direction: column; gap: 3.5mm; page-break-after: always; overflow: hidden; }
        .page:last-child { page-break-after: auto; }
        .hd { display: flex; justify-content: space-between; align-items: flex-end; } .hd h1 { margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; } .hd span { font-size: 12px; color: #444; }
        table { width: 100%; border-collapse: collapse; } .info th, .info td { border: 1px solid #333; padding: 6px 8px; font-size: 12.5px; text-align: left; } .info th { background: #f1f1f1; }
        .sum { border: 1px solid #333; padding: 7px 9px; font-size: 12px; line-height: 1.55; } .sum.long { font-size: 11px; line-height: 1.45; padding: 5px 8px; }
        .sg th, .sg td { border: 1px solid #333; height: 30px; padding: 0 7px; font-size: 12.5px; vertical-align: middle; } .sg thead th { background: #f1f1f1; height: 30px; }
        .sg td.c { text-align: center; } .sg td.n { font-size: 11.5px; } .sg img { height: 26px; max-width: 120px; object-fit: contain; vertical-align: middle; } .g { color: #666; font-size: 11.5px; }
        .ft { margin-top: auto; display: flex; justify-content: space-between; font-size: 11.5px; color: #444; }
        .full h2 { margin: 2mm 0 0; font-size: 16px; } .txt { font-size: 13px; line-height: 1.75; white-space: pre-wrap; word-break: keep-all; } .agree { border-top: 1px solid #ccc; padding-top: 3mm; font-size: 12.5px; line-height: 1.7; }
        @media print { body { background: #fff; } .page { margin: 0; } }
      </style></head><body>${body}<script>window.onload = function () { setTimeout(function () { window.print(); }, 300); };<\/script></body></html>`);
      w.document.close();
    }
    function edExcel() {
      const item = edCur(); if (!item) return;
      if (typeof XLSX === 'undefined') { showToastNotification('엑셀', '엑셀 도구를 불러오지 못했어요. 새로고침 후 다시 해 주세요.', 'warning'); return; }
      const rows = edRowsForOut(item).map((r, i) => ({ 번호: i + 1, 성명: r.name, 차량번호: r.car, 상태: r.state, 서명일시: r.when, 비고: r.note }));
      const ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '서명 현황');
      XLSX.writeFile(wb, `교육서명_${item.v.title.replace(/[\\/:*?"<>|]/g, '').slice(0, 30)}_${edKst()}.xlsx`);
    }
