// 구간차량 관리 (기사님 페이지 · 실시간 대시보드 · 홈화면 주소록 · 배차 내역 · 출발시간 · 기사 변경) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음. 불러오기 표시를 거는 1줄은 원래 실행 순서를 지키려고 index.html 에 남김)
    // ==========================================
    // [구간차량 관리 뷰 (사무실 전용) - 버튼만 먼저, 기능은 추후]
    // ==========================================
    let currentSectionTab = 'home';
    const SECTION_TABS = {
      home:      { title: '구간차량 관리', icon: 'ph-truck' },
      driver:    { title: '기사님 페이지',  icon: 'ph-user' },
      dashboard: { title: '실시간 대시보드', icon: 'ph-chart-line-up' },
      sms:       { title: '도착 문자 관리', icon: 'ph-chat-text' }
    };

    function showSectionVehicleView() {
      if (!(typeof navCanAny === 'function' ? navCanAny('menu-section-vehicle') : (isLoggedIn && currentRole === 'office'))) {
        showToastNotification('접근 제한', '사무실 담당자 로그인 후 이용할 수 있습니다.', 'warning');
        return;
      }
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      palletViewArea.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      document.getElementById('sectionVehicleViewArea').classList.remove('hidden');
      headerPageTitle.textContent = '구간차량 관리';
      switchSectionTab(currentSectionTab);
      svLoadFromDb(false);
    }

    function switchSectionTab(tab) {
      if (!SECTION_TABS[tab]) return;
      currentSectionTab = tab;
      Object.keys(SECTION_TABS).forEach(k => {
        const el = document.getElementById('tabSection_' + k);
        if (el) el.classList.toggle('active', k === tab);
      });
      document.getElementById('svPaneIcon').className = 'ph-bold ' + SECTION_TABS[tab].icon + ' text-3xl';
      document.getElementById('svPaneTitle').textContent = SECTION_TABS[tab].title;
      const isHomeTab = tab === 'home';
      const isSmsTab = tab === 'sms';
      const isDriverTab = tab === 'driver';
      const isDashTab = tab === 'dashboard';
      document.getElementById('svDashPane').classList.toggle('hidden', !isDashTab);
      document.getElementById('svHomePane').classList.toggle('hidden', !isHomeTab);
      document.getElementById('svSmsPane').classList.toggle('hidden', !isSmsTab);
      document.getElementById('svDriverPane').classList.toggle('hidden', !isDriverTab);
      document.getElementById('sectionVehiclePane').classList.toggle('hidden', isHomeTab || isSmsTab || isDriverTab || isDashTab);
      if (isHomeTab || isSmsTab) svRenderAll();
      if (isDriverTab || isDashTab) svInitDriverPane();
    }

    // ---------- 구간차량 관리 > 기사님 페이지 : 기사 실시간 현황 + 기사 화면 관리자 보기 (driver/index.html) ----------
    const SV_DRIVER_PATH = 'driver/';                                       // 관리자 미리보기(같은 사이트 안에서만 관리자 확인) : Render 의 driver/
    const SV_DRIVER_PUBLIC_URL = 'https://delivery-connect.jette-miryang.workers.dev/';   // 기사님 공유 주소 : Cloudflare (무료 · 무제한)
    let svDrvList = [], svDrvSelected = '', svDrvQuery = '', svDrvDate = '', svDrvTimer = null, svDrvBusy = false;
    function svDriverUrl() { return SV_DRIVER_PUBLIC_URL; }
    function svInitDriverPane() {
      document.getElementById('svDriverUrl').textContent = svDriverUrl();
      svDrvLoad(true);
      if (!svDrvTimer) svDrvTimer = setInterval(() => {      // 탭이 보이는 동안 6초마다 현황 갱신
        const pane = document.getElementById(currentSectionTab === 'dashboard' ? 'svDashPane' : 'svDriverPane');
        if ((currentSectionTab === 'driver' || currentSectionTab === 'dashboard') && pane && pane.offsetParent !== null && document.visibilityState === 'visible') svDrvLoad(false);
      }, 6000);
    }
    // driver/index.html 이 '관리자 보기'로 열려도 되는지 확인 요청 → 사무실 로그인 상태일 때만 허용
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'drv:admin-hello') return;
      const ok = ['svDriverFrame', 'sfFrame'].some(id => { const f = document.getElementById(id); return f && e.source === f.contentWindow; });
      if (!ok) return;
      e.source.postMessage({ type: 'drv:admin-ok', ok: !!(isLoggedIn && currentRole === 'office') }, location.origin);
    });
    async function svDrvLoad(showError) {
      if (svDrvBusy) return;
      const meta = document.getElementById('svDrvMeta');
      if (!supabaseClient) { meta.textContent = 'Supabase 미연결'; svDrvList = []; svDrvRender(); return; }
      svDrvBusy = true;
      try {
        const latest = await supabaseClient.from('dispatch_data').select('delivery_date').order('delivery_date', { ascending: false }).limit(1);
        if (latest.error) throw latest.error;
        svDrvDate = (latest.data && latest.data[0] && latest.data[0].delivery_date) || '';
        const all = [];
        if (svDrvDate) {
          for (let from = 0; from < 50000; from += 1000) {
            const { data, error } = await supabaseClient.from('dispatch_data').select('*').eq('delivery_date', svDrvDate).order('id').range(from, from + 999);
            if (error) throw error;
            all.push(...(data || []));
            if (!data || data.length < 1000) break;
          }
        }
        // 같은 날 재업로드 : (센터, 매장코드) 최신 행만 (구간차량 관리 홈화면과 동일 규칙)
        const latestBy = new Map();
        all.forEach(r => latestBy.set((r.center_name || r.center_code || '') + '|' + r.business_code, r));
        const byDriver = new Map();
        [...latestBy.values()].sort((a, b) => a.id - b.id).forEach(r => {
          const name = (r.driver_name || '').trim();
          if (!name || !r.vehicle_no) return;
          if (!byDriver.has(name)) byDriver.set(name, { name, vehicleNo: r.vehicle_no || '', phone: r.driver_phone || '', center: r.center_name || r.center_code || '', vehicleType: r.vehicle_type || '', stores: new Map(), started: '' });
          const d = byDriver.get(name);
          if (r.started_at && !d.started) d.started = r.started_at;
          if (r.started_ts && !d.startedTs) d.startedTs = r.started_ts;
          const key = r.business_code || ('id' + r.id);
          const st = d.stores.get(key) || { id: r.id, code: r.business_code || '', name: r.business_name || key, done: false, arrived: false, order: null, eta: null, arrAt: '', doneAt: '' };
          if (r.is_completed) { st.done = true; st.doneAt = svHm(r.completed_ts, r.completed_at); st.doneTs = r.completed_ts ? Date.parse(r.completed_ts) : 0; }
          if (r.arrived_at || r.arrived_ts) { st.arrived = true; st.arrAt = svHm(r.arrived_ts, r.arrived_at); }
          if (r.route_order != null && st.order == null) st.order = +r.route_order;
          if (r.eta_ts && !st.eta) st.eta = Date.parse(r.eta_ts);
          d.stores.set(key, st);
        });
        // 위치 공유에 동의한 기사의 마지막 위치 (표가 아직 없으면 건너뜀)
        const locBy = new Map(), locStatusBy = new Map();
        svDashHasLocTable = true;
        try {
          const loc = await supabaseClient.from('driver_locations').select('*');
          if (loc.error) throw loc.error;
          (loc.data || []).forEach(l => { if (l.delivery_date === svDrvDate || !l.delivery_date) locStatusBy.set(l.driver_name, String(l.status || '')); });
          (loc.data || []).forEach(l => { if (l.lat != null && l.lng != null) locBy.set(l.driver_name, { lat: +l.lat, lng: +l.lng, acc: l.accuracy, at: l.device_at ? Date.parse(l.device_at) : 0, date: l.delivery_date }); });
        } catch (e) { svDashHasLocTable = false; }
        svDashHasEtaCol = all.length > 0 && ('eta_ts' in all[0]);
        svDrvList = [...byDriver.values()].map(d => {
          // 미완료 : 기사가 정한 순서(route_order) → 업로드 순서 / 완료 : 완료한 순서대로 아래에
          const stores = [...d.stores.values()].sort((a, b) => (a.done - b.done) || (a.done ? (a.doneTs || 0) - (b.doneTs || 0) : ((a.order ?? 1e9) - (b.order ?? 1e9)) || (a.id - b.id)));
          const done = stores.filter(x => x.done).length;
          const at = stores.find(x => x.arrived && !x.done);
          const next = at || stores.find(x => !x.done) || null;
          const loc = locBy.get(d.name);
          return { name: d.name, vehicleNo: d.vehicleNo, phone: d.phone, center: d.center, vehicleType: d.vehicleType, total: stores.length, done, started: d.started,
                   startedAt: svHm(d.startedTs, d.started), atStore: at ? at.name : '', stores, next, loc: loc && loc.date === svDrvDate ? loc : null, locStatus: locStatusBy.get(d.name) || '' };
        }).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
        const notice = document.getElementById('svDrvNotice');
        const noCols = all.length > 0 && !('is_completed' in all[0]);
        notice.classList.toggle('hidden', !noCols);
        if (noCols) notice.textContent = '서버에 진행 기록 칸이 아직 없어 실시간 동기화가 꺼져 있습니다. Supabase SQL Editor 에서 기사전용_DB_마이그레이션_v4.sql 을 실행하면 바로 켜집니다.';
        const now = new Date();
        meta.textContent = svDrvDate ? `배송일 ${svDrvDate} · 기사 ${svDrvList.length}명 · ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} 갱신` : '업로드된 배차가 없습니다';
      } catch (err) {
        console.warn('기사 현황 조회 실패', err);
        if (showError) meta.textContent = '현황을 불러오지 못했습니다';
      } finally { svDrvBusy = false; }
      svDrvRender();
      svDashRender();
    }

    // ---------- 구간차량 관리 > 실시간 대시보드 ----------
    let svDashQuery = '', svDashSectionOnly = false, svDashHasLocTable = true, svDashHasEtaCol = true;
    const svDashOpen = new Set();           // 펼친 기사 카드
    const svDashRegion = new Map();         // 기사명 → { key, name, at } (위치 → 동 이름, 카카오 조회 결과)
    let svDashRegionOff = false;
    function svHm(ts, kor) {                // 정확한 시각(ISO) 우선, 없으면 'HH시 MM분 …' 에서 추출
      if (ts) { const d = new Date(ts); if (!isNaN(d)) return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
      const m = String(kor || '').match(/(\d+)\s*시\s*(\d+)\s*분/);
      return m ? m[1].padStart(2, '0') + ':' + m[2].padStart(2, '0') : '';
    }
    const svHmMs = (ms) => svHm(new Date(ms).toISOString());
    function svDashToggleSection() {
      svDashSectionOnly = !svDashSectionOnly;
      const b = document.getElementById('svDashOnlySection');
      b.className = 'text-[12px] font-bold px-2.5 py-1.5 rounded-lg ' + (svDashSectionOnly ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600');
      svDashRender();
    }
    // 위치 좌표 → '부산 해운대구 우동' (Edge Function 'kakao' 사용 · 기사당 2분에 1번, 100m 이상 움직였을 때만)
    async function svDashLookupRegion(d) {
      if (svDashRegionOff || !d.loc || !supabaseClient || !supabaseClient.functions) return;
      const key = d.loc.lat.toFixed(3) + ',' + d.loc.lng.toFixed(3);
      const prev = svDashRegion.get(d.name);
      if (prev && (prev.key === key || Date.now() - prev.at < 120000)) return;
      svDashRegion.set(d.name, { key, name: prev ? prev.name : '', at: Date.now() });
      try {
        const { data, error } = await supabaseClient.functions.invoke('kakao', { body: { action: 'region', x: d.loc.lng, y: d.loc.lat } });
        if (error) throw error;
        if (data && data.name) { svDashRegion.set(d.name, { key, name: data.name, at: Date.now() }); svDashRender(); }
      } catch (e) { svDashRegionOff = true; console.warn('위치 → 주소 변환 사용 불가 (Edge Function kakao 미배포?)', e); }
    }
    function svDashState(d) {
      const allDone = d.total > 0 && d.done === d.total;
      if (allDone) return { chip: ['완료', 'bg-emerald-50 text-emerald-700 border-emerald-200'], where: '배송 완료' };
      if (d.atStore) return { chip: ['하차 중', 'bg-amber-50 text-amber-700 border-amber-200'], where: `${d.atStore} (하차 중)` };
      if (d.done > 0 || d.started) return { chip: ['이동 중', 'bg-blue-50 text-[#007AFF] border-blue-200'], where: d.next ? `${d.next.name}(으)로 이동 중` : '이동 중' };
      return { chip: ['대기', 'bg-gray-100 text-gray-500 border-gray-200'], where: d.vehicleType === '구간' ? `${d.center || '센터'} 출발 전` : '배송 시작 전' };
    }
    function svDashEta(st, now) {            // 도착 예정 표시 (지났는데 미도착이면 지연)
      if (!st || st.done || st.arrived || !st.eta) return '';
      const late = Math.round((now - st.eta) / 60000);
      return late >= 3 ? `<span class="text-rose-600">도착 예정 ${svHmMs(st.eta)} · ${late}분 지연</span>` : `도착 예정 ${svHmMs(st.eta)}`;
    }
    function svDashRender() {
      const grid = document.getElementById('svDashGrid');
      if (!grid) return;
      const now = Date.now();
      const q = svDashQuery.toLowerCase();
      const base = svDrvList.filter(d => !svDashSectionOnly || d.vehicleType === '구간');
      const rows = base.filter(d => !q || d.name.toLowerCase().includes(q) || String(d.vehicleNo).toLowerCase().includes(q) || d.stores.some(s => s.name.toLowerCase().includes(q)));
      const cnt = { 대기: 0, '이동 중': 0, '하차 중': 0, 완료: 0 };
      base.forEach(d => { cnt[svDashState(d).chip[0]]++; });
      document.getElementById('svDashMeta').textContent = document.getElementById('svDrvMeta').textContent;
      document.getElementById('svDashSummary').innerHTML = Object.keys(cnt).map(k => `<div class="rounded-xl bg-gray-50 border border-gray-100 py-2 text-center"><div class="text-[12px] font-bold text-gray-500">${k}</div><div class="text-[17px] font-black text-gray-900">${cnt[k]}</div></div>`).join('');
      const notice = document.getElementById('svDashNotice');
      const miss = [];
      if (svDrvList.length && !svDashHasEtaCol) miss.push('도착 예정 시각');
      if (!svDashHasLocTable) miss.push('기사 위치');
      notice.classList.toggle('hidden', !miss.length);
      if (miss.length) notice.textContent = `${miss.join(' · ')} 표시에 필요한 칸이 서버에 아직 없습니다. Supabase SQL Editor 에서 기사전용_DB_마이그레이션_v4.sql 을 실행해 주세요.`;
      if (!rows.length) { grid.innerHTML = `<div class="col-span-full py-10 text-center text-[13px] text-gray-400">${svDrvList.length ? '조건에 맞는 기사님이 없습니다.' : '표시할 기사님이 없습니다.'}</div>`; return; }
      grid.innerHTML = rows.map(d => {
        const stt = svDashState(d);
        const remain = d.total - d.done;
        const pct = d.total ? Math.round(d.done / d.total * 100) : 0;
        const open = svDashOpen.has(d.name);
        let gps = '';
        const locSt = d.locStatus || '';
        const locOff = /^(declined|denied|unavailable|unsupported)/.test(locSt);
        const locWhy = (locSt.startsWith('denied') ? '휴대폰/브라우저에서 위치 권한이 차단됨' : locSt.startsWith('unavailable') ? '휴대폰 위치(GPS)가 꺼져 있거나 신호 없음'
          : locSt.startsWith('unsupported') ? '위치를 지원하지 않는 브라우저' : '기사님이 위치 공유를 끔(또는 동의하지 않음)') + (locSt.includes('앱 내 브라우저') ? ' · 카카오톡 등 앱 안에서 사용 중' : '');
        if (locOff) {
          gps = `<div class="mt-1 flex items-center gap-1.5 text-[12px] font-semibold text-gray-400 min-w-0" title="${svEsc(locWhy)}"><span class="flex-none w-1.5 h-1.5 rounded-full bg-gray-300"></span><span class="truncate">마지막 위치 : 권한 없음(확인 불가)</span></div>`;
        } else if (d.loc) {
          svDashLookupRegion(d);
          const reg = (svDashRegion.get(d.name) || {}).name;
          const ageMin = Math.round((now - d.loc.at) / 60000);
          // 온라인(녹색) : 위치 공유가 켜져 있고 최근 3분 안에 위치가 들어옴 / 그 외(휴대폰 꺼짐·화면 꺼짐·공유 종료) : 회색 '마지막 위치'
          const fresh = ageMin <= 3;
          const ago = ageMin >= 60 ? `${Math.floor(ageMin / 60)}시간 ${ageMin % 60}분 전` : `${Math.max(0, ageMin)}분 전`;
          gps = `<div class="mt-1 flex items-center gap-1.5 text-[12px] font-semibold ${fresh ? 'text-emerald-700' : 'text-gray-400'} min-w-0">
              <span class="flex-none w-1.5 h-1.5 rounded-full ${fresh ? 'bg-emerald-500' : 'bg-gray-300'}"></span><span class="truncate">${fresh ? '실시간 위치 :' : '마지막 위치 :'} ${svEsc(reg || '위치 수신')} · ${svHmMs(d.loc.at)}${fresh ? '' : ` (${ago})`}</span>
              <a href="https://map.kakao.com/link/map/${encodeURIComponent(d.name)},${d.loc.lat},${d.loc.lng}" target="_blank" rel="noopener" class="flex-none ${fresh ? 'text-[#007AFF]' : 'text-gray-400'} underline" onclick="event.stopPropagation()">지도</a></div>`;
        } else if (svDashHasLocTable) {
          // 위치가 안 보이는 이유 (기사 휴대폰이 알려준 상태)
          const st = d.locStatus, inApp = st.includes('앱 내 브라우저') ? ' · 카카오톡 등 앱 안에서 열어 사용 중' : '';
          const why = st.startsWith('timeout') ? ['위치를 잡는 중 (실내·신호 약함)', 'text-amber-600']
            : st.startsWith('on') ? ['위치 수신 대기 중', 'text-gray-500']
            : ['위치 정보 없음 (오늘 로그인 전이거나 동의 창 응답 전)', 'text-gray-400'];
          gps = `<div class="mt-1 text-[12px] font-semibold ${why[1]}"><i class="ph-bold ph-map-pin-line"></i> ${why[0]}${inApp}</div>`;
        }
        const nextEta = d.next && !d.atStore ? svDashEta(d.next, now) : '';
        const list = !open ? '' : `<div class="mt-3 pt-3 border-t border-gray-100 space-y-1.5">
            ${d.startedAt ? `<div class="flex items-center justify-between text-[12px]"><span class="font-semibold text-gray-500">🚚 ${svEsc(d.center || '센터')} 출발</span><span class="font-bold text-gray-700">${d.startedAt}</span></div>` : ''}
            ${d.stores.map((s, i) => {
              const right = s.done ? `<span class="font-bold text-emerald-700">완료 ${s.doneAt || ''}</span>` : s.arrived ? `<span class="font-bold text-amber-700">도착 ${s.arrAt || ''} · 하차 중</span>` : (svDashEta(s, now) ? `<span class="font-bold text-[#007AFF]">${svDashEta(s, now)}</span>` : '<span class="text-gray-400">-</span>');
              return `<div class="flex items-center justify-between gap-2 text-[12px]"><span class="min-w-0 truncate ${s.done ? 'text-gray-400' : 'font-semibold text-gray-800'}">${s.done ? '✓' : (i + 1) + '.'} ${svEsc(s.name)}${s.done && s.arrAt ? ` <span class="text-gray-400">(도착 ${s.arrAt})</span>` : ''}</span><span class="flex-none">${right}</span></div>`;
            }).join('')}
          </div>`;
        return `<div data-dash-name="${svEsc(d.name)}" class="cursor-pointer bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-4 min-w-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="flex-none w-10 h-10 rounded-full bg-blue-50 text-[#007AFF] text-[15px] font-black flex items-center justify-center">${svEsc(d.name.charAt(0))}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-1.5 min-w-0"><span class="text-[15px] font-bold text-gray-900 truncate">${svEsc(d.name)}</span>${d.vehicleType === '구간' ? '<span class="flex-none text-[12px] font-bold text-white bg-gray-800 px-1.5 py-0.5 rounded">구간</span>' : ''}</div>
              <div class="text-[12px] font-semibold text-gray-500 truncate">${svEsc(d.vehicleNo)}</div>
            </div>
            <span class="flex-none text-[12px] font-bold border px-2 py-0.5 rounded-full ${stt.chip[1]}">${stt.chip[0]}</span>
          </div>
          <div class="mt-3 rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5 min-w-0">
            <div class="text-[12px] font-bold text-gray-400">현재 위치</div>
            <div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(stt.where)}</div>
            ${nextEta ? `<div class="text-[12px] font-bold text-[#007AFF] mt-0.5">${nextEta}</div>` : ''}
            ${gps}
          </div>
          <div class="mt-3 flex items-end justify-between">
            <div><span class="text-[12px] font-bold text-gray-400">남은 배송</span><div class="text-[20px] font-black text-gray-900 leading-tight">${remain}<span class="text-[12px] font-bold text-gray-500"> 곳</span></div></div>
            <div class="text-[12px] font-bold text-gray-600">${d.done} / ${d.total} 완료 (${pct}%)</div>
          </div>
          <div class="mt-1.5 h-2 rounded-full bg-gray-100 overflow-hidden"><div class="h-full bg-emerald-500 rounded-full" style="width:${pct}%"></div></div>
          <div class="mt-2 text-center text-[12px] font-bold text-gray-400">${open ? '접기 ▲' : '매장별 시간 보기 ▼'}</div>
          ${list}
        </div>`;
      }).join('');
    }
    document.addEventListener('click', (e) => {
      const c = e.target.closest('#svDashGrid [data-dash-name]');
      if (!c || e.target.closest('a')) return;
      const n = c.dataset.dashName;
      if (svDashOpen.has(n)) svDashOpen.delete(n); else svDashOpen.add(n);
      svDashRender();
    });
    function svDrvRender() {
      const box = document.getElementById('svDrvList');
      if (!box) return;
      const q = svDrvQuery.toLowerCase();
      const rows = svDrvList.filter(d => !q || d.name.toLowerCase().includes(q) || String(d.vehicleNo).toLowerCase().includes(q));
      if (!rows.length) { box.innerHTML = `<div class="py-8 text-center text-[13px] text-gray-400">${svDrvList.length ? '검색 결과가 없습니다.' : '표시할 기사님이 없습니다.'}</div>`; return; }
      box.innerHTML = rows.map(d => {
        const allDone = d.total > 0 && d.done === d.total;
        const working = !allDone && (d.done > 0 || d.started || d.atStore);
        const chip = allDone ? ['완료', 'bg-emerald-50 text-emerald-700 border-emerald-200'] : working ? ['배송 중', 'bg-blue-50 text-[#007AFF] border-blue-200'] : ['대기', 'bg-gray-100 text-gray-500 border-gray-200'];
        const sub = d.atStore ? `${svEsc(d.atStore)} 도착 · 하차 중` : d.started ? svEsc(d.started) : (d.vehicleType === '구간' ? '센터 출발 전' : '시작 전');
        const pct = d.total ? Math.round(d.done / d.total * 100) : 0;
        const sel = d.name === svDrvSelected;
        return `<button type="button" data-drv-name="${svEsc(d.name)}" class="w-full text-left rounded-2xl border ${sel ? 'border-[#007AFF] bg-blue-50/60' : 'border-gray-200/80 bg-white'} px-3.5 py-3 active:scale-[0.99] transition-transform">
          <div class="flex items-center gap-2 min-w-0">
            <span class="flex-none w-9 h-9 rounded-full bg-blue-50 text-[#007AFF] font-black flex items-center justify-center">${svEsc(d.name.charAt(0))}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-1.5 min-w-0"><span class="text-[15px] font-bold text-gray-900 truncate">${svEsc(d.name)}</span>${d.vehicleType === '구간' ? '<span class="flex-none text-[12px] font-bold text-white bg-gray-800 px-1.5 py-0.5 rounded">구간</span>' : ''}</div>
              <div class="text-[12px] text-gray-500 truncate">${svEsc(d.vehicleNo)}${d.center ? ' · ' + svEsc(d.center) : ''}</div>
            </div>
            <div class="flex-none text-right">
              <span class="inline-block text-[12px] font-bold border px-2 py-0.5 rounded-full ${chip[1]}">${chip[0]}</span>
              <div class="text-[12px] font-bold text-gray-700 mt-0.5">${d.done} / ${d.total}</div>
            </div>
          </div>
          <div class="mt-2 h-1.5 rounded-full bg-gray-100 overflow-hidden"><div class="h-full bg-emerald-500 rounded-full" style="width:${pct}%"></div></div>
          <div class="mt-1.5 text-[12px] font-semibold ${d.atStore ? 'text-[#007AFF]' : 'text-gray-400'} truncate">${sub}</div>
        </button>`;
      }).join('');
    }
    document.addEventListener('click', (e) => {
      const b = e.target.closest('#svDrvList [data-drv-name]');
      if (b) svDrvSelect(b.dataset.drvName);
    });
    function svDrvSelect(name) {
      if (!(isLoggedIn && currentRole === 'office')) { showToastNotification('접근 제한', '사무실 담당자 로그인 후 이용할 수 있습니다.', 'warning'); return; }
      svDrvSelected = name;
      document.getElementById('svDrvPhoneTitle').textContent = `${name} 기사님 화면`;
      document.getElementById('svDrvPhoneEmpty').classList.add('hidden');
      const f = document.getElementById('svDriverFrame');
      f.classList.remove('hidden');
      f.setAttribute('src', SV_DRIVER_PATH + '?admin=1&name=' + encodeURIComponent(name) + '&t=' + Date.now());
      svDrvRender();
    }
    function svReloadDriverPreview() { if (svDrvSelected) svDrvSelect(svDrvSelected); }
    function svOpenDriverPage() { window.open(svDriverUrl(), '_blank', 'noopener'); }
    async function svCopyDriverUrl() {
      const url = svDriverUrl();
      try { await navigator.clipboard.writeText(url); }
      catch (e) { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
      showToastNotification('주소 복사 완료', '기사님들께 이 주소를 공유하세요.', 'success');
    }

    // ==========================================
    // [구간차량 관리 > 홈화면] 센터 주소록 / 배차 내역 / 출발시간 일괄 지정
    // ※ 현재는 메모리 데이터(샘플). Supabase 연동 시 TODO 표시 부분을 DB 호출로 교체하세요.
    // ==========================================
    const svEsc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const svRegexEsc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // 로그인 사용자가 수정 가능한 항목 (수정 후 '변경사항 일괄 저장'으로 저장)
    const SV_EDIT_KEYS = ['driver', 'vehicleNo', 'address', 'departTime', 'driverPhone', 'storePhone', 'storePhone2', 'formatType'];
    // 양식지정 선택지 = '미지정' + 문자 양식(템플릿)의 양식 구분명
    const svTplKnown = (name) => !name || name === '미지정' || svTemplates.some(t => t.category === name);
    // 문자 양식 (Supabase sms_templates) 불러오기
    const SV_TPL_TABLE = 'sms_templates';
    let svTplDb = true;            // 표가 없으면 false (화면 메모리에만 저장)
    async function svLoadTemplates() {
      if (!supabaseClient) return;
      const { data, error } = await supabaseClient.from(SV_TPL_TABLE).select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
      if (error) {
        svTplDb = false;
        if (!/does not exist|Could not find|PGRST205|42P01/i.test((error.code || '') + (error.message || ''))) console.warn('문자 양식 불러오기 실패', error);
        return;
      }
      svTplDb = true;
      svTemplates = (data || []).map(t => ({ id: t.id, category: t.category || '', title: t.title || '', sender: t.sender || '', body: t.body || '' }));
    }
    function svFormatOptions(extra) {
      const list = ['미지정', ...svTemplates.map(t => t.category)];
      if (extra && !list.includes(extra)) list.push(extra);
      return list;
    }

    // ---------- 주소 검증 ----------
    // 카카오 주소 검색(Edge Function 'kakao' · action 'geocode')으로 찾아지는 주소는 정상, 못 찾는 주소만 '수정 필요'.
    //  - 느슨한 기준 : 전체 주소로 못 찾으면 층·상호 등 뒤쪽 상세를 떼고 건물 주소까지만 맞아도 정상
    //  - 카카오에 연결할 수 없을 때만 아래의 주소 '형식' 검사(시/도 → 시/군/구 → 도로명·동 → 번호)로 대신함
    const SV_ADDR_VERIFIED = new Map();
    function svSetAddressVerified(addr, ok) { SV_ADDR_VERIFIED.set((addr || '').trim(), !!ok); }
    const SV_SIDO_RE = new RegExp('^(' + ADDR_SIDO_FULL + ')(특별시|광역시|특별자치시|특별자치도|도)?$');
    function svCheckAddress(addr) {
      const a = addrFixSpacing(addr);
      if (!a) return { ok: false, reason: '주소 없음' };
      if (SV_ADDR_VERIFIED.has((addr || '').trim()) || SV_ADDR_VERIFIED.has(a)) return { ok: SV_ADDR_VERIFIED.get((addr || '').trim()) ?? SV_ADDR_VERIFIED.get(a), reason: '지도 검색 결과' };
      if (/[○●?？*]/.test(a)) return { ok: false, reason: '임시/불명확한 문자 포함' };
      const t = a.split(/\s+/);
      if (t.length < 3 && !/^세종/.test(t[0] || '')) return { ok: false, reason: '주소가 너무 짧음' };
      if (!SV_SIDO_RE.test(t[0])) return { ok: false, reason: '시/도 확인 필요' };
      if (!/^세종/.test(t[0]) && !t.slice(1).some(x => /[가-힣]+(시|군|구)$/.test(x))) return { ok: false, reason: '시/군/구 확인 필요' };
      if (!t.slice(/^세종/.test(t[0]) ? 1 : 2).some(x => /[가-힣0-9]+(로|길|동|읍|면|리)$/.test(x))) return { ok: false, reason: '도로명/동 확인 필요' };
      if (!/\d+(-\d+)?(번지)?$/.test(t[t.length - 1])) return { ok: false, reason: '번지/건물번호 확인 필요' };
      return { ok: true, reason: '' };
    }
    const SV_ADDR_CACHE_KEY = 'sv_addr_kakao_ok_v1';      // 카카오에서 찾아진 주소 기억 (다시 묻지 않음)
    let svAddrKakaoOff = false, svAddrKakaoUsed = false, svAddrVerifying = false, svAddrEditTimer = null;
    try { (JSON.parse(localStorage.getItem(SV_ADDR_CACHE_KEY) || '[]') || []).forEach(a => SV_ADDR_VERIFIED.set(a, true)); if (SV_ADDR_VERIFIED.size) svAddrKakaoUsed = true; } catch (e) { /* 무시 */ }
    function svAddrCacheSave() {
      try { localStorage.setItem(SV_ADDR_CACHE_KEY, JSON.stringify([...SV_ADDR_VERIFIED].filter(([, ok]) => ok).map(([a]) => a).slice(-5000))); } catch (e) { /* 무시 */ }
    }
    // 아직 검사하지 않은 주소를 카카오 주소 검색으로 확인. onlyAddrs 를 주면 그 주소만(주소 수정 시).
    async function svVerifyAddresses(onlyAddrs) {
      if (svAddrKakaoOff || !supabaseClient || !supabaseClient.functions) return false;
      if (svAddrVerifying && !onlyAddrs) return false;
      const src = onlyAddrs || svRows.map(r => r.address);
      const todo = [...new Set(src.map(a => addrFixSpacing(a)).filter(a => a && !SV_ADDR_VERIFIED.has(a)))];
      if (!todo.length) return false;
      if (!onlyAddrs) svAddrVerifying = true;
      let changed = false;
      try {
        for (let n = 0; n < todo.length; n += 40) {
          const part = todo.slice(n, n + 40);
          const { data, error } = await supabaseClient.functions.invoke('kakao', { body: { action: 'geocode', addresses: part } });
          if (error || !data || !Array.isArray(data.results)) throw (error || new Error((data && data.error) || 'bad response'));
          part.forEach((a, i) => { const res = data.results[i]; if (res && typeof res.ok === 'boolean') { SV_ADDR_VERIFIED.set(a, res.ok); changed = true; } });
          svAddrKakaoUsed = true;
          if (!onlyAddrs) { svAddrCacheSave(); svRenderTable(); }       // 묶음마다 화면 갱신
        }
      } catch (e) {
        svAddrKakaoOff = true;      // 함수 미배포·오류 → 이번 접속 동안은 형식 검사로 대신
        console.warn('카카오 주소 검증을 사용할 수 없어 주소 형식 검사로 대신합니다.', e);
      } finally { if (!onlyAddrs) svAddrVerifying = false; }
      if (changed) svAddrCacheSave();
      return changed;
    }
    // 표에서 주소를 고치면 0.9초 뒤 그 주소만 다시 확인 (입력 중인 칸은 다시 그리지 않고 표시만 갱신)
    function svVerifyEditedAddress(rowId) {
      clearTimeout(svAddrEditTimer);
      svAddrEditTimer = setTimeout(async () => {
        const r = svRows.find(x => x.id === rowId);
        if (!r || !r.address) return;
        const changed = await svVerifyAddresses([r.address]);
        if (!changed) return;
        svRows.filter(x => addrFixSpacing(x.address) === addrFixSpacing(r.address)).forEach(x => {
          const ok = svCheckAddress(x.address).ok;
          const inpEl = document.querySelector(`#svRow_${x.id} input[data-f="address"]`);
          if (inpEl) inpEl.classList.toggle('req-error', !ok);
          const badge = document.getElementById('svAddrBadge_' + x.id);
          if (badge) { badge.classList.toggle('hidden', ok); badge.classList.toggle('inline-flex', !ok); }
        });
        svUpdateSaveLabel();
      }, 900);
    }
    function svSnapshot(r) { const o = {}; SV_EDIT_KEYS.forEach(k => { o[k] = r[k] || ''; }); return o; }
    function svIsDirty(r) { return SV_EDIT_KEYS.some(k => (r[k] || '') !== ((r.saved && r.saved[k]) || '')); }
    function svRequireLogin() {
      if (!isLoggedIn) {
        showToastNotification('로그인 필요', '수정은 로그인 후 이용할 수 있습니다.', 'warning');
        return false;
      }
      return true;
    }

    // TODO(Supabase): '배차 데이터 업로드' 완료 시 구간차량 관리(홈화면)에 자동 매칭
    // 업로드 행(B~R열, 17개 컬럼)을 svRows 필드(센터명/기사명/차량번호/매장코드/매장명/순서/주소/시간/연락처)로 매핑하세요.
    let svDispatchDate = '';       // 업로드된 배차의 배송일 (YYYY-MM-DD)
    // 배차 DB 행(dispatch_data) / 업로드 행 → 화면 행
    function svBuildRows(list) {
      const seqByDriver = {};
      return list.map((r, i) => {
        const dk = (r.driver_name || '') + '|' + (r.vehicle_no || '');
        seqByDriver[dk] = (seqByDriver[dk] || 0) + 1;
        const fmt = String(r.format_type || r.sms_template || '').trim();
        const row = {
          id: 'svr-' + (r.id != null ? r.id : 'u' + (i + 1)),
          dbId: r.id != null ? r.id : null,
          center: r.center_name || r.center_code || '',
          driver: r.driver_name || '',
          vehicleNo: r.vehicle_no || '',
          storeCode: r.business_code || '-',
          storeName: r.business_name || '',
          seq: seqByDriver[dk],
          address: addrFixSpacing(r.address || ''),
          addressRaw: r.address_raw || '',
          departTime: r.depart_time || '',
          driverPhone: r.driver_phone || '',
          storePhone: r.store_phone || '',
          storePhone2: r.store_phone2 || '',
          formatType: fmt || '미지정',          // 배차 업로드의 문자템플릿 값을 그대로 사용 (문자 양식의 '양식 구분명'과 같으면 매칭)
          completed: false,
          // 화면에는 표시하지 않지만 보관하는 업로드 항목
          dispatchDate: r.delivery_date, centerCode: r.center_code, centerName: r.center_name, regionType: r.region_type,
          coordX: r.coord_x, coordY: r.coord_y, hasKey: r.has_key,
          mainDriver: r.main_driver, mainDriverPhone: r.main_driver_phone, mainCenter: r.main_center,
          vehicleType: r.vehicle_type, uploadedTemplate: r.sms_template, loadMinutes: r.load_minutes, etaTs: r.eta_ts || null
        };
        row.saved = svSnapshot(row);
        return row;
      });
    }
    function svDominantDate(list) {
      const cnt = {};
      list.forEach(r => { if (r.delivery_date) cnt[r.delivery_date] = (cnt[r.delivery_date] || 0) + 1; });
      return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || '';
    }
    // 업로드에 등장한 센터가 주소록에 없으면 추가 (주소는 직접 입력 필요)
    async function svEnsureCenters(list) {
      const names = [...new Set(list.map(r => r.center_name || r.center_code).filter(Boolean))].filter(n => !svCenters.some(c => c.name === n));
      if (!names.length) return;
      if (supabaseClient) {
        const { data, error } = await supabaseClient.from('logistics_centers')
          .upsert(names.map(name => ({ name, address: '' })), { onConflict: 'name', ignoreDuplicates: true }).select();
        if (!error) { await svLoadCenters(); return; }
        console.warn('센터 자동 등록 실패', error);
      }
      names.forEach(name => svCenters.push({ id: 'ctr-u' + (svCenters.length + 1), name, address: '' }));
    }
    // Supabase 미연결 시(메모리 모드) 업로드 직후 화면에 반영
    function svApplyDispatchUpload(uploadedRows) {
      svInit();
      svDispatchDate = svDominantDate(uploadedRows);
      svRows = svBuildRows(uploadedRows);
      uploadedRows.forEach(r => {
        const name = r.center_name || r.center_code;
        if (name && !svCenters.some(c => c.name === name)) svCenters.push({ id: 'ctr-u' + (svCenters.length + 1), name, address: '' });
      });
      svCheckedDrivers = new Set(); svSelectedCenter = ''; svListQuery = '';
      svRenderAll();
    }
    // 구간차량 관리 배차 내역 = 업로드 관리 > 배차 업로드(dispatch_data)의 가장 최근 배송일 기준
    //  같은 날 여러 번 업로드한 경우: (센터, 매장코드)가 같으면 가장 나중에 업로드한 행만 사용
    let svLoadedOnce = false;
    async function svLoadFromDb(force) {
      svInit();
      if (!supabaseClient) return;
      if (!force && svRows.some(svIsDirty)) return;      // 저장 안 한 수정이 있으면 덮어쓰지 않음
      try {
        const latest = await supabaseClient.from('dispatch_data').select('delivery_date').order('delivery_date', { ascending: false }).limit(1);
        if (latest.error) throw latest.error;
        const date = (latest.data && latest.data[0] && latest.data[0].delivery_date) || '';
        const all = [];
        if (date) {
          for (let from = 0; from < 50000; from += 1000) {
            const { data, error } = await supabaseClient.from('dispatch_data').select('*').eq('delivery_date', date).order('id').range(from, from + 999);
            if (error) throw error;
            all.push(...(data || []));
            if (!data || data.length < 1000) break;
          }
        }
        const latestBy = new Map();
        all.forEach(r => latestBy.set((r.center_name || r.center_code || '') + '|' + r.business_code, r));
        const list = [...latestBy.values()].sort((a, b) => a.id - b.id);
        await svLoadCenters();
        await svEnsureCenters(list);
        try { await svLoadTemplates(); } catch (e) { console.warn(e); }
        svDispatchDate = date;
        svRows = svBuildRows(list);
        svCheckedDrivers = new Set();
        if (svSelectedCenter && !svCenters.some(c => c.name === svSelectedCenter)) svSelectedCenter = '';
        svLoadedOnce = true;
        svRenderAll();
        svVerifyAddresses();        // 카카오 주소 검색으로 '주소 수정 필요' 다시 판정
      } catch (e) {
        console.error('배차 내역 불러오기 오류:', e);
        showToastNotification('배차 내역 불러오기 실패', dbErrorMessage(e), 'warning');
      }
    }
    async function svLoadCenters() {
      if (!supabaseClient) return;
      const { data, error } = await supabaseClient.from('logistics_centers').select('*').order('sort_order', { ascending: true }).order('name', { ascending: true });
      if (error) throw error;
      svCenters = (data || []).map(r => ({ id: r.id, name: r.name, address: r.address || '' }));
    }

    let svInitDone = false;
    let svCenters = [];            // { id, name, address }
    const svCheckedRows = new Set();   // 기사 변경용 : 선택한 배차 행 id
    let svVisibleRowIds = [];          // 현재 표에 보이는 행 id
    let svRows = [];               // { id, center, driver, vehicleNo, storeCode, storeName, seq, address, departTime, driverPhone, storePhone, formatType, saved }
    let svSelectedCenter = '';     // '' = 전체
    let svDriverQuery = '';
    let svListQuery = '';
    let svCheckedDrivers = new Set();
    let svEditingCenterId = null;
    let svTemplates = [];          // { id, category, title, sender, body }
    let svTplEditingId = null;
    let svExpandedTpl = new Set();
    let svOnlyUpcoming = false;
    let svSendCenter = '';

    function svInit() {
      if (svInitDone) return;
      svInitDone = true;
      // 예시 데이터 (실제 주소로 교체 필요)
      svCenters = supabaseClient ? [] : [
        { id: 'ctr-1', name: '영남 복합물류센터', address: '부산광역시 강서구 녹산산단 ○○로 12' },
        { id: 'ctr-2', name: '영남 제2물류센터', address: '부산광역시 사상구 ○○로 34' },
        { id: 'ctr-3', name: '동부산 허브센터', address: '부산광역시 기장군 ○○로 56' },
        { id: 'ctr-4', name: '수도권 제1통합센터', address: '경기도 군포시 ○○로 78' },
        { id: 'ctr-5', name: '중부 종합물류센터', address: '대전광역시 대덕구 ○○로 90' },
        { id: 'ctr-6', name: '천안(원앤원)', address: '충청남도 천안시 서북구 ○○로 11' }
      ];
      if (!supabaseClient) svTemplates = [
        { id: 'tpl-1', category: '출발 안내', title: '[배송 출발 안내]', sender: '1588-0000', body: '안녕하세요. #{매장명} 점장님, #{기사명} 기사님이 #{도착예상시간}경 도착 예정입니다.' },
        { id: 'tpl-2', category: '도착 임박', title: '[도착 임박 안내]', sender: '1588-0000', body: '#{매장명} 점장님, 잠시 후 #{기사명} 기사님이 도착합니다. 수령 준비 부탁드립니다.' }
      ];
      // 배차 행은 '업로드 관리 > 배차 업로드' 로 채워집니다. (샘플 데이터 없음)
    }

    function svRenderAll() {
      svInit();
      svRenderTemplates();
      svRenderCenters();
      svRenderCenterSelects();
      svRenderHeader();
      svRenderChecklist();
      svRenderTable();
    }

    // ---------- 1) 물류센터 주소록 ----------
    function svRenderCenters() {
      const body = document.getElementById('svCenterTableBody');
      if (!body) return;
      if (svCenters.length === 0) {
        body.innerHTML = `<tr><td colspan="3" class="py-8 text-center text-gray-400">등록된 센터가 없습니다.</td></tr>`;
        return;
      }
      body.innerHTML = svCenters.map(c => {
        if (c.id === svEditingCenterId) {
          return `
            <tr class="selected-row">
              <td><input type="text" id="svEditCenterName" value="${svEsc(c.name)}" class="inline-cell-input w-[150px]"></td>
              <td class="text-left"><input type="text" id="svEditCenterAddr" value="${svEsc(c.address)}" class="inline-cell-input w-full min-w-[220px] text-left"></td>
              <td><div class="inline-flex items-center space-x-1">
                <button type="button" onclick="svSaveCenterEdit('${c.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#34C759] text-white font-semibold rounded-lg text-xs"><span>저장</span></button>
                <button type="button" onclick="svCancelCenterEdit()" class="ios-btn-tap px-2.5 py-1.5 bg-gray-100 text-gray-700 font-semibold rounded-lg text-xs"><span>취소</span></button>
              </div></td>
            </tr>`;
        }
        return `
          <tr class="hover:bg-gray-50/70 transition-colors">
            <td class="font-semibold text-gray-900">${svEsc(c.name)}</td>
            <td class="text-left text-gray-600 max-w-[320px]" title="${svEsc(c.address)}">${svEsc(c.address)}</td>
            <td><div class="inline-flex items-center space-x-1">
              <button type="button" onclick="svStartCenterEdit('${c.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#F2F2F7] text-gray-800 font-semibold rounded-lg text-xs border border-gray-200 flex items-center space-x-1"><i class="ph-bold ph-pencil-simple text-amber-600"></i><span>수정</span></button>
              <button type="button" onclick="svDeleteCenter('${c.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#FF3B30]/10 text-[#FF3B30] font-semibold rounded-lg text-xs flex items-center space-x-1"><i class="ph-bold ph-trash"></i><span>삭제</span></button>
            </div></td>
          </tr>`;
      }).join('');
    }

    async function svAddCenter() {
      const nameEl = document.getElementById('svNewCenterName');
      const addrEl = document.getElementById('svNewCenterAddr');
      const name = nameEl.value.trim();
      const address = addrEl.value.trim();
      if (!name || !address) {
        showIosAutoToast('센터명과 주소를 모두 입력해주세요.');
        return;
      }
      if (svCenters.some(c => c.name === name)) {
        showToastNotification('중복 센터', '이미 등록된 센터명입니다.', 'warning');
        return;
      }
      if (supabaseClient) {
        let newRow = null;
        const res = await dbRun('센터 등록', async () => {
          const { data, error } = await supabaseClient.from('logistics_centers').insert({ name, address }).select().single();
          if (error) throw error;
          newRow = data;
        });
        if (!res.ok) return;
        svCenters.push({ id: newRow.id, name: newRow.name, address: newRow.address || '' });
      } else svCenters.push({ id: 'ctr-' + Date.now(), name, address });
      nameEl.value = '';
      addrEl.value = '';
      svRenderCenters();
      svRenderCenterSelects();
      showToastNotification('센터 등록 완료', `${name} 센터가 등록되었습니다.`, 'success');
    }

    function svStartCenterEdit(id) {
      svEditingCenterId = id;
      svRenderCenters();
      const el = document.getElementById('svEditCenterName');
      if (el) el.focus();
    }
    function svCancelCenterEdit() {
      svEditingCenterId = null;
      svRenderCenters();
    }
    async function svSaveCenterEdit(id) {
      const name = document.getElementById('svEditCenterName').value.trim();
      const address = document.getElementById('svEditCenterAddr').value.trim();
      if (!name || !address) {
        showIosAutoToast('센터명과 주소를 모두 입력해주세요.');
        return;
      }
      if (svCenters.some(c => c.id !== id && c.name === name)) {
        showToastNotification('중복 센터', '이미 등록된 센터명입니다.', 'warning');
        return;
      }
      const target = svCenters.find(c => c.id === id);
      if (!target) return;
      const oldName = target.name;
      if (supabaseClient) {
        const res = await dbRun('센터 수정', async () => {
          const { error } = await supabaseClient.from('logistics_centers').update({ name, address, updated_at: new Date().toISOString() }).eq('id', id);
          if (error) throw error;
          if (oldName !== name) {       // 배차 내역의 센터명도 함께 변경
            const e2 = await supabaseClient.from('dispatch_data').update({ center_name: name }).eq('center_name', oldName);
            if (e2.error) throw e2.error;
          }
        });
        if (!res.ok) return;
      }
      target.name = name;
      target.address = address;
      if (oldName !== name) {
        svRows.forEach(r => { if (r.center === oldName) r.center = name; });
        if (svSelectedCenter === oldName) svSelectedCenter = name;
      }
      svEditingCenterId = null;
      svRenderAll();
      showToastNotification('수정 완료', '센터 정보가 수정되었습니다.', 'success');
    }
    function svDeleteCenter(id) {
      const target = svCenters.find(c => c.id === id);
      if (!target) return;
      showConfirmModal(async () => {
        if (supabaseClient) {
          const res = await dbRun('센터 삭제', async () => {
            const { error } = await supabaseClient.from('logistics_centers').delete().eq('id', id);
            if (error) throw error;
          });
          if (!res.ok) return;
        }
        svCenters = svCenters.filter(c => c.id !== id);
        if (svSelectedCenter === target.name) svSelectedCenter = '';
        if (svEditingCenterId === id) svEditingCenterId = null;
        svRenderAll();
        showToastNotification('삭제 완료', `${target.name} 센터가 삭제되었습니다.`, 'success');
      }, '센터 삭제', `<strong>${svEsc(target.name)}</strong> 센터를 삭제하시겠습니까?`);
    }

    // ---------- 센터 선택 (일괄 지정 / 목록 공용) ----------
    function svRenderCenterSelects() {
      const opts = `<option value="">전체 센터</option>` + svCenters.map(c =>
        `<option value="${svEsc(c.name)}" ${c.name === svSelectedCenter ? 'selected' : ''}>${svEsc(c.name)}</option>`).join('');
      ['svBulkCenterSelect', 'svListCenterSelect'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = opts;
      });
      const sendSel = document.getElementById('svSendCenterSelect');
      if (sendSel) {
        if (svSendCenter && !svCenters.some(c => c.name === svSendCenter)) svSendCenter = '';
        sendSel.innerHTML = `<option value="">전체 센터</option>` + svCenters.map(c =>
          `<option value="${svEsc(c.name)}" ${c.name === svSendCenter ? 'selected' : ''}>${svEsc(c.name)}</option>`).join('');
      }
    }
    function svSetCenter(v) {
      svSelectedCenter = v || '';
      svRenderCenterSelects();
      svCheckedDrivers = new Set([...svCheckedDrivers].filter(n => svDriversInView().some(d => d.name === n)));
      svRenderChecklist();
      svRenderTable();
    }
    function svRowsInCenter() {
      return svRows.filter(r => !svSelectedCenter || r.center === svSelectedCenter);
    }
    function svDriversInView() {
      const map = new Map();
      svRowsInCenter().forEach(r => map.set(r.driver, (map.get(r.driver) || 0) + 1));
      return [...map.entries()].map(([name, count]) => ({ name, count }));
    }

    // ==========================================
    // [구간차량 관리 > 홈화면] 배차 및 주문 내역 확인 (날짜별 · 배차/주문)
    // ==========================================
    const svHist = { kind: 'dispatch', rows: [], dates: { dispatch: null, order: null }, shown: 300 };
    function svOpenHist() {
      const m = document.getElementById('svHistModal');
      m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      svHist.dates = { dispatch: null, order: null };
      svHistSwitch(svHist.kind || 'dispatch', true);
    }
    function svCloseHist() {
      const m = document.getElementById('svHistModal');
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
    }
    async function svHistSwitch(kind, force) {
      if (svHist.kind === kind && !force) return;
      svHist.kind = kind;
      ['dispatch', 'order'].forEach(k => document.getElementById('svHistTab_' + k).classList.toggle('active', k === kind));
      document.getElementById('svHistSearch').value = '';
      const sel = document.getElementById('svHistDate');
      sel.innerHTML = '<option>불러오는 중…</option>';
      document.getElementById('svHistBody').innerHTML = '';
      if (!svHist.dates[kind]) {
        const set = new Set();
        try {
          for (let from = 0; from < 200000; from += 1000) {
            const { data, error } = await supabaseClient.from(UPLOAD_SPECS[kind].table).select('delivery_date').order('delivery_date', { ascending: false }).range(from, from + 999);
            if (error) throw error;
            (data || []).forEach(r => r.delivery_date && set.add(r.delivery_date));
            if (!data || data.length < 1000) break;
          }
        } catch (e) { showToastNotification('내역 불러오기 실패', dbErrorMessage(e), 'warning'); }
        svHist.dates[kind] = [...set].sort().reverse();
      }
      if (svHist.kind !== kind) return;
      const dates = svHist.dates[kind];
      const wd = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}(${'일월화수목금토'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})` : d; };
      sel.innerHTML = dates.length ? dates.map(d => `<option value="${d}">${wd(d)}</option>`).join('') : '<option value="">업로드된 자료 없음</option>';
      if (svHist.pick && dates.includes(svHist.pick)) sel.value = svHist.pick;
      else if (kind === 'dispatch' && svDispatchDate && dates.includes(svDispatchDate)) sel.value = svDispatchDate;
      svHist.pick = null;
      svHistLoadRows();
    }
    async function svHistLoadRows() {
      const kind = svHist.kind, date = document.getElementById('svHistDate').value;
      svHist.rows = []; svHist.shown = 300;
      if (!date) { svHistRender(); return; }
      document.getElementById('svHistBody').innerHTML = `<tr><td class="p-6 text-center text-gray-400" colspan="40">불러오는 중…</td></tr>`;
      const all = [];
      try {
        for (let from = 0; from < 100000; from += 1000) {
          const { data, error } = await supabaseClient.from(UPLOAD_SPECS[kind].table).select('*').eq('delivery_date', date).order('id').range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
      } catch (e) { showToastNotification('내역 불러오기 실패', dbErrorMessage(e), 'warning'); }
      if (svHist.kind !== kind || document.getElementById('svHistDate').value !== date) return;
      svHist.rows = all;
      svHistRender();
    }
    function svHistView() {
      const q = document.getElementById('svHistSearch').value.trim().toLowerCase();
      const cols = UPLOAD_SPECS[svHist.kind].cols;
      return !q ? svHist.rows : svHist.rows.filter(r => cols.some(c => String(r[c.k] ?? '').toLowerCase().includes(q)));
    }
    function svHistRender() {
      const cols = UPLOAD_SPECS[svHist.kind].cols;
      const rows = svHistView();
      document.getElementById('svHistHead').innerHTML = `<tr><th class="bg-gray-50 px-2.5 py-2 text-left font-bold text-gray-500 border-b border-gray-200 whitespace-nowrap">#</th>${cols.map(c => `<th class="bg-gray-50 px-2.5 py-2 text-left font-bold text-gray-600 border-b border-gray-200 whitespace-nowrap">${svEsc(c.h)}</th>`).join('')}</tr>`;
      const body = document.getElementById('svHistBody');
      if (!rows.length) {
        body.innerHTML = `<tr><td class="p-8 text-center text-gray-400" colspan="${cols.length + 1}">${svHist.rows.length ? '검색 결과가 없습니다.' : '자료가 없습니다.'}</td></tr>`;
      } else {
        const fmt = (c, v) => v == null ? '' : (c.t === 'num' || c.t === 'int') && typeof v === 'number' ? v.toLocaleString() : String(v);
        body.innerHTML = rows.slice(0, svHist.shown).map((r, i) => `<tr class="hover:bg-blue-50/40"><td class="px-2.5 py-1.5 border-b border-gray-100 text-gray-400">${i + 1}</td>${cols.map(c => `<td class="px-2.5 py-1.5 border-b border-gray-100 whitespace-nowrap ${c.t === 'num' || c.t === 'int' ? 'text-right' : ''}">${svEsc(fmt(c, r[c.k]))}</td>`).join('')}</tr>`).join('')
          + (rows.length > svHist.shown ? `<tr><td colspan="${cols.length + 1}" class="p-3 text-center"><button type="button" onclick="svHist.shown += 500; svHistRender()" class="px-4 py-2 rounded-xl bg-gray-100 text-[13px] font-bold text-gray-700">더 보기 (${(rows.length - svHist.shown).toLocaleString()}건 남음)</button></td></tr>` : '');
      }
      const label = UPLOAD_SPECS[svHist.kind].label;
      const nDates = (svHist.dates[svHist.kind] || []).length;
      document.getElementById('svHistMeta').textContent = `${label} · ${rows.length.toLocaleString()}건${rows.length !== svHist.rows.length ? ` (전체 ${svHist.rows.length.toLocaleString()}건)` : ''} · 보관 중인 배송일 ${nDates}일 · 유지기간 ${retentionSettings.uploadHistoryDays}일`;
    }
    function svHistDownload() {
      if (typeof XLSX === 'undefined') { showToastNotification('엑셀 오류', '엑셀 기능을 불러오지 못했습니다.', 'warning'); return; }
      const rows = svHistView();
      if (!rows.length) { showToastNotification('엑셀', '내려받을 자료가 없습니다.', 'warning'); return; }
      const cols = UPLOAD_SPECS[svHist.kind].cols;
      const ws = XLSX.utils.aoa_to_sheet([cols.map(c => c.h)].concat(rows.map(r => cols.map(c => r[c.k] ?? ''))));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, UPLOAD_SPECS[svHist.kind].label);
      XLSX.writeFile(wb, `${UPLOAD_SPECS[svHist.kind].label}내역_${document.getElementById('svHistDate').value}.xlsx`);
    }
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('svHistModal').classList.contains('opacity-100')) svCloseHist(); });

    // ---------- 2) 배차 내역 헤더 / 삭제 ----------
    function svRenderHeader() {
      const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(svDispatchDate || '');
      const d = dm ? new Date(+dm[1], +dm[2] - 1, +dm[3]) : new Date();
      const yy = String(d.getFullYear()).slice(2);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const wd = '일월화수목금토'[d.getDay()];
      document.getElementById('svDispatchTitle').textContent = svDispatchDate ? `배차 : ${yy}.${mm}.${dd}(${wd}) · 총 ${svRows.length}건` : '업로드된 배차가 없습니다';
      svRenderSendList();
    }
    function svDeleteCenterRows() {
      if (!svSelectedCenter) {
        showToastNotification('센터 선택 필요', '삭제할 센터를 먼저 선택해주세요.', 'warning');
        return;
      }
      const count = svRows.filter(r => r.center === svSelectedCenter).length;
      if (count === 0) {
        showToastNotification('삭제할 내역 없음', '선택한 센터의 배차 내역이 없습니다.', 'info');
        return;
      }
      const center = svSelectedCenter;
      showConfirmModal(async () => {
        if (supabaseClient && svDispatchDate) {
          const res = await dbRun('배차 삭제', async () => {
            const pairs = new Map();
            svRows.filter(r => r.center === center).forEach(r => pairs.set((r.centerName || '') + '|' + (r.centerCode || ''), r));
            for (const r of pairs.values()) {
              let q = supabaseClient.from('dispatch_data').delete().eq('delivery_date', svDispatchDate);
              q = r.centerName ? q.eq('center_name', r.centerName) : q.is('center_name', null).eq('center_code', r.centerCode);
              const { error } = await q;
              if (error) throw error;
            }
          });
          if (!res.ok) return;
        }
        svRows = svRows.filter(r => r.center !== center);
        svCheckedDrivers = new Set([...svCheckedDrivers].filter(n => svDriversInView().some(d => d.name === n)));
        svRenderHeader(); svRenderChecklist(); svRenderTable();
        showToastNotification('삭제 완료', `${center} 배차 ${count}건이 삭제되었습니다.`, 'success');
      }, '선택 센터 일괄삭제', `<strong>${svEsc(center)}</strong>의 배차 내역 <strong>${count}건</strong>을 모두 삭제하시겠습니까?`);
    }
    function svDeleteAllRows() {
      if (svRows.length === 0) {
        showToastNotification('삭제할 내역 없음', '배차 내역이 없습니다.', 'info');
        return;
      }
      const count = svRows.length;
      showConfirmModal(async () => {
        if (supabaseClient && svDispatchDate) {
          const res = await dbRun('배차 삭제', async () => {
            const { error } = await supabaseClient.from('dispatch_data').delete().eq('delivery_date', svDispatchDate);
            if (error) throw error;
          });
          if (!res.ok) return;
        }
        svRows = [];
        svCheckedDrivers.clear();
        svRenderHeader(); svRenderChecklist(); svRenderTable();
        showToastNotification('삭제 완료', `배차 ${count}건이 모두 삭제되었습니다.`, 'success');
      }, '전체 삭제', `배차 내역 <strong>${count}건</strong>을 전체 삭제하시겠습니까?<br><span class="text-xs text-rose-500 font-semibold">이 작업은 취소할 수 없습니다.</span>`);
    }

    // ---------- 3) 관리자의 임의 출발 일괄 지정 ----------
    function svToggleBulkPanel() {
      const panel = document.getElementById('svBulkPanel');
      const caret = document.getElementById('svBulkCaret');
      const willHide = !panel.classList.contains('hidden');
      panel.classList.toggle('hidden', willHide);
      caret.classList.toggle('rotate-180', !willHide);
    }

    function svOnDriverInput(value) {
      svDriverQuery = (value || '').trim();
      const box = document.getElementById('svDriverSuggest');
      if (svDriverQuery) {
        const q = svDriverQuery.toLowerCase();
        const matches = svDriversInView().filter(d => d.name.toLowerCase().includes(q));
        if (matches.length > 0) {
          const re = new RegExp(`(${svRegexEsc(svDriverQuery)})`, 'gi');
          box.innerHTML = matches.map(d => `
            <div class="px-4 py-2.5 hover:bg-blue-50 active:bg-blue-100 flex items-center justify-between cursor-pointer transition-colors" onclick="svPickDriverSuggest(this.dataset.name)" data-name="${svEsc(d.name)}">
              <div class="flex items-center space-x-2 min-w-0">
                <i class="ph-bold ph-truck text-gray-400 text-sm flex-shrink-0"></i>
                <span class="text-[14px] text-gray-800 truncate">${svEsc(d.name).replace(re, '<strong class="text-[#007AFF] font-bold">$1</strong>')}</span>
              </div>
              <span class="text-[12px] text-gray-400 flex-shrink-0 ml-2">${d.count}건</span>
            </div>`).join('');
          box.classList.remove('hidden');
        } else {
          box.innerHTML = `<div class="px-4 py-3 text-center text-xs text-gray-400">일치하는 기사님이 없습니다.</div>`;
          box.classList.remove('hidden');
        }
      } else {
        box.classList.add('hidden');
      }
      svRenderChecklist();
    }
    function svPickDriverSuggest(name) {
      document.getElementById('svDriverInput').value = name;
      document.getElementById('svDriverSuggest').classList.add('hidden');
      svDriverQuery = name;
      svRenderChecklist();
    }
    document.addEventListener('click', (e) => {
      const box = document.getElementById('svDriverSuggest');
      const input = document.getElementById('svDriverInput');
      if (box && input && !box.contains(e.target) && !input.contains(e.target)) box.classList.add('hidden');
    });

    function svVisibleDrivers() {
      const q = svDriverQuery.toLowerCase();
      return svDriversInView().filter(d => !q || d.name.toLowerCase().includes(q));
    }
    function svRenderChecklist() {
      const list = document.getElementById('svDriverChecklist');
      if (!list) return;
      const drivers = svVisibleDrivers();
      if (drivers.length === 0) {
        list.innerHTML = `<div class="col-span-full py-6 text-center text-xs text-gray-400">표시할 기사님이 없습니다.</div>`;
      } else {
        list.innerHTML = drivers.map(d => `
          <label class="flex items-center space-x-2 px-3 py-2 bg-white border border-gray-200/80 rounded-xl cursor-pointer active:bg-gray-100 transition-colors">
            <input type="checkbox" data-name="${svEsc(d.name)}" ${svCheckedDrivers.has(d.name) ? 'checked' : ''} onchange="svToggleDriver(this.dataset.name, this.checked)">
            <span class="text-[14px] font-medium text-gray-800 truncate">${svEsc(d.name)}</span>
            <span class="text-[12px] text-gray-400 flex-shrink-0">${d.count}건</span>
          </label>`).join('');
      }
      const checkedVisible = drivers.filter(d => svCheckedDrivers.has(d.name)).length;
      document.getElementById('svCheckedCount').textContent = `선택 ${checkedVisible} / ${drivers.length}명`;
      document.getElementById('svCheckAll').checked = drivers.length > 0 && checkedVisible === drivers.length;
    }
    function svToggleDriver(name, checked) {
      if (checked) svCheckedDrivers.add(name); else svCheckedDrivers.delete(name);
      svRenderChecklist();
    }
    function svToggleAllDrivers(checked) {
      svVisibleDrivers().forEach(d => { if (checked) svCheckedDrivers.add(d.name); else svCheckedDrivers.delete(d.name); });
      svRenderChecklist();
    }
    function svBulkTargets() {
      return svRowsInCenter().filter(r => svCheckedDrivers.has(r.driver));
    }
    function svApplyBulk() {
      if (!svRequireLogin()) return;
      const time = document.getElementById('svBulkTime').value;
      if (svCheckedDrivers.size === 0) {
        showToastNotification('기사님 선택 필요', '출발 시간을 지정할 기사님을 선택해주세요.', 'warning');
        return;
      }
      if (!time) {
        showToastNotification('출발 시간 필요', '적용할 출발 시간을 설정해주세요.', 'warning');
        return;
      }
      const targets = svBulkTargets();
      targets.forEach(r => { r.departTime = time; });
      svRenderTable();
      showToastNotification('일괄적용 완료', `${targets.length}건에 ${time} 출발이 적용되었습니다. (저장 전)`, 'success');
    }
    function svCancelBulk() {
      if (!svRequireLogin()) return;
      if (svCheckedDrivers.size === 0) {
        showToastNotification('기사님 선택 필요', '출발 지정을 취소할 기사님을 선택해주세요.', 'warning');
        return;
      }
      const targets = svBulkTargets();
      targets.forEach(r => { r.departTime = ''; });
      svRenderTable();
      showToastNotification('일괄취소 완료', `${targets.length}건의 출발 시간이 취소되었습니다. (저장 전)`, 'info');
    }

    // ---------- 4) 배차 목록 ----------
    function svOnListSearch(v) {
      svListQuery = (v || '').trim();
      svRenderTable();
    }
    function svDirtyCount() {
      return svRows.filter(svIsDirty).length;
    }
    function svUpdateSaveLabel() {
      const n = svDirtyCount();
      const el = document.getElementById('svSaveLabel');
      if (el) el.textContent = n > 0 ? `변경사항 일괄 저장 (${n})` : '변경사항 일괄 저장';
      const warnEl = document.getElementById('svAddrWarnBadge');
      if (warnEl) {
        const w = svRowsInCenter().filter(r => !svCheckAddress(r.address).ok).length;
        warnEl.textContent = `주소 수정 필요 ${w}건 (${svAddrKakaoUsed && !svAddrKakaoOff ? '카카오 주소 검색 기준' : '주소 형식 검사 기준'})`;
        warnEl.classList.toggle('hidden', w === 0);
      }
    }
    function svRenderTable() {
      const body = document.getElementById('svRowsTableBody');
      if (!body) return;
      const canEdit = !!isLoggedIn;
      const q = svListQuery.toLowerCase();
      const qNoSpace = q.replace(/\s+/g, '');
      const rows = svRowsInCenter().filter(r => {
        if (!q) return true;
        const hit = [r.center, r.driver, r.vehicleNo, r.storeCode, r.storeName, r.seq, r.address, r.departTime, r.driverPhone, r.storePhone, r.storePhone2, r.formatType]
          .some(v => String(v ?? '').toLowerCase().includes(q));
        if (hit) return true;
        // 화면에 '수정 필요' 배지가 떠 있는 주소도 검색 대상 ('수정', '수정필요', '수정 필요' 모두 가능)
        return !svCheckAddress(r.address).ok && qNoSpace.length > 0 && '수정필요'.includes(qNoSpace);
      });
      if (rows.length === 0) {
        svSyncRowChecks([]);
        body.innerHTML = `<tr><td colspan="9" class="py-10 text-center text-gray-400">
          <i class="ph-bold ph-archive text-3xl mb-1.5 block text-gray-300"></i>표시할 배차 내역이 없습니다.</td></tr>`;
        svUpdateSaveLabel();
        return;
      }
      const txt = (v, fallback = '-') => svEsc(v) || fallback;
      svSyncRowChecks(rows.map(r => r.id));
      body.innerHTML = rows.map(r => {
        const addrOk = svCheckAddress(r.address).ok;
        const inp = (field, cls, ph, type = 'text') =>
          `<input type="${type}" data-f="${field}" value="${svEsc(r[field])}" placeholder="${ph}" oninput="svSetField('${r.id}','${field}',this.value)" onchange="svSetField('${r.id}','${field}',this.value)" class="inline-cell-input ${cls}">`;
        const phoneLine = (label, field) => canEdit
          ? `<div class="flex items-center gap-1 min-w-0"><span class="text-[12px] text-gray-400 w-9 flex-shrink-0 text-left">${label}</span><div class="flex-1 min-w-0">${inp(field, 'font-mono text-xs', label)}</div></div>`
          : `<div class="flex items-center space-x-1"><span class="text-[12px] text-gray-400 w-10 flex-shrink-0">${label}</span>${r[field] ? `<a href="tel:${svEsc(r[field])}" class="font-mono text-[12px] font-semibold text-[#007AFF]">${svEsc(r[field])}</a>` : '<span class="text-gray-400">-</span>'}</div>`;
        return `
          <tr id="svRow_${r.id}" class="${svIsDirty(r) ? 'bg-amber-50/70' : ''} transition-colors align-middle">
            <td><input type="checkbox" data-row-check="${r.id}" ${svCheckedRows.has(r.id) ? 'checked' : ''} onchange="svToggleRow('${r.id}', this.checked)" class="w-4 h-4 align-middle cursor-pointer"></td>
            <td class="font-semibold text-gray-800">${txt(r.center)}</td>
            <td>${canEdit
              ? `<div class="flex flex-col items-stretch space-y-1">${inp('driver', 'font-semibold', '기사명')}${inp('vehicleNo', 'font-mono text-xs', '차량번호')}</div>`
              : `<div class="font-semibold text-gray-900">${txt(r.driver)}</div><div class="font-mono text-xs text-gray-500">${txt(r.vehicleNo)}</div>`}</td>
            <td><div class="font-mono text-xs text-gray-500">${txt(r.storeCode)}</div><div class="font-semibold text-gray-900">${txt(r.storeName)}</div></td>
            <td class="font-mono font-semibold text-gray-700">${r.seq ?? '-'}</td>
            <td class="text-left" title="${svEsc(r.address)}"><div class="flex flex-col items-stretch space-y-1">${canEdit ? inp('address', 'text-left' + (addrOk ? '' : ' req-error'), '주소') : `<span class="text-gray-600 ${addrOk ? '' : 'bg-yellow-100 px-1 rounded'}">${txt(r.address)}</span>`}<span id="svAddrBadge_${r.id}" class="${addrOk ? 'hidden' : 'inline-flex'} self-start items-center px-1.5 py-0.5 rounded-md bg-yellow-200 text-red-700 text-[12px] font-bold">수정 필요</span></div></td>
            <td>${canEdit ? inp('departTime', 'font-mono', '', 'time') : `<span class="font-mono font-semibold text-gray-700">${txt(r.departTime)}</span>`}</td>
            <td class="text-left"><div class="space-y-1">${phoneLine('기사', 'driverPhone')}${phoneLine('매장', 'storePhone')}${(canEdit || r.storePhone2) ? phoneLine('연락처2', 'storePhone2') : ''}</div></td>
            <td>${canEdit
              ? `<select onchange="svSetField('${r.id}','formatType',this.value); svRenderTable()" class="inline-cell-input font-semibold ${svTplKnown(r.formatType) ? '' : 'req-error'}" title="${svTplKnown(r.formatType) ? '' : '도착안내 문자 > 문자 양식에 등록되지 않은 양식입니다'}">${svFormatOptions(r.formatType).map(o => `<option value="${svEsc(o)}" ${o === r.formatType ? 'selected' : ''}>${svEsc(o)}${svTplKnown(o) ? '' : ' (미등록)'}</option>`).join('')}</select>`
              : `<span class="text-xs font-semibold ${svTplKnown(r.formatType) ? 'text-gray-700' : 'text-red-600'}">${txt(r.formatType)}</span>`}</td>
          </tr>`;
      }).join('');
      svUpdateSaveLabel();
    }
    function svSetField(id, field, value) {
      if (!isLoggedIn) return;
      const r = svRows.find(x => x.id === id);
      if (!r || !SV_EDIT_KEYS.includes(field)) return;
      r[field] = value || '';
      const tr = document.getElementById('svRow_' + id);
      if (tr) tr.classList.toggle('bg-amber-50/70', svIsDirty(r));
      if (field === 'address') {
        const ok = svCheckAddress(r.address).ok;
        const inpEl = document.querySelector(`#svRow_${id} input[data-f="address"]`);
        if (inpEl) inpEl.classList.toggle('req-error', !ok);
        const badge = document.getElementById('svAddrBadge_' + id);
        if (badge) { badge.classList.toggle('hidden', ok); badge.classList.toggle('inline-flex', !ok); }
        svVerifyEditedAddress(id);
      }
      if (field === 'driver') {
        svCheckedDrivers = new Set([...svCheckedDrivers].filter(n => svDriversInView().some(d => d.name === n)));
        svRenderChecklist();
      }
      svUpdateSaveLabel();
    }
    // ---------- 행 선택 + 기사 변경 (선택한 배차 행의 기사명·차량번호·연락처를 한 번에 교체) ----------
    function svSyncRowChecks(visibleIds) {
      if (visibleIds) svVisibleRowIds = visibleIds;
      const all = document.getElementById('svRowCheckAll');
      const n = svVisibleRowIds.filter(id => svCheckedRows.has(id)).length;
      if (all) { all.checked = svVisibleRowIds.length > 0 && n === svVisibleRowIds.length; all.indeterminate = n > 0 && n < svVisibleRowIds.length; }
      const label = document.getElementById('svDrvChangeLabel');
      if (label) label.textContent = svCheckedRows.size ? `기사 변경 (${svCheckedRows.size})` : '기사 변경';
    }
    function svToggleRow(id, checked) { if (checked) svCheckedRows.add(id); else svCheckedRows.delete(id); svSyncRowChecks(); }
    function svToggleAllRows(checked) {
      svVisibleRowIds.forEach(id => { if (checked) svCheckedRows.add(id); else svCheckedRows.delete(id); });
      document.querySelectorAll('#svRowsTableBody [data-row-check]').forEach(el => { el.checked = checked; });
      svSyncRowChecks();
    }
    function svOpenDriverChange() {
      if (!svRequireLogin()) return;
      [...svCheckedRows].forEach(id => { if (!svRows.some(r => r.id === id)) svCheckedRows.delete(id); });
      const rows = svRows.filter(r => svCheckedRows.has(r.id));
      if (!rows.length) { showToastNotification('선택된 배차 없음', '기사를 변경할 배차 행을 왼쪽 체크박스로 선택해주세요.', 'warning'); return; }
      const by = new Map();
      rows.forEach(r => { const s0 = r.saved || r; const k = `${s0.driver || ''}|${s0.vehicleNo || ''}|${s0.driverPhone || ''}`; if (!by.has(k)) by.set(k, { driver: s0.driver || '', vehicleNo: s0.vehicleNo || '', phone: s0.driverPhone || '', n: 0 }); by.get(k).n++; });
      document.getElementById('svDcCount').textContent = `선택한 배차 ${rows.length}건`;
      document.getElementById('svDcOld').innerHTML = [...by.values()].map(d => `
        <div class="flex items-center justify-between gap-2 bg-gray-50 border border-gray-200/80 rounded-xl px-3 py-2">
          <div class="min-w-0"><div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(d.driver) || '(기사명 없음)'}</div>
          <div class="text-[12px] font-mono text-gray-500 truncate">${svEsc(d.vehicleNo) || '-'} · ${svEsc(d.phone) || '연락처 없음'}</div></div>
          <span class="flex-shrink-0 text-[12px] font-bold text-gray-500 bg-white border border-gray-200 px-2 py-0.5 rounded-full">${d.n}건</span>
        </div>`).join('');
      ['svDcName', 'svDcVehicle', 'svDcPhone'].forEach(id => { document.getElementById(id).value = ''; });
      const m = document.getElementById('svDriverChangeModal');
      m.classList.remove('pointer-events-none', 'opacity-0'); m.classList.add('opacity-100');
      setTimeout(() => document.getElementById('svDcName').focus(), 150);
    }
    function svCloseDriverChange() {
      const m = document.getElementById('svDriverChangeModal');
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
    }
    async function svApplyDriverChange() {
      if (!svRequireLogin()) return;
      const name = document.getElementById('svDcName').value.trim();
      const vehicleNo = document.getElementById('svDcVehicle').value.trim();
      const phone = document.getElementById('svDcPhone').value.trim();
      if (!name || !vehicleNo) { showIosAutoToast('변경할 기사 이름과 차량번호를 입력해주세요.'); return; }
      if (vehicleNo.replace(/[^0-9]/g, '').length < 4) { showIosAutoToast('차량번호에 숫자 4자리 이상이 필요합니다. (뒤 4자리가 기사 로그인 인증번호)'); return; }
      const rows = svRows.filter(r => svCheckedRows.has(r.id));
      if (!rows.length) return;
      const ids = rows.map(r => r.dbId).filter(v => v != null);
      if (supabaseClient && ids.length) {
        showBusy('기사 변경 중...');
        let err = null;
        for (let n = 0; n < ids.length && !err; n += 200) {
          const { error } = await supabaseClient.from('dispatch_data').update({ driver_name: name, vehicle_no: vehicleNo, driver_phone: phone || null }).in('id', ids.slice(n, n + 200));
          if (error) err = error;
        }
        hideBusy();
        if (err) { console.error('기사 변경 오류', err); showToastNotification('기사 변경 실패', dbErrorMessage(err), 'warning'); return; }
      }
      rows.forEach(r => {
        r.driver = name; r.vehicleNo = vehicleNo; r.driverPhone = phone;
        if (r.saved) { r.saved.driver = name; r.saved.vehicleNo = vehicleNo; r.saved.driverPhone = phone; }
      });
      const seqBy = {};                        // 기사별 순서 다시 매김
      svRows.forEach(r => { const k = (r.driver || '') + '|' + (r.vehicleNo || ''); seqBy[k] = (seqBy[k] || 0) + 1; r.seq = seqBy[k]; });
      svCheckedRows.clear();
      svCloseDriverChange();
      svRenderAll();
      showToastNotification('기사 변경 완료', `${rows.length}건이 ${name} 기사님(${vehicleNo})으로 변경되었습니다. 기사 로그인에도 바로 적용됩니다.`, 'success');
    }

    async function svSaveAll() {
      if (!svRequireLogin()) return;
      const dirty = svRows.filter(svIsDirty);
      if (dirty.length === 0) {
        showToastNotification('저장할 변경사항 없음', '변경된 내용이 없습니다.', 'info');
        return;
      }
      dirty.forEach(r => { r.driver = r.driver.trim(); r.vehicleNo = r.vehicleNo.trim(); r.address = r.address.trim(); });
      let failed = 0;
      if (supabaseClient) {
        showBusy('저장 중...');
        for (let n = 0; n < dirty.length; n += 6) {
          await Promise.all(dirty.slice(n, n + 6).map(async r => {
            if (r.dbId == null) { r.saved = svSnapshot(r); return; }
            const { error } = await supabaseClient.from('dispatch_data').update({
              driver_name: r.driver || null, vehicle_no: r.vehicleNo || null, address: r.address || null, depart_time: r.departTime || null,
              driver_phone: r.driverPhone || null, store_phone: r.storePhone || null, store_phone2: r.storePhone2 || null,
              format_type: r.formatType && r.formatType !== '미지정' ? r.formatType : null
            }).eq('id', r.dbId);
            if (error) { failed++; console.error('배차 저장 오류', error); r._err = error; } else r.saved = svSnapshot(r);
          }));
        }
        hideBusy();
        if (failed) { const e = dirty.find(r => r._err); showToastNotification('일부 저장 실패', `${failed}건 저장 실패: ${dbErrorMessage(e._err)}`, 'warning'); }
      } else dirty.forEach(r => { r.saved = svSnapshot(r); });
      svRenderTable();
      svRenderSendList();
      if (!failed) showToastNotification('저장 완료', `${dirty.length}건의 변경사항이 저장되었습니다.`, 'success');
    }

