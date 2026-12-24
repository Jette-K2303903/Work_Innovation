// 특이사항 관리 > 실시간 협업 시트 (탭 · 출고 · 인수인계 · 다운로드 양식 · 매크로 · 필터 · 실시간 · 데이터 업로드) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음. 불러오기 표시를 거는 6줄은 원래 실행 순서를 지키려고 index.html 에 남김)
    // ==========================================
    // [특이사항 관리 뷰 (사무실 전용)] - 추후 기능 추가
    // ==========================================
    function showSpecialNotesView() {
      if (!(typeof navCanAny === 'function' ? navCanAny('menu-special-notes') : (isLoggedIn && currentRole === 'office'))) {
        showToastNotification('접근 제한', '사무실 담당자 로그인 후 이용할 수 있습니다.', 'warning');
        return;
      }
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      palletViewArea.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      document.getElementById('specialNotesViewArea').classList.remove('hidden');
      headerPageTitle.textContent = '매장정보 관리';
    }

    // ==========================================
    // [특이사항 관리] 실시간 협업 시트
    //  - 데이터 : Supabase issue_sheet_rows (누적 관리)
    //  - 실시간 : Realtime presence(접속자 아바타·선택한 칸) + broadcast(마우스 커서·변경 즉시 반영) + DB 변경 구독
    //  - 사용자 : 연락처 > 사무실 연락처의 성명 중 선택해야 입력 가능
    // ==========================================
    const IS_TABLE = 'issue_sheet_rows';
    // 특이사항 양식 (이 순서 그대로 화면 · 엑셀 · 붙여넣기에 사용)
    //  - auto: 거래처코드/제품코드로 자동 채움 (직접 수정 불가 · 회색)
    const IS_COLS = [
      { k: 'delivery_date', h: '배송일', w: 92, type: 'date' },
      { k: 'main_center', h: '메인센터', w: 70, opt: true },
      { k: 'client_code', h: '고객사코드', w: 72, auto: true },
      { k: 'client_name', h: '고객사명', w: 82, auto: true },
      { k: 'store_code', h: '거래처코드', w: 74, lookup: 'store' },
      { k: 'store_name', h: '거래처명', w: 96, suggest: 'store' },
      { k: 'product_code', h: '제품코드', w: 74, lookup: 'product' },
      { k: 'product_name', h: '제품명', w: 118, suggest: 'product' },
      { k: 'temperature', h: '온도', w: 46, auto: true },
      { k: 'unit', h: '단위', w: 44, auto: true },
      { k: 'item_designation', h: '품목지정', w: 60, auto: true },
      { k: 'stock_type', h: '재고타입', w: 60, auto: true },
      { k: 'qty', h: '수량', w: 48 },
      { k: 'content', h: '내용', w: 90, opt: true },
      { k: 'detail', h: '상세내용', w: 240, ml: true },
      { k: 'subject', h: '주체', w: 56, opt: true },
      { k: 'fault', h: '귀책', w: 56, opt: true },
      { k: 'inbound', h: '입고', w: 56, opt: true, fixed: ['-', '입고'] },
      { k: 'data_reg', h: '자료등록', w: 64, opt: true, fixed: ['-', '등록'] }
    ];
    IS_COLS.forEach(c => { if (c.auto) c.ro = true; });
    const IS_EDIT = IS_COLS.filter(c => !c.ro).map(c => c.k);
    const IS_SAVE_KEYS = IS_COLS.map(c => c.k).concat(['text_colors']);   // text_colors : 칸별 글자색 {"detail":"red"} (JSON 문자열)
    const IS_COLOR_KEY = 'text_colors';
    function isColors(r) { try { const o = r && r[IS_COLOR_KEY] ? JSON.parse(r[IS_COLOR_KEY]) : {}; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
    // 칸 서식 : 'red'(예전 형식) 또는 { c:'red', b:1, r:[[시작, 끝, 'b'|'r'|'br'], ...] } (r = 드래그한 글자 구간)
    function isFmtGet(row, k) {
      const v = isColors(row)[k];
      if (!v) return { c: '', b: false, r: [] };
      if (v === 'red') return { c: 'red', b: false, r: [] };
      return { c: v.c === 'red' ? 'red' : '', b: !!v.b, a: v.a === 'c' ? 'c' : '', r: Array.isArray(v.r) ? v.r.filter(x => Array.isArray(x) && x[1] > x[0] && x[2]) : [] };
    }
    function isFmtPut(o, k, f) {
      const r = (f.r || []).filter(x => x[1] > x[0] && x[2]);
      if (!f.c && !f.b && !f.a && !r.length) { delete o[k]; return; }
      if (f.c === 'red' && !f.b && !f.a && !r.length) { o[k] = 'red'; return; }
      const v = {}; if (f.c) v.c = f.c; if (f.b) v.b = 1; if (f.a) v.a = f.a; if (r.length) v.r = r; o[k] = v;
    }
    const isFlagSet = (f, ch, on) => { let s = String(f || '').replace(ch, ''); if (on) s += ch; return s.split('').sort().join(''); };
    function isRunsToFlags(runs, len) { const a = new Array(len).fill(''); (runs || []).forEach(([s, e, f]) => { for (let i = Math.max(0, s); i < Math.min(len, e); i++) a[i] = f; }); return a; }
    function isFlagsToRuns(a) { const out = []; let s = 0; for (let i = 1; i <= a.length; i++) if (i === a.length || a[i] !== a[s]) { if (a[s]) out.push([s, i, a[s]]); s = i; } return out; }
    function isRebaseRuns(runs, oldT, newT) {               // 글자를 고쳐도 서식 구간이 같은 글자를 따라가도록
      oldT = String(oldT || ''); newT = String(newT || '');
      if (!runs || !runs.length || oldT === newT) return runs || [];
      let p = 0; while (p < oldT.length && p < newT.length && oldT[p] === newT[p]) p++;
      let q = 0; while (q < oldT.length - p && q < newT.length - p && oldT[oldT.length - 1 - q] === newT[newT.length - 1 - q]) q++;
      const a = isRunsToFlags(runs, oldT.length), ins = newT.length - p - q, fill = p > 0 ? a[p - 1] : '';
      return isFlagsToRuns(a.slice(0, p).concat(new Array(Math.max(0, ins)).fill(fill), a.slice(oldT.length - q)));
    }
    function isCellHtml(r, k, v) {
      const t = String(v ?? ''), f = isFmtGet(r, k);
      if (!f.r.length || !t) return svEsc(t);
      const a = isRunsToFlags(f.r, t.length); let h = '', s = 0;
      for (let i = 1; i <= t.length; i++) if (i === t.length || a[i] !== a[s]) {
        const seg = svEsc(t.slice(s, i)), fl = a[s];
        h += fl ? `<span class="${fl.includes('r') ? 'is-fr' : ''}${fl.includes('b') ? ' is-fb' : ''}">${seg}</span>` : seg;
        s = i;
      }
      return h;
    }
    const isCellColor = (r, k) => { const f = isFmtGet(r, k); return f.c === 'red' || f.r.some(x => String(x[2]).includes('r')) ? 'red' : 'black'; };
    const isFmtDesc = (v) => { if (!v) return '기본'; if (v === 'red') return '빨강'; const p = []; if (v.c === 'red') p.push('빨강'); if (v.b) p.push('굵게'); if (v.a === 'c') p.push('가운데'); if (v.r && v.r.length) p.push('일부 글자 서식'); return p.join('·') || '기본'; };
    const IS_NODATA = '데이터 없음';
    // 자동 칸이지만 코드를 찾지 못한('데이터 없음') 경우 직접 입력 가능한 칸
    const IS_NODATA_EDIT = { temperature: 'product', unit: 'product', item_designation: 'product', stock_type: 'product' };
    const isNoDataNow = (row, g) => !!row && ((g === 'store' ? row.store_name : row.product_name) === IS_NODATA || isState.miss.has(row.id + '|' + (g === 'store' ? 'store_code' : 'product_code')));
    async function isNoDataEditable(row, col) {
      const g = IS_NODATA_EDIT[col.k]; if (!g || !row) return false;
      const code = g === 'store' ? row.store_code : row.product_code;
      if (!code) return false;
      if (isNoDataNow(row, g)) return true;
      const f = g === 'store' ? await isLookupStore(code, row.delivery_date) : await isLookupProduct(code, row.store_code, row.delivery_date);
      return !!f && !f.found;                                        // 이미 직접 입력해 둔 행도 계속 고칠 수 있게
    }
    const IS_STORE_AUTO = ['main_center', 'client_code', 'client_name', 'store_name'];
    const IS_PRODUCT_AUTO = ['temperature', 'unit', 'item_designation', 'stock_type', 'product_name'];
    const IS_GUT_W = 52;
    const IS_COLORS = ['#007AFF', '#FF9500', '#34C759', '#AF52DE', '#FF2D55', '#32ADE6', '#FF3B30', '#5856D6', '#00A86B', '#C68E17'];
    const IS_USER_KEY = 'issue_sheet_user_v1';
    const isState = {
      msel: new Set(), mAnchor: null, lastChk: null, chkShift: false,
      rows: [], loaded: false, missing: false, q: '', sel: null, edit: null, checked: new Set(), miss: new Set(),
      drafts: new Map(),      // 내가 저장 전에 고친 내용 : id → { patch, isNew, t }
      remote: new Map(),      // 다른 사람이 저장 전에 고친 내용 : cid → { name, drafts: [...] }
      me: (() => { try { return localStorage.getItem(IS_USER_KEY) || ''; } catch (e) { return ''; } })(),
      cid: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      ch: null, dbCh: null, peers: [], roster: new Map(), cursors: new Map(), users: [], cache: { store: new Map(), product: new Map() },
      msgs: [], logs: [], lastRead: null, chatMissing: false, logMissing: false, panels: null, mBox: null,
      tab: 'home', tabs: [], filters: {}, colorFilters: {}, autoVals: new Map(), sug: null,
      view: [], viewIdx: new Map(), vr: { s: 0, e: 0 }, gone: new Set(), loadingAll: false, loadedN: 0, totalN: null, pend: [], pendSel: null, lockRows: new Set(), pendQ: []
    };
    const IS_MSG_TABLE = 'issue_sheet_messages', IS_LOG_TABLE = 'issue_sheet_logs', IS_READ_TABLE = 'issue_sheet_reads';
    const isMissingErr = (err) => !!err && (err.code === 'PGRST205' || err.code === '42P01' || /Could not find the table|does not exist/i.test(err.message || ''));
    const isEl = (id) => document.getElementById(id);
    const isVisible = () => !isEl('issueSheetViewArea').classList.contains('hidden');
    const isHomeOn = () => isVisible() && isState.tab === 'home';
    const isCanPaint = () => isVisible() && !isEl('isHomePane').classList.contains('hidden') && isEl('isWrap').clientHeight > 0;
    const isToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    function isColor(name) { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return IS_COLORS[h % IS_COLORS.length]; }
    function isShort(name) { const n = String(name || '?').trim(); return n.length >= 3 ? n.slice(-2) : n; }
    function isFmtTs(ts) { if (!ts) return ''; const d = new Date(ts); if (isNaN(d)) return ''; const p = (v) => String(v).padStart(2, '0'); return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }
    const isNewId = () => -(Math.floor(Date.now() % 1e9) * 100 + Math.floor(Math.random() * 100));

    // ---------- 화면에 보이는 행 = 저장된 행 + 다른 사람의 저장 전 내용 + 내 저장 전 내용 ----------
    function isRowsAll() {
      const remoteById = new Map();
      isState.remote.forEach((v) => (v.drafts || []).forEach(d => remoteById.set(d.id, { name: v.name, ...d })));
      const mk = (base, id, isNew, t) => {
        const rd = remoteById.get(id), od = isState.drafts.get(id);
        const r = { ...(base || {}), ...(rd ? rd.patch : {}), ...(od ? od.patch : {}) };
        r.id = id; r._new = isNew; r._t = t || 0;
        r._mine = new Set(od ? Object.keys(od.patch) : []);
        r._rem = rd ? { name: rd.name, keys: new Set(Object.keys(rd.patch || {})), isNew: !!rd.isNew } : null;
        return r;
      };
      const out = isState.rows.map(b => mk(b, b.id, false));
      remoteById.forEach((d, id) => { if (d.isNew && !isState.drafts.has(id)) out.push(mk(null, id, true, d.t)); });
      isState.drafts.forEach((d, id) => { if (d.isNew) out.push(mk(null, id, true, d.t)); });
      return out;
    }
    // 체크 해제 : 고친 내용이 없으면 바로 해제, 있으면 "초기화된다"고 묻고 되돌림
    const isHasChange = (id) => {
      const d = isState.drafts.get(id); if (!d) return false;
      const ks = Object.keys(d.patch).filter(k => !(d.isNew && k === 'delivery_date'));
      return d.isNew ? ks.some(k => d.patch[k] !== '' && d.patch[k] != null) : ks.length > 0;
    };
    function isRevertRows(ids) {
      ids.forEach(id => {
        if (isState.edit && isState.edit.id === id) isCloseEditor(false);
        isState.drafts.delete(id); isState.checked.delete(id);
        ['store_code', 'product_code'].forEach(k => isState.miss.delete(id + '|' + k));
        ['store', 'product'].forEach(g => isState.autoVals.delete(id + '|' + g));
        if (isState.sel && isState.sel.id === id && !isState.rows.some(r => r.id === id)) isState.sel = null;
      });
      isRender(); isSendDrafts();
    }
    function isUncheckRows(ids, onKeep) {
      const changed = ids.filter(isHasChange);
      const plain = ids.filter(id => !changed.includes(id));
      const plainDraft = plain.filter(id => isState.drafts.has(id));
      plain.forEach(id => isState.checked.delete(id));
      if (plainDraft.length) isRevertRows(plainDraft);
      if (!changed.length) { isRender(); return; }
      if (onKeep) onKeep();
      isRender();
      showConfirmModal(() => isRevertRows(changed), '수정 내용 초기화', `체크를 풀면 ${changed.length > 1 ? `<b>${changed.length}행</b>의 ` : ''}저장하지 않은 수정 내용이 <b>처음 상태로 초기화</b>됩니다.${changed.some(id => (isState.drafts.get(id) || {}).isNew) ? '<br>새로 추가한 행은 삭제돼요.' : ''}<br>계속할까요?`);
    }
    // ========== 현장 · 비로그인 등록(업로드 내역) → 특이사항 대기 행 (연두색) ==========
    //  incident_records.issue_status : null = 대기 / confirmed = 특이사항 등록 / rejected = 등록 안 함
    //  submit_role : field(현장) · guest(비로그인) · office(사무실, 대기에 안 올라옴) · null(예전 자료 → 대기에 표시)
    async function isLoadPending() {
      if (!supabaseClient) return;
      try {
        const { data, error } = await supabaseClient.from(INCIDENT_TABLE)
          .select('id,doc_date,delivery_date,author,reason,store_name,store_code,driver,main_center,product_name,product_code,unit_display,product_quantity,detail_content,client_code,client_name,temperature,item_designation,stock_type,created_at,submit_role,issue_status,status,photos')
          .is('issue_status', null).order('created_at', { ascending: true }).limit(500);
        if (error) { isState.pend = []; return; }
        isState.pend = (data || []).filter(x => x.submit_role !== 'office').map((x, i) => isPendRow(x, i));
        // 특이사항에 확정된 접수 중 업로드 내역에서 삭제 요청(삭제 대기)된 것 → 그 행 잠금
        const lk = await supabaseClient.from(INCIDENT_TABLE).select('id,issue_row_id,status').eq('status', 'delete_requested').limit(1000);
        isState.lockRows = new Set((lk.data || []).filter(x => x.issue_row_id && x.status === 'delete_requested').map(x => x.issue_row_id));
      } catch (e) { isState.pend = []; }
      if (typeof isPhLoadSoon === 'function') isPhLoadSoon();     // 확정 · 취소로 현장 건이 바뀌면 사진 표시도 다시
      isRenderKeep(isAtBottom());
    }
    const IS_PEND_BASE = -9e14;                       // 대기 행 id (저장 전 새 행 id와 겹치지 않는 범위)
    const isPendId = (id) => typeof id === 'number' && id <= IS_PEND_BASE;
    function isPendRow(x, i) {
      return {
        id: IS_PEND_BASE - i, _pend: true, _inc: x, _new: false, _mine: new Set(), _rem: null, _del: x.status === 'delete_requested',
        delivery_date: String(x.delivery_date || x.doc_date || '').slice(0, 10), main_center: x.main_center || '', client_code: x.client_code || '', client_name: x.client_name || '',
        store_code: x.store_code || '', store_name: x.store_name || '', product_code: x.product_code || '', product_name: x.product_name || '',
        temperature: x.temperature || '', unit: x.unit_display || '', item_designation: x.item_designation || '', stock_type: x.stock_type || '',
        qty: x.product_quantity != null ? String(x.product_quantity) : '', content: x.reason || '', detail: x.detail_content || '', subject: '', fault: '', inbound: '', data_reg: ''
      };
    }
    const isPendFind = (id) => (isState.pend || []).find(p => p.id === id);
    const isLocked = (id) => isState.lockRows && isState.lockRows.has(id);
    function isLockToast() { showToastNotification('삭제 대기 중', '업로드 내역에서 삭제 요청된 항목이라 수정 · 삭제할 수 없어요. 업로드 내역에서 삭제 또는 복원해 주세요.', 'warning'); }
    function isOpenPend(id, cont) {
      const p = isPendFind(id); if (!p) return;
      if (!cont) { const i = isState.pend.indexOf(p); isState.pendQ = isState.pend.slice(i).map(x => x._inc.id); }    // 누른 것부터 마지막까지 차례로
      isState.pendSel = id;
      isEl('isPendLock').classList.toggle('hidden', !p._del);
      ['isPendOk', 'isPendNo'].forEach(b => isEl(b).classList.toggle('hidden', !!p._del));
      const left = isState.pendQ.length; isEl('isPendCount').textContent = left > 1 ? `남은 접수 ${left}건` : '마지막 접수';
      const x = p._inc, ts = new Date(x.created_at);
      const who = { field: '현장', guest: '비로그인' }[x.submit_role] || '현장/비로그인';
      const line = (h, v) => v ? `<div class="flex gap-2 text-[13px]"><span class="w-[64px] flex-none text-gray-400">${h}</span><span class="flex-1 min-w-0 text-gray-900 font-semibold whitespace-pre-line break-words">${svEsc(v)}</span></div>` : '';
      isEl('isPendBody').innerHTML = `<div class="text-[12px] text-gray-500 mb-2">${svEsc(x.author || '작성자 없음')} · ${who} · ${isNaN(ts) ? '' : `${ts.getMonth() + 1}/${ts.getDate()} ${String(ts.getHours()).padStart(2, '0')}:${String(ts.getMinutes()).padStart(2, '0')} 등록`}</div>
        <div class="space-y-1.5 p-3 rounded-2xl bg-[#F2F2F7]">${line('배송일', p.delivery_date)}${line('매장', [p.store_name, p.store_code && `(${p.store_code})`].filter(Boolean).join(' '))}${line('제품', [p.product_name, p.product_code && `(${p.product_code})`].filter(Boolean).join(' '))}${line('수량', p.qty && p.qty !== '0' ? `${p.qty}${p.unit ? ' ' + p.unit : ''}` : '')}${line('내용', p.content)}${line('상세내용', p.detail)}${line('기사', x.driver)}</div>`;
      isDlShow('isPendModal', true);
    }
    function isClosePend() { isDlShow('isPendModal', false); isState.pendSel = null; isState.pendQ = []; }
    function isPendNext(curIncId) {                                   // 다음 연두색 열기 · 마지막이면 닫기
      isState.pendQ = (isState.pendQ || []).filter(x => x !== curIncId);
      while (isState.pendQ.length) {
        const p = (isState.pend || []).find(x => x._inc.id === isState.pendQ[0]);
        if (p) { isOpenPend(p.id, true); return; }
        isState.pendQ.shift();
      }
      isClosePend();
    }
    async function isPendAction(act) {
      const p = isPendFind(isState.pendSel); if (!p) { isClosePend(); return; }
      const x = p._inc;
      if (act === 'wait') { isPendNext(x.id); return; }             // 대기 : 그대로 두고 다음으로
      if (p._del) { isLockToast(); return; }
      if (isNeedUser()) return;
      if (act === 'reject') {
        showConfirmModal(async () => {
          const { error } = await supabaseClient.from(INCIDENT_TABLE).update({ issue_status: 'rejected' }).eq('id', x.id);
          if (error) { showToastNotification('처리 실패', dbErrorMessage(error), 'warning'); return; }
          isBroadcast('pend', {}); await isLoadPending();
          showToastNotification('등록 취소', '특이사항에 등록하지 않았어요. (업로드 내역에는 그대로 남아 있어요)', 'success');
          isPendNext(x.id);
        }, '등록 취소', `<b>${svEsc(p.store_name || '')} · ${svEsc(p.product_name || '')}</b><br>이 접수를 특이사항에 등록하지 않고 목록에서 뺄까요?`);
        return;
      }
      // 확정 : 특이사항 표에 등록
      const row = {};
      IS_COLS.forEach(c => { const v = p[c.k]; if (v != null && v !== '') row[c.k] = v; });
      if (!row.delivery_date) row.delivery_date = null;
      showBusy('등록 중...');
      try {
        const { data, error } = await supabaseClient.from(IS_TABLE).insert({ ...row, created_by: isState.me, updated_by: isState.me }).select().single();
        if (error) throw error;
        await supabaseClient.from(INCIDENT_TABLE).update({ issue_status: 'confirmed', issue_row_id: data.id }).eq('id', x.id);
        isQueueDb({ eventType: 'INSERT', new: data });
        isBroadcast('row', { row: data }); isBroadcast('pend', {});
        isLog([{ action: '추가', row_id: data.id, field_key: '', field: '', old_value: '', new_value: `현장 접수 확정 (${x.author || '작성자 없음'})`, row_label: isRowLabel(data) }]);
        await isLoadPending();
        showToastNotification('등록 완료', '특이사항에 등록했어요.', 'success');
        isPendNext(x.id);
      } catch (e) { showToastNotification('등록 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); }
    }

    // ========== 적용 : 체크한 행을 웰스토리 · 유통물류 · 원앤원 등 탭에 추가 ==========
    function isOpenApply() { isOpenApplyAsync(); }
    async function isOpenApplyAsync() {
      if (isNeedUser()) return;
      if (isState.edit) await isCommit(isState.edit.el.value, null);
      const ids0 = [...isState.checked].filter(id => id > 0);
      if (ids0.some(id => { const d = isState.drafts.get(id); return d && Object.keys(d.patch || {}).length; })) {   // 적용 = 먼저 자동 저장
        await isSaveDrafts();
        ids0.forEach(id => { const r = isState.rows.find(x => x.id === id); if (r && (String(r.inbound || '').trim() === '입고' || String(r.data_reg || '').trim() === '등록')) isState.checked.add(id); });   // 적용할 행만 다시 체크
        isRender();
      }
      const lists = isAllLists();
      const checked = [...isState.checked].filter(id => id > 0).map(id => isFindRow(id)).filter(Boolean);
      const pool = (checked.length ? checked : isState.rows).filter(r => !isLocked(r.id));
      const inRows = pool.filter(r => String(r.inbound || '').trim() === '입고');          // 입고 → 목록에 추가 후 '입고완료'
      const regRows = pool.filter(r => String(r.data_reg || '').trim() === '등록');       // 자료등록 → 인수인계 등록 후 '등록완료'
      if (!inRows.length && !regRows.length) { showToastNotification('적용할 행 없음', `${checked.length ? '체크한 행 중 ' : ''}입고 '입고' 또는 자료등록 '등록'인 행이 없어요.`, 'warning'); return; }
      isState.applyRows = inRows; isState.applyReg = regRows;
      if (!inRows.length) { await isApplyReg(regRows); return; }
      if (!lists.length) { showToastNotification('탭 없음', '먼저 탭을 추가해 주세요.', 'warning'); return; }
      const rows = inRows;
      const guess = (r) => { const n = `${r.client_name || ''} ${r.store_name || ''}`; const l = lists.find(x => n.includes(x.tab.name)); return l ? l.key : ''; };
      const opt = (sel) => `<option value="">목록 선택</option>` + lists.map(l => `<option value="${svEsc(l.key)}" ${sel === l.key ? 'selected' : ''}>${svEsc(l.name)}</option>`).join('');
      isEl('isApplySub').textContent = `입고 ${rows.length}건 · 제품마다 들어갈 목록을 고르고 비고를 확인한 뒤 확정해 주세요.${regRows.length ? ` (자료등록 ${regRows.length}건은 확정할 때 인수인계에 함께 등록돼요)` : ''}`;
      isEl('isApplyAll').innerHTML = opt('');
      isEl('isApplyList').innerHTML = rows.map((r, i) => `<div class="p-2.5 rounded-2xl border border-gray-200 bg-gray-50" data-apply-i="${i}">
          <div class="flex items-center gap-2"><span class="flex-1 min-w-0 truncate text-[13px] font-bold text-gray-900">${svEsc(r.product_name || '(제품명 없음)')}</span><span class="flex-none font-mono text-[12px] text-[#007AFF]">${svEsc(r.product_code || '')}</span><span class="flex-none text-[12px] font-bold text-gray-700">${svEsc(r.qty || '')}</span></div>
          <div class="text-[12px] text-gray-500 truncate">${svEsc(String(r.delivery_date || '').slice(0, 10))} · ${svEsc(r.store_name || '')}${r.temperature ? ' · ' + svEsc(r.temperature) : ''}</div>
          <div class="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-1.5">
            <select data-apply-list class="px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-[13px]">${opt(guess(r))}</select>
            <input type="text" data-apply-note value="${svEsc(String(r.detail || '').replace(/\n/g, ' '))}" placeholder="비고" class="px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-[13px]">
          </div></div>`).join('');
      isDlShow('isApplyModal', true);
    }
    // 상태 바꾸기 (입고완료 · 등록완료) : 바로 저장하고 모두에게 반영
    async function isSetRowsStatus(ids, patch) {
      if (!ids.length) return;
      const { data, error } = await supabaseClient.from(IS_TABLE).update({ ...patch, updated_by: isState.me, updated_at: new Date().toISOString() }).in('id', ids).select();
      if (error) { showToastNotification('상태 변경 실패', dbErrorMessage(error), 'warning'); return; }
      (data || []).forEach(row => { isQueueDb({ eventType: 'UPDATE', new: row }); isBroadcast('row', { row }); });
      ids.forEach(id => { const d = isState.drafts.get(id); if (d) { Object.keys(patch).forEach(k => delete d.patch[k]); if (!d.isNew && !Object.keys(d.patch).length) isState.drafts.delete(id); } });
      isRender(); isSendDrafts();
    }
    async function isApplyReg(rows) {
      if (!rows.length) return 0;
      showBusy('인수인계 등록 중...');
      let n = 0;
      try { for (const r of rows) { const ok = await hoAddFromRow(r); if (ok) n++; } } finally { hideBusy(); }
      const done = rows.slice(0, n).map(r => r.id);
      await isSetRowsStatus(done, { data_reg: '등록완료' });
      done.forEach(id => { const d = isState.drafts.get(id); if (!d || !Object.keys(d.patch || {}).length) isState.checked.delete(id); });   // 적용한 행은 체크 해제
      isRender();
      if (n) {
        isLog([{ action: '적용', row_id: null, field_key: '', field: '', old_value: '', new_value: `자료등록 ${n}건 → 인수인계 (출고일 ${hoTomorrow()})`, row_label: '적용' }]);
        showToastNotification('인수인계 등록', `자료등록 ${n}건을 인수인계(출고일 ${hoTomorrow()})에 빨간 글씨로 등록했어요.`, 'success');
      }
      return n;
    }
    function isCloseApply() { isDlShow('isApplyModal', false); }
    function isApplySetAll(v) { if (!v) return; isEl('isApplyList').querySelectorAll('[data-apply-list]').forEach(s => { s.value = v; }); }
    async function isApplyConfirm() {
      const rows = isState.applyRows || [];
      const picks = [...isEl('isApplyList').querySelectorAll('[data-apply-i]')].map(el => ({ r: rows[+el.dataset.applyI], key: el.querySelector('[data-apply-list]').value, note: el.querySelector('[data-apply-note]').value.trim() }));
      const miss = picks.filter(p => !p.key);
      if (miss.length) { showToastNotification('목록 선택', `${miss.length}건의 목록을 골라 주세요.`, 'warning'); return; }
      const items = picks.map(p => ({ tab: p.key, product_code: p.r.product_code || null, product_name: p.r.product_name || null, temperature: p.r.temperature || null, qty: p.r.qty || null, note: p.note || null, source_row_id: p.r._new ? null : p.r.id, created_by: isState.me }));
      showBusy('추가 중...');
      try {
        const { error } = await supabaseClient.from(IS_TAB_ITEMS).insert(items);
        if (error) throw error;
        isCloseApply();
        picks.forEach(p => { const d = isState.drafts.get(p.r.id); if (!d || !Object.keys(d.patch || {}).length) isState.checked.delete(p.r.id); });
        isRender();
        const by = new Map(); picks.forEach(p => by.set(p.key, (by.get(p.key) || 0) + 1));
        by.forEach((n, k) => isBroadcast('tabitems', { tab: k }));
        const sum = [...by.entries()].map(([k, n]) => `${isListName(k)} ${n}건`).join(', ');
        isLog([{ action: '적용', row_id: null, field_key: '', field: '', old_value: '', new_value: sum, row_label: '적용' }]);
        await isSetRowsStatus(picks.filter(p => !p.r._new).map(p => p.r.id), { inbound: '입고완료' });
        showToastNotification('적용 완료', sum + ' · 입고완료로 바꿨어요.', 'success');
        if ((isState.applyReg || []).length) await isApplyReg(isState.applyReg);
      } catch (e) { showToastNotification('적용 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); }
    }

    // ========== 탭 화면 (통일 양식 : 체크 · 제품코드 · 제품명 · 온도 · 수량) ==========
    //  한 탭에 목록이 여러 개일 수 있음 (유통물류 : 오산 → 밀양 / 이천 → 밀양, 서로 독립)
    //  출고 : 출고일자 · 출고매장을 정해 기록(issue_tab_out)으로 옮기고 목록에서 뺌 → 다운로드로 기록 받기
    const IS_TAB_ITEMS = 'issue_tab_items', IS_TAB_OUT = 'issue_tab_out';
    const IS_SUB_LISTS = { distrib: [{ key: 'distrib', title: '오산 → 밀양 차감이고 리스트' }, { key: 'distrib_icheon', title: '이천 → 밀양 차감이고 리스트' }] };
    function isListsOf(t) { return IS_SUB_LISTS[t.id] || [{ key: t.id, title: '' }]; }
    function isAllLists() {                       // [{ key, tab, name }] 모든 탭의 모든 목록
      const out = [];
      isAllTabs().filter(t => t.id !== 'home' && t.id !== 'handover').forEach(t => isListsOf(t).forEach(l => out.push({ key: l.key, tab: t, name: l.title ? `${t.name} · ${l.title.replace(' 차감이고 리스트', '')}` : t.name, title: l.title })));
      return out;
    }
    const isListName = (key) => (isAllLists().find(l => l.key === key) || { name: key }).name;
    const isTabSt = { tab: null, lists: {} };     // lists[key] = { rows, checked, loading, err }
    const isLs = (key) => isTabSt.lists[key] || (isTabSt.lists[key] = { rows: [], checked: new Set(), loading: false, err: '' });
    async function isLoadTabItems(key) {
      const L = isLs(key); L.loading = true; L.err = '';
      const all = [];
      try {
        for (let from = 0; from < 20000; from += 1000) {
          const { data, error } = await supabaseClient.from(IS_TAB_ITEMS).select('*').eq('tab', key).order('id').range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
      } catch (e) { L.err = dbErrorMessage(e); }
      L.rows = all; L.loading = false;
      L.checked = new Set([...L.checked].filter(id => all.some(r => r.id === id)));
      isRenderTabBody(key);
    }
    function isReloadTabLists() { const t = isAllTabs().find(x => x.id === isTabSt.tab); if (t && isState.tab !== 'home') isListsOf(t).forEach(l => isLoadTabItems(l.key)); }
    function isRenderTabPane(t) {
      if (t.id === 'handover') { isTabSt.tab = null; hoRenderPane(); return; }
      isTabSt.tab = t.id;
      const lists = isListsOf(t);
      isEl('isTabPane').innerHTML = lists.map((l, i) => `
        <div class="bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-4 sm:p-5 flex flex-col min-h-0 ${i ? 'mt-3' : ''}" data-list-box="${svEsc(l.key)}">
          <div class="flex items-center gap-2.5 mb-3 flex-wrap">
            <div class="w-9 h-9 rounded-xl bg-blue-50 text-[#007AFF] flex items-center justify-center"><i class="ph-bold ${t.icon} text-lg"></i></div>
            <div class="min-w-0"><h3 class="text-[15px] font-bold text-gray-900 tracking-tight">${svEsc(l.title || t.name)}</h3><p id="isTabMeta_${svEsc(l.key)}" class="text-[12px] text-gray-500">${l.title ? svEsc(t.name) + ' · ' : ''}불러오는 중…</p></div>
            <div class="ml-auto flex gap-2 flex-wrap">
              <button type="button" onclick="isOpenManual('${svEsc(l.key)}')" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-[#007AFF] text-[13px] font-bold flex items-center gap-1"><i class="ph-bold ph-pencil-simple-line"></i>수기등록</button>
              <button type="button" onclick="isLoadTabItems('${svEsc(l.key)}')" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-[13px] font-bold flex items-center gap-1"><i class="ph-bold ph-arrows-clockwise"></i>새로고침</button>
              <button type="button" data-tab-zoom="${svEsc(l.key)}" onclick="isTabExpand('${svEsc(l.key)}')" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-[13px] font-bold flex items-center gap-1"><i class="ph-bold ph-arrows-out"></i><span>확대</span></button>
              <button type="button" onclick="isOutDownload('${svEsc(l.key)}')" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-[13px] font-bold flex items-center gap-1" title="출고 기록 받기"><i class="ph-bold ph-download-simple"></i>다운로드</button>
              <button type="button" onclick="isOpenOutMgr('${svEsc(l.key)}')" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-orange-200 text-[#FF9500] text-[13px] font-bold flex items-center gap-1" title="출고한 기록을 되돌리거나 수정"><i class="ph-bold ph-arrow-counter-clockwise"></i>출고취소</button>
              <button type="button" id="isTabOutBtn_${svEsc(l.key)}" onclick="isTabOut('${svEsc(l.key)}')" class="ios-btn-tap px-3.5 py-2 rounded-xl bg-[#FF9500] text-white text-[13px] font-bold flex items-center gap-1 disabled:opacity-40"><i class="ph-bold ph-truck"></i><span>출고</span></button>
            </div>
          </div>
          <div class="overflow-auto rounded-xl border border-gray-200/80">
            <table class="text-[13px] border-collapse" data-tabtable style="table-layout:fixed">
              <colgroup data-tabcols></colgroup>
              <thead class="bg-gray-50 sticky top-0"><tr class="text-[12px] text-gray-500">
                <th class="px-2 py-2 text-center"><input type="checkbox" data-tab-all="${svEsc(l.key)}" class="w-3.5 h-3.5 align-middle"></th>
                ${IS_TAB_COLS.map(c => `<th class="relative px-2 py-2 ${c.k === 'qty' ? 'text-right' : 'text-left'} truncate">${svEsc(c.h)}<span class="is-rsz" data-rsz="${c.k}" data-rsz-scope="tab" title="끌어서 너비 조절"></span></th>`).join('')}
              </tr></thead>
              <tbody id="isTabBody_${svEsc(l.key)}" data-list-body="${svEsc(l.key)}"></tbody>
            </table>
          </div>
          <div id="isTabPager_${svEsc(l.key)}" class="hidden mt-2 flex items-center justify-center gap-2"></div>
          ${i === lists.length - 1 ? `<p class="mt-2 text-[12px] text-gray-400">홈화면에서 행을 체크하고 <b>적용</b>을 누르거나 <b>수기등록</b>으로 추가해요. 체크하고 <b>출고</b>를 누르면 출고일자 · 출고매장이 기록되고 목록에서 빠져요. 기록은 <b>다운로드</b>로 받을 수 있어요.</p>` : ''}
        </div>`).join('') + (t.id === 'onenone' ? '<div id="onStockBox" class="mt-3 bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-4 sm:p-5"></div>' : '')
        + (t.id === 'wellstory' ? '<div id="mlBox" class="mt-3 bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-4 sm:p-5"></div>' : '');
      isApplyColW();
      lists.forEach(l => { isRenderTabBody(l.key); isLoadTabItems(l.key); });
      if (t.id === 'onenone') { onRender(); onLoad(); }
      if (t.id === 'wellstory') { mlRender(); mlLoad(true); }
    }
    // ===== 웰스토리 메일 주소 관리 : app_settings 'wellstory_mail' = [{ kind: '수신자'|'참조자', name, email }] =====
    const ML_KEY = 'wellstory_mail', ML_CFG_KEY = 'wellstory_mail_cfg';
    const mlSt = { rows: [], loaded: false, upload: false, q: '', cfg: null };
    const ML_CFG_DEFAULT = { subject: '[제때 밀양센터] 야간배송 특이사항 송부', body: '안녕하세요. 제때 밀양센터입니다.\n\n금일 야간배송 특이사항 송부드립니다.\n\n#[자료사진]\n\n감사합니다.', gap: 10, gapBottom: 0 };
    function mlCfgOf() { const c = mlSt.cfg || {}; return { subject: c.subject != null ? c.subject : ML_CFG_DEFAULT.subject, body: c.body != null ? c.body : ML_CFG_DEFAULT.body, gap: Number.isFinite(+c.gap) && c.gap !== '' ? +c.gap : ML_CFG_DEFAULT.gap, gapBottom: Number.isFinite(+c.gapBottom) && c.gapBottom !== '' ? +c.gapBottom : ML_CFG_DEFAULT.gapBottom }; }
    const mlKind = (v) => /참조|cc/i.test(String(v || '')) ? '참조자' : '수신자';
    const mlOkMail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
    async function mlLoad(force) {
      if (mlSt.loaded && !force) return mlSt.rows;
      try {
        const { data } = await supabaseClient.from(SETTINGS_TABLE).select('key,value').in('key', [ML_KEY, ML_CFG_KEY]);
        const m = new Map((data || []).map(r => [r.key, r.value]));
        const v = m.get(ML_KEY); mlSt.rows = Array.isArray(v) ? v.filter(r => r && r.email) : [];
        const c = m.get(ML_CFG_KEY); mlSt.cfg = c && typeof c === 'object' ? c : null;
        mlSt.loaded = true;
      } catch (e) {}
      if (isEl('mlBox') && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#mlBox'))) mlRender();
      return mlSt.rows;
    }
    async function mlSave(list, logText) {
      const res = await dbRun('메일 주소 저장', async () => { await settingsSave([{ key: ML_KEY, value: list }]); });
      if (!res.ok) return false;
      mlSt.rows = list; isBroadcast('mailbook', {});
      if (logText) isLog([{ action: '수정', row_id: null, field_key: '', field: '웰스토리 메일 주소', old_value: '', new_value: logText, row_label: '메일 주소 관리' }]);
      mlRender();
      return true;
    }
    function mlRender() {
      const box = isEl('mlBox'); if (!box) return;
      const td = 'px-2 py-1.5 border-t border-gray-100', inp = 'inline-cell-input w-full px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-[13px]';
      const sel = (v, attr) => `<select ${attr} class="${inp}"><option ${v !== '참조자' ? 'selected' : ''}>수신자</option><option ${v === '참조자' ? 'selected' : ''}>참조자</option></select>`;
      const order = mlSt.rows.map((r, i) => [r, i]).sort((a, b) => (a[0].kind === '참조자') - (b[0].kind === '참조자'));
      box.innerHTML = `
        <div class="flex items-center gap-2 flex-wrap mb-2">
          <h4 class="text-[15px] font-bold text-gray-900">메일 주소 관리</h4>
          <span class="text-[12px] text-gray-500">웰스토리 다운로드 파일의 숨긴 '메일발송' 시트에 들어가요 · 수신자 ${mlSt.rows.filter(r => r.kind !== '참조자').length}명 · 참조자 ${mlSt.rows.filter(r => r.kind === '참조자').length}명</span>
          <div class="ml-auto flex items-center gap-1.5">
            <div class="relative"><i class="ph-bold ph-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-[13px]"></i><input id="mlQ" value="${svEsc(mlSt.q)}" oninput="mlFilter(this.value)" placeholder="이름 · 메일주소 검색" class="pl-7 pr-2 py-1.5 w-[180px] rounded-xl bg-gray-50 border border-gray-200 text-[12px]"></div>
            <button type="button" onclick="mlToggleUpload()" class="ios-btn-tap px-3 py-1.5 rounded-xl bg-white border border-gray-200 text-[#007AFF] text-[12px] font-bold"><i class="ph-bold ph-upload-simple"></i> 업로드 등록</button>
            <button type="button" onclick="mlDelAll()" class="ios-btn-tap px-3 py-1.5 rounded-xl bg-white border border-red-200 text-[#FF3B30] text-[12px] font-bold ${mlSt.rows.length ? '' : 'opacity-40 pointer-events-none'}"><i class="ph-bold ph-trash"></i> 전체삭제</button>
            <button type="button" onclick="mlOpenCfg()" class="ios-btn-tap w-8 h-8 rounded-xl bg-white border border-gray-200 text-gray-600 flex items-center justify-center" title="메일 설정 (제목 · 내용 · 표 간격)"><i class="ph-bold ph-gear-six text-[15px]"></i></button>
          </div>
        </div>
        <div id="mlNone" class="hidden mb-2 text-[12px] text-gray-400">검색 결과가 없어요.</div>
        <div id="mlUpload" class="${mlSt.upload ? '' : 'hidden'} mb-3 p-3 rounded-2xl bg-gray-50 border border-gray-200">
          <p class="text-[12px] text-gray-600 mb-1.5">엑셀에서 <b>A 구분 · B 이름 · C 메일주소</b> 세 칸을 복사해 붙여 넣어 주세요. (예: 수신자 / 홍길동 / test@work-innovation.com)</p>
          <textarea id="mlPaste" rows="5" class="w-full px-2.5 py-2 rounded-xl bg-white border border-gray-200 text-[13px] font-mono" placeholder="수신자	홍길동	test@work-innovation.com"></textarea>
          <div class="flex items-center gap-2 mt-2"><label class="flex items-center gap-1.5 text-[12px] text-gray-600"><input type="checkbox" id="mlReplace"> 기존 목록 지우고 바꾸기</label>
            <button type="button" onclick="mlUploadRun()" class="ml-auto ios-btn-tap px-3 py-1.5 rounded-xl bg-[#007AFF] text-white text-[12px] font-bold">등록</button></div>
        </div>
        <div class="overflow-x-auto rounded-xl border border-gray-200">
          <table class="w-full text-[13px]" style="min-width:520px">
            <thead><tr class="bg-gray-50 text-gray-500 text-[12px]"><th class="px-2 py-2 text-left w-[110px]">구분</th><th class="px-2 py-2 text-left w-[150px]">이름</th><th class="px-2 py-2 text-left">메일주소</th><th class="px-2 py-2 w-[64px]"></th></tr></thead>
            <tbody>
              <tr class="bg-blue-50/40"><td class="${td}">${sel('수신자', 'id="mlNewKind"')}</td><td class="${td}"><input id="mlNewName" class="${inp}" placeholder="이름"></td><td class="${td}"><input id="mlNewMail" type="email" class="${inp}" placeholder="메일주소" onkeydown="if(event.key==='Enter')mlAdd()"></td>
                <td class="${td} text-center"><button type="button" onclick="mlAdd()" class="ios-btn-tap px-2.5 py-1.5 rounded-lg bg-[#007AFF] text-white text-[12px] font-bold">등록</button></td></tr>
              ${order.length ? order.map(([r, i]) => `<tr data-ml="${i}">
                <td class="${td}">${sel(r.kind, `data-ml-f="kind" data-ml-i="${i}"`)}</td>
                <td class="${td}"><input data-ml-f="name" data-ml-i="${i}" value="${svEsc(r.name || '')}" class="${inp}"></td>
                <td class="${td}"><input data-ml-f="email" data-ml-i="${i}" value="${svEsc(r.email || '')}" class="${inp} ${mlOkMail(r.email) ? '' : 'border-red-300 text-red-600'}"></td>
                <td class="${td} text-center"><button type="button" onclick="mlDel(${i})" class="text-[#FF3B30] text-[12px] font-bold">삭제</button></td></tr>`).join('')
                : `<tr><td colspan="4" class="${td} py-5 text-center text-gray-400">아직 등록된 메일 주소가 없어요.</td></tr>`}
            </tbody>
          </table>
        </div>`;
      box.querySelectorAll('[data-ml-f]').forEach(el => el.addEventListener('change', () => mlEdit(+el.dataset.mlI, el.dataset.mlF, el.value)));
      mlFilter(mlSt.q, true);
    }
    function mlFilter(q, keep) {                                         // 이름 · 메일주소 검색 (다시 그리지 않고 행만 숨김)
      mlSt.q = String(q || '');
      const k = mlSt.q.trim().toLowerCase(); let shown = 0;
      document.querySelectorAll('#mlBox tr[data-ml]').forEach(tr => {
        const r = mlSt.rows[+tr.dataset.ml] || {}, hit = !k || [r.name, r.email].join(' ').toLowerCase().includes(k);
        tr.style.display = hit ? '' : 'none'; if (hit) shown++;
      });
      const n = isEl('mlNone'); if (n) n.classList.toggle('hidden', !k || shown > 0);
    }
    // 메일 설정 창 : 메일 제목 · 내용 · 표 간격 · 표 아래 간격
    function mlCfgModalEl() {
      let m = isEl('mlCfgModal'); if (m) return m;
      m = document.createElement('div'); m.id = 'mlCfgModal';
      m.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.4);display:none;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = `<div style="background:#fff;border-radius:24px;width:100%;max-width:520px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden" class="shadow-2xl">
          <div class="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-2"><h3 class="text-[15px] font-bold text-gray-900 flex-1">메일 설정</h3><button type="button" onclick="mlCloseCfg()" class="w-8 h-8 rounded-full bg-gray-100 text-gray-600"><i class="ph-bold ph-x"></i></button></div>
          <div class="px-5 py-4 space-y-3 overflow-y-auto" style="overflow-y:auto">
            <label class="block"><span class="text-[13px] font-bold text-gray-600">메일 제목</span>
              <div class="mt-1 flex items-center gap-1.5"><span class="flex-none px-2 py-2 rounded-xl bg-gray-100 text-[12px] text-gray-500 font-mono" title="보내는 날의 날짜가 자동으로 붙어요">yymmdd</span><input id="mlCfgSubject" style="display:block" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px]"></div>
              <span class="block mt-1 text-[12px] text-gray-400">제목 앞에 오늘 날짜(예: 261118)가 자동으로 붙어요.</span></label>
            <label class="block"><span class="text-[13px] font-bold text-gray-600">메일 내용</span>
              <textarea id="mlCfgBody" rows="9" style="display:block;width:100%;white-space:pre-wrap" class="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px] leading-relaxed"></textarea>
              <span class="block mt-1 text-[12px] text-gray-500 leading-relaxed"><b class="text-[#007AFF]">#[자료사진]</b> : 이 자리에 웰스토리 표(B2부터, 사진 2장이 있으면 J열까지 · 없으면 G열까지)가 그림으로 들어가요. 없으면 내용 맨 아래에 들어가요.<br>[[B]]굵게[[/B]] · [[C:#FF0000]]빨간 글씨[[/C]] 도 쓸 수 있어요.</span></label>
            <div class="grid grid-cols-2 gap-3">
              <label class="block"><span class="text-[13px] font-bold text-gray-600">표 간격 (px)</span><input id="mlCfgGap" type="number" style="display:block;width:100%" min="0" max="200" class="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px]"><span class="block mt-1 text-[12px] text-gray-400">표 위쪽 빈 칸</span></label>
              <label class="block"><span class="text-[13px] font-bold text-gray-600">표 아래 간격 (px)</span><input id="mlCfgGapB" type="number" style="display:block;width:100%" min="0" max="200" class="mt-1 w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px]"><span class="block mt-1 text-[12px] text-gray-400">표 아래쪽 빈 칸</span></label>
            </div>
          </div>
          <div class="px-5 py-3 border-t border-gray-100 flex gap-2">
            <button type="button" onclick="mlCfgReset()" class="px-3 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-600 text-[13px] font-bold">기본값</button>
            <button type="button" onclick="mlCloseCfg()" class="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[14px] font-bold">취소</button>
            <button type="button" onclick="mlSaveCfg()" class="flex-[2] py-2.5 rounded-xl bg-[#007AFF] text-white text-[14px] font-bold">저장</button>
          </div></div>`;
      xlModalGuard(m, mlCloseCfg);
      document.body.appendChild(m);
      return m;
    }
    function mlFillCfg(c) { isEl('mlCfgSubject').value = c.subject; isEl('mlCfgBody').value = c.body; isEl('mlCfgGap').value = c.gap; isEl('mlCfgGapB').value = c.gapBottom; }
    async function mlOpenCfg() { if (isNeedUser()) return; const m = mlCfgModalEl(); await mlLoad(true); mlFillCfg(mlCfgOf()); m.style.display = 'flex'; }
    function mlCloseCfg() { const m = isEl('mlCfgModal'); if (m) m.style.display = 'none'; }
    function mlCfgReset() { mlFillCfg({ ...ML_CFG_DEFAULT }); }
    async function mlSaveCfg() {
      if (isNeedUser()) return;
      const g = (id) => { const v = parseInt(isEl(id).value, 10); return Number.isFinite(v) && v >= 0 ? Math.min(v, 200) : 0; };
      const cfg = { subject: isEl('mlCfgSubject').value.trim() || ML_CFG_DEFAULT.subject, body: isEl('mlCfgBody').value, gap: g('mlCfgGap'), gapBottom: g('mlCfgGapB') };
      const res = await dbRun('메일 설정 저장', async () => { await settingsSave([{ key: ML_CFG_KEY, value: cfg }]); });
      if (!res.ok) return;
      mlSt.cfg = cfg; isBroadcast('mailbook', {});
      isLog([{ action: '수정', row_id: null, field_key: '', field: '웰스토리 메일 설정', old_value: '', new_value: `제목 ${cfg.subject} · 표간격 ${cfg.gap} · 표아래간격 ${cfg.gapBottom}`, row_label: '메일 주소 관리' }]);
      mlCloseCfg();
      showToastNotification('메일 설정', '저장했어요. 다음 웰스토리 다운로드부터 반영돼요.', 'success');
    }
    document.addEventListener('keydown', (e) => { const m = isEl('mlCfgModal'); if (e.key === 'Escape' && m && m.style.display === 'flex') mlCloseCfg(); });
    function mlToggleUpload() { mlSt.upload = !mlSt.upload; const u = isEl('mlUpload'); if (u) u.classList.toggle('hidden', !mlSt.upload); if (mlSt.upload) setTimeout(() => isEl('mlPaste') && isEl('mlPaste').focus(), 0); }
    async function mlAdd() {
      if (isNeedUser()) return;
      const kind = isEl('mlNewKind').value, name = isEl('mlNewName').value.trim(), email = isEl('mlNewMail').value.trim();
      if (!mlOkMail(email)) { showToastNotification('메일 주소', '메일 주소를 확인해 주세요. (예: test@work-innovation.com)', 'warning'); isEl('mlNewMail').focus(); return; }
      if (mlSt.rows.some(r => r.kind === kind && r.email.toLowerCase() === email.toLowerCase())) { showToastNotification('메일 주소', '이미 등록된 주소예요.', 'info'); return; }
      await mlSave(mlSt.rows.concat([{ kind, name, email }]), `추가 · ${kind} ${name} ${email}`);
    }
    async function mlEdit(i, f, v) {
      if (isNeedUser()) return mlRender();
      const r = mlSt.rows[i]; if (!r) return;
      v = f === 'kind' ? mlKind(v) : String(v || '').trim();
      if (f === 'email' && !mlOkMail(v)) { showToastNotification('메일 주소', '메일 주소를 확인해 주세요.', 'warning'); mlRender(); return; }
      if (String(r[f] || '') === v) return;
      const list = mlSt.rows.map((x, k) => k === i ? { ...x, [f]: v } : x);
      await mlSave(list, `수정 · ${r.name || ''} ${({ kind: '구분', name: '이름', email: '메일주소' })[f]} : ${r[f] || ''} → ${v}`);
    }
    function mlDel(i) {
      if (isNeedUser()) return;
      const r = mlSt.rows[i]; if (!r) return;
      showConfirmModal(async () => { await mlSave(mlSt.rows.filter((x, k) => k !== i), `삭제 · ${r.kind} ${r.name || ''} ${r.email}`); }, '메일 주소 삭제', `${svEsc(r.kind)} ${svEsc(r.name || '')} (${svEsc(r.email)})을(를) 삭제할까요?`);
    }
    function mlDelAll() {                                                // 메일 주소 전체 삭제
      if (isNeedUser()) return;
      const n = mlSt.rows.length; if (!n) return;
      showConfirmModal(async () => { await mlSave([], `전체 삭제 · ${n}건`); }, '메일 주소 전체 삭제', `등록된 메일 주소 ${n}건을 모두 삭제할까요? 되돌릴 수 없어요.`);
    }
    async function mlUploadRun() {
      if (isNeedUser()) return;
      const lines = String(isEl('mlPaste').value || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const add = [], bad = [];
      lines.forEach((l, n) => {
        const c = l.split(/\t|,|;/).map(x => x.trim());
        if (n === 0 && /구분/.test(c[0] || '') && !mlOkMail(c[2])) return;      // 머리줄은 건너뜀
        const email = (c[2] || c.find(mlOkMail) || '').trim();
        if (!mlOkMail(email)) { bad.push(n + 1); return; }
        add.push({ kind: mlKind(c[0]), name: c[1] || '', email });
      });
      if (!add.length) { showToastNotification('업로드 등록', bad.length ? `${bad.join(', ')}번째 줄의 메일 주소를 확인해 주세요.` : '붙여 넣은 내용이 없어요.', 'warning'); return; }
      const base = isEl('mlReplace').checked ? [] : mlSt.rows.slice();
      add.forEach(r => { const k = base.findIndex(x => x.kind === r.kind && x.email.toLowerCase() === r.email.toLowerCase()); if (k >= 0) base[k] = r; else base.push(r); });
      const ok = await mlSave(base, `업로드 ${add.length}건${isEl('mlReplace') && isEl('mlReplace').checked ? ' (기존 목록 바꿈)' : ''}`);
      if (ok) { mlSt.upload = false; mlRender(); showToastNotification('업로드 등록', `${add.length}건을 등록했어요.${bad.length ? ` (${bad.join(', ')}번째 줄은 메일 주소가 맞지 않아 건너뜀)` : ''}`, 'success'); }
    }
    const IS_TAB_PAGE = 7;
    function isTabExpand(key, force) {                                 // 확대 : 그 목록만 화면 가득 · 모든 행 한 번에
      const L = isLs(key), box = document.querySelector(`[data-list-box="${CSS.escape(key)}"]`); if (!box) return;
      L.expanded = force === undefined ? !L.expanded : force;
      box.classList.toggle('is-tab-full', L.expanded);
      const b = box.querySelector('[data-tab-zoom]');
      if (b) b.innerHTML = L.expanded ? '<i class="ph-bold ph-arrows-in"></i><span>축소</span>' : '<i class="ph-bold ph-arrows-out"></i><span>확대</span>';
      isRenderTabBody(key);
    }
    function isTabPage(key, d) { const L = isLs(key); L.page = Math.max(0, (L.page || 0) + d); isRenderTabBody(key); }
    document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; const f = document.querySelector('.is-tab-full'); if (f) { isTabExpand(f.dataset.listBox, false); } });
    function isTabEditing(key) { const b = isEl('isTabBody_' + key), a = document.activeElement; return !!(b && a && a.tagName === 'INPUT' && a.type !== 'checkbox' && b.contains(a)); }   // 비고 입력 중만 (체크박스 제외)
    function isTabPeerSel(key) { const m = new Map(); (isState.peers || []).forEach(p => { const ids = p.tsel && p.tsel[key]; if (p.name && p.name !== isState.me && Array.isArray(ids)) ids.forEach(id => { if (!m.has(id)) m.set(id, p.name); }); }); return m; }
    function isRenderTabBody(key) {
      const body = isEl('isTabBody_' + key); if (!body) return;
      if (isTabEditing(key)) { isLs(key).later = true; return; }      // 비고를 고치는 중이면 끝난 뒤에 다시 그림
      const L = isLs(key), all = L.rows, peerSel = isTabPeerSel(key);
      const pages = Math.max(1, Math.ceil(all.length / IS_TAB_PAGE));
      L.page = Math.min(L.page || 0, pages - 1);
      const paged = !L.expanded && all.length > IS_TAB_PAGE;
      const rows = paged ? all.slice(L.page * IS_TAB_PAGE, (L.page + 1) * IS_TAB_PAGE) : all;
      const pg = isEl('isTabPager_' + key);
      if (pg) {
        pg.classList.toggle('hidden', !paged);
        if (paged) pg.innerHTML = `<button type="button" onclick="isTabPage('${svEsc(key)}',-1)" ${L.page ? '' : 'disabled'} class="ios-btn-tap w-8 h-8 rounded-full bg-gray-100 text-gray-600 disabled:opacity-30"><i class="ph-bold ph-caret-left"></i></button><span class="text-[13px] font-bold text-gray-700 min-w-[64px] text-center">${L.page + 1} / ${pages}</span><button type="button" onclick="isTabPage('${svEsc(key)}',1)" ${L.page < pages - 1 ? '' : 'disabled'} class="ios-btn-tap w-8 h-8 rounded-full bg-gray-100 text-gray-600 disabled:opacity-30"><i class="ph-bold ph-caret-right"></i></button>`;
      }
      const sum = all.reduce((a, r) => a + (parseFloat(r.qty) || 0), 0);
      const meta = isEl('isTabMeta_' + key);
      const sub = (IS_SUB_LISTS[isTabSt.tab] ? (isAllTabs().find(t => t.id === isTabSt.tab) || {}).name + ' · ' : '');
      if (meta) meta.textContent = sub + (L.err ? `불러오지 못했어요: ${L.err}` : L.loading && !all.length ? '불러오는 중…' : `${all.length.toLocaleString()}행 · 수량 합계 ${sum.toLocaleString()}`);
      body.innerHTML = rows.length ? rows.map(r => `<tr class="border-t border-gray-100 ${L.checked.has(r.id) ? 'bg-blue-50/60' : peerSel.has(r.id) ? 'bg-orange-50/70' : ''}">
          <td class="px-2 py-2 text-center"><input type="checkbox" data-tab-check="${r.id}" ${L.checked.has(r.id) ? 'checked' : ''} class="w-3.5 h-3.5 align-middle"></td>
          <td class="px-2 py-2 font-mono text-[12px] text-gray-700 truncate">${svEsc(r.product_code || '')}</td>
          <td class="px-2 py-2 text-gray-900 font-semibold truncate" data-copy="${svEsc(r.product_name || '')}" title="누르면 제품명 복사">${peerSel.has(r.id) ? `<span class="mr-1 px-1.5 py-0.5 rounded-md text-white text-[12px] font-bold" style="background:${isColor(peerSel.get(r.id))}" title="${svEsc(peerSel.get(r.id))} 님이 체크함">${svEsc(isShort(peerSel.get(r.id)))}</span>` : ''}${svEsc(r.product_name || '')}</td>
          <td class="px-2 py-2 text-gray-600 truncate">${svEsc(r.temperature || '')}</td>
          <td class="px-2 py-2 text-right font-bold text-gray-900">${svEsc(r.qty || '')}</td>
          <td class="px-2 py-2 text-gray-700 truncate cursor-text hover:bg-blue-50/60" data-note-id="${r.id}" title="${svEsc(r.note || '눌러서 비고 입력')}">${r.note ? svEsc(r.note) : '<span class="text-gray-300">비고</span>'}</td></tr>`).join('')
        : `<tr><td colspan="6" class="py-10 text-center text-[13px] text-gray-400">${L.loading ? '불러오는 중…' : '아직 추가된 행이 없어요.'}</td></tr>`;
      const ca = document.querySelector(`[data-tab-all="${CSS.escape(key)}"]`); if (ca) { ca.checked = all.length > 0 && L.checked.size === all.length; ca.indeterminate = L.checked.size > 0 && L.checked.size < all.length; }
      const ob = isEl('isTabOutBtn_' + key); if (ob) { ob.disabled = !L.checked.size; ob.querySelector('span').textContent = L.checked.size ? `출고 (${L.checked.size})` : '출고'; }
    }
    // 제품명 칸 : 누르면 복사 (Ctrl+C 와 같음) · 드래그로 글자를 고르는 중이거나 마우스를 끌었으면 복사하지 않음
    let isCopyDown = null;
    isEl('isTabPane').addEventListener('pointerdown', (e) => { isCopyDown = e.target.closest('[data-list-body] td[data-copy]') ? { x: e.clientX, y: e.clientY } : null; });
    isEl('isTabPane').addEventListener('click', (e) => {
      const td = e.target.closest('[data-list-body] td[data-copy]'); if (!td || !isCopyDown) return;
      const moved = Math.abs(e.clientX - isCopyDown.x) > 4 || Math.abs(e.clientY - isCopyDown.y) > 4; isCopyDown = null;
      if (moved || e.detail > 1) return;                                   // 끌기 · 더블클릭(단어 선택)은 그대로
      const sel = window.getSelection && String(window.getSelection() || ''); if (sel.trim()) return;   // 글자를 고른 상태
      const t = td.dataset.copy; if (!t) return;
      const ok = () => showToastNotification('복사', `'${t}' 복사했어요.`, 'info');
      const legacy = () => { try { const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); ok(); } catch (er) {} };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, legacy); else legacy();
    });
    // 비고 칸 : 눌러서 바로 고치기 (Enter · 칸 밖 클릭 = 저장, Esc = 취소)
    isEl('isTabPane').addEventListener('click', (e) => {
      const td = e.target.closest('[data-note-id]'); if (!td || td.querySelector('input')) return;
      if (isNeedUser()) return;
      const id = +td.dataset.noteId, key = td.closest('[data-list-body]').dataset.listBody, L = isLs(key), r = L.rows.find(x => x.id === id); if (!r) return;
      td.innerHTML = `<input type="text" class="w-full px-1.5 py-1 rounded-md border border-[#007AFF] text-[13px] outline-none" value="${svEsc(r.note || '')}">`;
      const inp = td.querySelector('input'); inp.focus(); inp.select();
      let done = false;
      const finish = async (save) => {
        if (done) return; done = true;
        const v = inp.value.trim();
        if (save && v !== (r.note || '')) {
          const { error } = await supabaseClient.from(IS_TAB_ITEMS).update({ note: v || null }).eq('id', id);
          if (error) showToastNotification('비고 저장 실패', dbErrorMessage(error), 'warning');
          else { r.note = v || null; isBroadcast('tabitems', { tab: key }); }
        }
        inp.blur(); td.innerHTML = '';
        isLs(key).later = false; isRenderTabBody(key);
      };
      inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.isComposing || ev.keyCode === 229) return; if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
      inp.addEventListener('blur', () => finish(true));
    });
    isEl('isTabPane').addEventListener('change', (e) => {
      const all = e.target.closest('[data-tab-all]');
      if (all) { const k = all.dataset.tabAll, L = isLs(k); L.checked = all.checked ? new Set(L.rows.map(r => r.id)) : new Set(); isRenderTabBody(k); isTrack(); return; }
      const c = e.target.closest('[data-tab-check]'); if (!c) return;
      const k = c.closest('[data-list-body]').dataset.listBody, L = isLs(k), id = +c.dataset.tabCheck;
      if (c.checked) L.checked.add(id); else L.checked.delete(id);
      isTrack();
      isRenderTabBody(k);
    });

    // ----- 출고 : 출고일자 · 출고매장 입력 → 기록 남기고 목록에서 빼기 -----
    const isOut = { key: null, ids: [] };
    function isTabOut(key) {
      const L = isLs(key), ids = [...L.checked]; if (!ids.length) return;
      if (isNeedUser()) return;
      isOut.key = key; isOut.ids = ids;
      const items = L.rows.filter(r => ids.includes(r.id));
      isEl('isOutSub').textContent = `${isListName(key)} · ${ids.length}행 (수량 ${items.reduce((a, r) => a + (parseFloat(r.qty) || 0), 0).toLocaleString()})`;
      const many = items.some(r => (isQtyNum(r.qty) || 0) >= 2);
      isEl('isOutList').innerHTML = (many ? '<div class="text-[12px] font-bold text-[#FF9500] mb-1">수량이 2개 이상인 품목은 출고할 수량을 확인해 주세요.</div>' : '')
        + '<div class="space-y-1 max-h-[240px] overflow-y-auto">' + items.map(r => { const tot = isQtyNum(r.qty);
          return `<div class="flex items-center justify-between gap-2 text-[12px]"><span class="truncate text-gray-800 flex-1 min-w-0">${svEsc(r.product_name || r.product_code || '')}</span>${tot != null && tot >= 2
            ? `<span class="flex-none flex items-center gap-1"><input type="number" data-out-qty="${r.id}" min="1" max="${tot}" step="1" value="${tot}" class="w-[64px] px-1.5 py-1 rounded-lg bg-white border border-orange-300 text-[13px] font-bold text-center"><span class="text-gray-500">/ ${svEsc(r.qty)}</span></span>`
            : `<b class="flex-none">${svEsc(r.qty || '')}</b>`}</div>`; }).join('') + '</div>';
      isEl('isOutDate').value = isToday(); isEl('isOutStore').value = '';
      isEl('isOutSug').classList.add('hidden');
      isDlShow('isOutModal', true);
      setTimeout(() => isEl('isOutStore').focus(), 120);
    }
    function isCloseOut() { isDlShow('isOutModal', false); }
    let isOutSugT = 0, isOutSugSeq = 0;
    function isOutStoreInput() {
      clearTimeout(isOutSugT);
      const kw = isEl('isOutStore').value.trim(), box = isEl('isOutSug');
      if (!kw) { box.classList.add('hidden'); return; }
      isOutSugT = setTimeout(async () => {
        const seq = ++isOutSugSeq, like = `%${homeLikeEsc(kw)}%`, names = new Map();
        try { const { data } = await supabaseClient.from('store_master').select('store_code,store_name').ilike('store_name', like).limit(20); (data || []).forEach(x => names.set(x.store_name, x.store_code)); } catch (e) {}
        if (names.size < 5) { try { const { data } = await supabaseClient.from('dispatch_data').select('business_code,business_name').ilike('business_name', like).limit(40); (data || []).forEach(x => { if (!names.has(x.business_name)) names.set(x.business_name, x.business_code); }); } catch (e) {} }
        if (seq !== isOutSugSeq) return;
        const list = [...names.entries()].slice(0, 12);
        box.innerHTML = list.map(([n, c]) => `<button type="button" data-out-store="${svEsc(n)}" class="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-blue-50 border-b border-gray-100 last:border-0"><span class="flex-1 truncate text-[13px] font-semibold text-gray-900">${svEsc(n)}</span><span class="font-mono text-[12px] text-[#007AFF]">${svEsc(c || '')}</span></button>`).join('');
        box.classList.toggle('hidden', !list.length);
      }, 200);
    }
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-out-store]'); if (b) { isEl('isOutStore').value = b.dataset.outStore; isEl('isOutSug').classList.add('hidden'); } });
    const isQtyNum = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
    const isQtyFmt = (n) => String(Math.round(n * 1000) / 1000);
    async function isTabOutRun(key, ids, outDate, outStore, opts = {}) {     // 실제 출고 처리 (화면 · 때때 공용) · opts.via = 'ttaettae'
      const L = isLs(key);
      let items = L.rows.filter(r => ids.includes(r.id));
      if (items.length < ids.length) { const { data } = await supabaseClient.from(IS_TAB_ITEMS).select('*').in('id', ids); items = data || []; }
      if (!items.length) throw new Error('출고할 행을 찾지 못했어요.');
      const qmap = opts.qty || {}, outQty = new Map(), part = new Map();     // part : id → 남는 수량
      items.forEach(r => {
        const tot = isQtyNum(r.qty), n = qmap[r.id];
        if (tot != null && n != null && n > 0 && n < tot) { outQty.set(r.id, isQtyFmt(n)); part.set(r.id, isQtyFmt(tot - n)); }
        else outQty.set(r.id, r.qty);
      });
      const recs = items.map(r => ({ tab: key, product_code: r.product_code, product_name: r.product_name, temperature: r.temperature, qty: outQty.get(r.id), note: r.note || null, out_date: outDate, out_store: outStore, source_item_id: r.id, source_row_id: r.source_row_id || null, created_by: isState.me, via: opts.via || null }));
      const ins = await supabaseClient.from(IS_TAB_OUT).insert(recs).select('id');
      if (ins.error) throw ins.error;
      items.outIds = (ins.data || []).map(x => x.id);
      const fullIds = items.map(r => r.id).filter(id => !part.has(id));
      if (fullIds.length) { const del = await supabaseClient.from(IS_TAB_ITEMS).delete().in('id', fullIds); if (del.error) throw del.error; }
      for (const [id, left] of part) { const up = await supabaseClient.from(IS_TAB_ITEMS).update({ qty: left }).eq('id', id); if (up.error) throw up.error; }
      items.partial = part.size;
      L.rows = L.rows.filter(r => !fullIds.includes(r.id)).map(r => part.has(r.id) ? { ...r, qty: part.get(r.id) } : r); ids.forEach(id => L.checked.delete(id));
      isRenderTabBody(key);
      isBroadcast('tabitems', { tab: key });
      if (opts.via === 'ttaettae')                                     // 때때 처리 : 매장명, 제품명, 수량, 사유(비고) 한 줄씩
        isLog(items.map(r => ({ action: '출고', row_id: null, field_key: 'via:ttaettae', field: '', old_value: '', new_value: `${outStore}, ${r.product_name || r.product_code || ''}, ${outQty.get(r.id) || ''}, ${r.note || ''}`, row_label: `${isListName(key)} 차감이고 (${outDate})` })));
      else isLog([{ action: '출고', row_id: null, field_key: '', field: '', old_value: '', new_value: `${isListName(key)} ${items.length}행 출고${part.size ? ` (일부 ${part.size}행)` : ''} · ${outDate} ${outStore}`, row_label: '출고' }]);
      return items;
    }
    // 출고 원복 : 출고 기록을 목록으로 되돌리고 기록에서 뺌
    async function isTabOutUndo(outIds, opts = {}) {
      const { data, error } = await supabaseClient.from(IS_TAB_OUT).select('*').in('id', outIds);
      if (error) throw error;
      const recs = data || [];
      if (!recs.length) throw new Error('되돌릴 출고 기록을 찾지 못했어요. (이미 원복했을 수 있어요)');
      const srcIds = recs.map(r => r.source_item_id).filter(Boolean);
      const { data: still } = srcIds.length ? await supabaseClient.from(IS_TAB_ITEMS).select('id,qty').in('id', srcIds) : { data: [] };
      const live = new Map((still || []).map(x => [x.id, x]));
      const back = [];
      for (const r of recs) {
        const cur = r.source_item_id && live.get(r.source_item_id), a = isQtyNum(cur && cur.qty), b = isQtyNum(r.qty);
        if (cur && a != null && b != null) { const up = await supabaseClient.from(IS_TAB_ITEMS).update({ qty: isQtyFmt(a + b) }).eq('id', cur.id); if (up.error) throw up.error; cur.qty = isQtyFmt(a + b); }
        else back.push({ tab: r.tab, product_code: r.product_code, product_name: r.product_name, temperature: r.temperature, qty: r.qty, note: r.note, source_row_id: r.source_row_id, created_by: isState.me });
      }
      if (back.length) { const ins = await supabaseClient.from(IS_TAB_ITEMS).insert(back); if (ins.error) throw ins.error; }
      const del = await supabaseClient.from(IS_TAB_OUT).delete().in('id', recs.map(r => r.id));
      if (del.error) throw del.error;
      [...new Set(recs.map(r => r.tab))].forEach(k => { isBroadcast('tabitems', { tab: k }); if (isEl('isTabBody_' + k)) isLoadTabItems(k); });
      isLog(recs.map(r => ({ action: '원복', row_id: null, field_key: opts.via === 'ttaettae' ? 'via:ttaettae' : '', field: '', old_value: '', new_value: `${r.out_store || ''}, ${r.product_name || r.product_code || ''}, ${r.qty || ''}, ${r.note || ''}`, row_label: `${isListName(r.tab)} 출고 원복 (${r.out_date || ''})` })));
      return recs;
    }
    // ----- 출고취소 · 출고 기록 수정 (목록별) -----
    const omSt = { key: null, rows: [], checked: new Set(), q: '', date: '', loading: false };
    function omModalEl() {
      let m = isEl('omModal'); if (m) return m;
      m = document.createElement('div'); m.id = 'omModal';
      m.style.cssText = 'position:fixed;inset:0;z-index:46;background:rgba(0,0,0,.42);display:none;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = `<div style="background:#fff;border-radius:24px;width:100%;max-width:860px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden" class="shadow-2xl">
          <div class="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-orange-50 text-[#FF9500] flex items-center justify-center flex-none"><i class="ph-bold ph-arrow-counter-clockwise text-lg"></i></div>
            <div class="min-w-0 flex-1"><h3 class="text-[15px] font-bold text-gray-900">출고취소 · 출고 기록</h3><p id="omSub" class="text-[12px] text-gray-500 truncate"></p></div>
            <button type="button" onclick="omClose()" class="w-8 h-8 rounded-full bg-gray-100 text-gray-600 flex-none"><i class="ph-bold ph-x"></i></button>
          </div>
          <div class="px-5 py-2.5 flex gap-2 border-b border-gray-100">
            <input id="omQ" oninput="omSt.q=this.value.trim(); omRender()" placeholder="매장명 · 제품명 · 제품코드 검색" autocomplete="off" style="display:block" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-[13px]">
            <select id="omDate" onchange="omSt.date=this.value; omRender()" class="flex-none px-2 py-2 rounded-xl bg-gray-50 border border-gray-200 text-[13px]"></select>
          </div>
          <div class="flex-1 min-h-0 overflow-auto">
            <table class="w-full text-[13px] border-collapse" style="table-layout:fixed">
              <colgroup><col style="width:36px"><col style="width:96px"><col style="width:150px"><col><col style="width:70px"><col style="width:150px"><col style="width:64px"></colgroup>
              <thead class="bg-gray-50 sticky top-0 z-[1]"><tr class="text-[12px] text-gray-500">
                <th class="py-2 text-center"><input type="checkbox" id="omAll" onchange="omCheckAll(this.checked)" class="w-3.5 h-3.5 align-middle"></th>
                <th class="px-2 py-2 text-left">출고일자</th><th class="px-2 py-2 text-left">출고매장</th><th class="px-2 py-2 text-left">제품명</th><th class="px-2 py-2 text-right">수량</th><th class="px-2 py-2 text-left">비고</th><th></th>
              </tr></thead>
              <tbody id="omBody"></tbody>
            </table>
          </div>
          <div class="px-5 py-3 border-t border-gray-100 flex items-center gap-2">
            <span id="omInfo" class="text-[12px] text-gray-500 flex-1 min-w-0 truncate"></span>
            <button type="button" onclick="omClose()" class="ios-btn-tap px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[13px] font-bold">닫기</button>
            <button type="button" id="omUndoBtn" onclick="omUndo()" class="ios-btn-tap px-4 py-2.5 rounded-xl bg-[#FF3B30] text-white text-[13px] font-bold disabled:opacity-40" disabled>선택 출고취소</button>
          </div></div>`;
      xlModalGuard(m, omClose);
      m.firstElementChild.addEventListener('change', (e) => { const c = e.target.closest('[data-om-check]'); if (!c) return; const id = +c.dataset.omCheck; if (c.checked) omSt.checked.add(id); else omSt.checked.delete(id); omPaintFoot(); });
      m.firstElementChild.addEventListener('click', (e) => { const b = e.target.closest('[data-om-edit]'); if (b) omOpenEdit(+b.dataset.omEdit); });
      document.body.appendChild(m);
      return m;
    }
    async function isOpenOutMgr(key) {
      if (isNeedUser()) return;
      const m = omModalEl();
      omSt.key = key; omSt.rows = []; omSt.checked.clear(); omSt.q = ''; omSt.date = '';
      isEl('omQ').value = ''; isEl('omSub').textContent = `${isListName(key)} · 출고한 기록을 목록으로 되돌리거나(출고취소) 수정해요.`;
      m.style.display = 'flex';
      await omLoad();
    }
    function omClose() { const m = isEl('omModal'); if (m) m.style.display = 'none'; omCloseEdit(); }
    async function omLoad() {
      omSt.loading = true; omRender();
      const all = [];
      try {
        for (let from = 0; from < 5000; from += 1000) {
          const { data, error } = await supabaseClient.from(IS_TAB_OUT).select('*').eq('tab', omSt.key).order('out_date', { ascending: false }).order('id', { ascending: false }).range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
      } catch (e) { showToastNotification('출고 기록', dbErrorMessage(e), 'warning'); }
      omSt.rows = all; omSt.loading = false;
      omSt.checked = new Set([...omSt.checked].filter(id => all.some(r => r.id === id)));
      const dates = [...new Set(all.map(r => r.out_date).filter(Boolean))];
      if (omSt.date && !dates.includes(omSt.date)) omSt.date = '';
      isEl('omDate').innerHTML = `<option value="">전체 출고일 (${all.length}건)</option>` + dates.map(d => `<option value="${d}" ${d === omSt.date ? 'selected' : ''}>${d} (${all.filter(r => r.out_date === d).length}건)</option>`).join('');
      omRender();
    }
    function omView() {
      const q = omSt.q.toLowerCase();
      return omSt.rows.filter(r => (!omSt.date || r.out_date === omSt.date) && (!q || [r.out_store, r.product_name, r.product_code, r.note].some(v => String(v || '').toLowerCase().includes(q))));
    }
    function omRender() {
      const b = isEl('omBody'); if (!b) return;
      if (omSt.loading) { b.innerHTML = '<tr><td colspan="7" class="py-10 text-center text-gray-400">불러오는 중…</td></tr>'; omPaintFoot(); return; }
      const v = omView();
      b.innerHTML = v.length ? v.slice(0, 500).map(r => `<tr class="border-t border-gray-100 ${omSt.checked.has(r.id) ? 'bg-orange-50/60' : ''}">
          <td class="py-1.5 text-center"><input type="checkbox" data-om-check="${r.id}" ${omSt.checked.has(r.id) ? 'checked' : ''} class="w-3.5 h-3.5 align-middle"></td>
          <td class="px-2 py-1.5 font-mono text-[12px]">${svEsc(r.out_date || '')}</td>
          <td class="px-2 py-1.5 truncate font-semibold" title="${svEsc(r.out_store || '')}">${svEsc(r.out_store || '')}</td>
          <td class="px-2 py-1.5 truncate" title="${svEsc((r.product_code ? r.product_code + ' · ' : '') + (r.product_name || ''))}">${svEsc(r.product_name || r.product_code || '')}</td>
          <td class="px-2 py-1.5 text-right font-bold">${svEsc(r.qty || '')}</td>
          <td class="px-2 py-1.5 truncate text-gray-500" title="${svEsc(r.note || '')}">${svEsc(r.note || '')}</td>
          <td class="py-1.5 pr-2 text-right"><button type="button" data-om-edit="${r.id}" class="ios-btn-tap px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[#007AFF] text-[12px] font-bold">수정</button></td></tr>`).join('')
        : `<tr><td colspan="7" class="py-10 text-center text-gray-400">${omSt.rows.length ? '검색 결과가 없어요.' : '아직 출고 기록이 없어요.'}</td></tr>`;
      const all = isEl('omAll'); if (all) all.checked = v.length > 0 && v.every(r => omSt.checked.has(r.id));
      omPaintFoot(v.length);
    }
    function omPaintFoot(n) {
      const btn = isEl('omUndoBtn'), k = omSt.checked.size;
      if (btn) { btn.disabled = !k; btn.textContent = k ? `선택 출고취소 (${k})` : '선택 출고취소'; }
      const info = isEl('omInfo'); if (info && n != null) info.textContent = `${n}건 표시${n > 500 ? ' (최근 500건까지 보여요. 검색으로 좁혀 주세요)' : ''} · 출고취소하면 목록으로 되돌아가요.`;
    }
    function omCheckAll(on) { omView().slice(0, 500).forEach(r => on ? omSt.checked.add(r.id) : omSt.checked.delete(r.id)); omRender(); }
    function omUndo() {
      const ids = [...omSt.checked]; if (!ids.length) return;
      const recs = omSt.rows.filter(r => omSt.checked.has(r.id));
      showConfirmModal(async () => {
        showBusy('출고취소 중...');
        try { await isTabOutUndo(ids); omSt.checked.clear(); showToastNotification('출고취소', `${recs.length}건을 ${isListName(omSt.key)} 목록으로 되돌렸어요.`, 'success'); }
        catch (e) { showToastNotification('출고취소 실패', dbErrorMessage(e), 'warning'); }
        finally { hideBusy(); omLoad(); }
      }, '출고취소', `선택한 ${recs.length}건의 출고를 취소하고 목록으로 되돌릴까요? (같은 품목이 목록에 남아 있으면 수량을 합쳐요)`);
    }
    // 수정 창
    function omEditEl() {
      let m = isEl('omEdit'); if (m) return m;
      m = document.createElement('div'); m.id = 'omEdit';
      m.style.cssText = 'position:fixed;inset:0;z-index:47;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;padding:16px';
      const fld = (id, h, type, extra = '') => `<div><div class="text-[12px] font-bold text-gray-600 mb-1">${h}</div><input id="${id}" type="${type}" autocomplete="off" ${extra} style="display:block;width:100%" class="px-3 py-2 rounded-xl bg-white border border-gray-200 text-[14px]"></div>`;
      m.innerHTML = `<div style="background:#fff;border-radius:24px;width:100%;max-width:420px;display:flex;flex-direction:column;overflow:hidden" class="shadow-2xl">
          <div class="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-2"><div class="min-w-0 flex-1"><h3 class="text-[15px] font-bold text-gray-900">출고 기록 수정</h3><p id="omESub" class="text-[12px] text-gray-500 truncate"></p></div><button type="button" onclick="omCloseEdit()" class="w-8 h-8 rounded-full bg-gray-100 text-gray-600"><i class="ph-bold ph-x"></i></button></div>
          <div class="px-5 py-4 space-y-2.5">
            ${fld('omEDate', '출고일자', 'date')}
            <div><div class="text-[12px] font-bold text-gray-600 mb-1">출고매장</div><div style="position:relative"><input id="omEStore" type="text" autocomplete="off" oninput="omStoreInput()" style="display:block;width:100%" class="px-3 py-2 rounded-xl bg-white border border-gray-200 text-[14px]"><div id="omESug" class="hidden" style="position:absolute;left:0;right:0;top:100%;margin-top:4px;z-index:5;max-height:200px;overflow-y:auto;background:#fff;border:1px solid #E5E7EB;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.12)"></div></div></div>
            ${fld('omEQty', '수량', 'text', 'inputmode="decimal"')}
            <div id="omEQtyHint" class="text-[12px] text-gray-400 -mt-1"></div>
            ${fld('omENote', '비고', 'text')}
          </div>
          <div class="px-5 py-3 border-t border-gray-100 flex gap-2">
            <button type="button" onclick="omCloseEdit()" class="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[14px] font-bold">취소</button>
            <button type="button" onclick="omSaveEdit()" class="flex-[2] py-2.5 rounded-xl bg-[#007AFF] text-white text-[14px] font-bold">저장</button>
          </div></div>`;
      xlModalGuard(m, omCloseEdit);
      m.firstElementChild.addEventListener('input', (e) => { if (e.target.id === 'omEQty') omQtyHint(); });
      m.firstElementChild.addEventListener('click', (e) => { const b = e.target.closest('[data-om-store]'); if (b) { isEl('omEStore').value = b.dataset.omStore; isEl('omESug').classList.add('hidden'); } });
      document.body.appendChild(m);
      return m;
    }
    function omOpenEdit(id) {
      const r = omSt.rows.find(x => x.id === id); if (!r) return;
      const m = omEditEl(); m.dataset.id = id;
      isEl('omESub').textContent = `${r.product_name || r.product_code || ''}${r.product_code ? ' · ' + r.product_code : ''}`;
      isEl('omEDate').value = r.out_date || ''; isEl('omEStore').value = r.out_store || ''; isEl('omEQty').value = r.qty || ''; isEl('omENote').value = r.note || '';
      isEl('omESug').classList.add('hidden'); omQtyHint();
      m.style.display = 'flex'; setTimeout(() => isEl('omEQty').focus(), 40);
    }
    function omCloseEdit() { const m = isEl('omEdit'); if (m) m.style.display = 'none'; }
    function omQtyHint() {
      const m = isEl('omEdit'), r = m && omSt.rows.find(x => x.id === +m.dataset.id), h = isEl('omEQtyHint'); if (!r || !h) return;
      const a = isQtyNum(r.qty), b = isQtyNum(isEl('omEQty').value);
      h.textContent = a == null || b == null || a === b ? '수량을 줄이면 줄인 만큼 목록으로 되돌아가요. 늘리면 목록에 남은 같은 품목에서 더 빼요.'
        : b < a ? `${isQtyFmt(a - b)}개를 목록으로 되돌려요.` : `목록에 남은 같은 품목에서 ${isQtyFmt(b - a)}개를 더 빼요. (목록에 없으면 기록만 고쳐요)`;
    }
    let omSugT = 0;
    function omStoreInput() {
      clearTimeout(omSugT);
      const kw = isEl('omEStore').value.trim(), box = isEl('omESug');
      if (!kw) { box.classList.add('hidden'); return; }
      omSugT = setTimeout(async () => {
        const like = `%${homeLikeEsc(kw)}%`, names = new Map();
        omSt.rows.forEach(r => { if (r.out_store && r.out_store.includes(kw)) names.set(r.out_store, ''); });
        try { const { data } = await supabaseClient.from('store_master').select('store_code,store_name').ilike('store_name', like).limit(15); (data || []).forEach(x => names.set(x.store_name, x.store_code)); } catch (e) {}
        const list = [...names.entries()].slice(0, 12);
        box.innerHTML = list.map(([n, c]) => `<button type="button" data-om-store="${svEsc(n)}" class="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-blue-50 border-b border-gray-100 last:border-0"><span class="flex-1 truncate text-[13px] font-semibold text-gray-900">${svEsc(n)}</span><span class="font-mono text-[12px] text-[#007AFF]">${svEsc(c || '')}</span></button>`).join('');
        box.classList.toggle('hidden', !list.length);
      }, 200);
    }
    async function omSaveEdit() {
      const m = isEl('omEdit'), id = +m.dataset.id, r = omSt.rows.find(x => x.id === id); if (!r) return;
      const v = { out_date: isEl('omEDate').value, out_store: isEl('omEStore').value.trim() || '-', qty: isEl('omEQty').value.trim(), note: isEl('omENote').value.trim() || null };
      if (!v.out_date) { showToastNotification('입력 확인', '출고일자를 넣어 주세요.', 'warning'); return; }
      const a = isQtyNum(r.qty), b = isQtyNum(v.qty);
      if (!v.qty || (b != null && b <= 0)) { showToastNotification('입력 확인', '수량은 0보다 커야 해요. 전부 되돌리려면 출고취소를 써 주세요.', 'warning'); return; }
      showBusy('출고 기록 저장 중...');
      let note = '';
      try {
        if (a != null && b != null && a !== b) {
          const src = r.source_item_id ? ((await supabaseClient.from(IS_TAB_ITEMS).select('id,qty').eq('id', r.source_item_id)).data || [])[0] : null;
          const sq = src ? isQtyNum(src.qty) : null;
          if (b < a) {                                                       // 줄인 만큼 목록으로
            const back = a - b;
            if (src && sq != null) { const up = await supabaseClient.from(IS_TAB_ITEMS).update({ qty: isQtyFmt(sq + back) }).eq('id', src.id); if (up.error) throw up.error; }
            else { const ins = await supabaseClient.from(IS_TAB_ITEMS).insert({ tab: r.tab, product_code: r.product_code, product_name: r.product_name, temperature: r.temperature, qty: isQtyFmt(back), note: r.note, source_row_id: r.source_row_id, created_by: isState.me }); if (ins.error) throw ins.error; }
            note = ` · ${isQtyFmt(back)}개 목록으로 되돌림`;
          } else {                                                           // 늘린 만큼 목록에서 더 빼기
            const more = b - a;
            if (src && sq != null && sq >= more) {
              const q = sq - more === 0 ? await supabaseClient.from(IS_TAB_ITEMS).delete().eq('id', src.id) : await supabaseClient.from(IS_TAB_ITEMS).update({ qty: isQtyFmt(sq - more) }).eq('id', src.id);
              if (q.error) throw q.error; note = ` · 목록에서 ${isQtyFmt(more)}개 더 뺌`;
            } else note = ' · 목록에 남은 수량이 없어 기록만 고침';
          }
        }
        const up = await supabaseClient.from(IS_TAB_OUT).update(v).eq('id', id);
        if (up.error) throw up.error;
        const chg = [['출고일자', r.out_date, v.out_date], ['출고매장', r.out_store, v.out_store], ['수량', r.qty, v.qty], ['비고', r.note || '', v.note || '']].filter(x => String(x[1] ?? '') !== String(x[2] ?? ''));
        if (chg.length) isLog(chg.map(([f, o, n]) => ({ action: '출고 수정', row_id: null, field_key: '', field: f, old_value: String(o ?? ''), new_value: String(n ?? ''), row_label: `${isListName(r.tab)} · ${r.product_name || r.product_code || ''}` })));
        isBroadcast('tabitems', { tab: r.tab }); if (isEl('isTabBody_' + r.tab)) isLoadTabItems(r.tab);
        omCloseEdit();
        showToastNotification('출고 기록', `저장했어요.${note}`, 'success');
      } catch (e) { showToastNotification('저장 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); omLoad(); }
    }
    async function isOutSave() {
      const d = isEl('isOutDate').value, st = isEl('isOutStore').value.trim() || '-';     // 출고매장을 비우면 '-'
      if (!d) { isEl('isOutDate').focus(); return; }
      const qty = {};
      for (const inp of isEl('isOutList').querySelectorAll('[data-out-qty]')) {          // 몇 개 출고할지 (1 ~ 전체)
        const v = parseFloat(inp.value), max = parseFloat(inp.max);
        if (!(v > 0) || v > max) { showToastNotification('출고 수량', `출고 수량은 1 ~ ${max} 사이로 입력해 주세요.`, 'warning'); inp.focus(); return; }
        qty[+inp.dataset.outQty] = v;
      }
      showBusy('출고 처리 중...');
      try {
        const items = await isTabOutRun(isOut.key, isOut.ids, d, st, { qty });
        isCloseOut();
        showToastNotification('출고 완료', `${items.length}행을 ${st}(으)로 출고 처리했어요. (${d})${items.partial ? ` · ${items.partial}행은 일부만 출고하고 남은 수량은 목록에 그대로 있어요.` : ''}`, 'success');
      } catch (e) { showToastNotification('출고 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); }
    }
    // ----- 출고 기록 다운로드 (제품코드 · 제품명 · 온도 · 수량 · 출고일자 · 출고매장) -----
    async function isOutDownload(key) {
      if (typeof XLSX === 'undefined') { showToastNotification('다운로드 오류', '엑셀 기능을 불러오지 못했습니다.', 'warning'); return; }
      showBusy('출고 기록 불러오는 중...');
      try {
        const all = [];
        for (let from = 0; from < 50000; from += 1000) {
          const { data, error } = await supabaseClient.from(IS_TAB_OUT).select('*').eq('tab', key).order('out_date').order('id').range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        if (!all.length) { showToastNotification('다운로드', '아직 출고 기록이 없어요.', 'info'); return; }
        const aoa = [['제품코드', '제품명', '온도', '수량', '비고', '출고일자', '출고매장']].concat(all.map(r => { const q = parseFloat(r.qty); return [r.product_code || '', r.product_name || '', r.temperature || '', isNaN(q) ? (r.qty || '') : q, r.note || '', r.out_date || '', r.out_store || '']; }));
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 8 }, { wch: 8 }, { wch: 30 }, { wch: 12 }, { wch: 22 }];
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '출고 기록');
        XLSX.writeFile(wb, `${isListName(key).replace(/[\s\\/?*\[\]:→·]+/g, '_')}_출고기록_${isToday()}.xlsx`);
      } catch (e) { showToastNotification('다운로드 실패', dbErrorMessage(e), 'warning'); }
      finally { hideBusy(); }
    }
    // ========== 표 칸 너비 (홈화면 · 탭) : 머리글 오른쪽 끝을 끌어서 조절 → 모두에게 같이 적용 · 수정 기록 ==========
    const IS_COLW_KEY = 'issue_sheet_colw';
    const IS_TAB_COLS = [{ k: 'product_code', h: '제품코드', w: 110 }, { k: 'product_name', h: '제품명', w: 280 }, { k: 'temperature', h: '온도', w: 70 }, { k: 'qty', h: '수량', w: 80 }, { k: 'note', h: '비고', w: 220 }];
    const IS_HOME_W0 = Object.fromEntries(IS_COLS.map(c => [c.k, c.w]));
    let isColW = { home: {}, tab: {} };
    async function isLoadColW() {
      try {
        const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', IS_COLW_KEY).limit(1);
        const v = data && data[0] && data[0].value;
        isColW = { home: (v && v.home) || {}, tab: (v && v.tab) || {} };
      } catch (e) {}
      isApplyColW();
    }
    function isApplyColW() {
      IS_COLS.forEach(c => { const w = +isColW.home[c.k]; c.w = w >= 30 ? w : IS_HOME_W0[c.k]; });
      IS_TAB_COLS.forEach(c => { const w = +isColW.tab[c.k]; if (w >= 30) c.w = w; });
      if (isEl('isHead') && isEl('isHead').children.length) {
        const total = IS_GUT_W + IS_COLS.reduce((a, c) => a + c.w, 0);
        isEl('isCols').innerHTML = `<col style="width:${IS_GUT_W}px">` + IS_COLS.map(c => `<col style="width:${c.w}px">`).join('');
        isEl('isTable').style.minWidth = total + 'px';
        isPlaceEditor(); isDrawLayer();
      }
      document.querySelectorAll('[data-tabcols]').forEach(tc => { tc.innerHTML = `<col style="width:40px">` + IS_TAB_COLS.map(c => `<col style="width:${c.w}px">`).join(''); });
      document.querySelectorAll('[data-tabtable]').forEach(tt => { tt.style.width = (40 + IS_TAB_COLS.reduce((a, c) => a + c.w, 0)) + 'px'; });
    }
    function isStartResize(e, scope, key) {
      e.preventDefault(); e.stopPropagation();
      const list = scope === 'home' ? IS_COLS : IS_TAB_COLS;
      const col = list.find(c => c.k === key); if (!col) return;
      const x0 = e.clientX, w0 = col.w, z = isZoomOf(scope === 'home' ? 'home' : 'x');
      document.body.style.cursor = 'col-resize';
      const move = (ev) => { col.w = Math.max(36, Math.round(w0 + (ev.clientX - x0) / z)); isColW[scope][key] = col.w; isApplyColW(); };
      const up = async () => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        document.body.style.cursor = ''; isState.rszAt = Date.now();
        if (col.w === w0) return;
        try { await settingsSave([{ key: IS_COLW_KEY, value: isColW }]); } catch (err) { showToastNotification('너비 저장 실패', dbErrorMessage(err), 'warning'); return; }
        isBroadcast('colw', {});
        isLog([{ action: '수정', row_id: null, field_key: 'colw', field: `열 너비 · ${col.h}`, old_value: `${w0}px`, new_value: `${col.w}px`, row_label: scope === 'home' ? '표 크기 (홈화면)' : '표 크기 (탭)' }]);
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    }
    document.addEventListener('mousedown', (e) => {
      const h = e.target.closest('[data-rsz]'); if (!h) return;
      if (!(isLoggedIn && currentRole === 'office')) return;
      isStartResize(e, h.dataset.rszScope || 'home', h.dataset.rsz);
    }, true);

    // ========== 탭 : 수기등록 (제품정보 업로드에서 제품명 추천 → 제품코드 · 온도 자동) ==========
    const isMan = { pick: null, timer: 0, seq: 0 };
    function isOpenManual(key) {
      if (isNeedUser()) return;
      key = key || isTabSt.tab; if (!key) return;
      isMan.key = key; isMan.pick = null;
      isEl('isManTitle').textContent = `${isListName(key)} · 수기등록`;
      ['isManName', 'isManQty', 'isManNote'].forEach(id => { isEl(id).value = ''; });
      isEl('isManInfo').textContent = '제품명을 입력하면 제품정보 업로드에서 찾아 드려요.';
      isEl('isManSug').innerHTML = ''; isEl('isManSug').classList.add('hidden');
      isDlShow('isManModal', true);
      setTimeout(() => isEl('isManName').focus(), 120);
    }
    function isCloseManual() { isDlShow('isManModal', false); }
    function isManInput() {
      isMan.pick = null;
      isEl('isManInfo').textContent = '목록에서 제품을 고르면 제품코드 · 온도가 자동으로 채워져요.';
      clearTimeout(isMan.timer);
      const kw = isEl('isManName').value.trim();
      if (!kw) { isEl('isManSug').classList.add('hidden'); return; }
      isMan.timer = setTimeout(async () => {
        const seq = ++isMan.seq;
        let items = [];
        try {
          const like = `%${homeLikeEsc(kw)}%`;
          const { data } = await supabaseClient.from('product_master').select('product_code,product_name,temperature').or(`product_name.ilike.${like},product_code.ilike.${like}`).limit(30);
          items = data || [];
          if (!items.length) { const r = await supabaseClient.from('product_master').select('product_code,product_name,temperature').ilike('product_name', like).limit(30); items = r.data || []; }
        } catch (e) {}
        if (seq !== isMan.seq) return;
        isMan.items = items;
        const box = isEl('isManSug');
        box.innerHTML = items.length ? items.map((it, i) => `<button type="button" data-man="${i}" class="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-blue-50 border-b border-gray-100 last:border-0"><span class="flex-1 min-w-0 truncate text-[13px] font-semibold text-gray-900">${svEsc(it.product_name || '')}</span><span class="flex-none font-mono text-[12px] text-[#007AFF]">${svEsc(it.product_code || '')}</span><span class="flex-none text-[12px] text-gray-500">${svEsc(it.temperature || '')}</span></button>`).join('')
          : `<div class="px-3 py-2.5 text-[12px] text-gray-400">제품정보에서 '${svEsc(kw)}'${ibJosaWa(kw)} 맞는 제품이 없어요. 그대로 저장할 수도 있어요.</div>`;
        box.classList.remove('hidden');
      }, 200);
    }
    function isManChoose(i) {
      const it = (isMan.items || [])[i]; if (!it) return;
      isMan.pick = it;
      isEl('isManName').value = it.product_name || '';
      isEl('isManInfo').innerHTML = `제품코드 <b class="font-mono text-gray-900">${svEsc(it.product_code || '-')}</b> · 온도 <b class="text-gray-900">${svEsc(it.temperature || '-')}</b>`;
      isEl('isManSug').classList.add('hidden');
      isEl('isManQty').focus();
    }
    async function isManSave() {
      const name = isEl('isManName').value.trim(), qty = isEl('isManQty').value.trim();
      if (!name) { isEl('isManName').focus(); return; }
      if (!qty) { showToastNotification('수량 입력', '수량을 입력해 주세요.', 'warning'); isEl('isManQty').focus(); return; }
      const p = isMan.pick && isMan.pick.product_name === name ? isMan.pick : null;
      const tab = isMan.key;
      if (p && p.product_code) {                                        // 같은 목록에 같은 제품코드가 있으면 수량 합산
        const ex = await supabaseClient.from(IS_TAB_ITEMS).select('*').eq('tab', tab).eq('product_code', p.product_code).order('id').limit(1);
        const old = ex.data && ex.data[0];
        const a = old ? parseFloat(old.qty) : NaN, b = parseFloat(qty);
        if (old && !isNaN(a) && !isNaN(b)) {
          const sum = String(Math.round((a + b) * 1000) / 1000);
          const addNote = isEl('isManNote').value.trim();
          const note = addNote ? [old.note, addNote].filter(Boolean).join(' / ') : old.note;
          const { error } = await supabaseClient.from(IS_TAB_ITEMS).update({ qty: sum, note: note || null }).eq('id', old.id);
          if (error) { showToastNotification('등록 실패', dbErrorMessage(error), 'warning'); return; }
          isCloseManual(); isBroadcast('tabitems', { tab });
          isLog([{ action: '수정', row_id: null, field_key: '', field: '', old_value: `${old.product_name} ${old.qty}`, new_value: `${isListName(tab)} 수기등록 합산 · ${old.product_name} ${sum}`, row_label: '수기등록' }]);
          showToastNotification('수량 합산', `${old.product_name} ${old.qty} + ${qty} = ${sum}`, 'success');
          isLoadTabItems(tab);
          return;
        }
      }
      const { error } = await supabaseClient.from(IS_TAB_ITEMS).insert({ tab, product_code: p ? p.product_code : null, product_name: name, temperature: p ? p.temperature : null, qty, note: isEl('isManNote').value.trim() || null, created_by: isState.me });
      if (error) { showToastNotification('등록 실패', dbErrorMessage(error), 'warning'); return; }
      isCloseManual();
      isBroadcast('tabitems', { tab });
      isLog([{ action: '추가', row_id: null, field_key: '', field: '', old_value: '', new_value: `${isListName(tab)} 수기등록 · ${name} ${qty}`, row_label: '수기등록' }]);
      showToastNotification('등록 완료', `${name} ${qty}을(를) 등록했어요.`, 'success');
      isLoadTabItems(tab);
    }
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-man]'); if (b) isManChoose(+b.dataset.man); });

    // ========== 원앤원 재고 상자 (구분 입고 + / 출고 - · 파렛트 입고현황 천안 자동 기입) ==========
    const ON_TABLE = 'onenone_stock';
    const ON_COLS = [['kpp_n11', 'KPP N11'], ['kpp_n12', 'KPP N12'], ['aj_11a', 'AJ 11A'], ['aj_12a', 'AJ 12A'], ['kimchi_l', '김치 P박스(大)'], ['kimchi_s', '김치 P박스(小)'], ['kimchi_lid', '김치 P박스 뚜껑'], ['normal_box', '일반 P박스']];
    const onSt = { rows: [], err: '', loading: false, edit: null };
    async function onLoad() {
      onSt.loading = true;
      try {
        const all = [];
        for (let from = 0; from < 20000; from += 1000) {
          const { data, error } = await supabaseClient.from(ON_TABLE).select('*').order('entry_date', { ascending: false }).order('id', { ascending: false }).range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        onSt.rows = all; onSt.err = '';
      } catch (e) { onSt.err = dbErrorMessage(e); }
      onSt.loading = false;
      onRender();
    }
    const ON_PALLET = new Set(['kpp_n11', 'kpp_n12', 'aj_11a', 'aj_12a']);   // 파렛트 입고현황에서 자동으로 들어오는 칸
    function onRender() {
      const box = isEl('onStockBox'); if (!box) return;
      if (onSt.edit && box.contains(document.activeElement) && document.activeElement.closest('[data-on-edit]')) return;   // 고치는 중이면 다시 그리지 않음
      const today = isToday(), d = new Date();
      const lbl = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}(${'일월화수목금토'[d.getDay()]}) 기준 재고`;
      const sum = Object.fromEntries(ON_COLS.map(([k]) => [k, 0]));
      onSt.rows.forEach(r => { if (r.entry_date && r.entry_date > today) return; const sg = r.kind === '출고' ? -1 : 1; ON_COLS.forEach(([k]) => { sum[k] += sg * (+r[k] || 0); }); });
      const td = 'px-1 py-1.5 border border-gray-300 text-center', th = `${td} font-bold leading-tight`, hs = 'background:#44546A;color:#fff;white-space:normal;word-break:keep-all';
      const inp = 'inline-cell-input w-full px-1 py-1 rounded-md bg-white border border-gray-200 text-[12px]';
      const rowHtml = (r) => {
        const auto = !!r.source_pallet_id;
        if (onSt.edit === r.id) return `<tr data-on-edit="${r.id}" class="bg-blue-50/60">
          <td class="${td}">${auto ? svEsc(String(r.entry_date || '').slice(2).replace(/-/g, '.')) : `<input type="date" data-on-f="entry_date" value="${svEsc(r.entry_date || '')}" class="${inp}">`}</td>
          <td class="${td}">${auto ? `<b class="${r.kind === '출고' ? 'text-[#FF3B30]' : 'text-[#007AFF]'}">${svEsc(r.kind)}</b>` : `<select data-on-f="kind" class="${inp}"><option ${r.kind === '입고' ? 'selected' : ''}>입고</option><option ${r.kind === '출고' ? 'selected' : ''}>출고</option></select>`}</td>
          ${ON_COLS.map(([k]) => auto && ON_PALLET.has(k) ? `<td class="${td} bg-gray-50 text-gray-500" title="파렛트 입고현황에서 자동으로 들어온 값 (파렛트 입고현황에서 고쳐요)"><i class="ph-bold ph-lock-simple text-[10px] text-gray-400 mr-0.5"></i>${+r[k] ? (+r[k]).toLocaleString() : ''}</td>` : `<td class="${td}"><input type="number" min="0" inputmode="numeric" data-on-f="${k}" value="${+r[k] || ''}" class="${inp} text-center"></td>`).join('')}
          <td class="${td}"><input type="text" data-on-f="note" value="${svEsc(r.note || '')}" class="${inp}"></td>
          <td class="${td} whitespace-nowrap"><button type="button" onclick="onSaveEdit(${r.id})" class="px-1.5 py-0.5 rounded-md bg-[#007AFF] text-white text-[12px] font-bold">저장</button> <button type="button" onclick="onCancelEdit()" class="px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[12px] font-bold">취소</button></td></tr>`;
        return `<tr>
          <td class="${td}">${svEsc(String(r.entry_date || '').slice(2).replace(/-/g, '.'))}</td>
          <td class="${td} font-bold ${r.kind === '출고' ? 'text-[#FF3B30]' : 'text-[#007AFF]'}">${svEsc(r.kind)}</td>
          ${ON_COLS.map(([k]) => `<td class="${td}">${+r[k] ? (r.kind === '출고' ? '-' : '') + (+r[k]).toLocaleString() : ''}</td>`).join('')}
          <td class="${td} text-left text-[12px] text-gray-600 truncate" title="${svEsc(r.note || '')}">${auto ? '<span class="px-1 rounded bg-gray-100 text-gray-500 text-[12px] font-bold mr-1">자동</span>' : ''}${svEsc(r.note || '')}</td>
          <td class="${td} whitespace-nowrap"><button type="button" onclick="onStartEdit(${r.id})" class="text-[#007AFF] text-[12px] font-bold" title="${auto ? '김치 P박스 · 뚜껑 · 일반 P박스 · 비고만 고칠 수 있어요' : '수정'}">수정</button> <button type="button" onclick="onDel(${r.id})" class="text-[#FF3B30] text-[12px] font-bold" title="삭제">삭제</button></td></tr>`;
      };
      box.innerHTML = `
        <div class="flex items-center gap-2 mb-2 flex-wrap"><h4 class="text-[15px] font-bold text-gray-900">원앤원 재고</h4><span class="text-[12px] text-gray-500">입고 + · 출고 − · 파렛트(KPP · AJ)는 파렛트 입고현황(상하차지 천안)에서 자동으로 들어와요 · 김치 P박스 · 뚜껑 · 일반 P박스는 <b>수정</b>으로 고칠 수 있어요</span></div>
        <div class="overflow-x-auto rounded-xl">
          <table class="pallet-table w-full border-collapse min-w-[640px] text-[12px]" style="table-layout:fixed;width:100%;min-width:640px">
            <colgroup><col style="width:9%"><col style="width:6%">${ON_COLS.map(() => '<col style="width:7.5%">').join('')}<col style="width:15%"><col style="width:10%"></colgroup>
            <thead><tr style="${hs}">
              <th colspan="2" class="${th}" style="${hs}">구분</th>
              ${ON_COLS.map(([, h]) => `<th class="${th}" style="${hs}">${svEsc(h)}</th>`).join('')}
              <th class="${th}" style="${hs}">비고</th><th class="${th}" style="${hs}"></th>
            </tr></thead>
            <tbody>
              <tr style="background:#DDEBF7" class="font-bold text-black"><td colspan="2" class="${td} leading-tight">${lbl}</td>${ON_COLS.map(([k]) => `<td class="${td} ${sum[k] < 0 ? 'text-[#FF3B30]' : ''}">${sum[k].toLocaleString()}</td>`).join('')}<td class="${td}"></td><td class="${td}"></td></tr>
              <tr class="new-inline-row">
                <td class="${td}"><input type="date" id="onNewDate" value="${today}" class="${inp}"></td>
                <td class="${td}"><select id="onNewKind" class="${inp}"><option>입고</option><option>출고</option></select></td>
                ${ON_COLS.map(([k]) => `<td class="${td}"><input type="number" min="0" inputmode="numeric" data-on-new="${k}" class="${inp} text-center"></td>`).join('')}
                <td class="${td}"><input type="text" id="onNewNote" placeholder="비고" class="${inp}"></td>
                <td class="${td}"><button type="button" onclick="onAdd()" class="ios-btn-tap px-2 py-1 rounded-lg bg-[#007AFF] text-white text-[12px] font-bold">등록</button></td>
              </tr>
              ${onSt.rows.length ? onSt.rows.slice(0, 300).map(rowHtml).join('')
                : `<tr><td colspan="${ON_COLS.length + 4}" class="${td} text-gray-400 py-4">${onSt.err ? '불러오지 못했어요: ' + svEsc(onSt.err) : onSt.loading ? '불러오는 중…' : '아직 기록이 없어요.'}</td></tr>`}
            </tbody>
          </table>
        </div>`;
    }
    function onStartEdit(id) { if (isNeedUser()) return; onSt.edit = id; onRender(); const f = document.querySelector(`[data-on-edit="${id}"] input:not([type=date])`); if (f) f.focus(); }
    function onCancelEdit() { onSt.edit = null; onRender(); }
    async function onSaveEdit(id) {
      if (isNeedUser()) return;
      const r = onSt.rows.find(x => x.id === id), tr = document.querySelector(`[data-on-edit="${id}"]`); if (!r || !tr) return;
      const auto = !!r.source_pallet_id, patch = {};
      tr.querySelectorAll('[data-on-f]').forEach(el => {
        const k = el.dataset.onF;
        if (auto && (ON_PALLET.has(k) || k === 'entry_date' || k === 'kind')) return;          // 자동 칸은 그대로
        if (ON_COLS.some(([c]) => c === k)) patch[k] = Math.max(0, parseInt(el.value || '0', 10) || 0);
        else if (k === 'note') { patch.note = el.value.trim() || null; if (auto && patch.note !== (r.note || null)) patch.note_edited = true; }
        else if (k === 'entry_date') patch.entry_date = el.value || r.entry_date;
        else patch[k] = el.value;
      });
      const changed = Object.keys(patch).filter(k => k !== 'note_edited' && String(patch[k] ?? '') !== String(r[k] ?? ''));
      if (!changed.length) { onCancelEdit(); return; }
      const { error } = await supabaseClient.from(ON_TABLE).update(patch).eq('id', id);
      if (error) { showToastNotification('저장 실패', dbErrorMessage(error), 'warning'); return; }
      const nm = (k) => (ON_COLS.find(c => c[0] === k) || [k, { note: '비고', entry_date: '날짜', kind: '구분' }[k] || k])[1];
      isLog(changed.map(k => ({ action: '수정', row_id: null, field_key: '', field: `원앤원 재고 ${nm(k)}`, old_value: String(r[k] ?? ''), new_value: String(patch[k] ?? ''), row_label: `원앤원 재고 ${r.kind} (${r.entry_date || ''})` })));
      Object.assign(r, patch); onSt.edit = null;
      isBroadcast('onstock', {});
      showToastNotification('저장 완료', '원앤원 재고를 고쳤어요.', 'success');
      onRender();
    }
    async function onAdd() {
      if (isNeedUser()) return;
      const row = { entry_date: isEl('onNewDate').value || isToday(), kind: isEl('onNewKind').value, note: isEl('onNewNote').value.trim() || null, created_by: isState.me };
      let any = false;
      document.querySelectorAll('[data-on-new]').forEach(i => { const v = parseInt(i.value || '0', 10) || 0; row[i.dataset.onNew] = Math.max(0, v); if (v) any = true; });
      if (!any) { showToastNotification('수량 입력', '한 칸 이상 수량을 입력해 주세요.', 'warning'); return; }
      const { error } = await supabaseClient.from(ON_TABLE).insert(row);
      if (error) { showToastNotification('등록 실패', dbErrorMessage(error), 'warning'); return; }
      isBroadcast('onstock', {});
      isLog([{ action: '추가', row_id: null, field_key: '', field: '', old_value: '', new_value: `원앤원 재고 ${row.kind} (${row.entry_date})`, row_label: '원앤원 재고' }]);
      onLoad();
    }
    function onDel(id) {
      const r = onSt.rows.find(x => x.id === id); if (!r) return;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from(ON_TABLE).delete().eq('id', id);
        if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); return; }
        isBroadcast('onstock', {}); onLoad();
      }, '재고 기록 삭제', `${svEsc(r.entry_date || '')} ${svEsc(r.kind)} 기록을 삭제할까요?${r.source_pallet_id ? '<br><span style="color:#8E8E93">파렛트 입고현황에서 자동으로 들어온 기록이에요. 파렛트 기록을 다시 저장하면 다시 들어와요.</span>' : ''}`);
    }
    // 파렛트 입고현황 → 원앤원 재고 (상하차지 천안 · KPP N11/N12 · AJ 11A/12A만)
    async function palletSyncOnenone(recs, deletedIds) {
      if (!supabaseClient) return;
      try {
        if (deletedIds && deletedIds.length) await supabaseClient.from(ON_TABLE).delete().in('source_pallet_id', deletedIds.map(String));
        for (const r of (recs || [])) {
          if (!r || r.id == null) continue;
          const sum = (+r.kppN11 || 0) + (+r.kppN12 || 0) + (+r.aj11A || 0) + (+r.aj12A || 0);
          const kind = r.type === '입고' ? '입고' : (r.type === '출고' || r.type === '반납') ? '출고' : null;
          if (!String(r.location || '').includes('천안') || !kind || !sum) { await supabaseClient.from(ON_TABLE).delete().eq('source_pallet_id', String(r.id)); continue; }
          const row = { entry_date: r.date || null, kind, kpp_n11: +r.kppN11 || 0, kpp_n12: +r.kppN12 || 0, aj_11a: +r.aj11A || 0, aj_12a: +r.aj12A || 0,
                        note: `파렛트 ${r.type}${r.carNum && r.carNum !== '-' ? ' · ' + r.carNum : ''}${r.note && r.note !== '-' ? ' · ' + r.note : ''}`, source_pallet_id: String(r.id), created_by: r.worker || null };
          const { data: ex } = await supabaseClient.from(ON_TABLE).select('id,note_edited').eq('source_pallet_id', String(r.id)).limit(1);
          if (ex && ex[0] && ex[0].note_edited) delete row.note;           // 사람이 고친 비고는 그대로
          await supabaseClient.from(ON_TABLE).upsert(row, { onConflict: 'source_pallet_id' });
        }
      } catch (e) { console.warn('원앤원 재고 자동 기입 실패(무시):', e); }
    }
    // ========== 인수인계 탭 (엑셀 시트처럼 · 인쇄) ==========
    //  A 11.00 / B 19.20 / C 41.25 / D 56.40, 1행 18.75 · 2~4행 30 · 내용행 기본 200(pt, 사용자가 조절)
    //  A2 출고일 · B2 =TODAY()+1 · C2:D2 밀양센터 주간 → 야간 인수인계 / A4 순번 · 5행부터 번호 + B:D 병합 내용
    const HO_TABLE = 'handover_items';
    const HO_COLS_PX = [11, 19.2, 41.25, 56.4].map(w => Math.floor(w * 7 + 5));
    const HO_W = HO_COLS_PX.reduce((a, b) => a + b, 0);
    const hoPt = (pt) => Math.round(pt * 4 / 3);                   // pt → px
    // 일요일은 배송이 없어 인수인계도 월~토만 사용 : 일요일이면 dir 방향(+1 월요일 / -1 토요일)으로 넘김
    function hoIsSun(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return !!m && new Date(+m[1], +m[2] - 1, +m[3]).getDay() === 0; }
    function hoSkipSun(iso, dir) { if (!hoIsSun(iso)) return iso; const x = new Date(iso + 'T00:00:00'); x.setDate(x.getDate() + (dir < 0 ? -1 : 1)); return ibIso(x); }
    const hoTomorrow = () => hoSkipSun(ibToday(1), 1);
    const hoSt = { date: null, rows: [], zoom: 0, edit: null, loading: false, remote: new Map(), later: false, msel: new Set(), anchor: null };
    function hoFmtOf(r) { const v = r && r.fmt; return { c: v && v.c === 'red' ? 'red' : '', b: !!(v && v.b), a: v && v.a === 'l' ? 'l' : 'c', r: (v && Array.isArray(v.r)) ? v.r : [] }; }
    function hoFmtPack(f) { const o = {}; if (f.c) o.c = f.c; if (f.b) o.b = 1; if (f.a === 'l') o.a = 'l'; if (f.r && f.r.length) o.r = f.r; return Object.keys(o).length ? o : null; }
    function hoCellHtml(r) {
      const t = String(r.content || ''), f = hoFmtOf(r);
      if (!f.r.length) return svEsc(t);
      const a = isRunsToFlags(f.r, t.length); let h = '', s = 0;
      for (let i = 1; i <= t.length; i++) if (i === t.length || a[i] !== a[s]) { const seg = svEsc(t.slice(s, i)), fl = a[s]; h += fl ? `<span style="${fl.includes('r') ? 'color:#FF0000;' : ''}${fl.includes('b') ? 'font-weight:800;' : ''}">${seg}</span>` : seg; s = i; }
      return h;
    }
    // 서식 바꾸기 (특이사항 홈화면과 같은 방식 : 칸 전체 / 드래그한 글자)
    function hoApplyRange(f, oldT, T, a, b, kind, val) {
      let flags = isRunsToFlags(isRebaseRuns(f.r, oldT, T), T.length);
      if (kind === 'color' && f.c === 'red' && val !== 'red') { flags = flags.map(x => isFlagSet(x, 'r', true)); f.c = ''; }
      if (kind === 'bold' && f.b) { flags = flags.map(x => isFlagSet(x, 'b', true)); f.b = false; }
      if (kind === 'bold') { const all = flags.slice(a, b).every(x => x.includes('b')); for (let i = a; i < b; i++) flags[i] = isFlagSet(flags[i], 'b', !all); }
      else for (let i = a; i < b; i++) flags[i] = isFlagSet(flags[i], 'r', val === 'red');
      f.r = isFlagsToRuns(flags);
      return f;
    }
    // 머리말 제목 : app_settings 'handover_titles' = [{ from: 'YYYY-MM-DD', t: '제목' }] · 그 출고일 이전에 정한 것 중 가장 최근
    const HO_TITLE_KEY = 'handover_titles', HO_TITLE_DEFAULT = '밀양센터 주간 → 야간 인수인계';
    let HO_TITLES = [], hoTitlesLoaded = false;
    async function hoLoadTitles(force) {
      if (hoTitlesLoaded && !force) return HO_TITLES;
      try { const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', HO_TITLE_KEY).limit(1); const v = data && data[0] && data[0].value; HO_TITLES = Array.isArray(v) ? v.filter(x => x && x.from && x.t) : []; hoTitlesLoaded = true; } catch (e) {}
      return HO_TITLES;
    }
    function hoTitleFor(d) { const l = HO_TITLES.filter(x => x.from <= d).sort((a, b) => a.from < b.from ? -1 : 1); return l.length ? l[l.length - 1].t : HO_TITLE_DEFAULT; }
    function hoEditTitle(td) {
      if (td.querySelector('input')) return;
      const d = hoSt.date || hoTomorrow(), cur = hoTitleFor(d);
      td.innerHTML = `<input type="text" class="ho-noprint" style="width:100%;font:inherit;text-align:center;border:2px solid #007AFF;border-radius:6px;padding:2px 6px;outline:none" value="${svEsc(cur)}">`;
      const inp = td.querySelector('input'); inp.focus(); inp.select();
      let done = false;
      const finish = async (save) => {
        if (done) return; done = true;
        const v = inp.value.trim();
        if (save && v && v !== cur) {
          const from = ibToday(0);
          await hoLoadTitles(true);
          const list = HO_TITLES.filter(x => x.from !== from).concat([{ from, t: v }]).sort((a, b) => a.from < b.from ? -1 : 1);
          const res = await dbRun('인수인계 머리말 저장', async () => { await settingsSave([{ key: HO_TITLE_KEY, value: list }]); });
          if (res.ok) {
            HO_TITLES = list; isBroadcast('hotitle', {});
            isLog([{ action: '수정', row_id: null, field_key: '', field: '인수인계 머리말', old_value: cur, new_value: `${v} (${from}부터)`, row_label: '인수인계 머리말' }]);
            showToastNotification('머리말 수정', `${from} 출고일부터 '${v}'(으)로 나와요. 지난 날짜는 그대로예요.`, 'success');
          }
        }
        hoRenderSheet();
      };
      inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.isComposing || ev.keyCode === 229) return; if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
      inp.addEventListener('blur', () => finish(true));
    }
    // 그 출고일에 아무 행이 없으면 기본 6칸을 만듦 (두 사람이 동시에 열어도 한 번만 : is_default + 고유 색인)
    const HO_DEFAULTS_KEY = 'handover_defaults';
    let HO_DEFAULTS = ['●용차정보\n\n', '●차감이고\n\n', '', '', '', ''];
    let hoDefLoaded = false;
    async function hoLoadDefaults(force) {
      if (hoDefLoaded && !force) return HO_DEFAULTS;
      try {
        const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', HO_DEFAULTS_KEY).limit(1);
        const v = data && data[0] && data[0].value;
        if (Array.isArray(v)) HO_DEFAULTS = v.map(x => String(x ?? ''));
        hoDefLoaded = true;
      } catch (e) {}
      return HO_DEFAULTS;
    }
    // 기본칸 팝업 : 새 출고일을 처음 열 때 만들어지는 칸 (추가 · 수정 · 삭제 · 순서)
    let hoDefDraft = [];
    async function hoOpenDefaults() {
      await hoLoadDefaults(true);
      hoDefDraft = HO_DEFAULTS.slice();
      hoRenderDefaults();
      isDlShow('hoDefModal', true);
    }
    function hoCloseDefaults() { isDlShow('hoDefModal', false); }
    function hoRenderDefaults() {
      isEl('hoDefList').innerHTML = hoDefDraft.map((v, i) => `<div class="flex gap-2 items-start">
          <span class="flex-none w-7 h-7 mt-1 rounded-lg bg-gray-100 text-[12px] font-bold text-gray-600 flex items-center justify-center">${i + 1}</span>
          <textarea data-hodef="${i}" rows="3" placeholder="빈칸" class="flex-1 min-w-0 px-3 py-2 bg-gray-100 rounded-xl text-[13px] border border-gray-200 outline-none focus:bg-white focus:ring-2 focus:ring-blue-200 resize-y">${svEsc(v)}</textarea>
          <div class="flex flex-col gap-1 flex-none">
            <button type="button" onclick="hoDefMove(${i},-1)" ${i ? '' : 'disabled'} class="w-7 h-7 rounded-lg bg-white border border-gray-200 text-gray-500 disabled:opacity-30" title="위로"><i class="ph-bold ph-caret-up"></i></button>
            <button type="button" onclick="hoDefMove(${i},1)" ${i < hoDefDraft.length - 1 ? '' : 'disabled'} class="w-7 h-7 rounded-lg bg-white border border-gray-200 text-gray-500 disabled:opacity-30" title="아래로"><i class="ph-bold ph-caret-down"></i></button>
            <button type="button" onclick="hoDefDel(${i})" class="w-7 h-7 rounded-lg bg-white border border-gray-200 text-[#FF3B30]" title="삭제"><i class="ph-bold ph-x"></i></button>
          </div></div>`).join('') || '<div class="py-4 text-center text-[13px] text-gray-400">기본칸이 없어요. (새 출고일은 빈 시트로 시작해요)</div>';
      isEl('hoDefCount').textContent = `${hoDefDraft.length}칸`;
    }
    const hoDefSync = () => { isEl('hoDefList').querySelectorAll('[data-hodef]').forEach(t => { hoDefDraft[+t.dataset.hodef] = t.value; }); };
    function hoDefAdd() { hoDefSync(); hoDefDraft.push(''); hoRenderDefaults(); const t = isEl('hoDefList').querySelectorAll('[data-hodef]'); if (t.length) t[t.length - 1].focus(); }
    function hoDefDel(i) { hoDefSync(); hoDefDraft.splice(i, 1); hoRenderDefaults(); }
    function hoDefMove(i, d) { hoDefSync(); const j = i + d; if (j < 0 || j >= hoDefDraft.length) return; [hoDefDraft[i], hoDefDraft[j]] = [hoDefDraft[j], hoDefDraft[i]]; hoRenderDefaults(); }
    async function hoDefSave() {
      hoDefSync();
      const res = await dbRun('인수인계 기본칸 저장', async () => { await settingsSave([{ key: HO_DEFAULTS_KEY, value: hoDefDraft }]); });
      if (!res.ok) return;
      HO_DEFAULTS = hoDefDraft.slice(); hoDefLoaded = true;
      isBroadcast('hodefaults', {});
      isLog([{ action: '수정', row_id: null, field_key: '', field: '인수인계 기본칸', old_value: '', new_value: `${HO_DEFAULTS.length}칸`, row_label: '인수인계 기본칸' }]);
      hoCloseDefaults();
      showToastNotification('기본칸 저장', `다음에 새 출고일을 열면 ${HO_DEFAULTS.length}칸으로 시작해요. (이미 만든 날짜는 그대로)`, 'success');
    }
    async function hoEnsureDefaults(d) {
      try {
        const { count } = await supabaseClient.from(HO_TABLE).select('id', { count: 'exact', head: true }).eq('out_date', d);
        if (count) return false;
        await hoLoadDefaults();
        if (!HO_DEFAULTS.length) return false;
        const rows = HO_DEFAULTS.map((c, i) => ({ out_date: d, content: c, fmt: { b: 1 }, height_pt: 200, sort_order: i + 1, is_default: true, created_by: isState.me || null }));
        const { error } = await supabaseClient.from(HO_TABLE).insert(rows);
        if (!error) isBroadcast('handover', {});
        return !error;
      } catch (e) { return false; }
    }
    async function hoLoad(remote) {
      if (!hoSt.date) hoSt.date = hoTomorrow();
      if (hoIsSun(hoSt.date)) hoSt.date = hoSkipSun(hoSt.date, 1);
      const d = hoSt.date;
      if (!remote) { hoSt.loading = true; await hoEnsureDefaults(d); }
      let rows = null;
      try {
        const { data, error } = await supabaseClient.from(HO_TABLE).select('*').eq('out_date', d).order('sort_order', { ascending: true }).order('id', { ascending: true }).limit(500);
        if (error) throw error;
        rows = data || []; hoSt.err = '';
      } catch (e) { hoSt.err = dbErrorMessage(e); }
      hoSt.loading = false;
      if (d !== hoSt.date) return;
      if (rows && hoSt.edit) {                                         // 내가 고치는 중 : 다른 행만 그 자리에서 바꿈 (입력 · 한글 조합이 끊기지 않게)
        const same = rows.length === hoSt.rows.length && rows.every((r, i) => r.id === hoSt.rows[i].id);
        if (!same) { hoSt.later = true; return; }                       // 행이 늘거나 줄면 편집을 마친 뒤 다시 그림
        rows.forEach((r, i) => { if (r.id === hoSt.edit.id) { hoSt.rows[i].content = r.content; hoSt.rows[i].fmt = r.fmt; return; } hoSt.rows[i] = r; hoPatchCell(r.id); });
        return;
      }
      if (rows) hoSt.rows = rows;
      hoRenderSheet();
    }
    // 다른 사람이 입력 중인 내용 (저장 전) : 칸에 바로 보여 줌
    let hoTypeT = null;
    function hoSendType(done) {
      const ed = hoSt.edit; if (!ed && !done) return;
      clearTimeout(hoTypeT);
      const send = () => isBroadcast('hotype', { cid: isState.cid, name: isState.me, date: hoSt.date, id: (ed || done).id, text: done ? '' : ed.el.value, done: !!done });
      if (done) send(); else hoTypeT = setTimeout(send, 150);
    }
    function hoOnType(p) {
      if (!p || !p.cid || p.cid === isState.cid || p.date !== hoSt.date) return;
      [...hoSt.remote.entries()].forEach(([id, v]) => { if (v.cid === p.cid && id !== p.id) { hoSt.remote.delete(id); hoPatchCell(id); } });
      if (p.done) hoSt.remote.delete(p.id); else hoSt.remote.set(p.id, { cid: p.cid, name: p.name, text: String(p.text || ''), at: Date.now() });
      hoPatchCell(p.id);
      const hp = isEl('hoPeers'); if (hp) hp.innerHTML = hoPeersHtml();
    }
    function hoDropRemote(cid) { [...hoSt.remote.entries()].forEach(([id, v]) => { if (v.cid === cid) { hoSt.remote.delete(id); hoPatchCell(id); } }); }
    function hoPeersHtml() {
      const ps = isTabPeers('handover'); if (!ps.length) return '';
      return '<span class="text-gray-400">같이 보는 중</span> ' + ps.map(p => { const typing = [...hoSt.remote.values()].some(v => v.name === p.name); return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-white text-[12px] font-bold" style="background:${isColor(p.name)}">${svEsc(p.name)}${typing ? ' · 입력 중' : ''}</span>`; }).join(' ');
    }
    function hoCellInner(r) {                                          // 칸 안쪽 내용 (다른 사람이 입력 중이면 그 글)
      const rm = hoSt.remote.get(r.id);
      if (rm) return `${svEsc(rm.text) || '<span style="color:#C7C7CC;font-weight:400">…</span>'}`;
      return hoCellHtml(r) || '<span style="color:#C7C7CC;font-weight:400">내용을 입력하세요</span>';
    }
    function hoPatchCell(id) {                                         // 한 칸만 다시 그리기
      if (hoSt.edit && hoSt.edit.id === id) return;
      const r = hoSt.rows.find(x => x.id === id), cell = document.querySelector(`[data-ho-cell="${id}"]`);
      if (!r || !cell) return;
      const f = hoFmtOf(r), rm = hoSt.remote.get(id), tr = cell.closest('tr'), hpx = hoPt(+r.height_pt || 200);
      if (tr) tr.style.height = hpx + 'px';
      cell.style.minHeight = (hpx - 14) + 'px';
      cell.style.color = f.c ? '#FF0000' : ''; cell.style.fontWeight = f.b ? '800' : '400';
      cell.style.outline = rm ? `2px solid ${isColor(rm.name)}` : ''; cell.style.outlineOffset = rm ? '2px' : '';
      const inner = cell.firstElementChild; if (inner) { inner.style.textAlign = f.a === 'l' ? 'left' : 'center'; inner.innerHTML = hoCellInner(r); }
      let tag = cell.parentElement.querySelector('.ho-rtag');
      if (rm) { if (!tag) { tag = document.createElement('div'); tag.className = 'ho-rtag ho-noprint'; Object.assign(tag.style, { position: 'absolute', right: '6px', top: '4px', zIndex: 6, padding: '1px 7px', borderRadius: '6px', color: '#fff', fontSize: '12px', fontWeight: '700', pointerEvents: 'none' }); cell.parentElement.appendChild(tag); } tag.style.background = isColor(rm.name); tag.textContent = `${rm.name} 입력 중`; }
      else if (tag) tag.remove();
    }
    function hoRenderPane() {
      if (!hoSt.date) hoSt.date = hoTomorrow();
      isEl('isTabPane').innerHTML = `
        <div class="bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-3 sm:p-4 flex flex-col min-h-0">
          <div id="hoBar" class="flex items-center gap-2 flex-wrap mb-3 sticky top-0 z-[30] bg-white -mx-3 sm:-mx-4 -mt-3 sm:-mt-4 px-3 sm:px-4 pt-3 sm:pt-4 pb-2 rounded-t-[22px]" style="position:sticky;top:0;z-index:30;background:#fff">
            <div class="w-9 h-9 rounded-xl bg-blue-50 text-[#007AFF] flex items-center justify-center"><i class="ph-bold ph-clipboard-text text-lg"></i></div>
            <div class="min-w-0"><h3 class="text-[15px] font-bold text-gray-900 tracking-tight">인수인계</h3><p id="hoMeta" class="text-[12px] text-gray-500"></p><div id="hoPeers" class="text-[12px] mt-0.5 flex flex-wrap gap-1 items-center"></div></div>
            <div class="ml-auto flex items-center gap-1.5 flex-wrap">
              <div class="flex items-center gap-0.5 bg-gray-100 rounded-xl p-0.5"><button type="button" onclick="hoMoveDate(-1)" class="ios-btn-tap w-8 h-8 rounded-lg hover:bg-white"><i class="ph-bold ph-caret-left"></i></button><input type="date" id="hoDate" onchange="hoSetDate(this.value)" class="bg-transparent text-[13px] font-bold px-1 w-[124px]"><button type="button" onclick="hoMoveDate(1)" class="ios-btn-tap w-8 h-8 rounded-lg hover:bg-white"><i class="ph-bold ph-caret-right"></i></button></div>
              <button type="button" onclick="hoOpenImport('all')" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-[#007AFF] text-[13px] font-bold flex items-center gap-1" title="다른 날짜의 인수인계 전체를 복사해 와요"><i class="ph-bold ph-download-simple"></i>불러오기</button>
              <div class="relative">
                <button type="button" id="hoColorBtn" onmousedown="event.preventDefault()" onclick="hoToggleColorMenu()" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-800 text-[13px] font-bold flex items-center gap-1" title="글자색"><span class="font-extrabold leading-none border-b-[3px] border-[#FF3B30] px-0.5">A</span>글자색</button>
                <div id="hoColorMenu" onmousedown="event.preventDefault()" class="hidden absolute right-0 top-full mt-1.5 z-[45] w-[232px] bg-white rounded-2xl border border-gray-200 shadow-2xl p-2.5 space-y-2">
                  <div><div class="flex justify-between text-[12px] font-bold text-gray-400 px-0.5 mb-1"><span>드래그한 글자 · 없으면 칸 전체</span></div>
                    <div class="grid grid-cols-3 gap-1.5"><button type="button" onclick="hoToggleColorMenu(false); hoFormat('color','black')" class="py-1.5 rounded-lg bg-gray-100 text-[12px] font-bold text-gray-900">검정</button><button type="button" onclick="hoToggleColorMenu(false); hoFormat('color','red')" class="py-1.5 rounded-lg bg-red-50 text-[12px] font-bold text-[#FF3B30]">빨강</button><button type="button" onclick="hoToggleColorMenu(false); hoFormat('bold')" class="py-1.5 rounded-lg bg-gray-100 text-[12px] font-extrabold text-gray-900">굵게</button></div></div>
                  <p class="text-[12px] text-gray-400 leading-snug px-0.5">내용 칸을 눌러 글자를 드래그한 뒤 고르세요. 굵게는 <b>Ctrl+B</b>.</p>
                </div>
              </div>
              <div class="flex items-center gap-0.5 bg-white border border-gray-200 rounded-xl p-0.5" title="정렬 : 편집 중인 칸">
                <button type="button" onmousedown="event.preventDefault()" onclick="hoFormat('align','')" class="ios-btn-tap w-8 h-[30px] rounded-lg text-gray-700 hover:bg-gray-100 flex items-center justify-center" title="왼쪽 맞춤"><svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 3h12M2 6.5h8M2 10h12M2 13.5h8"/></svg></button>
                <button type="button" onmousedown="event.preventDefault()" onclick="hoFormat('align','c')" class="ios-btn-tap w-8 h-[30px] rounded-lg text-gray-700 hover:bg-gray-100 flex items-center justify-center" title="가운데 맞춤"><svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 3h12M4 6.5h8M2 10h12M4 13.5h8"/></svg></button>
              </div>
              <button type="button" onclick="hoOpenDefaults()" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-[13px] font-bold flex items-center gap-1" title="새 출고일에 자동으로 만들어지는 칸"><i class="ph-bold ph-list-numbers"></i>기본칸</button>
              <button type="button" onclick="hoOpenDrv()" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-[13px] font-bold flex items-center gap-1" title="@ 로 부르는 기사 이름 · 배차에 없는 이름 직접 추가"><i class="ph-bold ph-address-book"></i>기사 이름</button>
              <button type="button" onclick="hoAdd()" class="ios-btn-tap px-3 py-2 rounded-xl bg-white border border-gray-200 text-[#007AFF] text-[13px] font-bold flex items-center gap-1"><i class="ph-bold ph-plus"></i>행 추가</button>
              <label class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-100 text-[12px] font-semibold text-gray-600" title="인쇄 배율 (자동이면 글이 잘리지 않게 맞춤)">배율 <input type="range" id="hoZoom" min="40" max="100" step="1" oninput="hoSetZoom(this.value)" class="w-[80px] accent-[#007AFF]"><span id="hoZoomTxt" class="w-[60px]"></span></label>
              <button type="button" onclick="hoSetZoom(0)" class="ios-btn-tap px-2.5 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-[12px] font-bold">자동</button>
              <button type="button" onclick="hoPrint()" class="ios-btn-tap px-3.5 py-2 rounded-xl bg-[#007AFF] text-white text-[13px] font-bold flex items-center gap-1"><i class="ph-bold ph-printer"></i>인쇄</button>
            </div>
          </div>
          <div id="hoSelBar" style="position:sticky;top:var(--ho-bar-h,64px);z-index:29" class="hidden mb-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 text-[13px]"><b data-n class="text-[#007AFF]"></b><span class="text-gray-500">글자색 · 정렬 버튼이 고른 칸 모두에 적용돼요.</span><button type="button" onclick="hoSelDelete()" class="ml-auto ios-btn-tap px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[#FF3B30] font-bold">선택 삭제</button><button type="button" onclick="hoSelClear()" class="ios-btn-tap px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-gray-700 font-bold">선택 해제</button></div>
          <div class="overflow-auto rounded-xl border border-gray-200 bg-[#F2F2F7] p-3 flex-1 min-h-0"><div id="hoSheet" class="relative mx-auto bg-white shadow-sm" style="width:${HO_W}px"></div></div>
          <p class="mt-2 text-[12px] text-gray-400">내용 칸을 눌러 바로 적어요. Shift+클릭(범위) · Alt/Ctrl+클릭(하나씩)으로 여러 칸을 골라 한 번에 서식 · 정렬 · 삭제할 수 있어요. 제목을 누르면 머리말을 고칠 수 있어요. 글자를 드래그한 뒤 글자색(검정 · 빨강 · 굵게, Ctrl+B)으로 서식을, 정렬 버튼으로 왼쪽 · 가운데 맞춤을 바꿀 수 있어요. 행 아래쪽 끝을 끌면 높이가 바뀌어요. 파란 점선은 인쇄할 때 쪽이 나뉘는 위치예요.</p>
        </div>`;
      isEl('hoDate').value = hoSt.date;
      isZoomApply();
      hoRenderSheet();
      hoLoadTitles().then(() => hoRenderSheet());
      hoLoad();
    }
    function hoSheetHtml(print) {
      const d = hoSt.date || hoTomorrow(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d), wk = m ? '일월화수목금토'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : '';
      const bd = 'border:1px solid #000;';
      const cell = (st, html) => `<td style="${st}">${html}</td>`;
      const rows = hoSt.rows;
      const ttl = 'font-size:18pt;font-weight:700;';
      let h = `<table style="width:${HO_W}px;${print ? 'margin:0 auto;' : ''}border-collapse:collapse;table-layout:fixed;font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;color:#000">
        <colgroup>${HO_COLS_PX.map(w => `<col style="width:${w}px">`).join('')}</colgroup>
        <thead data-ho-head style="display:table-header-group"><tr style="height:${hoPt(18.75)}px"><td colspan="4"></td></tr>
        <tr style="height:${hoPt(30)}px">${cell(`${ttl}text-align:center;vertical-align:middle`, '출고일')}${cell(`${ttl}text-align:center;vertical-align:middle`, m ? `${+m[2]}/${+m[3]}(${wk})` : '')}<td colspan="2" ${print ? '' : 'data-ho-title title="눌러서 머리말 고치기 (오늘 출고일부터 적용)"'} style="${ttl}text-align:center;vertical-align:middle;position:relative;${print ? '' : 'cursor:pointer;'}">${svEsc(hoTitleFor(d))}${print ? '' : '<i class="ph-bold ph-pencil-simple ho-noprint" style="font-size:12pt;color:#C7C7CC;margin-left:6px"></i>'}</td></tr>
        <tr style="height:${hoPt(30)}px"><td colspan="4"></td></tr>
        <tr style="height:${hoPt(30)}px">${cell(`${rows.length ? bd : ''}font-size:14pt;font-weight:700;text-align:center;vertical-align:middle`, '순번')}<td colspan="3" style="${rows.length ? bd : ''}font-size:14pt;font-weight:700;text-align:center;vertical-align:middle">내용</td></tr></thead><tbody>`;
      rows.forEach((r, i) => {
        const f = hoFmtOf(r), hpx = hoPt(+r.height_pt || 200);
        const editing = !print && hoSt.edit && hoSt.edit.id === r.id;
        h += `<tr data-ho-row="${r.id}" style="height:${hpx}px;break-inside:avoid;page-break-inside:avoid">
          <td style="${bd}font-size:14pt;font-weight:700;text-align:center;vertical-align:middle;position:relative">${i + 1}${print ? '' : `<button type="button" data-ho-del="${r.id}" class="ho-noprint rounded-full bg-gray-100 text-gray-400 hover:bg-red-50 hover:text-[#FF3B30]" style="position:absolute;left:4px;top:4px;width:24px;height:24px;font-size:11px" title="이 행 삭제"><i class="ph-bold ph-x"></i></button><button type="button" data-ho-imp="${r.id}" class="ho-noprint bg-blue-50 text-[#007AFF] hover:bg-blue-100 font-bold" style="position:absolute;left:4px;right:4px;bottom:6px;padding:4px 2px;border-radius:8px;font-size:10.5px;line-height:1.25;white-space:normal;word-break:keep-all" title="다른 날짜에서 이 칸 내용만 불러오기">개별 불러오기</button>`}</td>
          <td colspan="3" style="${bd}position:relative;vertical-align:middle;padding:6px 10px;${!print && hoSt.msel.has(r.id) ? 'background:#E8F1FF;box-shadow:inset 0 0 0 2px #007AFF;' : ''}">
            <div ${print ? '' : `data-ho-cell="${r.id}"`} style="min-height:${hpx - 14}px;font-size:18pt;line-height:1.35;white-space:pre-wrap;word-break:break-all;${f.c ? 'color:#FF0000;' : ''}${f.b ? 'font-weight:800;' : 'font-weight:400;'}${print ? '' : 'cursor:text;'}display:flex;align-items:center"><div style="width:100%;text-align:${f.a === 'l' ? 'left' : 'center'}">${editing ? '' : print ? hoCellHtml(r) : hoCellInner(r)}</div></div>
            ${print ? '' : `<div data-ho-rsz="${r.id}" class="ho-noprint" style="position:absolute;left:0;right:0;bottom:-4px;height:8px;cursor:row-resize;z-index:10" title="끌어서 높이 조절"></div>`}
          </td></tr>`;
      });
      return h + '</tbody></table>';
    }
    const HO_HEAD_PT = 18.75 + 30 + 30 + 30, HO_PAGE_ROWS = 5, HO_ROW_PT = 200;
    const HO_PAGE_H = 297 / 25.4 * 96 * 0.985;                         // A4 높이(px) · 반올림 여유
    function hoAutoZoom() {                                            // 쪽 너비 · 머리말 + 기본 5칸이 한 장 · 가장 큰 행도 한 장에 들어가도록
      const pageW = (210 / 25.4 - 0.2) * 96;
      let z = Math.min(pageW / HO_W, HO_PAGE_H / (hoPt(HO_HEAD_PT) + HO_PAGE_ROWS * hoPt(HO_ROW_PT) + 8));
      const sheet = isEl('hoSheet'), head = hoPt(HO_HEAD_PT);
      if (sheet) sheet.querySelectorAll('tr[data-ho-row]').forEach(tr => { const h = tr.getBoundingClientRect().height / (hoSt.viewZoom || 1); if ((h + head) * z > HO_PAGE_H) z = HO_PAGE_H / (h + head); });
      return Math.max(0.3, Math.min(1, z));
    }
    function hoZoom() { const auto = hoAutoZoom(); return hoSt.zoom ? Math.min(hoSt.zoom / 100, auto) : auto; }   // 수동 배율도 잘리지 않게 보정
    const print_ = false;
    function hoRenderSheet() {
      const sheet = isEl('hoSheet'); if (!sheet) return;
      sheet.innerHTML = hoSheetHtml(false) + (hoSt.rows.length ? '' : `<div class="ho-noprint py-6 text-center text-[13px] text-gray-400">${hoSt.loading ? '불러오는 중…' : hoSt.err ? '불러오지 못했어요: ' + svEsc(hoSt.err) : "'행 추가'를 눌러 인수인계 내용을 적어 주세요."}</div>`);
      const meta = isEl('hoMeta'); if (meta) meta.textContent = `출고일 ${hoSt.date} · ${hoSt.rows.length}건`;
      // 쪽 나뉨 위치 (인쇄 배율 기준)
      const z = hoZoom(), pageH = HO_PAGE_H / z;
      const hd = sheet.querySelector('[data-ho-head]'), headH = hd ? hd.offsetHeight : 0;
      let used = headH; const marks = [];
      sheet.querySelectorAll('tr[data-ho-row]').forEach(tr => { const h = tr.offsetHeight; if (used + h > pageH && used > headH) { marks.push(tr.offsetTop); used = headH; } used += h; });
      sheet.querySelectorAll('.ho-pagebreak').forEach(e => e.remove());
      marks.forEach(my => sheet.insertAdjacentHTML('beforeend', `<div class="ho-pagebreak ho-noprint absolute left-0 right-0 border-t-2 border-dashed border-[#007AFF]/60 pointer-events-none" style="top:${my}px"></div>`));
      const zr = isEl('hoZoom'), zt = isEl('hoZoomTxt');
      if (zr) zr.value = Math.round(z * 100);
      if (zt) zt.textContent = `${Math.round(z * 100)}%${hoSt.zoom ? '' : ' 자동'}`;
      if (hoSt.edit) hoOpenEditor(hoSt.edit.id, true);
      if (!print_) hoSt.remote.forEach((v, id) => hoPatchCell(id));
      const hp = isEl('hoPeers'); if (hp) hp.innerHTML = hoPeersHtml();
      const hb = isEl('hoBar'); if (hb) isEl('isTabPane').style.setProperty('--ho-bar-h', hb.offsetHeight + 'px');
      const sb = isEl('hoSelBar'); if (sb) { sb.classList.toggle('hidden', !hoSt.msel.size); sb.querySelector('[data-n]').textContent = `${hoSt.msel.size}칸 선택됨`; }
    }
    function hoSetZoom(v) { hoSt.zoom = +v || 0; hoRenderSheet(); }
    function hoSetDate(v, dir) {
      if (!v) return;
      if (hoIsSun(v)) { v = hoSkipSun(v, dir || 1); if (!dir) showToastNotification('인수인계', '일요일은 배송이 없어 월요일로 이동했어요.', 'info'); }
      hoCommitEdit(); hoSt.date = v; hoSt.remote.clear(); hoSt.msel.clear(); hoSt.anchor = null; hoLoad();
      const el = isEl('hoDate'); if (el && el.value !== v) el.value = v;
    }
    function hoMoveDate(d) { const x = new Date((hoSt.date || hoTomorrow()) + 'T00:00:00'); x.setDate(x.getDate() + d); hoSetDate(hoSkipSun(ibIso(x), d), d); }
    async function hoAdd(content, fmt, sourceRowId, date) {
      if (isNeedUser()) return null;
      const d = date || hoSt.date || hoTomorrow();
      await hoEnsureDefaults(d);                                       // 자료등록으로 먼저 들어와도 기본 6칸 다음에 붙도록
      const { data: last } = await supabaseClient.from(HO_TABLE).select('sort_order').eq('out_date', d).order('sort_order', { ascending: false }).limit(1);
      const so = ((last && last[0] && +last[0].sort_order) || 0) + 1;
      const row = { out_date: d, content: content || '', fmt: fmt === undefined ? { b: 1 } : fmt, height_pt: 200, sort_order: so, source_row_id: sourceRowId || null, created_by: isState.me };
      const { data, error } = await supabaseClient.from(HO_TABLE).insert(row).select().single();
      if (error) { showToastNotification('인수인계 추가 실패', dbErrorMessage(error), 'warning'); return null; }
      isBroadcast('handover', {});
      if (isState.tab === 'handover' && d === hoSt.date) { hoSt.rows.push(data); hoRenderSheet(); if (!content) hoOpenEditor(data.id); }
      return data;
    }
    async function hoSave(id, patch) {
      const { error } = await supabaseClient.from(HO_TABLE).update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) { showToastNotification('인수인계 저장 실패', dbErrorMessage(error), 'warning'); return false; }
      const r = hoSt.rows.find(x => x.id === id); if (r) Object.assign(r, patch);
      isBroadcast('handover', {});
      return true;
    }
    // 기사 이름 목록 (구간차량 관리 배차 자료 전체 기간 · 이름 중복 제외 · 가나다순 · 가장 최근 차량번호)
    let hoDrivers = null;
    async function hoLoadDrivers() {
      if (hoDrivers) return hoDrivers;
      const by = new Map();
      try {
        for (let from = 0; from < 60000; from += 1000) {
          const { data, error } = await supabaseClient.from('dispatch_data').select('driver_name,vehicle_no,delivery_date').not('driver_name', 'is', null).order('delivery_date', { ascending: false }).range(from, from + 999);
          if (error) break;
          (data || []).forEach(r => { const n = String(r.driver_name || '').trim(); if (n && !by.has(n)) by.set(n, String(r.vehicle_no || '')); else if (n && !by.get(n) && r.vehicle_no) by.set(n, String(r.vehicle_no)); });
          if (!data || data.length < 1000) break;
        }
      } catch (e) {}
      hoAutoDrivers = [...by.entries()].map(([name, car]) => ({ name, car4: (String(car).replace(/\D/g, '').slice(-4)) }));
      // 직접 추가한 이름 (app_settings · ho_manual_drivers) : 같은 이름이 배차에 있으면 직접 입력한 차량번호를 우선
      const manual = await hoLoadManualDrivers();
      const map = new Map(hoAutoDrivers.map(d => [d.name, d]));
      manual.forEach(m => { const n = String(m.name || '').trim(); if (!n) return; const prev = map.get(n); map.set(n, { name: n, car4: m.car4 || (prev && prev.car4) || '', memo: m.memo || '', manual: true }); });
      hoDrivers = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      return hoDrivers;
    }
    let hoAutoDrivers = [];
    const HO_MANUAL_KEY = 'ho_manual_drivers';
    async function hoLoadManualDrivers() {
      try { const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', HO_MANUAL_KEY).maybeSingle(); return Array.isArray(data && data.value) ? data.value : []; }
      catch (e) { return []; }
    }
    // ---- @ 기사 이름 직접 추가 팝업 ----
    let hoDrvDraft = [];
    async function hoOpenDrv(prefill) {
      hoDrivers = null; await hoLoadDrivers();
      hoDrvDraft = (await hoLoadManualDrivers()).map(m => ({ name: m.name || '', car4: m.car4 || '', memo: m.memo || '' }));
      if (prefill) hoDrvDraft.push({ name: prefill, car4: '', memo: '' });
      hoRenderDrv();
      isDlShow('hoDrvModal', true);
      if (prefill) setTimeout(() => { const t = isEl('hoDrvList').querySelectorAll('[data-hodrv-car]'); if (t.length) t[t.length - 1].focus(); }, 80);
    }
    function hoCloseDrv() { isDlShow('hoDrvModal', false); }
    function hoRenderDrv() {
      const opts = hoAutoDrivers.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(d => `<option value="${svEsc(d.name)}">${svEsc(d.name)} (${svEsc(d.car4 || '----')})</option>`).join('');
      isEl('hoDrvList').innerHTML = hoDrvDraft.map((d, i) => `<div class="rounded-2xl border border-gray-200 bg-gray-50/60 p-2.5">
          <div class="flex gap-2 items-center">
            <input data-hodrv-name="${i}" value="${svEsc(d.name)}" maxlength="20" placeholder="이름" class="flex-1 min-w-0 px-3 py-2 bg-white rounded-xl text-[14px] font-bold border border-gray-200 outline-none focus:ring-2 focus:ring-blue-200">
            <input data-hodrv-car="${i}" value="${svEsc(d.car4)}" maxlength="4" inputmode="numeric" placeholder="차량 4자리" class="w-[92px] flex-none px-3 py-2 bg-white rounded-xl text-[14px] font-mono border border-gray-200 outline-none focus:ring-2 focus:ring-blue-200">
            <button type="button" onclick="hoDrvDel(${i})" class="flex-none w-8 h-8 rounded-lg bg-white border border-gray-200 text-[#FF3B30]" title="삭제"><i class="ph-bold ph-x"></i></button>
          </div>
          <div class="flex gap-2 items-center mt-1.5">
            <input data-hodrv-memo="${i}" value="${svEsc(d.memo)}" maxlength="40" placeholder="메모 (예: 홍길동 기사 배우자 · 같은 차량)" class="flex-1 min-w-0 px-3 py-1.5 bg-white rounded-xl text-[12px] border border-gray-200 outline-none">
            <select onchange="hoDrvCopy(${i}, this.value); this.value=''" class="flex-none w-[150px] px-2 py-1.5 bg-white rounded-xl text-[12px] border border-gray-200 text-gray-600"><option value="">같은 차량 기사 고르기</option>${opts}</select>
          </div></div>`).join('') || '<div class="py-6 text-center text-[13px] text-gray-400">직접 추가한 이름이 없어요.<br>배차에 없는 기사(예: 부부가 함께 운송하는 경우 배우자)를 추가하세요.</div>';
      isEl('hoDrvCount').textContent = `직접 추가 ${hoDrvDraft.length}명`;
      isEl('hoDrvMeta').textContent = `배차 업로드에서 자동으로 불러오는 기사 ${hoAutoDrivers.length}명 + 여기서 직접 추가한 이름이 @ 목록에 함께 나와요.`;
    }
    const hoDrvSync = () => { const L = isEl('hoDrvList'); hoDrvDraft.forEach((d, i) => { const g = k => L.querySelector(`[data-hodrv-${k}="${i}"]`); if (g('name')) d.name = g('name').value.trim(); if (g('car')) d.car4 = g('car').value.replace(/\D/g, '').slice(0, 4); if (g('memo')) d.memo = g('memo').value.trim(); }); };
    function hoDrvAdd() { hoDrvSync(); hoDrvDraft.push({ name: '', car4: '', memo: '' }); hoRenderDrv(); const t = isEl('hoDrvList').querySelectorAll('[data-hodrv-name]'); if (t.length) t[t.length - 1].focus(); }
    function hoDrvDel(i) { hoDrvSync(); hoDrvDraft.splice(i, 1); hoRenderDrv(); }
    function hoDrvCopy(i, name) {                                         // 같은 차량 기사 → 차량번호 4자리 · 메모 채우기
      if (!name) return; hoDrvSync();
      const d = hoAutoDrivers.find(x => x.name === name); if (!d) return;
      hoDrvDraft[i].car4 = d.car4 || ''; if (!hoDrvDraft[i].memo) hoDrvDraft[i].memo = `${name} 기사와 같은 차량`;
      hoRenderDrv();
    }
    async function hoDrvSave() {
      hoDrvSync();
      const seen = new Set(), list = [];
      for (const d of hoDrvDraft) {
        if (!d.name) continue;
        if (seen.has(d.name)) { showToastNotification('기사 이름', `'${d.name}' 이름이 두 번 들어 있어요.`, 'warning'); return; }
        seen.add(d.name); list.push({ name: d.name, car4: d.car4 || '', memo: d.memo || '' });
      }
      const res = await dbRun('기사 이름 저장', async () => { await settingsSave([{ key: HO_MANUAL_KEY, value: list }]); });
      if (!res.ok) return;
      hoDrivers = null;
      isBroadcast('hodrivers', {});
      isLog([{ action: '수정', row_id: null, field_key: '', field: '인수인계 기사 이름', old_value: '', new_value: `직접 추가 ${list.length}명`, row_label: '인수인계 @ 기사 이름' }]);
      hoCloseDrv();
      showToastNotification('기사 이름 저장', `직접 추가한 이름 ${list.length}명이 @ 목록에 나와요.`, 'success');
    }
    const hoMention = { list: [], idx: 0, token: null };
    function hoMentionToken(ta) {                                      // 커서 앞 '@이름' 조각
      const pos = ta.selectionStart; if (pos !== ta.selectionEnd) return null;
      const m = ta.value.slice(0, pos).match(/@([^\s@()]{0,20})$/);
      return m ? { start: pos - m[0].length, end: pos, q: m[1] } : null;
    }
    function hoMentionBox(ta) {
      let box = isEl('hoMentionBox');
      if (!box) { box = document.createElement('div'); box.id = 'hoMentionBox'; box.className = 'ho-noprint'; Object.assign(box.style, { position: 'absolute', left: '8px', bottom: '8px', zIndex: 20, maxHeight: '220px', overflowY: 'auto', minWidth: '220px', background: '#fff', border: '1px solid #E5E7EB', borderRadius: '12px', boxShadow: '0 10px 30px rgba(0,0,0,.18)', fontSize: '13px' }); box.addEventListener('mousedown', (e) => { const ad = e.target.closest('[data-ho-add]'); if (ad) { e.preventDefault(); const q = hoMention.token ? hoMention.token.q : ''; box.remove(); hoOpenDrv(q || undefined); return; } const it = e.target.closest('[data-ho-m]'); if (it) { e.preventDefault(); hoMentionPick(+it.dataset.hoM); } }); }
      if (box.parentElement !== ta.parentElement) ta.parentElement.appendChild(box);
      return box;
    }
    async function hoMentionUpdate(ta) {
      const tk = hoMentionToken(ta);
      const box = isEl('hoMentionBox');
      if (!tk) { hoMention.token = null; if (box) box.remove(); return; }
      const all = await hoLoadDrivers();
      const q = tk.q;
      hoMention.list = all.filter(d => !q || d.name.includes(q)).slice(0, 30);
      hoMention.token = tk; hoMention.idx = 0; hoMention.ta = ta;
      const b = hoMentionBox(ta);
      const addLink = `<div data-ho-add="1" style="padding:7px 10px;cursor:pointer;color:#007AFF;font-size:12px;font-weight:700;border-top:1px solid #F3F4F6">+ ${q ? `'${svEsc(q)}' ` : ''}기사 이름 직접 추가</div>`;
      b.innerHTML = (hoMention.list.length ? `<div style="padding:6px 10px 4px;font-size:12px;font-weight:700;color:#9CA3AF">기사 (배차 업로드 · 직접 추가)</div>` + hoMention.list.map((d, i) => `<div data-ho-m="${i}" style="padding:6px 10px;cursor:pointer;display:flex;gap:8px;align-items:center;${i === hoMention.idx ? 'background:#EEF5FF' : ''}" title="${svEsc(d.memo || '')}"><b style="flex:1">${svEsc(d.name)}${d.manual ? ' <span style="font-size:12px;font-weight:700;color:#AF52DE;background:#F5EEFC;padding:1px 5px;border-radius:6px">직접</span>' : ''}</b><span style="color:#007AFF;font-family:monospace">${svEsc(d.car4 || '----')}</span></div>`).join('')
        : `<div style="padding:8px 10px;color:#9CA3AF;font-size:12px">'${svEsc(q)}' 기사를 찾지 못했어요.</div>`) + addLink;
    }
    function hoMentionPick(i) {
      const d = hoMention.list[i], tk = hoMention.token, ta = hoMention.ta; if (!d || !tk || !ta) return false;
      const ins = `@${d.name}(${d.car4 || '0000'})`;
      ta.value = ta.value.slice(0, tk.start) + ins + ta.value.slice(tk.end);
      const p = tk.start + ins.length; ta.setSelectionRange(p, p);
      hoMention.token = null; const box = isEl('hoMentionBox'); if (box) box.remove();
      ta.focus();
      return true;
    }
    function hoOpenEditor(id, keep) {
      const r = hoSt.rows.find(x => x.id === id); if (!r) return;
      const cell = document.querySelector(`[data-ho-cell="${id}"]`); if (!cell) return;
      const old = hoSt.edit && hoSt.edit.el && hoSt.edit.id === id ? hoSt.edit.el : null;
      const ta = old || document.createElement('textarea');
      const hadFocus = !!old && document.activeElement === old, ss = old ? old.selectionStart : 0, se = old ? old.selectionEnd : 0;
      if (!old) { ta.value = r.content || ''; ta.spellcheck = false; }
      const f = hoFmtOf(r);
      Object.assign(ta.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', padding: '6px 10px', border: '2px solid #007AFF', outline: 'none', resize: 'none', background: '#fff', fontSize: '18pt', lineHeight: '1.35', fontWeight: f.b ? '800' : '400', color: f.c ? '#FF0000' : '#000', textAlign: f.a === 'l' ? 'left' : 'center', fontFamily: 'inherit', zIndex: 5 });
      if (ta.parentElement !== cell.parentElement) cell.parentElement.appendChild(ta);
      if (hadFocus && document.activeElement !== ta) { ta.focus({ preventScroll: true }); try { ta.setSelectionRange(ss, se); } catch (e) {} }
      hoSt.edit = { id, el: ta, orig: old && hoSt.edit ? hoSt.edit.orig : (r.content || '') };
      if (!old) {
        phraseAttach(ta, { below: true });
        ta.addEventListener('input', () => { hoMentionUpdate(ta); hoSendType(); });
        ta.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) hoMentionUpdate(ta); });
        ta.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.isComposing || e.keyCode === 229) return;
          if (hoMention.token && hoMention.ta === ta) {                  // @기사 추천 목록 조작
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = hoMention.list.length; if (n) { hoMention.idx = (hoMention.idx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; isEl('hoMentionBox').querySelectorAll('[data-ho-m]').forEach((el, i) => { el.style.background = i === hoMention.idx ? '#EEF5FF' : ''; }); } return; }
            if (e.key === 'Enter' || e.key === 'Tab') {
              const q = hoMention.token.q, ex = hoMention.list.findIndex(d => d.name === q);
              const pick = ex >= 0 ? ex : (hoMention.list.length ? hoMention.idx : -1);
              if (pick >= 0) { e.preventDefault(); hoMentionPick(pick); return; }
            }
            if (e.key === 'Escape') { e.preventDefault(); hoMention.token = null; const bx = isEl('hoMentionBox'); if (bx) bx.remove(); return; }
          }
          if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyB' || String(e.key).toLowerCase() === 'b')) { e.preventDefault(); hoFormat('bold'); }
          else if (e.key === 'Escape') { e.preventDefault(); hoSendType({ id }); hoSt.edit = null; ta.remove(); hoAfterEdit(); }
        });
        ta.addEventListener('blur', () => { setTimeout(() => { if (hoSt.edit && hoSt.edit.el === ta && document.activeElement !== ta) hoCommitEdit(); }, 120); });
        if (!keep) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
        hoSendType();
      }
    }
    function hoAfterEdit(doneId) {
      if (hoSt.edit) { if (doneId != null) hoPatchCell(doneId); return; }   // 다른 칸을 쓰는 중이면 그 칸은 건드리지 않음
      if (hoSt.later) { hoSt.later = false; hoLoad(true); } else hoRenderSheet();
    }
    async function hoCommitEdit() {
      const ed = hoSt.edit; if (!ed) return;
      hoSt.edit = null;
      const r = hoSt.rows.find(x => x.id === ed.id), v = ed.el.value;
      ed.el.remove();
      if (r && v !== (ed.orig || '')) {
        const f = hoFmtOf(r); f.r = isRebaseRuns(f.r, ed.orig || '', v);
        await hoSave(r.id, { content: v, fmt: hoFmtPack(f) });
      }
      hoSendType({ id: ed.id });
      hoAfterEdit(ed.id);
    }
    // 서식 : 드래그한 글자가 있으면 그 글자만, 없으면 편집 중인 칸 전체
    async function hoFormat(kind, val) {
      const ed = hoSt.edit;
      if (!ed && hoSt.msel.size) {
        if (isNeedUser()) return;
        const sel = hoSt.rows.filter(r => hoSt.msel.has(r.id));
        const allBold = kind === 'bold' && sel.every(r => hoFmtOf(r).b);
        for (const r of sel) {
          const f = hoFmtOf(r);
          if (kind === 'align') f.a = val === 'c' ? 'c' : 'l';
          else if (kind === 'bold') { f.b = !allBold; f.r = f.r.map(x => [x[0], x[1], isFlagSet(x[2], 'b', false)]); }
          else { f.c = val === 'red' ? 'red' : ''; f.r = f.r.map(x => [x[0], x[1], isFlagSet(x[2], 'r', false)]); }
          await hoSave(r.id, { fmt: hoFmtPack(f) });
        }
        hoRenderSheet();
        return;
      }
      if (!ed) { showToastNotification('서식', kind === 'align' ? '맞출 내용 칸을 먼저 눌러 주세요.' : '내용 칸을 눌러 글자를 고른 뒤 눌러 주세요.', 'info'); return; }
      const r = hoSt.rows.find(x => x.id === ed.id); if (!r) return;
      const T = ed.el.value, a = ed.el.selectionStart, b = ed.el.selectionEnd;
      let f = hoFmtOf(r);
      if (kind === 'align') { f.r = isRebaseRuns(f.r, r.content || '', T); f.a = val === 'c' ? 'c' : 'l'; }
      else if (a != null && b != null && a !== b) f = hoApplyRange(f, r.content || '', T, a, b, kind, val);
      else {
        f.r = isRebaseRuns(f.r, r.content || '', T);
        if (kind === 'bold') { f.b = !f.b; f.r = f.r.map(x => [x[0], x[1], isFlagSet(x[2], 'b', false)]); }
        else { f.c = val === 'red' ? 'red' : ''; f.r = f.r.map(x => [x[0], x[1], isFlagSet(x[2], 'r', false)]); }
      }
      hoSt.edit = null; ed.el.remove();
      await hoSave(r.id, { content: T, fmt: hoFmtPack(f) });
      hoSendType({ id: ed.id });
      hoAfterEdit();
    }
    // ===== 불러오기 : 다른 날짜 인수인계를 복사 (전체 틀 / 한 칸) =====
    const hoImp = { mode: 'all', target: null, date: null, rows: [] };
    function hoImpModalEl() {
      let m = isEl('hoImpModal');
      if (m) return m;
      m = document.createElement('div'); m.id = 'hoImpModal';
      m.className = 'fixed inset-0 z-[80] hidden items-center justify-center bg-black/40 p-4';
      m.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.4);display:none;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = `<div class="bg-white rounded-[24px] shadow-2xl w-full max-w-[560px] max-h-[86vh] flex flex-col overflow-hidden" style="background:#fff;border-radius:24px;width:100%;max-width:560px;max-height:86vh;display:flex;flex-direction:column;overflow:hidden">
          <div class="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-2"><h3 id="hoImpTitle" class="text-[15px] font-bold text-gray-900 flex-1">불러오기</h3><button type="button" onclick="hoCloseImport()" class="w-8 h-8 rounded-full bg-gray-100 text-gray-600"><i class="ph-bold ph-x"></i></button></div>
          <div class="px-5 py-3 flex items-center gap-2 border-b border-gray-100">
            <span class="text-[13px] font-bold text-gray-500">날짜</span>
            <div class="flex items-center gap-0.5 bg-gray-100 rounded-xl p-0.5"><button type="button" onclick="hoImpMove(-1)" class="w-8 h-8 rounded-lg hover:bg-white"><i class="ph-bold ph-caret-left"></i></button><input type="date" id="hoImpDate" onchange="hoImpSetDate(this.value)" class="bg-transparent text-[13px] font-bold px-1 w-[124px]"><button type="button" onclick="hoImpMove(1)" class="w-8 h-8 rounded-lg hover:bg-white"><i class="ph-bold ph-caret-right"></i></button></div>
            <span id="hoImpInfo" class="text-[12px] text-gray-500 flex-1 text-right"></span>
          </div>
          <div id="hoImpList" class="flex-1 overflow-y-auto px-5 py-3 space-y-2" style="overflow-y:auto"></div>
          <div id="hoImpFoot" class="px-5 py-3 border-t border-gray-100 flex gap-2"></div>
        </div>`;
      xlModalGuard(m, hoCloseImport);
      document.body.appendChild(m);
      return m;
    }
    async function hoOpenImport(mode, target) {
      if (isNeedUser()) return;
      hoImp.mode = mode; hoImp.target = target || null;
      const m = hoImpModalEl(); m.style.display = 'flex';
      const ti = isEl('hoImpTitle');
      if (mode === 'row') { const i = hoSt.rows.findIndex(r => r.id === target); ti.textContent = `${i + 1}번 칸에 불러오기 · 가져올 칸을 골라 주세요`; }
      else ti.textContent = `${hoSt.date} 인수인계에 전체 불러오기`;
      // 처음 날짜 : 지금 보는 날짜보다 앞에서 내용이 있는 가장 최근 날짜
      let d = null;
      try { const { data } = await supabaseClient.from(HO_TABLE).select('out_date').lt('out_date', hoSt.date).order('out_date', { ascending: false }).limit(400); d = ((data || []).find(r => !hoIsSun(r.out_date)) || {}).out_date; } catch (e) {}
      hoImpSetDate(d || hoSkipSun(ibToday(0), -1), -1);
    }
    function hoCloseImport() { const m = isEl('hoImpModal'); if (m) m.style.display = 'none'; }
    function hoImpMove(k) { const x = new Date((hoImp.date || ibToday(0)) + 'T00:00:00'); x.setDate(x.getDate() + k); hoImpSetDate(ibIso(x), k); }
    async function hoImpSetDate(d, dir) {
      if (!d) return;
      d = hoSkipSun(d, dir || -1);                                         // 일요일은 불러오기 대상에서 제외 → 토요일로
      hoImp.date = d; isEl('hoImpDate').value = d;
      isEl('hoImpList').innerHTML = '<div class="py-8 text-center text-[13px] text-gray-400">불러오는 중…</div>'; isEl('hoImpFoot').innerHTML = '';
      try { const { data } = await supabaseClient.from(HO_TABLE).select('*').eq('out_date', d).order('sort_order', { ascending: true }).order('id', { ascending: true }).limit(500); hoImp.rows = data || []; } catch (e) { hoImp.rows = []; }
      if (hoImp.date !== d) return;
      const same = d === hoSt.date;
      isEl('hoImpInfo').textContent = same ? '지금 보는 날짜예요' : `${hoImp.rows.length}칸`;
      const prev = (r) => { const f = hoFmtOf(r), t = String(r.content || '').trim(); return `<div style="white-space:pre-wrap;word-break:break-all;max-height:84px;overflow:hidden;font-size:13px;line-height:1.4;${f.c ? 'color:#FF0000;' : ''}${f.b ? 'font-weight:700;' : ''}">${t ? svEsc(t) : '<span style="color:#C7C7CC">(빈 칸)</span>'}</div>`; };
      isEl('hoImpList').innerHTML = hoImp.rows.length ? hoImp.rows.map((r, i) => `<div class="flex gap-2.5 p-2.5 rounded-2xl border border-gray-200 bg-gray-50 ${hoImp.mode === 'row' && !same ? 'cursor-pointer hover:bg-blue-50 hover:border-blue-200' : ''}" ${hoImp.mode === 'row' && !same ? `onclick="hoImpPickRow(${r.id})"` : ''}>
            <span class="flex-none w-7 h-7 rounded-lg bg-white border border-gray-200 text-[12px] font-bold text-gray-600 flex items-center justify-center">${i + 1}</span>
            <div class="flex-1 min-w-0">${prev(r)}</div>
            ${hoImp.mode === 'row' && !same ? '<span class="flex-none self-center px-2 py-1 rounded-lg bg-[#007AFF] text-white text-[12px] font-bold">불러오기</span>' : ''}</div>`).join('')
        : '<div class="py-8 text-center text-[13px] text-gray-400">이 날짜에는 인수인계 내용이 없어요.</div>';
      if (hoImp.mode === 'all') isEl('hoImpFoot').innerHTML = `<button type="button" onclick="hoCloseImport()" class="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[14px] font-bold">취소</button><button type="button" ${hoImp.rows.length && !same ? '' : 'disabled'} onclick="hoImpAll()" class="flex-[2] py-2.5 rounded-xl bg-[#007AFF] text-white text-[14px] font-bold disabled:opacity-40">${d} 전체 불러오기 (${hoImp.rows.length}칸)</button>`;
      else isEl('hoImpFoot').innerHTML = `<p class="text-[12px] text-gray-500">가져올 칸을 누르면 ${hoSt.rows.findIndex(r => r.id === hoImp.target) + 1}번 칸의 내용 · 서식이 그 내용으로 바뀌어요.</p>`;
    }
    async function hoImpAll() {
      const src = hoImp.rows.slice(), d = hoSt.date; if (!src.length || isNeedUser()) return;
      const hasText = hoSt.rows.some(r => String(r.content || '').trim() && !HO_DEFAULTS.includes(String(r.content || '')));
      const run = async () => {
        showBusy('불러오는 중...');
        try {
          if (hoSt.rows.length) { const { error } = await supabaseClient.from(HO_TABLE).delete().eq('out_date', d); if (error) throw error; }
          const rows = src.map((r, i) => ({ out_date: d, content: r.content || '', fmt: r.fmt || null, height_pt: r.height_pt || 200, sort_order: i + 1, is_default: false, created_by: isState.me || null }));
          const { error } = await supabaseClient.from(HO_TABLE).insert(rows); if (error) throw error;
          isBroadcast('handover', {});
          isLog([{ action: '수정', row_id: null, field_key: '', field: '인수인계 불러오기', old_value: '', new_value: `${hoImp.date} → ${d} (${rows.length}칸)`, row_label: '인수인계' }]);
          hoCloseImport(); hoSt.msel.clear(); await hoLoad(true);
          showToastNotification('불러오기', `${hoImp.date} 인수인계 ${rows.length}칸을 ${d}에 복사했어요. 여기서 고치면 ${d}에만 반영돼요.`, 'success');
        } catch (e) { showToastNotification('불러오기 실패', dbErrorMessage(e), 'warning'); }
        finally { hideBusy(); }
      };
      if (hasText) showConfirmModal(run, '전체 불러오기', `${svEsc(d)} 인수인계에 적힌 내용을 지우고 <b>${svEsc(hoImp.date)}</b> 내용 ${src.length}칸으로 바꿀까요?`);
      else run();
    }
    async function hoImpPickRow(id) {
      const r = hoImp.rows.find(x => x.id === id), t = hoSt.rows.find(x => x.id === hoImp.target); if (!r || !t) return;
      const ok = await hoSave(t.id, { content: r.content || '', fmt: r.fmt || null });
      if (!ok) return;
      const n = hoSt.rows.findIndex(x => x.id === t.id) + 1;
      isLog([{ action: '수정', row_id: null, field_key: '', field: '인수인계 칸 불러오기', old_value: '', new_value: `${hoImp.date} ${hoImp.rows.indexOf(r) + 1}번 → ${hoSt.date} ${n}번`, row_label: '인수인계' }]);
      hoCloseImport(); hoRenderSheet();
      showToastNotification('불러오기', `${hoImp.date} ${hoImp.rows.indexOf(r) + 1}번 내용을 ${n}번 칸에 넣었어요.`, 'success');
    }
    document.addEventListener('keydown', (e) => { const m = isEl('hoImpModal'); if (e.key === 'Escape' && m && m.style.display === 'flex') hoCloseImport(); });
    function hoToggleColorMenu(force) { const m = isEl('hoColorMenu'); if (!m) return; m.classList.toggle('hidden', !(force === undefined ? m.classList.contains('hidden') : force)); }
    document.addEventListener('mousedown', (e) => { const m = isEl('hoColorMenu'); if (m && !m.classList.contains('hidden') && !m.contains(e.target) && !e.target.closest('#hoColorBtn')) hoToggleColorMenu(false); });
    // 이벤트 : 칸 누르기 · 행 삭제 · 높이 끌기
    document.addEventListener('mousedown', (e) => {
      if (!isEl('hoSheet') || !e.target.closest('#hoSheet')) return;
      const rz = e.target.closest('[data-ho-rsz]');
      if (rz) {
        e.preventDefault();
        const id = +rz.dataset.hoRsz, r = hoSt.rows.find(x => x.id === id), tr = rz.closest('tr'); if (!r || !tr) return;
        const zz = hoSt.viewZoom || 1, y0 = e.clientY, h0 = tr.getBoundingClientRect().height / zz;
        const move = (ev) => { const px = Math.max(hoPt(30), h0 + (ev.clientY - y0) / zz); tr.style.height = px + 'px'; const c = tr.querySelector('[data-ho-cell]'); if (c) c.style.minHeight = (px - 14) + 'px'; };
        const up = async (ev) => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); const px = Math.max(hoPt(30), h0 + (ev.clientY - y0) / zz); await hoSave(id, { height_pt: Math.round(px * 3 / 4 * 100) / 100 }); hoRenderSheet(); };
        document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
        return;
      }
      const imp = e.target.closest('[data-ho-imp]');
      if (imp) { e.preventDefault(); if (isNeedUser()) return; if (hoSt.edit) hoCommitEdit(); hoOpenImport('row', +imp.dataset.hoImp); return; }
      const del = e.target.closest('[data-ho-del]');
      if (del) {
        e.preventDefault();
        const id = +del.dataset.hoDel;
        showConfirmModal(async () => {
          const { error } = await supabaseClient.from(HO_TABLE).delete().eq('id', id);
          if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); return; }
          hoSt.rows = hoSt.rows.filter(x => x.id !== id); isBroadcast('handover', {}); hoRenderSheet();
        }, '인수인계 행 삭제', '이 행을 삭제할까요? 순번은 자동으로 다시 매겨져요.');
        return;
      }
      const tt = e.target.closest('[data-ho-title]');
      if (tt) { if (isNeedUser()) return; e.preventDefault(); hoEditTitle(tt); return; }
      const c = e.target.closest('[data-ho-cell]');
      if (c && (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey)) {          // 여러 칸 선택
        if (isNeedUser()) return; e.preventDefault();
        const id = +c.dataset.hoCell, ids = hoSt.rows.map(r => r.id);
        const base = hoSt.anchor != null ? hoSt.anchor : hoSt.edit ? hoSt.edit.id : null;
        const go = () => {
          if (e.shiftKey && base != null && ids.includes(base)) { const a = ids.indexOf(base), b = ids.indexOf(id); hoSt.msel = new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1)); }
          else { if (!hoSt.msel.size && base != null && base !== id) hoSt.msel.add(base); if (hoSt.msel.has(id)) hoSt.msel.delete(id); else hoSt.msel.add(id); hoSt.anchor = id; }
          if (hoSt.anchor == null) hoSt.anchor = id;
          hoRenderSheet();
        };
        if (hoSt.edit) hoCommitEdit().then(go); else go();
        return;
      }
      if (c && !(hoSt.edit && hoSt.edit.id === +c.dataset.hoCell)) { if (isNeedUser()) return; e.preventDefault(); const id = +c.dataset.hoCell; hoSt.anchor = id; if (hoSt.msel.size) { hoSt.msel.clear(); hoRenderSheet(); } if (hoSt.edit) hoCommitEdit(); hoOpenEditor(id); }   // 새 칸을 바로 열어 첫 글자부터 한글 조합
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && hoSt.msel.size && isState.tab === 'handover' && !hoSt.edit) { hoSt.msel.clear(); hoRenderSheet(); } });
    function hoSelClear() { hoSt.msel.clear(); hoRenderSheet(); }
    function hoSelDelete() {
      const ids = [...hoSt.msel]; if (!ids.length || isNeedUser()) return;
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from(HO_TABLE).delete().in('id', ids);
        if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); return; }
        hoSt.rows = hoSt.rows.filter(x => !ids.includes(x.id)); hoSt.msel.clear(); isBroadcast('handover', {}); hoRenderSheet();
      }, '인수인계 행 삭제', `선택한 ${ids.length}칸을 삭제할까요? 순번은 자동으로 다시 매겨져요.`);
    }
    // 인쇄 : 여백 좌우 0.1인치 · 위아래 0, 쪽 너비에 맞춰 자동 배율 (글이 잘리지 않게)
    function hoBuildPrint() {
      let root = isEl('hoPrintRoot');
      if (!root) { root = document.createElement('div'); root.id = 'hoPrintRoot'; document.body.appendChild(root); }
      root.innerHTML = `<div style="zoom:${hoZoom()}">${hoSheetHtml(true)}</div>`;
      document.body.classList.add('ho-printing');
    }
    // 인쇄 : 인수인계 내용만 담은 작은 인쇄 전용 창(iframe)으로 인쇄 → 사이트 전체(특이사항 수천 행 · 숨은 화면)를 인쇄 미리보기에 복사하지 않아
    //        메모리 부족으로 브라우저 탭이 멈추거나 '오류' 후 새로고침되는 것을 막음. 안 되면 예전 방식으로
    let hoPrinting = false;
    function hoPrint() {
      if (hoPrinting) return;
      hoCommitEdit();
      const z = hoZoom();
      const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>인수인계 ${svEsc(hoSt.date || '')}</title>
        <style>@page { size: A4 portrait; margin: 0 0.1in; } html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; } .ho-noprint { display: none !important; }</style>
        </head><body><div style="zoom:${z}">${hoSheetHtml(true)}</div></body></html>`;
      const old = isEl('hoPrintFrame'); if (old) old.remove();
      const f = document.createElement('iframe'); f.id = 'hoPrintFrame'; f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
      document.body.appendChild(f);
      const fallback = () => { try { f.remove(); } catch (e) {} hoBuildPrint(); setTimeout(() => window.print(), 50); };
      try {
        const w = f.contentWindow, d = w.document;
        d.open(); d.write(html); d.close();
        hoPrinting = true;
        const done = () => { hoPrinting = false; setTimeout(() => { try { f.remove(); } catch (e) {} }, 800); };
        w.addEventListener('afterprint', done);
        setTimeout(() => {
          try { w.focus(); w.print(); } catch (e) { hoPrinting = false; fallback(); return; }
          setTimeout(() => { if (hoPrinting) done(); }, 60000);              // afterprint 가 안 와도 정리
        }, 120);
      } catch (e) { hoPrinting = false; fallback(); }
    }
    window.addEventListener('beforeprint', () => { if (!hoPrinting && isState.tab === 'handover' && !isEl('issueSheetViewArea').classList.contains('hidden')) hoBuildPrint(); });   // 브라우저 메뉴로 인쇄한 경우
    window.addEventListener('afterprint', () => { document.body.classList.remove('ho-printing'); const r = isEl('hoPrintRoot'); if (r) r.innerHTML = ''; });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'p' && isState.tab === 'handover' && !isEl('issueSheetViewArea').classList.contains('hidden')) { e.preventDefault(); hoPrint(); }
    });
    // 자료등록 '등록' → 적용 → 인수인계 자동 등록 (빨간 글씨)
    async function hoAddFromRow(r) {
      const minOrder = /최소\s*주문\s*금액/.test(String(r.detail || ''));
      const qtyU = [r.qty, r.unit].map(v => String(v ?? '').trim()).filter(Boolean).join(' ');       // 수량 : 3 BOX
      const zone = /냉동/.test(String(r.temperature || '')) ? '냉동' : '냉장';      // 냉동 = 냉동 · 냉장 · 상온 = 냉장
      const text = minOrder
        ? `○ 전달사항\n거래처명 : ${r.store_name || ''}\n제품명 : ${r.product_name || ''}\n수량 : ${qtyU}\n※ 최소주문금액 미달로 인한 미출고 예정입니다.\n※ ${zone} 정상존에 보관 부탁드립니다.`
        : `○ 전달사항\n매장명 : ${r.store_name || ''}\n제품명 : ${r.product_name || ''}\n수량 : ${qtyU}\n\n${r.detail || ''}`;
      return hoAdd(text, { c: 'red', b: 1 }, r.id, hoTomorrow());
    }
    function isFindRow(id) {
      if (isPendId(id)) return isPendFind(id);
      const base = isState.rows.find(r => r.id === id);
      const od = isState.drafts.get(id);
      let rd = null; isState.remote.forEach(v => (v.drafts || []).forEach(d => { if (d.id === id) rd = { name: v.name, ...d }; }));
      if (!base && !od && !rd) return undefined;
      const isNew = !base;
      const r = { ...(base || {}), ...(rd ? rd.patch : {}), ...(od ? od.patch : {}) };
      r.id = id; r._new = isNew; r._t = isNew ? ((od && od.t) || (rd && rd.t) || 0) : 0;
      r._mine = new Set(od ? Object.keys(od.patch) : []);
      r._rem = rd ? { name: rd.name, keys: new Set(Object.keys(rd.patch || {})), isNew: !!rd.isNew } : null;
      return r;
    }
    function isRowsView() {
      const q = isState.q.toLowerCase();
      const fs = Object.entries(isState.filters);
      const cf = Object.entries(isState.colorFilters);
      const red = isState.redOnly;
      const list = isRowsAll().filter(r => r._new || ((!red || isCellColor(r, 'detail') === 'red') && (!q || IS_COLS.some(c => String(r[c.k] ?? '').toLowerCase().includes(q))) && fs.every(([k, set]) => set.has(String(r[k] ?? ''))) && cf.every(([k, c]) => isCellColor(r, k) === c)));
      // 묶음 : 0 보통(배송일순) → 1 상세내용에 빨간 글자 있는 행(배송일 상관없이 아래) → 2 새로 추가 중인 행
      const grp = (r) => r._new ? 2 : 0;
      const keyed = list.map(r => ({ r, g: grp(r) }));
      keyed.sort((x, y) => {
        if (x.g !== y.g) return x.g - y.g;
        const a = x.r, b = y.r;
        if (x.g === 2) return a._t - b._t;
        const da = a.delivery_date || '', db = b.delivery_date || '';     // 배송일 오래된 것 위 → 최신 아래
        return da < db ? -1 : da > db ? 1 : a.id - b.id;
      });
      const out = keyed.filter(x => x.g < 2).map(x => x.r);
      return out.concat(isState.pend || [], keyed.filter(x => x.g === 2).map(x => x.r));     // 현장 접수(연두색)는 새 행 바로 위
    }

    // ---------- 그리기 ----------
    function isRenderStatic() {
      const total = IS_GUT_W + IS_COLS.reduce((a, c) => a + c.w, 0);
      isEl('isCols').innerHTML = `<col style="width:${IS_GUT_W}px">` + IS_COLS.map(c => `<col style="width:${c.w}px">`).join('');
      Object.assign(isEl('isTable').style, { width: '100%', minWidth: total + 'px' });
      isEl('isHead').innerHTML = `<th class="is-gut"><input type="checkbox" id="isCheckAll" class="w-3.5 h-3.5 align-middle cursor-pointer" title="전체 선택"></th>`
        + IS_COLS.map(c => `<th data-th-col="${c.k}" title="${svEsc(c.h)}${c.auto ? ' (자동)' : ''} · 눌러서 필터" style="cursor:pointer;${c.auto ? 'color:#9CA3AF' : ''}"><span class="is-rsz" data-rsz="${c.k}" title="끌어서 너비 조절"></span>${svEsc(c.h)}<button type="button" class="is-th-btn" data-is-filter="${c.k}" title="${svEsc(c.h)} 필터"><i class="ph-bold ph-caret-down text-[10px]"></i></button>${c.k === 'detail' ? '<button type="button" class="is-red-tg" data-red-toggle title="미처리 내역 : 상세내용에 빨간 글자가 있는 행만 보기"><span class="is-red-tg-lbl">미처리</span><span class="is-red-tg-sw"></span></button>' : ''}</th>`).join('');
      isEl('isHead').addEventListener('click', (e) => {
        const tg = e.target.closest('[data-red-toggle]');
        if (tg) { e.stopPropagation(); isState.redOnly = !isState.redOnly; isRenderBottom(); showToastNotification('미처리 내역', isState.redOnly ? '상세내용에 빨간 글자가 있는 행만 보여요.' : '모든 행을 보여요.', 'info'); return; }
        const b = e.target.closest('[data-is-filter]'); if (b) { e.stopPropagation(); isOpenFilter(b.dataset.isFilter, b); return; }
        const th = e.target.closest('th[data-th-col]');                // 칸 이름을 눌러도 필터 (너비 조절 직후는 제외)
        if (th && !e.target.closest('.is-rsz') && Date.now() - (isState.rszAt || 0) > 400) { e.stopPropagation(); if (!isEl('isFilterPop').classList.contains('hidden') && isFp.k === th.dataset.thCol) { isCloseFilter(); return; } const fb = th.querySelector('[data-is-filter]'); isOpenFilter(th.dataset.thCol, fb || th); } });
      isEl('isCheckAll').addEventListener('change', (e) => {
        const rows = isRowsView();
        if (e.target.checked) { rows.forEach(r => { if (!r._pend) isState.checked.add(r.id); }); isRender(); return; }
        isUncheckRows(rows.map(r => r.id).filter(id => isState.checked.has(id)), () => { e.target.checked = true; isRender(); });
      });
    }
    // 많은 행 대응 : 화면에 보이는 행(+앞뒤 여유분)만 그리고 나머지는 빈 공간으로 높이만 채움
    const IS_HEAD_H = 34, IS_VBUF = 25, IS_LINE_H = 16;
    let isRH = 33, isRenderRaf = 0;
    const isLines = (r) => { const d = r && r.detail; if (!d || String(d).indexOf('\n') < 0) return 1; return Math.min(30, String(d).split('\n').length); };
    // 행 높이 : 실제로 그려 본 높이를 기억해 쓰고(내용이 바뀌면 다시 추정), 처음엔 줄 수로 추정
    const isHC = new Map();
    const isHKey = (r) => String(r.detail ?? '') + '|' + (r._pend ? 1 : 0) + '|' + (r._new ? 1 : 0);
    const isRowH = (r) => { const c = isHC.get(r.id); if (c && c.k === isHKey(r)) return c.h; return isRH + (isLines(r) - 1) * IS_LINE_H; };
    function isBuildOffs(rows) {                    // 행마다 위쪽 끝 위치 (줄바꿈 행은 높이가 더 큼)
      const o = new Float64Array(rows.length + 1);
      for (let i = 0; i < rows.length; i++) o[i + 1] = o[i] + isRowH(rows[i]);
      return o;
    }
    function isIdxAt(y) {                           // y 위치에 있는 행 번호
      const o = isState.offs; if (!o || o.length < 2) return 0;
      let lo = 0, hi = o.length - 2;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (o[m] <= y) lo = m; else hi = m - 1; }
      return lo;
    }
    function isRenderSoon() { if (isRenderRaf) return; isRenderRaf = requestAnimationFrame(() => { isRenderRaf = 0; isRender(); }); }
    function isVisRange(n) {
      // 표 상자 스크롤 + 화면(페이지) 스크롤 모두 고려해 실제로 보이는 부분 계산
      const wrap = isEl('isWrap'), r = wrap.getBoundingClientRect(), z = isZoomOf('home'), vh = (window.innerHeight || 800) / z;
      const above = Math.max(0, -r.top) / z;                                   // 페이지가 표 위쪽을 지나 스크롤된 만큼
      const h = Math.max(200, Math.min(wrap.clientHeight || vh, vh) - Math.max(0, r.top > 0 ? 0 : 0));
      const top = Math.max(0, wrap.scrollTop + above - IS_HEAD_H);
      const s = Math.max(0, isIdxAt(top) - IS_VBUF);
      const e = Math.min(n, isIdxAt(top + h) + 1 + IS_VBUF);
      return { s, e };
    }
    function isAtBottom() { const w = isEl('isWrap'); return w.scrollTop + w.clientHeight >= w.scrollHeight - isRH * 2; }
    function isScrollBottom() { const w = isEl('isWrap'); w.scrollTop = w.scrollHeight; isRenderBody(); }
    // 위쪽에 행이 더해져도(옛 자료 불러오기) 보던 행이 그 자리에 있도록 유지하고 다시 그림
    function isRenderKeep(stickBottom) {
      if (!isCanPaint()) { isState.dirty = true; return; }               // 다른 화면 · 다른 탭에 있는 동안은 나중에 그림
      const w = isEl('isWrap'), v = isState.view || [];
      let anchor = null;
      if (!stickBottom && v.length) {
        const i = Math.min(v.length - 1, isIdxAt(Math.max(0, w.scrollTop - IS_HEAD_H)));
        anchor = { id: v[i].id, off: w.scrollTop - (IS_HEAD_H + isState.offs[i]) };
      }
      isState.noStick = !stickBottom; isRender(); isState.noStick = false;
      if (stickBottom) { isScrollBottom(); return; }
      if (anchor && isState.viewIdx.has(anchor.id)) { w.scrollTop = IS_HEAD_H + isState.offs[isState.viewIdx.get(anchor.id)] + anchor.off; isRenderBody(); }
    }
    function isRender() {
      if (!isCanPaint()) { isState.dirty = true; try { if (isVisible()) isRenderMeta(); } catch (e) {} return; }
      isState.dirty = false;
      if (!isEl('isHead').children.length) isRenderStatic();
      // 그리기 전에 맨 아래였거나(대부분), 저장 · 필터처럼 맨 아래로 가야 하는 경우 → 그린 뒤 맨 아래로
      const w0 = isEl('isWrap'), hadView = (isState.view || []).length > 0;
      const stick = isState.forceBottom || !hadView || isAtBottom();
      const rows = isRowsView();
      isState.view = rows;
      isState.viewIdx = new Map(rows.map((r, i) => [r.id, i]));
      isState.offs = isBuildOffs(rows);
      isRenderMeta();
      isState.wantBottom = stick && !isState.noStick;
      isRenderBody();
      if (stick && !isState.noStick) { w0.scrollTop = w0.scrollHeight; isRenderBody(); w0.scrollTop = w0.scrollHeight; }
      isState.wantBottom = false;
      if (stick && !isState.noStick) requestAnimationFrame(() => { if (isCanPaint() && !isAtBottom() && !isState.edit) { w0.scrollTop = w0.scrollHeight; isRenderBody(); } });
      isState.forceBottom = false;
      isRenderAfter(rows);
    }
    // 필터 · 미처리 전환 · 저장 등 : 맨 아래(최신 행)로. 화면 배치가 늦게 바뀌어도 맞도록 잠시 뒤 한 번 더 (그 사이 직접 스크롤하면 그대로 둠)
    let isUserScrollAt = 0;
    ['wheel', 'touchmove', 'mousedown'].forEach(ev => isEl('isWrap').addEventListener(ev, () => { isUserScrollAt = Date.now(); }, { passive: true }));
    function isRenderBottom() {
      isState.forceBottom = true; isRender();
      const t0 = Date.now();
      const again = () => { if (isUserScrollAt > t0 || !isCanPaint() || isState.edit) return; const w = isEl('isWrap'); if (!isAtBottom()) { w.scrollTop = w.scrollHeight; isRenderBody(); w.scrollTop = w.scrollHeight; } };
      setTimeout(again, 120); setTimeout(again, 450);
    }
    function isRenderBody() {
      if (!isCanPaint()) { isState.dirty = true; return; }
      const rows = isState.view || [];
      const body = isEl('isBody');
      if (!rows.length) {
        body.innerHTML = `<tr><td colspan="${IS_COLS.length + 1}" class="is-ro" style="height:120px;text-align:center;white-space:normal;cursor:default">${isState.missing ? '서버에 특이사항 표가 아직 없습니다.' : !isState.loaded ? '불러오는 중…' : isState.rows.length ? '조건에 맞는 기록이 없습니다.' : "아직 기록이 없습니다. '행 추가'를 눌러 시작하세요."}</td></tr>`;
        isState.vr = { s: 0, e: 0 };
      } else {
        const { s, e } = isVisRange(rows.length);
        isState.vr = { s, e };
        const spacer = (h) => h > 0 ? `<tr class="is-spacer" aria-hidden="true"><td colspan="${IS_COLS.length + 1}" style="height:${h}px;padding:0;border:0;background:transparent"></td></tr>` : '';
        const o = isState.offs;
        body.innerHTML = spacer(o[s]) + rows.slice(s, e).map((r, k) => {
          const ln = isLines(r);
          const no = s + k + 1;
          const mineNew = r._new && isState.drafts.has(r.id);
          const label = mineNew ? `<button type="button" data-is-cancel="${r.id}" class="px-1 rounded text-[12px] font-extrabold text-[#FF3B30] hover:bg-red-50" title="추가한 행 취소">취소</button>` : r._new ? '<span class="text-[12px] text-[#AF52DE]" title="다른 사람이 작성 중">작성중</span>' : no;
          const remTitle = r._rem ? `${r._rem.name} 님이 수정 중 (저장 전)` : '';
          if (r._pend) return `<tr data-id="${r.id}" class="is-pend ${r._del ? 'is-dellock' : ''} ${ln > 1 ? 'is-mlrow' : ''}"${ln > 1 ? ` style="height:${isRowH(r)}px"` : ''} title="현장 접수 · 눌러서 확정/취소/대기">
            <td class="is-gut"><span class="px-1 py-0.5 rounded-md bg-[#34C759] text-white text-[12px] font-extrabold">현장</span></td>
            ${IS_COLS.map(c => { const tri = c.k === 'detail' && typeof isPhTri === 'function' ? isPhTri(r) : ''; return `<td data-col="${c.k}" class="${[c.ml && ln > 1 ? 'is-ml' : '', tri ? 'is-hasph' : ''].filter(Boolean).join(' ')}">${svEsc(r[c.k] ?? '')}${tri}</td>`; }).join('')}</tr>`;
          return `<tr data-id="${r.id}" class="${isState.checked.has(r.id) ? 'is-checked' : ''} ${r._new ? 'is-newrow' : ''} ${isLocked(r.id) ? 'is-dellock' : ''} ${ln > 1 ? 'is-mlrow' : ''}"${ln > 1 ? ` style="height:${isRowH(r)}px"` : ''}>
          <td class="is-gut"><label class="${r._new ? 'inline-flex mr-1' : 'flex'} items-center justify-center gap-1.5 cursor-pointer"><input type="checkbox" data-is-check="${r.id}" ${isState.checked.has(r.id) ? 'checked' : ''} class="w-3.5 h-3.5">${mineNew || r._new ? '' : `<span class="w-5 text-left">${label}</span>`}</label>${mineNew || r._new ? label : ''}</td>
          ${IS_COLS.map(c => {
            const mine = r._mine.has(c.k), rem = !mine && r._rem && (r._rem.keys.has(c.k) || r._rem.isNew);
            const nodata = c.ro && IS_NODATA_EDIT[c.k] && isNoDataNow(r, IS_NODATA_EDIT[c.k]);
            const fm = r[IS_COLOR_KEY] ? isFmtGet(r, c.k) : null;
            const tri = c.k === 'detail' && typeof isPhTri === 'function' ? isPhTri(r) : '';      // 사진이 있으면 파란 삼각형
            const cls = [tri ? 'is-hasph' : '', c.ml && ln > 1 ? 'is-ml' : '', fm && fm.c === 'red' ? 'is-red' : '', fm && fm.b ? 'is-bold' : '', fm && fm.a === 'c' ? 'is-center' : '', c.ro && !nodata ? 'is-ro' : '', nodata && r[c.k] === IS_NODATA ? 'is-miss' : '', mine ? 'is-dirty' : '', rem ? 'is-rdirty' : '', isState.miss.has(r.id + '|' + c.k) ? 'is-miss' : '', isState.sel && isState.sel.id === r.id && isState.sel.col === c.k ? 'is-sel' : '', isState.msel.size && isState.msel.has(r.id + '|' + c.k) ? 'is-msel' : ''].filter(Boolean).join(' ');
            const v = r[c.k] ?? '';
            const tip = rem ? remTitle : nodata ? `${v || '(빈칸)'} · 데이터가 없어 직접 입력할 수 있습니다` : String(v);
            return `<td data-col="${c.k}" class="${cls}" title="${svEsc(tip)}">${fm && fm.r.length ? isCellHtml(r, c.k, v) : svEsc(v)}${tri}</td>`;
          }).join('')}
        </tr>`;
        }).join('') + spacer(o[rows.length] - o[e]);
        const tr = body.querySelector('tr[data-id]:not(.is-mlrow)');
        let fix = false;
        if (tr && tr.offsetHeight > 10 && Math.abs(tr.offsetHeight - isRH) > 0.5) { isRH = tr.offsetHeight; fix = true; }
        // 실제 높이가 추정과 다르면 기억 → 위치 계산(빈 칸 높이)을 바로 고침 : 필터 · 미처리 전환 뒤 행이 화면 밖에 그려지는 것 방지
        const trs = body.querySelectorAll(':scope > tr[data-id]');
        trs.forEach((t, k) => { const r = rows[s + k]; if (!r) return; const h = t.offsetHeight; if (h > 10 && Math.abs(h - isRowH(r)) > 0.5) { isHC.set(r.id, { k: isHKey(r), h }); fix = true; } });
        if (fix) {
          const o2 = isState.offs = isBuildOffs(rows);
          const sp = body.querySelectorAll(':scope > tr.is-spacer > td');
          const first = body.firstElementChild, last = body.lastElementChild;
          if (first && first.classList.contains('is-spacer')) first.firstElementChild.style.height = o2[s] + 'px';
          else if (o2[s] > 0) first.insertAdjacentHTML('beforebegin', spacer(o2[s]));
          const bh = o2[rows.length] - o2[e];
          if (last && last.classList.contains('is-spacer') && last !== body.firstElementChild) last.firstElementChild.style.height = bh + 'px';
          else if (bh > 0) body.insertAdjacentHTML('beforeend', spacer(bh));
          if (isState.wantBottom) { const w = isEl('isWrap'); w.scrollTop = w.scrollHeight; }
        }
      }
      isPlaceEditor();
      isPlaceCatch();
      isDrawLayer();
      isHealSoon();
    }
    // 입력 시작용 숨은 칸 : 선택한 칸이 화면(필터)에서 빠지면 맨 위로 옮김 → 옛 위치에 남아 스크롤 영역을 늘리는 것(빈 화면) 방지
    function isPlaceCatch() {
      const c = isEl('isImeCatch'); if (!c) return;
      const td = isState.sel && isTd(isState.sel.id, isState.sel.col);
      if (td) { const r = isRectIn(td); c.style.left = (r.x + 4) + 'px'; c.style.top = (r.y + 6) + 'px'; }
      else { c.style.left = '0px'; c.style.top = '0px'; }
    }
    // 그린 뒤 화면에 보이는 행이 하나도 없으면(빈 화면) 한 번 더 그림
    let isHealRaf = 0, isHealN = 0;
    function isHealSoon() {
      if (isHealRaf) return;
      isHealRaf = requestAnimationFrame(() => {
        isHealRaf = 0;
        const rows = isState.view || [];
        if (!rows.length || !isCanPaint()) { isHealN = 0; return; }
        const w = isEl('isWrap'), wr = w.getBoundingClientRect();
        const vis = [...isEl('isBody').querySelectorAll(':scope > tr[data-id]')].some(t => { const r = t.getBoundingClientRect(); return r.bottom > wr.top + 36 && r.top < wr.bottom - 2; });
        if (vis) { isHealN = 0; return; }
        if (++isHealN > 3) { isHealN = 0; return; }                         // 무한 반복 방지
        if (isState.wantBottom || isAtBottom()) w.scrollTop = w.scrollHeight;
        else w.scrollTop = Math.min(w.scrollTop, Math.max(0, w.scrollHeight - w.clientHeight));
        isRenderBody();
      });
    }
    function isRenderAfter(rows) {
      const all = isEl('isCheckAll');
      if (all) { const rr = rows.filter(r => !r._pend), n = rr.filter(r => isState.checked.has(r.id)).length; all.checked = rr.length > 0 && n === rr.length; all.indeterminate = n > 0 && n < rr.length; }
      isEl('isDelBtn').textContent = isState.checked.size ? `선택 삭제 (${isState.checked.size})` : '선택 삭제';
      document.querySelectorAll('#isHead [data-is-filter]').forEach(b => b.classList.toggle('on', !!isState.filters[b.dataset.isFilter] || !!isState.colorFilters[b.dataset.isFilter]));
      const tgl = document.querySelector('[data-red-toggle]'); if (tgl) tgl.classList.toggle('on', !!isState.redOnly);
      const nf = new Set([...Object.keys(isState.filters), ...Object.keys(isState.colorFilters)]).size;
      isEl('isFilterReset').classList.toggle('hidden', !nf);
      isEl('isFilterReset').querySelector('span').textContent = `필터 초기화 (${nf})`;
      const nd = isState.drafts.size;
      const sb = isEl('isSaveBtn');
      sb.querySelector('span').textContent = nd ? `저장 (${nd})` : '저장';
      sb.className = 'ios-btn-tap px-3.5 py-2 rounded-xl text-[13px] font-bold flex items-center gap-1 ' + (nd ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/30' : 'bg-blue-100 text-[#007AFF]');
      isRenderAvatars();
    }
    function isTd(id, col) { return document.querySelector(`#isBody tr[data-id="${id}"] td[data-col="${col}"]`); }
    function isRectIn(td) {
      const a = td.getBoundingClientRect(), b = isEl('isInner').getBoundingClientRect(), z = isZoomOf('home');
      return { x: (a.left - b.left) / z, y: (a.top - b.top) / z, w: a.width / z, h: a.height / z };
    }
    function isRenderAvatars() {
      const box = isEl('isAvatars');
      const by = new Map();
      isState.peers.forEach(p => { if (p.name && p.name !== isState.me) by.set(p.name, p); });
      const list = (isState.me ? [{ name: isState.me, me: true }] : []).concat([...by.values()]);
      const show = list.slice(0, 5);
      const tabName = (t) => t === 'home' || !t ? '홈' : ((isAllTabs().find(x => x.id === t) || {}).name || t);
      box.innerHTML = show.map(p => `<div class="is-ava ${p.me ? 'is-me' : ''}" ${p.me ? '' : `data-peer="${svEsc(p.cid)}" role="button"`} style="background:${isColor(p.name)};--c:${isColor(p.name)};${p.me ? '' : 'cursor:pointer'}" title="${svEsc(p.name)}${p.me ? ' (나)' : ` · '${svEsc(tabName(p.tab))}' 보는 중 · 누르면 같은 화면으로 이동`}">${svEsc(isShort(p.name))}</div>`).join('')
        + (list.length > 5 ? `<div class="is-ava" data-peer-more="1" role="button" style="background:#8E8E93;cursor:pointer" title="${svEsc(list.slice(5).map(p => p.name).join(', '))}">+${list.length - 5}</div>` : '');
      if (!box._peerClick) {
        box._peerClick = true;
        box.addEventListener('click', (e) => {
          const a = e.target.closest('[data-peer]'); if (a) { isFollowPeer(a.dataset.peer); return; }
          const more = e.target.closest('[data-peer-more]'); if (more) isOpenPeerPop(more);
        });
      }
      const btn = isEl('isMeBtn');
      btn.textContent = isState.me ? '사용자 변경' : '사용자 선택';
      btn.className = 'ios-btn-tap px-3 py-1.5 rounded-xl text-[12px] font-bold whitespace-nowrap ' + (isState.me ? 'bg-gray-100 text-gray-700' : 'bg-[#007AFF] text-white');
    }
    // 다른 사용자의 선택 칸 · 마우스 커서
    function isDrawLayer() {
      const layer = isEl('isLayer');
      if (!layer) return;
      let html = '';
      isState.peers.forEach(p => {
        if (!p.sel || !p.name || p.cid === isState.cid) return;
        const td = isTd(p.sel.id, p.sel.col); if (!td) return;
        const r = isRectIn(td), c = isColor(p.name);
        html += `<div class="is-rsel" style="--c:${c};left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"><span>${svEsc(p.name)}${p.editing ? ' 입력 중' : ''}</span></div>`;
      });
      const now = Date.now();
      isState.cursors.forEach((cu, key) => {
        if (now - cu.t > 15000 || !isState.peers.some(p => p.cid === key)) { isState.cursors.delete(key); return; }
        const td = isTd(cu.id, cu.col); if (!td) return;
        const r = isRectIn(td), c = isColor(cu.name);
        const x = r.x + r.w * cu.fx, y = r.y + r.h * cu.fy;
        html += `<div class="is-cur" style="--c:${c};left:${x}px;top:${y}px"><svg width="18" height="18" viewBox="0 0 18 18"><path d="M2 1.5l13 6.2-5.6 1.5-2.4 5.5z" fill="${c}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg><span>${svEsc(cu.name)}</span></div>`;
      });
      layer.innerHTML = html;
    }

    // ---------- 선택 · 이동 ----------
    function isSelect(id, col, opts = {}) {
      isState.sel = { id, col };
      document.querySelectorAll('#isBody td.is-sel').forEach(t => t.classList.remove('is-sel'));
      let td = isTd(id, col);
      if (!td && !opts.noScroll && isState.viewIdx && isState.viewIdx.has(id)) {
        const w = isEl('isWrap'), i = isState.viewIdx.get(id), y = IS_HEAD_H + isState.offs[i], hh = isState.offs[i + 1] - isState.offs[i];
        if (y < w.scrollTop + IS_HEAD_H) w.scrollTop = y - IS_HEAD_H;
        else if (y + hh > w.scrollTop + w.clientHeight) w.scrollTop = y + hh - w.clientHeight;
        isRenderBody();
        td = isTd(id, col);
      }
      if (td) { td.classList.add('is-sel'); if (!opts.noScroll) isEnsureVisible(td); }
      isTrack();
      setTimeout(isFocusCatch, 0);                                     // 바로 한글을 쳐도 첫 글자부터 조합되게
    }
    function isEnsureVisible(td) {
      const wrap = isEl('isWrap'), r = td.getBoundingClientRect(), w = wrap.getBoundingClientRect(), z = isZoomOf('home');
      const top = w.top + 34 * z, left = w.left + IS_GUT_W * z;
      if (r.top < top) wrap.scrollTop -= (top - r.top) / z;
      else if (r.bottom > w.bottom) wrap.scrollTop += (r.bottom - w.bottom) / z;
      if (r.left < left) wrap.scrollLeft -= (left - r.left) / z;
      else if (r.right > w.right) wrap.scrollLeft += (r.right - w.right) / z;
    }
    function isMove(dr, dc) {
      const rows = isRowsView();
      if (!rows.length) return;
      if (!isState.sel) { isSelect(rows[0].id, IS_COLS[0].k); return; }
      let ri = rows.findIndex(r => r.id === isState.sel.id), ci = IS_COLS.findIndex(c => c.k === isState.sel.col);
      if (ri < 0) ri = 0; if (ci < 0) ci = 0;
      ri = Math.max(0, Math.min(rows.length - 1, ri + dr));
      ci = Math.max(0, Math.min(IS_COLS.length - 1, ci + dc));
      isSelect(rows[ri].id, IS_COLS[ci].k);
    }

    // ---------- 입력 ----------
    function isNeedUser() {
      if (isState.missing) { showToastNotification('서버 준비 필요', '특이사항 표를 만든 뒤(SQL 실행) 입력할 수 있습니다.', 'warning'); return true; }
      if (!isState.me) { isOpenUserPicker(); return true; }
      return false;
    }
    async function isCanEdit(row, col) {
      if (!col) return false;
      if (row && isLocked(row.id)) { isLockToast(); return false; }
      if (col.ro && !(await isNoDataEditable(row, col))) { showToastNotification('자동 입력 칸', `'${col.h}' 은(는) 거래처코드·제품코드를 넣으면 자동으로 채워집니다. ('데이터 없음'일 때만 직접 입력할 수 있어요)`, 'info'); return false; }
      if (row && row._new && row._rem && !isState.drafts.has(row.id)) { showToastNotification('작성 중인 행', `${row._rem.name} 님이 아직 저장하지 않은 행입니다.`, 'warning'); return false; }
      return true;
    }
    // 보이지 않는 입력 칸 : 한글(IME)이 첫 글자부터 조합되도록 (PC 마우스 환경에서만 · 휴대폰은 키보드가 뜨지 않게 제외)
    const IS_FINE = window.matchMedia ? matchMedia('(hover: hover) and (pointer: fine)').matches : true;
    function isCatchEl() {
      let c = isEl('isImeCatch');
      if (!c) {
        c = document.createElement('textarea'); c.id = 'isImeCatch'; c.autocomplete = 'off'; c.spellcheck = false; c.setAttribute('aria-hidden', 'true'); c.tabIndex = -1;
        Object.assign(c.style, { position: 'absolute', opacity: '0', pointerEvents: 'none', resize: 'none', border: '0', padding: '0', margin: '0', overflow: 'hidden', zIndex: 0, width: '2px', height: '18px', fontSize: '13px', background: 'transparent', color: 'transparent', caretColor: 'transparent', outline: 'none' });
        const go = () => {
          if (isState.edit || c._go || !isState.sel) return;
          const col = IS_COLS.find(x => x.k === isState.sel.col);
          if (!col || (col.ro && !IS_NODATA_EDIT[col.k])) { c.value = ''; return; }
          if (col.type === 'date') { const v = c.value; c.value = ''; if (v) isBeginEdit(v); return; }
          c._go = true; isBeginEdit(undefined, c).finally(() => { c._go = false; });
        };
        c.addEventListener('compositionstart', go);
        c.addEventListener('input', go);
      }
      const inner = isEl('isInner'); if (inner && c.parentElement !== inner) inner.appendChild(c);
      return c;
    }
    function isFocusCatch() {
      if (!IS_FINE || isState.edit || !isState.sel || !isHomeOn()) return;
      const a = document.activeElement;
      if (a && a !== document.body && a !== isEl('isWrap') && a.id !== 'isImeCatch' && !a.closest('#isBody')) return;   // 다른 입력 칸을 쓰는 중이면 그대로
      const c = isCatchEl(), td = isTd(isState.sel.id, isState.sel.col);
      if (td) { const r = isRectIn(td); c.style.left = (r.x + 4) + 'px'; c.style.top = (r.y + 6) + 'px'; }
      if (!c._go) c.value = '';
      if (document.activeElement !== c) c.focus({ preventScroll: true });
    }
    async function isBeginEdit(initial, adopt) {
      if (isState.sel && isPendId(isState.sel.id)) { isOpenPend(isState.sel.id); return; }
      if (!isState.sel || isNeedUser()) return;
      const sel = isState.sel;
      const col = IS_COLS.find(c => c.k === sel.col);
      const row = isFindRow(sel.id);
      if (!row || !(await isCanEdit(row, col))) { if (adopt) adopt.value = ''; return; }
      if (isState.sel !== sel || isState.edit) { if (adopt) adopt.value = ''; return; }
      if (initial == null && row[col.k] === IS_NODATA) initial = '';       // '데이터 없음'은 지우고 입력 시작
      isCloseEditor(false);
      let el;
      if (adopt) {                                                     // 보이지 않던 입력 칸을 그대로 편집 칸으로 (조합 중인 한글 유지)
        el = adopt; el.removeAttribute('style'); el.removeAttribute('aria-hidden'); el.tabIndex = 0;
      } else {
        el = document.createElement(col.ml ? 'textarea' : 'input');       // 상세내용은 여러 줄 (Alt+Enter 줄바꿈)
        if (!col.ml) el.type = col.type === 'date' ? 'date' : 'text';
        el.value = initial != null ? initial : (row[col.k] ?? '');
      }
      el.autocomplete = 'off';
      // 목록 칸(메인센터 · 내용 · 주체 · 귀책) : 누르면 설정 > 사유 목록 > 특이사항 관리 목록이 뜸 (직접 입력도 가능)
      el.id = 'isEditor';
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();                                      // 시트 단축키로 중복 처리되지 않도록
        if ((e.isComposing || e.keyCode === 229) && col.ml && (e.altKey || e.shiftKey) && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter')) {
          // 마지막 글자가 아직 조합 중일 때 Alt+Enter : 조합을 먼저 확정한 뒤 줄바꿈
          //  (Windows 한글 입력기는 Alt 를 누르면 조합을 끝내지 않음 → 조합 중에 줄을 바꾸면 그 글자가 새 줄에 한 번 더 들어감 : '하이' → '이아니')
          if (!el._nlWait) {
            el._nlWait = true;
            setTimeout(() => {
              if (!(isState.edit && isState.edit.el === el)) { el._nlWait = false; return; }
              if (el._cmp) isImeFinish(el);                               // 아직 조합 중이면 강제로 확정
              el._nlWait = false;
              isEditorNewline(el);
            }, 40);
          }
          e.preventDefault();
          return;
        }
        if (e.isComposing || e.keyCode === 229) return;          // 한글 조합 중에는 무시
        const sg = isState.sug;
        if (sg && sg.items.length) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sg.idx = (sg.idx + (e.key === 'ArrowDown' ? 1 : -1) + sg.items.length + 1) % (sg.items.length + 1); if (sg.idx === sg.items.length) sg.idx = -1; isSugRender(); return; }
          if (e.key === 'Enter' && sg.idx >= 0) { e.preventDefault(); isSugPick(sg.idx); return; }
          if (e.key === 'Escape') { e.preventDefault(); isSugClose(); return; }
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyB' || String(e.key).toLowerCase() === 'b')) {   // 굵게
          e.preventDefault();
          if (isEditSel()) isFmtSelection('bold'); else isSetBold('cell');
          return;
        }
        if (e.key === 'Enter' && col.ml && (e.altKey || e.shiftKey)) {          // 칸 안 줄바꿈
          e.preventDefault();
          if (el._nlWait) return;
          isEditorNewline(el);
          return;
        }
        if (e.key === 'Enter') { e.preventDefault(); isCommit(el.value, 'down'); }
        else if (e.key === 'Tab') { e.preventDefault(); isCommit(el.value, e.shiftKey ? 'left' : 'right'); }
        else if (e.key === 'Escape') { e.preventDefault(); isCloseEditor(true); }
      });
      el._cmp = !!adopt;                                                  // 숨은 입력 칸에서 넘어온 경우는 이미 조합 중
      el.addEventListener('compositionstart', () => { el._cmp = true; });
      el.addEventListener('compositionend', () => { el._cmp = false; });
      el.addEventListener('blur', () => { if (el._imeFix) return; if (isState.edit && isState.edit.el === el) isCommit(el.value, null); });
      if (col.suggest || col.opt) { el.addEventListener('input', isSugInput); el.addEventListener('compositionend', isSugInput); }
      if (el.parentElement !== isEl('isInner')) isEl('isInner').appendChild(el);   // 숨은 입력 칸은 이미 표 안에 있음 → 다시 붙이면 조합 중인 첫 글자가 끊김(ㅎㅏ이)
      if (col.type !== 'date' && !col.fixed) phraseAttach(el);
      isState.edit = { id: row.id, col: col.k, el, orig: row[col.k] ?? '', row };
      if (col.suggest && el.value && el.value !== IS_NODATA) isSugInput();
      if (col.opt) isSugInput(true);
      isPlaceEditor();
      if (!adopt) { el.focus(); if (el.type === 'text' || col.ml) { const n = el.value.length; el.setSelectionRange(n, n); } }
      else if (document.activeElement !== el) el.focus({ preventScroll: true });
      if (col.ml || adopt) el.addEventListener('input', () => { isPlaceEditor(); isEditorFollow(); });
      isTrack();
    }
    // 조합 중인 한글을 그 자리에 확정 : 잠깐 포커스를 뺐다가 되돌리면 브라우저가 조합을 끝냄 (편집 종료는 하지 않음)
    function isImeFinish(el) {
      const a = el.selectionStart, b = el.selectionEnd;
      el._imeFix = true;
      try { el.blur(); el.focus({ preventScroll: true }); } finally { el._imeFix = false; }
      el._cmp = false;
      try { if (document.activeElement === el && el.selectionStart !== Math.max(a, b)) el.selectionStart = el.selectionEnd = Math.max(a, b, el.selectionEnd); } catch (e) {}
    }
    function isEditorNewline(el) {
      const a = el.selectionStart, b = el.selectionEnd;
      el.value = el.value.slice(0, a) + '\n' + el.value.slice(b);
      el.selectionStart = el.selectionEnd = a + 1;
      isPlaceEditor();
      isEditorFollow();
    }
    // 편집 칸이 길어져 표 아래로 넘어가면 그만큼 자동 스크롤 (입력 위치가 늘 보이게)
    function isEditorFollow() {
      const ed = isState.edit; if (!ed || ed.el.style.display === 'none') return;
      const w = isEl('isWrap'), z = isZoomOf('home'), wr = w.getBoundingClientRect(), er = ed.el.getBoundingClientRect();
      const bottom = wr.bottom - Math.max(0, w.offsetHeight - w.clientHeight) * z - 6;     // 가로 스크롤 막대 위까지
      if (er.bottom > bottom) { w.scrollTop += (er.bottom - bottom) / z; ed.followed = true; isPlaceEditor(); }
    }
    // 입력 완료 · 취소 뒤 : 늘어났던 스크롤을 행에 맞춰 정리 (맨 아래 행이면 맨 아래로, 아니면 그 행이 다 보이게)
    function isAfterEditFit(ed) {
      const id = ed.id, col = ed.col;
      const fit = () => {
        if (isState.edit || !isCanPaint()) return;
        if (isState.sel && isState.sel.id !== id) return;                   // Enter 로 다른 행으로 옮겨 간 경우는 그쪽 기준
        const w = isEl('isWrap'), i = isState.viewIdx ? isState.viewIdx.get(id) : undefined;
        if (i !== undefined && i >= (isState.view || []).length - 2) { w.scrollTop = w.scrollHeight; isRenderBody(); w.scrollTop = w.scrollHeight; return; }
        const td = isTd(id, col); if (td) isEnsureVisible(td);
      };
      requestAnimationFrame(fit); setTimeout(fit, 120);
    }
    function isPlaceEditor() {
      const ed = isState.edit; if (!ed) return;
      const td = isTd(ed.id, ed.col);
      if (!td) { if (isState.viewIdx && isState.viewIdx.has(ed.id)) { ed.el.style.display = 'none'; return; } isCloseEditor(false); return; }
      ed.el.style.display = '';
      const r = isRectIn(td);
      const wide = ed.col === 'detail' ? 320 : ed.col === 'content' ? 280 : ed.col === 'delivery_date' ? 130 : 0;
      const lines = ed.el.tagName === 'TEXTAREA' ? ed.el.value.split('\n').length : 1;
      const fr = isFindRow(ed.id);
      Object.assign(ed.el.style, { left: r.x + 'px', top: r.y + 'px', width: Math.max(r.w, wide) + 'px', height: Math.max(r.h, lines * 16 + 14) + 'px', textAlign: fr && isFmtGet(fr, ed.col).a === 'c' ? 'center' : '' });
    }
    function isCloseEditor(refocus) {
      const ed = isState.edit; if (!ed) return;
      isSugClose();
      isState.edit = null;
      ed.el.remove();
      if (ed.followed) isAfterEditFit(ed);
      if (refocus) { isEl('isWrap').focus({ preventScroll: true }); setTimeout(isFocusCatch, 0); }
      isTrack();
    }
    async function isCommit(value, move) {
      const ed = isState.edit; if (!ed) return;
      isCloseEditor(true);
      const v = String(value ?? '').trim();
      const fc = IS_COLS.find(c => c.k === ed.col);
      if (fc && fc.fixed && v && !fc.fixed.includes(v) && v !== String(ed.orig ?? '').trim()) { showToastNotification('선택 확인', `${fc.h} 칸은 ${fc.fixed.map(x => `'${x}'`).join(' 또는 ')}만 넣을 수 있어요.`, 'warning'); return; }
      if (v !== String(ed.orig ?? '').trim()) {
        const row = isFindRow(ed.id), f = row ? isFmtGet(row, ed.col) : null;
        if (f && f.r.length) {
          f.r = isRebaseRuns(f.r, String(ed.orig ?? ''), v);
          const o = isColors(row); isFmtPut(o, ed.col, f);
          await isDraftSet(ed.id, { [ed.col]: v, [IS_COLOR_KEY]: Object.keys(o).length ? JSON.stringify(o) : '' });
        } else await isSetCell(ed.id, ed.col, v);
      }
      if (move === 'down') isMove(1, 0); else if (move === 'right') isMove(0, 1); else if (move === 'left') isMove(0, -1);
    }

    // ---------- 코드 → 자동 채우기 (order_data · 배송일이 같은 주문을 먼저 찾음) ----------
    // 거래처코드 → 거래처명 : 배차 업로드(dispatch_data) 기준 (같은 배송일 우선)
    //   메인센터도 배차의 메인센터, 고객사코드·고객사명은 주문 업로드(order_data)에서 찾음
    async function isLookupStore(code, date) {
      if (!code || !supabaseClient) return null;
      const key = code + '|' + (date || '');
      if (isState.cache.store.has(key)) return isState.cache.store.get(key);
      let res = null;
      try {
        const pickD = async (withDate) => {
          let q = supabaseClient.from('dispatch_data').select('business_name,main_center,center_name').eq('business_code', code);
          if (withDate) q = q.eq('delivery_date', date);
          const { data } = await q.order('delivery_date', { ascending: false }).order('id', { ascending: false }).limit(1);
          return data && data[0];
        };
        const pickO = async (withDate) => {
          let q = supabaseClient.from('order_data').select('center_name,client_code,client_name').eq('store_code', code);
          if (withDate) q = q.eq('delivery_date', date);
          const { data } = await q.order('delivery_date', { ascending: false }).limit(1);
          return data && data[0];
        };
        const d = date ? await pickD(true) : await pickD(false);      // 배송일이 있으면 그 배송일 자료만
        const o = date ? await pickO(true) : await pickO(false);
        let m = null;                                                    // 배차에 없으면 매장정보 업로드(store_master)로 보충
        if (!(d && d.business_name) || !(o && o.client_code)) {
          const r = await supabaseClient.from('store_master').select('client_code,client_name,store_name').eq('store_code', code).order('updated_at', { ascending: false }).limit(1);
          m = !r.error && r.data && r.data[0];
        }
        res = {
          found: !!((d && d.business_name) || (m && m.store_name)),
          store_name: (d && d.business_name) || (m && m.store_name) || IS_NODATA,
          client_code: (o && o.client_code) || (m && m.client_code) || '',
          client_name: (o && o.client_name) || (m && m.client_name) || '',
          main_center: (d && (d.main_center || d.center_name)) || (o && o.center_name) || ''
        };
      } catch (e) { return null; }
      isState.cache.store.set(key, res);
      return res;
    }
    // 제품코드 → 제품명 · 온도 · 단위 · 재고타입 : 주문 업로드(order_data) 기준
    async function isLookupProduct(code, store, date) {
      if (!code || !supabaseClient) return null;
      const key = [code, store || '', date || ''].join('|');
      if (isState.cache.product.has(key)) return isState.cache.product.get(key);
      let res = null;
      try {
        const pick = async (useStore, useDate) => {
          let q = supabaseClient.from('order_data').select('product_name,temperature,unit,item_designation,stock_type').eq('product_code', code);
          if (useStore) q = q.eq('store_code', store);
          if (useDate) q = q.eq('delivery_date', date);
          const { data } = await q.order('delivery_date', { ascending: false }).limit(1);
          return data && data[0];
        };
        const d = date ? ((store && await pick(true, true)) || await pick(false, true))          // 배송일이 있으면 그 배송일 자료만
                       : ((store && await pick(true, false)) || await pick(false, false));
        let m = null;                                                    // 주문에 없거나 단위가 비면 제품정보 업로드(product_master)로 보충
        if (!d || !String(d.unit || '').trim()) {
          const r = await supabaseClient.from('product_master').select('product_name,temperature,unit,item_designation,stock_type').eq('product_code', code).order('updated_at', { ascending: false }).limit(1);
          m = !r.error && r.data && r.data[0];
        }
        res = d ? { found: true, product_name: d.product_name || IS_NODATA, temperature: d.temperature || '', unit: String(d.unit || '').trim() || (m && m.unit) || '', item_designation: d.item_designation || '', stock_type: d.stock_type || '' }
            : m ? { found: true, product_name: m.product_name || IS_NODATA, temperature: m.temperature || '', unit: m.unit || '', item_designation: m.item_designation || '', stock_type: m.stock_type || '' }
                : { found: false, product_name: IS_NODATA, temperature: '', unit: '', item_designation: '', stock_type: '' };
      } catch (e) { return null; }
      isState.cache.product.set(key, res);
      return res;
    }
    // 바뀐 값(patch)에 따라 자동 칸 계산 · 못 찾으면 거래처명/제품명 '데이터 없음'
    async function isAutoFill(id, row, patch) {
      const out = {};
      const blank = (keys) => keys.forEach(k => { out[k] = ''; });
      const remember = (g, vals) => isState.autoVals.set(id + '|' + g, vals);
      const wasAuto = (g, key) => { const v = isState.autoVals.get(id + '|' + g); return !row[key] || row[key] === IS_NODATA || (v && v[key] === row[key]); };
      const run = async (g, codeKey, nameKey, keys, lookup) => {
        isState.miss.delete(id + '|' + codeKey);
        if (!row[codeKey]) { blank(keys); return; }
        const f = await lookup();
        if (!f) return;
        if (f.found || codeKey in patch || wasAuto(g, nameKey)) {
          const prev = isState.autoVals.get(id + '|' + g);
          keys.forEach(k => {
            // 메인센터를 직접 적어 둔 경우(자동으로 채운 값이 아닌 경우)는 그대로 둠
            if (k === 'main_center' && row.main_center && row.main_center !== IS_NODATA && !(prev && prev.main_center === row.main_center)) return;
            out[k] = f[k] ?? '';
          });
          remember(g, { ...out });
        }
        if (!f.found) isState.miss.add(id + '|' + codeKey);
      };
      if ('store_code' in patch || ('delivery_date' in patch && row.store_code))
        await run('store', 'store_code', 'store_name', IS_STORE_AUTO, () => isLookupStore(row.store_code, row.delivery_date));
      if ('product_code' in patch || (('store_code' in patch || 'delivery_date' in patch) && row.product_code))
        await run('product', 'product_code', 'product_name', IS_PRODUCT_AUTO, () => isLookupProduct(row.product_code, row.store_code, row.delivery_date));
      return out;
    }

    // ---------- 거래처명 · 제품명 추천 (배송일 기준 · 홈화면 매장명 검색처럼) ----------
    let isSugTimer = null, isSugSeq = 0;
    function isSugClose() { isState.sug = null; const b = isEl('isSuggest'); if (b) b.remove(); }
    async function isSugFetch(kind, kw, row) {
      if (!kw || !supabaseClient) return [];
      const like = `%${homeLikeEsc(kw)}%`;
      if (kind === 'store') {
        let q = supabaseClient.from('dispatch_data').select('business_code,business_name,main_center,center_name').ilike('business_name', like);
        if (row.delivery_date) q = q.eq('delivery_date', row.delivery_date);
        const { data } = await q.order('delivery_date', { ascending: false }).limit(300);
        let items = (data || []).filter(r => r.business_name).map(r => ({ code: r.business_code || '', name: r.business_name, sub: r.main_center || r.center_name || '' }));
        if (!items.length) {                                 // 배차에 없으면 매장정보에서 추천
          const m = await supabaseClient.from('store_master').select('store_code,store_name,client_name').ilike('store_name', like).limit(200);
          items = (!m.error && m.data || []).filter(r => r.store_name).map(r => ({ code: r.store_code || '', name: r.store_name, sub: r.client_name ? r.client_name + ' (매장정보)' : '매장정보' }));
        }
        return homeDedupe(items, i => i.code + '|' + i.name, kw, 30);
      }
      const get = async (useStore) => {
        let q = supabaseClient.from('order_data').select('product_code,product_name,temperature,unit').ilike('product_name', like);
        if (row.delivery_date) q = q.eq('delivery_date', row.delivery_date);
        if (useStore) q = q.eq('store_code', row.store_code);
        const { data } = await q.order('delivery_date', { ascending: false }).limit(300);
        return (data || []).filter(r => r.product_name).map(r => ({ code: r.product_code || '', name: r.product_name, sub: [r.temperature, r.unit].filter(Boolean).join(' · ') }));
      };
      let items = row.store_code ? await get(true) : [];         // 거래처가 정해져 있으면 그 거래처 주문 제품 먼저
      if (!items.length) items = await get(false);
      if (!items.length) {                                   // 주문에 없으면 제품정보에서 추천
        const m = await supabaseClient.from('product_master').select('product_code,product_name,temperature,client').ilike('product_name', like).limit(200);
        items = (!m.error && m.data || []).filter(r => r.product_name).map(r => ({ code: r.product_code || '', name: r.product_name, sub: [r.temperature, r.client].filter(Boolean).join(' · ') + ' (제품정보)' }));
      }
      return homeDedupe(items, i => i.code + '|' + i.name, kw, 30);
    }
    function isSugPlace(box, r) {                                       // 보이는 화면 안에 : 아래가 모자라면 칸 위로 · 오른쪽이 모자라면 왼쪽으로
      const wrap = isEl('isWrap'); if (!wrap || !box) return;
      box.style.maxHeight = ''; box.classList.remove('is-up');
      const head = 34, gap = 2;
      const visTop = wrap.scrollTop + head, visBot = wrap.scrollTop + wrap.clientHeight, visRight = wrap.scrollLeft + wrap.clientWidth;
      const below = visBot - (r.y + r.h) - gap - 4, above = r.y - visTop - gap - 4;
      const want = Math.min(260, box.scrollHeight);
      if (want > below && above > below) {                              // 위로
        const h = Math.max(80, Math.min(want, above));
        box.style.maxHeight = h + 'px'; box.style.top = (r.y - gap - Math.min(h, box.scrollHeight)) + 'px'; box.classList.add('is-up');
      } else {
        box.style.maxHeight = Math.max(80, Math.min(260, below)) + 'px'; box.style.top = (r.y + r.h + gap) + 'px';
      }
      const bw = box.offsetWidth;
      if (r.x + bw > visRight - 4) box.style.left = Math.max(wrap.scrollLeft + 4, visRight - bw - 4) + 'px';
      const on = box.querySelector('.it.on'); if (on) on.scrollIntoView({ block: 'nearest' });
    }
    function isSugRender() {
      const sg = isState.sug, ed = isState.edit;
      if (!sg || !ed) return;
      let box = isEl('isSuggest');
      if (!sg.items.length && !(sg.kind === 'opt' && sg.empty)) { if (box) box.remove(); return; }
      if (!box) { box = document.createElement('div'); box.id = 'isSuggest'; isEl('isInner').appendChild(box); box.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-sug]'); if (it) { e.preventDefault(); isSugPick(+it.dataset.sug); } }); }
      const td = isTd(ed.id, ed.col); if (!td) return;
      const r = isRectIn(td);
      Object.assign(box.style, { left: r.x + 'px', top: (r.y + r.h + 2) + 'px' });
      if (sg.kind === 'opt') {
        const h = (IS_COLS.find(c => c.k === sg.col) || {}).h || '';
        const fx = (IS_COLS.find(c => c.k === sg.col) || {}).fixed;
        box.innerHTML = `<div class="px-2 pt-1 pb-1.5 text-[12px] font-bold text-gray-400">${svEsc(h)} 목록 — ${fx ? '이 중에서 골라 주세요' : '직접 입력도 돼요'}</div>`
          + (sg.items.length ? sg.items.map((it, i) => `<div class="it ${i === sg.idx ? 'on' : ''}" data-sug="${i}"><span class="flex-1 min-w-0 truncate font-bold text-gray-900">${svEsc(it.name)}</span></div>`).join('')
            : `<div class="px-2 pb-1.5 text-[12px] text-gray-400">목록이 비어 있어요. 데이터 관리 &gt; 사유 목록 &gt; 특이사항 관리에서 추가할 수 있어요.</div>`);
        isSugPlace(box, r);
        return;
      }
      box.innerHTML = `<div class="px-2 pt-1 pb-1.5 text-[12px] font-bold text-gray-400">${sg.kind === 'store' ? '거래처 추천' : '제품 추천'}${ed.row && ed.row.delivery_date ? ` · ${svEsc(ed.row.delivery_date)} 배송일 기준` : ''} — 고르면 코드가 자동 입력됩니다</div>`
        + sg.items.map((it, i) => `<div class="it ${i === sg.idx ? 'on' : ''}" data-sug="${i}"><span class="flex-1 min-w-0 truncate font-bold text-gray-900">${svEsc(it.name)}</span><span class="font-mono text-[12px] text-[#007AFF] flex-none">${svEsc(it.code)}</span>${it.sub ? `<span class="text-[12px] text-gray-400 flex-none">${svEsc(it.sub)}</span>` : ''}</div>`).join('');
      isSugPlace(box, r);
    }
    function isSugInput(all) {
      const ed = isState.edit; if (!ed) return;
      const col = IS_COLS.find(c => c.k === ed.col); if (!col) return;
      if (col.opt) {                                                   // 고정 목록 : 처음엔 전체, 입력하면 걸러서
        const kw = all === true ? '' : ed.el.value.trim().toLowerCase();
        const list = col.fixed || (issueSheetOptions[col.k] || []);
        const items = list.filter(v => !kw || String(v).toLowerCase().includes(kw)).map(v => ({ name: v, code: '' }));
        isState.sug = { kind: 'opt', col: col.k, items, idx: -1, empty: !list.length };
        isSugRender();
        return;
      }
      if (!col.suggest) return;
      clearTimeout(isSugTimer);
      const kw = ed.el.value.trim();
      if (!kw) { isSugClose(); return; }
      isSugTimer = setTimeout(async () => {
        const seq = ++isSugSeq;
        let items = [];
        try { items = await isSugFetch(col.suggest, kw, ed.row || {}); } catch (e) { items = []; }
        if (seq !== isSugSeq || isState.edit !== ed) return;
        isState.sug = { kind: col.suggest, items, idx: -1 };
        isSugRender();
      }, 200);
    }
    async function isSugPick(i) {
      const sg = isState.sug, ed = isState.edit;
      if (!sg || !ed || !sg.items[i]) return;
      const it = sg.items[i], id = ed.id;
      isSugClose();
      isCloseEditor(true);
      const patch = sg.kind === 'opt' ? { [sg.col]: it.name } : sg.kind === 'store' ? { store_code: it.code, store_name: it.name } : { product_code: it.code, product_name: it.name };
      await isDraftSet(id, patch);
      isMove(0, 1);
    }

    // ---------- 저장 전 내용(draft) : 고치면 자동 체크 · 저장을 눌러야 반영 ----------
    async function isSetCell(id, col, value, quiet) { await isDraftSet(id, { [col]: value }, quiet); }
    async function isDraftSet(id, patch, quiet) {
      if (isLocked(id)) { isLockToast(); return; }
      const cur = isFindRow(id); if (!cur) return;
      let d = isState.drafts.get(id);
      if (!d) { d = { patch: {}, isNew: false, t: Date.now() }; isState.drafts.set(id, d); }
      Object.assign(d.patch, patch);
      isState.checked.add(id);
      isRender();
      const extra = await isAutoFill(id, { ...cur, ...d.patch }, patch);
      if (!isState.drafts.has(id)) return;              // 그 사이 취소/저장됨
      Object.assign(d.patch, extra);
      if (!d.isNew) {                                   // 원래 값과 같아진 칸은 변경에서 제외
        const base = isState.rows.find(r => r.id === id) || {};
        Object.keys(d.patch).forEach(k => { if (String(base[k] ?? '') === String(d.patch[k] ?? '')) delete d.patch[k]; });
        if (!Object.keys(d.patch).length) { isState.drafts.delete(id); isState.checked.delete(id); }
      }
      isRender();
      isSendDrafts();
    }
    function isAddRow(fields) {
      if (isNeedUser()) return null;
      const id = isNewId();
      isState.drafts.set(id, { patch: { delivery_date: isToday(), ...(fields || {}) }, isNew: true, t: Date.now() });
      isState.checked.add(id);
      isRender();
      isSendDrafts();
      if (!fields) {
        isSelect(id, 'store_code');
        isBeginEdit();
      }
      return id;
    }
    // 저장 : 체크된 행 중 저장 전 내용이 있는 것만 서버에 반영
    // 저장이 끝나기 전에 또 눌러도(빠른 두 번 클릭 · 적용 버튼과 겹침) 한 번만 실행
    let isSaving = null;
    function isSaveDrafts() {
      if (isSaving) return isSaving;
      isSaving = isSaveDraftsRun().finally(() => { isSaving = null; });
      return isSaving;
    }
    async function isSaveDraftsRun() {
      if (isNeedUser()) return;
      if (isState.edit) await isCommit(isState.edit.el.value, null);
      const ids = [...isState.drafts.keys()].filter(id => isState.checked.has(id));
      if (!ids.length) {
        showToastNotification('저장할 내용 없음', isState.drafts.size ? '저장할 행의 체크박스를 선택해 주세요.' : '수정한 내용이 없습니다. 고친 행은 자동으로 체크됩니다.', 'warning');
        return;
      }
      showBusy('저장 중...');
      let ok = 0, fail = 0, lastErr = null;
      const logs = [];
      try {
        for (const id of ids) {
          const d = isState.drafts.get(id); if (!d) continue;
          const pick = {}; IS_SAVE_KEYS.forEach(k => { if (k in d.patch) pick[k] = d.patch[k] === '' && k === 'delivery_date' ? null : d.patch[k]; });
          if (d.isNew) {
            const { data, error } = await supabaseClient.from(IS_TABLE).insert({ ...pick, created_by: isState.me, updated_by: isState.me }).select().single();
            if (error) { fail++; lastErr = error; continue; }
            isMerge(data);                                     // 실시간 알림(INSERT)이 응답보다 먼저 와서 이미 들어가 있으면 또 넣지 않음 (같은 행이 두 줄로 보이고 체크도 둘 다 되던 문제)
            isState.drafts.delete(id); isState.checked.delete(id);
            try { ibLinkPhotos(id, data.id); } catch (e) {}
            ['store_code', 'product_code'].forEach(k => { if (isState.miss.delete(id + '|' + k)) isState.miss.add(data.id + '|' + k); });
            if (isState.sel && isState.sel.id === id) isState.sel.id = data.id;
            isBroadcast('row', { row: data });
            logs.push({ action: '추가', row_id: data.id, field_key: '', field: '', old_value: '', new_value: [data.content, data.detail].filter(Boolean).join(' · '), row_label: isRowLabel(data) });
            ok++;
          } else {
            const base = isState.rows.find(r => r.id === id);
            if (!base) { isState.drafts.delete(id); continue; }
            const before = { ...base };
            const { data, error } = await supabaseClient.from(IS_TABLE).update({ ...pick, updated_by: isState.me, updated_at: new Date().toISOString() }).eq('id', id).select().single();
            if (error) { fail++; lastErr = error; continue; }
            Object.assign(base, data);
            isState.drafts.delete(id); isState.checked.delete(id);
            isBroadcast('row', { row: data });
            IS_SAVE_KEYS.filter(k => k in pick && String(before[k] ?? '') !== String(data[k] ?? '')).forEach(k => {
              if (k === IS_COLOR_KEY) {
                const a = isColors(before), b = isColors(data), ks = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(x => JSON.stringify(a[x] ?? null) !== JSON.stringify(b[x] ?? null));
                const nm = (x) => (IS_COLS.find(c => c.k === x) || {}).h || x, cl = isFmtDesc;
                if (ks.length > 3) {                                      // 행 전체처럼 여러 칸이면 한 줄로
                  const to = [...new Set(ks.map(x => cl(b[x])))].join('/');
                  logs.push({ action: '수정', row_id: id, field_key: IS_COLOR_KEY, field: `글자 서식 (${ks.length}칸)`, old_value: '', new_value: to, row_label: isRowLabel(data) });
                } else ks.forEach(x => logs.push({ action: '수정', row_id: id, field_key: x, field: `${nm(x)} 글자 서식`, old_value: cl(a[x]), new_value: cl(b[x]), row_label: isRowLabel(data) }));
                return;
              }
              logs.push({ action: '수정', row_id: id, field_key: k, field: (IS_COLS.find(c => c.k === k) || {}).h || k, old_value: String(before[k] ?? ''), new_value: String(data[k] ?? ''), row_label: isRowLabel(data) });
            });
            ok++;
          }
        }
      } finally { hideBusy(); }
      isRenderKeep(isAtBottom());                                      // 저장 후 : 보던 위치 그대로 (맨 아래에 있었으면 맨 아래)
      isSendDrafts();
      isLog(logs);
      if (fail) showToastNotification('일부 저장 실패', `${ok}행 저장 · ${fail}행 실패 — ${dbErrorMessage(lastErr)}`, 'warning');
      else showToastNotification('저장 완료', `${ok}행을 저장했습니다.`, 'success');
    }
    // 화면을 나가면 저장하지 않은 내용은 취소(롤백)
    function isDiscardDrafts(silent) {
      const n = isState.drafts.size;
      if (!n) return;
      isState.drafts.forEach((d, id) => { isState.checked.delete(id); ['store_code', 'product_code'].forEach(k => isState.miss.delete(id + '|' + k)); });
      isState.drafts.clear();
      isSendDrafts(true);
      if (!silent) showToastNotification('저장 안 한 내용 취소', `저장하지 않은 ${n}행의 수정 내용이 원래대로 돌아갔습니다.`, 'warning');
    }
    // 내 저장 전 내용을 다른 사람에게 알림 (전체 목록을 보냄)
    let isDraftTimer = null;
    function isSendDrafts(now) {
      clearTimeout(isDraftTimer);
      const send = () => {
        if (!isState.ch || !isState.me) return;
        const drafts = [...isState.drafts.entries()].map(([id, d]) => ({ id, isNew: d.isNew, t: d.t, patch: d.patch }));
        isBroadcast('drafts', { cid: isState.cid, name: isState.me, drafts });
      };
      if (now) send(); else isDraftTimer = setTimeout(send, 150);
    }
    async function isDeleteChecked() {
      if (isNeedUser()) return;
      const checked = [...isState.checked];
      const newIds = checked.filter(id => isState.drafts.has(id) && isState.drafts.get(id).isNew);
      let ids = checked.filter(id => isState.rows.some(r => r.id === id));
      if (ids.some(isLocked)) { isLockToast(); ids = ids.filter(id => !isLocked(id)); if (!ids.length && !newIds.length) return; }
      if (!newIds.length && !ids.length) { showToastNotification('선택 필요', '삭제할 행을 왼쪽 체크박스로 선택해 주세요.', 'warning'); return; }
      if (ids.length && !isDeleteChecked._ok) { showConfirmModal(() => { isDeleteChecked._ok = true; isDeleteChecked().finally(() => { isDeleteChecked._ok = false; }); }, '특이사항 삭제', `선택한 저장된 기록 <b>${ids.length}건</b>을 삭제합니다.<br>삭제한 기록은 되돌릴 수 없어요.`); return; }
      newIds.forEach(id => { isState.drafts.delete(id); isState.checked.delete(id); });
      if (ids.length) {
        const delRows = isState.rows.filter(r => ids.includes(r.id));
        const { error } = await supabaseClient.from(IS_TABLE).delete().in('id', ids);
        if (!error) ids.forEach(id => isState.gone.add(id));
        if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); isRender(); isSendDrafts(); return; }
        isLog(delRows.map(r => ({ action: '삭제', row_id: r.id, field_key: '', field: '', old_value: [r.content, r.detail].filter(Boolean).join(' · '), new_value: '', row_label: isRowLabel(r) })));
        isState.rows = isState.rows.filter(r => !ids.includes(r.id));
        ids.forEach(id => { isState.drafts.delete(id); isState.checked.delete(id); });
        isBroadcast('del', { ids });
      }
      if (isState.sel && !isFindRow(isState.sel.id)) isState.sel = null;
      isRender();
      isSendDrafts();
      showToastNotification('삭제 완료', `${ids.length + newIds.length}행을 삭제했습니다.`, 'success');
    }
    // 엑셀에서 복사한 여러 칸 붙여넣기 (선택한 칸부터 양식 순서대로 · 자동 칸은 건너뜀 · 모자라면 새 행)
    async function isPaste(text) {
      if (isNeedUser()) return;
      const grid = isParseTsv(text).slice(0, 500);                   // 칸 안 줄바꿈(Alt+Enter)도 한 칸으로
      if (!grid.length) return;
      const rows = isRowsView().filter(r => !(r._new && r._rem && !isState.drafts.has(r.id)));
      let ri = isState.sel ? rows.findIndex(r => r.id === isState.sel.id) : rows.length;
      if (ri < 0) ri = rows.length;
      const startCol = Math.max(0, IS_COLS.findIndex(c => c.k === (isState.sel ? isState.sel.col : IS_COLS[0].k)));
      showBusy('붙여넣는 중...');
      let n = 0;
      try {
        for (let i = 0; i < grid.length; i++) {
          const patch = {};
          grid[i].forEach((v, j) => { const c = IS_COLS[startCol + j]; if (c && !c.ro) patch[c.k] = c.type === 'date' ? isNormDate(v) : v.trim(); });
          if (!Object.keys(patch).length) continue;
          const target = rows[ri + i];
          if (target) await isDraftSet(target.id, patch, true);
          else { const id = isAddRow(patch); if (id) await isDraftSet(id, patch, true); }
          n++;
        }
      } finally { hideBusy(); }
      showToastNotification('붙여넣기 완료', `${n}행을 붙여넣었습니다. 확인 후 저장을 눌러 주세요.`, 'success');
    }
    function isNormDate(v) {
      v = String(v || '').trim();
      const m = v.match(/^(\d{4})[.\-\/년\s]*(\d{1,2})[.\-\/월\s]*(\d{1,2})/);
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      if (/^\d{5}$/.test(v)) { const d = new Date(Math.round((+v - 25569) * 86400000)); return d.toISOString().slice(0, 10); }   // 엑셀 날짜 숫자
      return v;
    }
    // ---------- 다운로드 : 달력(데이터 있는 배송일) → 선택 날짜 / 전체 → 메일 양식 ----------
    //  양식(웰스토리 · 유통물류 · 원앤원)은 추후 각각 다시 정의 예정 : 지금은 같은 기본 양식
    const IS_DL_FORMATS = { wellstory: { label: '웰스토리 메일' }, distrib: { label: '유통물류 메일' }, onenone: { label: '원앤원 메일' } };
    const isDl = { y: 0, m: 0, sel: null, scope: null };
    const isDlDates = () => new Set(isState.rows.map(r => String(r.delivery_date || '').slice(0, 10)).filter(Boolean));
    const isDlShow = (id, on) => { const m = isEl(id); m.classList.toggle('opacity-0', !on); m.classList.toggle('pointer-events-none', !on); m.classList.toggle('opacity-100', on); };
    function isOpenDl() {
      const today = isToday();
      isDl.y = +today.slice(0, 4); isDl.m = +today.slice(5, 7); isDl.sel = null;          // 오늘 기준 월
      isEl('isDlAllLabel').textContent = `전체 데이터 다운로드 (${isState.rows.length.toLocaleString()}건${isState.loadingAll ? ' · 불러오는 중' : ''})`;
      isDlRender();
      isDlShow('isDlModal', true);
    }
    function isCloseDl() { isDlShow('isDlModal', false); }
    function isDlMonth(d) { isDl.m += d; if (isDl.m < 1) { isDl.m = 12; isDl.y--; } if (isDl.m > 12) { isDl.m = 1; isDl.y++; } isDlRender(); }
    function isDlRender() {
      isEl('isDlMonthLabel').textContent = `${isDl.y}. ${String(isDl.m).padStart(2, '0')}`;
      const active = isDlDates();
      const first = new Date(isDl.y, isDl.m - 1, 1).getDay(), days = new Date(isDl.y, isDl.m, 0).getDate();
      let h = '';
      for (let i = 0; i < first; i++) h += '<div class="w-9 h-9"></div>';
      for (let d = 1; d <= days; d++) {
        const ds = `${isDl.y}-${String(isDl.m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, has = active.has(ds);
        h += `<button type="button" onclick="isDlSelect('${ds}')" class="calendar-day-btn ${has ? 'has-data' : ''} ${isDl.sel === ds ? 'active-selected' : ''}" title="${has ? '특이사항 있음' : '특이사항 없음 · 빈 양식으로 받기'}">${d}</button>`;
      }
      isEl('isDlGrid').innerHTML = h;
      isEl('isDlSelBtn').disabled = !isDl.sel;
      if (isDl.sel) { const n = isState.rows.filter(r => String(r.delivery_date || '').slice(0, 10) === isDl.sel).length; isEl('isDlSelLabel').textContent = `${isDl.sel} 다운로드 (${n}건)`; }
      else isEl('isDlSelLabel').textContent = '날짜를 선택해 주세요';
    }
    function isDlSelect(ds) { isDl.sel = ds; isDlRender(); }
    function isDlPick(scope) {
      if (scope === 'date' && !isDl.sel) return;
      isDl.scope = scope;
      const nChk = [...isState.checked].map(Number).filter(id => id > 0 && isState.rows.some(r => Number(r.id) === id && (scope === 'all' || String(r.delivery_date || '').slice(0, 10) !== isDl.sel))).length;
      isEl('isDlFmtSub').textContent = (scope === 'all' ? `전체 데이터 · ${isState.rows.length.toLocaleString()}건` : `배송일 ${isDl.sel}`) + (scope !== 'all' && nChk ? ` + 체크한 행 ${nChk}건` : '');
      const COLORS = ['#007AFF', '#FF9500', '#34C759', '#AF52DE', '#FF2D55', '#5856D6'];
      const opts = [{ id: 'all', name: '전체 고객사', icon: 'ph-buildings' }].concat(isAllTabs().filter(t => t.id !== 'home' && t.id !== 'handover'));
      isEl('isDlFmtList').innerHTML = opts.map((t, i) => { const c = isDlRowsFor(t.id); return `<button type="button" onclick="isDlRun('${svEsc(t.id)}')" class="ios-btn-tap w-full flex items-center gap-2.5 px-3.5 py-3 rounded-2xl bg-gray-50 border border-gray-200 text-left hover:bg-blue-50"><i class="ph-bold ${t.icon || 'ph-folder-simple'} text-lg" style="color:${COLORS[i % COLORS.length]}"></i><span class="flex-1 min-w-0"><span class="block text-[14px] font-semibold text-gray-900">${svEsc(t.name)}</span><span class="block text-[12px] text-gray-500" data-dl-count>${scope === 'all' ? '전체' : '날짜'} ${c.nDate}건${c.nChk ? ` <b class="text-[#007AFF]">+ 체크 ${c.nChk}건</b>` : ''}</span></span><i class="ph-bold ph-download-simple text-gray-300"></i></button>`; }).join('');
      isDlShow('isDlFmtModal', true);
    }
    function isCloseDlFmt() { isDlShow('isDlFmtModal', false); }
    function isDlRowsFor(fmt) {                                        // { rows, nDate, nChk } : 고른 날짜(또는 전체) + 체크한 행(날짜 상관없이), 고객사 기준으로 거름
      const dk = (r) => String(r.delivery_date || '').slice(0, 10).replace(/[./]/g, '-');
      const sel = String(isDl.sel || '');
      const byId = new Map(isState.rows.map(r => [Number(r.id), r]));
      const scoped = isDl.scope === 'all' ? isState.rows.slice() : isState.rows.filter(r => dk(r) === sel);
      const ids = new Set(scoped.map(r => Number(r.id)));
      const extra = [];
      [...isState.checked].map(Number).forEach(id => { if (id > 0 && !ids.has(id) && byId.has(id)) { extra.push(byId.get(id)); ids.add(id); } });   // 체크한 행은 날짜와 상관없이 포함
      const pick = xlRowsFor(fmt, scoped), pickX = xlRowsFor(fmt, extra);
      const rows = pick.concat(pickX).sort((a, b) => { const da = dk(a), db = dk(b); return da < db ? -1 : da > db ? 1 : a.id - b.id; });   // 배송일 오름차순
      return { rows, nDate: pick.length, nChk: pickX.length };
    }
    async function isDlRun(fmt) {
      const { rows, nDate, nChk } = isDlRowsFor(fmt);
      const tab = isAllTabs().find(t => t.id === fmt);
      const label = fmt === 'all' ? '전체고객사' : (tab ? tab.name : fmt).replace(/\s/g, '');
      const tag = isDl.scope === 'all' ? '전체' : isDl.sel;
      const done = () => {                                             // 받은 파일에 들어간 체크 행은 체크 해제 (고치는 중인 행은 그대로)
        const got = new Set(rows.map(r => Number(r.id)));
        const un = [...isState.checked].filter(id => got.has(Number(id)) && !isState.drafts.has(id));
        un.forEach(id => isState.checked.delete(id));
        if (un.length) isRenderKeep(isAtBottom());
        if (!rows.length) { showToastNotification('다운로드', `${isDl.scope === 'all' ? '전체' : isDl.sel} 특이사항이 없어 빈 양식으로 받았어요.`, 'success'); return; }
        showToastNotification('다운로드', `${isDl.scope === 'all' ? '전체' : isDl.sel} ${nDate}건${nChk ? ` + 체크한 행 ${nChk}건` : ''}을 받았어요.${un.length ? ` (체크 ${un.length}건 해제)` : ''}`, 'success');
      };
      if (fmt === 'all') { isDownloadRows(rows, `${label}_특이사항_${tag}`); isCloseDlFmt(); isCloseDl(); done(); return; }
      showBusy('엑셀 만드는 중... (사진 포함)');
      try {
        await costLoadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
        if (fmt === 'wellstory') await xlWellstory(rows, `웰스토리_특이사항_${tag}.xlsx`);
        else if (fmt === 'distrib') await xlDistrib(rows, `유통물류_특이사항_${tag}.xlsx`, { all: isDl.scope === 'all', date: isDl.sel });
        else await xlGeneric(rows, `${label}_특이사항_${tag}.xlsx`, tab ? tab.name : label);
        isCloseDlFmt(); isCloseDl(); done();
      } catch (e) { console.error(e); showToastNotification('다운로드 실패', '엑셀을 만들지 못했어요: ' + (e.message || e), 'warning'); }
      finally { hideBusy(); }
    }
    // ========== 다운로드 양식 (고객사별 엑셀 : 서식 · 병합 · 사진 포함, ExcelJS) ==========
    //  웰스토리 : 1건당 4줄 블록 / 유통물류 : 간선현황 + 특이사항 시트 / 추가한 탭 : 특이사항 시트 양식 / 전체 : 기본 표
    const XL_GREEN = 'FFE2EFDA', XL_GOLD = 'FFFFF2CC', XL_SLATE = 'FF44546A', XL_BLUE = 'FFDDEBF7';
    const xlFill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const xlBorder = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    const xlCenter = { horizontal: 'center', vertical: 'middle', wrapText: true };
    const xlColPx = (w) => Math.floor(w * 7 + 5);
    const xlShrink = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
    const XL_NOGRID = { views: [{ showGridLines: false }] };
    const XL_BLUE1 = 'FFD9E1F2';                                      // 파랑(강조 1, 80% 더 밝게)
    function xlRich(text, base) {                                      // ※ 가 있는 줄은 굵게 · 빨강
      const t = String(text ?? '');
      if (!t.includes('※')) return t;
      const lines = t.split('\n');
      return { richText: lines.map((ln, i) => ({ text: ln + (i < lines.length - 1 ? '\n' : ''), font: ln.includes('※') ? { ...(base || {}), bold: true, color: { argb: 'FFFF0000' } } : { ...(base || {}) } })) };
    }
    function xlBox(ws, r1, c1, r2, c2, opt = {}) {      // 범위 테두리 · 가운데 정렬 (opt.shrink : 셀에 맞춤)
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
        const cell = ws.getRow(r).getCell(c);
        cell.border = xlBorder;
        if (opt.center !== false) cell.alignment = opt.shrink ? xlShrink : xlCenter;
      }
    }
    function xlSaveBlob(buf, name, mime) {
      const blob = new Blob([buf], { type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
    // 사진 : 칸 크기에 맞게 줄이고 150PPI 정도로 압축 (JPEG)
    async function xlCompress(blob, boxW, boxH, cover) {
      const bm = await createImageBitmap(blob);
      if (cover) {                                                     // 칸에 꽉 차게 (가운데 기준 잘라 맞춤 · 비율 유지)
        const scale = 150 / 96, cw = Math.round(boxW * scale), ch = Math.round(boxH * scale);
        const k = Math.max(cw / bm.width, ch / bm.height), sw = cw / k, sh = ch / k;
        const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
        g.drawImage(bm, (bm.width - sw) / 2, (bm.height - sh) / 2, sw, sh, 0, 0, cw, ch);
        if (bm.close) bm.close();
        const out = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.82));
        return { buf: await out.arrayBuffer(), w: boxW, h: boxH, cover: true };
      }
      const k = Math.min(boxW / bm.width, boxH / bm.height, 1e9);
      const dispW = Math.max(1, Math.round(bm.width * k)), dispH = Math.max(1, Math.round(bm.height * k));
      const scale = 150 / 96;                                        // 화면 96dpi → 150PPI
      const cw = Math.max(1, Math.round(dispW * scale)), ch = Math.max(1, Math.round(dispH * scale));
      const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); g.drawImage(bm, 0, 0, cw, ch);
      if (bm.close) bm.close();
      const out = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.82));
      return { buf: await out.arrayBuffer(), w: dispW, h: dispH };
    }
    // 특이사항 행의 사진 찾기 : 현장 접수(업로드 내역) 사진 → 때때로 붙인 사진
    async function xlRowPhotos(rows) {
      const ids = rows.map(r => r.id).filter(id => id > 0), out = new Map();      // id → [사진1, 사진2]
      const add = (id, src) => { const a = out.get(id) || []; if (a.length < 2) { a.push(src); out.set(id, a); } };
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        try {
          const { data } = await supabaseClient.from(INCIDENT_TABLE).select('issue_row_id,photos').in('issue_row_id', part);
          (data || []).forEach(x => (x.photos || []).slice(0, 2).forEach(ph => { if (ph) add(x.issue_row_id, { url: ph.url || (ph.path ? supabaseClient.storage.from(INCIDENT_BUCKET).getPublicUrl(ph.path).data.publicUrl : '') }); }));
        } catch (e) {}
        try {
          const { data } = await supabaseClient.from('issue_sheet_photos').select('row_id,storage_path').in('row_id', part).order('id');
          (data || []).forEach(x => add(x.row_id, { path: x.storage_path }));
        } catch (e) {}
      }
      return out;
    }
    async function xlFetchPhoto(src) {
      try {
        if (src.path) { const { data, error } = await supabaseClient.storage.from(IB_PHOTO_BUCKET).download(src.path); if (error) throw error; return data; }
        if (src.url) { const r = await fetch(src.url); if (!r.ok) throw new Error(r.status); return await r.blob(); }
      } catch (e) { console.warn('사진을 불러오지 못함', e); }
      return null;
    }
    // ===== 엑셀 사진 : 마우스를 올리면 크게 보기 (셀 메모에 사진 채우기 → 올리면 확대 · 벗어나면 사라짐) =====
    //  ExcelJS 가 만든 메모(VML)를 JSZip 으로 열어, 메모 배경을 큰 사진으로 바꾸고 크기를 정함
    const XL_JSZIP = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
    function xlHoverNote(ws, hovers, sheetName, row0, col0, zoom, wPx, hPx, anchor, pos) {
      if (!zoom) return;
      const cell = ws.getRow(row0 + 1).getCell(col0 + 1);
      cell.note = { texts: [{ text: ' ' }] };
      hovers.push({ sheet: sheetName, row0, col0, zoom, wPt: Math.round(wPx * 0.75), hPt: Math.round(hPx * 0.75), anchor, leftPt: pos && pos.leftPt, topPt: pos && pos.topPt });
    }
    function xlXmlAttr(tag, name) { const m = new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`).exec(tag); return m ? m[1] : null; }
    function xlPathJoin(base, target) {
      if (target.startsWith('/')) return target.slice(1);
      const parts = base.split('/'); parts.pop();
      target.split('/').forEach(x => { if (x === '..') parts.pop(); else if (x && x !== '.') parts.push(x); });
      return parts.join('/');
    }
    const xlRelsPath = (p) => p.replace(/([^/]+)$/, '_rels/$1.rels');
    async function xlInjectHover(buf, hovers, Zip) {
      if (!hovers || !hovers.length) return buf;
      Zip = Zip || window.JSZip;
      const zip = await Zip.loadAsync(buf);
      const rd = async (p) => { const f = zip.file(p); return f ? f.async('string') : null; };
      const wbx = await rd('xl/workbook.xml'), wbr = await rd('xl/_rels/workbook.xml.rels');
      if (!wbx || !wbr) return buf;
      const relTarget = (xml, id) => { const m = [...xml.matchAll(/<Relationship\b[^>]*>/g)].map(x => x[0]).find(t => xlXmlAttr(t, 'Id') === id); return m ? xlXmlAttr(m, 'Target') : null; };
      const sheets = {};
      [...wbx.matchAll(/<sheet\b[^>]*\/?>/g)].forEach(m => { const name = xlXmlAttr(m[0], 'name'), id = xlXmlAttr(m[0], 'r:id'); const t = id && relTarget(wbr, id); if (name && t) sheets[name.replace(/&amp;/g, '&')] = xlPathJoin('xl/workbook.xml', t); });
      let n = 0;
      const bySheet = new Map(); hovers.forEach(h => { if (!bySheet.has(h.sheet)) bySheet.set(h.sheet, []); bySheet.get(h.sheet).push(h); });
      for (const [name, list] of bySheet) {
        const sp = sheets[name]; if (!sp) continue;
        const srx = await rd(xlRelsPath(sp)); if (!srx) continue;
        const vt = [...srx.matchAll(/<Relationship\b[^>]*>/g)].map(x => x[0]).find(t => /vmlDrawing$/.test(xlXmlAttr(t, 'Type') || ''));
        if (!vt) continue;
        const vp = xlPathJoin(sp, xlXmlAttr(vt, 'Target'));
        let vml = await rd(vp); if (!vml) continue;
        const vrp = xlRelsPath(vp);
        let vrx = await rd(vrp) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
        const byCell = new Map(list.map(h => [`${h.row0},${h.col0}`, h]));
        vml = vml.replace(/<(\w+):shape\b[\s\S]*?<\/\1:shape>/g, (sh, P) => {          // 접두어(v: · ns0: 등)와 상관없이
          const r = /<(?:\w+:)?Row>\s*(\d+)\s*<\/(?:\w+:)?Row>/.exec(sh), c = /<(?:\w+:)?Column>\s*(\d+)\s*<\/(?:\w+:)?Column>/.exec(sh);
          const h = r && c && byCell.get(`${r[1]},${c[1]}`); if (!h) return sh;
          n++;
          const rid = `rIdHover${n}`;
          zip.file(`xl/media/hover${n}.jpeg`, h.zoom.buf);
          vrx = vrx.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/hover${n}.jpeg"/></Relationships>`);
          const fill = `<${P}:fill xmlns:o="urn:schemas-microsoft-com:office:office" o:relid="${rid}" o:title="" recolor="t" rotate="t" type="frame"/>`;
          const fSelf = new RegExp(`<${P}:fill\\b[^>]*?\\/>`), fFull = new RegExp(`<${P}:fill\\b[\\s\\S]*?<\\/${P}:fill>`), open = new RegExp(`(<${P}:shape\\b[^>]*>)`);
          let s2 = fSelf.test(sh) ? sh.replace(fSelf, fill) : fFull.test(sh) ? sh.replace(fFull, fill) : sh.replace(open, `$1${fill}`);
          s2 = s2.replace(new RegExp(`(<${P}:shape\\b[^>]*style=)(["'])([^"']*)\\2`), (m, a, q, st) => { st = st.replace(/width:[^;]*/, `width:${h.wPt}pt`).replace(/height:[^;]*/, `height:${h.hPt}pt`); if (h.leftPt != null) st = st.replace(/margin-left:[^;]*/, `margin-left:${h.leftPt}pt`).replace(/margin-top:[^;]*/, `margin-top:${h.topPt}pt`); return a + q + st + q; });
          if (h.anchor) {
            const an = /<((?:\w+:)?)Anchor>[\s\S]*?<\/(?:\w+:)?Anchor>/;
            if (an.test(s2)) s2 = s2.replace(an, (m, X) => `<${X}Anchor>${h.anchor.join(', ')}</${X}Anchor>`);
            else s2 = s2.replace(/<((?:\w+:)?)Row>/, (m, X) => `<${X}Anchor>${h.anchor.join(', ')}</${X}Anchor>${m}`);
          }
          return s2;
        });
        if (!/xmlns:o=/.test(vml)) vml = vml.replace(/<xml\b/, '<xml xmlns:o="urn:schemas-microsoft-com:office:office"');
        zip.file(vp, vml); zip.file(vrp, vrx);
      }
      if (!n) return buf;
      let ct = await rd('[Content_Types].xml');
      if (ct && !/Extension="jpeg"/i.test(ct)) ct = ct.replace(/(<Types\b[^>]*>)/, '$1<Default Extension="jpeg" ContentType="image/jpeg"/>');
      if (ct) zip.file('[Content_Types].xml', ct);
      return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    }
    // ========== 매크로 파일(.xlsm) : 사진 붙여넣기 매크로 + '사진' 버튼 (웰스토리 H2 · 유통물류 특이사항 O1) ==========
    //  XL_VBA_1 / XL_VBA_2 : 시트 1개 / 2개용 VBA 프로젝트 (모듈 JettePhoto.JettePastePhoto · 문서 모듈 ThisWorkbook, Sheet1..N)
    const XL_VBA_1 = '0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAPgADAP7/CQAGAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAEAAABAAAAAEAAAD+////AAAAAAAAAAD////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////9////AgAAAAMAAAD+/////v///wYAAAAHAAAACAAAAAkAAAAKAAAACwAAAAwAAAANAAAADgAAAA8AAAAQAAAAEQAAABIAAAATAAAA/v///xUAAAAWAAAAFwAAABgAAAAZAAAAGgAAABsAAAAcAAAAHQAAAB4AAAAfAAAAIAAAACEAAAAiAAAA/v///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////1IAbwBvAHQAIABFAG4AdAByAHkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWAAUB//////////8JAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABQAAAAAeAAAAAAAAVgBCAEEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAQH//////////wgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+////AAAAAAAAAABfAFYAQgBBAF8AUABSAE8ASgBFAEMAVAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGgACAf///////////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAAAAAAAAGQAaQByAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAIB////////////////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAKwBAAAAAAAAVABoAGkAcwBXAG8AcgBrAGIAbwBvAGsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABoAAgEGAAAAAgAAAP////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAGgEAAAAAAABTAGgAZQBlAHQAMQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADgACAQMAAAAHAAAA/////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA0AAACoAAAAAAAAAEoAZQB0AHQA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';
    const XL_VBA_2 = '0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAPgADAP7/CQAGAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAEAAABAAAAAEAAAD+////AAAAAAAAAAD////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////9////AgAAAAMAAAD+/////v///wYAAAAHAAAACAAAAAkAAAAKAAAACwAAAAwAAAANAAAADgAAAA8AAAAQAAAAEQAAABIAAAATAAAAFAAAAP7///8WAAAAFwAAABgAAAAZAAAAGgAAABsAAAAcAAAAHQAAAB4AAAAfAAAAIAAAACEAAAAiAAAAIwAAAP7//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////1IAbwBvAHQAIABFAG4AdAByAHkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWAAUB//////////8KAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABQAAAAAfAAAAAAAAVgBCAEEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAQH//////////wkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+////AAAAAAAAAABfAFYAQgBBAF8AUABSAE8ASgBFAEMAVAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGgACAf///////////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAAAAAAAAGQAaQByAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAIB////////////////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAALkBAAAAAAAAVABoAGkAcwBXAG8AcgBrAGIAbwBvAGsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABoAAgEHAAAAAgAAAP////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAGgEAAAAAAABTAGgAZQBlAHQAMQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADgACAQMAAAD//////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA0AAACoAAAAAAAAAFMAaABlAGUAdAAyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOAAIBBQAAAAgAAAD/////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAKgAAAAAAAAASgBlAHQAdABlAFAAaABvAHQAbwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABYAAgH///////////////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAATAAAAQA8AAAAAAABKAGUAdAB0AGUATQBhAGkAbAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFAACAf///////////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABUAAABnHAAAAAAAAEoAZQB0AHQAZQBIAG8AdgBlAHIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWAAIBBgAAAAQAAAD/////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAAALUHAAAAAAAAUABSAE8ASgBFAEMAVAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAgEBAAAACwAAAP////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABvAAAAWwIAAAAAAABQAFIATwBKAEUAQwBUAHcAbQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFAACAf///////////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHkAAACzAAAAAAAAAP7///8CAAAAAwAAAAQAAAAFAAAABgAAAAcAAAD+////CQAAAAoAAAALAAAADAAAAP7///8OAAAADwAAAP7///8RAAAAEgAAAP7///8UAAAAFQAAABYAAAAXAAAAGAAAABkAAAAaAAAAGwAAABwAAAAdAAAAHgAAAB8AAAAgAAAAIQAAACIAAAAjAAAAJAAAACUAAAAmAAAAJwAAACgAAAApAAAAKgAAACsAAAAsAAAALQAAAC4AAAAvAAAAMAAAADEAAAAyAAAAMwAAADQAAAA1AAAANgAAADcAAAA4AAAAOQAAADoAAAA7AAAAPAAAAD0AAAA+AAAAPwAAAEAAAABBAAAAQgAAAEMAAABEAAAARQAAAEYAAABHAAAASAAAAEkAAABKAAAASwAAAEwAAABNAAAATgAAAE8AAAD+////UQAAAFIAAABTAAAAVAAAAFUAAABWAAAAVwAAAFgAAABZAAAAWgAAAFsAAABcAAAAXQAAAF4AAABfAAAAYAAAAGEAAABiAAAAYwAAAGQAAABlAAAAZgAAAGcAAABoAAAAaQAAAGoAAABrAAAAbAAAAG0AAABuAAAA/v///3AAAABxAAAAcgAAAHMAAAB0AAAAdQAAAHYAAAB3AAAAeAAAAP7///96AAAAewAAAP7/////////////////////////zGH//wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAG1sYABAAQAAAABADCqAgKQCQAgFAZIAwCogAAAtQMEAAoAHABWQkFQcm9qZYhjdAUANAAAQAIUagYCCj0CCgcCcgEACAUGEgkCErTX010GVAAMAiI8AgoWAnJzQHRkb2xlPgIZcwAAdABkAG8AbEAAZQANAGgAEV4BAAMqXEd7MDAwwDIwNDMwLQAIBAQGQwUJAwA0Nn0jMgAuMCMwI0M6XABXaW5kb3dzXABTeXN0ZW0zMgJcA2UyLnRsYiMAT0xFIEF1dG9AbWF0aW9uA6MPEYJzBgATggP//xkBgkdUaGlzV29yAGtib29rRwAYK4EIgEppgFNXgFJyAKhrAGKAA2+AAxqOF6oymhccgjpIggIxhpSqHoYELIRDIoIGK4ICAhmCl1NoZWV0MapHgjdTgC5lgAB0gCFaGogOMo4OvDcyzRsyNckbMs0bMvQbwZhKZQB0dGVQaG90b65HwKHAA0IUdEABUMAX2m9AAm/AHksKMlYK5SEKIcohCUUXTWFpbIhHABIKF00AYYB0dmwAIYoJMpQJcyDGN0hQb3Zlck1CSEA2dn3AAXJJQkIKTUJHCvEhEAGiAAAAAAAAAAABFrEAQXR0cmlidXQAZSBWQl9OYW0AZSA9ICJUaGkAc1dvcmtib28QayINCgqMQmFzAQKMMHswMDAyMFA4MTktABAwAwhDIwUSAwA0Nn0NfEdsEG9iYWwB0FNwYYJjAZJGYWxzZQwlAENyZWF0YWJsARUfUHJlZGVjbBJhAAZJZAAjVHJ1gQ0iRXhwb3NlFBwAVGVtcGxhdGVgRGVyaXYCEpJCdcBzdG9taXoERIMjBlCAGIAcIFN1YiABhZFfT3BlbigpCA0KIAAASmV0dABlSG92ZXJTdABhcnQNCkVuZImBFg0KFB5BY3SCCpE2IERlYRghb3CfIABCZWZvcmVDbAFATChDYW5jZWwAIEFzIEJvb2wIZWFu3RQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGksABBdHRyaWJ1dABlIFZCX05hbQBlID0gIlNoZUBldDEiDQoK6EIEYXMCdDB7MDAwwDIwODIwLQAgBAhGQwUSAwA0Nn0NfEcgbG9iYWwBxFNwBGFjAZJGYWxzZQEMJUNyZWF0YWICbBUfUHJlZGVjJGxhAAZJZAAjVHICdQ0iRXhwb3NlARQcVGVtcGxhdMBlRGVyaXYCJJJCgHVzdG9taXoERAGDIwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGksABBdHRyaWJ1dABlIFZCX05hbQBlID0gIlNoZUBldDIiDQoK6EIEYXMCdDB7MDAwwDIwODIwLQAgBAhGQwUSAwA0Nn0NfEcgbG9iYWwBxFNwBGFjAZJGYWxzZQEMJUNyZWF0YWICbBUfUHJlZGVjJGxhAAZJZAAjVHICdQ0iRXhwb3NlARQcVGVtcGxhdMBlRGVyaXYCJJJCgHVzdG9taXoERAGDIwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEptwBBdHRyaWJ1dABlIFZCX05hbQBlID0gIkpldAB0ZVBob3RvIgANCk9wdGlvbgAgRXhwbGljaSB0DQonIAJ8IHAhAYAgcGFzABZtYQBjcm8gKFdlbABsc3RvcnkgLzAgRGlzA7QBemlzAHN1ZSBzaGVlAHQpDQpQcml2AmEAakNvbnN0IABaV19XIEFzICBEb3VibAF/MzkqMA4jSA0jMA8jV19iRAojNDA0EEcLIzgUNjWRETELJDMzDUIKBxNGdW5jgmpVAChCeVZhbCBjUG9kZXOBGFOAeG5EZykHBQ0KIAAARCBpbSBwKAgLLCByaQEGTG8BBYgcAxdwJQA5U4C2dCgCLCwgGCIsIoCaAQ1Gb3IBAB09IDAgVG8gAFVCb3VuZChwC4QNAQBzgA1zICYgAENoclcoQ0xugGcocChpKSmEEEBOZXh0IGmDBVXBgRQNCkVuZMYz0jgwSGFzU4FthDpubYHMOUJvb2xlYcAOhQU6d0EFV29ya0J7IYctRWFjaAAHSW4gIFRoaXMBCGJvOG9rLkYKACNFMUlmGCB3LgSjABxUaGWDxyGABFRydWU6AKQsaXSILsY3dyA1SXOIUGljRDRzaHCCNHBoYXBlTzRCCsAcKCGACS5UeXCBJDEz2CBPcsENBgQxAFgeHbBBcmVhQDFHHndCfmkGQCwggwVhwAkBBlL4YW5nUCTBWMksTFiBBvHAWHdzLkIHS1XDPYAIjikCVccG5ANOb3SAB4B0ZXJzZWN0Qx6Ab3BMZWZ0QwB72iwiEymACOEEaABAIzPP5xp5MwEAQSRJZmg1IAxBFydTdWIgQ+Aeco8BDF8mRiaFAmtlZSg7n4cnSW/yKAFs5icuQ4BsmnTBbTHAXiAKLTEHGr5T4FFhCOgFwG1VLkEAHfNhKiJbPD4CFIMBnzGfMYODMcEERGVsZXTkGR/SLkCAYQIALBJVQ2xpwnADOnR1cmXjlk5QAmahAlZhcmlhbiWEfE+AxHJy4CdSZXxzdYAaQQ2MU8Ah4EVwFSHJYUENLkENYm9hpHJkQARtYWyAZuAqBHhsTARCaXRtYYZwAXDSA1BJQ1QjIR+rGN6G4CM+eGDgb3J0cFpvb23bUclKZQJ6N+KiQ8pmAmhnApPGYXQTQgSlxmNvoQFDaGEgcnRPYmrAQiwgum/qCm8oCoTJQQg9YEAAdmlyb24kKCJAVEVNUCIpYMQiJFxq4fhfevAMXyJDAAETFChOb3cgZ2igaG5uc3OCAkPgBxIokCgoUtBmKSAqKCAxMAAAKTIELmp8cGdAgpEGkAggZfAnV2BpZHRoOrEI8wBI8GVpZ2ikIPYBsAEgEbGwBC41OlgCYQFoYwHhBwNDb3B5dRzQIyBBAGFuY2U6PXhsgFNjcmVlbiykCycRAfMhzwZvd2wGb2gfQwIxPHAVIjyYFXMuQcBkZCgwLCAgAIUK55AAtAk0PmNvIwNTAHFKAi6TCC5MaW5lLnBWaXNpE4TAivQCQQegJFElRB5vRXZlbnt1L+YEUEGVHwIYAqMoICBGaWxlbhBEOj0zcR5wEGlsAEMxRTo98CJKUEekGWADSUF3LPegCYEDvy9QECQAXTFY06AbEQkioSioVP4vdGd023hYbFlhUpXFADLGAPcErGtpYAj4LnKnWmMMkwGjAHJlcGxhY2WGSVIHPkpiZWZvISNT715xOXcwmTNo2gBh3Vo1YV41wgopAmMKA6BOv9gAqz9JP9AAKz7XBWOCljBDb21t0B+AFXRsfYkRcLAZ4ACjKkMDEQI9ASCpIjUxMjI4LAA0NjQxMiwzMgAsNDkzMjQsNTAxNjUyVaSWWkdvYXBtRmFpbKcwIB09+iBCKmXylpcBsR2lASFomwSSsJpzxZrRBzA50QcEOThQADUzNjY04Cw0NzUzoAdMbqIehbDGVyQqRWxzZb4EEDM5NDWgCzA2MGFlDDQ2Mze/BLQERAO4BNcBTXNnQm94578JtglTEjg44AUAB0AB8DUyMDhBAf8H8gf9AhA1MDY0AQI0MzbhCBcwODU38QIAAqEEPjFQBTECQAegAZACNDYAIiksIHZiSW7/QCogQ4A3Yh54e6FqQnpdfOZy0A7gGC5SUU1hl8EAoENvbHVtZatmCBaD3BKwAXIgPCA1Y3KP1xGIIjEP1CM1MzRgDNHmADQxNBAUMJAPsQ1gNjUsNDjwJuAANQ3hDTGRAgMVNTI4NSI2iAM3NjfhADIwkjBjBTU3QQE0OOMAhDYyYxI0NTc5oBHHwhVjAgACNDcw4wBPFB9PFEMUdH7GE7XRNSArATGVKChyIC0gNfopYOo0AW1w4imdgEriYK3SSShxYXHtKJDYNdAGw/cAwAQzLCA35dXmA/Yy7wPjAzjvA8B0+QOwQno9EvE6gUKgAIDvqhtjjCA+UOuypGMgPLDHr6Dg3qNSCMFXPcAIOlhSA1OQKCZitgBsc2VJZiBjIAA+PSA1IEFuZAEAoDw9IDcgVGggZW4NCiAIAFNlAHQgYXJlYSA9ACBhMTogcmVwQGxhY2VJdAAeVChydWUHWEUDpk5vCHQgQQBeSGFzUEBpYyh3cywAbilrHbAiRjIdRjIIRgDTSR5mAw8BUgcZAFxyIDwEIDOCJSBNc2dCAG94IFUoIjQ5ADMyNCw1MTY1AjKAAjAxMiwzMkAsNDUzNDcHBzWANDY2NSw0MIAIiYUFODUADTUzNYAaMjQACjEwABOBFDI4RDU2iCM3NjcBBzIkMDADKzU3AQo0OCEDBzYyNDSDCzc5QDYsNDk4OAQHNREAEDQ3MAMHNTE0EYEyOTQ2gFMwODMBgBQ2IiksIHZiAEluZm9ybWF0AGlvbiwgdHRsADogRXhpdCBTLHVih3sClDEAk3dzAC5DZWxscyhyQCwgMTUpOkMGMklNBjYpxw56d0AHWoBXX0Q6IHpogQI4SF9ESlSBa4BqU2iQZWV0KAFTNDCBJ0Y5wAEASjc4OEABOPA4OSIpg3BHEUh+AqTePQAeXXlgoQISNb+zv7Ofv7OOs8gCgBZCC0lzgRhwaGluZ8wUx7fAojaRQ5s0MTTAYzA2YDN5AE4xNoICq18jBQMBNI44wFbCAeFeMTA5RANfQFOACKFfZFHiCDiBCzT4NDk5417ICrBi32DKBLFAaDQ3NwNsBA01QQkfm2GoKIpi7ChBNENsaYJwQzR0dXJlKA00CYgpMzOAcDQ3NTTKOSARM8ETNjNge6MqvfYpMIAEkSZSj8AKM0QDIWAKNjcsMUA1MTHENCxALyw0MyECIY4HoCafiJ+IdmJFeGMMbGH/JuomQXBwbARpY2IGLlNjcmVgZW5VcGTAAeBQPbggRmEGr4FUZIsxYIsAKS5TZWxlY3TzgwNhXnBpQXYAkGQvAAF4YXN0pAegM+EDjFwgAEVyci5SYWlzkGUgMTBgLyAs17iIODUzwLgwNjZBRo1DujbARyKzODAzgrkb4SEpMyIEoMETc2hwAcMTU2hhcGVzKMHAES5OYW1lRATER95JgntgBaScChQyBRRwEbYwIDpCNTIgD+APNYIC+8R1M0k1IB4gPYAIY06tFgGgEC5Mb2NrQXNacAAtUkE0IBgwgwNPAWITb3IgUmVzdcBtZSBOZXi0GGEDAFNjYWxlV2lkaHRoIMAaLdRMlgFIYGVpZ2h0qQHmBEcob1RvYB9ptCN3MMcgB3EDwgQ6IGj1ACMEh7YTcALQhzAgT3IhAp+iAP8T8AYOHpEQMzMgRTg0NDUAR5FERC4wNp45Px4/HtUSQAhraXAtID0gIlciJGpwYQUAED3AL3BvcnRa2G9vbWJb4Ass8HAwALpotANhwXECLmQOYWEDiwIBeQ5rQQF3IC/QDu23W2jwACAPPtABQgdCAqtDAUMCY8EFKAASKrABqi0ABCnAATIwAGv0AS2xBiggBPQBaPwBV2k3QAwhF3Q1RqJRpz0uQ0Byb3BMZWYBcGM0dzrzAFICHggBVG8N4S9jsA3iAEJvdHT8b20SASdBkQaXIuMjEQ/+Ohgf0g34KXMHohKxAKMCL8MGQgGgANcCUJF6bWU+biEDhCexnBZ8AhRDbPhlYXKRdsA6MHaAACIb42o6zkhDb21yBQ1GjwJ5gwIuRNBLyEmsIzuXYyOBEp4EQWRkxAQoIhYgVSgCHW0zRi5GaYBsbC5Vc2VylBt3AymPAqYWeqAWRgH2FnplLwNljhcgKwgswAA2B5gE7xjGBFZpc2livGxlq17/RflFAQBLkA0H3QwvRL+7ICAnIEQAIDogdGh1bWICbiACIEpQXzxhEGRkcj4wC2hpZJ5kYTuAOtFiIhNKWvUBEmHwqTIgsFlvd26AIG9uIG1vdWBFAGhvdmVyIGJ5gCBKZXR0ZUjRACGoGERpbSDRAyBBYHMgU3RyYCFQP3ND0gCRESwga3rBAET8b3VAEGcDIgMvHyEfcG30cyiyEiwjE9gGPxM5E0WnZyJADSIgJmIGKfuaKH0CUH8C3wb8FsU2wW3/IS1IBGstD3sIe8g2j3sfr+9RFd911nVWyHMfbRVtXxT/XxRWBA9uDwJ/bk8GzxMDAP9wIeE4UFiwBHIG+wGgEQDQ+9IBRAY8MQMTYLID2gHuCfcWP6UAwF96oNnmBKIBtAADsQEeBKuxAExlZnQgPSB3AHMuQ29sdW1uIHMoOCkuAaA6IEB6cy5Ub3ADcFJAb3dzKDIpAUANDAogCAAAkFBsYWNQZW1lbgGOMw46TghhbWUAMCJKWl8AIiAmIGFkZHKBDkZWaXNpYmwBJgIwBxtFbmQgSWYDAw8JC3RndC5TZRBsZWN0Aw9BcHAAbGljYXRpb24ALlNjcmVlblUkcGQADm5nAE9UcgR1ZQRCeGl0IFMAdWINCkZhaWwCOio7TXNnQm94ACBVKCI0OTMygDQsNTE2NTKAAgAwMTIsMzIsNJA1MzQ3AQo0OAIHADc4MDMsNTQ2EjaAFDA2gBE1MDiQMzYsNYEOIikAggBFcnIuRGVzYwhyaXABPSwgdmJARXhjbGFtgkQswCB0dGwNCoF5gldgDQpQdWIAU4EGIEBKZXR0ZU2AYFQgb2RvKCmOTzc3FDAwgUw2A0U4MzeFgU8yAD80NDU5gQWYNzE2Ag0FBzMzgQOgNTI2MjgABTDBAjgxNDcAMAARgBIwNoY0QQEBMDQ2IinBKmBJbmZvcsUqAB01ZDEywQ42NIRDxyAiAwAoxjEBDLYAQXR0cmlidXQAZSBWQl9OYW0AZSA9ICJKZXQAdGVIb3ZlciIADQpPcHRpb24AIEV4cGxpY2kgdA0KJyACfCBoAQGAIHpvb20gOoAgbW91c2UgAiIAYSBwaG90byAAKE8vUCBjb2wAdW1uKSAtPiAAc2hvdyBoaWQIZGVuA2pwaWN0AHVyZSBKWl88AGFkZHI+IGF0AQQwIEgNClByaQR2YQBnVHlwZSAAUE9JTlRBUEkIDQogAABYIEFzoCBMb25nAw5ZBw4IRW5kAjANCiNJAmYA00E3IFRoZYJuB01EZWNsYQB0AFB0clNhZmUgEEZ1bmMCcFNldAhUaW2AX0xpYiACIoBmcjMyIiAoAEJ5VmFsIGhXJ4ArBDKAHCwgAwtuSUBERXZlbnQQDXVwRWxhcACJhAwFC2xucAIygToIGimIBSBVSzhpbGzBVQY74BxHZQB0Q3Vyc29yUAZvwAyKHWxwUG9pNwMWhWlQFm1DLAk6I0X8bHNAas0er2TVOC9jmER/sF/VJWEZP1wKXEFbACZJqmYICFNA5G4BBFOAgCFKB0J1c3kBA0JvEG9sZWHIZ21PbBxkSQccCAOgAlNhdl5lQgPGBucD5hpV5CRj8G9kZXOHDwIY5RCBehREaSCEKMgCLCBpV+cqKAfDBXAAl1NAlHQCKAILLCAiLCIpEUMDRm9yQAc9IDAAIFRvIFVCb3WwbmQocGQDAQBzYAMAcyAmIENoclcAKENMbmcocCgIaSkpJAROZXh09CBpYwFVIQWDjOUZchwASXNzdWVTaGUEZXQDGFdvcmtzG8EBRxt38AIBFUVhY5JogANJbuCWaXMBBOBib29rLiYFwA/lFgkAnHcuZLZVKCI1ADM5NDUsNTEwADYwLDQ5MzI0ACw1NDYzNyIpTyKggWnoEkAGdzqAummWdCgZxh13cBx1YuC/MCBTdWLDv8LDU3QsYXJAHCMHT4DEcnLhQBhSZXN1gBIhCSMD8wAVhFE8PqEwwRFCD6AJAyYEaiZJcyBOb3R+aKA7tAWgA0hOYgRFUz0oIEFwYdVhQRcuRABpc3BsYXlDb5xtbQBw4AMBA29yINbBpgc9IFRydeCQQQuFXwdy4AV4bE5v5gEPAwcEHIBQhJYoMCwgKUAAMjCAAEGg22VzCHNPZmgnVGlja+8gJ+EsAhtWLG+gYD8sLywvx5QgEKMDTBUw4wFIafhkZVoAeacEixU/ET8R5j3lF4sVRmESXkgObXmPPw+jEd9U2nVNc2dNVsxpZL94kwFkdxEPxlf/h2fPB88HrWSfB50HbwdmB38UWM8czRwCWK8vhAEZK0PwaGVja5ILGwKvF2VKH/EOVwPFJfJWOmUsIG8B4QBPYmplY3QsyCBubblYd2EDDzlYDy8NKA0RO5kkUmVhZJMvDrcCKEGwR3ZlFVD/IUEZUVRNtSu0TEkE8wMSRX9TUqAxb1JtUg8FAwXqeHB7ZA0xVW+wFrRKSwH0C2kAbmRvdy5SYW5AZ2VGcm9tknsoIHB0LlgsYAQuWd/UF+IUoLcAtzgQb41Qyl9jca6BDShvKaEDIgYiQ2wCpAIoby5Dg7U9gCAxNSBPciAJAUY2QGpgIm8uUhC6Prg9IDOjEDUJ8Lki4HEBEANlbGxzKDEsUCAxKS4kTShiJix/0yY4dQM2WQjgI/cNSgFvA+IZPgtMZWZ0JCggbm0sIDPyDUpQg2AIjwkmIE1pZHMCnjQJCKg2uQCCBW4oIQQcKSC1UmoVgRdQaWPh4B9zdHMoYwdEBlEDC2EGtCJDQY5PcnBo9GFu+wE6/RwcCNIB4Cj/FJgrCOtYPwv1XbEDcQLSBP9rBk8/t4mnDbSpaD3Cisab81VBs5ZoYVHVbz5pPqEv39GU/jBBAfk40gRzQBsUG+NGCcMDIChzmC9Uch+XP6RMVxgkDcHkSA0jBicgAHRoZSBzbWFsAmwE6ndhcyBkZUhsZXSgaihEggAgiGtlecLqcmVtwFEsIGkQCbrqYYAIbm/xgAJ0b28fEh8SHxIfEv8fEhcSNS4hDYQM0CDZES9UPxNkoyVXMkIRg5KmASINorEECiAAAHMuRGVsEGV0ZQ0C0ElmIABOb3QgQWN0aQB2ZVNoZWV0LgBSYW5nZShhZABkcikuQ29tbUBlbnQgSXMBmGgAaW5nIFRoZW4DHV4GxEVuZCBTdQBiDQoNClByaRB2YXRlAQ4gU2gAb3dab29tKEIAeVZhbCBubSBAQXMgU3RyAF8pQQOXRGltIHMCFWiAYXBlLCB0cAEMIERvdWJsBLlPbgAgRXJyb3IgUgBlc3VtZSBOZRR4dAMZbQFebiA9owBXAxBTZXQATD0FwocLCgllAjZzKG5thEKFgI5zjn1FeGl0A2oHAREATIUhV2luZG/Ady5WaXNpgFICi7AuVG9wBiUAFTyLnMBvd3MoMikBEgMtVwgmjhADI3MCFj2BFCuEIDKFCUxlZnSMHABDb2x1bW5zKDw4KYIOhRQEJwALLTEBxQRaT3JkZXIgwjCWa0hpZGWCaxRngnfBAldvcmtzgR5DnWdAQkxlbihDaSktQCIw0VWBZ3cAB0lzvHN1gzRFH1JzxLF3Tmv9RQt3BXfEHYoND3lJSgBGCYqVIiJISgAAAAAAAAAAAAAASUQ9Ins1QTg2MDU4MS1CRUM1LTA3RTEtRTQzNy02N0U1MDJDNEUxQjJ9Ig0KRG9jdW1lbnQ9VGhpc1dvcmtib29rLyZIMDAwMDAwMDANCkRvY3VtZW50PVNoZWV0MS8mSDAwMDAwMDAwDQpEb2N1bWVudD1TaGVldDIvJkgwMDAwMDAwMA0KTW9kdWxlPUpldHRlUGhvdG8NCk1vZHVsZT1KZXR0ZU1haWwNCk1vZHVsZT1KZXR0ZUhvdmVyDQpOYW1lPSJWQkFQcm9qZWN0Ig0KSGVscENvbnRleHRJRD0iMCINClZlcnNpb25Db21wYXRpYmxlMzI9IjM5MzIyMjAwMCINCkNNRz0iOTY5NDUxQ0ExNEZDNTQwMDU0MDA1NDAwNTQwMCINCkRQQj0iQ0NDRTBCNjRBNEJEQTVCREE1QkQiDQpHQz0iNDE0Mzg2MEI4NzBCODdGNCINCg0KW0hvc3QgRXh0ZW5kZXIgSW5mb10NCiZIMDAwMDAwMDE9ezM4MzJENjQwLUNGOTAtMTFDRi04RTQzLTAwQTBDOTExMDA1QX07VkJFOyZIMDAwMDAwMDANCg0KW1dvcmtzcGFjZV0NClRoaXNXb3JrYm9vaz0wLCAwLCAwLCAwLCBDDQpTaGVldDE9MCwgMCwgMCwgMCwgQw0KU2hlZXQyPTAsIDAsIDAsIDAsIEMNCkpldHRlUGhvdG89MCwgMCwgMCwgMCwgQw0KSmV0dGVNYWlsPTAsIDAsIDAsIDAsIEMNCkpldHRlSG92ZXI9MCwgMCwgMCwgMCwgQw0KAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFRoaXNXb3JrYm9vawBUAGgAaQBzAFcAbwByAGsAYgBvAG8AawAAAFNoZWV0MQBTAGgAZQBlAHQAMQAAAFNoZWV0MgBTAGgAZQBlAHQAMgAAAEpldHRlUGhvdG8ASgBlAHQAdABlAFAAaABvAHQAbwAAAEpldHRlTWFpbABKAGUAdAB0AGUATQBhAGkAbAAAAEpldHRlSG92ZXIASgBlAHQAdABlAEgAbwB2AGUAcgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABzLcAQXR0cmlidXQAZSBWQl9OYW0AZSA9ICJKZXQAdGVNYWlsIg0ACk9wdGlvbiAARXhwbGljaXSwDQonPTQAAHQgArIEIG0AtCA6IGJhEHNlZCAAXFNlbgRkXwFvVGVtcGwAYXRlX1BpY3QAdXJlX0ZJTkEATCAodXNlciAAbW9kdWxlLCAAd29ya2luZyBQdmVycwCaKQFXLQQgcAMxIHJhbmcCZQBcc2hlZXQgAFt3ZWxsc3RvQHJ5XSBCMgAWSgAob3IgRykgeAAgbGFzdCBybwB3IG9mIEMgKBBtZXJngEZhd2GEcmUEKWJvZHmHJIEBWl0gSDIsIABRQGNlaG9sZABKIwBbcGhvdG9dIAGBK1tbVEFCTEUAXV0pIC0+IGJgaXRtYXAFTAMpVAJvAChCM34gLCAUQ2MABUUCBXN1YgBqZWN0IEgxKABUZXh0KSwgZ0EAHEgxNyAvgAI4MCAocHgBSTe8UHIEaXYAqyBGdW5jAQLnVShCeVZhbAAgY29kZXMgQYhzIFOAgW5nKYcCCA0KIAAARGltIERwKIgFLCBpAQNMrm+BAkgOgwtwQI9TAIoEdCgCFiwgIiwiq0AugQZGwEdpgAcwwUAAVUJvdW5kKHALxAYBAHPABnMgJiAAQ2hyVyhDTG6AZyhwKGkpKUQIUk6ARSBpwwJVQQoNkApFbmTGMw0KwDiEdWJAqCBTdWJDmYsBlcGUKIQQQ29uAHwAUElDX1BMQUOARUhPTERFUgcwqcG9X1/Cb18BCV/AvoFFQHdzRGF0YcEK7lfAnsKDgKFzQRcKBUcM8QGXUm93hQ2DSwQFwD/njQTAgooEQ28CFgEExxQtgctSACoABlIBuSwg+HJuZwDKBgSHCgSUAZMPiW4BtMsEhwx0b0xpM+AjqAVjYysCZwVhdAB0YWNoUGF0aDsiQKAVbKAN4jBFBG9sqEFwcIEDTyIRLAACR8UlIwJHBWlucyoFdxhkRG+CGg0Fc3RhAHJ0ZWRPdXRsCG9vayEEQm9vbIxlYcgOIRxIdG3iDDHlGHNpZ0sCiR5rZY5uaQXgbncFcFB4xzTAYm90dG9tJwLMFHhEaXbpCmBRKgIJJWRgRXZlbnQiKeQZLFggdHRuEEECPQB3IgA1MTIyOCw0NgA0MTIsMzIsNAA3NzAwLDUxMMw2OGVtZwo9IMAwwGICYaEzLkVuYWJsHmVDAyMFtQMAB0ZhbEpzREpP4L9ycgGnb9mAV0VIwW3hAlPgomRjQD0gVGhpcyFhYiVgMy5GYnMoIRYwOQkhFjk4oAA1MzY2wjSAFjUzMiKle+MIB+JD+ghIHSw0ODE1YjZgCjU2OeIIIwknA+7AoL5+IChKIGkUZiAitXPgTSBIfvhKIGXAGyHBI24mweMIEel3PSBMowFfSW5QY2x1ZCAyTYLFKINjH6CcQyIsIDKEGURJZqoHPCAyQBplA2RUAQBNc2dCb3iHIjnzIqI6OTg4NIACCDk0NMEBNjcsNZAwNjc2oQA0MCECRaAgOGAHNzMwoAA0ljCjBqADMwAkMDZAQ5A1MDgzACQ2IsDJAHZiRXhjbGFtLwI9okvHETIdQ2EnRXhn8X0xAbFVSWanEPFIPUQgNwYOSGFzgEdJCm5wAXNWEDgsIDHMMCnCDkgDMTA3HhVMmj1UIy5iSwQELkOhevoo8HUyEAs6AfgU9lG5I0V0UD1RimFuZFIFVAJvQxpBcmVhcygHlAcnGiQDSXMgTm+cdGjxX08aQxo0NKAZRYEZNEAaMTAwQRoxhDk2Qho4MzczoBpkMzKgGjQ2UABCATLFcho58AI0NzRQHNIaaDEwNVAANkABMjs4/DAzIQMgH98a3xrfGt8a4yUwuV89IEMgRAAWsTWB1BYiSDEiKS5yhl8DA1Zh3wLRAmA6LqCCdX9RkcoxgAiBHMICcxqVA28wd3MuQxB+wFwiQgPgAwAKKHhsVXAph6EBXTJgBD49IDNzI8FUaD0gQnVpQEwxl4MBATwJQjM6QiKwgmEWBCkpIEXhPOYDIgPUe2AGTGVuKFRy8GltJCjTAbACUojvHs/jHj9GMUY/OSw20jg5Ofg0OTYxOWACoiJQAPtZ+ZMgNDWRAuEkfzuYIAMF/6IlsAPQAXIHsAAEQm8FZQU50QE0MtJB0UTjCTQ5hjRgBaEBNjMyMTIs/zBFUGT0KeMD8ACvKK8oryjvj0O4jW8ibiJFbyJrImAED2cipIlvImoiRTM6RfloIkNjZSLmA2EiZ0RpjQQ9IOBBa0ZpbGWAc19NdWx0aWWkfxAJeQIPRAQAcAJDJQJwMtwzOZFBoHswFzDhXoUb4zAX0Bk1MzQwJkABM334NTI3gADTHF9CoRlgDcB2YkNyTGaAAAwGP/ckciO8IjYGICLCZzU0p8MtsExQADUyACE0sEwT4SjBBjYzcyBZZXMQTm8gK5AAUXVl5nPmIME0dmKQAXIZLyEH3UlxFrOhPSBHZXT7tJzwACjbndcW0wJ/Fp47QDc5LDExNzAANtYssDdwADEzADBwLkYPnDk4cBIhFdBYNDagAsg0NDERDzUyIAOTE31hEDThACddcj1/Ong6NImxOTI48wIxODPNBp3DPDRQB5AeiWE0OIMfhzEe3zjdOENyaXTwmo5srzh/F6g4RW5zMJFhpBVWaXNpgJ6DFUu3IA0KDQogAAB0bwBwUHggPSBHZQB0TG9uZ09yRABlZmF1bHQodwBzTWFpbC5SYQBuZ2UoIkgxNwAiKS5WYWx1ZSAsIDEyKQPwYm/QdHRvbSN+OAx+A0EAc3RhcnREaXYRAEEiPGQAB3N0eQBsZT0iImZvbgB0LWZhbWlseQA6JyIgJiBVKAAiNDg3MjksNAA0NTM2LDQ3MQAxMiw1MjQwNIAsODU0NSIpACMAIicsJ0JpbmeAZ3JhZSBJSQANAE1hbGd1biBHAG90aGljJyxzAGFucy1zZXJpCGY7IIIwc2l6ZQA6MTFwdDsiIkQ+IoNJZW5khUgvAwBJBQtib2R5SHQMbWwADIZaJiBNYUBya3VwVG+BDCjhARFUZXh0gUWDIgMdGGdhcIQchC0mIF8HgwwHAAt/aGVpZ2gcdDoBfIPQAG5weDvAIGxpbmUtFA6AYMAmbmJzcDsEW5YyAQINUElDX1BMQQBDRUhPTERFUv/BEN0NUSeGgBQozAfhKEVXkQWoa2VuAWMjW4SBIDUxMDg4AIAzMAFAATkzMjQsNTEoNjUyQ4BdRGtJZgAgSW5TdHIoMRYsQm6BZSwDEywgdgJigQNDb21wYXIAZSkgPiAwIFQYaGVuByLIelJlcDBsYWNlwnaBBCwgAUEBRW5jb2RlQYBuZEtlZXBMwDyAQnJlYWtzKAIY5CksRXwsIEC7zRuDGRBFbHNlEykiW1sAVEFCTEVdXSLfvSqKEuMkMgtGASalCAQGDG5kIC2FeVNldCAMb2zBfkAGb2xBcAhwLkPAInRlSXQQZW0oMIQMV2l0RmjEBGcNLlRvYAZ0IG9MaXN0qAJDQwmgAmNjrAJTdWJqeGVjdAFxIwEhGegDQkGgFUZvcm1hQQQyDycVIQ+jAcMPLkRpc4UgJnmnF2luc3BiF5vCA2CaSQACAAxvcsSVDGlnJCJEBEhUTUx/wQ3KCoUCCydkB4UlYD9OAG90IGF0dGFjAGhQYXRocyBJGnNBAmgAmGw8RGltwCBpIEFzIEGsxwLDYBzAAj0gMSCgJwgJYC5Db3VuCCLEDUwAZW4oRGlyKEPjIU7IBShpKQAARkulGAJBIgRtZW50cy6wQWRkINEGZwxOQDAEIGm1QndkRG9jAaPEV29yZEVkacFAKlNhZmUoIS4oygfAFGMFdiFNc2dCbwJ44YA3OSwxMTdZYAA2LCCC4AAxYwAwADcsMzIsNDgzIjfBxDkyOMEBNTRIMjAwAYU2NSHIObEABDAsOKEHoQY0oAYYMCw2AArAADEwNRODCkQDNDHACDQ4NAmiCjQwgQkxMjU2UCw1MDdjjzQiDDSQNzgwM+AMNjaAAiQwNqHTMDgh1TYiAQCCdmJFeGNsYUlgUmlvIJB0dIhfRwJv4DdDbGVhbkUceGnkNmUoYQFQYXMEdGUC6UFzQml0gG1hcEludG8HKQFDJiwgcm5nUGkH4ABMuwUxT24gRXICcsAFUmVzdW1lByIbVhdEH1JlY2lwBmkyH1ACb2x2ZUHybOEuRmGgQZwY9gTyC0xFSD8aIXsxNQAXNY438BQxEuJaNDY5AFzpchQ0NUEBNRAUJhbAAOeAGEBecRQ0NoADLxYuFuXTATciHjA2zwXPBcIF/jRDAZQC8AA/Gz8bPxs/G0fPEUQYdBZTYXaUVkQ4b0V28RbTADBTbGmCYwIHLldhaXRAMAB3ICsgVGltZcHCkygiMDowIADQbh/vA9cFYIZ4RgJ1ZWRPwHV0bG9va1wc8AEDgQbAAWJveEVtcBh0eSiiW0A5ODAp/8wCbyRpJAUAGT9EPA8CpFY//wGNZB8C7xW4JwEAUXV/Ag3RDkFGs2gnAmtulFRjwmVYAyBUcnUoAokdf7kAeC64J1AAkCkkSFAANePDQh9BSW5mUmrbJZ0ldA0KxgA6jzwbGOkjRWBuYWJsZdMhAmtk/5kiPxoUFr8Zz32fARIWjwEP+23vASRLnwF0IGJh2HNlUtBfrwEgo8WfAWGRAURhdGGdAcsiMAt0HPAUIJCEDQpFSA90FWF28G90diwgZWQfsQBgb5YEkqiwBC5OdWBtYmVyOiECAwFEwGVzY3JpcJEXTxr/TxpPGk8ajwtMJwNosE0RTtQ4MiJNOGBtNfFP4rCF8AomgCZDckxmtLOZKQM1MsAoICk1NykDwmShKUNyaXQwCsCiH3YpdAyYKaEwEhQNClAIcml2gJ4gRnVuQmOBDSBIYXOAHUkAbkNvbHMoQnkPwEvAGeEUYGtrc2hlZmWArmMBYzEXFxQBMsUVASmBAEJvbzEHNxqIc2hwghloYXBEOk2RkEVwJqIBSW6gBi4H0gF0FHVQaHAuVHmEcGUhkzMgT3IKAQdAlK5ONQNvcExlZiB0Q2VsbKCVbHXwbW4gPmCpcAsAEA8C9QICPAACMvOUqRCQBqFF/jrjJ9USn0YmleAFgxa3AofXFsAXEANzdXJldEvwVmlzafAkBBdDOZASDk9SshRjQyXStgBvciBSZXN1bQBlIE5leHQNCgIgAABEaW0gbnMAIEFzIE9iamWAY3QsIGV4cAk4YGluYm94B0ADakkAZiBvbEFwcC4ARXhwbG9yZXIAcy5Db3VudCAAPSAwIFRoZW6jA0wBAFNldAHAPQRgAEdldE5hbWVzAHBhY2UoIk1BsFBJIikLLANwPQA0AQEsRGVmYXVsdABGb2xkZXIoNgMIKwInLkRpc3BshGF5AxZFbHNlC0wDAcwFekFjdGl2ZQ+FWIcTAGYBE0lzIE7Ab3RoaW5ngmAOH4EHdUl0ZW0oMQhF/4AgAB2RIocRAQAAEAtYCQwAV2luZG93U3QYYXRlAaMHEEVuZAeAMIRwiAVPbiBFcsJyAOpHb1RvARgBDgBTdWINCg0KUBhyaXYBJAAHIFF1AGl0T3V0bG9vAGtTYWZlKEJ5+FZhbAM1x3VEM8YUDopHA0HBEmcfRnVuwFxvBG4gAHJXb3JkRSBkaXRvcgghaW4GcwqbQwV0aW1lbyB1dFNlY8EGRG9gdWJsZSmNoAGudIHHBywgd2REbwIMm0kJQaRUgBOEe0Rvh1UARG9FdmVudHP7C4xDET0FcQcHV0aNDgE1fi6HO5AQhUzMjwMQzaFFOHhpdAouQAuCNCAtDYA3PklLzwtMb29w/0MCQSjOMKAVgg6jN8U1DUgAUGFzdGVSYW4AZ2VBc0JpdG3AYXBJbnRvJwmEOfsMMKU5cgAZgALiB2UCIGAYY2VoYnphA1N0cjfAHURQATt3IpIgDGtzqGhlZUAJZoBjUgMJCaULc2hCR1NoYXAjhH4hB2hpZKECQ28MbGygBIAZLCBubYEhAlZhcmlhbpJX7EVIRyQgDz1BFgE4gw95YwN3c+OHYCJFSclHJwEBD2UgdGhlIHAAaG90byAvIG0AYWlsIGJ1dHQCb8Cfd2hpbGUgkGNvcHnhOnNvIQWAeSBhcmUgbgA/BGluIwdpY3R1cs/kC4ERgRlAUWV36BmjA0JGYBdFYWNooiBJHm7BEwIhqFnARExlZih0JChABC5hriwgBDUpwAkiSmV0dDBlIiBBID5BA1ZpvHNpAGiDRwkCgJA6QRD4LkFkIwWBCOMLgV9BAqujAcElQ0AbUOMXIACFAGVhcmFuY2U6AD14bFNjcmVl48AwQBZtYXQhAmNI0Sg/xhpgNqAagA/nGUYcKENB4EUobm0pKUgVLfIxKBNubWcoJUckXQAVDG50AA4DBFdpdGgZJQQuRuAAxw0uQ2xLgBiDFnQqgS5UYQw9R4lYiAMgBndhcuE2VIRydajRLldyYYHJz+QUZQWgC4ACRmEq10A38cDNZWN1AHCvyOUVxBDkIiLTA1NlIUbIyEoMBxIVCRFwAGxsYXBzfmWvZ6dn8RL0MLIDkB5seGljYXEp9AaRAPJCU9BwZWNpoD411ANRSfHiYUVIOr9mG1VvIG8gh28gbyBkIE1zZ0IghQBVKCI0NDUzNgAsNDc1NDgsMwAyLDQ4NTM3LEA1MDY2OCyQATQkNywAAjkyoQE1MKg3MjSQAjSQAjXBAhAiKSAm8QouRGUgc2NyaXCzRXZi4EV4Y2xhUBziACAGEDUxMjLQBDY0MQFyBDQ3NzAwLDXwMTA2OIGOT3JHcgCGBmGgG3FSVG9NZXIAZ2VkQXJlYXN/5FV5VNJwkgCXT6JXVFZ1CbgAbWHPAiBtaW5CUmEBTG9uZyECePHZAGluQ7oB1gAPWjpS/2ArQQoPbKAft2WfVlsEsQEudaMB3CCwcW7DRmVs8mybTmMuAhOCAS8zMgU9cBA9dQJxFR8CUQdVbvlACih1cQ8InnkwoiUQcwOxAGIUPSB1LlJvnHc6gxPRAKA0dW0kCLOyFSQCICtzANWyLdVA/0IWlwNyAqMArgLRFx0dFhKyYRESdS5iI/oRYeIH/jwDC1IZpAuCAawCRAjSAv5D1gIBCrUBvwUgC3IA+Ar/sInCDwMEYxC/ArkNHQhxAv9uEGMFdQmDEx8DjxNyG1QfT9Ee7zbjNpFicy5yASjbIQohJSjREpMxKZCmVgG7QA0TMim0PS+UCD5McFEBYA9fSW5jbHVkH/AxUwflkz2PYwFjb2zGTAF7iJIsIE/iR9AB/zMC0QlgFVQ6QWYCQis7AgT/Mz0wa/Y+JHxTD2MN4Q/WGRIsFwgpLiAOKHhs+FVwKVcjQT+EJSAIqzf/Dw8CD7AG5AKaH39CejcpsN8CDCBCFwGSfBYMclkLiz7/sXW8QtIPh0EkKgsBvyoucdmxtiBXgp4QET5CCpQBH38QdBAQDG8jbCNNYXIAa3VwVG9IdG3+bLQioiJUs6cAjNFJAYGCAEhxtgB0bWxFbmNvZABlQW5kS2VlcABMaW5lQnJlYQBrcyhzKQ0KIAEAAHQgPSBSZWcAZXhSZXBsYWMAZUFsbCh0LCAAIlxbXFtCXF0AXF0oW1xzXFOQXSo/KQEkXC8CKAIiAEI8Yj4kMTwIL2I+ABhUcnVlASCgQzooI1swLQA5QS1GYS1mXVB7Nn0pEWJDBmJzAHBhbiBzdHlsAGU9IiJjb2xvAHI6JDE7IiI+MCQyPC8BHAx8TWGAcmt1cFRvSAD5AQCHdA0KRW5kIABGdW5jdGlvbgANCg0KUHJpdhhhdGWGCY5VQnlWAGFsIGlucHV0AFRleHQgQXMgAFN0cmluZywgAQMNcGF0dGVyboUPDHIDIldpdGgPDgBpZ25vcmVDYQRzZYENQm9vbGUYYW4phxODX0RpbYMAI4EKT2JqZWOAXxGBClNldIEKPSBDCYDddGUDDSgiVkKAU2NyaXB0LgBhEEV4cCKEgXJlLg0FUT0FK0YGR2xvYg1AIz0CTUYFTXVsdO5pAYcNBkgtPYgwwwdMTtdACEAMxAMoBlAsyUWAKG8eZMFuVa3DUnOHTU5QcyuCn8Mgc4CQJsGRJmFYbXA7xUdNCDxCCGzGdBYIwZgiJmcXCAAAEUEIcXVv1gh2YkPIckxmQs1yPtYITggL2ELADnNgU0dldEwAb25nT3JEZWYWYcA8RCh24SZWYXLYaWFuIDRjAmQjBEABPnVCUOEG4isBAeMRSWYAIElzTnVtZXIwaWModoADwA9MZRhuKENAMOABKSA+wCAwIFRoZe8OoVfITG5ngQZFbMBJ8AMD6Q8/GyBCdWlsZABFbWFpbExpcxHlGnJuZyEWUmFuZGdlsmtjZSBVJQQsECB0bXCtBEZvciAgRWFjaEMFSW75YQouQ2ABwC3hA+QgwR5gVHJpbSSDH4EFLr1CFynJIOEL4JCgACYga0OyBSADIjsgIoMLTj9BjqED5i3hDOAHYAo9IIIyiQpMZWZ0JEED4ixnBC0gMiRHqyNjEAOfKsEyT3V0bG9vEGtBcHBgKlJlZsHgr2FydGVk5ALNl3MJlQEsb2wgBw0DTAg9GCBGYYBAYwNPbiCIRXJygC5SZXMgS/dCIOeewwk9AhPjnkBk5AjCLkADbGljYSEXJWaBpglHb1RvIDDGKAHjCElzIE5vdGj/YD0iKQc6lxANEWuwOBG2ET8kEgARsxKvJWeyAThJZh/HI+o1IAUCCv88IFBpAGNrRmlsZXNfhbJfKKIcQ29sbFANkzID5RxmZLccLCAgeHGLAiwgaRtCQQkwAz0KIBgRLpEGRGlhbDBvZygz1BFScmZkQRcRLlRpdGxhZlUAKCI1MjM5MiwANDg1MTIsNTQgNjI0LDOBADAywDgsNTEwNlIAoAEBQAE0NDI1Niw0CDc0N1AAOTQ2NEAsNTA4MzaiATCFsAA2wAI0NzA4EgRgNDQwNjCEAFEANUA3MzMsNDEJGy7JgGxvdzIRU2UxDtoXRxICwAwgdXMuQyAwciF/AS5BZGQxDDQ3QjdQBzQ2MzDdCyJiKSAsKi4qJD/kIC4AU2hvdyA8PiD8LTG8KWUVPBuQCVQjqwLwRXhpdMgfZgGYIxUF8+EcUARld64fhVBRBvAIBm/gCeIQZWRJdGXibcAPb3VuCDIBAMAEs7IPmwIoadgV0k1plyw/QSBnI/8NIAW/LL4sV2ECaUEwYm94RW1wHHR5lGB8SEVudGltgGVvdXRTZWMqbgMUTT9EbyBTYWZl+zEVNzFuAoh1BdAEoAcZAXtDo4AZbHQj0Q1AA+Q5LmFAO05hbWXwq4B/InBNQVBJJSiCRvMEPQcQA5EC9HFGb2xkZWhyKDRYtlSgDAQoRAJvRxZEb0V2ZW4edNhqz03JTWAGU2VuAmSgfFJlY2Vpdt+4Lo8QhxB1VdIKLlghkAn/w2/rIVwafjWvK68rBACpRWNhBXAwdyAr8hAydSjQIjA6MCAAMpk9sAp5AhMgPMATY3RRcSBzOAg2NDCkWUxvb3BIIFdoQCggKNMCLZggdCkhA2YjDQp1ED46lEyODcRtjyuDK1N1wmKxNWNlUXWSA9FbAeWLZWFsbHlLaf8zimV2f3JbHMRkyAPyDdIUe8AGhytzgsmtxVABbW1XGZTFU2igiOaqaC5SAHVuICJ0YXNrAmtRBi9GIC9JTaMhIDJwZXhlcLAwA9kD4w/SBwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const xlB64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
    const XL_EMU = 9525;
    function xlBtnAnchor(bt, id) {
      return `<xdr:twoCellAnchor xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" editAs="absolute"><xdr:from><xdr:col>${bt.col}</xdr:col><xdr:colOff>${bt.x1 * XL_EMU}</xdr:colOff><xdr:row>${bt.row}</xdr:row><xdr:rowOff>${bt.y1 * XL_EMU}</xdr:rowOff></xdr:from>`
        + `<xdr:to><xdr:col>${bt.col}</xdr:col><xdr:colOff>${bt.x2 * XL_EMU}</xdr:colOff><xdr:row>${bt.row}</xdr:row><xdr:rowOff>${bt.y2 * XL_EMU}</xdr:rowOff></xdr:to>`
        + `<xdr:sp xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" macro="[0]!${bt.macro || 'JettePastePhoto'}" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${id}" name="${bt.name || 'JettePhotoButton'}" descr="${bt.descr || '클립보드의 사진을 고른 칸의 사진 자리에 넣어요'}"/><xdr:cNvSpPr/></xdr:nvSpPr>`
        + `<xdr:spPr><a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${bt.color || '007AFF'}"/></a:solidFill><a:ln><a:noFill/></a:ln></xdr:spPr>`
        + `<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="ko-KR" altLang="en-US" sz="1000" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>${bt.text || '📷 사진'}</a:t></a:r></a:p></xdr:txBody></xdr:sp>`
        + `<xdr:clientData fPrintsWithSheet="0"/></xdr:twoCellAnchor>`;
    }
    async function xlInjectMacro(buf, mac, Zip) {
      Zip = Zip || window.JSZip;
      const zip = await Zip.loadAsync(buf);
      const rd = async (p) => { const f = zip.file(p); return f ? f.async('string') : null; };
      const wbx0 = await rd('xl/workbook.xml'), wbr0 = await rd('xl/_rels/workbook.xml.rels');
      if (!wbx0 || !wbr0) throw new Error('통합 문서 구조를 읽지 못함');
      const relTarget = (xml, id) => { const m = [...xml.matchAll(/<Relationship\b[^>]*>/g)].map(x => x[0]).find(t => xlXmlAttr(t, 'Id') === id); return m ? xlXmlAttr(m, 'Target') : null; };
      const sheets = [...wbx0.matchAll(/<sheet\b[^>]*\/?>/g)].map(m => ({ name: (xlXmlAttr(m[0], 'name') || '').replace(/&amp;/g, '&'), path: xlPathJoin('xl/workbook.xml', relTarget(wbr0, xlXmlAttr(m[0], 'r:id')) || '') }));
      if (sheets.length !== mac.nsheets) throw new Error(`시트 수가 달라요 (${sheets.length})`);
      // VBA 프로젝트 · 형식
      zip.file('xl/vbaProject.bin', xlB64(mac.vba || (mac.nsheets === 2 ? XL_VBA_2 : XL_VBA_1)));   // mac.vba : 다른 매크로 (물품 구매 관리 발주서 : purchase.js PM_VBA_ORDER)
      let ct = await rd('[Content_Types].xml');
      ct = ct.replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml');
      if (!/Extension="bin"/i.test(ct)) ct = ct.replace(/(<Types\b[^>]*>)/, '$1<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>');
      zip.file('xl/_rels/workbook.xml.rels', wbr0.replace('</Relationships>', '<Relationship Id="rIdJetteVBA" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>'));
      let wbx = wbx0.replace(/\scodeName="[^"]*"/g, '');
      if (/<workbookPr\b/.test(wbx)) wbx = wbx.replace(/<workbookPr\b/, '<workbookPr codeName="ThisWorkbook"');
      else if (/<bookViews\b/.test(wbx)) wbx = wbx.replace(/<bookViews\b/, '<workbookPr codeName="ThisWorkbook"/><bookViews');
      else wbx = wbx.replace(/<sheets\b/, '<workbookPr codeName="ThisWorkbook"/><sheets');
      zip.file('xl/workbook.xml', wbx);
      // 시트 코드 이름 (VBA 문서 모듈과 맞춤)
      for (let i = 0; i < sheets.length; i++) {
        let x = await rd(sheets[i].path); if (!x) continue;
        const cn = `Sheet${i + 1}`;
        if (/<sheetPr\b/.test(x)) x = x.replace(/<sheetPr\b([^>]*?)\scodeName="[^"]*"/, '<sheetPr$1').replace(/<sheetPr\b/, `<sheetPr codeName="${cn}"`);
        else x = x.replace(/(<worksheet\b[^>]*>)/, `$1<sheetPr codeName="${cn}"/>`);
        zip.file(sheets[i].path, x);
      }
      // 그림 이름 (JP_ 칸 사진 / JZ_ 숨긴 확대 사진) : 추가한 순서대로
      for (const [shName, names] of Object.entries(mac.picNames || {})) {
        if (!names || !names.length) continue;
        const sh = sheets.find(s => s.name === shName); if (!sh) continue;
        const srx = await rd(xlRelsPath(sh.path)); if (!srx) continue;
        const dt = [...srx.matchAll(/<Relationship\b[^>]*>/g)].map(x => x[0]).find(t => /\/drawing$/.test(xlXmlAttr(t, 'Type') || ''));
        if (!dt) continue;
        const dp = xlPathJoin(sh.path, xlXmlAttr(dt, 'Target'));
        let dx = await rd(dp); if (!dx) continue;
        let k = 0;
        dx = dx.replace(/<((?:\w+:)?)pic>[\s\S]*?<\/\1pic>/g, (pic) => {
          const nm = names[k++]; if (!nm) return pic;
          return pic.replace(/<((?:\w+:)?)cNvPr\b([^>]*?)(\/?)>/, (m, X, attrs, sl) => {
            attrs = attrs.replace(/\sname="[^"]*"/, '').replace(/\shidden="[^"]*"/, '');
            return `<${X}cNvPr${attrs} name="${nm}"${nm.startsWith('JZ_') ? ' hidden="1"' : ''}${sl}>`;
          });
        });
        if (k !== names.length) console.warn('그림 수가 달라요', k, names.length);
        zip.file(dp, dx);
      }
      // '사진' 버튼 (도형에 매크로 연결)
      let nid = 9001, nd = 0;
      for (const bt of (mac.buttons || [])) {
        const sh = sheets.find(s => s.name === bt.sheet); if (!sh) continue;
        const rp = xlRelsPath(sh.path);
        let srx = await rd(rp) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
        const dt = [...srx.matchAll(/<Relationship\b[^>]*>/g)].map(x => x[0]).find(t => /\/drawing$/.test(xlXmlAttr(t, 'Type') || ''));
        if (dt) {
          const dp = xlPathJoin(sh.path, xlXmlAttr(dt, 'Target'));
          const dx = await rd(dp); if (!dx) continue;
          const m = /<\/((?:\w+:)?)wsDr>\s*$/.exec(dx); if (!m) continue;
          zip.file(dp, dx.slice(0, m.index) + xlBtnAnchor(bt, nid++) + dx.slice(m.index));
        } else {                                                       // 사진이 없어 그림 부분이 없으면 새로 만듦
          nd++;
          const dname = `drawingJette${nd}.xml`, dp = `xl/drawings/${dname}`;
          zip.file(dp, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${xlBtnAnchor(bt, nid++)}</xdr:wsDr>`);
          zip.file(rp, srx.replace('</Relationships>', `<Relationship Id="rIdJetteDrw" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/${dname}"/></Relationships>`));
          let x = await rd(sh.path);
          if (!/xmlns:r=/.test(x)) x = x.replace(/<worksheet\b/, '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
          const tag = '<drawing r:id="rIdJetteDrw"/>';
          const before = ['<legacyDrawing', '<legacyDrawingHF', '<drawingHF', '<picture', '<oleObjects', '<controls', '<webPublishItems', '<tableParts', '<extLst', '</worksheet>'].find(t => x.includes(t));
          x = x.replace(before, tag + before);
          zip.file(sh.path, x);
          ct = ct.replace('</Types>', `<Override PartName="/${dp}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
        }
      }
      zip.file('[Content_Types].xml', ct);
      return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    }
    async function xlStripPrivacy(buf) {                               // ExcelJS 가 켜 두는 '저장 시 개인 정보 제거'를 끔 → 저장 때 경고 없음
      const zip = await window.JSZip.loadAsync(buf);
      const f = zip.file('xl/workbook.xml'); if (!f) return buf;
      const x = await f.async('string'), y = x.replace(/\sfilterPrivacy="[^"]*"/g, '');
      if (x === y) return buf;
      zip.file('xl/workbook.xml', y);
      return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    }
    async function xlFinish(wb, name, hovers, mac) {
      let buf = await wb.xlsx.writeBuffer();
      try { await costLoadScript(XL_JSZIP); if (window.JSZip) buf = await xlStripPrivacy(buf); } catch (e) { console.warn('개인 정보 설정을 바꾸지 못함:', e); }
      if (hovers && hovers.length) {
        try { await costLoadScript(XL_JSZIP); if (!window.JSZip) throw new Error('JSZip 없음'); buf = await xlInjectHover(buf, hovers); }
        catch (e) { console.warn('사진 확대 메모를 넣지 못함(사진은 그대로):', e); }
      }
      if (mac) {                                                       // 매크로 파일(.xlsm) : '사진' 버튼 + 사진 붙여넣기 매크로
        try {
          await costLoadScript(XL_JSZIP); if (!window.JSZip) throw new Error('JSZip 없음');
          buf = await xlInjectMacro(buf, mac);
          xlSaveBlob(buf, name.replace(/\.xlsx$/i, '') + '.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12');
          return;
        } catch (e) { console.warn('매크로를 넣지 못함(일반 엑셀로 받음):', e); showToastNotification('사진 버튼 없이 받았어요', '매크로를 넣지 못해 일반 엑셀 파일로 받았어요.', 'warning'); }
      }
      xlSaveBlob(buf, name);
    }
    async function xlPhotosFor(rows, boxW, boxH, cover, zoomW, zoomH) {
      const src = await xlRowPhotos(rows), imgs = new Map();
      const jobs = [...src.entries()];
      for (let i = 0; i < jobs.length; i += 6) {
        await Promise.all(jobs.slice(i, i + 6).map(async ([id, list]) => {
          const got = [];
          for (const s of list) {
            const b = await xlFetchPhoto(s); if (!b) continue;
            try {
              const img = await xlCompress(b, boxW, boxH, cover);
              if (zoomW) { try { img.zoom = await xlCompress(b, zoomW, zoomH, false); } catch (e) {} }      // 확대용 큰 사진
              got.push(img);
            } catch (e) {}
          }
          if (got.length) imgs.set(id, got);
        }));
      }
      return imgs;
    }
    function xlPlaceImage(wb, ws, img, col0, row0, boxW, boxH) {      // col0 · row0 : 0부터 (칸 왼쪽 위)
      const id = wb.addImage({ buffer: img.buf, extension: 'jpeg' });
      const offX = Math.max(0, (boxW - img.w) / 2), offY = Math.max(0, (boxH - img.h) / 2);
      ws.addImage(id, { tl: { col: col0, row: row0, nativeColOff: Math.round(offX * 9525), nativeRowOff: Math.round(offY * 9525) }, ext: { width: img.w, height: img.h }, editAs: 'oneCell' });
    }
    const xlWeek = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? '일월화수목금토'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : ''; };
    // 매장 주소 → 김해(경남 · 부산 · 울산) / 왜관(대구 · 경북)
    async function xlStoreRegions(codes) {
      const out = new Map(), list = [...new Set(codes.filter(Boolean))];
      for (let i = 0; i < list.length; i += 200) {
        const part = list.slice(i, i + 200);
        try { const { data } = await supabaseClient.from('store_master').select('store_code,address').in('store_code', part); (data || []).forEach(x => { if (x.address) out.set(x.store_code, x.address); }); } catch (e) {}
        const miss = part.filter(c => !out.has(c));
        if (miss.length) { try { const { data } = await supabaseClient.from('dispatch_data').select('business_code,address').in('business_code', miss).limit(2000); (data || []).forEach(x => { if (x.address && !out.has(x.business_code)) out.set(x.business_code, x.address); }); } catch (e) {} }
      }
      const reg = new Map();
      out.forEach((addr, code) => {
        if (/^(경상남도|경남|부산|울산)/.test(addr.trim())) reg.set(code, 'gimhae');
        else if (/^(대구|경상북도|경북)/.test(addr.trim())) reg.set(code, 'waegwan');
      });
      return reg;
    }

    // 웰스토리 '메일발송' 시트 (숨김) : 수신자 · 참조자 · 메일 제목 · 내용 · 표 간격
    async function xlMailSheet(wb) {
      await mlLoad(true);
      const cfg = mlCfgOf();
      const ws = wb.addWorksheet('메일발송'); ws.state = 'hidden';
      [10, 30, 3, 10, 30, 3, 12, 60].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      const hd = (ref, v) => { const c = ws.getCell(ref); c.value = v; c.font = { bold: true }; c.fill = xlFill(XL_GREEN); c.alignment = { horizontal: 'center', vertical: 'middle' }; };
      ws.mergeCells('A1:B1'); hd('A1', '수신자'); hd('A2', '담당자'); hd('B2', '메일주소');
      ws.mergeCells('D1:E1'); hd('D1', '참조자'); hd('D2', '담당자'); hd('E2', '메일주소');
      const to = mlSt.rows.filter(r => r.kind !== '참조자'), cc = mlSt.rows.filter(r => r.kind === '참조자');
      to.forEach((r, i) => { ws.getCell(`A${3 + i}`).value = r.name || ''; ws.getCell(`B${3 + i}`).value = r.email || ''; });
      cc.forEach((r, i) => { ws.getCell(`D${3 + i}`).value = r.name || ''; ws.getCell(`E${3 + i}`).value = r.email || ''; });
      hd('G1', '메일제목');
      const h1 = ws.getCell('H1'); h1.value = { formula: 'TODAY()' }; h1.numFmt = `yymmdd" ${String(cfg.subject).replace(/["\\]/g, '')}"`; h1.alignment = { horizontal: 'left', vertical: 'middle' };
      ws.mergeCells('G2:G16'); hd('G2', '내용'); ws.getCell('G2').alignment = { horizontal: 'center', vertical: 'middle' };
      ws.mergeCells('H2:H16'); const h2 = ws.getCell('H2'); h2.value = cfg.body; h2.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
      hd('G17', '표간격'); ws.getCell('H17').value = cfg.gap;
      hd('G18', '표아래간격'); ws.getCell('H18').value = cfg.gapBottom;
    }
    async function xlWellstory(rows, name) {
      const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('웰스토리', XL_NOGRID);
      [0.85, 0.38, 22.63, 67.13, 7, 7, 7].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      const wsPre = await xlRowPhotos(rows); const two = [...wsPre.values()].some(a => a.length > 1);   // 사진 2장 있는 건이 있으면 H~J 에 두 번째 사진
      if (two) [8, 9, 10].forEach(c => { ws.getColumn(c).width = 7; });
      const c2 = ws.getCell('C2'); c2.value = { formula: 'TODAY()' }; c2.numFmt = 'mm"월" dd"일"(aaa)'; c2.font = { bold: true, size: 14 };
      c2.alignment = { horizontal: 'left', vertical: 'middle' }; ws.getRow(2).height = 24;
      const e2 = ws.getCell('E2'); e2.value = '김해'; e2.font = { bold: true }; e2.fill = xlFill(XL_GREEN); e2.alignment = xlCenter;
      const f2 = ws.getCell('F2'); f2.value = '왜관'; f2.font = { bold: true }; f2.fill = xlFill(XL_GOLD); f2.alignment = xlCenter;
      ws.getCell('C4').value = '배송일자 / 거래처명'; ws.getCell('D4').value = '제품명 및 비고';
      ws.mergeCells('E4:G4'); ws.getCell('E4').value = '사진';
      if (two) { ws.mergeCells('H4:J4'); ws.getCell('H4').value = '사진 2'; ws.getCell('H4').font = { bold: true }; ['H4', 'I4', 'J4'].forEach(a => { ws.getCell(a).fill = xlFill(XL_BLUE1); }); }
      ['C4', 'D4', 'E4'].forEach(a => { ws.getCell(a).font = { bold: true }; });
      ['C4', 'D4', 'E4', 'F4', 'G4'].forEach(a => { ws.getCell(a).fill = xlFill(XL_BLUE1); });
      const H = [30, 30, 30, 30];                                       // 1건 4줄 높이(pt) : 5행부터 모두 30
      const boxW = xlColPx(7) * 3, boxH = Math.round(H.reduce((a, b) => a + b, 0) * 4 / 3);
      const ZW = 520, ZH = 400, hovers = [];
      const [imgs, regs] = await Promise.all([xlPhotosFor(rows, boxW, boxH, true, ZW, ZH), xlStoreRegions(rows.map(r => r.store_code))]);
      rows.forEach((r, i) => {
        const s = 5 + i * 4;
        H.forEach((h, k) => { ws.getRow(s + k).height = h; });
        const B = { bold: true };
        ws.getCell(`C${s}`).value = String(r.delivery_date || '').slice(0, 10);
        ws.getCell(`C${s + 1}`).value = xlRich(r.store_code || '', B);
        ws.mergeCells(`C${s + 2}:C${s + 3}`); ws.getCell(`C${s + 2}`).value = xlRich(r.store_name || '', B);
        ws.getCell(`D${s}`).value = xlRich([r.product_code, r.product_name].filter(Boolean).join(' '), B);
        ws.mergeCells(`D${s + 1}:D${s + 3}`); ws.getCell(`D${s + 1}`).value = xlRich(r.detail || '');
        [`C${s}`, `C${s + 1}`, `C${s + 2}`, `D${s}`].forEach(a => { ws.getCell(a).font = B; });     // C5 · C6 · C7 · D5 굵게
        ws.mergeCells(`E${s}:G${s + 3}`);
        if (two) ws.mergeCells(`H${s}:J${s + 3}`);
        const reg = regs.get(r.store_code);
        if (reg) [s, s + 1, s + 2].forEach(rr => { ws.getCell(`C${rr}`).fill = xlFill(reg === 'gimhae' ? XL_GREEN : XL_GOLD); });
        (imgs.get(r.id) || []).slice(0, two ? 2 : 1).forEach((img, k) => {             // 1장 : E~G / 2장 : 바로 옆 H~J (같은 크기 · 겹치지 않게)
          const id = wb.addImage({ buffer: img.buf, extension: 'jpeg' });
          ws.addImage(id, { tl: { col: 4 + k * 3, row: s - 1 }, br: { col: 7 + k * 3, row: s + 3 }, editAs: 'twoCell' });
          if (img.zoom) { const c0 = 4 + k * 3; xlHoverNote(ws, hovers, '웰스토리', s - 1, c0, img.zoom, img.zoom.w, img.zoom.h, [c0 + (two ? 6 : 3), 8, s - 1, 4, c0 + (two ? 6 : 3) + 8, 8, s + 18, 4]); }
        });
      });
      xlBox(ws, 4, 3, 4 + rows.length * 4, two ? 10 : 7);
      await xlMailSheet(wb);                                           // 숨긴 '메일발송' 시트
      await xlFinish(wb, name, hovers, { nsheets: 2, buttons: [{ sheet: '웰스토리', col: 7, row: 1, x1: 2, y1: 3, x2: 52, y2: 29 },
        { sheet: '웰스토리', col: 8, row: 1, x1: 2, y1: 3, x2: 52, y2: 29, macro: 'JetteSendMail', text: '✉ 메일', color: '34C759', name: 'JetteMailButton', descr: '메일발송 시트 내용으로 Outlook 메일 보내기' }] });   // H2 '사진' · I2 '메일' 버튼
    }
    const XL_ISS_W = [10.5, 8.5, 16.13, 10.25, 20.88, 12, 50.75, 5.5, 6.25, 6.38, 6.88, 6.5, 8.25, 32.75, 8];   // K(재고타입) 6.88
    const XL_ISS_PH = 60;                                              // 사진 행 높이(pt)
    const XL_ISS_BOX = { w: xlColPx(8), h: Math.round(XL_ISS_PH * 4 / 3) };
    const XL_ISS_ZOOM = { w: XL_ISS_W.slice(7, 15).reduce((a, w) => a + xlColPx(w), 0), h: Math.round((12.75 + XL_ISS_PH * 7) * 4 / 3) };   // H2~O9
    const XL_ISS_H2 = { leftPt: Math.round(XL_ISS_W.slice(0, 7).reduce((a, w) => a + xlColPx(w), 0) * 0.75 * 100) / 100, topPt: 30 };   // H2 왼쪽 위 (pt)
    const XL_DIS_ZH = 2;                                               // 유통물류 : 마우스 올리면 뜨는 확대 사진만 세로 2배 (행 높이는 그대로)
    const xlZoomAnchor = (ph, zh) => { const need = (12.75 + 420) * (zh || 1) - 12.75, n = Math.floor(need / ph), rem = Math.round((need - n * ph) * 4 / 3); return [7, 0, 1, 0, 15, 0, 2 + n, rem]; };   // 약 H2~O9 (세로 zh배)
    const XL_HOV_W = XL_ISS_W.slice(7, 14).reduce((a, w) => a + xlColPx(w), 0);   // 확대 그림 너비 : H~N (O 사진 칸은 가리지 않게)
    function xlIssueSheet(wb, rows, imgs, title, sheetName, hovers, ph, zh, picNames) {
      const ws = wb.addWorksheet(sheetName, XL_NOGRID);
      XL_ISS_W.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      ws.getColumn(10).hidden = true;                                 // J : 품목지정 숨김
      ws.mergeCells('A1:E1');
      const a1 = ws.getCell('A1'); a1.value = { formula: 'TODAY()' }; a1.numFmt = `yyyy-mm-dd"${title}"`; a1.font = { bold: true, size: 14 };
      a1.alignment = { horizontal: 'left', vertical: 'middle' }; ws.getRow(1).height = 30;
      const two = imgs && [...imgs.values()].some(a => a.length > 1);              // 사진 2장 → P열에 같은 크기로
      const heads = ['메인센터', '일자', '브랜드', '거래처코드', '거래처명', '제품코드', '제품명', '온도', '단위', '품목지정', '재고타입', '수량', '구분', '상세내용', '사진'].concat(two ? ['사진 2'] : []);
      if (two) ws.getColumn(16).width = 8;
      heads.forEach((h, i) => { const c = ws.getRow(2).getCell(i + 1); c.value = h; c.font = { bold: true, size: 9 }; c.fill = xlFill(XL_GREEN); });
      ws.getRow(2).height = 12.75;
      const PH = ph || XL_ISS_PH, boxW = XL_ISS_BOX.w, boxH = Math.round(PH * 4 / 3);
      rows.forEach((r, i) => {
        const n = 3 + i, row = ws.getRow(n);
        const q = parseFloat(r.qty);
        [r.main_center, String(r.delivery_date || '').slice(0, 10), r.client_name, r.store_code, r.store_name, r.product_code, r.product_name, r.temperature, r.unit, r.item_designation, r.stock_type, isNaN(q) ? (r.qty || '') : q, r.content, r.detail, '']
          .forEach((v, k) => { const c = row.getCell(k + 1); c.value = v ?? ''; c.font = { size: 8 }; });
        row.height = PH;
        ((imgs && imgs.get(r.id)) || []).slice(0, two ? 2 : 1).forEach((img, k) => {          // O(·P) 칸에 꽉 맞춤
          const id = wb.addImage({ buffer: img.buf, extension: 'jpeg' });
          ws.addImage(id, { tl: { col: 14 + k, row: n - 1 }, br: { col: 15 + k, row: n }, editAs: 'twoCell' });
          const addr = `${'OP'[k]}${n}`;
          if (picNames) {
            picNames.push('JP_' + addr);
            if (img.zoom && img.zoom.w && img.zoom.h) {                  // 숨긴 큰 사진 (매크로가 마우스를 올리면 보여 줌)
              const bh = XL_ISS_ZOOM.h * (zh || 1), kz = Math.min(XL_HOV_W / img.zoom.w, bh / img.zoom.h);
              const zid = wb.addImage({ buffer: img.zoom.buf, extension: 'jpeg' });
              ws.addImage(zid, { tl: { col: 7, row: 1 }, ext: { width: Math.round(img.zoom.w * kz), height: Math.round(img.zoom.h * kz) }, editAs: 'absolute' });
              picNames.push('JZ_' + addr);
            }
          }
          if (hovers && img.zoom) xlHoverNote(ws, hovers, sheetName, n - 1, 14 + k, img.zoom, XL_ISS_ZOOM.w, XL_ISS_ZOOM.h * (zh || 1), xlZoomAnchor(PH, zh), XL_ISS_H2);   // 확대 : H2 부터 (사진 왼쪽)
        });
      });
      const lastC = two ? 16 : 15;
      xlBox(ws, 2, 1, 2, lastC);
      if (rows.length) xlBox(ws, 3, 1, 2 + rows.length, lastC, { shrink: true });
      for (let n = 3; n < 3 + rows.length; n++) [13, 14].forEach(c => { ws.getRow(n).getCell(c).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });   // M(구분) · N(상세내용) : 가운데 · 자동 줄바꿈
      return { ws, boxW, boxH };
    }
    async function xlDistrib(rows, name, scope) {
      const wb = new ExcelJS.Workbook();
      // 간선현황 (파렛트 입고현황 기준)
      if (!palletRecords.length) { try { await palletLoadAll(); } catch (e) {} }
      const pal = palletRecords.filter(r => scope.all || r.date === scope.date);
      const ws = wb.addWorksheet('간선현황', XL_NOGRID);
      for (let i = 1; i <= 14; i++) ws.getColumn(i).width = 10.5;
      ws.getColumn(15).width = 46.13;
      ['간선입고일', '요일', '상차지', '하차지', '소속', '차량번호', '톤수', '도착시간', 'KPP 전표', '아주전표', 'KPP 실물', '아주실물', 'KPP 차이량', '아주차이량', '비고']
        .forEach((h, i) => { const c = ws.getRow(1).getCell(i + 1); c.value = h; c.font = { bold: true }; c.fill = xlFill(XL_GREEN); });
      const list = pal.map(r => {
        const loc = !r.location || r.location === '-' ? '' : (r.location.includes('천안') ? '천안(원앤원)' : r.location);
        const out = r.type === '출고' || r.type === '반납';
        return { date: r.date, from: out ? '밀양센터' : loc, to: out ? loc : '밀양센터', car: cleanCarNumber(r.carNum), ton: r.ton && r.ton !== '-' ? r.ton : '', time: r.arrivalTime && r.arrivalTime !== '-' ? r.arrivalTime : '',
                 kpp: (parseInt(r.kppN11 || 0, 10) + parseInt(r.kppN12 || 0, 10)), aj: (parseInt(r.aj11A || 0, 10) + parseInt(r.aj12A || 0, 10)), note: r.note && r.note !== '-' ? r.note : '', chonan: loc.includes('천안') };
      }).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (b.chonan - a.chonan) || (a.time || '99:99').localeCompare(b.time || '99:99'));
      list.forEach((x, i) => {
        const n = 2 + i, row = ws.getRow(n);
        [x.date, xlWeek(x.date), x.from, x.to, '구간', x.car, x.ton, x.time, x.kpp, x.aj, null, null, { formula: `I${n}-K${n}` }, { formula: `J${n}-L${n}` }, x.note].forEach((v, k) => { row.getCell(k + 1).value = v; });
      });
      xlBox(ws, 1, 1, 1 + list.length, 15, { shrink: true });
      // 특이사항
      const hovers = [];
      const imgs = await xlPhotosFor(rows, XL_ISS_BOX.w, XL_ISS_BOX.h, true, XL_ISS_ZOOM.w, XL_ISS_ZOOM.h * XL_DIS_ZH);
      const pics = [];
      xlIssueSheet(wb, rows, imgs, '밀양센터 유통물류 배송특이사항', '특이사항', hovers, XL_ISS_PH, XL_DIS_ZH, pics);
      await xlFinish(wb, name, hovers, { nsheets: 2, buttons: [{ sheet: '특이사항', col: 14, row: 0, x1: 3, y1: 5, x2: 58, y2: 35 }], picNames: { '특이사항': pics } });   // 특이사항 O1 '사진' 버튼 · 마우스 올리면 확대
    }
    async function xlGeneric(rows, name, tabName) {
      const wb = new ExcelJS.Workbook();
      const hovers = [];
      const imgs = await xlPhotosFor(rows, XL_ISS_BOX.w, XL_ISS_BOX.h, true, XL_ISS_ZOOM.w, XL_ISS_ZOOM.h);
      const one = tabName === '원앤원', pics = one ? [] : null;       // 원앤원 : 매크로 파일 (사진 버튼 · 마우스 올리면 확대)
      xlIssueSheet(wb, rows, imgs, `밀양센터 ${tabName} 배송특이사항`, '특이사항', hovers, XL_ISS_PH, 1, pics);
      await xlFinish(wb, name, hovers, one ? { nsheets: 1, buttons: [{ sheet: '특이사항', col: 14, row: 0, x1: 3, y1: 5, x2: 58, y2: 35 }], picNames: { '특이사항': pics } } : undefined);
    }
    // 고객사 이름으로 행 고르기 : 웰스토리 · 원앤원은 이름으로, 유통물류는 나머지 / 추가 탭은 그 이름
    function xlRowsFor(fmt, rows) {
      const has = (r, w) => String(r.client_name || '').includes(w) || String(r.store_name || '').includes(w);
      if (fmt === 'all') return rows;
      if (fmt === 'wellstory') return rows.filter(r => has(r, '웰스토리'));
      if (fmt === 'distrib') return rows.filter(r => !has(r, '웰스토리') && !has(r, '원앤원'));   // 웰스토리 · 원앤원은 각자 버튼으로
      const t = isAllTabs().find(x => x.id === fmt);
      return t ? rows.filter(r => has(r, t.name)) : rows;
    }
    function isDownloadRows(rows, name) {
      if (typeof XLSX === 'undefined') { showToastNotification('다운로드 오류', '엑셀 기능을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.', 'warning'); return; }
      const aoa = [IS_COLS.map(c => c.h).concat(['작성자', '최종 수정'])].concat(rows.map(r => IS_COLS.map(c => r[c.k] ?? '').concat([r.created_by || '', isFmtTs(r.updated_at)])));
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = IS_COLS.map(c => ({ wch: Math.max(6, Math.round(c.w / 6)) })).concat([{ wch: 8 }, { wch: 12 }]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '특이사항');
      XLSX.writeFile(wb, `${name}.xlsx`);
    }
    function isDownload() {
      if (typeof XLSX === 'undefined') { showToastNotification('엑셀 오류', '엑셀 기능을 불러오지 못했습니다.', 'warning'); return; }
      const rows = isRowsView().filter(r => !r._new);
      const aoa = [IS_COLS.map(c => c.h).concat(['작성자', '최종 수정'])].concat(rows.map(r => IS_COLS.map(c => r[c.k] ?? '').concat([r.created_by || '', isFmtTs(r.updated_at)])));
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = IS_COLS.map(c => ({ wch: Math.max(6, Math.round(c.w / 6)) })).concat([{ wch: 8 }, { wch: 12 }]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '특이사항');
      XLSX.writeFile(wb, `특이사항_${isToday()}.xlsx`);
    }
    // ---------- 칸별 필터 (엑셀 필터처럼 값 선택) ----------
    const isFp = { k: null, vals: [], sel: new Set() };
    function isOpenFilter(k, btn) {
      const col = IS_COLS.find(c => c.k === k); if (!col) return;
      const counts = new Map();
      isRowsAll().filter(r => !r._new).forEach(r => { const v = String(r[k] ?? ''); counts.set(v, (counts.get(v) || 0) + 1); });
      isFp.k = k;
      isFp.vals = [...counts.entries()].sort((a, b) => a[0] === '' ? 1 : b[0] === '' ? -1 : a[0].localeCompare(b[0], 'ko'));
      isFp.sel = new Set(isState.filters[k] ? [...isState.filters[k]] : isFp.vals.map(v => v[0]));
      isFp.sel0 = new Set(isFp.sel);
      isFp.color = isState.colorFilters[k] || '';
      isFpColorRender();
      isEl('isFpTitle').textContent = `${col.h} 필터${isState.loadingAll ? ' (전체 불러오는 중…)' : ''}`;
      isEl('isFpSearch').value = '';
      isRenderFilterList();
      const pop = isEl('isFilterPop'), r = btn.getBoundingClientRect();
      pop.classList.remove('hidden');
      pop.style.left = Math.max(8, Math.min(window.innerWidth - 250, r.left - 110)) + 'px';
      pop.style.top = (r.bottom + 6) + 'px';
      setTimeout(() => isEl('isFpSearch').focus(), 30);
    }
    function isRenderFilterList() {
      const q = isEl('isFpSearch').value.trim().toLowerCase();
      const list = isFp.vals.filter(([v]) => !q || v.toLowerCase().includes(q));
      isEl('isFpList').innerHTML = list.map(([v, n]) => `<label class="flex items-center gap-2 px-1 py-1 rounded-md hover:bg-gray-50 text-[12px] cursor-pointer"><input type="checkbox" data-fp="${svEsc(v)}" ${isFp.sel.has(v) ? 'checked' : ''} class="w-3.5 h-3.5"><span class="flex-1 min-w-0 truncate ${v ? 'text-gray-800' : 'text-gray-400'}">${v ? svEsc(v) : '(빈칸)'}</span><span class="text-[12px] text-gray-400">${n}</span></label>`).join('') || '<div class="py-4 text-center text-[12px] text-gray-400">값이 없습니다.</div>';
      const all = isEl('isFpAll'), on = list.filter(([v]) => isFp.sel.has(v)).length;
      all.checked = list.length > 0 && on === list.length; all.indeterminate = on > 0 && on < list.length;
    }
    function isApplyFilter() {
      const k = isFp.k; if (!k) return;
      const q = isEl('isFpSearch').value.trim().toLowerCase();
      if (q) {                                                         // 엑셀처럼 : 검색된 값(그중 체크된 것)만 보이게
        const hit = isFp.vals.map(v => v[0]).filter(v => v.toLowerCase().includes(q) && isFp.sel.has(v));
        if (!hit.length) { showToastNotification('필터', `'${isEl('isFpSearch').value.trim()}'에 맞는 값이 없어요.`, 'warning'); return; }
        isState.filters[k] = new Set(hit);
      }
      else if (isFp.sel.size === isFp.vals.length) delete isState.filters[k];
      else isState.filters[k] = new Set(isFp.sel);
      if (isFp.color) isState.colorFilters[k] = isFp.color; else delete isState.colorFilters[k];
      isCloseFilter(); isRenderBottom();
    }
    function isClearFilter(k) {
      if (k) { delete isState.filters[k]; delete isState.colorFilters[k]; } else { isState.filters = {}; isState.colorFilters = {}; }
      isCloseFilter(); isRenderBottom();
    }
    function isCloseFilter() { isEl('isFilterPop').classList.add('hidden'); }
    function isFpColorRender() { isEl('isFpColor').querySelectorAll('[data-fpc]').forEach(b => { const on = b.dataset.fpc === (isFp.color || ''); b.classList.toggle('bg-white', on); b.classList.toggle('shadow-sm', on); }); }
    isEl('isFpColor').addEventListener('click', (e) => { const b = e.target.closest('[data-fpc]'); if (!b) return; isFp.color = b.dataset.fpc; isFpColorRender(); });
    // 글자색 바꾸기 : 선택한 칸 또는 체크한 행 전체 (검정 / 빨강)
    function isToggleColorMenu(force) {
      const m = isEl('isColorMenu'), on = force === undefined ? m.classList.contains('hidden') : force;
      m.classList.toggle('hidden', !on);
      if (on) {
        const n = [...isState.checked].length;
        isEl('isColorRowsHint').textContent = n ? `체크한 ${n}행` : '체크한 행 없음';
        isEl('isColorMenu').querySelectorAll('[data-color-scope="rows"]').forEach(b => b.disabled = !n);
        const c = isState.sel ? IS_COLS.find(x => x.k === isState.sel.col) : null;
        isEl('isColorCellHint').textContent = c ? `${c.h} 칸` : '칸을 먼저 선택';
        isEl('isColorMenu').querySelectorAll('[data-color-scope="cell"]').forEach(b => b.disabled = !c);
        const sel = isEditSel();
        isEl('isFmtSelBox').classList.toggle('hidden', !sel);
        if (sel) isEl('isFmtSelHint').textContent = `'${sel.text.length > 8 ? sel.text.slice(0, 8) + '…' : sel.text}' ${sel.text.length}자`;
      }
    }
    function isEditSel() {                    // 편집 중인 칸에서 드래그한 글자
      const ed = isState.edit; if (!ed || !ed.el) return null;
      const a = ed.el.selectionStart, b = ed.el.selectionEnd;
      if (a == null || b == null || a === b) return null;
      return { a, b, text: ed.el.value.slice(a, b) };
    }
    // 드래그한 글자만 빨강/검정/굵게 → 바로 반영해서 보여줌 (편집 칸은 닫힘)
    async function isFmtSelection(kind, val) {
      isToggleColorMenu(false);
      const ed = isState.edit, sel = isEditSel();
      if (!ed || !sel) return false;
      if (isNeedUser()) return false;
      const raw = ed.el.value, lead = raw.length - raw.replace(/^\s+/, '').length, T = raw.trim();
      const a = Math.max(0, sel.a - lead), b = Math.min(T.length, sel.b - lead);
      const id = ed.id, col = ed.col, row = isFindRow(id);
      const f = isFmtGet(row, col);
      let flags = isRunsToFlags(isRebaseRuns(f.r, String(ed.orig ?? ''), T), T.length);
      if (kind === 'color' && f.c === 'red' && val !== 'red') { flags = flags.map(x => isFlagSet(x, 'r', true)); f.c = ''; }   // 칸 전체 빨강 → 글자별로 풀어서 일부만 검정
      if (kind === 'bold' && f.b) { flags = flags.map(x => isFlagSet(x, 'b', true)); f.b = false; }
      if (kind === 'bold') { const all = flags.slice(a, b).every(x => x.includes('b')); for (let i = a; i < b; i++) flags[i] = isFlagSet(flags[i], 'b', !all); }
      else for (let i = a; i < b; i++) flags[i] = isFlagSet(flags[i], 'r', val === 'red');
      f.r = isFlagsToRuns(flags);
      const o = isColors(row); isFmtPut(o, col, f);
      isCloseEditor(true);
      const patch = { [IS_COLOR_KEY]: Object.keys(o).length ? JSON.stringify(o) : '' };
      if (T !== String(ed.orig ?? '').trim()) patch[col] = T;
      await isDraftSet(id, patch);
      return true;
    }
    function isSelCells() {                                            // 선택한 칸(여러 칸 포함) → [[id, [cols]], ...]
      const m = new Map();
      const add = (id, col) => { if (!m.has(id)) m.set(id, []); if (!m.get(id).includes(col)) m.get(id).push(col); };
      if (isState.msel.size) isState.msel.forEach(k => { const i = k.lastIndexOf('|'); add(+k.slice(0, i), k.slice(i + 1)); });
      else if (isState.sel) add(isState.sel.id, isState.sel.col);
      return [...m.entries()];
    }
    // 칸 전체 · 체크한 행 굵게 (이미 모두 굵으면 해제)
    async function isSetBold(scope) {
      isToggleColorMenu(false);
      if (isNeedUser()) return;
      if (scope === 'cell' && isState.edit) await isCommit(isState.edit.el.value, null);
      const targets = [];
      if (scope === 'cell') targets.push(...isSelCells());
      else [...isState.checked].forEach(id => targets.push([id, IS_COLS.map(c => c.k)]));
      if (!targets.length) return;
      const allBold = targets.every(([id, keys]) => { const r = isFindRow(id); return r && keys.every(k => isFmtGet(r, k).b); });
      for (const [id, keys] of targets) {
        const row = isFindRow(id); if (!row) continue;
        const o = isColors(row);
        keys.forEach(k => { const f = isFmtGet(row, k); f.b = !allBold; if (!allBold) f.r = f.r.map(x => [x[0], x[1], isFlagSet(x[2], 'b', false)]); isFmtPut(o, k, f); });
        await isDraftSet(id, { [IS_COLOR_KEY]: Object.keys(o).length ? JSON.stringify(o) : '' }, true);
      }
    }
    async function isSetColor(scope, color) {
      isToggleColorMenu(false);
      if (isNeedUser()) return;
      if (scope === 'cell' && isState.edit) await isCommit(isState.edit.el.value, null);
      const targets = [];                                         // [id, [keys]]
      if (scope === 'cell') targets.push(...isSelCells());
      else [...isState.checked].forEach(id => targets.push([id, IS_COLS.map(c => c.k)]));
      for (const [id, keys] of targets) {
        const row = isFindRow(id); if (!row) continue;
        const o = isColors(row);
        keys.forEach(k => { const f = isFmtGet(row, k); f.c = color === 'red' ? 'red' : ''; f.r = f.r.map(x => [x[0], x[1], isFlagSet(x[2], 'r', false)]); isFmtPut(o, k, f); });
        await isDraftSet(id, { [IS_COLOR_KEY]: Object.keys(o).length ? JSON.stringify(o) : '' }, true);
      }
      if (targets.length) showToastNotification('글자색 변경', `${color === 'red' ? '빨간색' : '검정색'}으로 바꿨어요. 저장을 눌러야 반영됩니다.`, 'success');
    }
    // 정렬 (왼쪽 / 가운데) : 선택한 칸, 칸을 고르지 않았으면 체크한 행의 상세내용
    async function isSetAlign(a) {
      if (isNeedUser()) return;
      if (isState.edit) await isCommit(isState.edit.el.value, null);
      const targets = [];
      if (isState.sel) isSelCells().forEach(([id, cols]) => cols.forEach(k => targets.push([id, k])));
      else [...isState.checked].forEach(id => targets.push([id, 'detail']));
      if (!targets.length) { showToastNotification('정렬', '칸을 먼저 고르거나, 상세내용을 바꿀 행을 체크해 주세요.', 'info'); return; }
      for (const [id, k] of targets) {
        const row = isFindRow(id); if (!row) continue;
        const o = isColors(row), f = isFmtGet(row, k); f.a = a === 'c' ? 'c' : ''; isFmtPut(o, k, f);
        await isDraftSet(id, { [IS_COLOR_KEY]: Object.keys(o).length ? JSON.stringify(o) : '' }, true);
      }
      showToastNotification('정렬', `${a === 'c' ? '가운데' : '왼쪽'} 맞춤으로 바꿨어요. 저장을 눌러야 반영됩니다.`, 'success');
    }
    document.addEventListener('mousedown', (e) => { const m = isEl('isColorMenu'); if (m && !m.classList.contains('hidden') && !m.contains(e.target) && !e.target.closest('#isColorBtn')) isToggleColorMenu(false); });
    isEl('isFpSearch').addEventListener('input', () => {
      // 엑셀처럼 : 검색하면 검색된 값이 모두 체크된 상태로 보이고, 지우면 원래 선택으로
      const q = isEl('isFpSearch').value.trim().toLowerCase();
      isFp.sel = q ? new Set(isFp.vals.map(v => v[0]).filter(v => v.toLowerCase().includes(q))) : new Set(isFp.sel0 || []);
      isRenderFilterList();
    });
    isEl('isFpSearch').addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); isApplyFilter(); } else if (e.key === 'Escape') isCloseFilter(); });
    isEl('isFpList').addEventListener('change', (e) => { const c = e.target.closest('[data-fp]'); if (!c) return; if (c.checked) isFp.sel.add(c.dataset.fp); else isFp.sel.delete(c.dataset.fp); isRenderFilterList(); });
    isEl('isFpAll').addEventListener('change', (e) => {
      const q = isEl('isFpSearch').value.trim().toLowerCase();
      isFp.vals.filter(([v]) => !q || v.toLowerCase().includes(q)).forEach(([v]) => { if (e.target.checked) isFp.sel.add(v); else isFp.sel.delete(v); });
      isRenderFilterList();
    });
    document.addEventListener('mousedown', (e) => { const pop = isEl('isFilterPop'); if (!pop.classList.contains('hidden') && !pop.contains(e.target) && !e.target.closest('[data-is-filter]') && !e.target.closest('#isHead th[data-th-col]')) isCloseFilter(); });

    function isRenderOptionLists() {
      ['main_center', 'content', 'subject', 'fault'].forEach(k => { const dl = isEl('isOpt_' + k); if (dl) dl.innerHTML = (issueSheetOptions[k] || []).map(v => `<option value="${svEsc(v)}">`).join(''); });
    }
    // 크게 보기 (화면 전체를 시트로)
    function isToggleFull(force) {
      const v = isEl('issueSheetViewArea');
      const on = force === undefined ? !v.classList.contains('is-full') : force;
      v.classList.toggle('is-full', on);
      try {                                                            // 확대 : 때때 창이 입력 칸을 가리지 않게 잠시 숨김 · 축소 : 다시 원래대로
        document.body.classList.toggle('is-fullview', on);
        if (on) { ib.hideForFull = !!ib.open; if (ib.open) ibToggle(false); }
        else { if (ib.hideForFull) ibToggle(true); ib.hideForFull = false; }
      } catch (e) {}
      const b = isEl('isFullBtn');
      b.innerHTML = on ? '<i class="ph-bold ph-arrows-in"></i><span>축소</span>' : '<i class="ph-bold ph-arrows-out"></i><span>확대</span>';
      requestAnimationFrame(() => { isPlaceEditor(); isDrawLayer(); });
    }

    // ---------- 탭 : 홈화면 / 웰스토리 / 유통물류 / 원앤원 / 사용자 추가 ----------
    const IS_TAB_HOME = { id: 'home', name: '전체', icon: 'ph-list-bullets' };
    const IS_TAB_ICONS = { wellstory: 'ph-buildings', distrib: 'ph-truck', onenone: 'ph-storefront' };
    const IS_TAB_DEFAULT_REST = [{ id: 'wellstory', name: '웰스토리' }, { id: 'distrib', name: '유통물류' }, { id: 'onenone', name: '원앤원' }];
    // 설정 > 탭 관리 : 탭 삭제 (탭 줄에는 삭제 버튼 없음)
    function isRenderSetTabs() {
      const box = isEl('isSetTabs'); if (!box) return;
      box.innerHTML = isState.tabs.length ? isState.tabs.map(t => `<div class="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-50 border border-gray-200"><i class="ph-bold ${IS_TAB_ICONS[t.id] || 'ph-folder-simple'} text-[#007AFF]"></i><span class="flex-1 min-w-0 truncate text-[13px] font-semibold text-gray-900">${svEsc(t.name)}</span><button type="button" onclick="isSetTabDel('${svEsc(t.id)}')" class="ios-btn-tap px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[#FF3B30] text-[12px] font-bold">삭제</button></div>`).join('')
        : '<div class="text-[12px] text-gray-400 px-1">탭이 없어요.</div>';
    }
    function isSetTabDel(id) {
      const t = isState.tabs.find(x => x.id === id); if (!t) return;
      showConfirmModal(async () => {
        if (isState.tab === t.id) isSwitchTab('home');
        await isSaveTabs(isState.tabs.filter(x => x.id !== t.id));
        isRenderSetTabs();
      }, '탭 삭제', `'${svEsc(t.name)}' 탭을 삭제할까요?<br><span style="color:#8E8E93">탭에 들어 있던 목록은 화면에서만 사라지고 기록은 남아요.</span>`);
    }
    async function isLoadTabs() {
      try {
        const { data } = await supabaseClient.from(SETTINGS_TABLE).select('key,value').in('key', ['issue_sheet_tabs', 'issue_sheet_tabs_v2', 'issue_sheet_options']);
        const m = new Map((data || []).map(r => [r.key, r.value]));
        const v2 = m.get('issue_sheet_tabs_v2'), v = m.get('issue_sheet_tabs');
        // v2 = 홈화면을 뺀 전체 탭 목록 (기본 탭도 삭제 가능) · 없으면 기본 탭 + 예전에 추가한 탭
        isState.tabs = Array.isArray(v2) ? v2.filter(t => t && t.id && t.name)
          : IS_TAB_DEFAULT_REST.concat(Array.isArray(v) ? v.filter(t => t && t.id && t.name) : []);
        if (m.has('issue_sheet_options')) issueSheetOptions = isoNorm(m.get('issue_sheet_options'));
      } catch (e) { isState.tabs = IS_TAB_DEFAULT_REST.slice(); }
      isRenderTabs();
      isRenderOptionLists();
    }
    const IS_TAB_HANDOVER = { id: 'handover', name: '인수인계', icon: 'ph-clipboard-text', fixed: true };
    function isAllTabs() {
      const list = isState.tabs.map(t => ({ ...t, icon: IS_TAB_ICONS[t.id] || 'ph-folder-simple', custom: true }));
      const i = list.findIndex(t => t.id === 'onenone');               // 인수인계 : 원앤원 바로 옆 (없으면 맨 끝)
      list.splice(i >= 0 ? i + 1 : list.length, 0, IS_TAB_HANDOVER);
      return [IS_TAB_HOME].concat(list);
    }
    function isTabPeers(tab) { const by = new Map(); (isState.peers || []).forEach(p => { if (p.name && p.name !== isState.me && !p.idle && (p.tab || 'home') === tab) by.set(p.name, p); }); return [...by.values()]; }
    function isTabPeersHtml(tab) {
      const ps = isTabPeers(tab); if (!ps.length) return '';
      return `<span class="inline-flex -space-x-1 ml-0.5" title="${svEsc(ps.map(p => p.name).join(', '))} 님이 보고 있어요">${ps.slice(0, 3).map(p => `<span style="background:${isColor(p.name)}" class="w-[17px] h-[17px] rounded-full ring-2 ring-white text-white text-[12px] font-bold inline-flex items-center justify-center">${svEsc(isShort(p.name).slice(0, 1))}</span>`).join('')}${ps.length > 3 ? `<span class="w-[17px] h-[17px] rounded-full ring-2 ring-white bg-gray-400 text-white text-[12px] font-bold inline-flex items-center justify-center">+${ps.length - 3}</span>` : ''}</span>`;
    }
    let isTabsSig = '';
    function isRenderTabsIfPeers() {                                     // 접속자가 바뀌었을 때만 다시 그림
      const sig = JSON.stringify((isState.peers || []).map(p => [p.name, p.tab, p.idle, p.tsel])) + isState.tab;
      if (sig === isTabsSig) return; isTabsSig = sig;
      isRenderTabs();
      if (isState.tab !== 'home' && isTabSt.tab) isListsOf(isAllTabs().find(t => t.id === isTabSt.tab) || { id: isTabSt.tab }).forEach(l => { if (!isTabEditing(l.key)) isRenderTabBody(l.key); });
      const hp = isEl('hoPeers'); if (hp) hp.innerHTML = hoPeersHtml();
    }
    function isRenderTabs() {
      const box = isEl('isTabs');
      if (!isAllTabs().some(t => t.id === isState.tab)) isState.tab = 'home';
      box.innerHTML = isAllTabs().map(t => `<button type="button" data-tab="${svEsc(t.id)}" class="segment-tab ${isState.tab === t.id ? 'active' : ''} flex-1 min-w-[84px] py-2 px-2 text-[12px] sm:text-[13px] font-semibold text-gray-600 rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap">
          <i class="ph-bold ${t.icon} text-sm"></i><span>${svEsc(t.name)}</span>${isTabPeersHtml(t.id)}${false ? `<i data-tab-del="${svEsc(t.id)}" role="button" class="ph-bold ph-x text-[9px] w-4 h-4 rounded-full bg-gray-300/70 text-white hover:bg-[#FF3B30] inline-flex items-center justify-center ml-1" title="탭 삭제"></i>` : ''}
        </button>`).join('');
    }
    // 화면 배율 : 홈화면(표) · 탭 목록 · 인수인계(시트) 각각 · 이 기기에 기억
    const IS_ZOOM_KEY = 'is_view_zoom';
    let isZooms = {}; try { isZooms = JSON.parse(localStorage.getItem(IS_ZOOM_KEY) || '{}') || {}; } catch (e) { isZooms = {}; }
    const isZoomKey = (t) => (t || isState.tab || 'home') === 'home' ? 'home' : (t || isState.tab) === 'handover' ? 'handover' : 'tabs';
    const isZoomOf = (t) => { const z = +isZooms[isZoomKey(t)]; return z >= 0.5 && z <= 2 ? z : 1; };
    function isZoomApply() {
      const zh = isZoomOf('home'), zt = isZoomOf('x'), zo = isZoomOf('handover');
      const w = isEl('isWrap'); if (w) w.style.zoom = zh === 1 ? '' : zh;
      const p = isEl('isTabPane'); if (p) p.style.zoom = isState.tab !== 'handover' && zt !== 1 ? zt : '';
      const hs = isEl('hoSheet'); if (hs) hs.style.zoom = zo === 1 ? '' : zo;
      hoSt.viewZoom = zo;
      const t = isEl('isZoomTxt'); if (t) t.textContent = Math.round(isZoomOf() * 100) + '%';
    }
    function isZoomSet(z) {
      z = Math.max(0.5, Math.min(2, Math.round(z * 10) / 10));
      isZooms[isZoomKey()] = z; try { localStorage.setItem(IS_ZOOM_KEY, JSON.stringify(isZooms)); } catch (e) {}
      isZoomApply();
      if (isState.tab === 'home') isRenderKeep(isAtBottom());
      else if (isState.tab === 'handover') hoRenderSheet();
    }
    function isZoomStep(d) { isZoomSet(isZoomOf() + d * 0.1); }
    function isSwitchTab(id) {
      if (isState.tab === id) return;
      if (isState.edit) isCommit(isState.edit.el.value, null);
      if (hoSt.edit) hoCommitEdit();
      isState.tab = id;
      isRenderTabs(); isTrack();
      const home = id === 'home';
      isEl('isHomePane').classList.toggle('hidden', !home);
      isEl('isTabPane').classList.toggle('hidden', home);
      isZoomApply();
      if (home) { isRender(); }
      else isRenderTabPane(isAllTabs().find(t => t.id === id));
      isZoomApply();
    }
    function isOpenTabModal() {
      const m = isEl('isTabModal'); isEl('isTabName').value = '';
      m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      setTimeout(() => isEl('isTabName').focus(), 80);
    }
    function isCloseTabModal() { const m = isEl('isTabModal'); m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none'); }
    async function isSaveTabs(next) {
      const res = await dbRun('탭 저장', async () => { await settingsSave([{ key: 'issue_sheet_tabs_v2', value: next }]); });
      if (res.ok) { isState.tabs = next; isRenderTabs(); }
      return res.ok;
    }
    async function isAddTab() {
      const name = isEl('isTabName').value.trim();
      if (!name) { isEl('isTabName').focus(); return; }
      if (isAllTabs().some(t => t.name === name)) { showToastNotification('탭 추가', '같은 이름의 탭이 이미 있습니다.', 'warning'); return; }
      const id = 't' + Date.now().toString(36);
      if (await isSaveTabs(isState.tabs.concat([{ id, name }]))) { isCloseTabModal(); isSwitchTab(id); }
    }
    isEl('isTabName').addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); isAddTab(); } else if (e.key === 'Escape') isCloseTabModal(); });
    isEl('isTabs').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-tab-del]');
      if (del) {
        e.stopPropagation();
        const t = isState.tabs.find(x => x.id === del.dataset.tabDel); if (!t) return;
        if (!confirm(`'${t.name}' 탭을 삭제할까요?`)) return;
        if (isState.tab === t.id) isSwitchTab('home');
        await isSaveTabs(isState.tabs.filter(x => x.id !== t.id));
        return;
      }
      const b = e.target.closest('[data-tab]'); if (b) isSwitchTab(b.dataset.tab);
    });

    // ---------- 실시간 ----------
    let isDbQ = [], isDbRaf = 0;
    function isQueueDb(pl) {
      isDbQ.push(pl);
      if (isDbRaf) return;
      isDbRaf = requestAnimationFrame(() => { isDbRaf = 0; const q = isDbQ; isDbQ = []; isApplyDb(q); });
    }
    function isApplyDb(q) {
      const idx = new Map(isState.rows.map((r, i) => [r.id, i]));
      const del = new Set();
      q.forEach(pl => {
        if (pl.eventType === 'DELETE') { const id = pl.old && pl.old.id; if (id != null) { del.add(id); isState.gone.add(id); } return; }
        const row = pl.new; if (!row || row.id == null) return;
        del.delete(row.id);
        const i = idx.get(row.id);
        if (i == null) { idx.set(row.id, isState.rows.length); isState.rows.push(row); }
        else { const cur = isState.rows[i]; if (!cur.updated_at || !row.updated_at || row.updated_at >= cur.updated_at) isState.rows[i] = { ...cur, ...row }; }
      });
      if (del.size) isState.rows = isState.rows.filter(r => !del.has(r.id));
      isRenderKeep(isAtBottom());
    }
    function isMerge(row) {
      if (!row || row.id == null) return;
      const i = isState.rows.findIndex(r => r.id === row.id);
      if (i < 0) isState.rows.push(row);
      else if (!isState.rows[i].updated_at || !row.updated_at || row.updated_at >= isState.rows[i].updated_at) isState.rows[i] = { ...isState.rows[i], ...row };
    }
    // 연결된 채널로만 보냄. 연결이 끊긴 상태에서 send()는 REST 우회 전송을 하는데, 이 사이트의 공개 키 형식으로는 401이 나서 오류 기록만 남김
    //  (나간 사람 정리는 presence leave · 'here' 신호 시간 초과로 따로 처리됨)
    function isChOpen(ch) { try { return !!ch && ch.state === 'joined' && !!ch.socket && ch.socket.isConnected(); } catch (e) { return false; } }
    function isBroadcast(event, payload) { const ch = isState.ch; if (!isChOpen(ch)) return; ch.send({ type: 'broadcast', event, payload }).catch(() => {}); }
    // 접속자 표시: Realtime presence 와 함께, 주기적인 '여기 있음' 신호(broadcast)도 사용
    //  → 연결이 잠시 끊겼다 붙거나 presence 동기화가 늦어도, 먼저 들어온 사람에게 나중에 들어온 사람이 새로고침 없이 보이도록
    let isTrackTimer = null, isBeatTimer = null, isRejoinTimer = null;
    function isTabSelOf() { const o = {}; if (isState.tab !== 'home' && isTabSt.tab) isListsOf(isAllTabs().find(t => t.id === isTabSt.tab) || { id: isTabSt.tab }).forEach(l => { const L = isTabSt.lists && isTabSt.lists[l.key]; if (L && L.checked && L.checked.size) o[l.key] = [...L.checked].slice(0, 300); }); return o; }
    function isMyView() {                                                 // 내가 보고 있는 위치 : 홈은 맨 위에 보이는 행, 다른 탭은 스크롤 위치
      try {
        if ((isState.tab || 'home') === 'home') { const w = isEl('isWrap'), v = isState.view || []; if (!v.length || !w.clientHeight) return {}; const i = Math.min(v.length - 1, isIdxAt(Math.max(0, w.scrollTop - IS_HEAD_H))); return { top: v[i] && v[i].id, bottom: isAtBottom() }; }
        return { sy: Math.round(isEl('isTabPane').scrollTop || 0) };
      } catch (e) { return {}; }
    }
    function isMyPresence() { return { cid: isState.cid, name: isState.me, sel: isIdle.on ? null : isState.sel, editing: isIdle.on ? false : !!isState.edit, idle: isIdle.on, at: Date.now(), tab: isState.tab || 'home', tsel: isIdle.on ? {} : isTabSelOf(), view: isMyView() }; }
    function isFindPeer(cid) { return isState.peers.find(p => p.cid === cid) || null; }
    function isFollowPeer(cid) {
      isClosePeerPop();
      const p = isFindPeer(cid);
      if (!p) { showToastNotification('접속자', '지금은 접속해 있지 않아요.', 'info'); return; }
      const tab = p.tab || 'home';
      if (tab !== 'home' && !isAllTabs().some(t => t.id === tab)) { showToastNotification('접속자', `${p.name} 님이 보고 있는 탭을 찾지 못했어요.`, 'warning'); return; }
      if (isState.edit) isCommit(isState.edit.el.value, null);
      if (isState.tab !== tab) isSwitchTab(tab);
      const v = p.view || {};
      const go = (last) => {
        const q = isFindPeer(cid) || p, vv = q.view || v;
        if (tab === 'home') {
          const w = isEl('isWrap');
          if (vv.bottom) isScrollBottom();
          else if (vv.top != null && isState.viewIdx && isState.viewIdx.has(vv.top)) { w.scrollTop = IS_HEAD_H + isState.offs[isState.viewIdx.get(vv.top)]; isRenderBody(); }
          if (q.sel) { const td = isTd(q.sel.id, q.sel.col); if (td) isEnsureVisible(td); else if (last && isState.viewIdx && !isState.viewIdx.has(q.sel.id)) showToastNotification('접속자', `${p.name} 님이 선택한 행이 내 필터 때문에 안 보여요.`, 'info'); }
          isDrawLayer();
        } else if (vv.sy != null) isEl('isTabPane').scrollTop = vv.sy;
      };
      requestAnimationFrame(() => go(false)); setTimeout(() => go(false), 350); setTimeout(() => go(true), 900);   // 탭 내용이 늦게 그려져도 맞춰지도록
      const tabName = tab === 'home' ? '홈' : ((isAllTabs().find(t => t.id === tab) || {}).name || tab);
      showToastNotification('접속자 화면', `${p.name} 님이 보고 있는 '${tabName}' 화면으로 이동했어요.`, 'success');
    }
    function isClosePeerPop() { const m = isEl('isPeerPop'); if (m) m.remove(); }
    document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('#isPeerPop [data-peer]'); if (b) isFollowPeer(b.dataset.peer); });
    function isOpenPeerPop(anchor) {
      isClosePeerPop();
      const by = new Map(); isState.peers.forEach(p => { if (p.name && p.name !== isState.me) by.set(p.name, p); });
      const list = [...by.values()]; if (!list.length) return;
      const r = anchor.getBoundingClientRect(), m = document.createElement('div'); m.id = 'isPeerPop';
      m.style.cssText = `position:fixed;z-index:90;top:${Math.round(r.bottom + 6)}px;left:${Math.round(Math.max(8, r.left - 120))}px;min-width:200px;background:#fff;border:1px solid #E5E5EA;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.15);padding:6px`;
      const tabName = (t) => t === 'home' || !t ? '홈' : ((isAllTabs().find(x => x.id === t) || {}).name || t);
      m.innerHTML = `<div class="px-2 py-1 text-[12px] text-gray-400">누르면 그 사람 화면으로 이동해요</div>` + list.map(p => `<button type="button" data-peer="${svEsc(p.cid)}" class="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 text-left"><span class="is-ava" style="background:${isColor(p.name)};width:24px;height:24px;font-size:12px">${svEsc(isShort(p.name))}</span><span class="flex-1 min-w-0 truncate text-[13px] font-semibold text-gray-900">${svEsc(p.name)}</span><span class="text-[12px] text-gray-500">${svEsc(tabName(p.tab))}${p.idle ? ' · 자리 비움' : ''}</span></button>`).join('');
      document.body.appendChild(m);
      setTimeout(() => document.addEventListener('pointerdown', function h(e) { if (!m.contains(e.target)) { isClosePeerPop(); document.removeEventListener('pointerdown', h, true); } }, true), 0);
    }
    const IS_IDLE_MS = 30 * 60 * 1000;
    const isIdle = { on: false, last: Date.now() };
    function isActivity() {
      isIdle.last = Date.now();
      if (isIdle.on) { isIdle.on = false; isTrack(); }                // 다시 움직이면 바로 표시
    }
    ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(ev => document.addEventListener(ev, isActivity, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) isActivity(); });
    setInterval(() => {
      if (isIdle.on || Date.now() - isIdle.last < IS_IDLE_MS) return;
      isIdle.on = true;
      if (isState.ch && isState.me) { isBroadcast('cursor', { cid: isState.cid, hide: true }); isTrack(); }
    }, 30000);
    function isTrack() {
      clearTimeout(isTrackTimer);
      isTrackTimer = setTimeout(() => {
        if (!isState.ch || !isState.me) return;
        const me = isMyPresence();
        isState.ch.track(me).catch(() => {});
        isBroadcast('here', me);
      }, 120);
    }
    function isSyncPeers() {
      const map = new Map();
      try {
        const st = isState.ch ? isState.ch.presenceState() : {};
        Object.values(st).forEach(arr => { const p = arr[arr.length - 1]; if (p && p.name && p.cid) map.set(p.cid, p); });
      } catch (e) {}
      const now = Date.now();
      isState.roster.forEach((p, cid) => { if (now - p.seen > 50000) isState.roster.delete(cid); else if (!map.has(cid)) map.set(cid, p); });
      map.delete(isState.cid);
      isState.peers = [...map.values()];
      let gone = false;                                   // 나간 사람의 저장 전 내용은 화면에서 제거 (롤백)
      isState.remote.forEach((v, cid) => { if (!map.has(cid)) { isState.remote.delete(cid); gone = true; } });
      if (gone) isRender();
      isRenderAvatars();
      isDrawLayer();
      try { isRenderTabsIfPeers(); } catch (e) {}
      const m = isEl('isMeta'); if (m && !isState.missing) isRenderMeta();
    }
    function isRenderMeta() {
      const people = new Set(isState.peers.map(p => p.name)); if (isState.me) people.add(isState.me);
      const loadTxt = isState.loadingAll ? ` (불러오는 중 ${isState.loadedN.toLocaleString()}${isState.totalN ? ' / ' + Number(isState.totalN).toLocaleString() : ''})` : '';
      isEl('isMeta').textContent = isState.missing ? '서버 준비 필요' : `총 ${isState.rows.length.toLocaleString()}건${loadTxt} · 접속 ${people.size}명${isState.me ? ` · 나 : ${isState.me}` : ' · 사용자 선택 전 (보기만 가능)'}`;
    }
    function isJoin() {
      if (!supabaseClient || isState.ch || typeof supabaseClient.channel !== 'function') return;
      const ch = supabaseClient.channel('issue-sheet', { config: { presence: { key: isState.cid }, broadcast: { self: false } } });
      isState.ch = ch;
      ch.on('presence', { event: 'sync' }, isSyncPeers)
        .on('presence', { event: 'join' }, isSyncPeers)
        .on('presence', { event: 'leave' }, isSyncPeers)
        .on('broadcast', { event: 'here' }, ({ payload }) => {
          if (!payload || !payload.cid || payload.cid === isState.cid) return;
          const known = isState.roster.has(payload.cid) || isState.peers.some(p => p.cid === payload.cid);
          isState.roster.set(payload.cid, { ...payload, seen: Date.now() });
          if (!known) { isTrack(); isSendDrafts(); }    // 새로 들어온 사람에게 나도 바로 알림 (+ 저장 전 내용)
          isSyncPeers();
        })
        .on('broadcast', { event: 'bye' }, ({ payload }) => { if (payload && payload.cid) { hoDropRemote(payload.cid); isState.roster.delete(payload.cid); isState.cursors.delete(payload.cid); isState.remote.delete(payload.cid); isSyncPeers(); isRender(); } })
        .on('broadcast', { event: 'drafts' }, ({ payload }) => {
          if (!payload || !payload.cid || payload.cid === isState.cid) return;
          if (payload.drafts && payload.drafts.length) isState.remote.set(payload.cid, { name: payload.name, drafts: payload.drafts });
          else isState.remote.delete(payload.cid);
          if (!isState.edit) isRender(); else { isRender(); }
        })
        .on('broadcast', { event: 'cursor' }, ({ payload }) => {
          if (!payload || payload.cid === isState.cid) return;
          if (payload.hide) isState.cursors.delete(payload.cid); else isState.cursors.set(payload.cid, { ...payload, t: Date.now() });
          if (payload.name && !payload.hide) { const r = isState.roster.get(payload.cid); if (r) r.seen = Date.now(); }
          isDrawLayer();
        })
        .on('broadcast', { event: 'row' }, ({ payload }) => { if (payload && payload.row) isQueueDb({ eventType: 'UPDATE', new: payload.row }); })
        .on('broadcast', { event: 'reload' }, () => { isLoad(); })
        .on('broadcast', { event: 'pend' }, () => { isLoadPending(); })
        .on('broadcast', { event: 'ph' }, () => { if (typeof isPhLoadSoon === 'function') isPhLoadSoon(); })
        .on('broadcast', { event: 'colw' }, () => { isLoadColW(); })
        .on('broadcast', { event: 'hodefaults' }, () => { hoDefLoaded = false; })
        .on('broadcast', { event: 'hodrivers' }, () => { hoDrivers = null; })
        .on('broadcast', { event: 'hotitle' }, () => { hoLoadTitles(true).then(() => { if (isState.tab === 'handover' && !hoSt.edit) hoRenderSheet(); }); })
        .on('broadcast', { event: 'handover' }, () => { if (isState.tab === 'handover') { clearTimeout(isState.hoT); isState.hoT = setTimeout(() => hoLoad(true), 150); } })
        .on('broadcast', { event: 'hotype' }, ({ payload }) => hoOnType(payload))
        .on('broadcast', { event: 'onstock' }, () => { if (isEl('onStockBox')) onLoad(); })
        .on('broadcast', { event: 'mailbook' }, () => { mlLoad(true); })
        .on('broadcast', { event: 'tabitems' }, ({ payload }) => { if (payload && payload.tab && isState.tab !== 'home' && isEl('isTabBody_' + payload.tab)) isLoadTabItems(payload.tab); })
        .on('broadcast', { event: 'del' }, ({ payload }) => { if (payload && payload.ids) payload.ids.forEach(id => isQueueDb({ eventType: 'DELETE', old: { id } })); })
        .on('broadcast', { event: 'msg' }, ({ payload }) => { if (payload && payload.msg) isAddMsg(payload.msg, true); })
        .on('broadcast', { event: 'log' }, ({ payload }) => { if (payload && payload.logs) { payload.logs.forEach(isAddLog); isRenderLogs(); } })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') { isTrack(); isBroadcast('here', { ...isMyPresence(), ask: true }); }
          else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') && isState.ch === ch && isVisible()) {
            clearTimeout(isRejoinTimer);
            isRejoinTimer = setTimeout(() => { if (isState.ch !== ch || !isVisible()) return; try { supabaseClient.removeChannel(ch); } catch (e) {} isState.ch = null; isJoin(); }, 3000);
          }
        });
      clearInterval(isBeatTimer);
      isBeatTimer = setInterval(() => { if (isVisible()) { isTrack(); isSyncPeers(); } }, 20000);
      // DB 변경 구독은 별도 채널 (표가 없거나 실시간 등록 전이어도 접속자 표시는 동작하도록)
      if (!isState.dbCh) {
        isState.dbCh = supabaseClient.channel('issue-sheet-db')
          .on('postgres_changes', { event: '*', schema: 'public', table: IS_TABLE }, (pl) => isQueueDb(pl))
          .on('postgres_changes', { event: '*', schema: 'public', table: INCIDENT_TABLE }, () => { clearTimeout(isState.pendT); isState.pendT = setTimeout(isLoadPending, 400); })
          .on('postgres_changes', { event: '*', schema: 'public', table: HO_TABLE }, () => { if (isState.tab === 'handover') { clearTimeout(isState.hoT); isState.hoT = setTimeout(() => hoLoad(true), 400); } })
          .on('postgres_changes', { event: '*', schema: 'public', table: ON_TABLE }, () => { if (isEl('onStockBox')) { clearTimeout(isState.onT); isState.onT = setTimeout(onLoad, 400); } })
          .on('postgres_changes', { event: '*', schema: 'public', table: IS_TAB_ITEMS }, () => { if (isState.tab !== 'home' && isTabSt.tab) { clearTimeout(isState.tabT); isState.tabT = setTimeout(isReloadTabLists, 400); } })
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: IS_MSG_TABLE }, (pl) => isAddMsg(pl.new, true))
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: IS_LOG_TABLE }, (pl) => { isAddLog(pl.new); isRenderLogs(); })
          .subscribe();
      }
    }
    function isLeave() {
      isCloseEditor(false);
      isDiscardDrafts();
      isState.remote.clear();
      isToggleFull(false);
      if (isState.ch && isState.me) isBroadcast('bye', { cid: isState.cid });
      clearInterval(isBeatTimer); clearTimeout(isRejoinTimer);
      [isState.ch, isState.dbCh].forEach(c => { if (c) { try { c.untrack && c.untrack(); } catch (e) {} try { supabaseClient.removeChannel(c); } catch (e) {} } });
      isState.ch = null; isState.dbCh = null; isState.peers = []; isState.roster.clear(); isState.cursors.clear();
    }
    window.addEventListener('pagehide', () => { if (isState.ch && isState.me) isBroadcast('bye', { cid: isState.cid }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && isVisible()) { if (!isState.ch) isJoin(); else isTrack(); } });
    let isCursorAt = 0;
    function isOnMouse(e) {
      if (!isState.ch || !isState.me || isIdle.on || Date.now() - isCursorAt < 45) return;
      const td = e.target.closest && e.target.closest('#isBody td[data-col]');
      const tr = td && td.parentElement;
      if (!td || !tr || !tr.dataset.id) return;
      const r = td.getBoundingClientRect();
      isCursorAt = Date.now();
      isBroadcast('cursor', { cid: isState.cid, name: isState.me, id: +tr.dataset.id, col: td.dataset.col, fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height });
    }

    // ---------- 불러오기 ----------
    let isLoadSeq = 0;
    async function isLoad() {
      if (!supabaseClient) { isState.loaded = true; isRender(); return; }
      if (typeof isPhLoadSoon === 'function') isPhLoadSoon(600);   // 사진 표시 (issue-photos.js)
      const seq = ++isLoadSeq, PAGE = 1000, MAX = 300000, startIso = new Date(Date.now() - 5000).toISOString();
      const page = (from) => supabaseClient.from(IS_TABLE).select('*').order('delivery_date', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).range(from, from + PAGE - 1);
      const fresh = !isState.loaded || !isState.rows.length;
      const stick = fresh || isAtBottom();
      isState.gone = new Set();
      supabaseClient.from(IS_TABLE).select('id', { count: 'exact', head: true }).then(r => { if (seq === isLoadSeq && !r.error) { isState.totalN = r.count; isRenderMeta(); } }, () => {});
      const got = new Map();
      const mergeIn = (data) => {                         // 받은 행을 지금 목록에 합치기 (실시간으로 바뀐 더 새 값은 유지)
        const idx = new Map(isState.rows.map((r, i) => [r.id, i]));
        (data || []).forEach(r => {
          got.set(r.id, r);
          if (isState.gone.has(r.id)) return;
          const i = idx.get(r.id);
          if (i == null) { idx.set(r.id, isState.rows.length); isState.rows.push(r); }
          else { const c = isState.rows[i]; if (!c.updated_at || !r.updated_at || r.updated_at >= c.updated_at) isState.rows[i] = r; }
        });
      };
      const pageTry = async (from) => {                                  // 잠깐 끊겨도 3번까지 다시 시도
        let r = null;
        for (let k = 0; k < 3; k++) {
          try { r = await page(from); } catch (e) { r = { data: null, error: e }; }
          if (!r.error || seq !== isLoadSeq) return r;
          if (r.error && (r.error.code === 'PGRST205' || r.error.code === '42P01')) return r;
          await new Promise(res => setTimeout(res, 700 * (k + 1)));
        }
        return r;
      };
      const first = await pageTry(0);
      const err = first.error || null;
      if (!err) {
        if (seq !== isLoadSeq) return;
        if (fresh) isState.rows = [];
        mergeIn(first.data);
        isState.loaded = true;
        isState.loadingAll = (first.data || []).length === PAGE;
        isState.loadedN = got.size;
        isState.missing = false; isEl('isNotice').classList.add('hidden');
        isRenderKeep(stick);
        let complete = !isState.loadingAll;
        if (isState.loadingAll) {
          for (let from = PAGE; from < MAX; from += PAGE) {
            await new Promise(r => setTimeout(r, 30));          // 화면이 멈추지 않도록 잠깐씩 쉬면서
            if (seq !== isLoadSeq) return;
            const { data, error } = await pageTry(from);
            if (seq !== isLoadSeq) return;
            if (error) { showToastNotification('특이사항 불러오기', '일부를 불러오지 못했어요. 잠시 뒤 다시 불러올게요.', 'warning'); setTimeout(() => { if (isVisible() && seq === isLoadSeq) isLoad(); }, 8000); break; }
            mergeIn(data);
            isState.loadedN = got.size;
            if (isCanPaint()) isRenderKeep(isAtBottom()); else isState.dirty = true;
            if (!data || data.length < PAGE) { complete = true; break; }
          }
        }
        if (seq !== isLoadSeq) return;
        // 끝까지 다 받았을 때만 : 서버에서 지워진 행 정리 (불러오는 동안 새로 생긴 행은 유지) → 중간에 끊겨도 보던 행이 사라지지 않음
        if (complete) isState.rows = isState.rows.filter(r => !isState.gone.has(r.id) && (got.has(r.id) || (r.created_at && r.created_at >= startIso)));
        isState.loadingAll = false;
        if (complete) isState.loadedAt = Date.now();
        isRenderKeep(isAtBottom());
        return;
      }
      const all = [];
      isState.missing = !!err && (err.code === 'PGRST205' || err.code === '42P01' || /Could not find the table|does not exist/i.test(err.message || ''));
      const notice = isEl('isNotice');
      notice.classList.toggle('hidden', !isState.missing);
      if (isState.missing) notice.textContent = "특이사항을 저장할 표가 서버에 아직 없습니다. Supabase SQL Editor 에서 '특이사항관리_DB.sql' 을 실행해 주세요. (그 전에는 접속자 표시만 동작합니다)";
      else if (err) { showToastNotification('특이사항 불러오기 실패', '잠시 뒤 자동으로 다시 불러올게요. (' + dbErrorMessage(err) + ')', 'warning'); setTimeout(() => { if (isVisible() && seq === isLoadSeq) isLoad(); }, 6000); }
      isState.loaded = isState.loaded || isState.missing || !err;
      isRender();
    }

    // ---------- 사용자 선택 (연락처 > 사무실 연락처의 성명) ----------
    async function isOpenUserPicker() {
      const m = isEl('isUserModal');
      m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      isEl('isUserSearch').value = '';
      isEl('isUserList').innerHTML = '<div class="py-6 text-center text-[13px] text-gray-400">불러오는 중…</div>';
      await isLoadUsers();
      isRenderUserList();
      setTimeout(() => isEl('isUserSearch').focus(), 120);
    }
    async function isLoadUsers() {
      try {
        const { data, error } = await supabaseClient.from('contacts').select('name,role').eq('category', 'office').order('name').limit(1000);
        if (error) throw error;
        const seen = new Set();
        isState.users = (data || []).filter(c => c.name && !seen.has(c.name) && seen.add(c.name));
      } catch (e) { isState.users = []; }
    }
    function isRenderUserList() {
      const q = isEl('isUserSearch').value.trim();
      const list = isState.users.filter(u => !q || u.name.includes(q));
      isEl('isUserList').innerHTML = !isState.users.length
        ? '<div class="py-6 text-center text-[13px] text-gray-500 leading-relaxed">사무실 연락처에 등록된 성명이 없습니다.<br>연락처 &gt; 사무실 연락처에서 먼저 추가해 주세요.</div>'
        : list.map(u => `<button type="button" data-is-user="${svEsc(u.name)}" class="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border ${u.name === isState.me ? 'border-[#007AFF] bg-blue-50/60' : 'border-gray-200/80 bg-white'} text-left active:scale-[0.99] transition-transform">
            <span class="is-ava flex-none" style="background:${isColor(u.name)};border-color:transparent">${svEsc(isShort(u.name))}</span>
            <span class="flex-1 min-w-0"><span class="block text-[14px] font-bold text-gray-900 truncate">${svEsc(u.name)}</span>${u.role && u.role !== '-' ? `<span class="block text-[12px] text-gray-500 truncate">${svEsc(u.role)}</span>` : ''}</span>
            ${u.name === isState.me ? '<i class="ph-bold ph-check text-[#007AFF]"></i>' : ''}
          </button>`).join('') || '<div class="py-6 text-center text-[13px] text-gray-400">검색 결과가 없습니다.</div>';
    }
    function isCloseUserPicker() {
      const m = isEl('isUserModal');
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
    }
    isEl('isUserList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-is-user]'); if (!b) return;
      isState.me = b.dataset.isUser;
      try { localStorage.setItem(IS_USER_KEY, isState.me); } catch (er) {}
      isCloseUserPicker();
      isTrack();
      isRender();
      isLoadRead().then(() => { isRenderChat(); isRefreshMentionBadge(true); });
      showToastNotification('사용자 선택 완료', `${isState.me} 님으로 입력합니다.`, 'success');
    });

    // ---------- 이벤트 ----------
    isEl('isBody').addEventListener('mousedown', (e) => {
      const ptr = e.target.closest('tr.is-pend');
      if (ptr) { e.preventDefault(); isOpenPend(+ptr.dataset.id); return; }
      const td = e.target.closest('td[data-col]'); const tr = td && td.parentElement;
      if (!td || !tr || !tr.dataset.id) return;
      const id = +tr.dataset.id, col = td.dataset.col;
      if (isPendId(id)) { e.preventDefault(); if (isState.edit) isCommit(isState.edit.el.value, null); isOpenPend(id); return; }
      if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) {           // 여러 칸 선택 : Shift = 범위 · Alt/Ctrl = 하나씩
        e.preventDefault();
        if (isState.edit) isCommit(isState.edit.el.value, null);
        const base = isState.mAnchor || isState.sel;
        if (e.shiftKey && base && isState.viewIdx.has(base.id)) {
          const v = isState.view, ks = IS_COLS.map(x => x.k);
          const r0 = isState.viewIdx.get(base.id), r1 = isState.viewIdx.get(id), c0 = ks.indexOf(base.col), c1 = ks.indexOf(col);
          isState.msel = new Set();
          for (let i = Math.min(r0, r1); i <= Math.max(r0, r1); i++) for (let j = Math.min(c0, c1); j <= Math.max(c0, c1); j++) isState.msel.add(v[i].id + '|' + ks[j]);
          isState.mAnchor = base;
        } else {
          if (!isState.msel.size && isState.sel) isState.msel.add(isState.sel.id + '|' + isState.sel.col);
          const key = id + '|' + col;
          if (isState.msel.has(key)) isState.msel.delete(key); else isState.msel.add(key);
          isState.mAnchor = { id, col };
        }
        isState.sel = { id, col };
        isRenderBody(); isTrack();
        return;
      }
      if (isState.msel.size) { isState.msel.clear(); isState.mAnchor = null; isRenderBody(); }
      isState.mAnchor = { id, col };
      const again = isState.sel && isState.sel.id === id && isState.sel.col === col && !isState.edit;
      if (isState.edit) isCommit(isState.edit.el.value, null);
      isSelect(id, col, { noScroll: true });
      const c = IS_COLS.find(x => x.k === col);
      if (again || (c && c.opt && !e.shiftKey && !e.ctrlKey && !e.metaKey && e.button === 0)) { e.preventDefault(); isBeginEdit(); }
    });
    isEl('isBody').addEventListener('click', (e) => {
      const b = e.target.closest('[data-is-cancel]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const id = +b.dataset.isCancel;
      if (isState.edit && isState.edit.id === id) isCloseEditor(false);
      isState.drafts.delete(id); isState.checked.delete(id);
      ['store_code', 'product_code'].forEach(k => isState.miss.delete(id + '|' + k));
      if (isState.sel && isState.sel.id === id) isState.sel = null;
      isRender(); isSendDrafts();
    });
    isEl('isBody').addEventListener('click', (e) => { if (e.target.closest('[data-is-check]')) isState.chkShift = e.shiftKey; }, true);
    isEl('isBody').addEventListener('dblclick', (e) => { if (e.target.closest('td[data-col]') && !isState.edit) isBeginEdit(); });
    isEl('isBody').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-is-check]'); if (!cb) return;
      const id = +cb.dataset.isCheck;
      if (cb.checked && isState.chkShift && isState.lastChk != null && isState.viewIdx.has(isState.lastChk) && isState.viewIdx.has(id)) {   // Shift+클릭 : 사이 행 모두 체크
        const a = isState.viewIdx.get(isState.lastChk), b = isState.viewIdx.get(id);
        isState.view.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(r => { if (!r._pend) isState.checked.add(r.id); });
        isState.lastChk = id; isRender(); return;
      }
      isState.lastChk = id;
      if (cb.checked) { isState.checked.add(id); isRender(); return; }
      isUncheckRows([id], () => { cb.checked = true; });
    });
    isEl('isWrap').setAttribute('tabindex', '0');
    let isScrollRaf = 0;
    document.addEventListener('scroll', () => {
      if (isScrollRaf || isEl('issueSheetViewArea').classList.contains('hidden')) return;
      isScrollRaf = requestAnimationFrame(() => {
        isScrollRaf = 0;
        const n = (isState.view || []).length, vr = isState.vr || { s: 0, e: 0 };
        if (!n) return;
        const { s, e } = isVisRange(n);
        if (s < vr.s || e > vr.e || (s - vr.s) > IS_VBUF * 2 || (vr.e - e) > IS_VBUF * 2) isRenderBody();
      });
    }, { passive: true, capture: true });
    window.addEventListener('resize', () => { if (!isEl('issueSheetViewArea').classList.contains('hidden')) isRenderSoon(); });
    try {
      let isRoH = 0;
      new ResizeObserver(() => {
        const h = isEl('isWrap').clientHeight;
        if (h > 0 && (isRoH === 0 || isState.dirty)) { isRoH = h; isRenderSoon(); } else isRoH = h;
      }).observe(isEl('isWrap'));
    } catch (e) {}
    // 접속자에게 내가 보고 있는 위치 알리기 (스크롤 멈춘 뒤)
    let isScrollTrackT = 0;
    const isScrollTrack = () => { if (!isState.ch || !isState.me) return; clearTimeout(isScrollTrackT); isScrollTrackT = setTimeout(isTrack, 700); };
    isEl('isWrap').addEventListener('scroll', isScrollTrack, { passive: true });
    isEl('isTabPane').addEventListener('scroll', isScrollTrack, { passive: true });
    isEl('isWrap').addEventListener('mousemove', isOnMouse);
    isEl('isWrap').addEventListener('mouseleave', () => { if (isState.ch && isState.me) isBroadcast('cursor', { cid: isState.cid, hide: true }); });
    const isModalOpen = () => isEl('isUserModal').classList.contains('opacity-100') || isEl('isTabModal').classList.contains('opacity-100') || isEl('ibSetModal').classList.contains('opacity-100') || !isEl('isFilterPop').classList.contains('hidden') || (typeof isPhModalOpen === 'function' && isPhModalOpen());
    const isTyping = () => { const a = document.activeElement; return a && a !== isEl('isWrap') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.id !== 'isEditor' && a.id !== 'isImeCatch' && !a.hasAttribute('data-is-check') && a.id !== 'isCheckAll'; };
    document.addEventListener('keydown', (e) => {
      if (isVisible() && e.key === 'Escape' && !isState.edit && isEl('issueSheetViewArea').classList.contains('is-full') && !isModalOpen()) { isToggleFull(false); return; }
      if (!isHomeOn() || isModalOpen() || isState.edit || isTyping()) return;
      if (e.isComposing) return;
      const k = e.key;
      if (isState.msel.size) {
        if (k === 'Escape') { e.preventDefault(); isState.msel.clear(); isRenderBody(); return; }
        if (k === 'Delete' || k === 'Backspace') {
          e.preventDefault(); if (isNeedUser()) return;
          (async () => { for (const [id, cols] of isSelCells()) for (const ck of cols) { const c = IS_COLS.find(x => x.k === ck); if (c && (!c.ro || IS_NODATA_EDIT[c.k]) && await isCanEdit(isFindRow(id), c)) await isSetCell(id, c.k, ''); } })();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyC' || k.toLowerCase() === 'c' || k === 'ㅊ')) return;   // 복사는 copy 이벤트에서 처리
        if (/^Arrow/.test(k)) { isState.msel.clear(); isRenderBody(); }
      }
      if (k === 'ArrowDown') { e.preventDefault(); isMove(1, 0); }
      else if (k === 'ArrowUp') { e.preventDefault(); isMove(-1, 0); }
      else if (k === 'ArrowRight') { e.preventDefault(); isMove(0, 1); }
      else if (k === 'ArrowLeft') { e.preventDefault(); isMove(0, -1); }
      else if (k === 'Tab' && isState.sel) { e.preventDefault(); isMove(0, e.shiftKey ? -1 : 1); }
      else if ((k === 'Enter' || k === 'F2') && isState.sel) { e.preventDefault(); isBeginEdit(); }
      else if ((k === 'Delete' || k === 'Backspace') && isState.sel) {
        e.preventDefault();
        const c = IS_COLS.find(x => x.k === isState.sel.col), id = isState.sel.id;
        if (c && (!c.ro || IS_NODATA_EDIT[c.k]) && !isNeedUser()) isCanEdit(isFindRow(id), c).then(ok => { if (ok) isSetCell(id, c.k, ''); });
      }
      else if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyB' || k.toLowerCase() === 'b') && isState.sel) { e.preventDefault(); isSetBold('cell'); }
      else if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyC' || k.toLowerCase() === 'c' || k === 'ㅊ') && isState.sel) {
        // 복사는 아래 copy 이벤트에서 처리 (한글 입력 상태에서도 동작)
      }
      else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && isState.sel) {
        if (document.activeElement && document.activeElement.id === 'isImeCatch') return;   // 글자는 입력 칸으로 들어가고 거기서 편집 시작
        const c = IS_COLS.find(x => x.k === isState.sel.col);
        if (c && (!c.ro || IS_NODATA_EDIT[c.k]) && c.type !== 'date') { e.preventDefault(); isBeginEdit(k); }
      }
    });
    // 한글 입력 시작 (조합 중인 키는 keydown 으로 잡히지 않음) → 편집 칸을 열고 이어서 입력
    document.addEventListener('compositionstart', (e) => {
      if (e.target && e.target.id === 'isImeCatch') return;
      if (!isHomeOn() || isModalOpen() || isState.edit || isTyping() || !isState.sel) return;
      const c = IS_COLS.find(x => x.k === isState.sel.col);
      if (c && (!c.ro || IS_NODATA_EDIT[c.k]) && c.type !== 'date') isBeginEdit('');
    });
    function isCopyText() {                                                // 선택한 칸(여러 칸 포함) → 복사할 글
      if (isState.msel.size) {
        const ks = IS_COLS.map(x => x.k), cells = isSelCells().sort((a, b) => (isState.viewIdx.get(a[0]) ?? 0) - (isState.viewIdx.get(b[0]) ?? 0));
        return { n: isState.msel.size, txt: cells.map(([id, cols]) => { const r = isFindRow(id) || {}; return cols.sort((a, b) => ks.indexOf(a) - ks.indexOf(b)).map(ck => String(r[ck] ?? '')).join('\t'); }).join('\n') };
      }
      if (!isState.sel) return null;
      const r = isFindRow(isState.sel.id); if (!r) return null;
      return { n: 1, txt: String(r[isState.sel.col] ?? '') };
    }
    document.addEventListener('copy', (e) => {
      if (!isHomeOn() || isModalOpen() || isState.edit || isTyping()) return;
      const a = document.activeElement;
      if (a && a.id !== 'isImeCatch' && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.selectionStart !== a.selectionEnd) return;
      const sl = window.getSelection && String(window.getSelection() || ''); if (sl && (!a || a.id !== 'isImeCatch')) return;   // 글자를 직접 드래그해 고른 경우는 그대로
      const c = isCopyText(); if (!c) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', c.txt);
      showToastNotification('복사', c.n > 1 ? `${c.n}칸을 복사했어요.` : '복사했어요.', 'info');
    });
    document.addEventListener('paste', (e) => {
      if (!isHomeOn() || isModalOpen() || isState.edit || isTyping()) return;
      const t = e.clipboardData && e.clipboardData.getData('text');
      if (!t) return;
      e.preventDefault();
      const selCol = isState.sel && IS_COLS.find(x => x.k === isState.sel.col);
      if (selCol && selCol.ml && !t.includes('\t') && t.includes('\n')) {          // 여러 줄 칸(상세내용 등) : 행을 늘리지 않고 한 칸에 줄바꿈 그대로
        let v = t.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
        if (/^"[\s\S]*"$/.test(v)) v = v.slice(1, -1).replace(/""/g, '"');        // 엑셀 한 칸 복사(따옴표로 감싸짐)
        if (isNeedUser()) return;
        const id = isState.sel.id; isCanEdit(isFindRow(id), selCol).then(ok => { if (ok) isSetCell(id, selCol.k, v); });
        return;
      }
      if (t.includes('\t') || t.includes('\n')) isPaste(t);
      else if (isState.sel && !isNeedUser()) { const c = IS_COLS.find(x => x.k === isState.sel.col), id = isState.sel.id; isCanEdit(isFindRow(id), c).then(ok => { if (ok) isSetCell(id, c.k, c.type === 'date' ? isNormDate(t) : t.trim()); }); }
    });
    window.addEventListener('resize', () => { if (isVisible()) { isPlaceEditor(); isDrawLayer(); } });
    setInterval(() => { if (isVisible() && isState.cursors.size) isDrawLayer(); }, 5000);
    // 화면을 떠나면 실시간 연결 종료
    new MutationObserver(() => { if (!isVisible() && isState.ch) isLeave(); }).observe(isEl('issueSheetViewArea'), { attributes: true, attributeFilter: ['class'] });

    // ---------- 데이터 업로드 (설정 > 텍스트 붙여넣기) ----------
    //  배송일 ~ 자료등록 19칸을 엑셀에서 복사해 붙여넣으면 그대로(자동 칸 포함) 서버에 등록
    const isBulk = { rows: [], dates: [], fix: new Map(), probs: [] };
    // 엑셀 복사 텍스트(TSV) 읽기 : 칸 안 줄바꿈(Alt+Enter)은 엑셀이 "..." 로 감싸서 복사함
    function isParseTsv(txt) {
      const out = []; let row = [], cell = '', i = 0, q = false;
      txt = String(txt).replace(/\r\n?/g, '\n');
      while (i < txt.length) {
        const ch = txt[i];
        if (q) {
          if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
          cell += ch; i++; continue;
        }
        if (ch === '"' && cell === '') { q = true; i++; continue; }
        if (ch === '\t') { row.push(cell); cell = ''; i++; continue; }
        if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = ''; i++; continue; }
        cell += ch; i++;
      }
      if (cell !== '' || row.length) { row.push(cell); out.push(row); }
      return out;
    }
    function isBulkDate(v) {
      v = String(v || '').trim(); if (!v) return '';
      let d = isNormDate(v);
      const m = !/^\d{4}-\d{2}-\d{2}$/.test(d) && v.match(/^(\d{1,2})[.\-\/월\s]+(\d{1,2})일?$/);
      if (m) d = `${new Date().getFullYear()}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
      if (/^\d{2}[.\-\/]\d{1,2}[.\-\/]\d{1,2}$/.test(v)) { const p = v.split(/[.\-\/]/); d = `20${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`; }
      return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d + 'T00:00:00')) ? d : null;
    }
    function isOpenBulk() {
      if (!(isLoggedIn && currentRole === 'office')) { showToastNotification('접근 제한', '사무실 담당자만 업로드할 수 있습니다.', 'warning'); return; }
      if (isNeedUser()) return;
      ibCloseSettings();
      isEl('isBulkCols').innerHTML = IS_COLS.map((c, i) => `<span class="px-1.5 py-0.5 rounded-md bg-gray-100 text-[12px] font-semibold text-gray-600">${i + 1}. ${svEsc(c.h)}</span>`).join('');
      isEl('isBulkText').value = ''; isBulk.fix.clear();
      isEl('isBulkModal').querySelector('input[value="add"]').checked = true;
      isBulkParse();
      const m = isEl('isBulkModal'); m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      setTimeout(() => isEl('isBulkText').focus(), 120);
    }
    function isCloseBulk() { const m = isEl('isBulkModal'); m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none'); }
    function isBulkParse() {
      const st = isEl('isBulkStatus'), pv = isEl('isBulkPreview'), go = isEl('isBulkGo');
      const txt = isEl('isBulkText').value;
      let lines = isParseTsv(txt).map((cells, i) => ({ cells, line: i + 1 })).filter(l => l.cells.some(v => String(v).trim() !== ''));
      isBulk.rows = []; isBulk.dates = []; isBulk.probs = [];
      if (!lines.length) { st.className = 'mt-3 text-[12px] text-gray-500 min-h-[18px]'; st.textContent = '붙여넣으면 여기에서 미리 확인할 수 있어요.'; pv.classList.add('hidden'); go.disabled = true; return; }
      if (/배송일/.test(String(lines[0].cells[0]))) lines = lines.slice(1);              // 머리글 줄 건너뛰기
      const bad = [], wide = [];
      lines.forEach((l) => {
        const cells = l.cells, fx = isBulk.fix.get(l.line);
        if (fx && fx.skip) return;                                   // 문제 확인 창에서 '제외'한 줄
        if (cells.length > IS_COLS.length && cells.slice(IS_COLS.length).some(v => String(v).trim())) wide.push(l.line);
        const r = {};
        IS_COLS.forEach((c, j) => { const v = String(cells[j] ?? '').trim(); r[c.k] = v === '' ? null : v; });
        if (fx && fx.date != null) r.delivery_date = fx.date || null;
        if (r.delivery_date) {
          const d = isBulkDate(r.delivery_date);
          if (d === null) { bad.push(l.line); isBulk.probs.push({ line: l.line, raw: r.delivery_date, r }); }
          else r.delivery_date = d;
        }
        if (Object.values(r).every(v => v == null)) return;
        isBulk.rows.push(r);
      });
      isBulk.dates = [...new Set(isBulk.rows.map(r => r.delivery_date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || '')))].sort();
      const replace = isEl('isBulkModal').querySelector('input[name="isBulkMode"]:checked').value === 'replace';
      const msgs = [];
      if (bad.length) msgs.push(`__FIX__`);
      if (wide.length) msgs.push(`19칸보다 많은 줄이 있어요(${wide.slice(0, 5).join(', ')}${wide.length > 5 ? ' …' : ''}). 넘친 칸은 무시돼요.`);
      if (replace && isBulk.rows.some(r => !r.delivery_date)) msgs.push('덮어쓰기에서는 배송일이 빈 줄은 등록만 되고 지우는 기준에는 쓰이지 않아요.');
      const delCnt = replace ? isState.rows.filter(r => isBulk.dates.includes(String(r.delivery_date || '').slice(0, 10))).length : 0;
      const range = isBulk.dates.length ? ` · 배송일 ${isBulk.dates[0]}${isBulk.dates.length > 1 ? ' ~ ' + isBulk.dates[isBulk.dates.length - 1] : ''}` : '';
      st.className = 'mt-3 text-[12px] min-h-[18px] ' + (bad.length ? 'text-[#FF3B30]' : 'text-gray-600');
      const nl = isBulk.rows.filter(r => r.detail && /\n/.test(r.detail)).length;
      st.innerHTML = `<b>${isBulk.rows.length.toLocaleString()}행</b> 인식${range}${replace ? ` · 기존 <b class="text-[#FF3B30]">${delCnt.toLocaleString()}행</b> 삭제 예정` : ''}${nl ? ` · 칸 안 줄바꿈 ${nl}행 포함` : ''}`
        + (msgs.length ? '<br>' + msgs.map(m => m === '__FIX__'
          ? `<span class="inline-flex items-center gap-1.5 mt-1">배송일을 읽지 못한 줄이 <b>${bad.length}개</b> 있어요. <button type="button" onclick="isOpenBulkFix()" class="ios-btn-tap px-2.5 py-1 rounded-full bg-[#FF3B30] text-white text-[12px] font-bold">어디인지 보고 고치기</button></span>`
          : svEsc(m)).join('<br>') : '');
      const show = isBulk.rows.slice(0, 5);
      pv.innerHTML = `<table class="text-[12px] whitespace-nowrap is-bulk-pv"><thead><tr>${IS_COLS.map(c => `<th class="px-2 py-1.5 bg-gray-50 text-gray-500 font-semibold text-left">${svEsc(c.h)}</th>`).join('')}</tr></thead><tbody>${show.map(r => `<tr class="border-t border-gray-100">${IS_COLS.map(c => `<td class="px-2 py-1 text-gray-800 align-top" style="white-space:pre-line">${svEsc(r[c.k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>` + (isBulk.rows.length > 5 ? `<div class="px-2 py-1.5 text-[12px] text-gray-400 border-t border-gray-100">외 ${(isBulk.rows.length - 5).toLocaleString()}행</div>` : '');
      pv.classList.toggle('hidden', !show.length);
      go.disabled = !isBulk.rows.length || bad.length > 0;
      go.textContent = replace ? '덮어쓰기 업로드' : '업로드';
      go.classList.toggle('bg-[#FF3B30]', replace); go.classList.toggle('bg-[#007AFF]', !replace);
    }
    // 문제 줄 확인 · 수정 팝업 : 몇 번째 줄인지, 어떤 값인지 보여 주고 그 자리에서 고치거나 제외
    function isOpenBulkFix() {
      const box = isEl('isBulkFixList');
      box.innerHTML = isBulk.probs.map(p => {
        const r = p.r;
        const info = [r.store_name || r.store_code, r.product_name || r.product_code, r.content, r.detail].filter(Boolean).map(v => String(v).replace(/\n/g, ' ↵ ')).join(' · ');
        return `<div class="p-3 rounded-2xl border border-red-200 bg-red-50/40" data-fix-line="${p.line}">
          <div class="flex items-center justify-between gap-2"><b class="text-[13px] text-gray-900">붙여넣은 ${p.line}번째 줄</b><label class="flex items-center gap-1 text-[12px] font-semibold text-gray-500 cursor-pointer"><input type="checkbox" data-fix-skip class="w-3.5 h-3.5 accent-[#FF3B30]">이 줄 빼고 올리기</label></div>
          <div class="mt-1 text-[12px] text-gray-500 truncate" title="${svEsc(info)}">${svEsc(info || '(다른 칸 비어 있음)')}</div>
          <div class="mt-2 flex items-center gap-2 text-[12px]"><span class="text-gray-500 flex-none">배송일</span><span class="px-2 py-1 rounded-lg bg-white border border-red-200 text-[#FF3B30] font-mono line-through flex-none max-w-[40%] truncate">${svEsc(p.raw)}</span><i class="ph-bold ph-arrow-right text-gray-400 flex-none"></i>
            <input type="text" data-fix-date placeholder="예: 2026-11-12" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 font-mono text-[13px] outline-none focus:ring-2 focus:ring-blue-200"></div>
          <div class="mt-1 text-[12px] min-h-[15px]" data-fix-msg></div>
        </div>`;
      }).join('');
      box.querySelectorAll('[data-fix-date]').forEach(inp => inp.addEventListener('input', () => {
        const v = inp.value.trim(), msg = inp.closest('[data-fix-line]').querySelector('[data-fix-msg]');
        const d = v ? isBulkDate(v) : '';
        msg.className = 'mt-1 text-[12px] min-h-[15px] ' + (d ? 'text-[#34C759]' : 'text-[#FF3B30]');
        msg.textContent = !v ? '' : d ? `${d} 로 올라가요` : '날짜로 읽을 수 없어요 (예: 2026-11-12, 11/12)';
      }));
      isEl('isBulkFixCount').textContent = `${isBulk.probs.length}개`;
      const m = isEl('isBulkFixModal'); m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      setTimeout(() => { const f = box.querySelector('[data-fix-date]'); if (f) f.focus(); }, 120);
    }
    function isCloseBulkFix() { const m = isEl('isBulkFixModal'); m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none'); }
    function isApplyBulkFix() {
      let left = 0;
      isEl('isBulkFixList').querySelectorAll('[data-fix-line]').forEach(el => {
        const line = +el.dataset.fixLine, skip = el.querySelector('[data-fix-skip]').checked, v = el.querySelector('[data-fix-date]').value.trim();
        if (skip) { isBulk.fix.set(line, { skip: true }); return; }
        const d = v ? isBulkDate(v) : null;
        if (d) isBulk.fix.set(line, { date: d }); else left++;
      });
      isCloseBulkFix();
      isBulkParse();
      if (isBulk.probs.length) showToastNotification('아직 남은 줄', `${isBulk.probs.length}줄은 아직 고치지 않았어요.`, 'warning');
      else showToastNotification('수정 완료', '문제 줄을 모두 정리했어요. 업로드를 눌러 주세요.', 'success');
    }
    async function isBulkUpload() {
      if (isNeedUser() || !isBulk.rows.length) return;
      const replace = isEl('isBulkModal').querySelector('input[name="isBulkMode"]:checked').value === 'replace';
      const dates = isBulk.dates.slice();
      const delCnt = replace ? isState.rows.filter(r => dates.includes(String(r.delivery_date || '').slice(0, 10))).length : 0;
      const run = async () => {
        showBusy('업로드 중...');
        let ok = 0, err = null, deleted = 0;
        try {
          if (replace && dates.length) {
            for (let i = 0; i < dates.length && !err; i += 100) {
              const { data, error } = await supabaseClient.from(IS_TABLE).delete().in('delivery_date', dates.slice(i, i + 100)).select('id');
              if (error) err = error; else deleted += data ? data.length : isState.rows.filter(r => dates.slice(i, i + 100).includes(String(r.delivery_date || '').slice(0, 10))).length;
            }
          }
          const now = new Date().toISOString();
          for (let i = 0; i < isBulk.rows.length && !err; i += 500) {
            const chunk = isBulk.rows.slice(i, i + 500).map(r => ({ ...r, created_by: isState.me, updated_by: isState.me, updated_at: now }));
            const { error } = await supabaseClient.from(IS_TABLE).insert(chunk);
            if (error) err = error; else ok += chunk.length;
          }
        } finally { hideBusy(); }
        await isLoad();
        isBroadcast('reload', {});
        if (ok || deleted) isLog([{ action: '업로드', row_id: null, field_key: '', field: '', old_value: deleted ? `${deleted}행 삭제` : '', new_value: `${ok}행 등록${dates.length ? ` (배송일 ${dates[0]}${dates.length > 1 ? ' ~ ' + dates[dates.length - 1] : ''})` : ''}`, row_label: '데이터 업로드' }]);
        if (err) { showToastNotification('업로드 중 오류', `${ok}행까지 등록했습니다. ${dbErrorMessage(err)}`, 'warning'); isBulkParse(); return; }
        isCloseBulk();
        showToastNotification('업로드 완료', `${ok.toLocaleString()}행을 등록했습니다.${deleted ? ` (기존 ${deleted.toLocaleString()}행 삭제)` : ''}`, 'success');
      };
      if (replace && delCnt) showConfirmModal(run, '배송일 기준 덮어쓰기', `붙여넣은 배송일(${dates.length}일)의 기존 기록 <b>${delCnt.toLocaleString()}행</b>을 삭제하고 <b>${isBulk.rows.length.toLocaleString()}행</b>을 새로 등록합니다.<br>삭제한 기록은 되돌릴 수 없어요.`);
      else run();
    }

    function showIssueSheetView() {
      if (!(typeof navCanAny === 'function' ? navCanAny('menu-issue') : (isLoggedIn && currentRole === 'office'))) {
        showToastNotification('접근 제한', '사무실 담당자 로그인 후 이용할 수 있습니다.', 'warning');
        return;
      }
      try { isZoomApply(); } catch (e) {}
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      palletViewArea.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      document.getElementById('issueSheetViewArea').classList.remove('hidden');
      headerPageTitle.textContent = '특이사항 기록관리';
      isState.panels = { chat: false, log: false };     // 들어올 때마다 기본은 접힘
      isApplyPanels();
      isState.tab = 'x'; isSwitchTab('home');
      const now = Date.now(), stale = (k, ms) => { if (now - (isState['_at_' + k] || 0) < ms) return false; isState['_at_' + k] = now; return true; };
      if (stale('tabs', 120000)) isLoadTabs();
      if (stale('colw', 120000)) isLoadColW();
      isRender();
      requestAnimationFrame(() => requestAnimationFrame(() => { if (isVisible()) isRenderKeep(isAtBottom()); }));   // 화면 배치가 끝난 뒤 보이는 행을 한 번 더 그림
      isLoad();
      isLoadPending();
      if (stale('users', 300000)) isLoadUsers();
      isLoadChat();
      isLoadLogs();
      isJoin();
      if (!isState.me) setTimeout(isOpenUserPicker, 250);
    }

