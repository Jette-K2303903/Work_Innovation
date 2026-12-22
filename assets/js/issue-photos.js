    // ==========================================
    // 특이사항 사진 (특이사항 기록관리 표)
    //  - 사진이 있는 건 : 상세내용 칸 오른쪽 위에 파란 삼각형 (엑셀 메모 표시처럼) · 누르면 사진 보기
    //  - 표 안에서는 브라우저 우클릭 메뉴 대신 우리 메뉴 : 사진 보기 / 사진 등록 / 사진 수정
    //  - 현장 건(업로드 내역에서 넘어온 행) : 보기만 (지우기는 업로드 내역에서)
    //  - 사무실 건(표에 직접 쓴 행) : Ctrl+V 로 붙여 넣어 등록 · 수정 (파일 고르기 창은 쓰지 않음 : 사내 보안 프로그램)
    //  - 저장 : 원본 + 작은 사진('이름_t.jpg') · 보기 창은 작은 사진을 먼저 보여 주고 원본으로 바꿈
    //  - 저장 위치 : 현장 = incident_records.photos (incident-photos) · 사무실 = issue_sheet_photos (issue-photos, 때때 사진과 같은 곳)
    //  - 지우기 : issue_sheet_photos.row_id 를 비워 그 행에서 떼어 냄 (저장소 파일은 남음)
    // ==========================================
    const PH_MAX = 5;                                  // 한 건에 사진 최대 장수
    const PH_THUMB = 360;                              // 작은 사진 긴 변(px)
    const PH_BUCKET = 'issue-photos';
    const phSt = { field: new Map(), office: new Map(), linked: new Set(), seq: 0, t: 0, ed: null, menu: null };

    const phThumbPath = (p) => String(p || '').replace(/\.[a-z0-9]+$/i, '') + '_t.jpg';
    const phPub = (path) => path ? supabaseClient.storage.from(INCIDENT_BUCKET).getPublicUrl(path).data.publicUrl : '';
    function phFieldList(photos) {                     // 현장 사진 목록 → { src: 원본, pv: 작은 사진 }
      return (Array.isArray(photos) ? photos : []).filter(Boolean).map(ph => {
        if (typeof ph === 'string') return { src: ph, pv: '' };
        return { src: ph.url || phPub(ph.path), pv: ph.thumb_url || phPub(ph.thumb_path) };
      }).filter(x => x.src);
    }
    // 1000행씩 끝까지 받기
    async function phFetchAll(make) {
      const out = [];
      for (let from = 0; from < 50000; from += 1000) {
        const { data, error } = await make().range(from, from + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out;
    }
    // 어느 행에 사진이 있는지 (현장 · 사무실) 한 번에 불러오기
    async function isPhLoad() {
      if (!supabaseClient) return;
      const seq = ++phSt.seq;
      let inc = null, off = null;
      try { inc = await phFetchAll(() => supabaseClient.from(INCIDENT_TABLE).select('issue_row_id,photos').not('issue_row_id', 'is', null).order('created_at')); } catch (e) { console.warn('현장 사진 목록을 불러오지 못함', e); }
      try { off = await phFetchAll(() => supabaseClient.from('issue_sheet_photos').select('id,row_id,storage_path,created_at').not('row_id', 'is', null).order('id')); } catch (e) { console.warn('사무실 사진 목록을 불러오지 못함', e); }
      if (seq !== phSt.seq) return;
      if (inc) {
        phSt.field = new Map(); phSt.linked = new Set();
        inc.forEach(x => {
          phSt.linked.add(x.issue_row_id);
          const a = phFieldList(x.photos); if (!a.length) return;
          phSt.field.set(x.issue_row_id, (phSt.field.get(x.issue_row_id) || []).concat(a));
        });
      }
      if (off) {
        phSt.office = new Map();
        off.forEach(x => { const a = phSt.office.get(x.row_id) || []; a.push({ id: x.id, path: x.storage_path }); phSt.office.set(x.row_id, a); });
      }
      if (typeof isCanPaint === 'function' && isCanPaint()) isRenderBody();
    }
    function isPhLoadSoon(ms) { clearTimeout(phSt.t); phSt.t = setTimeout(isPhLoad, ms == null ? 300 : ms); }

    // 행의 사진 정보 : field(현장 사진) · office(사무실 사진) · isField(현장 건) · canEdit(사무실 건이라 등록/수정 가능)
    function isPhInfo(r) {
      if (!r) return { field: [], office: [], n: 0, isField: false, canEdit: false, unsaved: true };
      if (r._pend) { const f = phFieldList(r._inc && r._inc.photos); return { field: f, office: [], n: f.length, isField: true, canEdit: false }; }
      if (!(r.id > 0) || r._new) return { field: [], office: [], n: 0, isField: false, canEdit: false, unsaved: true };
      const field = phSt.field.get(r.id) || [], office = phSt.office.get(r.id) || [];
      const isField = phSt.linked.has(r.id);
      return { field, office, n: field.length + office.length, isField, canEdit: !isField };
    }
    // 상세내용 칸에 붙는 파란 삼각형 (표를 그릴 때 부름)
    function isPhTri(r) {
      const n = isPhInfo(r).n; if (!n) return '';
      return `<span class="is-ph-tri" data-ph-tri="${r.id}" title="사진 ${n}장 · 눌러서 보기"></span>`;
    }
    const isPhRow = (id) => (typeof isFindRow === 'function' ? isFindRow(id) : null);
    const phKstDate = (ts) => { const t = Date.parse(ts || ''); return isNaN(t) ? '' : new Date(t + 9 * 3600e3).toISOString().slice(0, 10); };
    // 사진 아래 3줄 : 매장코드, 매장명 / 제품코드, 제품명 / 특이사항 등록일자
    function phLines(r) {
      const j = (a, b) => [a, b].map(v => String(v || '').trim()).filter(Boolean).join(', ') || '-';
      const reg = r._pend ? (r._inc && r._inc.created_at) : r.created_at;
      return [j(r.store_code, r.store_name), j(r.product_code, r.product_name), `등록일자 ${phKstDate(reg) || '-'}`];
    }
    // 사무실 사진 주소 (비공개 저장소 → 1시간짜리 주소)
    async function phSign(paths) {
      const map = new Map(); if (!paths.length) return map;
      try {
        const { data } = await supabaseClient.storage.from(PH_BUCKET).createSignedUrls(paths, 3600);
        (data || []).forEach(x => { if (x && x.signedUrl && !x.error) map.set(x.path, x.signedUrl); });
      } catch (e) { console.warn('사진 주소를 만들지 못함', e); }
      return map;
    }
    async function phOfficeList(office) {              // 사무실 사진 → { src, pv, id, path }
      if (!office.length) return [];
      const m = await phSign(office.flatMap(x => [x.path, phThumbPath(x.path)]));
      return office.map(x => ({ id: x.id, path: x.path, src: m.get(x.path) || '', pv: m.get(phThumbPath(x.path)) || '' })).filter(x => x.src);
    }
    // 사진 보기 (안전관리 기사관리와 같은 확대 창 : 휠 확대 · 끌어서 이동 · ← → · ESC · X · 바깥 누르면 닫힘)
    async function isPhView(id, start) {
      const r = isPhRow(id), info = isPhInfo(r);
      if (!info.n) { showToastNotification('사진 보기', '이 건에는 사진이 없어요.', 'info'); return; }
      const list = info.field.concat(await phOfficeList(info.office));
      if (!list.length) { showToastNotification('사진 보기', '사진을 불러오지 못했어요. 잠시 뒤 다시 해 주세요.', 'warning'); return; }
      const pv = new Map(list.filter(x => x.pv).map(x => [x.src, x.pv]));
      const lines = phLines(r);
      openPhotoViewer(start || 0, list.map(x => x.src), null, { zoom: true, pv: (u) => pv.get(u) || u, lines: list.map(() => lines), outside: true });
    }

    // ---------- 우클릭 메뉴 ----------
    function phMenuClose() { if (phSt.menu) { phSt.menu.remove(); phSt.menu = null; } }
    function phMenuOpen(x, y, id) {
      phMenuClose();
      const r = isPhRow(id), info = isPhInfo(r), items = [];
      if (info.n) items.push(['view', 'ph-image', `사진 보기 (${info.n}장)`]);
      if (info.canEdit && !(r && isLocked(r.id))) items.push(info.office.length ? ['edit', 'ph-pencil-simple', '사진 수정'] : ['add', 'ph-plus', '사진 등록']);
      if (!items.length) items.push(['', 'ph-info', info.unsaved ? '저장한 뒤 사진을 등록할 수 있어요' : r && isLocked(r.id) ? '삭제 대기 중인 건이에요' : '사진 없음 (현장 건)']);
      const m = document.createElement('div');
      m.id = 'phMenu'; m.className = 'ph-menu'; m.setAttribute('role', 'menu');
      m.innerHTML = items.map(([act, ic, t]) => `<button type="button" role="menuitem" ${act ? `data-ph-act="${act}"` : 'disabled'}><i class="ph-bold ${ic}"></i><span>${svEsc(t)}</span></button>`).join('');
      document.body.appendChild(m);
      const w = m.offsetWidth, h = m.offsetHeight;
      m.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + 'px';
      m.style.top = Math.max(4, Math.min(y, innerHeight - h - 4)) + 'px';
      m.addEventListener('mousedown', (e) => e.stopPropagation());
      m.addEventListener('contextmenu', (e) => e.preventDefault());
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-ph-act]'); if (!b) return;
        phMenuClose();
        if (b.dataset.phAct === 'view') isPhView(id);
        else phEditOpen(id);
      });
      phSt.menu = m;
      const f = m.querySelector('button:not([disabled])'); if (f) f.focus();
    }
    document.addEventListener('mousedown', (e) => { if (phSt.menu && !phSt.menu.contains(e.target)) phMenuClose(); }, true);
    window.addEventListener('blur', phMenuClose);
    window.addEventListener('resize', phMenuClose);
    document.addEventListener('scroll', phMenuClose, { passive: true, capture: true });

    // 표 안 : 브라우저 우클릭 메뉴(뒤로 · 새로고침 · 인쇄 …)를 막고 우리 메뉴를 띄움 (Shift+우클릭 포함, 크롬 · 엣지)
    isEl('isWrap').addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const td = e.target.closest('#isBody td[data-col]'), tr = td && td.parentElement;
      if (!tr || !tr.dataset.id) { phMenuClose(); return; }
      phMenuOpen(e.clientX, e.clientY, +tr.dataset.id);
    });
    // 삼각형 누르기 → 사진 보기 · 오른쪽 버튼 → 칸만 고름 (편집 · 현장 접수 창은 열지 않음)
    isEl('isBody').addEventListener('mousedown', (e) => {
      const tri = e.target.closest('[data-ph-tri]');
      if (tri && e.button === 0) { e.preventDefault(); e.stopPropagation(); isPhView(+tri.dataset.phTri); return; }
      if (e.button !== 2) return;
      e.stopPropagation();
      const td = e.target.closest('td[data-col]'), tr = td && td.parentElement;
      if (!tr || !tr.dataset.id || tr.classList.contains('is-pend')) return;
      const id = +tr.dataset.id;
      if (isPendId(id)) return;
      if (isState.edit) isCommit(isState.edit.el.value, null);
      if (isState.msel.size) { isState.msel.clear(); isState.mAnchor = null; }
      isSelect(id, td.dataset.col, { noScroll: true });
    }, true);

    // ---------- 사진 등록 · 수정 (사무실 건) ----------
    const isPhModalOpen = () => !!phSt.ed || !!phSt.menu || (typeof photoViewerModal !== 'undefined' && photoViewerModal && photoViewerModal.classList.contains('opacity-100'));
    function phEdBox() {
      let m = isEl('phEditModal'); if (m) return m;
      m = document.createElement('div');
      m.id = 'phEditModal'; m.className = 'ph-ed-wrap'; m.style.display = 'none';
      m.innerHTML = `<div class="ph-ed" role="dialog" aria-modal="true" aria-labelledby="phEdTitle">
        <div class="ph-ed-hd"><div class="min-w-0 flex-1"><h3 id="phEdTitle" class="text-[16px] font-bold text-gray-900">사진 등록</h3><p id="phEdSub" class="text-[12px] text-gray-500 truncate"></p></div><button type="button" data-ph-close class="w-8 h-8 rounded-full bg-gray-100 text-gray-600 flex-none" title="닫기 (ESC)"><i class="ph-bold ph-x"></i></button></div>
        <div id="phEdGrid" class="ph-ed-grid"></div>
        <div id="phEdPaste" class="ph-ed-paste" tabindex="0"><i class="ph-bold ph-clipboard-text text-[22px]"></i><div><b>사진을 복사한 뒤 Ctrl+V</b> 로 붙여 넣어 주세요.</div><div id="phEdCount" class="text-[12px] text-gray-500"></div></div>
        <div id="phEdWarn" class="ph-ed-warn" style="display:none"></div>
        <div class="ph-ed-ft"><button type="button" data-ph-close class="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[14px] font-bold">취소</button><button type="button" id="phEdSave" class="px-5 py-2.5 rounded-xl bg-[#007AFF] text-white text-[14px] font-bold">저장</button></div>
      </div>`;
      document.body.appendChild(m);
      m.addEventListener('mousedown', (e) => { if (e.target === m) m._down = true; else m._down = false; });
      m.addEventListener('click', (e) => {
        if (e.target === m && m._down) { phEditClose(); return; }
        if (e.target.closest('[data-ph-close]')) { phEditClose(); return; }
        const del = e.target.closest('[data-ph-del]'); if (del) { phEdToggle(del.dataset.phDel); return; }
        const tile = e.target.closest('[data-ph-tile]'); if (tile) { phEdPreview(tile.dataset.phTile); return; }
        if (e.target.closest('#phEdSave')) { phEditSave(); return; }
        if (e.target.closest('#phEdPaste')) isEl('phEdPaste').focus();
      });
      m.addEventListener('contextmenu', (e) => e.preventDefault());
      m.addEventListener('error', (e) => { const im = e.target; if (im && im.dataset && im.dataset.phO && im.getAttribute('src') !== im.dataset.phO) im.src = im.dataset.phO; }, true);   // 작은 사진이 없으면 원본
      return m;
    }
    async function phEditOpen(id) {
      if (isNeedUser()) return;
      const r = isPhRow(id), info = isPhInfo(r);
      if (!r || !info.canEdit) { showToastNotification('사진', info.isField ? '현장에서 올린 건은 여기서 사진을 바꿀 수 없어요. 업로드 내역에서 관리해 주세요.' : '저장한 뒤 사진을 등록할 수 있어요.', 'info'); return; }
      if (isLocked(r.id)) { isLockToast(); return; }
      const m = phEdBox();
      phSt.ed = { id: r.id, row: r, keep: [], add: [], del: new Set(), confirm: false, busy: false, loading: true };
      isEl('phEdTitle').textContent = info.office.length ? '사진 수정' : '사진 등록';
      isEl('phEdSub').textContent = phLines(r).join(' · ');
      m.style.display = 'flex';
      phEdWarn('');
      phEdRender();
      setTimeout(() => { const p = isEl('phEdPaste'); if (p) p.focus(); }, 50);
      const keep = await phOfficeList(info.office);
      if (!phSt.ed || phSt.ed.id !== r.id) return;
      phSt.ed.keep = keep.map(x => ({ ...x, key: 'k' + x.id }));
      phSt.ed.loading = false;
      phEdRender();
    }
    function phEditClose(force) {
      const ed = phSt.ed; if (!ed) return;
      if (ed.busy) return;
      if (!force && (ed.add.length || ed.del.size) && !ed.leave) {
        ed.leave = true; phEdWarn('저장하지 않은 변경이 있어요. 한 번 더 닫기를 누르면 버리고 닫아요.'); return;
      }
      ed.add.forEach(x => URL.revokeObjectURL(x.src));
      phSt.ed = null;
      const m = isEl('phEditModal'); if (m) m.style.display = 'none';
    }
    const phEdCnt = (ed) => ed.keep.filter(x => !ed.del.has(x.key)).length + ed.add.length;
    function phEdWarn(t, danger) {
      const w = isEl('phEdWarn'); if (!w) return;
      w.style.display = t ? 'block' : 'none'; w.textContent = t || ''; w.classList.toggle('danger', !!danger);
    }
    function phEdRender() {
      const ed = phSt.ed; if (!ed) return;
      const tile = (x, isNew) => `<div class="ph-ed-tile ${ed.del.has(x.key) ? 'is-del' : ''}" data-ph-tile="${x.key}" title="눌러서 크게 보기">
          <img src="${svEsc(x.pv || x.src)}" data-ph-o="${svEsc(x.src)}" alt="">
          ${isNew ? '<span class="ph-ed-new">새 사진</span>' : ''}
          ${ed.del.has(x.key) ? '<span class="ph-ed-delmark">지울 사진</span>' : ''}
          <button type="button" data-ph-del="${x.key}" title="${ed.del.has(x.key) ? '되돌리기' : isNew ? '빼기' : '지우기'}"><i class="ph-bold ${ed.del.has(x.key) ? 'ph-arrow-counter-clockwise' : 'ph-x'}"></i></button>
        </div>`;
      const g = isEl('phEdGrid');
      g.innerHTML = ed.loading ? '<div class="text-[13px] text-gray-400 py-4">사진 불러오는 중…</div>'
        : (ed.keep.map(x => tile(x, false)).concat(ed.add.map(x => tile(x, true))).join('') || '<div class="text-[13px] text-gray-400 py-4">아직 사진이 없어요.</div>');
      const n = phEdCnt(ed);
      isEl('phEdCount').textContent = `지금 ${n} / ${PH_MAX}장${n >= PH_MAX ? ' · 더 넣으려면 먼저 하나를 지워 주세요' : ''}`;
      isEl('phEdPaste').classList.toggle('full', n >= PH_MAX);
      const s = isEl('phEdSave');
      s.textContent = ed.confirm ? `사진 ${ed.del.size}장 지우고 저장` : '저장';
      s.classList.toggle('danger', !!ed.confirm);
      s.disabled = ed.busy || ed.loading;
    }
    function phEdToggle(key) {
      const ed = phSt.ed; if (!ed || ed.busy) return;
      ed.leave = false; ed.confirm = false; phEdWarn('');
      const ai = ed.add.findIndex(x => x.key === key);
      if (ai >= 0) { URL.revokeObjectURL(ed.add[ai].src); ed.add.splice(ai, 1); }
      else if (ed.del.has(key)) {
        if (phEdCnt(ed) >= PH_MAX) { phEdWarn(`한 건에 사진은 ${PH_MAX}장까지예요. 새 사진을 하나 빼면 되돌릴 수 있어요.`); return; }
        ed.del.delete(key);
      } else ed.del.add(key);
      phEdRender();
    }
    function phEdPreview(key) {
      const ed = phSt.ed; if (!ed) return;
      const all = ed.keep.concat(ed.add), i = all.findIndex(x => x.key === key); if (i < 0) return;
      const pv = new Map(all.filter(x => x.pv).map(x => [x.src, x.pv]));
      openPhotoViewer(i, all.map(x => x.src), null, { zoom: true, pv: (u) => pv.get(u) || u, lines: all.map(() => phLines(ed.row)), outside: true });
    }
    // Ctrl+V : 창이 열려 있으면 표의 붙여넣기(칸 내용)보다 먼저 받음
    window.addEventListener('paste', (e) => {
      const ed = phSt.ed; if (!ed) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (ed.busy || ed.loading) return;
      const dt = e.clipboardData, files = [];
      if (dt) {
        [...(dt.items || [])].forEach(it => { if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) files.push(f); } });
        if (!files.length) [...(dt.files || [])].forEach(f => { if (/^image\//.test(f.type)) files.push(f); });
      }
      if (!files.length) { phEdWarn('클립보드에 사진이 없어요. 사진을 복사(사진 위에서 우클릭 → 이미지 복사, 또는 캡처)한 뒤 다시 Ctrl+V 해 주세요.'); return; }
      ed.leave = false; ed.confirm = false; phEdWarn('');
      let skip = 0;
      files.forEach(f => {
        if (phEdCnt(ed) >= PH_MAX) { skip++; return; }
        ed.add.push({ key: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), blob: f, src: URL.createObjectURL(f), pv: '' });
      });
      if (skip) phEdWarn(`한 건에 사진은 ${PH_MAX}장까지예요. ${skip}장은 넣지 않았어요.`);
      phEdRender();
    }, true);
    // ESC : 창 닫기 (크게 보기 창이 위에 있으면 그것부터) · 창이 열린 동안 표 단축키는 쉬게 함
    window.addEventListener('keydown', (e) => {
      if (phSt.menu && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); phMenuClose(); return; }
      if (!phSt.ed) return;
      if (photoViewerModal && photoViewerModal.classList.contains('opacity-100')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); phEditClose(); }
    }, true);

    // 작은 사진 만들기 (긴 변 360px, JPEG)
    async function phMakeThumb(blob) {
      const bm = await createImageBitmap(blob);
      const k = Math.min(1, PH_THUMB / Math.max(bm.width, bm.height));
      const w = Math.max(1, Math.round(bm.width * k)), h = Math.max(1, Math.round(bm.height * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bm, 0, 0, w, h);
      if (bm.close) bm.close();
      return await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.8));
    }
    async function phUploadOne(rowId, blob) {
      const d = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
      const type = /^image\/(png|jpeg|webp|gif)$/.test(blob.type) ? blob.type : 'image/png';
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[type];
      const path = `row/${d}/${rowId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
      const up = await supabaseClient.storage.from(PH_BUCKET).upload(path, blob, { contentType: type, upsert: false });
      if (up.error) throw up.error;
      try { const t = await phMakeThumb(blob); if (t) await supabaseClient.storage.from(PH_BUCKET).upload(phThumbPath(path), t, { contentType: 'image/jpeg', upsert: false }); }
      catch (e) { console.warn('작은 사진을 만들지 못함 (원본만 저장)', e); }
      const { error } = await supabaseClient.from('issue_sheet_photos').insert({ row_id: rowId, tab: 'row', storage_path: path, mime: type, size_bytes: blob.size || null, created_by: isState.me });
      if (error) throw error;
    }
    async function phEditSave() {
      const ed = phSt.ed; if (!ed || ed.busy || ed.loading) return;
      if (!ed.add.length && !ed.del.size) { phEditClose(true); return; }
      if (isNeedUser()) return;
      if (ed.del.size && !ed.confirm) { ed.confirm = true; phEdWarn(`사진 ${ed.del.size}장을 이 건에서 지워요. 맞으면 아래 빨간 버튼을 눌러 주세요.`, true); phEdRender(); return; }
      ed.busy = true; phEdRender();
      const before = ed.keep.length;
      let done = 0, fail = 0, gone = 0;
      showBusy('사진 저장 중...');
      try {
        for (const x of ed.keep.filter(k => ed.del.has(k.key))) {
          const { error } = await supabaseClient.from('issue_sheet_photos').update({ row_id: null }).eq('id', x.id).eq('row_id', ed.id);
          if (error) fail++; else gone++;
        }
        for (const x of ed.add) { try { await phUploadOne(ed.id, x.blob); done++; } catch (e) { console.warn('사진 저장 실패', e); fail++; } }
      } finally { hideBusy(); ed.busy = false; }
      const after = before - gone + done;
      if (gone || done) {
        try { isLog([{ action: '수정', row_id: ed.id, field_key: 'photo', field: '사진', old_value: `${before}장`, new_value: `${after}장`, row_label: isRowLabel(ed.row) }]); } catch (e) {}
        isBroadcast('ph', {});
      }
      await isPhLoad();
      if (fail) {
        showToastNotification('사진 저장', `${done + gone}건은 저장했고 ${fail}건은 못 했어요.`, 'warning');
        ed.add.forEach(x => URL.revokeObjectURL(x.src)); ed.add = []; ed.del.clear();
        await phEditOpen(ed.id);
        phEdWarn(`사진 ${fail}건을 저장하지 못했어요. 지금 보이는 것이 저장된 사진이에요. 잠시 뒤 다시 해 주세요.`, true);
        return;
      }
      showToastNotification('사진 저장', after ? `사진 ${after}장이 붙어 있어요.` : '사진을 모두 지웠어요.', 'success');
      phEditClose(true);
    }
