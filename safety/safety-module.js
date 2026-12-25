/* =========================================================
   안전관리(차량 사진 업로드) 모듈
   - safety/ 페이지와, 나중에 합칠 Delivery Connect(driver/) 페이지가 같은 파일을 그대로 씀
   - 로그인 · 세션 · 공통 UI(토스트/HUD)는 바깥 페이지가 맡고, 이 모듈은 '로그인한 기사' 화면만 그림
   사용법:
     DrvSafety.mount(rootEl, {
       sb,                                   // supabase client
       session: { name, carFull },           // 로그인한 기사
       readonly: false,                      // 관리자 보기 등 업로드 막기
       toast(text, tone), showHUD(text), hideHUD()
     })  →  { reload(), destroy() }

   업로드 규칙 (서버 함수 safety_submit_upload 가 한 번 더 검사)
   - 오늘(한국 시간) 그 기사의 월임 배차가 있을 때만 · 하루 1번 · 사진 1~3장
   - 카메라로 바로 찍은 사진만 (앨범 선택 없음) · 사진 속 촬영일(EXIF)이 오늘이어야 함
   - 예전에 올린 것과 같은 파일(SHA-256)은 차단 · 비슷한 사진(dHash)은 막지 않고 '중복 의심'으로 표시 → 관리자 검증
   - 올릴 때 사진 아래에 '촬영 시각 · 차량번호 · 이름'을 자동으로 넣음 (중복 검사는 글자를 넣기 전 원본으로)
   달성률 = (사진 올린 날 + 예외 인정일) ÷ 그 기사의 월임 배차일 (완전 제외 기간 · 중복 확정 날은 빠짐) · 관리자 화면과 같은 규칙
   ========================================================= */
(function () {
    'use strict';
    const CFG = {
        BUCKET: 'safety-photos',
        TABLE: 'safety_uploads',
        EXC_TABLE: 'safety_exceptions',
        DEL_TABLE: 'safety_upload_deletions',
        MAX_PHOTOS: 3,
        TARGET: 85,
        MAX_EDGE: 1600,
        QUALITY: 0.82,
        NO_EXIF_FRESH_MIN: 10          // 촬영 정보가 없을 때 : 방금(10분 안) 카메라로 찍은 파일만 허용
    };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const kst = d => (d || new Date()).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
    const kstTime = d => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d); const g = t => (p.find(x => x.type === t) || {}).value; return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}:${g('second')}`; };
    const hit = (e, d) => e.start_date <= d && (!e.end_date || e.end_date >= d);

    // 관리자 화면(index.html sfStats)과 같은 계산
    function calc(ym, today, dispatch, upDates, excs) {
        const list = [...dispatch].filter(d => d.slice(0, 7) === ym && d <= today).sort();
        const ex = (excs || []).filter(e => e.kind === 'exclude'), dy = (excs || []).filter(e => e.kind === 'days');
        const eff = list.filter(d => !ex.some(e => hit(e, d)));
        const up = eff.filter(d => upDates.has(d)).length, exc = eff.filter(d => !upDates.has(d) && dy.some(e => hit(e, d))).length;
        const excluded = ex.some(e => hit(e, today)) || (list.length > 0 && !eff.length);
        return { op: eff.length, up, exc, credit: up + exc, excluded, pct: eff.length ? Math.min(100, Math.round((up + exc) / eff.length * 100)) : 0 };
    }

    // ---- 사진 속 촬영 시각 (JPEG EXIF DateTimeOriginal → DateTime) ----
    async function readExifDate(file) {
        try {
            const buf = await file.slice(0, 256 * 1024).arrayBuffer(), v = new DataView(buf);
            if (v.getUint16(0) !== 0xFFD8) return null;
            let p = 2;
            while (p + 4 < v.byteLength) {
                const mk = v.getUint16(p), len = v.getUint16(p + 2);
                if (mk === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) {          // 'Exif'
                    const t = p + 10, le = v.getUint16(t) === 0x4949;
                    const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
                    const str = (o, n) => { let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(t + o + i)); return s; };
                    const scan = (ifd, want) => { const n = u16(ifd); const r = {}; for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12, tag = u16(e); if (want.includes(tag)) r[tag] = { cnt: u32(e + 4), off: u32(e + 8) }; } return r; };
                    const ifd0 = scan(u32(4), [0x0132, 0x8769]);
                    let dt = null;
                    if (ifd0[0x8769]) { const ex = scan(ifd0[0x8769].off, [0x9003, 0x9004]); const e = ex[0x9003] || ex[0x9004]; if (e) dt = str(e.off, e.cnt); }
                    if (!dt && ifd0[0x0132]) dt = str(ifd0[0x0132].off, ifd0[0x0132].cnt);
                    const m = dt && dt.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
                    return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
                }
                if ((mk & 0xFF00) !== 0xFF00) break;
                p += 2 + len;
            }
        } catch (e) {}
        return null;
    }
    async function sha256(file) {
        const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    function loadImage(file) {
        return new Promise((res, rej) => { const url = URL.createObjectURL(file), img = new Image(); img.onload = () => { URL.revokeObjectURL(url); res(img); }; img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('IMG')); }; img.src = url; });
    }
    // 비슷한 사진 찾기용 64비트 값 (9×8 흑백으로 줄여 옆 칸과 밝기 비교)
    function dhash(img) {
        const c = document.createElement('canvas'); c.width = 9; c.height = 8;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 9, 8);
        const d = x.getImageData(0, 0, 9, 8).data, g = (cx, cy) => { const i = (cy * 9 + cx) * 4; return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; };
        let hex = '';
        for (let y = 0; y < 8; y++) { let byte = 0; for (let k = 0; k < 8; k++) byte = (byte << 1) | (g(k, y) > g(k + 1, y) ? 1 : 0); hex += byte.toString(16).padStart(2, '0'); }
        return hex;
    }
    // 크기 줄이기 + 아래쪽에 '촬영 시각 · 차량번호 · 이름' 자동 표시
    async function previewOf(blob) {
        const bm = await createImageBitmap(blob), k = Math.min(1, 960 / Math.max(bm.width, bm.height));
        const c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
        c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
        return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
    }
    function stampAndShrink(img, label) {
        return new Promise(res => {
            const k = Math.min(1, CFG.MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
            const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
            const fs = Math.max(14, Math.round(c.width / 34)), bar = Math.round(fs * 1.9);
            x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(0, c.height - bar, c.width, bar);
            x.fillStyle = '#fff'; x.font = `bold ${fs}px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`; x.textBaseline = 'middle';
            x.fillText(label, Math.round(fs * 0.7), c.height - bar / 2, c.width - fs * 1.4);
            c.toBlob(b => res(b), 'image/jpeg', CFG.QUALITY);
        });
    }
    // ---- 사무실이 사진에 남긴 빨간 표시 (동그라미 · 사각형 · 직선 · 체크) : 좌표는 0~1 비율 ----
    function drawMarks(ctx, w, h, shapes) {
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
    function loadCors(url) {
        return new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = url + (url.includes('?') ? '&' : '?') + 'cv=1'; });
    }
    async function markedSrc(url, shapes) {                                  // 표시가 있으면 사진 위에 그려서 돌려줌 (실패하면 원본)
        if (!Array.isArray(shapes) || !shapes.length) return url;
        try {
            const img = await loadCors(url), k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
            const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height); drawMarks(x, c.width, c.height, shapes);
            return c.toDataURL('image/jpeg', 0.9);
        } catch (e) { return url; }
    }
    const mdK = iso => `${+String(iso).slice(5, 7)}월 ${+String(iso).slice(8, 10)}일`;
    const tmK = ts => { const d = new Date(ts); const p = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d); const g = t => (p.find(x => x.type === t) || {}).value || ''; return `${g('month')}월 ${g('day')}일 ${g('hour')}:${g('minute')}`; };
    // 좌우로 밀어 넘기기 (터치) · 마우스 끌기
    function swipe(el, go, blocked) {
        let sx = null, sy = 0;
        el.addEventListener('pointerdown', e => { if (blocked && blocked()) { sx = null; return; } sx = e.clientX; sy = e.clientY; });
        el.addEventListener('pointerup', e => { if (sx === null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1); });
        el.addEventListener('pointercancel', () => { sx = null; });
    }
    // 사진 확대 : 휠로 마우스 위치 중심 확대 · 축소, 확대한 상태에서 누른 채 끌면 이동, 두 번 클릭하면 원래 크기
    function zoomable(stage, img) {
        const z = { s: 1, tx: 0, ty: 0, drag: null };
        const apply = anim => { img.style.transformOrigin = '0 0'; img.style.transition = anim ? 'transform 90ms ease-out' : 'none'; img.style.transform = z.s === 1 ? '' : `translate(${z.tx}px, ${z.ty}px) scale(${z.s})`; stage.style.cursor = z.s > 1 ? (z.drag ? 'grabbing' : 'grab') : ''; };
        const clamp = () => { const w = img.offsetWidth, h = img.offsetHeight; z.tx = Math.min(0, Math.max(w - w * z.s, z.tx)); z.ty = Math.min(0, Math.max(h - h * z.s, z.ty)); };
        const reset = () => { z.s = 1; z.tx = 0; z.ty = 0; z.drag = null; img.style.transform = ''; img.style.transition = ''; stage.style.cursor = ''; };
        stage.addEventListener('wheel', e => {
            e.preventDefault();
            const r = img.getBoundingClientRect(), L = r.left - z.tx, T = r.top - z.ty, ns = Math.min(8, Math.max(1, z.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
            if (ns <= 1.001) { reset(); return; }
            const px = e.clientX - L, py = e.clientY - T;
            z.tx = px - (px - z.tx) * (ns / z.s); z.ty = py - (py - z.ty) * (ns / z.s); z.s = ns; clamp(); apply(true);
        }, { passive: false });
        stage.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0 || z.s <= 1) return; e.preventDefault(); z.drag = { x: e.clientX, y: e.clientY, tx: z.tx, ty: z.ty }; stage.setPointerCapture(e.pointerId); apply(false); });
        stage.addEventListener('pointermove', e => { if (!z.drag) return; z.tx = z.drag.tx + (e.clientX - z.drag.x); z.ty = z.drag.ty + (e.clientY - z.drag.y); clamp(); apply(false); });
        const end = () => { if (z.drag) { z.drag = null; apply(false); } };
        stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
        stage.addEventListener('dblclick', () => { if (z.s > 1) reset(); });
        return { reset, zoomed: () => z.s > 1 };
    }
    const ICON_CAM = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>';
    const ERR = {
        NO_DISPATCH: '오늘은 배차가 없어서 사진을 올릴 수 없어요',
        ALREADY: '오늘 사진은 이미 올렸어요',
        EXACT_DUP: '예전에 올린 사진과 같은 사진이에요. 새로 찍어 주세요',
        NOT_TODAY: '업로드 시간 안에 찍은 사진만 올릴 수 있어요',
        CLOSED: '업로드 외 시간이에요',
        BAD_INPUT: '사진을 다시 골라 주세요'
    };
    const errCode = e => { const m = String((e && (e.message || e.details || e.hint)) || e || ''); return Object.keys(ERR).find(k => m.includes(k)) || ''; };

    function mount(root, opt) {
        const o = Object.assign({ readonly: false, toast() {}, showHUD() {}, hideHUD() {} }, opt || {});
        // 옛 기사 화면 감지 : 이 파일은 늘 새로 받지만 휴대폰에 남은 바깥 페이지(index.html)는 옛것일 수 있음
        // (12-15 이전 화면은 자동 업데이트 · 활동 기록 · 교육 서명이 없음) → 최신 페이지로 한 번 새로 열기 (2분 안에 두 번은 안 함)
        if (!o.readonly && !window.DRV_PAGE_VER && typeof o.log !== 'function') {
            let recent = false;
            try { const t = +sessionStorage.getItem('drv_sf_stale') || 0; recent = Date.now() - t < 120000; if (!recent) sessionStorage.setItem('drv_sf_stale', String(Date.now())); } catch (e) { recent = false; }
            if (!recent) {
                root.innerHTML = '<div class="drv-sf" style="padding:40px 16px;text-align:center;font-weight:800;color:#4B5563">새 버전으로 바꾸는 중이에요…</div>';
                setTimeout(() => { try { location.replace(location.pathname + '?_r=' + Date.now()); } catch (e) { location.reload(); } }, 300);
                return { reload() {}, destroy() {} };
            }
        }
        const log = (ev, d) => { if (o.readonly || typeof o.log !== 'function') return; try { o.log(ev, d); } catch (e) {} };   // 활동 기록 (관리자 > 기사 관리 > 활동 기록)
        const me = o.session || {};
        const st = { picks: [], busy: false, state: 'loading', rows: [] };
        root.innerHTML = `
          <div class="drv-sf">
            ${o.readonly ? '<div class="drv-sf-banner">관리자 보기 · 여기서는 사진을 올릴 수 없어요</div>' : ''}
            <div class="drv-card drv-info">
              <div class="drv-info-top"><h2>차량 안전 점검</h2><span class="drv-sf-month" data-sf="month"></span></div>
              <div class="drv-grid2">
                <div class="drv-stat"><p>차량 번호</p><p>${esc(me.carFull || '-')}</p></div>
                <div class="drv-stat"><p>이번 달 업로드</p><p data-sf="days">-</p></div>
              </div>
              <div class="drv-sf-rate"><div class="drv-sf-pct" data-sf="pct">-</div></div>
              <div class="drv-sf-bar"><i data-sf="fill"></i></div>
              <div class="drv-sf-today" data-sf="today">확인 중…</div>
            </div>
            <div class="drv-card drv-sf-card" data-sf="upcard">
              <div class="drv-sf-head"><h3>차량 사진 올리기</h3><span data-sf="cnt"></span></div>
              <div class="drv-sf-pick is-one"><button type="button" class="drv-press" data-sf="cam">${ICON_CAM}카메라로 찍기</button></div>
              <div class="drv-sf-thumbs" data-sf="thumbs"></div>
              <button type="button" class="drv-btn is-blue is-full drv-press" style="width:100%" data-sf="up" aria-disabled="true">사진 올리기</button>
              <input type="file" accept="image/*" capture="environment" hidden data-sf="cam-in">
            </div>
            <div class="drv-card drv-sf-card">
              <div class="drv-sf-head">${o.readonly ? '<div class="drv-sf-calnav"><button type="button" class="drv-press" data-sf="calprev" aria-label="이전 달">‹</button><h3 data-sf="calt">이번 달 사진</h3><button type="button" class="drv-press" data-sf="calnext" aria-label="다음 달">›</button></div>' : '<h3 data-sf="calt">이번 달 사진</h3>'}<span class="drv-sf-legend"><b class="o">○</b> 올림 <b class="x">✕</b> 안 올림</span></div>
              <div class="drv-sf-cal" data-sf="cal"></div>
            </div>
          </div>`;
        const $ = k => root.querySelector(`[data-sf="${k}"]`);
        const canPick = () => !o.readonly && st.state === 'ok' && !st.busy;

        function renderPicks() {
            const n = st.picks.length, full = n >= CFG.MAX_PHOTOS;
            $('cnt').textContent = `${n} / ${CFG.MAX_PHOTOS}장`;
            $('thumbs').innerHTML = st.picks.map((p, i) => `<div class="drv-sf-thumb"><img src="${p.url}" alt=""><button type="button" class="drv-sf-x" data-rm="${i}" aria-label="사진 빼기">×</button></div>`).join('')
                + Array.from({ length: CFG.MAX_PHOTOS - n }, () => '<div class="drv-sf-thumb is-slot">사진</div>').join('');
            $('up').setAttribute('aria-disabled', (!n || !canPick()) ? 'true' : 'false');
            $('cam').setAttribute('aria-disabled', (full || !canPick()) ? 'true' : 'false');
            $('upcard').classList.toggle('is-off', !canPick() && !st.busy);
        }
        async function addFile(f) {
            if (!f) return;
            if (st.picks.length >= CFG.MAX_PHOTOS) { log('pick_reject', { why: 'max' }); o.toast(`사진은 최대 ${CFG.MAX_PHOTOS}장까지 올릴 수 있어요`); return; }
            let taken = await readExifDate(f), nofx = false;
            if (!taken) {                                                     // 촬영 정보가 없는 사진 : 방금 카메라로 찍은 파일만
                const age = Date.now() - (f.lastModified || 0);
                if (f.lastModified && age >= -60000 && age <= CFG.NO_EXIF_FRESH_MIN * 60000) { taken = kstTime(new Date(f.lastModified)); nofx = true; }
                else { log('pick_reject', { why: 'no_exif', mod: f.lastModified ? kstTime(new Date(f.lastModified)) : null, size: f.size, type: f.type }); o.toast('촬영 정보가 없는 사진은 올릴 수 없어요. 카메라로 바로 찍어 주세요'); return; }
            }
            const ws = st.win && st.win.ws ? String(st.win.ws).slice(0, 19) : kst() + 'T00:00:00';   // 촬영 시각 : 업로드 시작 ~ 지금
            if (taken < ws || taken > kstTime(new Date(Date.now() + 5 * 60000))) { log('pick_reject', { why: 'not_today', taken, ws }); o.toast(ERR.NOT_TODAY); return; }
            let sha, img;
            try { sha = await sha256(f); img = await loadImage(f); } catch (e) { log('pick_reject', { why: 'read_fail', size: f.size, type: f.type }); o.toast('사진을 읽지 못했어요. 다시 찍어 주세요'); return; }
            if (st.picks.some(p => p.sha === sha)) { log('pick_reject', { why: 'same' }); o.toast('같은 사진을 두 번 넣을 수 없어요'); return; }
            st.picks.push({ file: f, url: URL.createObjectURL(f), sha, dhash: dhash(img), taken, nofx, img });
            log('pick_ok', { taken, nofx: nofx || undefined, n: st.picks.length });
            renderPicks();
        }
        async function reload() {
            // 업로드 가능 시간 (서버 safety_window) : 열려 있으면 그 배송일이 '오늘' (예: 18:00~10:00 이면 전날 18시부터 다음 날 몫)
            let pre = { data: null };
            if (!o.readonly) { try { pre = await o.sb.rpc('safety_precheck', { p_driver: me.name, p_shas: [] }); } catch (e) { pre = { data: null }; } }
            const pd = pre.data || {}; st.win = pd.win || null;
            if (o.readonly) { try { const w = await o.sb.rpc('safety_window', { p_driver: me.name }); st.win = w.data || null; } catch (e) { st.win = null; } }
            const today = (st.win && st.win.open && pd.today) ? String(pd.today).slice(0, 10) : kst(), ym = today.slice(0, 7);
            let dispatch = new Set(), excs = [];
            try {
                const [dd, up, ex, dl] = await Promise.all([
                    o.sb.rpc('safety_dispatch_days', { p_from: ym + '-01', p_to: today, p_driver: me.name }),
                    o.sb.from(CFG.TABLE).select('id, upload_date, dup_status, created_at, photo_urls').eq('driver_name', me.name).gte('upload_date', ym + '-01').lte('upload_date', today),
                    o.sb.from(CFG.EXC_TABLE).select('kind, start_date, end_date, reason').eq('driver_name', me.name).lte('start_date', today),
                    o.sb.from(CFG.DEL_TABLE).select('id, upload_date, photo_urls, reason, marks, deleted_at').eq('driver_name', me.name).gte('upload_date', ym + '-01').lte('upload_date', today)
                ]);
                st.cal = { ym, ups: (up.data || []).filter(r => String(r.upload_date).slice(0, 7) === ym), dels: (dl && dl.data || []).filter(r => String(r.upload_date).slice(0, 7) === ym) };
                if (dd.error) throw dd.error;
                dispatch = new Set((dd.data || []).map(r => r.d));
                st.rows = (up.data || []).filter(r => String(r.upload_date).slice(0, 7) === ym);
                excs = (ex.data || []).filter(e => !e.end_date || e.end_date >= ym + '-01');
                st.state = o.readonly ? 'admin' : (pd.ok ? 'ok' : (pd.code || 'err'));
                if (st.state !== st.logState) { st.logState = st.state; log('status', { state: st.state, today }); }
            } catch (e) { st.state = 'err'; log('status', { state: 'err', msg: String((e && e.message) || e).slice(0, 120) }); o.toast('정보를 불러오지 못했어요'); }
            const upDates = new Set(st.rows.filter(r => r.dup_status !== 'confirmed').map(r => r.upload_date));
            const c = calc(ym, today, dispatch, upDates, excs), ok = c.excluded || c.pct >= CFG.TARGET;
            $('month').textContent = `${+ym.slice(5)}월`;
            $('days').textContent = `${c.up}일`;
            $('pct').className = 'drv-sf-pct ' + (c.excluded ? '' : ok ? 'is-ok' : 'is-low');
            $('pct').innerHTML = c.excluded ? '<span style="font-size:30px;color:var(--drv-sub)">제외</span>' : `${c.pct}<small>%</small>`;
            const f = $('fill'); f.style.width = (c.excluded ? 0 : c.pct) + '%'; f.style.background = ok ? 'var(--drv-green)' : 'var(--drv-orange)';
            const done = st.rows.some(r => r.upload_date === today && r.dup_status !== 'confirmed');
            const todayExc = excs.some(e => e.kind === 'days' && hit(e, today));
            const msg = o.readonly ? (done ? '✅ 오늘 사진을 올렸어요' : dispatch.has(today) ? '오늘 아직 사진을 올리지 않았어요' : '오늘은 배차가 없어요')
                : st.state === 'ALREADY' || done ? '✅ 오늘 차량 사진을 올렸어요'
                : c.excluded ? '이번 달은 사무실에서 안전점검 대상에서 제외했어요'
                : todayExc ? '✅ 오늘은 사무실에서 예외로 처리했어요'
                : st.state === 'CLOSED' ? `업로드 외 시간이에요${st.win ? ` (${st.win.start} ~ ${st.win.end})` : ''}`
                : st.state === 'NO_DISPATCH' ? '오늘은 배차가 없어서 사진을 올리지 않아도 돼요'
                : st.state === 'ok' ? '오늘 아직 차량 사진을 올리지 않았어요' : '확인하지 못했어요. 잠시 뒤 다시 열어 주세요';
            const good = done || todayExc || c.excluded || st.state === 'NO_DISPATCH' || st.state === 'ALREADY';
            $('today').className = 'drv-sf-today ' + (good ? 'is-ok' : 'is-no');
            $('today').textContent = msg;
            if (!st.calYm || st.calYm === ym) { st.calYm = ym; renderCal(ym, today, dispatch, upDates, excs); } else loadCal(st.calYm);
            renderPicks();
        }
        // 이번 달 달력 : 사진 있음 ○ · 배차가 있었는데 사진 없음 ✕ · 예외 인정 '예외' · 완전 제외 '제외'
        // 관리자 보기 : 달을 옮겨 가며 지난 기록 확인 (사진이 보관기간으로 지워져도 업로드 기록은 남아 ○ ✕ 예외 표시)
        async function loadCal(ym) {
            const today = kst(), [y, m] = ym.split('-').map(Number), end = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`, to = end < today ? end : today;
            try {
                const [dd, up, ex, dl] = await Promise.all([
                    o.sb.rpc('safety_dispatch_days', { p_from: ym + '-01', p_to: to, p_driver: me.name }),
                    o.sb.from(CFG.TABLE).select('upload_date, dup_status, photo_urls').eq('driver_name', me.name).gte('upload_date', ym + '-01').lte('upload_date', end),
                    o.sb.from(CFG.EXC_TABLE).select('kind, start_date, end_date').eq('driver_name', me.name).lte('start_date', end),
                    o.sb.from(CFG.DEL_TABLE).select('id, upload_date, photo_urls, reason, marks, deleted_at').eq('driver_name', me.name).gte('upload_date', ym + '-01').lte('upload_date', end)
                ]);
                if (dd.error) throw dd.error;
                if (st.calYm !== ym) return;
                st.cal = { ym, ups: (up.data || []).filter(r => String(r.upload_date).slice(0, 7) === ym), dels: (dl && dl.data || []).filter(r => String(r.upload_date).slice(0, 7) === ym) };
                const rows = (up.data || []).filter(r => String(r.upload_date).slice(0, 7) === ym && r.dup_status !== 'confirmed');
                renderCal(ym, today, new Set((dd.data || []).map(r => String(r.d).slice(0, 10))), new Set(rows.map(r => r.upload_date)), (ex.data || []).filter(e => !e.end_date || e.end_date >= ym + '-01'));
            } catch (e) { o.toast('기록을 불러오지 못했어요'); }
        }
        function moveCal(k) {
            const [y, m] = (st.calYm || kst().slice(0, 7)).split('-').map(Number), d = new Date(y, m - 1 + k, 1);
            const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            if (ym > kst().slice(0, 7)) return;
            st.calYm = ym; ym === kst().slice(0, 7) ? reload() : loadCal(ym);
        }
        // 업로드 지정시간이 끝났는지 (오늘 날짜 기준 마감 시각 + 1분 지남)
        function pastEnd(iso) {
            if (!st.win || !st.win.end) return false;
            const now = kstTime(new Date());
            return now.slice(0, 10) === iso && now.slice(11, 16) > st.win.end;
        }
        function renderCal(ym, today, dispatch, upDates, excs) {
            const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate(), first = new Date(y, m - 1, 1).getDay();
            const cnt = [...upDates].filter(d => d.slice(0, 7) === ym).length;
            $('calt').textContent = o.readonly ? `${ym === today.slice(0, 7) ? '' : y !== +today.slice(0, 4) ? y + '년 ' : ''}${m}월 사진 · ${cnt}일` : `${m}월 사진`;
            if (o.readonly) $('calnext').setAttribute('aria-disabled', ym >= today.slice(0, 7) ? 'true' : 'false');
            let h = ['일', '월', '화', '수', '목', '금', '토'].map((w, i) => `<span class="drv-sf-wd${i === 0 ? ' is-sun' : ''}">${w}</span>`).join('');
            for (let i = 0; i < first; i++) h += '<span></span>';
            for (let d = 1; d <= last; d++) {
                const iso = `${ym}-${String(d).padStart(2, '0')}`, sun = new Date(y, m - 1, d).getDay() === 0;
                const disp = dispatch.has(iso), up = upDates.has(iso);
                const out = excs.some(e => e.kind === 'exclude' && hit(e, iso)), ex = excs.some(e => e.kind === 'days' && hit(e, iso));
                let mark = '', cls = '';
                if (up) { mark = '<b class="o">○</b>'; cls = 'is-up'; }
                else if (iso <= today && disp && out) { mark = '<em>제외</em>'; cls = 'is-out'; }
                else if (iso <= today && disp && ex) { mark = '<em>예외</em>'; cls = 'is-exc'; }
                else if ((iso < today || (iso === today && pastEnd(iso))) && disp) { mark = '<b class="x">✕</b>'; cls = 'is-miss'; }
                else if (iso === today && disp) { mark = '<em class="t">오늘</em>'; }
                h += `<span data-d="${iso}" class="drv-sf-day ${cls}${iso === today ? ' is-today' : ''}${!disp && !up ? ' is-off' : ''}"><i class="${sun ? 'is-sun' : ''}">${d}</i>${mark}</span>`;
            }
            $('cal').innerHTML = h;
        }
        // ---- 달력 날짜 → 그날 올린 사진 (사무실에서 되돌린 날도 표시 · 사유와 빨간 표시 함께) ----
        function dayPhotos(iso) {
            const c = st.cal || { ups: [], dels: [] };
            const up = c.ups.find(r => r.upload_date === iso && Array.isArray(r.photo_urls) && r.photo_urls.length);
            if (up) return { urls: up.photo_urls, marks: null, del: null };
            const del = [...c.dels].filter(r => r.upload_date === iso && Array.isArray(r.photo_urls) && r.photo_urls.length).sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)))[0];
            return del ? { urls: del.photo_urls, marks: del.marks, del } : null;
        }
        function openViewer(iso, p) {
            const n = p.urls.length; let i = 0;
            const v = document.createElement('div'); v.className = 'drv-sf-vw'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true');
            v.innerHTML = `<div class="drv-sf-vw-top"><div><p class="drv-sf-vw-t">${esc(mdK(iso))} 사진</p>${p.del ? '<p class="drv-sf-vw-s">사무실에서 미업로드로 처리했어요</p>' : ''}</div><button type="button" class="drv-sf-vw-x" aria-label="닫기">×</button></div>
                <div class="drv-sf-vw-stage"><img alt="${esc(mdK(iso))} 사진"></div>
                ${p.del && p.del.reason ? `<div class="drv-sf-vw-r">${esc(p.del.reason)}</div>` : ''}
                <div class="drv-sf-vw-bot"><div class="drv-sf-dots"></div><span class="drv-sf-vw-n"></span></div>`;
            document.body.appendChild(v);
            const img = v.querySelector('img'), srcs = p.urls.slice(), zm = zoomable(v.querySelector('.drv-sf-vw-stage'), img);
            const show = () => {
                zm.reset(); img.src = srcs[i]; v.querySelector('.drv-sf-vw-n').textContent = n > 1 ? `${i + 1} / ${n}` : '';
                v.querySelector('.drv-sf-dots').innerHTML = n > 1 ? srcs.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('') : '';
            };
            const go = k => { const j = Math.max(0, Math.min(n - 1, i + k)); if (j !== i) { i = j; show(); } };
            const key = e => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'Escape') close(); };
            const close = () => { document.removeEventListener('keydown', key); v.remove(); };
            v.querySelector('.drv-sf-vw-x').addEventListener('click', close);
            swipe(v.querySelector('.drv-sf-vw-stage'), go, zm.zoomed);
            document.addEventListener('keydown', key);
            show();
            if (p.marks) p.urls.forEach((u, k) => markedSrc(u, p.marks[k]).then(src => { srcs[k] = src; if (k === i) img.src = src; }));
        }
        $('cal').addEventListener('click', e => {
            const d = e.target.closest('[data-d]'); if (!d) return;
            const p = dayPhotos(d.dataset.d);
            if (p) openViewer(d.dataset.d, p); else o.toast('업로드된 사진이 없어요');
        });
        // ---- 다음 날 처음 열 때 : 사무실에서 되돌린 사진 · 사유 안내 (한 번만 · 여러 건이면 차례로) ----
        async function revertNotice() {
            if (o.readonly) return;
            let list = [];
            try {
                const r = await o.sb.from(CFG.DEL_TABLE).select('id, upload_date, photo_urls, reason, marks, deleted_at, driver_seen_at').eq('driver_name', me.name).is('driver_seen_at', null).order('upload_date', { ascending: true });
                const today = kst();
                list = (r.data || []).filter(x => !x.driver_seen_at && (o.revertNow || kst(new Date(x.deleted_at)) < today));   // 알림을 눌러 들어오면 당일 처리분도 바로
            } catch (e) { return; }
            const next = async () => {
                const d = list.shift(); if (!d) return;
                while (document.querySelector('.drv-nt-layer.is-open, .drv-sf-vw')) await new Promise(r => setTimeout(r, 500));   // 공지 팝업이 먼저 닫힐 때까지
                const urls = Array.isArray(d.photo_urls) ? d.photo_urls : [], n = urls.length; let i = 0;
                const m = document.createElement('div'); m.className = 'drv-sf-rp'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
                m.innerHTML = `<section class="drv-sf-rp-box">
                    <div class="drv-sf-rp-head"><span class="drv-sf-rp-ico" aria-hidden="true">!</span><div><p class="drv-sf-rp-k">사무실 확인 결과</p><h3>${esc(mdK(d.upload_date))} 사진이<br>미업로드로 처리됐어요</h3></div></div>
                    ${n ? `<div class="drv-sf-rp-ph"><img alt="사무실이 표시한 사진"><span class="drv-sf-rp-n"></span></div><div class="drv-sf-dots dark"></div>` : ''}
                    ${d.reason ? `<p class="drv-sf-rp-l">사무실에서 남긴 사유</p><div class="drv-sf-rp-r">${esc(d.reason)}</div>` : ''}
                    <p class="drv-sf-rp-t">처리 ${esc(tmK(d.deleted_at))}</p>
                    <button type="button" class="drv-btn is-blue is-full drv-press drv-sf-rp-ok">확인했어요</button></section>`;
                document.body.appendChild(m);
                const img = m.querySelector('img'), srcs = urls.slice();
                const show = () => { if (!img) return; img.src = srcs[i]; m.querySelector('.drv-sf-rp-n').textContent = n > 1 ? `${i + 1} / ${n}` : ''; m.querySelector('.drv-sf-dots').innerHTML = n > 1 ? srcs.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('') : ''; };
                const go = k => { const j = Math.max(0, Math.min(n - 1, i + k)); if (j !== i) { i = j; show(); } };
                const key = e => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
                document.addEventListener('keydown', key);
                if (img) { swipe(m.querySelector('.drv-sf-rp-ph'), go); show(); urls.forEach((u, k) => markedSrc(u, (d.marks || [])[k]).then(src => { srcs[k] = src; if (k === i) img.src = src; })); }
                m.querySelector('.drv-sf-rp-ok').addEventListener('click', async () => {
                    document.removeEventListener('keydown', key); m.remove();
                    try { await o.sb.rpc('safety_revert_seen', { p_id: d.id, p_driver: me.name }); } catch (e) {}
                    next();
                });
            };
            next();
        }
        async function upload() {
            if (!canPick() || !st.picks.length) { log('up_blocked', { state: st.state, n: st.picks.length, busy: st.busy || undefined }); return; }
            log('up_click', { n: st.picks.length });
            if (o.beforeUpload && !(await o.beforeUpload())) { log('up_ver_reload'); return; }          // 새 버전이 있으면 화면을 새로 열고 멈춤 (옛 코드로 올리지 않게)
            st.busy = true; renderPicks();
            const n = st.picks.length, urls = [], ym = kst().slice(0, 7);
            try {
                o.showHUD('확인하는 중');
                const pre = await o.sb.rpc('safety_precheck', { p_driver: me.name, p_shas: st.picks.map(p => p.sha) });
                if (pre.error) throw pre.error;
                if (!pre.data || !pre.data.ok) throw new Error((pre.data && pre.data.code) || 'ERR');
                // 저장소 경로에는 한글을 쓸 수 없어서(400 Invalid key) 이름을 영문·숫자(UTF-8 16진수)로 바꿔 폴더 이름으로 씀
                const safe = [...new TextEncoder().encode(String(me.name || '').trim())].map(x => x.toString(16).padStart(2, '0')).join('') || 'driver';
                for (let i = 0; i < n; i++) {
                    const p = st.picks[i];
                    o.showHUD(`사진 올리는 중 (${i + 1} / ${n})`);
                    const label = `촬영 ${p.taken.slice(0, 10).replace(/-/g, '.')} ${p.taken.slice(11, 16)} · ${me.carFull || ''} · ${me.name || ''}`;
                    const blob = await stampAndShrink(p.img, label);
                    const path = `${ym}/${safe}/${Date.now()}_${i + 1}.jpg`;
                    const { error } = await o.sb.storage.from(CFG.BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
                    if (error) throw error;
                    // 사무실 목록 · 넘겨 보기용 가벼운 미리보기 (실패해도 업로드는 그대로 · 사무실에서 나중에 만듦)
                    try { const pv = await previewOf(blob); if (pv) await o.sb.storage.from(CFG.BUCKET).upload(path.replace(/\.jpg$/, '_p.jpg'), pv, { contentType: 'image/jpeg', upsert: false }); } catch (e) { }
                    urls.push(o.sb.storage.from(CFG.BUCKET).getPublicUrl(path).data.publicUrl);
                }
                o.showHUD('저장하는 중');
                const meta = st.picks.map(p => ({ sha: p.sha, dhash: p.dhash, taken_at: p.taken, nofx: p.nofx || undefined }));
                const { error } = await o.sb.rpc('safety_submit_upload', { p_driver: me.name, p_vehicle: me.carFull || '', p_urls: urls, p_meta: meta });
                if (error) throw error;
                st.picks.forEach(p => URL.revokeObjectURL(p.url)); st.picks = [];
                log('up_ok', { n });
                o.toast(`사진 ${n}장을 올렸어요`, 'green');
            } catch (e) {
                console.error('[안전관리] 업로드 실패', e);
                const code = errCode(e);
                log('up_fail', { code: code || undefined, done: urls.length, n, msg: String((e && (e.message || e.error)) || e).slice(0, 160) });
                o.toast(ERR[code] || '올리지 못했어요. 잠시 뒤 다시 시도해 주세요');
                if (code === 'EXACT_DUP') { st.picks.forEach(p => URL.revokeObjectURL(p.url)); st.picks = []; }
            } finally { st.busy = false; o.hideHUD(); await reload(); }
        }
        $('cam').addEventListener('click', () => { if (canPick() && st.picks.length < CFG.MAX_PHOTOS) { log('cam_tap', { n: st.picks.length }); $('cam-in').click(); } else log('cam_blocked', { state: st.state, n: st.picks.length }); });
        $('cam-in').addEventListener('change', async e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) { log('pick_none'); return; } await addFile(f); });
        $('thumbs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; const p = st.picks.splice(+b.dataset.rm, 1)[0]; if (p) URL.revokeObjectURL(p.url); log('pick_remove', { n: st.picks.length }); renderPicks(); });
        const onHide = () => { if (document.visibilityState === 'hidden' && st.picks.length && !st.busy) log('leave_with_picks', { n: st.picks.length }); };   // 사진을 넣어 두고 올리지 않은 채 화면을 떠남
        document.addEventListener('visibilitychange', onHide);
        $('up').addEventListener('click', upload);
        if (o.readonly) { $('calprev').addEventListener('click', () => moveCal(-1)); $('calnext').addEventListener('click', () => moveCal(1)); }
        renderPicks(); reload(); setTimeout(revertNotice, 900);
        // 화면을 켜 둔 채 업로드 마감 시각이 지나면 달력을 다시 그림 (오늘 칸 ✕)
        st.endFlag = pastEnd(kst());
        const tick = setInterval(() => { const f = pastEnd(kst()); if (f !== st.endFlag) { st.endFlag = f; if (!st.busy) reload(); } }, 30000);
        return { reload, destroy() { clearInterval(tick); document.removeEventListener('visibilitychange', onHide); st.picks.forEach(p => URL.revokeObjectURL(p.url)); root.innerHTML = ''; } };
    }

    window.DrvSafety = { CONFIG: CFG, mount, calc, kst, readExifDate, dhash, sha256, drawMarks, markedSrc, zoomable, swipe };
})();
