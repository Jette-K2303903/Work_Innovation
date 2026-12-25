// 안전관리 (월임 차량 사진 · 예외 · 기사 검색 · 미업로드 되돌리기 · 중복 의심 검증 · 활동 기록 · 설정 · 주간 보고) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // ===== 안전관리 (월임 차량 사진 · safety_uploads) =====
    //  달성률 = (사진 올린 날 + 예외 인정일) ÷ 그 기사의 월임 배차일 (오늘까지 · 완전 제외 기간과 '중복 확정' 업로드는 빠짐)
    //  ※ 기사 페이지(safety/safety-module.js calc)와 서버 주간 통계(safety_week_stats)도 같은 규칙
    const SF = { tab: 'home', ym: '', drivers: [], uploads: [], excs: [], disp: new Map(), sel: null, q: '', timer: 0, dispatchDate: '', exSel: new Set(), exQ: '', exStart: '', exDays: '1', exReason: '', exMemo: '', dupQ: [], dupIdx: 0 };
    const SF_TARGET = 85, SF_TABLE = 'safety_uploads';
    const sfKst = (d) => (d || new Date()).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    // 기사님 공유 주소 = Cloudflare(무료 · 무제한) · 관리자 미리보기(같은 사이트 안에서만 관리자 확인 가능)는 Render 의 /safety/ 그대로
    const SF_PUBLIC_URL = 'https://driver-safety.jette-miryang.workers.dev/';
    const sfUrl = () => new URL('safety/', location.href).href;
    function showSafetyView() {
      if (!(typeof navCanAny === 'function' ? navCanAny('menu-safety-') : (isLoggedIn && currentRole === 'office'))) { showToastNotification('접근 제한', '사무실 담당자 로그인 후 이용할 수 있습니다.', 'warning'); return; }
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));
      document.getElementById('safetyViewArea').classList.remove('hidden');
      headerPageTitle.textContent = '안전관리';
      if (!SF.ym) SF.ym = sfKst().slice(0, 7);
      sfSwitch(SF.tab || 'home');
      sfLoad(true);
      if (!SF.timer) SF.timer = setInterval(() => { const v = document.getElementById('safetyViewArea'); if (v && !v.classList.contains('hidden') && !document.hidden) sfLoad(false); }, 60000);
    }
    function sfSwitch(t) {
      SF.tab = ['home', 'driver', 'sign', 'center'].includes(t) ? t : 'home';
      document.querySelectorAll('#sfTabs [data-sf-tab]').forEach(b => b.classList.toggle('active', b.dataset.sfTab === SF.tab));
      document.getElementById('sfHomePane').classList.toggle('hidden', SF.tab !== 'home');
      document.getElementById('sfDriverPane').classList.toggle('hidden', SF.tab !== 'driver');
      document.getElementById('sfCenterPane').classList.toggle('hidden', SF.tab !== 'center');
      document.getElementById('sfSignPane').classList.toggle('hidden', SF.tab !== 'sign');
      if (SF.tab === 'sign' && typeof edLoad === 'function') edLoad(false);                 // 서명관리 (assets/js/edu-sign.js)
      if (SF.tab === 'driver') { document.getElementById('sfDriverUrl').textContent = SF_PUBLIC_URL; sfRenderDriverList(); sfRenderPhotos(); sfRenderExc(); }
    }
    function sfMonth(k) {
      const [y, m] = SF.ym.split('-').map(Number), d = new Date(y, m - 1 + k, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (ym > sfKst().slice(0, 7)) { showToastNotification('안전관리', '앞으로의 달은 볼 수 없어요.', 'info'); return; }
      SF.ym = ym; sfLoad(true);
    }
    async function sfLoadDrivers() {                                         // 최근 배차일의 월임 차량 기사 (기사 페이지 로그인과 같은 기준)
      const { data: dd } = await supabaseClient.from('dispatch_data').select('delivery_date').order('delivery_date', { ascending: false }).limit(1);
      if (!dd || !dd.length) return [];
      SF.dispatchDate = dd[0].delivery_date;
      const rows = [];
      for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await supabaseClient.from('dispatch_data').select('id, driver_name, vehicle_no').eq('delivery_date', SF.dispatchDate).eq('vehicle_type', '월임').order('id').range(from, from + 999);
        if (error) throw error;
        rows.push(...(data || [])); if (!data || data.length < 1000) break;
      }
      const map = new Map();
      rows.forEach(r => { const n = String(r.driver_name || '').trim(); if (n && r.vehicle_no) map.set(n, { name: n, car: String(r.vehicle_no).trim() }); });
      return [...map.values()];
    }
    // 기사별 월임 배차일 (서버 함수 safety_dispatch_days) → Map(기사명 → { dates:Set, car })
    async function sfLoadDisp(from, to) {
      const map = new Map();
      for (let k = 0; k < 100000; k += 1000) {
        const { data, error } = await supabaseClient.rpc('safety_dispatch_days', { p_from: from, p_to: to, p_driver: null }).range(k, k + 999);
        if (error) throw error;
        (data || []).forEach(r => { const n = String(r.driver_name || '').trim(); if (!n) return; if (!map.has(n)) map.set(n, { dates: new Set(), car: '' }); const o = map.get(n); o.dates.add(String(r.d).slice(0, 10)); if (r.vehicle_no) o.car = String(r.vehicle_no).trim(); });
        if (!data || data.length < 1000) break;
      }
      return map;
    }
    const SF_UP_COLS = 'id, driver_name, vehicle_no, upload_date, photo_urls, photo_count, photo_meta, dup_status, dup_matches, dup_reviewed_by, dup_reviewed_at, photos_purged_at, created_at';
    async function sfLoadUploads(from, to) {
      const out = [];
      for (let k = 0; k < 50000; k += 1000) {
        const { data, error } = await supabaseClient.from(SF_TABLE).select(SF_UP_COLS).gte('upload_date', from).lte('upload_date', to).order('created_at', { ascending: false }).range(k, k + 999);
        if (error) throw error;
        out.push(...(data || [])); if (!data || data.length < 1000) break;
      }
      return out;
    }
    let sfLoading = false;
    async function sfLoad(force) {
      if (sfLoading || !supabaseClient) return; sfLoading = true;
      const [y, m] = SF.ym.split('-').map(Number), last = new Date(y, m, 0).getDate(), today = sfKst();
      const mEnd = `${SF.ym}-${String(last).padStart(2, '0')}`;
      document.getElementById('sfMonthLabel').textContent = `${y}년 ${m}월`;
      try {
        if (force || !SF.drivers.length) SF.drivers = await sfLoadDrivers();
        SF.uploads = await sfLoadUploads(`${SF.ym}-01`, mEnd);
        try { SF.disp = await sfLoadDisp(`${SF.ym}-01`, mEnd < today ? mEnd : today); } catch (e) { console.warn('[안전관리] 배차일 불러오기 실패', e); }
        try { SF.excs = await sfLoadExcs(); } catch (e) { SF.excs = SF.excs || []; console.warn('[안전관리] 예외 불러오기 실패', e); }
      } catch (e) { showToastNotification('안전관리', '불러오지 못했어요: ' + dbErrorMessage(e), 'warning'); }
      finally { sfLoading = false; }
      sfRender();
    }
    // ----- 예외 (safety_exceptions) -----
    //  days    : start_date ~ end_date (1~30일) → 그 날은 사진을 올린 것으로 인정
    //  exclude : start_date ~ end_date(없으면 계속) → 그 날은 배차일에서 빠짐 · 지금 제외 중이면 '제외' (미달 판정 안 함)
    const SF_EXC_TABLE = 'safety_exceptions';
    const SF_EXC_REASONS = ['휴무', '연차', '부상·병가', '차량 정비', '교육', '기타'];
    const sfIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const sfAddDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return sfIso(d); };
    const sfExcHit = (e, iso) => e.start_date <= iso && (!e.end_date || e.end_date >= iso);
    // 기사별 : 배차일 · 올린 날 · 예외 · 달성률 · 중복 의심/확정
    //  기사 목록 = 이 달 월임 배차가 있었던 기사 (이번 달이면 최근 배차의 월임 기사도 포함)
    function sfStats(ym, uploads, drivers, excs, disp) {
      excs = excs || SF.excs || []; disp = disp || SF.disp || new Map();
      const today = sfKst(), cur = ym === today.slice(0, 7), by = new Map();
      const lastDay = cur ? today : `${ym}-${String(new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate()).padStart(2, '0')}`;
      const mk = (name, car, gone) => ({ name, car: car || '', count: 0, photos: 0, dates: new Set(), sus: 0, conf: 0, last: '', gone: !!gone });
      if (cur) (drivers || []).forEach(d => by.set(d.name, mk(d.name, d.car)));
      disp.forEach((o, name) => { if ([...o.dates].some(d => d.slice(0, 7) === ym)) { if (!by.has(name)) by.set(name, mk(name, o.car, cur)); else if (!by.get(name).car) by.get(name).car = o.car; } });
      (uploads || []).filter(u => String(u.upload_date).slice(0, 7) === ym).forEach(u => {
        if (!by.has(u.driver_name)) by.set(u.driver_name, mk(u.driver_name, u.vehicle_no, true));
        const s = by.get(u.driver_name); s.count++; s.photos += u.photo_count || (u.photo_urls || []).length; if (u.created_at > s.last) s.last = u.created_at;
        if (u.dup_status === 'confirmed') s.conf++; else s.dates.add(u.upload_date);
        if (u.dup_status === 'suspect') s.sus++;
        if (!s.car && u.vehicle_no) s.car = u.vehicle_no;
      });
      return [...by.values()].map(s => {
        const o = disp.get(s.name), dispDates = new Set(o ? [...o.dates].filter(d => d.slice(0, 7) === ym && d <= today) : []);
        const opList = [...dispDates].sort(), op = opList.length;
        const mine = excs.filter(e => e.driver_name === s.name);
        const exclRows = mine.filter(e => e.kind === 'exclude'), dayRows = mine.filter(e => e.kind === 'days');
        const eff = opList.filter(d => !exclRows.some(e => sfExcHit(e, d)));             // 완전 제외 날을 뺀 배차일
        const excDates = new Set(eff.filter(d => !s.dates.has(d) && dayRows.some(e => sfExcHit(e, d))));
        const upDays = eff.filter(d => s.dates.has(d)).length, credit = upDays + excDates.size;
        const excluded = exclRows.some(e => sfExcHit(e, lastDay)) || (op > 0 && !eff.length);
        return { ...s, dispDates, upDays, excDays: excDates.size, excDates, days: credit, op: eff.length, opAll: op, excluded, excRows: mine,
          pct: eff.length ? Math.min(100, Math.round(credit / eff.length * 100)) : 0 };
      }).sort((a, b) => (a.excluded - b.excluded) || ((!a.op) - (!b.op)) || a.pct - b.pct || a.name.localeCompare(b.name, 'ko'));
    }
    async function sfLoadExcs() {
      const { data, error } = await supabaseClient.from(SF_EXC_TABLE).select('*').order('start_date', { ascending: false }).limit(5000);
      if (error) throw error;
      return data || [];
    }
    function sfRender() {
      const st = sfStats(SF.ym, SF.uploads, SF.drivers), today = sfKst(), cur = SF.ym === today.slice(0, 7);
      const judged = st.filter(s => !s.excluded && s.op), n = st.length, nj = judged.length;
      const avg = nj ? Math.round(judged.reduce((a, s) => a + s.pct, 0) / nj) : 0, under = judged.filter(s => s.pct < SF_TARGET).length, nEx = st.filter(s => s.excluded).length;
      const todayDisp = cur ? judged.filter(s => s.dispDates.has(today)) : [];
      const todayN = todayDisp.filter(s => s.dates.has(today) || s.excDates.has(today)).length;
      const sus = SF.uploads.filter(u => u.dup_status === 'suspect' && String(u.upload_date).slice(0, 7) === SF.ym).length;
      const totalDisp = st.reduce((a, s) => a + s.opAll, 0);
      document.getElementById('sfMeta').textContent = `월임 배차 기사 ${n}명 · ${cur ? '오늘까지' : '월 전체'} 배차 ${totalDisp}건 기준${SF.dispatchDate ? ` · 최근 배차 ${SF.dispatchDate}` : ''}`;
      const tile = (label, val, cls, click) => `<div ${click ? `role="button" onclick="${click}"` : ''} class="rounded-2xl ${click ? 'bg-amber-50 border-amber-200 cursor-pointer hover:bg-amber-100' : 'bg-gray-50 border-gray-100'} border px-3 py-2.5"><div class="text-[12px] font-bold ${click ? 'text-amber-700' : 'text-gray-500'}">${label}</div><div class="text-[20px] font-extrabold ${cls || 'text-gray-900'}">${val}</div></div>`;
      document.getElementById('sfSummary').innerHTML = tile('기사', `${n}명${nEx ? `<span class="text-[12px] font-bold text-gray-400"> · 제외 ${nEx}</span>` : ''}`) + tile('평균 달성률', `${avg}%`, avg >= SF_TARGET ? 'text-[#1E8E3E]' : 'text-[#C2410C]') + tile('85% 미달', `${under}명`, under ? 'text-[#FF3B30]' : 'text-gray-900')
        + tile(cur ? '오늘 올린 기사' : '총 업로드', cur ? `${todayN} / ${todayDisp.length}명` : `${st.reduce((a, s) => a + s.count, 0)}번`)
        + (sus ? tile('중복 의심 · 검증하기', `${sus}건`, 'text-[#B45309]', 'sfOpenDup()') : tile('중복 의심', '0건'));
      const hq = (SF.hq || '').trim().toLowerCase(), shown = hq ? st.filter(s => s.name.toLowerCase().includes(hq) || String(s.car || '').toLowerCase().includes(hq)) : st;
      document.getElementById('sfCards').innerHTML = !n ? '' : !shown.length ? `<div class="col-span-full bg-white rounded-[22px] border border-gray-200/80 p-10 text-center text-[13px] text-gray-400">'${svEsc(SF.hq)}' 검색 결과가 없어요.</div>` : shown.map(s => {
        const ok = s.excluded || s.pct >= SF_TARGET || !s.op, col = s.excluded ? '#C7C7CC' : ok ? '#34C759' : '#FF9500';
        const lastT = s.last ? new Date(s.last).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '없음';
        const todayTag = !cur || s.excluded ? '' : !s.dispDates.has(today) ? '<span class="text-gray-400 font-bold">오늘 배차 없음</span> · ' : s.excDates.has(today) ? '<span class="text-[#007AFF] font-bold">오늘 예외</span> · ' : s.dates.has(today) ? '<span class="text-[#1E8E3E] font-bold">✓ 오늘 올림</span> · ' : '<span class="text-[#C2410C] font-bold">오늘 아직</span> · ';
        return `<button type="button" onclick="sfOpenDriver('${svEsc(s.name).replace(/'/g, "\\'")}')" class="text-left bg-white rounded-[20px] border ${ok ? 'border-gray-200/80' : 'border-orange-200'} ios-card-shadow p-4 hover:border-blue-200 transition-colors">
          <div class="flex items-center gap-2.5">
            <div class="w-10 h-10 rounded-full bg-blue-50 text-[#007AFF] flex items-center justify-center font-extrabold flex-none">${svEsc(s.name.charAt(0))}</div>
            <div class="min-w-0 flex-1"><div class="text-[15px] font-bold text-gray-900 truncate">${svEsc(s.name)}${s.gone ? ' <span class="text-[12px] text-gray-400 font-semibold">(최근 배차 없음)</span>' : ''}</div><div class="text-[12px] text-gray-500 font-mono truncate">${svEsc(s.car || '-')}</div></div>
            ${s.sus ? `<span class="flex-none text-[12px] font-extrabold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-md">중복 의심 ${s.sus}</span>` : ''}
            ${s.excluded ? '<span class="flex-none text-[12px] font-extrabold text-white bg-gray-400 px-1.5 py-0.5 rounded-md">제외</span>' : ok ? '' : '<span class="flex-none text-[12px] font-extrabold text-white bg-[#FF3B30] px-1.5 py-0.5 rounded-md">미달</span>'}
          </div>
          <div class="mt-3 flex items-end justify-between"><div class="text-[30px] font-extrabold leading-none" style="color:${s.excluded || !s.op ? '#8E8E93' : ok ? '#1E8E3E' : '#C2410C'}">${!s.op ? '-' : s.pct}<span class="text-[15px]">%</span></div><div class="text-right text-[12px] text-gray-500 leading-snug">올린 날 <b class="text-gray-800">${s.upDays}</b>${s.excDays ? ` + 예외 <b class="text-[#007AFF]">${s.excDays}</b>` : ''} / 배차 ${s.op}일<br>업로드 <b class="text-gray-800">${s.count}</b>번 · 사진 ${s.photos}장${s.conf ? ` · <b class="text-[#FF3B30]">중복 ${s.conf}</b>` : ''}</div></div>
          <div class="relative mt-2 h-2.5 rounded-full bg-gray-100 overflow-hidden"><i class="absolute left-0 top-0 bottom-0 rounded-full" style="width:${s.pct}%;background:${col}"></i><b class="absolute top-0 bottom-0 w-[2px] bg-gray-800/30" style="left:${SF_TARGET}%"></b></div>
          <div class="mt-2 text-[12px] text-gray-400 truncate">${s.excluded ? '<span class="text-gray-500 font-bold">완전 제외 중</span> · ' : ''}${todayTag}마지막 ${svEsc(lastT)}</div>
        </button>`;
      }).join('');
      if (!n) document.getElementById('sfCards').innerHTML = `<div class="col-span-full bg-white rounded-[22px] border border-gray-200/80 p-10 text-center text-[13px] text-gray-400">이 달에 월임 배차 기사가 없어요.</div>`;
      if (SF.tab === 'driver') { sfRenderDriverList(); sfRenderPhotos(); }
      const _m = document.getElementById('sfExcModal'); if (!(_m && _m.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName))) sfRenderExc();
    }
    // ----- 홈화면 기사 검색 : 입력하면 카드가 바로 걸러지고, 아래에 추천 목록 (↑↓ · Enter · Esc) -----
    let sfSugIdx = -1;
    function sfHomeList() {
      const q = (SF.hq || '').trim().toLowerCase(); if (!q) return [];
      return sfStats(SF.ym, SF.uploads, SF.drivers).filter(s => s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q))
        .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name, 'ko')).slice(0, 8);
    }
    function sfHomeInput(v) { SF.hq = v; sfSugIdx = -1; document.getElementById('sfHomeQx').classList.toggle('hidden', !v); sfRender(); sfHomeSug(true); }
    function sfHomeSug(show) {
      const box = document.getElementById('sfHomeSugBox'); if (!box) return;
      const list = show ? sfHomeList() : [];
      if (!list.length || (list.length === 1 && list[0].name === (SF.hq || '').trim())) { box.classList.add('hidden'); box.innerHTML = ''; return; }
      box.innerHTML = list.map((s, i) => `<button type="button" onmousedown="event.preventDefault(); sfHomePick('${svEsc(s.name).replace(/'/g, "\\'")}')" class="w-full flex items-center gap-2.5 px-3 py-2 text-left ${i === sfSugIdx ? 'bg-blue-50' : 'hover:bg-gray-50'}">
          <span class="w-7 h-7 rounded-full bg-blue-50 text-[#007AFF] flex items-center justify-center text-[12px] font-extrabold flex-none">${svEsc(s.name.charAt(0))}</span>
          <span class="min-w-0 flex-1"><span class="block text-[14px] font-bold text-gray-900 truncate">${svEsc(s.name)}</span><span class="block text-[12px] text-gray-500 font-mono truncate">${svEsc(s.car || '-')}</span></span>
          <span class="flex-none text-[13px] font-extrabold" style="color:${s.excluded || !s.op ? '#8E8E93' : s.pct >= SF_TARGET ? '#1E8E3E' : '#C2410C'}">${s.excluded ? '제외' : !s.op ? '-' : s.pct + '%'}</span>
        </button>`).join('');
      box.classList.remove('hidden');
    }
    function sfHomePick(name) { const i = document.getElementById('sfHomeQ'); i.value = name; SF.hq = name; sfSugIdx = -1; document.getElementById('sfHomeQx').classList.remove('hidden'); sfRender(); sfHomeSug(false); }
    function sfHomeClear() { const i = document.getElementById('sfHomeQ'); i.value = ''; sfHomeInput(''); i.focus(); }
    function sfHomeKey(e) {
      if (e.isComposing || e.keyCode === 229) return;
      const list = sfHomeList();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!list.length) return; e.preventDefault(); sfSugIdx = (sfSugIdx + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; sfHomeSug(true); }
      else if (e.key === 'Enter') { const p = list[sfSugIdx >= 0 ? sfSugIdx : 0]; if (p) { e.preventDefault(); sfHomePick(p.name); } }
      else if (e.key === 'Escape') { if (SF.hq) sfHomeClear(); else e.target.blur(); }
    }
    function sfRenderDriverList() {
      const box = document.getElementById('sfDrvList'); if (!box) return;
      const st = sfStats(SF.ym, SF.uploads, SF.drivers).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      const q = (SF.q || '').toLowerCase(), list = st.filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q));
      document.getElementById('sfDrvMeta').textContent = `${SF.ym.replace('-', '년 ')}월 · ${st.length}명`;
      box.innerHTML = list.length ? list.map(s => `<button type="button" onclick="sfOpenDriver('${svEsc(s.name).replace(/'/g, "\\'")}', true)" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border ${SF.sel === s.name ? 'border-[#007AFF] bg-blue-50/60' : 'border-gray-100 hover:bg-gray-50'} text-left">
          <div class="w-9 h-9 rounded-full bg-blue-50 text-[#007AFF] flex items-center justify-center font-extrabold flex-none">${svEsc(s.name.charAt(0))}</div>
          <div class="min-w-0 flex-1"><div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(s.name)}${s.sus ? ` <span class="text-[12px] font-extrabold text-amber-800 bg-amber-100 px-1 py-0.5 rounded">중복 의심 ${s.sus}</span>` : ''}</div><div class="text-[12px] text-gray-500 font-mono truncate">${svEsc(s.car || '-')}</div></div>
          <div class="flex-none text-right">${s.excluded ? '<div class="text-[13px] font-extrabold text-gray-400">제외</div>' : !s.op ? '<div class="text-[13px] font-extrabold text-gray-400">-</div>' : `<div class="text-[15px] font-extrabold" style="color:${s.pct >= SF_TARGET ? '#1E8E3E' : '#C2410C'}">${s.pct}%</div>`}<div class="text-[12px] text-gray-400">${s.days}/${s.op}일${s.excDays ? ' · 예외' + s.excDays : ''}</div></div></button>`).join('')
        : '<div class="py-8 text-center text-[13px] text-gray-400">검색 결과가 없어요.</div>';
    }
    function sfOpenDriver(name, stay) {
      SF.sel = name;
      if (!stay) sfSwitch('driver'); else { sfRenderDriverList(); sfRenderPhotos(); sfRenderExc(); }
      const d = SF.drivers.find(x => x.name === name) || { car: (SF.disp.get(name) || {}).car || '' };
      document.getElementById('sfPhoneTitle').textContent = `${name} 기사님 화면`;
      const f = document.getElementById('sfFrame');
      f.src = `${sfUrl()}?admin=1&name=${encodeURIComponent(name)}&car=${encodeURIComponent(d.car || '')}&t=${Date.now()}`;
      f.classList.remove('hidden'); document.getElementById('sfPhoneEmpty').classList.add('hidden');
    }
    function sfReloadPhone() { if (SF.sel) sfOpenDriver(SF.sel, true); }
    const SF_DUP_LABEL = { suspect: ['중복 의심', 'bg-amber-100 text-amber-800'], ok: ['검증: 정상', 'bg-green-50 text-[#1E8E3E]'], confirmed: ['중복 확정', 'bg-red-50 text-[#FF3B30]'] };
    function sfRenderPhotos() {
      const box = document.getElementById('sfPhotos'); if (!box) return;
      if (!SF.sel) { document.getElementById('sfPhotoTitle').textContent = '올린 사진'; document.getElementById('sfPhotoMeta').textContent = ''; box.innerHTML = '<div class="py-6 text-center text-[13px] text-gray-400">기사님을 선택하면 이번 달 올린 사진이 보여요.</div>'; return; }
      const rows = SF.uploads.filter(u => u.driver_name === SF.sel && String(u.upload_date).slice(0, 7) === SF.ym);
      document.getElementById('sfPhotoTitle').textContent = `${SF.sel} · ${+SF.ym.slice(5)}월 올린 사진`;
      document.getElementById('sfPhotoMeta').textContent = `${rows.length}번`;
      box.innerHTML = rows.length ? rows.map(r => {
        const urls = Array.isArray(r.photo_urls) ? r.photo_urls : [];
        const tm = new Date(r.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        const lab = SF_DUP_LABEL[r.dup_status];
        return `<div class="flex items-center gap-3"><div class="w-[86px] flex-none"><div class="text-[12px] font-bold text-gray-700">${svEsc(tm)}</div>${lab ? `<span class="inline-block mt-0.5 text-[12px] font-extrabold px-1.5 py-0.5 rounded ${lab[1]}">${lab[0]}</span>` : ''}</div>
          <div class="flex gap-2 min-w-0 flex-1">${urls.length ? urls.map((u, i) => `<button type="button" onclick="sfViewPhotos(${r.id}, ${i})" class="flex-none"><img src="${svEsc(sfPv(u))}" data-o="${svEsc(u)}" onerror="sfPvErr(this)" alt="" loading="lazy" class="w-16 h-16 rounded-xl object-cover bg-gray-100 border border-gray-100"></button>`).join('') : `<span class="text-[12px] text-gray-400">${r.photos_purged_at ? '보관기간이 지나 사진 삭제됨' : '사진 없음'}</span>`}</div>
          <div class="flex-none flex flex-col gap-1 items-end">
            ${r.dup_status && r.dup_status !== 'none' ? `<button type="button" onclick="sfOpenDup(${r.id})" class="text-[12px] font-bold px-2.5 py-1.5 rounded-lg ${r.dup_status === 'suspect' ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-700'}">검증</button>` : ''}
            <button type="button" onclick="sfRevertUpload(${r.id})" title="이 업로드를 지우고 올리지 않은 상태로" class="text-[12px] font-bold px-2 py-1.5 rounded-lg bg-white border border-red-100 text-[#FF3B30] whitespace-nowrap">미업로드로 되돌리기</button>
          </div></div>`;
      }).join('') : '<div class="py-6 text-center text-[13px] text-gray-400">이번 달에 올린 사진이 없어요.</div>';
    }
    // 사진 크게 보기 : 업로드 내역과 같은 팝업 뷰어 (Ctrl+C 로 사진 복사)
    //  ← → 로 그 기사님의 다음 · 이전 사진 → 다음 · 이전 날 → 기사 목록 순서대로 다음 · 이전 기사님 사진으로 이어서 넘어감
    function sfViewPhotos(id, i) {
      const r0 = SF.uploads.find(x => x.id === id);
      if (!r0) { const r = (SF.dupQ || []).find(x => x.id === id); const urls = r && Array.isArray(r.photo_urls) ? r.photo_urls : []; if (urls.length) openPhotoViewer(i || 0, urls.slice(), null, { zoom: true }); return; }
      const names = sfStats(SF.ym, SF.uploads, SF.drivers).map(s => s.name).sort((a, b) => a.localeCompare(b, 'ko'));
      const list = [], caps = []; let start = 0;
      names.forEach(name => {
        SF.uploads.filter(u => u.driver_name === name && String(u.upload_date).slice(0, 7) === SF.ym && Array.isArray(u.photo_urls) && u.photo_urls.length)
          .sort((a, b) => String(a.upload_date).localeCompare(String(b.upload_date)) || String(a.created_at).localeCompare(String(b.created_at)))
          .forEach(u => {
            const d = String(u.upload_date), n = u.photo_urls.length;
            u.photo_urls.forEach((url, k) => {
              if (u.id === id && k === (i || 0)) start = list.length;
              list.push(url); caps.push({ title: `${u.driver_name} · ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`, sub: `${k + 1} / ${n}` });
            });
          });
      });
      if (list.length) openPhotoViewer(start, list, caps, { zoom: true });
    }
    function sfViewUrl(u) { if (u) openPhotoViewer(0, [u], null, { zoom: true }); }
    // ----- 사진 미리보기 (가벼운 판) : 원본 옆에 '이름_p.jpg' 로 저장 · 목록 · ← → 보기에 씀, 확대하면 원본 -----
    //  예전 사진처럼 미리보기가 없으면 원본을 보여 주고, 뒤에서 하나씩 만들어 둠 (다음부터 빨라짐)
    const SF_PV_RE = /\/object\/public\/safety-photos\/(.+)\.jpg$/;
    function sfPv(u) { return typeof u === 'string' && SF_PV_RE.test(u) && !/_p\.jpg$/.test(u) ? u.replace(/\.jpg$/, '_p.jpg') : u; }
    const SF_PVQ = [], SF_PVS = new Set(); let SF_PVB = false;
    function sfPvMake(u) { if (!u || !SF_PV_RE.test(u) || SF_PVS.has(u)) return; SF_PVS.add(u); SF_PVQ.push(u); sfPvRun(); }
    async function sfPvRun() {
      if (SF_PVB) return; SF_PVB = true;
      while (SF_PVQ.length) {
        const u = SF_PVQ.shift();
        try {
          const r = await fetch(u, { mode: 'cors' }); if (!r.ok) continue;
          const bm = await createImageBitmap(await r.blob()), k = Math.min(1, 960 / Math.max(bm.width, bm.height));
          const c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
          c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
          const b = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
          if (b) await supabaseClient.storage.from('safety-photos').upload(decodeURIComponent(u.match(SF_PV_RE)[1]) + '_p.jpg', b, { contentType: 'image/jpeg', upsert: false });
        } catch (e) { }
      }
      SF_PVB = false;
    }
    // 목록 작은 사진 : 미리보기가 없으면 원본으로 바꾸고 미리보기를 만들어 둠 · 원본도 없으면 안내 문구
    function sfPvErr(img) {
      const o = img.dataset.o;
      if (o && img.getAttribute('src') !== o) { img.src = o; sfPvMake(o); return; }
      if (img.dataset.gone) img.outerHTML = img.dataset.gone;
    }
    // ----- 미업로드로 되돌리기 : 사유 + 사진에 빨간 표시 (동그라미 · 체크 · 사각형 · 직선) → 다음 날 기사님 첫 화면에 안내 -----
    //  기록 · 사진은 남겨 두고(기사님 안내 · 다운로드), 기사님이 같은 날 다시 올리면 서버가 자동으로 지움 · 사진 유지기간이 지나면 정리
    const SF_REV_REASONS = ['차량 일부만 보임', '사진이 흐림', '다른 차량', '차량이 아님'];
    const SF_REV_TOOLS = [['circle', '동그라미', '<circle cx="12" cy="12" r="8"/>'], ['check', '체크', '<path d="m5 12 5 5 9-10"/>'], ['rect', '사각형', '<rect x="5" y="6" width="14" height="12"/>'], ['line', '직선', '<path d="M5 19 19 5"/>']];
    function sfDrawMarks(ctx, w, h, shapes) {
      if (!Array.isArray(shapes)) return;
      ctx.save(); ctx.strokeStyle = '#FF3B30'; ctx.lineWidth = Math.max(3, Math.round(Math.min(w, h) * 0.012)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      shapes.forEach(s => {
        if (!s) return;
        const x1 = s.x1 * w, y1 = s.y1 * h, x2 = s.x2 * w, y2 = s.y2 * h, l = Math.min(x1, x2), t = Math.min(y1, y2), bw = Math.abs(x2 - x1), bh = Math.abs(y2 - y1);
        ctx.beginPath();
        if (s.t === 'circle') ctx.ellipse(l + bw / 2, t + bh / 2, Math.max(2, bw / 2), Math.max(2, bh / 2), 0, 0, Math.PI * 2);
        else if (s.t === 'rect') ctx.rect(l, t, bw, bh);
        else if (s.t === 'line') { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
        else if (s.t === 'check') { ctx.moveTo(l, t + bh * 0.55); ctx.lineTo(l + bw * 0.38, t + bh); ctx.lineTo(l + bw, t); }
        ctx.stroke();
      });
      ctx.restore();
    }
    // 표시를 합친 사진 (다운로드용) → { dataUrl, w, h }
    async function sfMarkedImage(url, shapes, maxEdge) {
      const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = url + (url.includes('?') ? '&' : '?') + 'cv=1'; });
      const k = Math.min(1, (maxEdge || 1400) / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height); sfDrawMarks(x, c.width, c.height, shapes);
      return { dataUrl: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height };
    }
    function sfRevertUpload(id) {
      const r = SF.uploads.find(x => x.id === id); if (!r) return;
      const urls = Array.isArray(r.photo_urls) ? r.photo_urls : [];
      SF.rv = { id, r, urls, idx: 0, tool: 'circle', marks: urls.map(() => []), reason: '', draft: null };
      const d = String(r.upload_date);
      document.getElementById('sfRevSub').textContent = `${r.driver_name} · ${r.vehicle_no || ''} · ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 업로드 (사진 ${urls.length || r.photo_count || 0}장)`;
      document.getElementById('sfRevReason').value = '';
      document.getElementById('sfRevChips').innerHTML = SF_REV_REASONS.map(t => `<button type="button" onclick="sfRevChip(this)" class="h-8 px-3 rounded-full bg-gray-100 text-gray-700 text-[13px] font-bold">${svEsc(t)}</button>`).join('');
      document.getElementById('sfRevDrv').textContent = r.driver_name;
      document.getElementById('sfRevModal').classList.remove('hidden');
      sfRevRender();
    }
    function sfRevClose() { document.getElementById('sfRevModal').classList.add('hidden'); SF.rv = null; }
    function sfRevChip(b) {
      const ta = document.getElementById('sfRevReason'), t = b.textContent.trim();
      ta.value = ta.value.trim() ? `${ta.value.replace(/\s+$/, '')}\n${t}` : t; ta.focus();
    }
    function sfRevTool(t) { if (!SF.rv) return; SF.rv.tool = t; sfRevRender(); }
    function sfRevPick(i) { if (!SF.rv) return; SF.rv.idx = i; sfRevRender(); }
    function sfRevUndo() { if (!SF.rv) return; SF.rv.marks[SF.rv.idx].pop(); sfRevPaint(); }
    function sfRevClear() { if (!SF.rv) return; SF.rv.marks[SF.rv.idx] = []; sfRevPaint(); }
    function sfRevRender() {
      const v = SF.rv; if (!v) return;
      document.getElementById('sfRevTools').innerHTML = SF_REV_TOOLS.map(([k, label, svg]) => `<button type="button" onclick="sfRevTool('${k}')" aria-pressed="${v.tool === k}" class="h-9 px-3 rounded-[10px] text-[13px] font-bold flex items-center gap-1.5 ${v.tool === k ? 'bg-red-50 text-[#FF3B30] ring-[1.5px] ring-[#FF3B30]' : 'bg-gray-100 text-gray-700'}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svg}</svg>${label}</button>`).join('')
        + `<span class="w-px h-6 bg-gray-200 mx-1"></span><button type="button" onclick="sfRevUndo()" class="h-9 px-3 rounded-[10px] bg-gray-100 text-gray-700 text-[13px] font-bold">되돌리기</button><button type="button" onclick="sfRevClear()" class="h-9 px-3 rounded-[10px] bg-gray-100 text-gray-700 text-[13px] font-bold">모두 지우기</button>`;
      document.getElementById('sfRevThumbs').innerHTML = v.urls.map((u, i) => `<button type="button" onclick="sfRevPick(${i})" aria-label="${i + 1}번 사진" class="w-16 h-12 rounded-[10px] overflow-hidden flex-none ${i === v.idx ? 'ring-[2.5px] ring-[#007AFF]' : 'opacity-70'}"><img src="${svEsc(u)}" alt="" class="w-full h-full object-cover"></button>`).join('');
      const img = document.getElementById('sfRevImg'), stage = document.getElementById('sfRevStage');
      if (!v.urls.length) { stage.innerHTML = '<div class="text-[13px] text-white/70">사진이 없어요 (보관기간이 지나 지워졌어요). 사유만 남길 수 있어요.</div>'; return; }
      if (!img) { stage.innerHTML = '<div class="relative inline-block max-w-full max-h-full"><img id="sfRevImg" alt="" class="block max-w-full max-h-[calc(92vh-260px)] object-contain select-none" draggable="false"><canvas id="sfRevCv" class="absolute inset-0 w-full h-full cursor-crosshair touch-none"></canvas></div>'; sfRevBind(); }
      const im = document.getElementById('sfRevImg');
      if (im.dataset.src !== v.urls[v.idx]) { im.dataset.src = v.urls[v.idx]; im.onload = sfRevPaint; im.src = v.urls[v.idx]; } else sfRevPaint();
    }
    function sfRevPaint() {
      const v = SF.rv, im = document.getElementById('sfRevImg'), cv = document.getElementById('sfRevCv'); if (!v || !im || !cv) return;
      const w = im.clientWidth, h = im.clientHeight, dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
      sfDrawMarks(x, w, h, v.draft ? [...v.marks[v.idx], v.draft] : v.marks[v.idx]);
    }
    function sfRevBind() {
      const cv = document.getElementById('sfRevCv');
      const pos = e => { const b = cv.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }; };
      let start = null;
      cv.addEventListener('pointerdown', e => { if (!SF.rv) return; e.preventDefault(); cv.setPointerCapture(e.pointerId); start = pos(e); SF.rv.draft = { t: SF.rv.tool, x1: start.x, y1: start.y, x2: start.x, y2: start.y }; sfRevPaint(); });
      cv.addEventListener('pointermove', e => { if (!start || !SF.rv || !SF.rv.draft) return; const p = pos(e); SF.rv.draft.x2 = p.x; SF.rv.draft.y2 = p.y; sfRevPaint(); });
      const end = () => {
        const v = SF.rv; if (!start || !v || !v.draft) { start = null; return; }
        const d = v.draft; start = null; v.draft = null;
        const tiny = Math.abs(d.x2 - d.x1) < 0.015 && Math.abs(d.y2 - d.y1) < 0.015;
        if (tiny) {                                                          // 그냥 누르면 알맞은 크기로
          if (d.t === 'line') { sfRevPaint(); return; }
          const r = d.t === 'check' ? 0.05 : 0.07, im = document.getElementById('sfRevImg'), ar = im ? im.clientWidth / Math.max(1, im.clientHeight) : 1;
          d.x1 -= r; d.x2 += r; d.y1 -= r * ar; d.y2 += r * ar;
        }
        ['x1', 'y1', 'x2', 'y2'].forEach(k => { d[k] = Math.round(Math.min(1, Math.max(0, d[k])) * 10000) / 10000; });
        v.marks[v.idx].push(d); sfRevPaint();
      };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
      window.addEventListener('resize', () => { if (SF.rv) sfRevPaint(); });
    }
    async function sfRevSubmit() {
      const v = SF.rv; if (!v) return;
      const reason = document.getElementById('sfRevReason').value.trim();
      if (!reason) { showToastNotification('미업로드로 되돌리기', '기사님께 보낼 사유를 적어 주세요.', 'warning'); document.getElementById('sfRevReason').focus(); return; }
      const marks = v.marks.some(m => m.length) ? v.marks : null;
      showBusy('되돌리는 중...');
      try {
        const { error } = await supabaseClient.rpc('safety_revert_upload', { p_id: v.id, p_by: sfWho(), p_reason: reason, p_marks: marks });
        if (error) throw error;
        const d = String(v.r.upload_date);
        SF.uploads = SF.uploads.filter(x => x.id !== v.id);
        showToastNotification('안전관리', `${v.r.driver_name} 기사님 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 업로드를 미업로드로 되돌렸어요. 내일 첫 화면에 안내돼요.`, 'success');
        sfRevClose(); sfRender(); sfReloadPhone();
      } catch (e) { showToastNotification('되돌리기 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); }
    }
    // ----- 중복 의심 검증 : 이 사진 ↔ 비슷한 예전 사진을 나란히 보고 관리자가 판단 -----
    async function sfOpenDup(id) {
      showBusy('불러오는 중...');
      try {
        const { data, error } = await supabaseClient.from(SF_TABLE).select(SF_UP_COLS).eq('dup_status', 'suspect').order('created_at', { ascending: true }).limit(300);
        if (error) throw error;
        let q = data || [];
        if (id && !q.some(r => r.id === id)) { const one = await supabaseClient.from(SF_TABLE).select(SF_UP_COLS).eq('id', id).maybeSingle(); if (one.data) q = [one.data, ...q]; }
        SF.dupQ = q; SF.dupIdx = Math.max(0, id ? q.findIndex(r => r.id === id) : 0);
      } catch (e) { hideBusy(); showToastNotification('중복 검증', '불러오지 못했어요: ' + dbErrorMessage(e), 'warning'); return; }
      hideBusy();
      if (!SF.dupQ.length) { showToastNotification('중복 검증', '검증할 중복 의심 사진이 없어요.', 'success'); return; }
      document.getElementById('sfDupModal').classList.remove('hidden');
      sfDupRender();
    }
    function sfCloseDup() { document.getElementById('sfDupModal').classList.add('hidden'); }
    function sfDupGo(k) { const n = SF.dupQ.length; if (n < 2) return; SF.dupIdx = (SF.dupIdx + k + n) % n; sfDupRender(); }
    function sfDupRender() {
      const r = SF.dupQ[SF.dupIdx], body = document.getElementById('sfDupBody'); if (!r) return;
      const urls = Array.isArray(r.photo_urls) ? r.photo_urls : [], meta = Array.isArray(r.photo_meta) ? r.photo_meta : [], mt = Array.isArray(r.dup_matches) ? r.dup_matches : [];
      const md = iso => iso ? `${+String(iso).slice(5, 7)}월 ${+String(iso).slice(8, 10)}일` : '';
      const pend = SF.dupQ.filter(x => x.dup_status === 'suspect').length;
      document.getElementById('sfDupTitle').textContent = `중복 의심 검증 · ${SF.dupIdx + 1} / ${SF.dupQ.length}`;
      document.getElementById('sfDupSub').textContent = `남은 의심 ${pend}건 · 비슷해 보이는 예전 사진과 나란히 비교해요`;
      const img = (u, cap) => u ? `<a href="javascript:void(0)" onclick="sfViewUrl('${svEsc(u).replace(/'/g, "\\'")}')" class="block"><img src="${svEsc(sfPv(u))}" data-o="${svEsc(u)}" data-gone="<div class=&quot;w-full aspect-[4/3] rounded-xl bg-gray-100 flex items-center justify-center text-[12px] text-gray-400&quot;>사진이 삭제되었어요</div>" alt="" class="w-full aspect-[4/3] object-cover rounded-xl bg-gray-200" onerror="sfPvErr(this)"></a>` : `<div class="w-full aspect-[4/3] rounded-xl bg-gray-100 flex items-center justify-center text-[12px] text-gray-400">${cap || '사진 없음'}</div>`;
      const pairs = mt.length ? mt.map(m => {
        const tk = meta[m.i] && meta[m.i].taken_at ? String(meta[m.i].taken_at).replace('T', ' ').slice(0, 16) : '';
        const sim = m.dist === 0 ? '거의 같은 사진' : m.dist <= 2 ? '매우 비슷함' : '비슷함';
        return `<div class="bg-white rounded-2xl border border-gray-200/80 p-3">
          <div class="flex items-center justify-between mb-2"><span class="text-[13px] font-bold text-gray-900">${(m.i ?? 0) + 1}번째 사진</span><span class="text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">${sim} (차이 ${m.dist})</span></div>
          <div class="grid grid-cols-2 gap-2">
            <div>${img(urls[m.i], r.photos_purged_at ? '보관기간 지나 삭제됨' : '')}<p class="mt-1 text-[12px] text-gray-600 font-bold truncate">이번 사진 · ${svEsc(r.driver_name)} · ${md(r.upload_date)}</p>${tk ? `<p class="text-[12px] text-gray-400">촬영 ${svEsc(tk)}</p>` : ''}</div>
            <div>${img(m.url, '예전 사진이 삭제되었어요')}<p class="mt-1 text-[12px] text-gray-600 font-bold truncate">비슷한 사진 · ${svEsc(m.driver || '')} · ${md(m.date)}</p><p class="text-[12px] text-gray-400">${(m.j ?? 0) + 1}번째 사진${m.driver && m.driver !== r.driver_name ? ' · <b class="text-[#FF3B30]">다른 기사</b>' : ''}</p></div>
          </div></div>`;
      }).join('') : '<div class="py-6 text-center text-[13px] text-gray-400">비교할 사진 정보가 없어요.</div>';
      const lab = SF_DUP_LABEL[r.dup_status];
      const rev = r.dup_reviewed_by ? `<p class="text-[12px] text-gray-500 mt-1">${svEsc(r.dup_reviewed_by)} · ${svEsc(new Date(r.dup_reviewed_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} 검증</p>` : '';
      body.innerHTML = `<div class="flex items-center gap-2 mb-3"><div class="min-w-0 flex-1"><div class="text-[15px] font-bold text-gray-900 truncate">${svEsc(r.driver_name)} <span class="text-[12px] font-mono text-gray-500">${svEsc(r.vehicle_no || '')}</span></div><div class="text-[12px] text-gray-500">${md(r.upload_date)} 업로드 · 사진 ${urls.length || r.photo_count || 0}장</div>${rev}</div>${lab ? `<span class="flex-none text-[12px] font-extrabold px-2 py-1 rounded-lg ${lab[1]}">${lab[0]}</span>` : ''}</div>
        <div class="space-y-3">${pairs}</div>
        <p class="mt-3 text-[12px] text-gray-400 leading-relaxed">'중복 맞음'으로 정하면 그 날은 사진을 올리지 않은 것으로 계산돼요 (달성률에서 빠짐). '정상'이면 그대로 인정돼요. 나중에 다시 바꿀 수 있어요.</p>`;
      document.getElementById('sfDupNav').classList.toggle('invisible', SF.dupQ.length < 2);
    }
    async function sfDupDecide(status) {
      const r = SF.dupQ[SF.dupIdx]; if (!r) return;
      const patch = { dup_status: status, dup_reviewed_by: sfWho(), dup_reviewed_at: new Date().toISOString() };
      const { error } = await supabaseClient.from(SF_TABLE).update(patch).eq('id', r.id);
      if (error) { showToastNotification('중복 검증', '저장하지 못했어요: ' + dbErrorMessage(error), 'warning'); return; }
      Object.assign(r, patch);
      const u = SF.uploads.find(x => x.id === r.id); if (u) Object.assign(u, patch);
      showToastNotification('중복 검증', status === 'confirmed' ? `${r.driver_name} 기사님 사진을 중복으로 정했어요.` : `${r.driver_name} 기사님 사진을 정상으로 정했어요.`, 'success');
      const next = SF.dupQ.findIndex((x, i) => i > SF.dupIdx && x.dup_status === 'suspect'), first = SF.dupQ.findIndex(x => x.dup_status === 'suspect');
      if (next >= 0) SF.dupIdx = next; else if (first >= 0) SF.dupIdx = first;
      sfDupRender(); sfRender();
      if (first < 0) setTimeout(() => { sfCloseDup(); showToastNotification('중복 검증', '중복 의심 사진을 모두 검증했어요.', 'success'); }, 600);
    }
    // ----- 기사 활동 기록 : 기사님 화면(safety)이 남긴 기록 + 그날 서버 기록(업로드 · 미업로드 처리) -----
    //  "올렸는데요" → 접속했는지, 사진을 넣었는지(거절 사유), 올리기를 눌렀는지, 서버에 저장됐는지를 시간 순서로
    //  기록은 v2.26.12.043 (2026-12-16) 부터 남음
    const SF_LOG_SINCE = '2026-12-16';
    const sfLogK = v => new Date(new Date(v).getTime() + 9 * 3600000);
    const sfHms = v => { const k = sfLogK(v); return [k.getUTCHours(), k.getUTCMinutes(), k.getUTCSeconds()].map(x => String(x).padStart(2, '0')).join(':'); };
    const sfMdHm = v => { const k = sfLogK(v); return `${k.getUTCMonth() + 1}/${k.getUTCDate()} ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`; };
    function sfDevice(ua) {
      ua = String(ua || '');
      const os = /iPhone|iPad/.test(ua) ? '아이폰' : /SM-|SAMSUNG/.test(ua) ? '갤럭시' : /Android/.test(ua) ? '안드로이드' : /Windows|Macintosh/.test(ua) ? 'PC' : '';
      const br = /KAKAOTALK/.test(ua) ? '카카오톡 안' : /NAVER/.test(ua) ? '네이버 앱' : /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /CriOS|Chrome/.test(ua) ? '크롬' : /Safari/.test(ua) ? '사파리' : '';
      return [os, br].filter(Boolean).join(' · ');
    }
    const SF_LOG_STATE = { ok: '업로드 가능 화면', CLOSED: '업로드 외 시간 화면', NO_DISPATCH: '배차 없음 화면', ALREADY: '이미 올린 날 화면', err: '정보를 불러오지 못함' };
    const SF_LOG_WHY = { max: '이미 최대 장수', no_exif: '촬영 정보가 없는 사진', not_today: '업로드 시간 밖에 찍은 사진', read_fail: '사진을 읽지 못함', same: '같은 사진을 두 번 넣음' };
    const SF_LOG_EDU_FAIL = { NEW_VERSION: '공지 내용이 바뀌어 다시 확인 필요', CLOSED: '서명 기간이 끝남', SEE_PHOTOS: '교육 사진을 다 보지 않음', AGREE_ALL: '동의 항목을 다 체크하지 않음', NOT_DRIVER: '기사 정보 확인 실패', NOT_TARGET: '서명 대상이 아님', ALREADY: '이미 서명함', BAD_SIGN: '서명 그림이 저장되지 않음', NO_NOTICE: '공지를 찾지 못함' };
    const SF_LOG_UP_FAIL = { NO_DISPATCH: '오늘 배차 없음', ALREADY: '오늘 이미 올림', EXACT_DUP: '예전에 올린 사진과 같음', NOT_TODAY: '업로드 시간 밖에 찍은 사진', CLOSED: '업로드 외 시간', BAD_INPUT: '사진 정보가 올바르지 않음' };
    const sfEduTitle = (id) => { try { const x = (typeof ED !== 'undefined' && ED.list || []).find(y => y.n.id === id); return x ? `'${x.v.title}'` : '교육 공지'; } catch (e) { return '교육 공지'; } };
    function sfLogText(e) {
      const d = e.d || {}, st = x => SF_LOG_STATE[x] || x || '';
      switch (e.ev) {
        case 'open': return ['접속', `${d.how === 'login' ? '로그인' : '로그인 유지'} · ${sfDevice(d.ua) || '기기 알 수 없음'}${d.icon ? ' · 홈 화면 아이콘' : ''}${d.online === false ? ' · 인터넷 끊김' : ''}`, 'gray'];
        case 'status': return ['화면 상태', st(d.state) + (d.msg ? ` (${d.msg})` : ''), d.state === 'err' ? 'red' : 'gray'];
        case 'cam_tap': return ['카메라 누름', d.n ? `이미 ${d.n}장 넣음` : '', 'blue'];
        case 'cam_blocked': return ['카메라 누름 (막힘)', st(d.state), 'amber'];
        case 'pick_none': return ['사진 없이 돌아옴', '카메라를 열었다가 사진 없이 돌아왔어요', 'amber'];
        case 'pick_ok': return ['사진 넣음', `촬영 ${String(d.taken || '').slice(5, 16).replace('T', ' ').replace('-', '/')} · ${d.n}장째${d.nofx ? ' · 촬영 정보 없음(방금 찍은 파일)' : ''}`, 'blue'];
        case 'pick_reject': return ['사진 거절', (SF_LOG_WHY[d.why] || d.why || '') + (d.taken ? ` (촬영 ${String(d.taken).slice(5, 16).replace('T', ' ').replace('-', '/')})` : ''), 'red'];
        case 'pick_remove': return ['사진 뺌', `남은 사진 ${d.n}장`, 'gray'];
        case 'up_click': return ['사진 올리기 누름', `${d.n}장`, 'blue'];
        case 'up_blocked': return ['올리기 누름 (막힘)', `${st(d.state)} · 사진 ${d.n}장`, 'amber'];
        case 'up_ver_reload': return ['새 버전으로 화면 새로고침', '올리기를 다시 눌러야 해요', 'amber'];
        case 'up_ok': return ['업로드 성공', `${d.n}장`, 'green'];
        case 'up_fail': return ['업로드 실패', `${SF_LOG_UP_FAIL[d.code] || d.code || d.msg || '이유 알 수 없음'} · ${d.done || 0}/${d.n}장 전송`, 'red'];
        case 'edu_open': return ['교육 서명 공지가 뜸', d.n > 1 ? `서명할 공지 ${d.n}건` : '서명할 공지 1건', 'blue'];
        case 'edu_later': return ['교육 공지에서 \'나중에\' 누름', `${sfEduTitle(d.id)} · 서명하지 않고 닫음`, 'amber'];
        case 'edu_signed': return ['교육 서명 완료', sfEduTitle(d.id), 'green'];
        case 'edu_fail': return ['교육 서명 실패', `${sfEduTitle(d.id)} · ${SF_LOG_EDU_FAIL[d.code] || d.code || '이유 알 수 없음'}`, 'red'];
        case 'leave_with_picks': return ['사진을 넣어 둔 채 화면을 떠남', `${d.n}장 · 올리기를 누르지 않았어요`, 'amber'];
        case 'logout': return ['나가기', '', 'gray'];
        case 'push_on': return ['알림 켬', '', 'gray'];
        case 'push_off': return ['알림 끔', '', 'gray'];
        case 'srv_up': return ['서버 저장 완료', `사진 ${d.n}장 · 업로드 기록`, 'green'];
        case 'srv_rev': return ['사무실 미업로드 처리', (d.up_at ? `올린 시각 ${sfMdHm(d.up_at)}` : '') + (d.reason ? ` · ${d.reason}` : ''), 'red'];
        default: return ['기타 기록', `${e.ev}${Object.keys(d).length ? ' · ' + JSON.stringify(d).slice(0, 80) : ''}`, 'gray'];
      }
    }
    function sfOpenLog(name, day) {
      document.getElementById('sfLogModal').classList.remove('hidden');
      document.getElementById('sfLogDrvList').innerHTML = (SF.drivers || []).map(d => `<option value="${sfPushEsc(d.name)}"></option>`).join('');
      const k = sfLogK(Date.now()), today = k.toISOString().slice(0, 10);
      const di = document.getElementById('sfLogDrv'), dd = document.getElementById('sfLogDay');
      if (name || SF.sel) di.value = name || SF.sel;
      dd.value = day || dd.value || today; dd.max = today;
      if (di.value) sfLoadLog(); else { document.getElementById('sfLogBody').innerHTML = '<div class="py-10 text-center text-[13px] text-gray-400">기사 이름과 날짜를 고르고 조회를 눌러 주세요</div>'; di.focus(); }
    }
    function sfCloseLog() { document.getElementById('sfLogModal').classList.add('hidden'); }
    async function sfLoadLog() {
      const name = document.getElementById('sfLogDrv').value.trim(), day = document.getElementById('sfLogDay').value, box = document.getElementById('sfLogBody');
      if (!name || !day) { box.innerHTML = '<div class="py-10 text-center text-[13px] text-gray-400">기사 이름과 날짜를 골라 주세요</div>'; return; }
      box.innerHTML = '<div class="py-10 text-center text-[13px] text-gray-400">불러오는 중...</div>';
      const { data, error } = await supabaseClient.rpc('safety_log_day', { p_driver: name, p_day: day });
      if (error) { box.innerHTML = `<div class="py-10 text-center text-[13px] text-red-500">불러오지 못했어요: ${sfPushEsc(dbErrorMessage(error))}</div>`; return; }
      const r = data || {}, ev = (r.events || []).slice();
      (r.uploads || []).forEach(u => ev.push({ at: u.at, ev: 'srv_up', d: u, srv: true }));
      (r.reverts || []).forEach(u => ev.push({ at: u.at, ev: 'srv_rev', d: u, srv: true }));
      ev.sort((a, b) => new Date(a.at) - new Date(b.at));
      const has = k => ev.some(e => e.ev === k);
      const up = (r.uploads || [])[0], rev = (r.reverts || []).length, exc = (r.excepts || []).length;
      const result = up ? `<span class="text-green-700">업로드됨 (${sfHms(up.at)})</span>` : rev ? '<span class="text-red-600">미업로드 처리됨</span>' : exc ? '<span class="text-gray-700">예외 처리</span>' : '<span class="text-red-600">미업로드</span>';
      const verdict = up ? '서버에 사진이 저장되어 있어요.'
        : day < SF_LOG_SINCE ? '이 날짜는 활동 기록이 시작되기 전이라 화면 기록이 없어요 (서버 기록만 표시).'
        : !r.events || !r.events.length ? '이날 기사님 화면에 접속한 기록이 없어요.'
        : has('up_fail') ? '올리기를 눌렀지만 업로드가 실패했어요. 아래 실패 사유를 확인해 주세요.'
        : has('up_click') ? '올리기를 눌렀지만 끝까지 진행되지 않았어요 (화면을 닫았거나 연결이 끊겼을 수 있어요).'
        : has('pick_ok') ? '사진은 넣었지만 올리기를 누르지 않았어요.'
        : has('pick_reject') ? '사진을 넣으려 했지만 거절됐어요. 아래 거절 사유를 확인해 주세요.'
        : has('cam_tap') ? '카메라는 눌렀지만 사진을 넣지 않았어요.'
        : '접속만 하고 사진을 넣거나 올리려 한 기록이 없어요.';
      const C = { gray: 'bg-gray-300', blue: 'bg-[#007AFF]', green: 'bg-green-500', red: 'bg-red-500', amber: 'bg-amber-500' };
      let hour = '', rows = '';
      ev.forEach(e => {
        const h = String(sfLogK(e.at).getUTCHours()).padStart(2, '0') + '시';
        if (h !== hour) { hour = h; rows += `<div class="pt-3 pb-1 text-[12px] font-extrabold text-gray-500">${h}</div>`; }
        const [t, sub, c] = sfLogText(e);
        const late = e.rx && (new Date(e.rx) - new Date(e.at)) > 120000 ? ` · 휴대폰에 모아 뒀다가 ${sfMdHm(e.rx)}에 받음` : '';
        rows += `<div class="flex items-start gap-3 py-2 border-b border-gray-100 last:border-0">
            <span class="flex-none w-[68px] text-[13px] font-semibold tabular-nums text-gray-500">${sfHms(e.at)}</span>
            <span class="flex-none mt-[5px] w-2.5 h-2.5 rounded-full ${C[c] || C.gray}"></span>
            <div class="min-w-0"><p class="text-[14px] font-bold text-gray-900">${sfPushEsc(t)}${e.srv ? ' <span class="ml-1 text-[12px] font-bold text-gray-400">서버</span>' : ''}</p>${sub || late ? `<p class="text-[13px] text-gray-500 break-words">${sfPushEsc(sub + late)}</p>` : ''}</div>
          </div>`;
      });
      box.innerHTML = `<div class="space-y-3">
        <div class="bg-white rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
          <div><p class="text-[12px] font-bold text-gray-500">기사</p><p class="font-bold text-gray-900">${sfPushEsc(name)}</p></div>
          <div><p class="text-[12px] font-bold text-gray-500">그날 배차</p><p class="font-bold ${r.dispatch ? 'text-gray-900' : 'text-gray-400'}">${r.dispatch ? '있음' : '없음'}</p></div>
          <div><p class="text-[12px] font-bold text-gray-500">업로드 가능 시간</p><p class="font-bold text-gray-900">${sfPushEsc(r.win ? r.win.start + ' ~ ' + r.win.end : '')}</p></div>
          <div><p class="text-[12px] font-bold text-gray-500">결과</p><p class="font-bold">${result}</p></div>
        </div>
        <div class="bg-violet-50 text-violet-900 rounded-2xl px-4 py-3 text-[14px] font-bold">${sfPushEsc(verdict)}</div>
        <div class="bg-white rounded-2xl px-4 pb-2">${rows || '<div class="py-8 text-center text-[13px] text-gray-400">기록이 없어요</div>'}</div>
      </div>`;
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { const m = document.getElementById('sfLogModal'); if (m && !m.classList.contains('hidden')) sfCloseLog(); }
      if (e.key === 'Enter' && e.target && (e.target.id === 'sfLogDrv' || e.target.id === 'sfLogDay') && !e.isComposing && e.keyCode !== 229) sfLoadLog();
    });
    // ----- 홈 화면·알림 현황 : 기사님 페이지(safety)를 홈 화면 아이콘으로 연 기록 + 알림 받기 켜짐 여부 -----
    //  아이콘 사용 = 아이콘으로 한 번 이상 들어옴 (마지막 날짜) · 알림 = 켜짐 / 꺼짐 / 차단됨(휴대폰 설정에서 막힘)
    //  알림이 실패(404/410)하면 서버가 자동으로 꺼짐 처리
    const SF_DEV_NAME = { ios: '아이폰', galaxy: '갤럭시', android: '안드로이드', pc: 'PC' };
    const sfPushEsc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    async function sfOpenPush() {
      SF.pushQ = ''; SF.pushF = 'all';
      document.getElementById('sfPushModal').classList.remove('hidden');
      document.getElementById('sfPushBody').innerHTML = '<div class="py-10 text-center text-[13px] text-gray-400">불러오는 중...</div>';
      try {
        const [st] = await Promise.all([
          supabaseClient.rpc('safety_push_status'),
          SF.drivers.length ? null : sfLoadDrivers().then(d => { SF.drivers = d; })
        ]);
        if (st && st.error) throw st.error;
        SF.pushSt = new Map(((st && st.data) || []).map(r => [String(r.driver_name || '').trim(), r]));
      } catch (e) {
        document.getElementById('sfPushBody').innerHTML = `<div class="py-10 text-center text-[13px] text-red-500">불러오지 못했어요: ${sfPushEsc(dbErrorMessage(e))}</div>`;
        return;
      }
      sfRenderPush();
    }
    function sfClosePush() { document.getElementById('sfPushModal').classList.add('hidden'); }
    function sfPushRows() {
      return SF.drivers.map(d => {
        const r = SF.pushSt.get(d.name) || {};
        const icon = !!r.icon_last_at;
        const noti = !icon ? '' : r.push_on ? 'on' : r.perm === 'denied' ? 'blocked' : 'off';
        return { name: d.name, car: d.car, dev: SF_DEV_NAME[r.platform] || '—', icon, last: r.icon_last_at, noti };
      }).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    }
    function sfPushSet(k, v) { SF[k] = v; sfRenderPush(); }
    function sfRenderPush() {
      const box = document.getElementById('sfPushBody'); if (!box) return;
      const all = sfPushRows(), q = (SF.pushQ || '').trim().toLowerCase();
      const cnt = { all: all.length, icon: all.filter(r => r.icon).length, on: all.filter(r => r.noti === 'on').length, off: all.filter(r => r.noti === 'off' || r.noti === 'blocked').length };
      const rows = all.filter(r => (SF.pushF === 'noicon' ? !r.icon : SF.pushF === 'off' ? (r.noti === 'off' || r.noti === 'blocked') : true) && (!q || r.name.toLowerCase().includes(q)));
      const pill = (t, cls) => `<span class="inline-flex items-center h-[26px] px-2.5 rounded-full text-[13px] font-bold ${cls}">${t}</span>`;
      const md = v => { const k = new Date(new Date(v).getTime() + 9 * 3600000); return `${String(k.getUTCMonth() + 1).padStart(2, '0')}/${String(k.getUTCDate()).padStart(2, '0')}`; };
      const stat = (k, v, c) => `<div class="flex-1 min-w-[120px] bg-white rounded-2xl px-4 py-3"><p class="text-[13px] font-semibold text-gray-500">${k}</p><p class="mt-1 text-[26px] font-extrabold ${c}">${v}<span class="ml-0.5 text-[14px] font-semibold text-gray-500">명</span></p></div>`;
      const chip = (k, t) => `<button type="button" onclick="sfPushSet('pushF','${k}')" aria-pressed="${SF.pushF === k}" class="h-[34px] px-3.5 rounded-full text-[13px] font-bold ${SF.pushF === k ? 'bg-gray-900 text-white' : 'bg-white text-gray-700'}">${t}</button>`;
      const tr = rows.map(r => `<tr class="border-b border-gray-100 last:border-0">
          <td class="px-3.5 h-[52px] text-[14px] font-bold text-gray-900 whitespace-nowrap">${sfPushEsc(r.name)}<span class="ml-1.5 text-[12px] font-medium text-gray-400">${sfPushEsc(String(r.car || '').slice(-4))}</span></td>
          <td class="px-3.5 text-[14px] text-gray-700 whitespace-nowrap">${r.dev}</td>
          <td class="px-3.5 whitespace-nowrap">${r.icon ? pill('사용 중', 'bg-green-50 text-green-700') + `<span class="ml-1.5 text-[12px] text-gray-500">마지막 ${md(r.last)}</span>` : pill('미사용', 'bg-gray-100 text-gray-500')}</td>
          <td class="px-3.5 whitespace-nowrap">${r.noti === 'on' ? pill('켜짐', 'bg-blue-50 text-blue-700') : r.noti === 'off' ? pill('꺼짐', 'bg-gray-100 text-gray-700') : r.noti === 'blocked' ? pill('차단됨', 'bg-amber-50 text-amber-700') + '<span class="ml-1.5 text-[12px] text-gray-500">휴대폰 설정에서 막힘</span>' : '<span class="text-[13px] text-gray-400">—</span>'}</td>
        </tr>`).join('');
      box.innerHTML = `<div class="space-y-3">
        <div class="flex flex-wrap gap-2.5">${stat('전체 기사', cnt.all, 'text-gray-900')}${stat('아이콘 사용', cnt.icon, 'text-green-700')}${stat('알림 켜짐', cnt.on, 'text-blue-700')}${stat('알림 꺼짐·차단', cnt.off, 'text-amber-700')}</div>
        <div class="flex flex-wrap items-center gap-2">${chip('all', '전체')}${chip('noicon', '아이콘 미사용')}${chip('off', '알림 꺼짐·차단')}
          <label class="ml-auto relative flex items-center"><span class="sr-only">기사 검색</span><i class="ph-bold ph-magnifying-glass absolute left-3 text-gray-400"></i>
            <input id="sfPushQ" type="search" value="${sfPushEsc(SF.pushQ || '')}" placeholder="기사 이름" oninput="SF.pushQ = this.value; sfRenderPushKeep()" class="w-[220px] h-9 pl-8 pr-3 rounded-[10px] border border-gray-300 bg-white text-[14px] outline-none focus:border-[#007AFF]"></label>
        </div>
        <div class="bg-white rounded-2xl overflow-x-auto">
          <table class="w-full border-collapse"><thead><tr class="bg-[#F7F7FA] border-b border-gray-200 text-left text-[13px] font-bold text-gray-500">
            <th scope="col" class="px-3.5 h-10 w-[180px]">기사</th><th scope="col" class="px-3.5 w-[110px]">기종</th><th scope="col" class="px-3.5 w-[260px]">홈 화면 아이콘</th><th scope="col" class="px-3.5">알림</th></tr></thead>
          <tbody>${tr || '<tr><td colspan="4" class="py-10 text-center text-[13px] text-gray-400">해당하는 기사가 없어요</td></tr>'}</tbody></table>
        </div></div>`;
    }
    function sfRenderPushKeep() {                                           // 검색 입력 중 다시 그려도 글자 입력이 끊기지 않게
      const el = document.getElementById('sfPushQ'), pos = el ? el.selectionStart : null;
      sfRenderPush();
      const n = document.getElementById('sfPushQ'); if (n) { n.focus(); if (pos != null) try { n.setSelectionRange(pos, pos); } catch (e) {} }
    }
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = document.getElementById('sfPushModal'); if (m && !m.classList.contains('hidden')) sfClosePush(); } });
    // ----- 설정 : 사진 업로드 가능 시간 (기본 + 기사별 · 여러 기사 일괄) · 기사 공지(안전) -----
    //  기본 = app_settings.safety_upload_window {start, end} (없으면 00:00~10:00)
    //  기사별 = safety_upload_rules (기본 대신 이 시간) · 시작이 끝보다 늦으면 전날 시작 (예: 18:00~10:00)
    const SF_WIN_DEF = { start: '00:00', end: '10:00' };
    const sfTimeOk = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
    const sfWinText = (s, e) => `${s} ~ ${e}${s >= e ? ' (시작은 전날)' : ''}`;
    async function sfOpenSet() {
      SF.stSel = new Set(SF.sel ? [SF.sel] : []); SF.stQ = '';
      document.getElementById('sfSetModal').classList.remove('hidden');
      document.getElementById('sfSetBody').innerHTML = '<div class="py-10 text-center text-[13px] text-gray-400">불러오는 중...</div>';
      await sfLoadWin(); sfRenderSet();
    }
    function sfCloseSet() { document.getElementById('sfSetModal').classList.add('hidden'); }
    async function sfLoadWin() {
      try {
        const [a, r] = await Promise.all([
          supabaseClient.from('app_settings').select('value').eq('key', 'safety_upload_window').maybeSingle(),
          supabaseClient.from('safety_upload_rules').select('*').order('driver_name')
        ]);
        const v = (a && a.data && a.data.value) || {};
        SF.win = { start: sfTimeOk(v.start) ? v.start : SF_WIN_DEF.start, end: sfTimeOk(v.end) ? v.end : SF_WIN_DEF.end };
        SF.rules = (r && r.data) || [];
      } catch (e) { SF.win = SF.win || { ...SF_WIN_DEF }; SF.rules = SF.rules || []; showToastNotification('설정', '불러오지 못했어요: ' + dbErrorMessage(e), 'warning'); }
      if (!SF.stStart) { SF.stStart = SF.win.start; SF.stEnd = SF.win.end; }
    }
    const sfSetOpen = () => { const m = document.getElementById('sfSetModal'); return m && !m.classList.contains('hidden'); };
    function sfStKeep() {
      const g = id => document.getElementById(id);
      if (g('sfStStart')) SF.stStart = g('sfStStart').value;
      if (g('sfStEnd')) SF.stEnd = g('sfStEnd').value;
      if (g('sfStMemo')) SF.stMemo = g('sfStMemo').value;
      if (g('sfWinStart')) SF.winStartDraft = g('sfWinStart').value;
      if (g('sfWinEnd')) SF.winEndDraft = g('sfWinEnd').value;
    }
    const sfSetDrivers = () => sfStats(SF.ym, SF.uploads, SF.drivers).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    function sfStListHtml(list) {
      const esc1 = v => svEsc(v).replace(/'/g, "\\'");
      return list.length ? list.map(s => {
        const on = SF.stSel.has(s.name), r = (SF.rules || []).find(x => x.driver_name === s.name);
        return `<button type="button" onclick="sfStToggle('${esc1(s.name)}')" class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border ${on ? 'border-[#007AFF] bg-blue-50/70' : 'border-gray-100 hover:bg-gray-50'} text-left">
          <span class="flex-none w-5 h-5 rounded-md border-2 ${on ? 'bg-[#007AFF] border-[#007AFF] text-white' : 'border-gray-300 bg-white'} flex items-center justify-center text-[12px]">${on ? '<i class="ph-bold ph-check"></i>' : ''}</span>
          <div class="min-w-0 flex-1"><div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(s.name)}</div><div class="text-[12px] text-gray-500 font-mono truncate">${svEsc(s.car || '-')}</div></div>
          <div class="flex-none text-right text-[12px] font-bold ${r ? 'text-[#AF52DE]' : 'text-gray-400'}">${r ? svEsc(`${r.start_time} ~ ${r.end_time}`) : '기본'}</div>
        </button>`; }).join('') : '<div class="py-6 text-center text-[12px] text-gray-400">검색 결과가 없어요.</div>';
    }
    function sfStToggle(name) { SF.stSel.has(name) ? SF.stSel.delete(name) : SF.stSel.add(name); sfRenderSet(); }
    function sfStAll(on) {
      const q = (SF.stQ || '').toLowerCase();
      sfSetDrivers().filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q)).forEach(s => on ? SF.stSel.add(s.name) : SF.stSel.delete(s.name));
      sfRenderSet();
    }
    function sfStFilter() {
      const box = document.getElementById('sfStList'); if (!box) return;
      const q = (SF.stQ || '').toLowerCase();
      box.innerHTML = sfStListHtml(sfSetDrivers().filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q)));
    }
    function sfRenderSet() {
      if (!sfSetOpen()) return;
      sfStKeep();
      const all = sfSetDrivers(), q = (SF.stQ || '').toLowerCase();
      const list = all.filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q));
      const n = SF.stSel.size, w = SF.win || SF_WIN_DEF;
      const inp = 'px-2.5 py-2 rounded-xl bg-gray-100 text-[14px] font-bold text-gray-900 outline-none';
      const dis = n ? '' : 'disabled style="opacity:.4;pointer-events:none"';
      const selRules = (SF.rules || []).filter(r => SF.stSel.has(r.driver_name));
      const left = `
        <section class="bg-white rounded-[20px] border border-gray-200/80 p-3.5 min-w-0" style="flex:1 1 300px;max-width:100%">
          <div class="flex items-center justify-between gap-2 mb-2"><h4 class="text-[14px] font-bold text-gray-900">기사 선택 <span class="text-[#007AFF]">${n}명</span></h4>
            <div class="flex gap-1"><button type="button" onclick="sfStAll(true)" class="text-[12px] font-bold text-[#007AFF] px-2 py-1 rounded-lg bg-blue-50">전체 선택</button><button type="button" onclick="sfStAll(false)" class="text-[12px] font-bold text-gray-600 px-2 py-1 rounded-lg bg-gray-100">선택 해제</button></div></div>
          <input type="search" value="${svEsc(SF.stQ || '')}" oninput="SF.stQ = this.value.trim(); sfStFilter()" placeholder="기사명 · 차량번호 검색" style="display:block;width:100%" class="mb-2 px-3 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none">
          <div id="sfStList" class="space-y-1 max-h-[56vh] overflow-y-auto no-scrollbar">${sfStListHtml(list)}</div>
        </section>`;
      const right = `
        <section class="min-w-0 space-y-3" style="flex:1.3 1 360px;max-width:100%">
          <div class="bg-white rounded-[20px] border border-gray-200/80 p-3.5">
            <h4 class="text-[14px] font-bold text-gray-900">기본 업로드 가능 시간</h4>
            <p class="text-[12px] text-gray-500 mt-0.5">기사별 시간이 없는 기사님은 모두 이 시간에만 올릴 수 있어요. 지금 : <b class="text-gray-800">${svEsc(sfWinText(w.start, w.end))}</b></p>
            <div class="mt-2 flex items-center gap-2 flex-wrap">
              <input id="sfWinStart" type="time" value="${svEsc(SF.winStartDraft || w.start)}" class="${inp}"><span class="font-bold text-gray-400">~</span><input id="sfWinEnd" type="time" value="${svEsc(SF.winEndDraft || w.end)}" class="${inp}">
              <button type="button" onclick="sfSaveWin()" class="ml-auto px-4 py-2.5 rounded-xl bg-[#007AFF] text-white text-[13px] font-bold active:scale-[0.98] transition-transform">기본 시간 저장</button>
            </div>
          </div>
          <div class="bg-white rounded-[20px] border border-gray-200/80 p-3.5">
            <h4 class="text-[14px] font-bold text-gray-900">기사별 업로드 시간 <span class="text-[#007AFF]">${n ? `${n}명 선택` : ''}</span></h4>
            <p class="text-[12px] text-gray-500 mt-0.5">선택한 기사님은 기본 시간 대신 이 시간에 올릴 수 있어요.</p>
            <div class="mt-2 flex items-center gap-2 flex-wrap">
              <input id="sfStStart" type="time" value="${svEsc(SF.stStart || w.start)}" class="${inp}"><span class="font-bold text-gray-400">~</span><input id="sfStEnd" type="time" value="${svEsc(SF.stEnd || w.end)}" class="${inp}">
              <input id="sfStMemo" type="text" maxlength="40" value="${svEsc(SF.stMemo || '')}" placeholder="메모 (선택)" class="flex-1 min-w-[120px] px-2.5 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none">
            </div>
            <div class="mt-2 flex flex-wrap gap-2">
              <button type="button" onclick="sfSaveRules()" ${dis} class="flex-1 min-w-[170px] py-2.5 rounded-xl bg-[#AF52DE] text-white text-[13px] font-bold active:scale-[0.98] transition-transform">기사별 시간 적용${n ? ` (${n}명)` : ''}</button>
              <button type="button" onclick="sfDelRules()" ${selRules.length ? '' : 'disabled style="opacity:.4;pointer-events:none"'} class="flex-none px-3 py-2.5 rounded-xl border border-gray-300 bg-white text-gray-700 text-[13px] font-bold">기본 시간으로 되돌리기${selRules.length ? ` (${selRules.length}명)` : ''}</button>
            </div>
            ${n ? '' : '<p class="mt-1.5 text-[12px] font-bold text-[#FF9500]">왼쪽에서 기사를 먼저 선택하세요.</p>'}
            <div class="mt-3 pt-3 border-t border-gray-100">
              <h4 class="text-[13px] font-bold text-gray-900 mb-1.5">기사별 시간 목록 <span class="text-gray-400 font-semibold">${(SF.rules || []).length}명</span></h4>
              <div class="space-y-1.5 max-h-[28vh] overflow-y-auto no-scrollbar">${(SF.rules || []).length ? SF.rules.map(r => `<div class="flex items-center gap-2 px-3 py-2 rounded-xl bg-purple-50/60 border border-purple-100">
                  <div class="min-w-0 flex-1"><div class="text-[13px] font-bold text-gray-900 truncate">${svEsc(r.driver_name)} · ${svEsc(sfWinText(r.start_time, r.end_time))}${r.memo ? ` <span class="font-semibold text-gray-500">· ${svEsc(r.memo)}</span>` : ''}</div>
                    <div class="text-[12px] text-gray-400 truncate">${svEsc(r.updated_by || '')} · ${svEsc(new Date(r.updated_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</div></div>
                  <button type="button" onclick="sfDelRules('${svEsc(r.driver_name).replace(/'/g, "\\'")}')" class="flex-none text-[12px] font-bold text-[#FF3B30] px-2 py-1 rounded-lg bg-white border border-red-100">삭제</button>
                </div>`).join('') : '<div class="py-3 text-center text-[12px] text-gray-400">기사별 시간이 없어요. 모두 기본 시간을 써요.</div>'}</div>
            </div>
          </div>
          <button type="button" onclick="sfCloseSet(); openNoticeManageModal('safety')" class="w-full py-3 rounded-[16px] bg-white border border-gray-200/80 text-[14px] font-bold text-amber-700 flex items-center justify-center gap-1.5"><i class="ph-bold ph-megaphone"></i>기사 공지(안전) 설정</button>
        </section>`;
      document.getElementById('sfSetBody').innerHTML = `<div class="flex flex-wrap gap-3 items-start">${left}${right}</div>`;
    }
    async function sfSaveWin() {
      sfStKeep();
      const s = SF.winStartDraft || (SF.win || SF_WIN_DEF).start, e = SF.winEndDraft || (SF.win || SF_WIN_DEF).end;
      if (!sfTimeOk(s) || !sfTimeOk(e)) { showToastNotification('설정', '시간을 바르게 입력해 주세요.', 'warning'); return; }
      const { error } = await supabaseClient.from('app_settings').upsert({ key: 'safety_upload_window', value: { start: s, end: e } }, { onConflict: 'key' });
      if (error) { showToastNotification('저장 실패', dbErrorMessage(error), 'warning'); return; }
      SF.win = { start: s, end: e }; SF.winStartDraft = SF.winEndDraft = '';
      showToastNotification('설정', `기본 업로드 시간을 ${sfWinText(s, e)}로 저장했어요.`, 'success');
      sfRenderSet(); sfReloadPhone();
    }
    async function sfSaveRules() {
      sfStKeep();
      const names = [...SF.stSel].sort((a, b) => a.localeCompare(b, 'ko')), s = SF.stStart, e = SF.stEnd, memo = (SF.stMemo || '').trim();
      if (!names.length) { showToastNotification('설정', '기사를 먼저 선택하세요.', 'warning'); return; }
      if (!sfTimeOk(s) || !sfTimeOk(e)) { showToastNotification('설정', '시간을 바르게 입력해 주세요.', 'warning'); return; }
      showConfirmModal(async () => {
        const rows = names.map(nm => ({ driver_name: nm, start_time: s, end_time: e, memo: memo || null, updated_by: sfWho(), updated_at: new Date().toISOString() }));
        const { error } = await supabaseClient.from('safety_upload_rules').upsert(rows, { onConflict: 'driver_name' });
        if (error) { showToastNotification('저장 실패', dbErrorMessage(error), 'warning'); return; }
        SF.stMemo = '';
        showToastNotification('설정', `${names.length}명의 업로드 시간을 ${sfWinText(s, e)}로 정했어요.`, 'success');
        await sfLoadWin(); sfRenderSet(); sfReloadPhone();
      }, '기사별 업로드 시간', `<b>${sfNameList(names)}</b> 기사님${names.length > 1 ? ` (${names.length}명)` : ''}<br>업로드 가능 시간을 <b>${svEsc(sfWinText(s, e))}</b>로 정할까요?`);
    }
    function sfDelRules(one) {
      const names = one ? [one] : (SF.rules || []).filter(r => SF.stSel.has(r.driver_name)).map(r => r.driver_name);
      if (!names.length) return;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from('safety_upload_rules').delete().in('driver_name', names);
        if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); return; }
        showToastNotification('설정', `${names.length}명을 기본 시간으로 되돌렸어요.`, 'success');
        await sfLoadWin(); sfRenderSet(); sfReloadPhone();
      }, '기본 시간으로', `<b>${sfNameList(names)}</b> 기사님${names.length > 1 ? ` (${names.length}명)` : ''}의 기사별 시간을 지우고<br>기본 시간(${svEsc(sfWinText((SF.win || SF_WIN_DEF).start, (SF.win || SF_WIN_DEF).end))})으로 되돌릴까요?`);
    }
    // ----- 예외처리 팝업 (여러 기사 일괄) -----
    function sfOpenExc() {
      SF.exSel = new Set(SF.sel ? [SF.sel] : []); SF.exQ = ''; SF.exStart = SF.exStart || sfKst();
      document.getElementById('sfExcModal').classList.remove('hidden');
      sfRenderExc();
    }
    function sfCloseExc() { document.getElementById('sfExcModal').classList.add('hidden'); }
    const sfExOpen = () => { const m = document.getElementById('sfExcModal'); return m && !m.classList.contains('hidden'); };
    function sfExToggle(name) { if (!SF.exSel) SF.exSel = new Set(); SF.exSel.has(name) ? SF.exSel.delete(name) : SF.exSel.add(name); sfRenderExc(); }
    function sfExAll(on) {
      const q = (SF.exQ || '').toLowerCase();
      sfStats(SF.ym, SF.uploads, SF.drivers).filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q)).forEach(s => on ? SF.exSel.add(s.name) : SF.exSel.delete(s.name));
      sfRenderExc();
    }
    function sfExKeep() {                                                    // 다시 그리기 전에 입력값 보관
      const g = id => document.getElementById(id);
      if (g('sfExStart')) SF.exStart = g('sfExStart').value;
      if (g('sfExDays')) SF.exDays = g('sfExDays').value;
      if (g('sfExReason')) SF.exReason = g('sfExReason').value;
      if (g('sfExMemo')) SF.exMemo = g('sfExMemo').value;
    }
    function sfRenderExc() {
      if (!sfExOpen()) return;
      sfExKeep();
      const body = document.getElementById('sfExcModalBody');
      const today = sfKst(), ym = SF.ym, [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate();
      const all = sfStats(ym, SF.uploads, SF.drivers).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      SF.exSel = new Set([...(SF.exSel || [])].filter(n => all.some(s => s.name === n)));
      const sel = all.filter(s => SF.exSel.has(s.name)), n = sel.length;
      const q = (SF.exQ || '').toLowerCase(), list = all.filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q));
      const esc1 = v => svEsc(v).replace(/'/g, "\\'");
      // 왼쪽 : 기사 선택
      const left = `
        <section class="bg-white rounded-[20px] border border-gray-200/80 p-3.5 min-w-0" style="flex:1 1 300px;max-width:100%">
          <div class="flex items-center justify-between gap-2 mb-2"><h4 class="text-[14px] font-bold text-gray-900">기사 선택 <span class="text-[#007AFF]">${n}명</span></h4>
            <div class="flex gap-1"><button type="button" onclick="sfExAll(true)" class="text-[12px] font-bold text-[#007AFF] px-2 py-1 rounded-lg bg-blue-50">전체 선택</button><button type="button" onclick="sfExAll(false)" class="text-[12px] font-bold text-gray-600 px-2 py-1 rounded-lg bg-gray-100">선택 해제</button></div></div>
          <input id="sfExQ" type="search" value="${svEsc(SF.exQ || '')}" oninput="SF.exQ = this.value.trim(); sfExFilter()" placeholder="기사명 · 차량번호 검색" style="display:block;width:100%" class="mb-2 px-3 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none">
          <div id="sfExList" class="space-y-1 max-h-[52vh] overflow-y-auto no-scrollbar">${sfExListHtml(list)}</div>
        </section>`;
      // 오른쪽 : 달력(1명 선택 시 그 기사 기록 표시) · 입력 · 등록된 예외
      const one = n === 1 ? sel[0] : null, mineOne = one ? (SF.excs || []).filter(e => e.driver_name === one.name) : [];
      const first = new Date(y, m - 1, 1).getDay(), pick = SF.exStart || today;
      let cal = ['일', '월', '화', '수', '목', '금', '토'].map((w, i) => `<div class="text-center text-[12px] font-bold ${i === 0 ? 'text-[#FF3B30]' : 'text-gray-400'}">${w}</div>`).join('');
      for (let i = 0; i < first; i++) cal += '<div></div>';
      for (let d = 1; d <= last; d++) {
        const iso = `${ym}-${String(d).padStart(2, '0')}`, sun = new Date(y, m - 1, d).getDay() === 0, fut = iso > today;
        let cls = sun ? 'text-[#FF3B30]' : fut ? 'text-gray-400' : 'text-gray-700', mark = '';
        if (one) {                                                           // 기사 페이지 달력과 같은 규칙 : ○ 올림 · ✕ 배차일인데 안 올림 · 예외 · 제외
          const disp = one.dispDates.has(iso), up = one.dates.has(iso), ex = mineOne.some(e => e.kind === 'days' && sfExcHit(e, iso)), out = mineOne.some(e => e.kind === 'exclude' && sfExcHit(e, iso));
          if (up) { mark = '<b class="text-[#FF3B30] text-[13px] leading-none">○</b>'; cls += ' bg-green-50'; }
          else if (disp && out) { mark = '<span class="text-[12px] text-gray-500 leading-none">제외</span>'; cls += ' bg-gray-100'; }
          else if (disp && ex) { mark = '<span class="text-[12px] text-[#007AFF] leading-none">예외</span>'; cls += ' bg-blue-50'; }
          else if (!disp && ex && !fut) { mark = '<span class="text-[12px] text-gray-400 leading-none">예외</span>'; }
          else if (disp && iso < today) { mark = '<b class="text-[#FF3B30] text-[12px] leading-none">✕</b>'; cls += ' bg-orange-50'; }
          else if (!disp) cls += ' opacity-60';
        }
        cal += `<button type="button" onclick="sfPickDay('${iso}')" class="h-10 rounded-lg text-[12px] font-bold flex flex-col items-center justify-center gap-0.5 ${cls} ${iso === pick ? 'ring-2 ring-[#007AFF]' : iso === today ? 'ring-1 ring-gray-800/30' : ''} hover:opacity-80"><span class="leading-none">${d}</span>${mark}</button>`;
      }
      const selRows = (SF.excs || []).filter(e => SF.exSel.has(e.driver_name)).sort((a, b) => (b.start_date || '').localeCompare(a.start_date || '') || a.driver_name.localeCompare(b.driver_name, 'ko'));
      const exclNow = sel.filter(s => (SF.excs || []).some(e => e.driver_name === s.name && e.kind === 'exclude' && sfExcHit(e, today)));
      const md = iso => iso ? `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}` : '';
      const dis = n ? '' : 'disabled style="opacity:.4;pointer-events:none"';
      const right = `
        <section class="bg-white rounded-[20px] border border-gray-200/80 p-3.5 min-w-0" style="flex:1.4 1 380px;max-width:100%">
          <div class="flex items-center justify-between gap-2 mb-2"><h4 class="text-[14px] font-bold text-gray-900">${+m}월 달력</h4><span class="text-[12px] text-gray-400">${one ? `${svEsc(one.name)} 기사님 기록 · ` : n > 1 ? '여러 명 선택 · ' : ''}날짜를 누르면 시작일로</span></div>
          <div class="grid grid-cols-7 gap-1">${cal}</div>
          ${one ? `<div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] font-bold text-gray-500"><span><b class="text-[#FF3B30]">○</b> 올림</span><span><b class="text-[#FF3B30]">✕</b> 배차일인데 안 올림</span><span><b class="text-[#007AFF]">예외</b> 예외 인정</span><span><b class="text-gray-500">제외</b> 완전 제외</span><span class="text-gray-400">흐린 날 = 배차 없음</span></div>` : ''}
          <div class="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <label class="block"><span class="block text-[12px] font-bold text-gray-500 mb-1">시작일</span><input id="sfExStart" type="date" value="${svEsc(pick)}" onchange="SF.exStart = this.value; sfRenderExc()" style="display:block;width:100%" class="px-2.5 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none"></label>
            <label class="block"><span class="block text-[12px] font-bold text-gray-500 mb-1">기간</span><select id="sfExDays" style="display:block;width:100%" class="px-2.5 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none">${Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}" ${String(i + 1) === String(SF.exDays || 1) ? 'selected' : ''}>${i + 1}일</option>`).join('')}</select></label>
            <label class="block"><span class="block text-[12px] font-bold text-gray-500 mb-1">사유</span><select id="sfExReason" style="display:block;width:100%" class="px-2.5 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none">${SF_EXC_REASONS.map(r => `<option ${r === SF.exReason ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
            <label class="block"><span class="block text-[12px] font-bold text-gray-500 mb-1">메모 (선택)</span><input id="sfExMemo" type="text" maxlength="60" value="${svEsc(SF.exMemo || '')}" placeholder="예) 손목 부상" style="display:block;width:100%" class="px-2.5 py-2 rounded-xl bg-gray-100 text-[13px] font-semibold text-gray-900 outline-none"></label>
          </div>
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" onclick="sfAddExc('days')" ${dis} class="flex-1 min-w-[180px] py-2.5 rounded-xl bg-[#007AFF] text-white text-[13px] font-bold active:scale-[0.98] transition-transform">예외 등록${n ? ` (${n}명)` : ''}</button>
            <button type="button" onclick="sfAddExc('exclude')" ${dis} class="flex-none px-3 py-2.5 rounded-xl border border-[#FF3B30]/40 text-[#FF3B30] bg-white text-[13px] font-bold">완전 제외${n ? ` (${n}명)` : ''}</button>
            ${exclNow.length ? `<button type="button" onclick="sfEndExclude()" class="flex-none px-3 py-2.5 rounded-xl bg-gray-800 text-white text-[13px] font-bold">완전 제외 해제 (${exclNow.length}명)</button>` : ''}
          </div>
          <p class="mt-1.5 text-[12px] text-gray-400 leading-relaxed">${n ? '' : '<b class="text-[#FF9500]">왼쪽에서 기사를 먼저 선택하세요.</b> · '}예외 = 시작일부터 선택한 기간(최대 30일) 동안 배차일에 사진을 올린 것으로 인정 · 완전 제외 = 시작일부터 해제할 때까지 달성률 계산에서 빠지고 미달 판정을 하지 않음</p>
          <div class="mt-3 pt-3 border-t border-gray-100">
            <h4 class="text-[13px] font-bold text-gray-900 mb-1.5">선택한 기사 예외 기록 <span class="text-gray-400 font-semibold">${selRows.length}건</span></h4>
            <div class="space-y-1.5 max-h-[30vh] overflow-y-auto no-scrollbar">${selRows.length ? selRows.map(e => {
              const isEx = e.kind === 'exclude', active = isEx && sfExcHit(e, today);
              const range = isEx ? `${md(e.start_date)}부터${e.end_date ? ` ~ ${md(e.end_date)}` : ''}` : `${md(e.start_date)}${e.end_date !== e.start_date ? ` ~ ${md(e.end_date)}` : ''} (${Math.round((new Date(e.end_date) - new Date(e.start_date)) / 86400000) + 1}일)`;
              return `<div class="flex items-center gap-2 px-3 py-2 rounded-xl ${isEx ? 'bg-gray-50 border border-gray-200' : 'bg-blue-50/60 border border-blue-100'}">
                <span class="flex-none text-[12px] font-extrabold px-1.5 py-0.5 rounded-md ${isEx ? 'bg-gray-500 text-white' : 'bg-[#007AFF] text-white'}">${isEx ? (active ? '제외 중' : '제외') : '예외'}</span>
                <div class="min-w-0 flex-1"><div class="text-[13px] font-bold text-gray-900 truncate">${svEsc(e.driver_name)} · ${svEsc(range)} · ${svEsc(e.reason || '')}${e.memo ? ` <span class="font-semibold text-gray-500">· ${svEsc(e.memo)}</span>` : ''}</div>
                  <div class="text-[12px] text-gray-400 truncate">${svEsc(e.created_by || '')} · ${svEsc(new Date(e.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} 등록</div></div>
                ${active ? `<button type="button" onclick="sfEndExclude(${e.id})" class="flex-none text-[12px] font-bold text-gray-700 px-2 py-1 rounded-lg bg-white border border-gray-200">해제</button>` : ''}
                <button type="button" onclick="sfDelExc(${e.id})" class="flex-none text-[12px] font-bold text-[#FF3B30] px-2 py-1 rounded-lg bg-white border border-red-100">삭제</button>
              </div>`; }).join('') : `<div class="py-3 text-center text-[12px] text-gray-400">${n ? '등록된 예외가 없어요.' : '기사를 선택하면 기록이 보여요.'}</div>`}</div>
          </div>
        </section>`;
      body.innerHTML = `<div class="flex flex-wrap gap-3 items-start">${left}${right}</div>`;
    }
    function sfPickDay(iso) { SF.exStart = iso; const el = document.getElementById('sfExStart'); if (el) el.value = iso; sfRenderExc(); }
    function sfExListHtml(list) {
      const esc1 = v => svEsc(v).replace(/'/g, "\\'");
      return list.length ? list.map(s => {
        const on = SF.exSel.has(s.name);
        return `<button type="button" onclick="sfExToggle('${esc1(s.name)}')" class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border ${on ? 'border-[#007AFF] bg-blue-50/70' : 'border-gray-100 hover:bg-gray-50'} text-left">
          <span class="flex-none w-5 h-5 rounded-md border-2 ${on ? 'bg-[#007AFF] border-[#007AFF] text-white' : 'border-gray-300 bg-white'} flex items-center justify-center text-[12px]">${on ? '<i class="ph-bold ph-check"></i>' : ''}</span>
          <div class="min-w-0 flex-1"><div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(s.name)}</div><div class="text-[12px] text-gray-500 font-mono truncate">${svEsc(s.car || '-')}</div></div>
          <div class="flex-none text-right">${s.excluded ? '<div class="text-[12px] font-extrabold text-gray-400">제외</div>' : `<div class="text-[13px] font-extrabold" style="color:${s.pct >= SF_TARGET ? '#1E8E3E' : '#C2410C'}">${s.pct}%</div>`}<div class="text-[12px] text-gray-400">${s.days}/${s.op}일${s.excDays ? ' · 예외' + s.excDays : ''}</div></div>
        </button>`; }).join('') : '<div class="py-6 text-center text-[12px] text-gray-400">검색 결과가 없어요.</div>';
    }
    function sfExFilter() {                                                  // 검색 : 목록만 다시 그림 (한글 입력 끊김 방지)
      const box = document.getElementById('sfExList'); if (!box) return;
      const q = (SF.exQ || '').toLowerCase();
      box.innerHTML = sfExListHtml(sfStats(SF.ym, SF.uploads, SF.drivers).sort((a, b) => a.name.localeCompare(b.name, 'ko')).filter(s => !q || s.name.toLowerCase().includes(q) || String(s.car || '').toLowerCase().includes(q)));
    }
    const sfWho = () => { try { return (typeof isState !== 'undefined' && isState.me) || '사무실'; } catch (e) { return '사무실'; } };
    async function sfReloadExcs() { try { SF.excs = await sfLoadExcs(); } catch (e) { showToastNotification('안전관리', '예외를 불러오지 못했어요: ' + dbErrorMessage(e), 'warning'); } sfRender(); sfRenderExc(); }
    const sfNameList = names => names.length <= 3 ? names.map(svEsc).join(', ') : `${names.slice(0, 3).map(svEsc).join(', ')} 외 ${names.length - 3}명`;
    async function sfAddExc(kind) {
      sfExKeep();
      const names = [...(SF.exSel || [])].sort((a, b) => a.localeCompare(b, 'ko'));
      if (!names.length) { showToastNotification('예외처리', '기사를 먼저 선택하세요.', 'warning'); return; }
      const start = SF.exStart, n = Math.max(1, Math.min(30, +SF.exDays || 1)), reason = SF.exReason || SF_EXC_REASONS[0], memo = (SF.exMemo || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '')) { showToastNotification('예외처리', '시작일을 골라 주세요.', 'warning'); return; }
      const today = sfKst();
      // 완전 제외는 이미 제외 중인 기사는 빼고
      const targets = kind === 'exclude' ? names.filter(nm => !(SF.excs || []).some(e => e.driver_name === nm && e.kind === 'exclude' && sfExcHit(e, start > today ? start : today))) : names;
      if (!targets.length) { showToastNotification('예외처리', '선택한 기사는 이미 모두 완전 제외 중이에요.', 'info'); return; }
      const rows = targets.map(nm => { const d = SF.drivers.find(x => x.name === nm) || {}; return { driver_name: nm, vehicle_no: d.car || null, kind, start_date: start, end_date: kind === 'days' ? sfAddDays(start, n - 1) : null, reason, memo: memo || null, created_by: sfWho() }; });
      const mdk = iso => `${+iso.slice(5, 7)}월 ${+iso.slice(8, 10)}일`;
      const who = `<b>${sfNameList(targets)}</b> 기사님${targets.length > 1 ? ` (${targets.length}명)` : ''}`;
      const skip = targets.length < names.length ? `<br><span style="color:#8E8E93">이미 제외 중인 ${names.length - targets.length}명은 빼고 처리해요.</span>` : '';
      const msg = kind === 'days' ? `${who}<br>${mdk(start)} ~ ${mdk(rows[0].end_date)} (${n}일) · ${svEsc(reason)}<br>이 기간은 사진을 올린 것으로 인정할까요?`
                                  : `${who}을 ${mdk(start)}부터<br>업로드율 계산에서 <b>완전 제외</b>할까요?<br><span style="color:#8E8E93">해제하기 전까지 미달 판정을 하지 않아요.</span>${skip}`;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from(SF_EXC_TABLE).insert(rows);
        if (error) { showToastNotification('예외처리 실패', dbErrorMessage(error), 'warning'); return; }
        SF.exMemo = '';
        showToastNotification('예외처리', kind === 'days' ? `${targets.length}명 · ${n}일 예외를 등록했어요.` : `${targets.length}명을 완전 제외로 바꿨어요.`, 'success');
        await sfReloadExcs(); sfReloadPhone();
      }, kind === 'days' ? '예외 등록' : '완전 제외', msg);
    }
    function sfDelExc(id) {
      const e = (SF.excs || []).find(x => x.id === id); if (!e) return;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from(SF_EXC_TABLE).delete().eq('id', id);
        if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); return; }
        showToastNotification('예외처리', '삭제했어요.', 'success');
        await sfReloadExcs(); sfReloadPhone();
      }, '예외 삭제', `${svEsc(e.driver_name)} 기사님 ${e.kind === 'exclude' ? '완전 제외' : '예외'} 기록을 삭제할까요?<br><span style="color:#8E8E93">삭제하면 그 기간은 원래대로 계산돼요.</span>`);
    }
    // 해제 = 어제까지로 끝냄 (지난 기록은 그대로) · 오늘 이후 시작한 것은 삭제 · id 없으면 선택한 기사 모두
    function sfEndExclude(id) {
      const today = sfKst(), yest = sfAddDays(today, -1);
      const recs = (SF.excs || []).filter(e => e.kind === 'exclude' && sfExcHit(e, today) && (id ? e.id === id : (SF.exSel || new Set()).has(e.driver_name)));
      if (!recs.length) return;
      const names = [...new Set(recs.map(e => e.driver_name))];
      showConfirmModal(async () => {
        const ends = recs.filter(e => e.start_date <= yest).map(e => e.id), dels = recs.filter(e => e.start_date > yest).map(e => e.id);
        if (ends.length) { const { error } = await supabaseClient.from(SF_EXC_TABLE).update({ end_date: yest }).in('id', ends); if (error) { showToastNotification('해제 실패', dbErrorMessage(error), 'warning'); return; } }
        if (dels.length) { const { error } = await supabaseClient.from(SF_EXC_TABLE).delete().in('id', dels); if (error) { showToastNotification('해제 실패', dbErrorMessage(error), 'warning'); return; } }
        showToastNotification('예외처리', `${names.length}명 완전 제외를 해제했어요. 오늘부터 다시 계산돼요.`, 'success');
        await sfReloadExcs(); sfReloadPhone();
      }, '완전 제외 해제', `<b>${sfNameList(names)}</b> 기사님${names.length > 1 ? ` (${names.length}명)` : ''} 완전 제외를 해제할까요?<br><span style="color:#8E8E93">오늘부터 다시 업로드율을 계산해요.</span>`);
    }
    async function sfCopyUrl() {
      const url = SF_PUBLIC_URL;
      try { await navigator.clipboard.writeText(url); } catch (e) { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
      showToastNotification('주소 복사 완료', '월임 차량 기사님들께 이 주소를 공유하세요.', 'success');
    }
    // 다운로드 : 월별 · 기사별 (총 배차일 · 업로드일 · 예외 인정일 · 달성률 · 85% 기준 · 중복 확정) · 홈화면과 기사 관리 모두 같은 파일
    async function sfDownload() {
      showBusy('엑셀 만드는 중...');
      try {
        const today = sfKst();
        const { data: first } = await supabaseClient.from(SF_TABLE).select('upload_date').order('upload_date', { ascending: true }).limit(1);
        const startYm = first && first[0] ? String(first[0].upload_date).slice(0, 7) : today.slice(0, 7);
        const months = []; { let [y, m] = startYm.split('-').map(Number); const endYm = today.slice(0, 7); while (true) { const ym = `${y}-${String(m).padStart(2, '0')}`; months.push(ym); if (ym >= endYm) break; m++; if (m > 12) { m = 1; y++; } } }
        const all = await sfLoadUploads(`${months[0]}-01`, today);
        const disp = await sfLoadDisp(`${months[0]}-01`, today);
        const excs = await sfLoadExcs();
        // 사무실에서 미업로드로 되돌린 기록 (사진 유지기간 동안 보관) → 비고 + 건마다 시트
        let dels = [];
        try { const q = await supabaseClient.from('safety_upload_deletions').select('*').gte('upload_date', `${months[0]}-01`).order('upload_date', { ascending: true }).order('driver_name', { ascending: true }); dels = (q && q.data) || []; } catch (e) { dels = []; }
        if (!SF.drivers.length) SF.drivers = await sfLoadDrivers();
        await costLoadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('월별 업로드', { views: [{ state: 'frozen', ySplit: 3, showGridLines: false }] });
        const F = (o) => ({ name: '맑은 고딕', size: 11, ...(o || {}) });
        ws.columns = [10, 14, 16, 11, 10, 11, 10, 11, 10, 16, 34].map(w => ({ width: w }));
        ws.mergeCells('A1:K1');
        ws.getCell('A1').value = `안전관리 월임 차량 사진 업로드 현황 (${months[0].replace('-', '.')} ~ ${months[months.length - 1].replace('-', '.')})`;
        ws.getCell('A1').font = F({ size: 16, bold: true }); ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }; ws.getRow(1).height = 30;
        ws.getCell('K2').value = `기준 ${SF_TARGET}% · 달성률 = (업로드일 + 예외 인정일) ÷ 총 배차일 · 완전 제외 기간과 중복 확정은 빠짐`; ws.getCell('K2').alignment = { horizontal: 'right' }; ws.getCell('K2').font = F({ size: 9, color: { argb: 'FF8E8E93' } });
        const head = ['월', '기사명', '차량번호', '총 배차일', '업로드일', '예외 인정일', '달성률', `${SF_TARGET}% 기준`, '중복 확정', '운송사', '비고 (예외 사유)'];
        head.forEach((h, i) => { const c = ws.getRow(3).getCell(i + 1); c.value = h; c.font = F({ bold: true, color: { argb: 'FFFFFFFF' } }); c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } }; c.alignment = { horizontal: 'center', vertical: 'middle' }; });
        ws.getRow(3).height = 20;
        let r = 4, rowsN = 0;
        const thin = { style: 'thin', color: { argb: 'FFBFBFBF' } };
        months.slice().reverse().forEach(ym => {
          const [yy, mm] = ym.split('-').map(Number), mFrom = `${ym}-01`, mTo = `${ym}-${String(new Date(yy, mm, 0).getDate()).padStart(2, '0')}`;
          sfStats(ym, all, SF.drivers, excs, disp).filter(s => s.opAll || s.count).sort((a, b) => a.name.localeCompare(b.name, 'ko')).forEach(s => {
            const row = ws.getRow(r++), under = !s.excluded && s.op && s.pct < SF_TARGET; rowsN++;
            const notes = s.excRows.filter(e => e.start_date <= mTo && (!e.end_date || e.end_date >= mFrom)).sort((a, b) => a.start_date.localeCompare(b.start_date))
              .map(e => `${e.kind === 'exclude' ? '완전 제외' : '예외'} ${+e.start_date.slice(5, 7)}/${+e.start_date.slice(8)}${e.kind === 'exclude' ? (e.end_date ? `~${+e.end_date.slice(5, 7)}/${+e.end_date.slice(8)}` : '~') : (e.end_date !== e.start_date ? `~${+e.end_date.slice(5, 7)}/${+e.end_date.slice(8)}` : '')} ${e.reason || ''}${e.memo ? `(${e.memo})` : ''}`.trim()).join(', ');
            const revs = dels.filter(d => d.driver_name === s.name && String(d.upload_date) >= mFrom && String(d.upload_date) <= mTo).map(d => `미업로드 처리 ${+String(d.upload_date).slice(5, 7)}/${+String(d.upload_date).slice(8, 10)}${d.reason ? `(${String(d.reason).replace(/\s+/g, ' ').slice(0, 30)})` : ''}`);
            const notesAll = [notes, ...revs].filter(Boolean).join(', ');
            // 운송사 = '운송사' 시트에 붙여넣은 명단에서 성명(B열)이 같은 사람의 운송사(F열) · 없으면 '확인 필요'
            const rn = r - 1, look = `INDEX('운송사'!$F:$F,MATCH(B${rn},'운송사'!$B:$B,0))`;
            const carrier = { formula: `IFERROR(IF(${look}="","확인 필요",${look}),"확인 필요")`, result: '확인 필요' };
            [`${+ym.slice(0, 4)}년 ${+ym.slice(5)}월`, s.name, s.car || '', s.op, s.upDays, s.excDays, s.op ? s.pct / 100 : '-', s.excluded ? '제외' : !s.op ? '-' : under ? '미달' : '달성', s.conf || 0, carrier, notesAll].forEach((v, i) => {
              const c = row.getCell(i + 1); c.value = v;
              c.font = F(i === 7 ? { bold: true, color: { argb: s.excluded ? 'FF8E8E93' : under ? 'FFFF3B30' : 'FF1E8E3E' } } : i === 5 && s.excDays ? { color: { argb: 'FF007AFF' }, bold: true } : i === 8 && s.conf ? { color: { argb: 'FFFF3B30' }, bold: true } : {});
              c.alignment = { horizontal: i === 10 ? 'left' : 'center', vertical: 'middle', wrapText: i === 10 };
              c.border = { top: thin, bottom: thin, left: thin, right: thin };
              if (under) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1F0' } };
              else if (s.excluded) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F7' } };
            });
            row.getCell(7).numFmt = '0%'; row.height = 19.5;
          });
        });
        ws.autoFilter = `A3:K${Math.max(3, r - 1)}`;
        // '운송사' 시트 : 기사 명단을 그대로 붙여넣는 칸 (1행 제목 · 2행부터 붙여넣기)
        const cs = wb.addWorksheet('운송사', { views: [{ state: 'frozen', ySplit: 1 }] });
        const cHead = ['NO', '성명', '톤수', '차량번호', '차량번호 변환', '운송사', '전화번호', '본주소', '입사일', 'SCEID', 'SCE비밀번호', '투잡여부', '비고'];
        cs.columns = [6, 12, 8, 14, 14, 16, 15, 36, 12, 14, 14, 10, 24].map(w => ({ width: w }));
        cHead.forEach((h, i) => { const c = cs.getRow(1).getCell(i + 1); c.value = h; c.font = F({ bold: true, color: { argb: 'FFFFFFFF' } }); c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i === 1 || i === 5 ? 'FFED7D31' : 'FF4472C4' } }; c.alignment = { horizontal: 'center', vertical: 'middle' }; c.border = { top: thin, bottom: thin, left: thin, right: thin }; });
        cs.getRow(1).height = 20;
        for (let k = 2; k <= 301; k++) { const row = cs.getRow(k); for (let i = 1; i <= cHead.length; i++) { const c = row.getCell(i); c.font = F(); c.border = { top: thin, bottom: thin, left: thin, right: thin }; c.alignment = { vertical: 'middle', horizontal: i === 8 || i === 13 ? 'left' : 'center' }; } }
        // 미업로드로 되돌린 건마다 시트 'YYMMDD_기사이름(차량번호 뒤 4자리)' : 사무실 표시가 들어간 사진 그대로
        const usedNames = new Set(['월별 업로드', '운송사']), tsK = v => v ? new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        for (let k = 0; k < dels.length; k++) {
          const d = dels[k], dd = String(d.upload_date), last4 = (String(d.vehicle_no || '').match(/\d/g) || []).slice(-4).join('');
          showBusy(`엑셀 만드는 중... (미업로드 사진 ${k + 1} / ${dels.length})`);
          let nm = `${dd.slice(2, 4)}${dd.slice(5, 7)}${dd.slice(8, 10)}_${d.driver_name}${last4 ? `(${last4})` : ''}`.replace(/[\\\/\?\*\[\]:']/g, '').slice(0, 31);
          const base = nm; let dup = 2; while (usedNames.has(nm)) { const suf = `_${dup++}`; nm = base.slice(0, 31 - suf.length) + suf; } usedNames.add(nm);
          const sh = wb.addWorksheet(nm, { views: [{ showGridLines: false }] });
          sh.columns = [{ width: 16 }, { width: 72 }];
          sh.mergeCells('A1:B1'); sh.getCell('A1').value = `미업로드 처리 · ${d.driver_name} · ${+dd.slice(5, 7)}월 ${+dd.slice(8, 10)}일`; sh.getCell('A1').font = F({ size: 15, bold: true }); sh.getRow(1).height = 26;
          const info = [['기사명', d.driver_name], ['차량번호', d.vehicle_no || ''], ['배송일', dd], ['올린 시각', tsK(d.uploaded_at)], ['미업로드 처리', tsK(d.deleted_at)], ['처리자', d.deleted_by || ''], ['사유', d.reason || ''], ['기사님 확인', d.driver_seen_at ? tsK(d.driver_seen_at) : '아직 확인 전']];
          info.forEach(([lab, val], i) => {
            const row = sh.getRow(3 + i), a = row.getCell(1), b = row.getCell(2);
            a.value = lab; a.font = F({ bold: true, color: { argb: 'FF6E6E73' } }); a.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F7' } };
            b.value = val; b.font = F(lab === '사유' ? { bold: true, color: { argb: 'FFFF3B30' } } : {}); b.alignment = { wrapText: true, vertical: 'middle' };
            [a, b].forEach(c => { c.border = { top: thin, bottom: thin, left: thin, right: thin }; });
            if (lab === '사유') row.height = Math.max(20, 16 * Math.ceil(String(val).length / 40 + (String(val).match(/\n/g) || []).length));
          });
          let rr = 3 + info.length + 1;                                     // 0부터 세는 행 번호 (사진 위치)
          const urls = Array.isArray(d.photo_urls) ? d.photo_urls : [];
          if (!urls.length) sh.getCell(`A${rr + 1}`).value = '사진이 없어요 (보관기간이 지나 지워졌어요)';
          for (let i = 0; i < urls.length; i++) {
            sh.getCell(`A${rr + 1}`).value = `사진 ${i + 1}`; sh.getCell(`A${rr + 1}`).font = F({ bold: true }); rr += 1;
            try {
              const im = await sfMarkedImage(urls[i], (d.marks || [])[i], 1400);
              const id = wb.addImage({ base64: im.dataUrl, extension: 'jpeg' }), W = 560, H = Math.round(W * im.h / im.w);
              sh.addImage(id, { tl: { col: 0, row: rr }, ext: { width: W, height: H } });
              rr += Math.ceil(H / 20) + 2;
            } catch (e) {
              sh.getCell(`A${rr + 1}`).value = { text: '사진을 불러오지 못했어요 (눌러서 열기)', hyperlink: urls[i] }; rr += 2;
            }
          }
        }
        wb.calcProperties = Object.assign(wb.calcProperties || {}, { fullCalcOnLoad: true });
        const buf = await wb.xlsx.writeBuffer();
        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `안전관리 월임 차량 사진 업로드 현황_${today.replace(/-/g, '')}.xlsx`;
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        showToastNotification('다운로드', `${months.length}개월 · 기사 ${rowsN}줄${dels.length ? ` · 미업로드 처리 ${dels.length}건 시트` : ''}을 받았어요.`, 'success');
      } catch (e) { showToastNotification('다운로드 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); }
    }
    // ===== 안전관리 주간 보고 (때때) : safety_weekly_reports (매주 월요일 10:00 서버 자동 생성) =====
    //  · 사무실 로그인 때 안 본 최신 보고가 있으면 오른쪽 아래 때때 알림에 '새로운 보고서가 있어요.' → 누르면 때때 채팅창에 보고
    //  · 안전관리 홈화면 '주간 보고' 버튼 → 바로 채팅창에 보고
    const SF_WK_SEEN = 'sf_weekly_seen';
    async function sfWeeklyShow(manual) {
      if (!supabaseClient || !(isLoggedIn && currentRole === 'office')) return;
      let row = null;
      try {
        const { data, error } = await supabaseClient.from('safety_weekly_reports').select('week_start, data, created_at').order('week_start', { ascending: false }).limit(1);
        if (error) throw error; row = data && data[0];
      } catch (e) { if (manual) showToastNotification('주간 보고', '불러오지 못했어요: ' + dbErrorMessage(e), 'warning'); return; }
      if (!row) { if (manual) showToastNotification('주간 보고', '아직 만들어진 주간 보고가 없어요. 매주 월요일 오전 10시에 만들어져요.', 'info'); return; }
      if (manual) { sfWeeklyChat(row); return; }
      let seen = ''; try { seen = localStorage.getItem(SF_WK_SEEN) || ''; } catch (e) {}
      if (seen >= String(row.week_start)) return;
      upSt.rep = row; upSt.repHide = false; upRender();                     // 때때 알림 : '새로운 보고서가 있어요.'
    }
    // 때때 채팅창에 보고 올리기
    function sfWeeklyChat(row) {
      row = row || upSt.rep; if (!row) return;
      try { localStorage.setItem(SF_WK_SEEN, String(row.week_start)); } catch (e) {}
      if (upSt.rep && String(upSt.rep.week_start) === String(row.week_start)) { upSt.rep = null; upRender(); }
      const d = row.data || {}, md = iso => iso ? `${+String(iso).slice(5, 7)}/${+String(iso).slice(8, 10)}` : '';
      const avg = Math.round(+d.avg_pct || 0), prev = d.prev_avg == null ? null : Math.round(+d.prev_avg), diff = prev == null ? null : avg - prev;
      const under = Array.isArray(d.under) ? d.under : [];
      const names = under.slice(0, 6).map(u => `${svEsc(u.name)} ${Math.round(+u.pct || 0)}%`).join(', ') + (under.length > 6 ? ` 외 ${under.length - 6}명` : '');
      const box = (label, val, sub, cls) => `<div class="rounded-xl bg-gray-50 border border-gray-100 px-2.5 py-2"><div class="text-[12px] font-bold text-gray-500">${label}</div><div class="text-[17px] font-extrabold ${cls || 'text-gray-900'}">${val}</div>${sub ? `<div class="text-[12px] font-bold">${sub}</div>` : ''}</div>`;
      const html = `<div class="text-[12px] font-bold text-amber-600">주간 안전관리 보고</div>
        <div class="text-[14px] font-extrabold text-gray-900">지난주 (${md(d.first_day || d.start)} ~ ${md(d.last_day || d.end)}) 차량 사진</div>
        <div class="mt-2 grid grid-cols-2 gap-1.5">
          ${box('업로드한 기사', `${d.uploaders ?? 0} / ${d.drivers_total ?? 0}명`)}
          ${box('평균 달성률', `${avg}%`, diff == null ? '' : diff >= 0 ? `<span class="text-[#1E8E3E]">▲ ${diff}%p (전주 ${prev}%)</span>` : `<span class="text-[#FF3B30]">▼ ${-diff}%p (전주 ${prev}%)</span>`, avg >= SF_TARGET ? 'text-[#1E8E3E]' : 'text-[#C2410C]')}
        </div>
        <div class="mt-1.5 rounded-xl border ${under.length ? 'border-red-100 bg-red-50/60' : 'border-gray-100 bg-gray-50'} px-2.5 py-2">
          <div class="text-[12px] font-bold ${under.length ? 'text-[#FF3B30]' : 'text-gray-700'}">85% 미달 ${d.under_count ?? under.length}명</div>
          <div class="text-[12px] text-gray-700 leading-relaxed">${under.length ? names : '모두 기준을 넘었어요 👏'}</div>
        </div>
        <div class="mt-1.5 rounded-xl border ${d.dup_pending ? 'border-amber-200 bg-amber-50' : 'border-gray-100 bg-gray-50'} px-2.5 py-2">
          <div class="text-[12px] font-bold ${d.dup_pending ? 'text-amber-700' : 'text-gray-700'}">중복 의심 사진 ${d.dup_photos ?? 0}장</div>
          <div class="text-[12px] text-gray-700">${d.dup_pending ? `검증 대기 ${d.dup_pending}건${d.dup_confirmed ? ` · 중복 확정 ${d.dup_confirmed}건` : ''}` : d.dup_confirmed ? `중복 확정 ${d.dup_confirmed}건` : '검증할 사진이 없어요'}</div>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          ${d.dup_pending ? `<button type="button" onclick="ibToggle(false); showSafetyView(); setTimeout(() => sfOpenDup(), 300)" class="px-3 py-1.5 rounded-full bg-amber-500 text-white text-[12px] font-bold">중복 의심 검증하기</button>` : ''}
          <button type="button" onclick="ibToggle(false); showSafetyView()" class="px-3 py-1.5 rounded-full bg-[#007AFF] text-white text-[12px] font-bold">안전관리 열기</button>
        </div>`;
      if (!ib.open) ibToggle(true);
      ibBot(html);
    }
