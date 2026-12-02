/* =========================================================
   안전관리(차량 사진 업로드) 모듈
   - safety/ 페이지와, 나중에 합칠 Delivery Connect(driver/) 페이지가 같은 파일을 그대로 씀
   - 로그인 · 세션 · 공통 UI(토스트/HUD)는 바깥 페이지가 맡고, 이 모듈은 '로그인한 기사' 화면만 그림
   사용법:
     DrvSafety.mount(rootEl, {
       sb,                                   // supabase client
       session: { name, carFull },           // 로그인한 기사
       readonly: false,                      // 관리자 보기 등 업로드 막기
       honorific: '사장님',
       toast(text, tone), showHUD(text), hideHUD()
     })  →  { reload(), destroy() }
   ========================================================= */
(function () {
    'use strict';
    const CFG = {
        BUCKET: 'safety-photos',     // Supabase Storage (공개 · 5MB · jpeg/png/webp)
        TABLE: 'safety_uploads',     // driver_name, vehicle_no, upload_date, photo_urls, photo_count
        EXC_TABLE: 'safety_exceptions', // 사무실 예외 : days(1~30일 올린 것으로 인정) · exclude(완전 제외)
        MAX_PHOTOS: 3,
        TARGET: 85,                  // 업로드율 기준 (%)
        MAX_EDGE: 1600,              // 사진 긴 쪽 최대 px
        QUALITY: 0.82
    };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const kst = d => (d || new Date()).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    // 운영일 = 일요일을 뺀 날 (이번 달은 오늘까지) · 관리자 화면(index.html sfOpDays)과 같은 규칙
    function opDays(ym, today) {
        const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate();
        if (today && ym > today.slice(0, 7)) return 0;
        const end = today && today.slice(0, 7) === ym ? +today.slice(8, 10) : last;
        let n = 0; for (let d = 1; d <= end; d++) if (new Date(y, m - 1, d).getDay() !== 0) n++;
        return n;
    }
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    function opDates(ym, today) {
        const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate(), out = [];
        if (today && ym > today.slice(0, 7)) return out;
        const end = today && today.slice(0, 7) === ym ? +today.slice(8, 10) : last;
        for (let d = 1; d <= end; d++) { const dt = new Date(y, m - 1, d); if (dt.getDay() !== 0) out.push(iso(dt)); }
        return out;
    }
    const hit = (e, d) => e.start_date <= d && (!e.end_date || e.end_date >= d);
    // 관리자 화면(index.html sfStats)과 같은 계산 : 완전 제외 날은 운영일에서 빼고, 예외 날은 올린 것으로 인정
    function calc(ym, today, upDates, excs) {
        const list = opDates(ym, today), ex = (excs || []).filter(e => e.kind === 'exclude'), dy = (excs || []).filter(e => e.kind === 'days');
        const eff = list.filter(d => !ex.some(e => hit(e, d)));
        const up = eff.filter(d => upDates.has(d)).length, exc = eff.filter(d => !upDates.has(d) && dy.some(e => hit(e, d))).length;
        const excluded = ex.some(e => hit(e, today)) || (list.length > 0 && !eff.length);
        return { op: eff.length, up, exc, credit: up + exc, excluded, pct: eff.length ? Math.min(100, Math.round((up + exc) / eff.length * 100)) : 0, todayExc: dy.some(e => hit(e, today)) };
    }
    const ICON_CAM = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>';
    const ICON_IMG = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="M21 16l-5-5-9 9"/></svg>';

    function shrink(file) {
        return new Promise(res => {
            const img = new Image(), url = URL.createObjectURL(file);
            img.onload = () => {
                const k = Math.min(1, CFG.MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
                const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
                c.toBlob(b => res(b || file), 'image/jpeg', CFG.QUALITY);
            };
            img.onerror = () => { URL.revokeObjectURL(url); res(file); };
            img.src = url;
        });
    }

    function mount(root, opt) {
        const o = Object.assign({ readonly: false, honorific: '사장님', toast() {}, showHUD() {}, hideHUD() {} }, opt || {});
        const me = o.session || {};
        const st = { picks: [], rows: [], busy: false };
        root.innerHTML = `
          <div class="drv-sf">
            ${o.readonly ? '<div class="drv-sf-banner">관리자 보기 · 여기서는 사진을 올릴 수 없어요</div>' : ''}
            <div class="drv-card drv-info">
              <div class="drv-info-top"><h2>차량 안전 점검</h2><span class="drv-sf-month" data-sf="month"></span></div>
              <div class="drv-grid2">
                <div class="drv-stat"><p>차량 번호</p><p>${esc(me.carFull || '-')}</p></div>
                <div class="drv-stat"><p>이번 달 업로드</p><p data-sf="days">-</p></div>
              </div>
              <div class="drv-sf-rate"><div class="drv-sf-pct" data-sf="pct">-</div><div class="drv-sf-goal">목표 <b>${CFG.TARGET}%</b><br>일요일 제외</div></div>
              <div class="drv-sf-bar"><i data-sf="fill"></i><b style="left:${CFG.TARGET}%"></b></div>
              <div class="drv-sf-today" data-sf="today">확인 중…</div>
            </div>
            <div class="drv-card drv-sf-card">
              <div class="drv-sf-head"><h3>차량 사진 올리기</h3><span data-sf="cnt"></span></div>
              <div class="drv-sf-pick">
                <button type="button" class="drv-press" data-sf="cam">${ICON_CAM}카메라</button>
                <button type="button" class="drv-press" data-sf="img">${ICON_IMG}이미지</button>
              </div>
              <div class="drv-sf-thumbs" data-sf="thumbs"></div>
              <button type="button" class="drv-btn is-blue is-full drv-press" style="width:100%" data-sf="up" aria-disabled="true">사진 올리기</button>
              <input type="file" accept="image/*" capture="environment" hidden data-sf="cam-in">
              <input type="file" accept="image/*" multiple hidden data-sf="img-in">
            </div>
            <div class="drv-card drv-sf-card">
              <div class="drv-sf-head"><h3>이번 달 올린 사진</h3><span data-sf="hn"></span></div>
              <div data-sf="hist"><div class="drv-empty">불러오는 중…</div></div>
            </div>
          </div>`;
        const $ = k => root.querySelector(`[data-sf="${k}"]`);

        function renderPicks() {
            const n = st.picks.length, full = n >= CFG.MAX_PHOTOS;
            $('cnt').textContent = `${n} / ${CFG.MAX_PHOTOS}장`;
            $('thumbs').innerHTML = st.picks.map((p, i) => `<div class="drv-sf-thumb"><img src="${p.url}" alt=""><button type="button" class="drv-sf-x" data-rm="${i}" aria-label="사진 빼기">×</button></div>`).join('')
                + Array.from({ length: CFG.MAX_PHOTOS - n }, () => '<div class="drv-sf-thumb is-slot">사진</div>').join('');
            $('up').setAttribute('aria-disabled', (!n || o.readonly || st.busy) ? 'true' : 'false');
            ['cam', 'img'].forEach(k => $(k).setAttribute('aria-disabled', (full || o.readonly) ? 'true' : 'false'));
        }
        function addFiles(files) {
            const room = CFG.MAX_PHOTOS - st.picks.length;
            const list = [...(files || [])].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
            if (list.length > room) o.toast(`사진은 최대 ${CFG.MAX_PHOTOS}장까지 올릴 수 있어요`);
            list.slice(0, room).forEach(f => st.picks.push({ file: f, url: URL.createObjectURL(f) }));
            renderPicks();
        }
        async function reload() {
            const today = kst(), ym = today.slice(0, 7);
            try {
                const { data, error } = await o.sb.from(CFG.TABLE).select('id, upload_date, photo_urls, created_at').eq('driver_name', me.name).gte('upload_date', ym + '-01').lte('upload_date', today).order('created_at', { ascending: false });
                if (error) throw error;
                st.rows = (data || []).filter(r => String(r.upload_date).slice(0, 7) === ym);
            } catch (e) { o.toast('업로드 기록을 불러오지 못했어요'); }
            let excs = [];
            try {
                const { data, error } = await o.sb.from(CFG.EXC_TABLE).select('kind, start_date, end_date, reason').eq('driver_name', me.name).lte('start_date', today);
                if (!error) excs = (data || []).filter(e => !e.end_date || e.end_date >= ym + '-01');
            } catch (e) {}
            const c = calc(ym, today, new Set(st.rows.map(r => r.upload_date)), excs), ok = c.excluded || c.pct >= CFG.TARGET;
            $('month').textContent = `${+ym.slice(5)}월`;
            $('days').textContent = `${c.up}일${c.exc ? ` + 예외 ${c.exc}일` : ''} / ${c.op}일`;
            $('pct').className = 'drv-sf-pct ' + (c.excluded ? '' : ok ? 'is-ok' : 'is-low');
            $('pct').innerHTML = c.excluded ? '<span style="font-size:30px;color:var(--drv-sub)">제외</span>' : `${c.pct}<small>%</small>`;
            const f = $('fill'); f.style.width = (c.excluded ? 0 : c.pct) + '%'; f.style.background = ok ? 'var(--drv-green)' : 'var(--drv-orange)';
            const done = st.rows.some(r => r.upload_date === today);
            $('today').className = 'drv-sf-today ' + (done || c.todayExc || c.excluded ? 'is-ok' : 'is-no');
            $('today').textContent = done ? '✅ 오늘 차량 사진을 올렸어요' : c.excluded ? '이번 달은 사무실에서 안전점검 대상에서 제외했어요' : c.todayExc ? '✅ 오늘은 사무실에서 예외로 처리했어요' : '오늘 아직 차량 사진을 올리지 않았어요';
            $('hn').textContent = st.rows.length ? `${st.rows.length}번` : '';
            $('hist').innerHTML = st.rows.length ? st.rows.map(r => {
                const urls = Array.isArray(r.photo_urls) ? r.photo_urls : [];
                const tm = new Date(r.created_at).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });
                return `<div class="drv-sf-hrow"><div class="drv-sf-hdate">${esc(String(r.upload_date).slice(5).replace('-', '/'))}<small>${esc(tm)}</small></div><div class="drv-sf-hphotos">${urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="" loading="lazy"></a>`).join('')}</div></div>`;
            }).join('') : '<div class="drv-empty is-box">아직 이번 달에 올린 사진이 없어요</div>';
        }
        async function upload() {
            if (o.readonly || st.busy || !st.picks.length) return;
            st.busy = true; renderPicks();
            const today = kst(), ym = today.slice(0, 7), urls = [], n = st.picks.length;
            try {
                for (let i = 0; i < n; i++) {
                    o.showHUD(`사진 올리는 중 (${i + 1} / ${n})`);
                    const blob = await shrink(st.picks[i].file);
                    const safe = String(me.name || '').replace(/[^0-9A-Za-z가-힣]/g, '') || 'driver';
                    const path = `${ym}/${encodeURIComponent(safe)}/${Date.now()}_${i + 1}.jpg`;
                    const { error } = await o.sb.storage.from(CFG.BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
                    if (error) throw error;
                    urls.push(o.sb.storage.from(CFG.BUCKET).getPublicUrl(path).data.publicUrl);
                }
                const { error } = await o.sb.from(CFG.TABLE).insert({ driver_name: me.name, vehicle_no: me.carFull || null, upload_date: today, photo_urls: urls, photo_count: urls.length });
                if (error) throw error;
                st.picks.forEach(p => URL.revokeObjectURL(p.url)); st.picks = [];
                o.toast(`사진 ${urls.length}장을 올렸어요`, 'green');
                await reload();
            } catch (e) {
                console.error('[안전관리] 업로드 실패', e);
                o.toast('올리지 못했어요. 잠시 뒤 다시 시도해 주세요');
            } finally { st.busy = false; o.hideHUD(); renderPicks(); }
        }
        $('cam').addEventListener('click', () => { if (!o.readonly) $('cam-in').click(); });
        $('img').addEventListener('click', () => { if (!o.readonly) $('img-in').click(); });
        ['cam-in', 'img-in'].forEach(k => $(k).addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; }));
        $('thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; const p = st.picks.splice(+b.dataset.rm, 1)[0]; if (p) URL.revokeObjectURL(p.url); renderPicks(); });
        $('up').addEventListener('click', upload);
        renderPicks(); reload();
        return { reload, destroy() { st.picks.forEach(p => URL.revokeObjectURL(p.url)); root.innerHTML = ''; } };
    }

    window.DrvSafety = { CONFIG: CFG, mount, opDays, opDates, calc, kst };
})();
