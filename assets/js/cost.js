// 비용관리 (사용 현황 · 영수증 · 정산 목록 · 예산 · 카드 · 설정) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음. 불러오기 표시를 거는 5줄만 원래 실행 순서를 지키려고 index.html 에 남김)
    // ==========================================
    // [비용관리] 홈화면 - 누적 비용 현황
    // ==========================================
    // 업로드된 예산 데이터 (14열): 회계월·부서코드·부서명·계정코드·계정명·합산계정·예외처리·통제여부·통제코드·통제명·예산·실적·진행중·잔액
    // costRows : 업로드 원본 행 (회계월 단위) / costItems : 계정 목록(부서+계정코드 기준) / costViews : 홈화면에 표시할 '계정|통제' 조합
    // TODO(Supabase): cost_budget 테이블 연동
    let costRows = [];
    let costItems = [];
    let costFiscalYear = null;
    const COST_CONTROL_LABEL = { year: '년통제', quarter: '분기통제', month: '월통제' };
    const COST_CONTROL_ORDER = ['month', 'quarter', 'year'];
    const costState = { period: 'm' + (new Date().getMonth() + 1), overrides: {}, flash: null };   // 기본: 이번 달 자동 선택
    let costViews = new Set();       // 홈화면에 표시할 카드 키: '계정id|통제' (예: 'acc1|month')
    let costCards = [];             // { id, name, last4 }
    let costCardEditingId = null;
    let costDraftViews = new Set();
    // overrides[카드키] = 'q3' | 'm5' (카드별 토글)
    function costVisibleItems() {
      const out = [];
      costItems.forEach(acc => COST_CONTROL_ORDER.forEach(c => { const key = acc.id + '|' + c; if (costViews.has(key)) out.push({ acc, control: c, key }); }));
      return out;
    }

    function costFmt(n) { return Math.round(n).toLocaleString('ko-KR'); }
    function costMonthsOf(p) {
      if (p === 'all') return [1,2,3,4,5,6,7,8,9,10,11,12];
      if (p[0] === 'q') { const q = +p.slice(1); return [q * 3 - 2, q * 3 - 1, q * 3]; }
      return [+p.slice(1)];
    }
    function costPeriodName(p) { return p === 'all' ? '전체' : (p[0] === 'q' ? `${p.slice(1)}분기` : `${p.slice(1)}월`); }
    // 계정 실적 = 업로드된 실적 + 정산 목록의 영수증(처리제외 · 예산 미적용 · 삭제한 건은 제외)
    //  영수증 금액 : 아래 계정은 공급가액(부가세 뺀 금액, 면세 건은 합계 그대로) · 나머지 계정은 합계
    const COST_SUPPLY_ACCS = ['부서활동비', '안전보건회의비', '사무용품비', '기타소모품비'];   // 면세 건은 '면세적용'을 누르면 공급가액 = 합계
    const costUsesSupply = (name) => COST_SUPPLY_ACCS.some(n => String(name || '').replace(/\s+/g, '') === n);
    function costReceiptUsage(acc, m) {
      const y = String(costFiscalYear || new Date().getFullYear()), mm = String(m).padStart(2, '0'), sup = costUsesSupply(acc.name);
      return costReceipts.reduce((t, r) => (!r.excluded && !r.budgetOff && !r.deletedAt && r.accountName === acc.name && r.date.slice(0, 7) === `${y}-${mm}`) ? t + (sup ? costRcAmounts(r).supply : r.total) : t, 0);
    }
    // 카드의 통제명과 일치하는 행만 집계 (해당 통제명 행이 없으면 계정의 모든 행 사용)
    function costRowsFor(acc, control) {
      const exact = acc.rows.filter(r => r.control === control);
      return exact.length ? exact : acc.rows;
    }
    function costQuarterOfMonth(m) { return Math.ceil(m / 3); }

    // 카드에 적용할 기준 기간과 예산/실적/진행중 계산
    function costAccountView(view) {
      const { acc, control, key: vkey } = view;
      const R = costRowsFor(acc, control);
      const sum = (months, f) => R.reduce((t, r) => months.includes(r.m) ? t + r[f] : t, 0);
      const recv = months => months.reduce((t, m) => t + costReceiptUsage(acc, m), 0);
      const p = costState.period;
      const nowM = new Date().getMonth() + 1;
      const ov = costState.overrides[vkey];
      let key, label, months, budgetMonths;
      if (control === 'quarter' || control === 'month') {
        // 분기를 고르면 그 분기 합계, 월을 고르면 그 달 금액 (분기통제 · 월통제 카드 모두). 전체를 고르면 1~12월(1~4분기) 합계
        key = ov || p || 'all';
        months = budgetMonths = costMonthsOf(key); label = key === 'all' ? '연간 합계 (1~12월)' : `${costPeriodName(key)} 기준`;
      } else {
        // 년통제: 연초부터 선택 기간 말일까지의 누계 (예산은 연간 합계)
        key = p;
        const upTo = Math.max(...costMonthsOf(p));
        months = Array.from({ length: upTo }, (_, i) => i + 1);
        budgetMonths = costMonthsOf('all');
        label = p === 'all' ? '연간 누계' : `${costPeriodName(p)}까지 누계`;
      }
      const budget = sum(budgetMonths, 'budget');
      const actual = sum(months, 'actual') + recv(months);
      const pending = sum(months, 'pending');
      return { key, label, budget, actual, pending, used: actual + pending, remain: budget - actual - pending };
    }
    function costSetPeriod(v) {
      costState.period = v;
      costState.overrides = {};
      costRenderHome();
    }
    function costToggleAccount(vkey) {
      const view = costVisibleItems().find(v => v.key === vkey);
      if (!view || view.control === 'year') return;
      const cur = costAccountView(view).key;
      if (cur === 'all') { costState.overrides[vkey] = view.control === 'quarter' ? 'q1' : 'm1'; }   // 전체(연간 합계)에서 누르면 1분기 · 1월부터
      else { const n = +cur.slice(1); costState.overrides[vkey] = cur[0] === 'q' ? 'q' + (n % 4 + 1) : 'm' + (n % 12 + 1); }
      costState.flash = vkey;
      costRenderHome();
      costState.flash = null;
    }
    // PC 화면 기간 고르기 : [전체 · 1~4분기] [그 분기의 3개월] 알약 버튼 (고른 것은 흰 알약)
    function costRenderPeriodSeg() {
      const box = document.getElementById('costPeriodSeg'); if (!box) return;
      const p = costState.period || 'all';
      const q = p === 'all' ? null : (p[0] === 'q' ? +p.slice(1) : costQuarterOfMonth(+p.slice(1)));
      const mq = q || costQuarterOfMonth(new Date().getMonth() + 1);
      const btn = (v, label, on) => `<button type="button" class="cps-btn${on ? ' is-on' : ''}" aria-pressed="${on}" onclick="costSetPeriod('${v}')">${label}</button>`;
      const qs = [['all', '전체'], ['q1', '1분기'], ['q2', '2분기'], ['q3', '3분기'], ['q4', '4분기']].map(([v, l]) => btn(v, l, v === 'all' ? p === 'all' : q === +v.slice(1))).join('');
      const ms = [mq * 3 - 2, mq * 3 - 1, mq * 3].map(m => btn('m' + m, m + '월', p === 'm' + m)).join('');
      box.innerHTML = `<div class="cps-track">${qs}</div><div class="cps-track">${ms}</div>`;
    }
    function costBarColor(pct) { return pct >= 100 ? '#FF3B30' : pct >= 85 ? '#FF9500' : '#34C759'; }
    function costRenderHome() {
      const grid = document.getElementById('costAccountGrid');
      if (!grid) return;
      const _pv = costState.period;
      const _qs = document.getElementById('costQuarterSelect'), _ms = document.getElementById('costMonthSelect');
      const _isMonth = _pv[0] === 'm';
      _qs.value = _isMonth ? '' : _pv;
      _ms.value = _isMonth ? _pv : '';
      _qs.classList.toggle('border-[#007AFF]', !_isMonth); _qs.classList.toggle('border-transparent', _isMonth);
      _ms.classList.toggle('border-[#007AFF]', _isMonth); _ms.classList.toggle('border-transparent', !_isMonth);
      costRenderPeriodSeg();
      // 센터 총 예산/사용: 홈화면에 표시된 카드의 예산·사용금액(실적+진행중) 합계
      const _vis = costVisibleItems();
      const _views = _vis.map(v => ({ v, d: costAccountView(v) }));
      const totalBudget = _views.reduce((t, x) => t + x.d.budget, 0);
      const totalUsed = _views.reduce((t, x) => t + x.d.used, 0);
      const pct = totalBudget > 0 ? totalUsed / totalBudget * 100 : 0;
      document.getElementById('costTotalBudget').textContent = costFmt(totalBudget);
      document.getElementById('costTotalUsed').textContent = costFmt(totalUsed);
      document.getElementById('costTotalPct').textContent = `(${pct.toFixed(1)}%)`;
      const bar = document.getElementById('costTotalBar');
      bar.style.width = Math.min(pct, 100) + '%';
      bar.style.background = costBarColor(pct);
      document.getElementById('costAccountCount').textContent = `${_vis.length}개`;
      if (_vis.length === 0) {
        grid.innerHTML = `<div class="col-span-full bg-white rounded-[20px] border border-dashed border-gray-300 p-8 text-center text-gray-400"><i class="ph-bold ph-folder-open text-4xl mb-2 text-gray-300 block"></i><span class="text-sm font-semibold">표시할 계정이 없습니다.</span><p class="text-xs mt-1">설정 › 예산 업로드 후, 계정 항목관리에서 홈화면에 표시할 계정을 선택하세요.</p></div>`;
        return;
      }

      const _multiDept = new Set(costItems.map(a => a.deptCode)).size > 1;
      grid.innerHTML = _views.map(({ v: view, d: v }) => {
        const acc = view.acc, control = view.control;
        const remain = v.remain;
        const p = v.budget > 0 ? v.used / v.budget * 100 : 0;
        const toggleable = control !== 'year';
        const badge = toggleable
          ? `<span class="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-blue-50 text-[#007AFF] border border-blue-100 text-[12px] font-bold whitespace-nowrap"><span>${COST_CONTROL_LABEL[control]}</span><i class="ph-bold ph-arrows-left-right text-[11px]"></i></span>`
          : `<span class="inline-flex items-center px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border border-gray-200 text-[12px] font-bold whitespace-nowrap">${COST_CONTROL_LABEL[control]}</span>`;
        return `
          <div ${toggleable ? `role="button" tabindex="0" onclick="costToggleAccount('${view.key}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();costToggleAccount('${view.key}')}" title="카드를 누르면 ${v.key === 'all' ? (control === 'quarter' ? '1분기' : '1월') : v.key[0] === 'q' ? '다음 분기' : '다음 달'}로 전환"` : ''} class="${toggleable ? 'ios-card-tap cursor-pointer select-none hover:border-blue-200 ' : ''}${costState.flash === view.key ? 'cost-pop ' : ''}bg-white rounded-[20px] border border-gray-200/80 ios-card-shadow p-4 min-w-0 transition-colors">
            <div class="flex items-center justify-between gap-2 mb-0.5">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-[15px] font-bold text-gray-900 truncate">${svEsc(acc.name)}</span>
                ${badge}
              </div>
            </div>
            <div class="text-[12px] text-gray-400 font-medium mb-3">${_multiDept && acc.deptName ? svEsc(acc.deptName) + ' · ' : ''}${v.label}${toggleable ? ' · 카드를 눌러 전환' : ''}</div>
            <div class="space-y-1.5 text-[13px]">
              <div class="flex items-center justify-between gap-2"><span class="text-gray-500">예산</span><span class="font-mono font-semibold text-gray-900">${costFmt(v.budget)}</span></div>
              <div class="flex items-center justify-between gap-2"><span class="text-gray-500">사용금액</span><span class="font-mono font-semibold text-[#007AFF]">${costFmt(v.actual)}</span></div>
              ${v.pending ? `<div class="flex items-center justify-between gap-2"><span class="text-gray-500">진행중</span><span class="font-mono font-semibold text-[#FF9500]">${costFmt(v.pending)}</span></div>` : ''}
              <div class="flex items-center justify-between gap-2"><span class="text-gray-500">잔여금액</span><span class="font-mono font-bold ${remain < 0 ? 'text-[#FF3B30]' : 'text-gray-900'}">${remain < 0 ? '-' : ''}${costFmt(Math.abs(remain))}</span></div>
            </div>
            <div class="flex items-center gap-2 mt-3">
              <div class="flex-1 h-2 rounded-full bg-gray-200 overflow-hidden"><div class="h-full rounded-full transition-all duration-500" style="width:${Math.min(p, 100)}%;background:${costBarColor(p)}"></div></div>
              <span class="text-[12px] font-bold font-mono text-gray-600 w-12 text-right">${p.toFixed(1)}%</span>
            </div>
          </div>`;
      }).join('');
    }


    // ==========================================
    // [비용관리] 영수증 업로드 / 비용 정산 목록
    // ==========================================
    const COST_MAX_PHOTOS = 3;
    let costRcPhotos = [];        // { id, dataUrl, name }
    let costReceipts = [];        // 저장된 정산 내역 (TODO: Supabase 연동 시 테이블로 교체)
    // ===== 영수증 자동 읽기 (때때 판독기 · 폰 안에서만 읽음, 사진은 밖으로 보내지 않음) =====
    //  - 판독기 파일은 /assets/receipt-reader/ (onnxruntime-web + PaddleOCR, 라이선스는 같은 폴더 NOTICE.txt)
    //  - 홈페이지에 들어오면(비용 정산을 볼 수 있는 로그인) 화면이 한가할 때 판독기 파일만 뒤에서 미리 받음 (처음 한 번 약 30MB, 다음부터는 브라우저 저장소)
    //  - 영수증 업로드 화면을 열면 바로 판독기를 켬 (파일을 이미 받아 두었으면 몇 초 안에 준비)
    //  - 사진을 고르면 비어 있는(직원이 손대지 않은) 칸만 채우고 주황 테두리로 표시. 저장은 지금처럼 직원이 누름
    //  - 비용 계정 · 결제카드는 채우지 않음. 사업자번호 · 승인번호 · 영수증 부가세는 저장 칸이 없어 화면에만 보여 줌
    //  - 판독기를 켤 수 없거나, 시간 안에 결과가 없으면 직접 입력 안내 (입력은 언제든 가능)
    //  - 폰 메모리를 많이 써서(최대 약 770MB) 읽기 전에 적던 내용을 이 기기에 잠시 보관, 화면이 새로 열리면 되살림
    //  - 다른 탭으로 가거나 3분 동안 안 쓰면 판독기를 꺼서 메모리를 돌려줌
    const COST_AI_MODULE = '/assets/receipt-reader/receipt-reader.js?v=e676c4d1';   // ?v= 는 파일 내용 표시, 바뀌면 새로 받게
    const COST_AI_PREPARE_MS = 60000;          // 판독기 켜기(처음 받기 포함) 기다리는 한도
    const COST_AI_READ_MS = 30000;             // 사진 한 장 읽기 한도
    const COST_AI_IDLE_MS = 180000;            // 안 쓰면 끄기
    // 가게 이름: 못 찾았거나 또렷함(conf)이 이 값보다 낮으면 칸을 채우지 않고 '때때가 읽지 못했어요.'만 보여 줌
    //  (노트북 판독기 기준 0.85. 폰 판독기 점수는 따로 재서 맞출 값 → receipt_ai_log 의 ai.vendor_conf 로 확인)
    const COST_AI_VENDOR_MIN = 0.85;
    const COST_AI_FIELDS = { date: 'costRcDate', vendor: 'costRcVendor', total: 'costRcTotal' };
    const costAi = { mod: null, failed: false, preloaded: false, gen: 0, busy: false, queue: [], filled: {}, touched: {}, extra: null, idle: null, waiting: false, proposed: {}, vendorMeta: null, formId: '', threads: 0, logOff: false };
    function costAiSupported() { return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof createImageBitmap === 'function'; }
    function costAiMod() {
      if (!costAiSupported()) return Promise.reject(new Error('unsupported'));
      // 관리자 설정 › API 관리에서 '영수증'을 켜면 때때 서버로 읽는 모듈(같은 모양, 안 되면 폰 판독기), 아니면 폰 판독기
      if (!costAi.mod) costAi.mod = Promise.resolve().then(() => (window.ttaeApi ? window.ttaeApi.receiptReader(COST_AI_MODULE) : null)).then(m => m || import(COST_AI_MODULE)).catch(e => { costAi.mod = null; costAi.failed = true; throw e; });
      return costAi.mod;
    }
    function costAiOnState(m) {
      if (!costAi.waiting) return;
      if (m.type === 'down') costAiStatus('busy', `판독기를 처음 한 번 받고 있어요 (${Math.round(m.mb)}MB / 약 30MB).`);
    }
    function costAiPrepare() {
      return costAiMod().then(m => m.prepare(costAiOnState)).then(info => { if (info && info.threads) costAi.threads = info.threads; return info; }).catch(e => { costAi.failed = true; throw e; });
    }
    function costAiPreload() {
      if (costAi.failed || !costAiSupported()) return;
      const c = navigator.connection;
      if (c && c.saveData) return;                                  // 데이터 절약 모드: 사진을 고를 때 켬
      setTimeout(() => {
        const pane = document.getElementById('costReceiptPane');
        if (!pane || pane.classList.contains('hidden')) return;     // 그 사이 다른 탭으로 갔으면 켜지 않음
        costAiPrepare().then(() => costAiIdleLater()).catch(() => {});
      }, 200);
    }
    // 홈페이지 접속 · 로그인 때 판독기 파일 미리 받기 (메모리에는 안 올림). 첫 화면을 다 그린 뒤 한가할 때, 접속당 한 번
    //  - 비용 정산을 볼 수 있는 로그인만 (기사 · 로그인 전 화면은 받지 않음)
    //  - 데이터 절약 모드 · 느린 연결(2G)이면 받지 않음 → 예전처럼 사진을 고를 때 받음
    //  - 관리자 설정에서 '영수증'을 때때 서버로 읽게 켜도 받음 (서버가 안 될 때 폰 판독기로 넘어가므로)
    const COST_AI_WARM_WAIT_MS = 4000;          // 첫 화면 뒤 기다리는 시간
    let costAiWarmState = '';                   // '' | 'wait' | 'run' | 'done'
    function costAiCanWarm() {
      if (costAi.failed || !costAiSupported() || typeof caches === 'undefined') return false;
      const c = navigator.connection;
      if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return false;
      try { return typeof navCanAny === 'function' ? navCanAny('menu-cost-') : (isLoggedIn && currentRole === 'office'); } catch (e) { return false; }
    }
    function costAiPhoneMod() { return import(COST_AI_MODULE); }
    function costAiWarm() {
      if (costAiWarmState || !costAiCanWarm()) return;
      try { if (sessionStorage.getItem('rr_warm') === COST_AI_MODULE) { costAiWarmState = 'done'; return; } } catch (e) { }
      costAiWarmState = 'wait';
      const go = () => {
        if (!costAiCanWarm()) { costAiWarmState = ''; return; }   // 그 사이 로그아웃했으면 그만
        costAiWarmState = 'run';
        costAiPhoneMod().then(m => m.warm && m.warm()).then(r => {
          costAiWarmState = 'done';
          if (r && r.ok) { try { sessionStorage.setItem('rr_warm', COST_AI_MODULE); } catch (e) { } }
        }).catch(() => { costAiWarmState = ''; });              // 실패하면 다음 로그인 · 새로고침 때 다시
      };
      const later = () => setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 10000 }) : go()), COST_AI_WARM_WAIT_MS);
      if (document.readyState === 'complete') later(); else window.addEventListener('load', later, { once: true });
    }
    function costAiIdleLater() {
      clearTimeout(costAi.idle);
      costAi.idle = setTimeout(() => { if (!costAi.busy) costAiRelease(); }, COST_AI_IDLE_MS);
    }
    function costAiRelease() {
      clearTimeout(costAi.idle);
      if (costAi.busy || !costAi.mod) return;
      costAi.mod.then(m => m.close()).catch(() => {});
    }
    function costAiStatus(kind, text) {
      const el = document.getElementById('costAiStatus'); if (!el) return;
      if (!kind) { el.className = 'hidden'; el.textContent = ''; return; }
      const look = { busy: ['bg-blue-50 text-[#007AFF]', 'ph-spinner-gap animate-spin'], done: ['bg-orange-50 text-[#B25000]', 'ph-sparkle'], none: ['bg-gray-100 text-gray-600', 'ph-pencil-simple'] }[kind];
      el.className = `flex items-center space-x-2 rounded-xl px-3 py-2 mb-3 text-[13px] font-medium ${look[0]}`;
      const ic = document.createElement('i'); ic.className = `ph-bold ${look[1]} text-base flex-shrink-0`;
      const sp = document.createElement('span'); sp.textContent = text;
      el.replaceChildren(ic, sp);
    }
    function costAiMark(id, on, check, why) {
      const inp = document.getElementById(id); if (!inp) return;
      const box = inp.closest('.rounded-xl') || inp;
      box.style.boxShadow = on ? '0 0 0 2px #FF9500' : '';
      let tag = box.querySelector('.cost-ai-tag');
      if (on && !tag) { tag = document.createElement('span'); tag.className = 'cost-ai-tag text-[11px] font-bold text-[#B25000] bg-orange-50 px-1.5 py-0.5 rounded-md flex-shrink-0'; box.appendChild(tag); }
      if (tag) { if (on) { tag.textContent = check ? '확인 필요' : '자동'; tag.title = why || ''; } else tag.remove(); }
    }
    // 가게 이름을 못 읽었을 때 칸 안에 보이는 안내 (화면에만, 저장되지 않음). 직원이 적으면 사라짐
    function costAiVendorNote(on) {
      const inp = document.getElementById('costRcVendor'); if (!inp) return;
      const box = inp.closest('.rounded-xl') || inp;
      let tag = box.querySelector('.cost-ai-unread');
      if (on && !tag) { tag = document.createElement('span'); tag.className = 'cost-ai-unread text-[11px] font-semibold text-gray-500 bg-gray-200/70 px-1.5 py-0.5 rounded-md flex-shrink-0'; tag.textContent = '때때가 읽지 못했어요.'; box.appendChild(tag); }
      if (!on && tag) tag.remove();
    }
    // 가게 이름 판독값이 믿을 만한지: 값이 있고 또렷함이 기준 이상일 때만
    function costAiVendorSure(f) {
      const x = f && f.vendor, conf = x && typeof x.conf === 'number' ? x.conf : null;
      return { sure: !!costAiGet(f, 'vendor') && conf != null && conf >= COST_AI_VENDOR_MIN, conf };
    }
    function costAiTouched(id) {
      costAi.touched[id] = true;
      if (costAi.filled[id]) { delete costAi.filled[id]; costAiMark(id, false); }
      if (id === 'costRcVendor') costAiVendorNote(false);
    }
    function costAiReset() {
      costAi.gen++; costAi.queue = []; costAi.filled = {}; costAi.touched = {}; costAi.extra = null; costAi.waiting = false; costAi.proposed = {}; costAi.vendorMeta = null; costAi.formId = '';
      Object.values(COST_AI_FIELDS).forEach(id => costAiMark(id, false));
      costAiVendorNote(false);
      costAiStatus(null); costAiRenderExtra(); costAiDraftClear();
    }
    // 판독기 결과 fields: { date, total, tax, biz, appr, vendor } 각각 { value, status: ok|check|none, why }
    function costAiGet(f, k) {
      const x = f && f[k];
      if (!x || x.status === 'none' || x.value == null || x.value === '') return null;
      return { value: x.value, check: x.status !== 'ok', why: typeof x.why === 'string' ? x.why : '' };
    }
    function costAiDate(v) {
      const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return null;
      const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(y, mo - 1, d);
      if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d || y < 2000 || dt - new Date() > 86400000) return null;   // 내일 이후 날짜는 잘못 읽은 것으로 봄
      return m[0];
    }
    function costAiMoney(v, allowZero) {
      const n = typeof v === 'number' ? Math.round(v) : Number(String(v).replace(/[^\d]/g, ''));
      return Number.isFinite(n) && (allowZero ? n >= 0 : n > 0) && n < 100000000 ? n : null;
    }
    function costAiEmpty(id) {
      if (costAi.touched[id] || costAi.filled[id]) return false;
      const v = document.getElementById(id).value;
      return id === 'costRcDate' ? (!v || v === costToday()) : !v.trim();     // 거래일자는 처음 값(오늘)이면 빈 칸으로 봄
    }
    function costAiApply(f) {
      const filled = [];
      const date = costAiGet(f, 'date'), vendor = costAiGet(f, 'vendor'), total = costAiGet(f, 'total');
      if (date && !('date' in costAi.proposed) && costAiDate(date.value)) costAi.proposed.date = costAiDate(date.value);
      if (vendor && !('vendor' in costAi.proposed)) costAi.proposed.vendor = String(vendor.value).replace(/\s+/g, ' ').trim().slice(0, 40);
      if (total && !('total' in costAi.proposed) && costAiMoney(total.value)) costAi.proposed.total = costAiMoney(total.value);
      if (date && costAiEmpty('costRcDate')) {
        const v = costAiDate(date.value);
        if (v) { document.getElementById('costRcDate').value = v; costAi.filled.costRcDate = true; costAiMark('costRcDate', true, date.check, date.why); filled.push('거래일자'); }
      }
      const vs = costAiVendorSure(f);
      if (!costAi.vendorMeta || (vs.sure && !costAi.vendorMeta.shown)) costAi.vendorMeta = { conf: vs.conf, shown: vs.sure };
      if (vs.sure && costAiEmpty('costRcVendor')) {
        const v = String(vendor.value).replace(/\s+/g, ' ').trim().slice(0, 40);
        if (v) { document.getElementById('costRcVendor').value = v; costAi.filled.costRcVendor = true; costAiVendorNote(false); costAiMark('costRcVendor', true, vendor.check, vendor.why); filled.push('거래처명'); }
      } else if (!vs.sure && costAiEmpty('costRcVendor')) costAiVendorNote(true);   // 칸은 비워 두고 안내만
      if (total && costAiEmpty('costRcTotal')) {
        const v = costAiMoney(total.value);
        if (v) { document.getElementById('costRcTotal').value = v.toLocaleString('ko-KR'); costRcCalc(); costAi.filled.costRcTotal = true; costAiMark('costRcTotal', true, total.check, total.why); filled.push('합계금액'); }
      }
      if (!costAi.extra) {
        const ex = {}, biz = costAiGet(f, 'biz'), appr = costAiGet(f, 'appr'), tax = costAiGet(f, 'tax');
        if (biz) { const d = String(biz.value).replace(/\D/g, ''); if (d.length === 10) ex.biz = { ...biz, value: `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` }; }
        if (appr) { const v = String(appr.value).replace(/\s+/g, '').slice(0, 20); if (v) ex.appr = { ...appr, value: v }; }       // 앞의 0 이 있어 글자 그대로
        if (tax) { const v = costAiMoney(tax.value, true); if (v != null) ex.tax = { ...tax, value: v }; }
        if (Object.keys(ex).length) { costAi.extra = ex; costAiRenderExtra(); }
      }
      return filled;
    }
    function costAiRenderExtra() {
      const box = document.getElementById('costAiExtra'); if (!box) return;
      const ex = costAi.extra;
      if (!ex) { box.classList.add('hidden'); box.replaceChildren(); return; }
      const head = document.createElement('div'); head.className = 'text-[12px] font-bold text-[#B25000] mb-1.5'; head.textContent = '영수증에서 읽은 참고 정보 (저장되지 않음)';
      const rows = [['사업자번호', ex.biz], ['승인번호', ex.appr], ['영수증 부가세', ex.tax, true]].filter(r => r[1]).map(([label, x, money]) => {
        const r = document.createElement('div'); r.className = 'flex items-center justify-between gap-2';
        const a = document.createElement('span'); a.className = 'text-gray-500'; a.textContent = label;
        const b = document.createElement('span'); b.className = 'font-mono font-semibold text-gray-800 text-right'; b.textContent = money ? costFmt(x.value) + '원' : x.value;
        if (x.check) { const t = document.createElement('span'); t.className = 'ml-1 text-[11px] font-bold text-[#B25000]'; t.textContent = '확인 필요'; b.append(t); }
        if (money) {
          const total = costRcTotalValue(), auto = total - Math.round(total / 1.1);
          if (total && Math.abs(auto - x.value) > 1) { const t = document.createElement('div'); t.className = 'text-[11px] text-gray-500 font-sans font-normal'; t.textContent = `자동 계산 부가세 ${costFmt(auto)}원과 달라요`; b.append(t); }
        }
        r.append(a, b); return r;
      });
      box.replaceChildren(head, ...rows);
      box.classList.remove('hidden');
    }
    function costAiQueue(file) {
      if (costAi.failed || !costAiSupported()) return;
      if (Object.values(COST_AI_FIELDS).every(id => costAi.filled[id] || costAi.touched[id]) && costAi.extra) return;   // 채울 칸이 없으면 읽지 않음
      costAi.queue.push({ file, gen: costAi.gen });
      costAiNext();
    }
    function costAiLimit(p, ms) {
      let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms); })]).finally(() => clearTimeout(t));
    }
    async function costAiNext() {
      if (costAi.busy) return;
      const job = costAi.queue.shift(); if (!job) return;
      if (job.gen !== costAi.gen) return costAiNext();
      costAi.busy = true; costAi.waiting = true; clearTimeout(costAi.idle);
      if (!costAi.formId) costAi.formId = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      let t0 = 0;
      costAiStatus('busy', '영수증을 읽는 중이에요.');
      let mod = null;
      try {
        await costAiDraftSave();                                  // 읽다가 화면이 새로 열려도 적던 내용이 남게
        mod = await costAiMod();
        await costAiLimit(costAiPrepare(), COST_AI_PREPARE_MS);
        if (job.gen !== costAi.gen) return;
        costAiStatus('busy', '영수증을 읽는 중이에요.');
        t0 = performance.now();
        const res = await costAiLimit(mod.read(job.file), COST_AI_READ_MS);
        costAiLogRead(res, res && typeof res.sec === 'number' ? res.sec : Math.round((performance.now() - t0) / 100) / 10);
        if (job.gen !== costAi.gen) return;
        const filled = costAiApply(res && res.fields);
        if (filled.length) costAiStatus('done', `${filled.join(' · ')} 칸을 채웠어요. 주황색 칸을 사진과 맞춰 보고 저장해 주세요.`);
        else if (!Object.keys(costAi.filled).length) costAiStatus(costAi.extra ? 'done' : 'none', costAi.extra ? '참고 정보만 읽었어요. 빈 칸은 직접 입력해 주세요.' : '영수증을 자동으로 못 읽었어요. 직접 입력해 주세요.');
      } catch (e) {
        const timeout = e && e.message === 'timeout';
        if (timeout && mod) mod.close();                          // 멈춘 읽기는 끄고 메모리를 돌려줌
        costAiLogRead(null, t0 ? Math.round((performance.now() - t0) / 100) / 10 : null, timeout ? (t0 ? 'read-timeout' : 'prepare-timeout') : String(e && e.message || 'error').slice(0, 120));
        if (job.gen !== costAi.gen) return;
        if (!Object.keys(costAi.filled).length) costAiStatus('none', timeout ? '영수증 읽기가 오래 걸려 멈췄어요. 직접 입력해 주세요.' : costAi.failed ? '이 기기에서는 영수증 자동 읽기를 쓸 수 없어요. 직접 입력해 주세요.' : '영수증을 자동으로 못 읽었어요. 직접 입력해 주세요.');
        if (!timeout) console.warn('[영수증 읽기]', e && e.message);
      } finally {
        costAi.busy = false; costAi.waiting = false;
        if (costAi.queue.length) costAiNext(); else costAiIdleLater();
      }
    }
    // 사용 기록 (사진 · 사진 속 글자 전체는 보내지 않음): 한 장 읽은 시간, 칸마다 확인됨/확인 필요/못 찾음, 저장 전에 직원이 고친 값
    //  - 표 receipt_ai_log 가 없으면(아직 안 만든 사이트) 조용히 끔
    const COST_AI_LOG_TABLE = 'receipt_ai_log';
    function costAiDevice() { const u = navigator.userAgent || ''; return /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(u) ? 'android' : 'pc'; }
    function costAiLog(row) {
      if (costAi.logOff || typeof supabaseClient === 'undefined' || !supabaseClient) return;
      const full = { form_id: costAi.formId, device: costAiDevice(), isolated: !!self.crossOriginIsolated, threads: costAi.threads || null, app_ver: typeof APP_VER !== 'undefined' ? APP_VER : null, ...row };
      Promise.resolve().then(() => supabaseClient.from(COST_AI_LOG_TABLE).insert(full)).then(r => {
        const e = r && r.error; if (!e) return;
        if (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || '')) costAi.logOff = true;   // 표 없음: 이번 접속 동안 끔
        else console.warn('[영수증 읽기 기록]', e.message);
      }).catch(() => {});
    }
    function costAiLogRead(res, sec, err) {
      const f = res && res.fields, st = {}, ai = {};
      if (f) for (const k of ['date', 'total', 'tax', 'biz', 'appr', 'vendor']) st[k] = f[k] && f[k].status || 'none';
      if (f) for (const k of ['date', 'total', 'vendor']) { const x = costAiGet(f, k); if (x) ai[k] = x.value; }     // 저장 칸이 있는 세 칸만 값을 남김
      if (f) { const vs = costAiVendorSure(f); ai.vendor_conf = vs.conf; ai.vendor_shown = vs.sure; }   // 가게 이름 기준값을 맞추는 데 씀
      costAiLog({ kind: err ? 'fail' : 'read', read_sec: sec, status: f ? st : null, ai: f ? ai : null, error: err || null });
    }
    // 저장할 때: 판독값과 저장값 비교 (판독기가 값을 낸 칸만)
    function costAiLogSave(rec) {
      const p = costAi.proposed; if (!p || !Object.keys(p).length) return;
      const saved = { date: rec.date, vendor: rec.vendor, total: rec.total }, changed = {};
      for (const k of Object.keys(p)) if (String(p[k]) !== String(saved[k])) changed[k] = { ai: p[k], saved: saved[k] };
      const m = costAi.vendorMeta || {};
      costAiLog({ kind: 'save', receipt_id: rec.id, ai: { ...p, vendor_conf: m.conf ?? null, vendor_shown: !!m.shown }, saved, changed, changed_count: Object.keys(changed).length });
    }
    // 적던 내용 잠시 보관 (이 기기 IndexedDB, 30분). 저장 · 초기화하면 지움
    const COST_AI_DRAFT_MIN = 30;
    function costAiDb() {
      return new Promise((ok, no) => {
        if (typeof indexedDB === 'undefined') return no(new Error('no-idb'));
        const rq = indexedDB.open('online-office-drafts', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => ok(rq.result); rq.onerror = () => no(rq.error);
      });
    }
    async function costAiDraftDo(fn) {
      try { const db = await costAiDb(); return await new Promise((ok, no) => { const tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), rq = fn(st); tx.oncomplete = () => { db.close(); ok(rq && rq.result); }; tx.onerror = () => { db.close(); no(tx.error); }; }); }
      catch (e) { return null; }
    }
    function costAiDraftSave() {
      const v = id => document.getElementById(id).value;
      const d = { at: Date.now(), date: v('costRcDate'), vendor: v('costRcVendor'), total: v('costRcTotal'), memo: v('costRcMemo'), card: v('costRcCard'), acc: v('costRcAccount'),
        photos: costRcPhotos.map(p => ({ id: p.id, dataUrl: p.dataUrl, name: p.name })) };
      return costAiDraftDo(st => st.put(d, 'receipt'));
    }
    function costAiDraftClear() { costAiDraftDo(st => st.delete('receipt')); }
    async function costAiDraftRestore() {
      if (costRcPhotos.length) return;
      const d = await costAiDraftDo(st => st.get('receipt'));
      if (!d || !Array.isArray(d.photos) || !d.photos.length || Date.now() - d.at > COST_AI_DRAFT_MIN * 60000) { if (d) costAiDraftClear(); return; }
      if (costRcPhotos.length) return;
      costRcPhotos = d.photos.slice(0, COST_MAX_PHOTOS);
      costRenderRcPhotos();
      const set = (id, x) => { if (x) document.getElementById(id).value = x; };
      set('costRcDate', d.date); set('costRcVendor', d.vendor); set('costRcTotal', d.total); set('costRcMemo', d.memo);
      if (d.card && [...document.getElementById('costRcCard').options].some(o => o.value === d.card)) document.getElementById('costRcCard').value = d.card;
      else if (d.card) costRcPendingCard = d.card;                // 결제카드 목록을 아직 못 불러왔으면, 불러온 뒤 고름
      if (d.acc && costItems.some(a => a.id === d.acc)) costRcAccPick(d.acc);
      costRcCalc();
      ['costRcDate', 'costRcVendor', 'costRcTotal'].forEach(id => { if (document.getElementById(id).value && id !== 'costRcDate') costAi.touched[id] = true; });
      costAiStatus('none', '화면이 새로 열려서, 적던 영수증 내용을 되살렸어요. 확인하고 저장해 주세요.');
    }

    function costToday() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    function costPickPhoto(kind) {
      if (costRcPhotos.length >= COST_MAX_PHOTOS) {
        showModal('사진 첨부 한도', `영수증 사진은 최대 ${COST_MAX_PHOTOS}장까지 등록할 수 있습니다.`);
        return;
      }
      document.getElementById(kind === 'camera' ? 'costCameraInput' : 'costAlbumInput').click();
    }
    function costAddFiles(files) {
      const remain = COST_MAX_PHOTOS - costRcPhotos.length;
      if (remain <= 0) { showModal('사진 첨부 한도', `최대 ${COST_MAX_PHOTOS}장까지만 등록할 수 있습니다.`); return; }
      const list = Array.from(files).filter(f => /^image\//.test(f.type)).slice(0, remain);
      if (files.length > remain) showModal('알림', `남은 등록 가능 수량(${remain}장)만큼만 추가되었습니다.`);
      list.forEach(file => {
        const reader = new FileReader();
        reader.onload = e => {
          if (costRcPhotos.length >= COST_MAX_PHOTOS) return;
          costRcPhotos.push({ id: 'rp' + Date.now() + Math.random().toString(36).slice(2, 7), dataUrl: e.target.result, name: file.name });
          costRenderRcPhotos();
          costAiQueue(file);                                         // 영수증 자동 읽기 (빈 칸만 채움)
        };
        reader.readAsDataURL(file);
      });
    }
    ['costCameraInput', 'costAlbumInput'].forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener('change', e => { if (e.target.files.length) { costAddFiles(e.target.files); el.value = ''; } });
    });
    // 직원이 손댄 칸은 자동 읽기가 덮어쓰지 않음 (주황 표시도 지움)
    ['costRcDate', 'costRcVendor', 'costRcTotal'].forEach(id => {
      const el = document.getElementById(id);
      ['input', 'change'].forEach(t => el.addEventListener(t, e => { if (e.isTrusted) costAiTouched(id); }));
    });
    function costRenderRcPhotos() {
      document.getElementById('costReceiptPhotoBadge').textContent = `${costRcPhotos.length} / ${COST_MAX_PHOTOS}`;
      const box = document.getElementById('costReceiptPhotoBox');
      document.getElementById('costReceiptPhotoHint').classList.toggle('hidden', costRcPhotos.length > 0);
      if (costRcPhotos.length === 0) { box.classList.add('hidden'); document.getElementById('costReceiptThumbs').innerHTML = ''; return; }
      box.classList.remove('hidden');
      document.getElementById('costReceiptThumbs').innerHTML = costRcPhotos.map((ph, i) => `
        <div class="relative flex-shrink-0">
          <div onclick="openPhotoViewer(${i}, costRcPhotos)" class="cubic-thumb w-16 bg-gray-100 rounded-xl overflow-hidden border border-gray-200/90 shadow-sm cursor-pointer transform active:scale-95 transition-transform">
            <img src="${ph.dataUrl}" alt="영수증 ${i + 1}" class="w-full h-full object-cover">
          </div>
          <button type="button" onclick="costRemoveRcPhoto('${ph.id}', event)" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center text-[12px] shadow active:scale-90 transition-transform"><i class="ph-bold ph-x"></i></button>
          <div class="text-center text-[12px] font-semibold text-gray-500 mt-1">#${i + 1}</div>
        </div>`).join('');
    }
    function costRemoveRcPhoto(id, e) {
      e.stopPropagation();
      costRcPhotos = costRcPhotos.filter(p => p.id !== id);
      costRenderRcPhotos();
    }
    function costRcTotalValue() {
      return Number(document.getElementById('costRcTotal').value.replace(/\D/g, '')) || 0;
    }
    function costRcOnTotal(el) {
      const n = Number(el.value.replace(/\D/g, '')) || 0;
      el.value = n ? n.toLocaleString('ko-KR') : '';
      costRcCalc();
    }
    function costRcCalc() {
      const total = costRcTotalValue();
      const supply = Math.round(total / 1.1);
      document.getElementById('costRcSupply').textContent = costFmt(supply);
      document.getElementById('costRcVat').textContent = costFmt(total - supply);
    }
    // 결제카드 / 비용 계정 선택지 (비용 계정은 예산 업로드 순서 그대로)
    let costRcPendingCard = '';     // 되살린 결제카드 (목록을 불러오기 전이면 잠시 보관)
    function costRcRefreshOptions() {
      const cardSel = document.getElementById('costRcCard');
      const cv = cardSel.value, av = document.getElementById('costRcAccount').value;
      cardSel.innerHTML = `<option value="">결제카드 선택</option>` +
        costCards.map(c => `<option value="${c.id}">${svEsc(c.name)} (•••• ${svEsc(c.last4)})</option>`).join('') +
        `<option value="cash">현금 / 기타</option>`;
      if ([...cardSel.options].some(o => o.value === cv)) cardSel.value = cv;
      if (!cardSel.value && costRcPendingCard && [...cardSel.options].some(o => o.value === costRcPendingCard)) cardSel.value = costRcPendingCard;
      if (costCards.length) costRcPendingCard = '';
      // 계정은 검색 입력 방식 (선택값은 숨은 입력칸 costRcAccount 에 계정 id 로 저장)
      if (av && !costItems.some(a => a.id === av)) costRcAccClear();
    }
    function costRcAccMatches(q) {
      const t = (q || '').trim().toLowerCase().replace(/\s+/g, '');
      return costItems.filter(a => !t || [a.name, a.code, a.deptName, ...a.controls.map(c => COST_CONTROL_LABEL[c])].join('|').toLowerCase().replace(/\s+/g, '').includes(t));
    }
    function costRcAccRender() {
      const box = document.getElementById('costRcAccBox'), inp = document.getElementById('costRcAccountSearch');
      const clr = document.getElementById('costRcAccClear');
      clr.classList.toggle('hidden', !inp.value); clr.classList.toggle('flex', !!inp.value);
      if (costItems.length === 0) { box.innerHTML = `<div class="px-3 py-3 text-xs text-gray-400">업로드된 계정이 없습니다. (설정 › 예산 업로드)</div>`; box.classList.remove('hidden'); return; }
      const list = costRcAccMatches(inp.value);
      const multiDept = new Set(costItems.map(a => a.deptCode)).size > 1;
      const q = inp.value.trim();
      const hl = t => { const e = svEsc(t); if (!q) return e; const i = t.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? e : svEsc(t.slice(0, i)) + '<strong class="text-[#007AFF]">' + svEsc(t.slice(i, i + q.length)) + '</strong>' + svEsc(t.slice(i + q.length)); };
      box.innerHTML = list.length === 0
        ? `<div class="px-3 py-3 text-xs text-gray-400">'${svEsc(q)}'에 해당하는 계정이 없습니다.</div>`
        : list.slice(0, 40).map(a => `<div onmousedown="event.preventDefault();costRcAccPick('${a.id}')" class="px-3 py-2.5 active:bg-blue-50 cursor-pointer"><div class="text-[14px] font-semibold text-gray-900 truncate">${hl(a.name)}</div><div class="text-[12px] text-gray-500 font-mono truncate">${svEsc(a.code || '-')}${multiDept && a.deptName ? ' · ' + svEsc(a.deptName) : ''} · ${COST_CONTROL_LABEL[a.control]}</div></div>`).join('');
      box.classList.remove('hidden');
    }
    function costRcAccHide() { const b = document.getElementById('costRcAccBox'); if (b) b.classList.add('hidden'); }
    function costRcAccPick(id) {
      const a = costItems.find(x => x.id === id); if (!a) return;
      document.getElementById('costRcAccount').value = id;
      document.getElementById('costRcAccountSearch').value = a.name;
      costRcAccHide();
      const clr = document.getElementById('costRcAccClear'); clr.classList.remove('hidden'); clr.classList.add('flex');
    }
    function costRcAccInput(v) {
      document.getElementById('costRcAccount').value = '';
      const exact = costItems.filter(a => a.name === (v || '').trim());
      if (exact.length === 1) document.getElementById('costRcAccount').value = exact[0].id;   // 이름이 정확히 일치하면 자동 선택
      costRcAccRender();
    }
    function costRcAccKey(e) {
      if (e.key === 'Enter') { e.preventDefault(); const list = costRcAccMatches(e.target.value); if (list.length) costRcAccPick(list[0].id); }
      else if (e.key === 'Escape') costRcAccHide();
    }
    function costRcAccClear() {
      document.getElementById('costRcAccount').value = '';
      document.getElementById('costRcAccountSearch').value = '';
      const clr = document.getElementById('costRcAccClear'); clr.classList.add('hidden'); clr.classList.remove('flex');
      costRcAccHide();
    }
    function costRcReset(withConfirmToast) {
      costRcPhotos = [];
      costRenderRcPhotos();
      document.getElementById('costRcDate').value = costToday();
      ['costRcVendor', 'costRcTotal', 'costRcMemo'].forEach(id => { document.getElementById(id).value = ''; });
      document.getElementById('costRcCard').value = '';
      costRcAccClear();
      costRcCalc();
      costAiReset();
      if (withConfirmToast) showToastNotification('초기화', '입력한 내용이 초기화되었습니다.', 'info');
    }
    function costRcInit() {
      costRcRefreshOptions();
      if (!document.getElementById('costRcDate').value) document.getElementById('costRcDate').value = costToday();
      costRcCalc();
      costAiDraftRestore().catch(() => {});
      costAiPreload();
    }
    async function costRcSave() {
      const date = document.getElementById('costRcDate').value;
      const vendor = document.getElementById('costRcVendor').value.trim();
      const total = costRcTotalValue();
      const cardId = document.getElementById('costRcCard').value;
      const accId = document.getElementById('costRcAccount').value;
      const memo = document.getElementById('costRcMemo').value.trim();
      if (costRcPhotos.length === 0) { showIosAutoToast('영수증 사진을 1장 이상 등록해주세요.'); return; }
      if (!date) { showIosAutoToast('거래일자를 선택해주세요.'); return; }
      if (!vendor) { showIosAutoToast('거래처명을 입력해주세요.'); return; }
      if (total <= 0) { showIosAutoToast('합계금액을 입력해주세요.'); return; }
      if (!cardId) { showIosAutoToast('결제카드를 선택해주세요.'); return; }
      if (!accId) { showIosAutoToast(costItems.length === 0 ? '비용 계정이 없습니다. 설정에서 예산을 업로드해주세요.' : document.getElementById('costRcAccountSearch').value.trim() ? '추천 목록에서 비용 계정을 선택해주세요.' : '비용 계정을 선택해주세요.'); return; }
      const card = costCards.find(c => c.id === cardId);
      const acc = costItems.find(a => a.id === accId);
      const rec = {
        id: incidentNewId(), date, vendor, total, memo, taxFree: false, excluded: false, cardId,
        cardLabel: card ? `${card.name} (•••• ${card.last4})` : '현금 / 기타',
        accountName: acc ? acc.name : '', photos: [], createdAt: new Date().toISOString()
      };
      // 사진은 Storage(expense-receipts)에 압축 업로드 후, 링크를 테이블에 함께 저장합니다.
      showBusy('영수증 저장 중...');
      const uploaded = [];
      const res = await dbRun('영수증 저장', async () => {
        try {
          rec.photos = await incidentUploadPhotos(rec.id, costRcPhotos, uploaded, COST_RECEIPT_BUCKET);
          const { error } = await supabaseClient.from(COST_RECEIPT_TABLE).insert(costReceiptRecToRow(rec));
          if (error) throw error;
        } catch (e) { await incidentRemoveFiles(uploaded, COST_RECEIPT_BUCKET); throw e; }
      });
      hideBusy();
      if (!res.ok) return;
      await costSignPhotos([rec]);
      costReceipts.unshift(rec);
      costAiLogSave(rec);
      costRcReset(false);
      showToastNotification('저장 완료', "비용 정산 목록에 저장되었습니다.", 'success');
    }
    // ===== 영수증 Supabase 연동 (expense_receipts 테이블 + expense-receipts 버킷) =====
    const COST_RECEIPT_TABLE = 'expense_receipts';
    const COST_RECEIPT_BUCKET = 'expense-receipts';
    let costReceiptsState = { status: 'idle', message: '' };
    let costTrash = [];                // 삭제한 내역 (7일 동안 되돌리기 가능 · 지나면 Supabase 예약 작업이 영구 삭제)
    const COST_TRASH_DAYS = 7;
    function costReceiptRowToRec(r) {
      return { id: r.id, date: r.receipt_date, vendor: r.vendor, total: Number(r.total) || 0, memo: r.memo || '', taxFree: !!r.tax_free, excluded: !!r.excluded,
        budgetOff: !!r.budget_off, deletedAt: r.deleted_at || null, deletedBy: r.deleted_by || '',
        cardId: r.card_id || 'cash', cardLabel: r.card_label || '현금 / 기타', accountName: r.account_name || '', createdAt: r.created_at,
        photos: (Array.isArray(r.photos) ? r.photos : []).map(ph => ({ id: ph.path, path: ph.path, thumbPath: ph.thumb_path, dataUrl: ph.url, thumb: ph.thumb_url || ph.url, name: ph.name || '' })) };
    }
    function costReceiptRecToRow(r) {
      return { id: r.id, receipt_date: r.date, vendor: r.vendor, total: r.total, memo: r.memo || null, tax_free: !!r.taxFree, excluded: !!r.excluded, budget_off: !!r.budgetOff,
        card_id: r.cardId || null, card_label: r.cardLabel || null, account_name: r.accountName || null,
        photos: r.photos.map(ph => ({ path: ph.path, thumb_path: ph.thumbPath, url: ph.dataUrl, thumb_url: ph.thumb, name: ph.name || '' })) };
    }
    // ===== 영수증 사진 : 기한 있는 링크 =====
    // 저장소(expense-receipts)를 비공개로 바꿔도 사진이 보이도록, 화면에는 저장된 공개 주소 대신 로그인 상태로 만든 '기한 있는 링크'를 씁니다.
    // 링크를 못 만들면(옛 공개 저장소 · 통신 오류) 저장된 주소를 그대로 씁니다. DB 에는 지금처럼 경로(path)와 주소를 저장합니다.
    const COST_SIGN_SEC = 6 * 3600;                // 화면용 링크 유효 시간 (6시간 · 30분 남으면 새로 만듦)
    const COST_SIGN_XLSX_SEC = 7 * 86400;          // 사진 링크 방식 엑셀용 (7일)
    const costSigned = new Map();                  // 경로 → { url, until }
    async function costSignPaths(paths, sec) {
      const out = new Map(), uniq = [...new Set(paths.filter(Boolean))];
      if (!supabaseClient || !uniq.length) return out;
      for (let i = 0; i < uniq.length; i += 200) {
        try {
          const { data, error } = await supabaseClient.storage.from(COST_RECEIPT_BUCKET).createSignedUrls(uniq.slice(i, i + 200), sec);
          if (error) throw error;
          (data || []).forEach(x => { const u = x && (x.signedUrl || x.signedURL); if (u && !x.error && x.path) out.set(x.path, u); });
        } catch (e) { console.warn('[비용관리] 영수증 사진 링크 만들기 실패 (저장된 주소 사용)', e); break; }
      }
      return out;
    }
    async function costSignPhotos(recs) {
      const now = Date.now(), need = [];
      (recs || []).forEach(r => (r.photos || []).forEach(ph => [ph.path, ph.thumbPath].forEach(p => {
        if (!p) return;
        const s = costSigned.get(p);
        if (!s || s.until - now < 30 * 60000) need.push(p);
      })));
      if (need.length) {
        const got = await costSignPaths(need, COST_SIGN_SEC), until = now + COST_SIGN_SEC * 1000;
        got.forEach((url, p) => costSigned.set(p, { url, until }));
      }
      (recs || []).forEach(r => (r.photos || []).forEach(ph => {
        const a = ph.path && costSigned.get(ph.path), b = ph.thumbPath && costSigned.get(ph.thumbPath);
        if (a) ph.dataUrl = a.url;
        if (b) ph.thumb = b.url; else if (a) ph.thumb = a.url;
      }));
    }
    // 목록의 사진을 누르면 : 링크 기한을 확인하고 크게 보기
    async function costOpenReceiptPhoto(id, i) {
      const r = costReceipts.find(x => x.id === id) || costTrash.find(x => x.id === id);
      if (!r) return;
      await costSignPhotos([r]);
      openPhotoViewer(i, r.photos);
    }
    async function costReceiptsLoad() {
      costReceiptsState = { status: 'loading', message: '' };
      if (!supabaseClient) { costReceipts = []; costReceiptsState = { status: 'error', message: 'Supabase가 설정되지 않았습니다.' }; return false; }
      try {
        costPurgeTrash();                                                   // 7일 지난 삭제 건 정리 (기다리지 않음)
        const { data, error } = await supabaseClient.from(COST_RECEIPT_TABLE).select('*').order('receipt_date', { ascending: false }).order('created_at', { ascending: false }).limit(5000);
        if (error) throw error;
        const all = (data || []).map(costReceiptRowToRec), lim = Date.now() - COST_TRASH_DAYS * 86400000;
        costReceipts = all.filter(r => !r.deletedAt);
        costTrash = all.filter(r => r.deletedAt && new Date(r.deletedAt).getTime() > lim).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
        await costSignPhotos([...costReceipts, ...costTrash]);            // 사진은 기한 있는 링크로 (실패하면 저장된 주소)
        costReceiptsState = { status: 'ok', message: '' };
        return true;
      } catch (e) {
        console.error('영수증 불러오기 오류:', e);
        costReceipts = []; costTrash = [];
        costReceiptsState = { status: 'error', message: dbErrorMessage(e) };
        return false;
      }
    }
    async function costReceiptPatch(id, patch) {
      const res = await dbRun('저장', async () => {
        const { error } = await supabaseClient.from(COST_RECEIPT_TABLE).update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
        if (error) throw error;
      });
      return res.ok;
    }
    function costRcAmounts(r) {
      if (r.taxFree) return { supply: r.total, vat: 0 };
      const supply = Math.round(r.total / 1.1);
      return { supply, vat: r.total - supply };
    }
    function costRenderList() {
      const body = document.getElementById('costListBody');
      const sorted = costReceipts.map((r, i) => ({ r, i })).sort((a, b) => b.r.date.localeCompare(a.r.date) || a.i - b.i).map(x => x.r);
      const counted = sorted.filter(r => !r.excluded);
      document.getElementById('costListCount').textContent = `총 ${sorted.length}건`;
      const _tc = document.getElementById('costTrashChip');
      if (_tc) { _tc.classList.toggle('hidden', !costTrash.length); _tc.textContent = `삭제 내역 ${costTrash.length}`; }
      document.getElementById('costListTotal').textContent = `합계 ${costFmt(counted.reduce((t, r) => t + r.total, 0))}원`;
      if (sorted.length === 0) {
        body.innerHTML = `<div class="bg-white rounded-[22px] border border-gray-200/80 ios-card-shadow p-10 text-center text-gray-400"><i class="ph-bold ph-folder-open text-4xl mb-2 text-gray-300 block"></i>${
          costReceiptsState.status === 'loading' ? '<span class="text-sm font-semibold">불러오는 중...</span>'
          : costReceiptsState.status === 'error' ? `<span class="text-sm font-semibold text-red-500">정산 내역을 불러오지 못했습니다.</span><p class="text-xs mt-1 break-all">${svEsc(costReceiptsState.message)}</p><button type="button" onclick="costReloadReceipts()" class="ios-btn-tap mt-3 px-4 py-2 bg-[#007AFF] text-white font-semibold rounded-xl text-xs">다시 시도</button>`
          : `<span class="text-sm font-semibold">저장된 정산 내역이 없습니다.</span><p class="text-xs mt-1">'영수증 업로드'에서 저장하면 이곳에 표시됩니다.</p>`}</div>`;
        return;
      }
      const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
      let last = null;
      body.innerHTML = sorted.map(r => {
        let head = '';
        if (r.date !== last) {
          last = r.date;
          const [y, m, d] = r.date.split('-').map(Number);
          head = `<div class="flex items-center space-x-1.5 px-1 pt-1"><i class="ph-bold ph-calendar-blank text-[#AF52DE] text-sm"></i><span class="text-[14px] font-bold text-gray-900 font-mono">${String(y).slice(2)}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')} (${WEEK[new Date(y, m - 1, d).getDay()]})</span></div>`;
        }
        const { supply, vat } = costRcAmounts(r);
        const thumbs = r.photos.map((ph, i) => `<div onclick="costOpenReceiptPhoto('${r.id}', ${i})" class="cubic-thumb w-12 flex-shrink-0 bg-gray-100 rounded-lg overflow-hidden border border-gray-200/90 cursor-pointer ios-card-tap"><img src="${ph.thumb || ph.dataUrl}" loading="lazy" alt="영수증 ${i + 1}" class="w-full h-full object-cover"></div>`).join('');
        return head + `
          <div class="bg-white rounded-[22px] border ${r.excluded ? 'border-gray-300 border-dashed' : 'border-gray-200/80'} ios-card-shadow p-4 ${r.excluded ? 'opacity-70' : ''}">
            <div class="flex items-start gap-3">
              <div class="flex space-x-1.5 flex-shrink-0" title="사진을 누르면 영수증을 확인할 수 있습니다">${thumbs}</div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[15px] font-bold text-gray-900 truncate">${svEsc(r.vendor)}</span>
                  <span class="text-[15px] font-bold font-mono ${r.excluded ? 'text-gray-400 line-through' : 'text-[#007AFF]'} whitespace-nowrap">${costFmt(r.total)}원</span>
                </div>
                <div class="text-[12px] text-gray-500 font-mono mt-0.5">${svEsc(r.date)}</div>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span class="text-[12px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">${svEsc(r.accountName)}</span>
                  <span class="text-[12px] font-semibold text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">${svEsc(r.cardLabel)}</span>
                  ${r.taxFree ? '<span class="text-[12px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">면세</span>' : ''}
                  ${r.excluded ? '<span class="text-[12px] font-bold text-red-700 bg-red-50 px-1.5 py-0.5 rounded">처리제외</span>' : ''}
                  ${r.budgetOff ? '<span class="text-[12px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded" title="사용 현황 예산 사용금액에 반영하지 않습니다">예산 미적용</span>' : ''}
                  ${typeof pmReceiptChip === 'function' ? pmReceiptChip(r.id) : ''}
                </div>
                <div class="text-[12px] text-gray-500 font-mono mt-1.5">공급가액 ${costFmt(supply)} · 부가세 ${costFmt(vat)}</div>
                ${r.memo ? `<div class="text-[12px] text-gray-600 mt-1 break-all"><strong class="text-gray-500 font-semibold">비고:</strong> ${svEsc(r.memo)}</div>` : ''}
              </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 mt-3 border-t border-gray-100">
              <button type="button" onclick="costToggleExclude('${r.id}')" class="ios-btn-tap py-2 ${r.excluded ? 'bg-gray-700 text-white' : 'bg-gray-100 text-gray-800'} font-semibold rounded-xl text-xs flex items-center justify-center space-x-1"><i class="ph-bold ph-prohibit text-sm"></i><span>${r.excluded ? '처리제외 해제' : '처리제외'}</span></button>
              <button type="button" onclick="costToggleTaxFree('${r.id}')" class="ios-btn-tap py-2 ${r.taxFree ? 'bg-[#34C759] text-white' : 'bg-gray-100 text-gray-800'} font-semibold rounded-xl text-xs flex items-center justify-center space-x-1"><i class="ph-bold ph-receipt text-sm"></i><span>${r.taxFree ? '면세 해제' : '면세적용'}</span></button>
              <button type="button" onclick="openCostRcEdit('${r.id}')" class="ios-btn-tap py-2 bg-gray-100 text-gray-800 font-semibold rounded-xl text-xs flex items-center justify-center space-x-1"><i class="ph-bold ph-pencil-simple text-amber-600 text-sm"></i><span>내용수정</span></button>
              <button type="button" onclick="costDeleteReceipt('${r.id}')" class="ios-btn-tap py-2 bg-red-50 text-[#FF3B30] font-semibold rounded-xl text-xs flex items-center justify-center space-x-1"><i class="ph-bold ph-trash text-sm"></i><span>삭제</span></button>
            </div>
          </div>`;
      }).join('');
    }
    function costReloadReceipts() {
      costReceiptsState = { status: 'loading', message: '' };
      costRenderList();
      return costReceiptsLoad().then(() => { costRenderList(); costRenderHome(); });
    }
    // 비용관리 진입 시 예산·카드·표시 설정·영수증을 Supabase에서 함께 불러옵니다.
    async function costReloadAll() {
      costReceiptsState = { status: 'loading', message: '' };
      costRenderList();
      const [okB] = await Promise.all([costBudgetLoad(), costReceiptsLoad(), typeof pmLoadAll === 'function' ? pmLoadAll() : null]);   // 물품 구매 기록 (정산 카드의 '구매 기록' 칩)
      costRenderHome(); costRenderList();
      costRcRefreshOptions();     // 영수증 탭을 먼저 열었으면 결제카드 목록이 비어 있음 → 카드를 불러온 뒤 다시 채움 (고른 값은 그대로)
      if (!okB) showToastNotification('예산 불러오기 실패', costBudgetState.message, 'warning');
    }
    async function costToggleExclude(id) {
      const r = costReceipts.find(x => x.id === id);
      if (!r) return;
      if (!(await costReceiptPatch(id, { excluded: !r.excluded }))) return;
      r.excluded = !r.excluded;
      costRenderList();
      showToastNotification(r.excluded ? '처리제외' : '처리제외 해제', r.excluded ? `${r.accountName} 계정 사용금액에서 제외됩니다.` : `${r.accountName} 계정 사용금액에 다시 반영됩니다.`, 'info');
    }
    async function costToggleTaxFree(id) {
      const r = costReceipts.find(x => x.id === id);
      if (!r) return;
      if (!(await costReceiptPatch(id, { tax_free: !r.taxFree }))) return;
      r.taxFree = !r.taxFree;
      costRenderList();
      showToastNotification(r.taxFree ? '면세 적용' : '면세 해제', r.taxFree ? '부가세 0원, 공급가액은 합계금액으로 처리되었습니다.' : '부가세가 다시 자동 계산됩니다.', 'info');
    }
    function costDeleteReceipt(id) {
      const r = costReceipts.find(x => x.id === id);
      if (!r) return;
      showConfirmModal(async () => {
        if (await costSoftDelete([id])) showToastNotification('삭제 완료', `사용 현황 예산에서도 바로 빠졌어요. ${COST_TRASH_DAYS}일 동안 '삭제 내역'에서 되돌릴 수 있어요.`, 'success');
      }, '정산 내역 삭제', `<strong>${svEsc(r.vendor)}</strong> (${costFmt(r.total)}원) 내역을 삭제하시겠습니까?<br><span style="color:#8E8E93;font-size:12px">${COST_TRASH_DAYS}일 동안 '삭제 내역'에서 되돌릴 수 있고, 그 뒤 영구 삭제됩니다.</span>`);
    }

    // ---------- 삭제(7일 보관) · 되돌리기 · 예산 미적용 ----------
    const costWho = () => { try { return (typeof isState !== 'undefined' && isState.me) || '사무실'; } catch (e) { return '사무실'; } };
    async function costPatchMany(ids, patch, label) {
      const res = await dbRun(label, async () => {
        for (let i = 0; i < ids.length; i += 200) {
          const { error } = await supabaseClient.from(COST_RECEIPT_TABLE).update({ ...patch, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 200));
          if (error) throw error;
        }
      });
      return res.ok;
    }
    function costAfterChange() { costRenderList(); costRenderHome(); if (costDel.open) costDelRender(); }
    async function costSoftDelete(ids) {                                     // 모든 삭제(개별 · 기간 일괄)는 휴지통으로 · 7일 뒤 영구 삭제
      if (!ids.length) return false;
      const now = new Date().toISOString(), who = costWho();
      showBusy('삭제 중...');
      const ok = await costPatchMany(ids, { deleted_at: now, deleted_by: who }, '삭제');
      hideBusy();
      if (!ok) return false;
      const set = new Set(ids);
      const moved = costReceipts.filter(r => set.has(r.id)).map(r => ({ ...r, deletedAt: now, deletedBy: who }));
      costReceipts = costReceipts.filter(r => !set.has(r.id));
      costTrash = [...moved, ...costTrash];
      costAfterChange();
      return true;
    }
    async function costRestore(ids) {
      if (!ids.length) return;
      showBusy('되돌리는 중...');
      const ok = await costPatchMany(ids, { deleted_at: null, deleted_by: null }, '삭제 취소');
      hideBusy();
      if (!ok) return;
      const set = new Set(ids);
      const back = costTrash.filter(r => set.has(r.id)).map(r => ({ ...r, deletedAt: null, deletedBy: '' }));
      costTrash = costTrash.filter(r => !set.has(r.id));
      costReceipts = [...back, ...costReceipts];
      costAfterChange();
      showToastNotification('삭제 취소', `${back.length}건을 되돌렸어요. 목록과 사용 현황 예산에 다시 반영됩니다.`, 'success');
    }
    // 7일 지난 삭제 건 : Supabase 예약 작업(매시간)과 같은 함수로 지우고, 남은 영수증 사진 파일도 정리
    let costPurging = false;
    async function costPurgeTrash() {
      if (costPurging || !supabaseClient) return; costPurging = true;
      try {
        await supabaseClient.rpc('purge_expense_receipts');
        const { data } = await supabaseClient.from('expense_photo_purge').select('path').limit(500);
        const paths = (data || []).map(x => x.path).filter(Boolean);
        if (paths.length) {
          await incidentRemoveFiles(paths, COST_RECEIPT_BUCKET);
          for (let i = 0; i < paths.length; i += 100) await supabaseClient.from('expense_photo_purge').delete().in('path', paths.slice(i, i + 100));
        }
      } catch (e) { console.warn('[비용관리] 삭제 내역 정리 실패', e); }
      finally { costPurging = false; }
    }
    // 팝업 : 삭제 / 제외(예산 미적용) / 삭제 내역
    const costDel = { open: false, mode: 'del', y: new Date().getFullYear(), m: new Date().getMonth() + 1, a: null, b: null };
    function openCostDelModal(mode) {
      const dates = costReceipts.map(r => r.date).sort(), last = dates[dates.length - 1];
      if (last) { costDel.y = +last.slice(0, 4); costDel.m = +last.slice(5, 7); }
      costDel.a = costDel.b = null; costDel.open = true;
      costDelMode(mode || 'del');
      const m = document.getElementById('costDelModal');
      m.classList.remove('pointer-events-none', 'opacity-0'); m.classList.add('opacity-100');
      const b = document.getElementById('costDelModalBox'); b.classList.remove('scale-95'); b.classList.add('scale-100');
    }
    function closeCostDelModal() {
      costDel.open = false;
      const m = document.getElementById('costDelModal'); if (!m) return;
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
      const b = document.getElementById('costDelModalBox'); b.classList.remove('scale-100'); b.classList.add('scale-95');
    }
    function costDelMode(mode) {
      costDel.mode = ['del', 'off', 'trash'].includes(mode) ? mode : 'del';
      document.querySelectorAll('#costDelTabs [data-cdel]').forEach(b => b.classList.toggle('active', b.dataset.cdel === costDel.mode));
      costDelRender();
    }
    function costDelMonth(o) {
      costDel.m += o;
      if (costDel.m > 12) { costDel.m = 1; costDel.y++; } else if (costDel.m < 1) { costDel.m = 12; costDel.y--; }
      costDelRender();
    }
    function costDelPick(k) {                                                // 시작일 → 종료일 (다시 누르면 새로 시작)
      if (!costDel.a || costDel.b) { costDel.a = k; costDel.b = null; }
      else if (k < costDel.a) { costDel.b = costDel.a; costDel.a = k; }
      else costDel.b = k;
      costDelRender();
    }
    const costDelRange = () => costDel.a ? [costDel.a, costDel.b || costDel.a] : null;
    const costDelInRange = () => { const r = costDelRange(); return r ? costReceipts.filter(x => x.date >= r[0] && x.date <= r[1]) : []; };
    function costDelRender() {
      if (!costDel.open) return;
      const trash = costDel.mode === 'trash';
      document.getElementById('costDelTrashTab').textContent = costTrash.length ? `삭제 내역 ${costTrash.length}` : '삭제 내역';
      document.getElementById('costDelCalPane').classList.toggle('hidden', trash);
      document.getElementById('costDelTrashPane').classList.toggle('hidden', !trash);
      if (trash) { costDelRenderTrash(); return; }
      const y = costDel.y, mo = costDel.m, ym = `${y}-${String(mo).padStart(2, '0')}`;
      document.getElementById('costDelMonthLabel').textContent = `${y}. ${String(mo).padStart(2, '0')}`;
      const active = new Set(costReceipts.map(r => r.date)), rg = costDelRange();
      const first = new Date(y, mo - 1, 1).getDay(), days = new Date(y, mo, 0).getDate();
      let h = '';
      for (let i = 0; i < first; i++) h += '<div class="w-9 h-9"></div>';
      for (let d = 1; d <= days; d++) {
        const k = `${ym}-${String(d).padStart(2, '0')}`, has = active.has(k);
        const edge = rg && (k === rg[0] || k === rg[1]), inR = rg && k > rg[0] && k < rg[1];
        h += `<button type="button" onclick="costDelPick('${k}')" class="calendar-day-btn ${has ? 'has-data' : ''} ${edge ? 'active-selected' : ''}" style="${inR ? 'background:rgba(0,122,255,.14);color:#0062CC;' : ''}${!has && !edge && !inR ? 'color:#C7C7CC;' : ''}">${d}</button>`;
      }
      document.getElementById('costDelCalendar').innerHTML = h;
      const list = costDelInRange(), sum = list.reduce((t, r) => t + r.total, 0);
      const md = k => `${+k.slice(5, 7)}/${+k.slice(8, 10)}`;
      const offN = list.filter(r => r.budgetOff).length, onN = list.length - offN;
      document.getElementById('costDelSummary').innerHTML = !rg ? (costDel.mode === 'del' ? '삭제할 기간을 선택하세요.' : '예산에서 뺄 기간을 선택하세요.')
        : `<b class="text-gray-900">${md(rg[0])}${rg[1] !== rg[0] ? ' ~ ' + md(rg[1]) : ''}</b>${costDel.b ? '' : ' <span class="text-gray-400">(종료일을 누르세요)</span>'} · <b class="text-gray-900">${list.length}건</b> · ${costFmt(sum)}원${costDel.mode === 'off' && list.length ? `<br><span class="text-[12px]">예산 적용 ${onN}건 · 예산 미적용 ${offN}건</span>` : ''}`;
      const btn = (cls, on, label, fn, dis) => `<button type="button" ${dis ? 'disabled' : `onclick="${fn}"`} class="ios-btn-tap w-full py-2.5 ${dis ? 'bg-gray-200 text-gray-400' : cls} font-semibold rounded-xl text-[14px] flex items-center justify-center space-x-1.5"><i class="ph-bold ${on} text-base"></i><span>${label}</span></button>`;
      document.getElementById('costDelActions').innerHTML = costDel.mode === 'del'
        ? btn('bg-[#FF3B30] active:bg-[#D70015] text-white shadow-sm shadow-red-500/25', 'ph-trash', `선택 기간 삭제${list.length ? ` (${list.length}건)` : ''}`, 'costDelRun()', !list.length)
          + `<p class="text-[12px] text-gray-400 text-center leading-relaxed">삭제하면 목록과 사용 현황 예산에서 바로 빠져요.<br>${COST_TRASH_DAYS}일 동안 '삭제 내역'에서 되돌릴 수 있고, 그 뒤 영구 삭제됩니다.</p>`
        : btn('bg-[#AF52DE] active:bg-[#8E3FB8] text-white shadow-sm shadow-purple-500/25', 'ph-prohibit', `예산 미적용${onN ? ` (${onN}건)` : ''}`, "costOffRun(true)", !onN)
          + btn('bg-gray-100 active:bg-gray-200 text-gray-700', 'ph-arrow-counter-clockwise', `예산 다시 적용${offN ? ` (${offN}건)` : ''}`, "costOffRun(false)", !offN)
          + `<p class="text-[12px] text-gray-400 text-center leading-relaxed">내용은 그대로 두고 사용 현황 예산 사용금액에만 반영하지 않아요.<br>예산을 다시 업로드할 때(이미 사용된 금액이 포함된 실적) 2배로 잡히는 것을 막을 때 쓰세요.</p>`;
    }
    function costDelRun() {
      const list = costDelInRange(), rg = costDelRange(); if (!list.length) return;
      const md = k => `${+k.slice(0, 4)}.${+k.slice(5, 7)}.${+k.slice(8, 10)}`;
      showConfirmModal(async () => {
        if (await costSoftDelete(list.map(r => r.id))) { costDel.a = costDel.b = null; costDelRender(); showToastNotification('삭제 완료', `${list.length}건을 삭제했어요. ${COST_TRASH_DAYS}일 동안 '삭제 내역'에서 되돌릴 수 있어요.`, 'success'); }
      }, '기간 삭제', `<b>${md(rg[0])}${rg[1] !== rg[0] ? ' ~ ' + md(rg[1]) : ''}</b><br>정산 내역 <b style="color:#FF3B30">${list.length}건</b> (${costFmt(list.reduce((t, r) => t + r.total, 0))}원)을 삭제할까요?<br><span style="color:#8E8E93;font-size:12px">홈화면 예산에서도 바로 빠지고, ${COST_TRASH_DAYS}일 뒤 영구 삭제됩니다.</span>`);
    }
    function costOffRun(off) {
      const list = costDelInRange().filter(r => r.budgetOff !== off), rg = costDelRange(); if (!list.length) return;
      const md = k => `${+k.slice(5, 7)}/${+k.slice(8, 10)}`;
      showConfirmModal(async () => {
        showBusy('저장 중...');
        const ok = await costPatchMany(list.map(r => r.id), { budget_off: off }, off ? '예산 미적용' : '예산 다시 적용');
        hideBusy();
        if (!ok) return;
        const set = new Set(list.map(r => r.id));
        costReceipts.forEach(r => { if (set.has(r.id)) r.budgetOff = off; });
        costAfterChange();
        showToastNotification(off ? '예산 미적용' : '예산 다시 적용', `${list.length}건 · 사용 현황 예산 사용금액에 ${off ? '반영하지 않아요' : '다시 반영해요'}.`, 'success');
      }, off ? '예산 미적용' : '예산 다시 적용', `<b>${md(rg[0])}${rg[1] !== rg[0] ? ' ~ ' + md(rg[1]) : ''}</b> 정산 내역 <b>${list.length}건</b> (${costFmt(list.reduce((t, r) => t + r.total, 0))}원)을<br>${off ? '홈화면 예산 사용금액에서 <b>빼고</b> 내용은 그대로 둘까요?' : '홈화면 예산 사용금액에 <b>다시 반영</b>할까요?'}`);
    }
    function costDelRenderTrash() {
      const box = document.getElementById('costDelTrashPane');
      if (!costTrash.length) { box.innerHTML = `<div class="py-10 text-center text-[13px] text-gray-400"><i class="ph-bold ph-trash text-3xl text-gray-300 block mb-2"></i>삭제한 내역이 없어요.<p class="text-[12px] mt-1">삭제한 내역은 ${COST_TRASH_DAYS}일 동안 여기서 되돌릴 수 있어요.</p></div>`; return; }
      const left = r => { const ms = new Date(r.deletedAt).getTime() + COST_TRASH_DAYS * 86400000 - Date.now(); const d = Math.floor(ms / 86400000), hr = Math.max(0, Math.floor(ms % 86400000 / 3600000)); return d >= 1 ? `${d}일 ${hr}시간 뒤 영구삭제` : `${hr}시간 뒤 영구삭제`; };
      box.innerHTML = `
        <div class="flex items-center justify-between mb-2"><span class="text-[13px] font-bold text-gray-700">${costTrash.length}건 · ${costFmt(costTrash.reduce((t, r) => t + r.total, 0))}원</span>
          <button type="button" onclick="costRestore(costTrash.map(r => r.id))" class="ios-btn-tap text-[12px] font-bold text-[#007AFF] bg-blue-50 px-2.5 py-1.5 rounded-lg">전체 삭제 취소</button></div>
        <div class="space-y-1.5">${costTrash.map(r => `
          <div class="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-50 border border-gray-100">
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2"><span class="text-[13px] font-bold text-gray-900 truncate">${svEsc(r.vendor)}</span><span class="text-[13px] font-bold font-mono text-gray-700 whitespace-nowrap">${costFmt(r.total)}원</span></div>
              <div class="text-[12px] text-gray-500 truncate font-mono">${svEsc(r.date)} · ${svEsc(r.accountName)}</div>
              <div class="text-[12px] text-[#FF3B30] truncate">${left(r)}${r.deletedBy ? ` · ${svEsc(r.deletedBy)} 삭제` : ''}</div>
            </div>
            <button type="button" onclick="costRestore(['${r.id}'])" class="ios-btn-tap flex-none text-[12px] font-bold text-gray-800 bg-white border border-gray-200 px-2.5 py-1.5 rounded-lg">삭제 취소</button>
          </div>`).join('')}</div>`;
    }

    // ---------- 내용수정 ----------
    let costEditingRcId = null;
    function openCostRcEdit(id) {
      const r = costReceipts.find(x => x.id === id);
      if (!r) return;
      costEditingRcId = id;
      document.getElementById('costEdDate').value = r.date;
      document.getElementById('costEdVendor').value = r.vendor;
      document.getElementById('costEdTotal').value = r.total.toLocaleString('ko-KR');
      document.getElementById('costEdMemo').value = r.memo || '';
      const cardSel = document.getElementById('costEdCard'), accSel = document.getElementById('costEdAccount');
      const cardKnown = r.cardId === 'cash' || costCards.some(c => c.id === r.cardId);
      cardSel.innerHTML = costCards.map(c => `<option value="${c.id}">${svEsc(c.name)} (•••• ${svEsc(c.last4)})</option>`).join('') +
        `<option value="cash">현금 / 기타</option>` + (cardKnown ? '' : `<option value="__keep__">${svEsc(r.cardLabel)}</option>`);
      cardSel.value = cardKnown ? r.cardId : '__keep__';
      const accKnown = costItems.some(a => a.name === r.accountName);
      accSel.innerHTML = costItems.map((a, i) => `<option value="${a.id}">${i + 1}. ${svEsc(a.name)} [${COST_CONTROL_LABEL[a.control]}]</option>`).join('') +
        (accKnown ? '' : `<option value="__keep__">${svEsc(r.accountName)} (현재 목록에 없음)</option>`);
      accSel.value = accKnown ? costItems.find(a => a.name === r.accountName).id : '__keep__';
      costEdCalc();
      const m = document.getElementById('costRcEditModal');
      m.classList.remove('pointer-events-none', 'opacity-0'); m.classList.add('opacity-100');
      const b = document.getElementById('costRcEditModalBox'); b.classList.remove('scale-95'); b.classList.add('scale-100');
    }
    function closeCostRcEdit() {
      const m = document.getElementById('costRcEditModal');
      if (!m) return;
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
      const b = document.getElementById('costRcEditModalBox'); b.classList.remove('scale-100'); b.classList.add('scale-95');
      costEditingRcId = null;
    }
    function costEdOnTotal(el) {
      const n = Number(el.value.replace(/\D/g, '')) || 0;
      el.value = n ? n.toLocaleString('ko-KR') : '';
      costEdCalc();
    }
    function costEdCalc() {
      const r = costReceipts.find(x => x.id === costEditingRcId);
      const total = Number(document.getElementById('costEdTotal').value.replace(/\D/g, '')) || 0;
      const a = costRcAmounts({ total, taxFree: r ? r.taxFree : false });
      document.getElementById('costEdSupply').textContent = costFmt(a.supply);
      document.getElementById('costEdVat').textContent = costFmt(a.vat);
    }
    async function costSaveRcEdit() {
      const r = costReceipts.find(x => x.id === costEditingRcId);
      if (!r) return;
      const date = document.getElementById('costEdDate').value;
      const vendor = document.getElementById('costEdVendor').value.trim();
      const total = Number(document.getElementById('costEdTotal').value.replace(/\D/g, '')) || 0;
      if (!date || !vendor || total <= 0) { showIosAutoToast(!date ? '거래일자를 선택해주세요.' : !vendor ? '거래처명을 입력해주세요.' : '합계금액을 입력해주세요.'); return; }
      const cv = document.getElementById('costEdCard').value, av = document.getElementById('costEdAccount').value;
      const next = { date, vendor, total, memo: document.getElementById('costEdMemo').value.trim(), cardId: r.cardId, cardLabel: r.cardLabel, accountName: r.accountName };
      if (cv !== '__keep__') {
        const c = costCards.find(x => x.id === cv);
        next.cardId = cv; next.cardLabel = c ? `${c.name} (•••• ${c.last4})` : '현금 / 기타';
      }
      if (av !== '__keep__') { const a = costItems.find(x => x.id === av); if (a) next.accountName = a.name; }
      showBusy('저장 중...');
      const ok = await costReceiptPatch(r.id, { receipt_date: next.date, vendor: next.vendor, total: next.total, memo: next.memo || null, card_id: next.cardId, card_label: next.cardLabel, account_name: next.accountName });
      hideBusy();
      if (!ok) return;
      Object.assign(r, next);
      closeCostRcEdit();
      costRenderList();
      showToastNotification('수정 완료', '정산 내역이 수정되었습니다.', 'success');
    }

    // ---------- 다운로드 (파렛트 입출고현황 다운로드와 동일 레이아웃) ----------
    let costDlYear = new Date().getFullYear(), costDlMonth = new Date().getMonth() + 1, costDlDate = null, costDlEnd = null;   // 시작일 · 종료일 (같으면 하루)
    const costDlRange = () => costDlDate ? [costDlDate, costDlEnd || costDlDate] : null;
    const costDlInRange = (list) => { const rg = costDlRange(); return rg ? list.filter(r => r.date >= rg[0] && r.date <= rg[1]) : list; };
    function costDlUpdateBtn() {
      const rg = costDlRange(), btn = document.getElementById('costDlDateBtn'), lab = document.getElementById('costDlDateLabel');
      if (!rg) { btn.disabled = true; lab.textContent = '날짜 또는 기간을 선택하세요'; return; }
      const n = costDlInRange(costReceipts).length;
      btn.disabled = !n;
      lab.textContent = `${rg[0]}${rg[1] !== rg[0] ? ' ~ ' + rg[1] : ''} 엑셀 다운로드 (${n}건)`;
    }
    function openCostDlModal() {
      costDlDate = null; costDlEnd = null;
      costDlUpdateBtn();
      const dates = costReceipts.map(r => r.date).sort();
      const last = dates[dates.length - 1];
      if (last) { costDlYear = +last.slice(0, 4); costDlMonth = +last.slice(5, 7); }
      // 계정 선택지: 정산 내역이 있는 계정 (날짜·기간을 골랐으면 그 기간 안에서 받음)
      const counts = {};
      costReceipts.forEach(r => { counts[r.accountName] = (counts[r.accountName] || 0) + 1; });
      const sel = document.getElementById('costDlAccount');
      sel.innerHTML = `<option value="">계정 선택</option>` + Object.keys(counts).map(n => `<option value="${svEsc(n)}">${svEsc(n)} (${counts[n]}건)</option>`).join('');
      document.getElementById('costDlAccountBtn').disabled = true;
      costRenderDlCalendar();
      const m = document.getElementById('costDlModal');
      m.classList.remove('pointer-events-none', 'opacity-0'); m.classList.add('opacity-100');
      const b = document.getElementById('costDlModalBox'); b.classList.remove('scale-95'); b.classList.add('scale-100');
    }
    function closeCostDlModal() {
      const m = document.getElementById('costDlModal');
      if (!m) return;
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
      const b = document.getElementById('costDlModalBox'); b.classList.remove('scale-100'); b.classList.add('scale-95');
    }
    function costChangeDlMonth(o) {
      costDlMonth += o;
      if (costDlMonth > 12) { costDlMonth = 1; costDlYear++; } else if (costDlMonth < 1) { costDlMonth = 12; costDlYear--; }
      costRenderDlCalendar();
    }
    function costRenderDlCalendar() {
      document.getElementById('costDlMonthLabel').textContent = `${costDlYear}. ${String(costDlMonth).padStart(2, '0')}`;
      const active = new Set(costReceipts.map(r => r.date));
      const first = new Date(costDlYear, costDlMonth - 1, 1).getDay();
      const days = new Date(costDlYear, costDlMonth, 0).getDate();
      let h = '';
      for (let i = 0; i < first; i++) h += '<div class="w-9 h-9"></div>';
      const rg = costDlRange();
      for (let d = 1; d <= days; d++) {
        const k = `${costDlYear}-${String(costDlMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const has = active.has(k), edge = rg && (k === rg[0] || k === rg[1]), inR = rg && k > rg[0] && k < rg[1];
        h += `<button type="button" onclick="costSelectDlDate('${k}')" class="calendar-day-btn ${has ? 'has-data' : ''} ${edge ? 'active-selected' : ''}" style="${inR ? 'background:rgba(0,122,255,.14);color:#0062CC;' : ''}${!has && !edge && !inR ? 'color:#C7C7CC;' : ''}">${d}</button>`;
      }
      document.getElementById('costDlCalendar').innerHTML = h;
    }
    // 한 번 누르면 그 하루 · 한 번 더 누르면 기간 (세 번째는 새로 시작)
    function costSelectDlDate(k) {
      if (!costDlDate || costDlEnd) { costDlDate = k; costDlEnd = null; }
      else if (k < costDlDate) { costDlEnd = costDlDate; costDlDate = k; }
      else if (k === costDlDate) { costDlEnd = null; }
      else costDlEnd = k;
      costDlUpdateBtn();
      costRenderDlCalendar();
    }
    function costDlOnAccount(v) { document.getElementById('costDlAccountBtn').disabled = !v; }
    // 열: A 거래일자 · B 거래처 · C 단가 · D 공급가액 · E 부가세 · F 금액 · G 비고(=거래처, 영수증 사진 하이퍼링크) · H 결제카드 · I 계정명
    // 영수증 사진이 2장 이상이면 J, K열에 사진2·사진3 링크를 추가합니다.
    // 사진 링크는 7일 동안만 열리는 기한 있는 링크입니다. (저장소를 비공개로 바꿔도 받은 사람이 7일 동안은 열 수 있음)
    async function costBuildExcelLinks(list, fileTag) {
      if (typeof XLSX === 'undefined') { showToastNotification('다운로드 불가', '엑셀 라이브러리를 불러오지 못했습니다.', 'warning'); return; }
      if (list.length === 0) { showToastNotification('다운로드할 내역 없음', '해당하는 정산 내역이 없습니다.', 'info'); return; }
      const sorted = list.map((r, i) => ({ r, i })).sort((a, b) => a.r.date.localeCompare(b.r.date) || a.i - b.i).map(x => x.r);
      const maxPhotos = Math.max(1, ...sorted.map(r => r.photos.length));
      const withAcc = arguments[2] !== 'account', pc = withAcc ? 13 : 11;     // 계정 미선택 → M열 계정 · 사진2~ 는 그 뒤
      const header = [...COST_DL_HEAD];
      if (withAcc) header.push('', '계정');
      for (let k = 2; k <= maxPhotos; k++) header.push('영수증 사진' + k);
      const aoa = [[costDlTitle(list, arguments[2], arguments[3])], [], ['', '', '', '', '', '', '', '', '', '', '(단위:원)'], header];
      sorted.forEach(r => {
        const row = costDlRow(r);
        if (withAcc) row.push('', r.accountName || '');
        for (let k = 1; k < maxPhotos; k++) row.push(r.photos[k] ? '사진' + (k + 1) : '');
        aoa.push(row);
      });
      const cnt = sorted.filter(r => !r.excluded), sm = (f) => cnt.reduce((t, r) => t + f(r), 0);
      aoa.push([]);
      aoa.push(['합계', '', '', '', '', '', sm(r => costRcAmounts(r).supply), sm(r => costRcAmounts(r).vat), sm(r => r.total)]);
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const long = await costSignPaths(sorted.flatMap(r => r.photos.map(ph => ph.path)), COST_SIGN_XLSX_SEC);
      const urlOf = (ph) => (ph.path && long.get(ph.path)) || ph.dataUrl;
      const link = (cell, url) => { if (ws[cell] && /^https?:\/\//.test(url || '')) ws[cell].l = { Target: url, Tooltip: long.size ? '영수증 사진 열기 (7일 동안)' : '영수증 사진 열기' }; };
      sorted.forEach((r, idx) => {
        const row = idx + 5;
        ['F', 'G', 'H', 'I'].forEach(col => { if (ws[col + row]) ws[col + row].z = '#,##0'; });
        if (r.photos[0]) { if (ws['J' + row] && !ws['J' + row].v) ws['J' + row].v = `${r.vendor || ''} 영수증`.trim(); link('J' + row, urlOf(r.photos[0])); }
        for (let k = 1; k < maxPhotos; k++) if (r.photos[k]) link(XLSX.utils.encode_col(pc + k - 1) + row, urlOf(r.photos[k]));
      });
      ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }, { s: { r: sorted.length + 5, c: 0 }, e: { r: sorted.length + 5, c: 5 } }];
      ws['!rows'] = []; ws['!rows'][sorted.length + 4] = { hidden: true, hpt: 1 };
      ws['!autofilter'] = { ref: `A4:${withAcc ? 'M' : 'K'}${sorted.length + 4}` };
      ws['!cols'] = [...COST_DL_W, ...(withAcc ? [2.5, 22] : []), ...Array(maxPhotos - 1).fill(12)].map(w => ({ wch: w }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '비용 정산');
      const fileName = costDlFileName(list, arguments[2], arguments[3]);
      XLSX.writeFile(wb, fileName);
      closeCostDlModal();
      showModal('다운로드 완료', `'${fileName}' 파일이 정상 생성되어 다운로드되었습니다.` + (long.size ? ' 사진 링크는 7일 동안 열립니다.' : ''));
    }
    // ===== 영수증별 시트에 사진이 들어간 엑셀 (ExcelJS) =====
    function costLoadScript(src) {
      return new Promise((res, rej) => {
        const g = /jszip/i.test(src) ? 'JSZip' : 'ExcelJS';         // 라이브러리마다 따로 확인
        if (window[g]) return res();
        const el = document.createElement('script');
        el.src = src; el.onload = () => res(); el.onerror = () => rej(new Error('엑셀 라이브러리를 불러오지 못했습니다.'));
        document.head.appendChild(el);
      });
    }
    // 영수증 사진 받기 : 로그인 상태로 저장소에서 바로 받음 (비공개 저장소도 됨) → 안 되면 주소로 받기
    async function costFetchImage(j) {
      let blob = null;
      if (j.path && supabaseClient) {
        try { const { data, error } = await supabaseClient.storage.from(COST_RECEIPT_BUCKET).download(j.path); if (!error && data) blob = data; } catch (e) { /* 주소로 다시 시도 */ }
      }
      if (!blob) {
        const r = await fetch(j.url);
        if (!r.ok) throw new Error('영수증 사진을 불러오지 못했습니다. (' + r.status + ')');
        blob = await r.blob();
      }
      const buf = await blob.arrayBuffer();
      let w = 0, h = 0;
      try { const bm = await createImageBitmap(new Blob([buf])); w = bm.width; h = bm.height; if (bm.close) bm.close(); } catch (e) { w = 800; h = 1100; }
      return { buf, w, h };
    }
    function costSheetNames(sorted) {
      const used = new Set(['비용 정산']);
      return sorted.map(r => {
        const clean = t => String(t).replace(/[\\\/?*\[\]:]/g, '').trim();
        let base = clean(r.vendor).slice(0, 24) || '영수증';
        let name = base.slice(0, 31);
        if (used.has(name.toLowerCase())) name = (base + '_' + r.date.slice(5).replace('-', '')).slice(0, 31);
        let n = 2;
        while (used.has(name.toLowerCase())) name = (base.slice(0, 27) + '_' + n++).slice(0, 31);
        used.add(name.toLowerCase());
        return name;
      });
    }
    // 제목 앞부분(팀 · 센터) : app_settings 'cost_dl_org' · 설정 > 다운로드 제목에서 변경
    const COST_ORG_KEY = 'cost_dl_org', COST_ORG_DEFAULT = '김해운영1팀 밀양센터';
    let costOrg = COST_ORG_DEFAULT, costOrgLoaded = false;
    async function costOrgLoad(force) {
      if (costOrgLoaded && !force) return costOrg;
      try { const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', COST_ORG_KEY).limit(1); const v = data && data[0] && data[0].value; if (typeof v === 'string' && v.trim()) costOrg = v.trim(); costOrgLoaded = true; } catch (e) {}
      const sub = document.getElementById('costTitleMenuSub'); if (sub) sub.textContent = `지금: ${costOrg}`;
      return costOrg;
    }
    async function costTitleOpen() { const inp = document.getElementById('costTitleOrg'); inp.value = await costOrgLoad(true); costTitlePreview(); }
    function costTitlePreview() { const v = document.getElementById('costTitleOrg').value.trim() || COST_ORG_DEFAULT; document.getElementById('costTitlePrev').textContent = `${v} ${new Date().getMonth() + 1}월 소모품비 사용 내역`; }
    function costTitleReset() { document.getElementById('costTitleOrg').value = COST_ORG_DEFAULT; costTitlePreview(); }
    async function costTitleSave() {
      const v = document.getElementById('costTitleOrg').value.trim() || COST_ORG_DEFAULT;
      const res = await dbRun('다운로드 제목 저장', async () => { await settingsSave([{ key: COST_ORG_KEY, value: v }]); });
      if (!res || !res.ok) return;
      costOrg = v; costOrgLoaded = true;
      const sub = document.getElementById('costTitleMenuSub'); if (sub) sub.textContent = `지금: ${v}`;
      showToastNotification('다운로드 제목', `'${v}'(으)로 저장했어요.`, 'success');
      costSetView('menu');
    }
    // 제목 : (팀 · 센터) ##월 (계정) 사용 내역  · 전체 다운로드는 '##월 모든범위 사용내역'
    function costDlParts(list, mode, acc) {
      const months = [...new Set(list.map(r => String(r.date || '').slice(0, 7)).filter(Boolean))];
      const m = months.length === 1 ? +months[0].slice(5, 7) : new Date().getMonth() + 1;      // 한 달 자료면 그 달, 여러 달이면 다운로드한 달
      const accs = [...new Set(list.map(r => r.accountName).filter(Boolean))];
      const name = mode === 'all' ? '모든범위' : (acc || (accs.length === 1 ? accs[0] : '모든범위'));
      return { m, name };
    }
    function costDlTitle(list, mode, acc) {
      const { m, name } = costDlParts(list, mode, acc);
      if (mode === 'all') return `${costOrg} ${m}월 모든범위 사용내역`;
      return `${costOrg} ${m}월 ${name} 사용 내역`;
    }
    // 파일명 : (팀 · 센터) ##월 사용내역서(계정).xlsx  · 설정 > 다운로드 제목을 바꾸면 파일명도 같이 바뀜
    function costDlFileName(list, mode, acc) {
      const { m, name } = costDlParts(list, mode, acc);
      return `${costOrg} ${m}월 사용내역서(${name}).xlsx`.replace(/[\\/:*?"<>|]/g, '_');
    }
    const COST_DL_W = [13.13, 21.00, 68.50, 8.63, 5.88, 12.25, 13.50, 13.50, 13.50, 30.00, 8.38];
    const COST_DL_HEAD = ['일자', '거래처', '품명', '단위', '수량', '단가', '공급가', '부가세', '금액', '비고', '결제자'];
    const costPayer = (label) => String(label || '').replace(/\s*\(\s*[•·*●]+\s*\d*\s*\)\s*$/, '').trim();     // '법인카드 (•••• 1234)' → '법인카드'
    function costDlRow(r) {
      const a = costRcAmounts(r), memo = r.memo || '';
      return [r.date, r.vendor, memo, 'BOX', 1, a.supply, a.supply, a.vat, r.total, memo + (r.excluded ? ' (처리제외)' : ''), costPayer(r.cardLabel)];
    }
    async function costBuildExcel(list, fileTag, mode, acc) {
      if (list.length === 0) { showToastNotification('다운로드할 내역 없음', '해당하는 정산 내역이 없습니다.', 'info'); return; }
      await costOrgLoad();
      const title = costDlTitle(list, mode, acc);
      const sorted = list.map((r, i) => ({ r, i })).sort((a, b) => a.r.date.localeCompare(b.r.date) || a.i - b.i).map(x => x.r);
      showBusy('엑셀 생성 중... (영수증 사진 포함)');
      try {
        await costLoadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
        const names = costSheetNames(sorted);
        // 사진 내려받기 (동시에 6장씩)
        const imgs = sorted.map(() => []);
        const jobs = [];
        sorted.forEach((r, i) => r.photos.forEach((ph, k) => jobs.push({ i, k, path: ph.path, url: ph.dataUrl })));
        for (let n = 0; n < jobs.length; n += 6) {
          await Promise.all(jobs.slice(n, n + 6).map(async j => { imgs[j.i][j.k] = await costFetchImage(j); }));
        }
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('비용 정산', { views: [{ showGridLines: false }] });          // 눈금선 없음
        const withAcc = mode !== 'account';                                // 계정을 고르지 않은 다운로드 → M열에 일자별 사용 계정
        ws.columns = (withAcc ? [...COST_DL_W, 2.5, 22] : COST_DL_W).map(w => ({ width: w }));
        const F = (v) => ({ name: '맑은 고딕', size: 11, ...(v || {}) });
        // 1행 제목 · 2행 파랑(강조 5) 띠 · 3행 (단위:원) · 4행 머리글
        ws.mergeCells('A1:K1');
        ws.getCell('A1').value = title;
        ws.getCell('A1').font = F({ size: 18, bold: true });
        ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(1).height = 30.00; ws.getRow(2).height = 5.25; ws.getRow(3).height = 16.50;
        for (let c = 1; c <= 11; c++) ws.getRow(2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } };
        ws.getCell('K3').value = '(단위:원)'; ws.getCell('K3').alignment = { horizontal: 'right', vertical: 'middle' }; ws.getCell('K3').font = F();
        const head = ws.getRow(4);
        COST_DL_HEAD.forEach((h, i) => { const c = head.getCell(i + 1); c.value = h; c.font = F({ bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle' }; });
        if (withAcc) { const c = head.getCell(13); c.value = '계정'; c.font = F({ bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle' }; }
        // 5행부터 내용
        const first = 5;
        sorted.forEach((r, idx) => {
          const row = ws.getRow(first + idx);
          costDlRow(r).forEach((v, i) => { const c = row.getCell(i + 1); c.value = v; c.font = F(); c.alignment = { vertical: 'middle', horizontal: 'center' }; });   // B~K 가운데
          ['E', 'F', 'G', 'H', 'I'].forEach(col => { row.getCell(col).numFmt = '#,##0'; });
          // 비고 = 품명 · 누르면 그 영수증 사진 시트로 이동 (처리제외는 빨간 글씨 · 합계에서 뺌)
          const jt = costDlRow(r)[9];
          row.getCell(10).value = { text: jt || `${r.vendor || ''} 영수증`.trim(), hyperlink: `#'${names[idx].replace(/'/g, "''")}'!A1` };   // 품명이 비면 '거래처 영수증'
          if (withAcc) { const c = row.getCell(13); c.value = r.accountName || ''; c.font = F(); c.alignment = { horizontal: 'center', vertical: 'middle' }; }
          row.getCell(10).font = F({ color: { argb: r.excluded ? 'FFFF3B30' : 'FF0563C1' }, underline: true });
        });
        // 합계 행 (처리제외 건은 합계에서 뺌)
        // 합계 행은 숨긴 빈 행(gap) 아래에 : 엑셀이 필터를 쓸 때 바로 붙은 행을 범위에 덧붙이는 것을 막아, 어떤 열로 필터해도 합계가 숨겨지지 않음
        const last = first + sorted.length - 1, gap = last + 1, tot = last + 2;
        ws.getRow(gap).hidden = true; ws.getRow(gap).height = 1;
        ws.mergeCells(`A${tot}:F${tot}`);
        ws.getCell(`A${tot}`).value = '합계'; ws.getCell(`A${tot}`).font = F({ bold: true }); ws.getCell(`A${tot}`).alignment = { horizontal: 'center', vertical: 'middle' };
        const sumOf = (col) => sorted.reduce((t, r) => { if (r.excluded) return t; const a = costRcAmounts(r); return t + (col === 'G' ? a.supply : col === 'H' ? a.vat : r.total); }, 0);
        ['G', 'H', 'I'].forEach(col => {
          const c = ws.getCell(`${col}${tot}`);
          // 필터로 보이는 행만 더함(SUBTOTAL 109) · 처리제외 건은 뺌
          c.value = { formula: `SUMPRODUCT(SUBTOTAL(109,OFFSET(${col}${first},ROW(${col}${first}:${col}${last})-ROW(${col}${first}),0)),--ISERROR(SEARCH("(처리제외)",$J$${first}:$J$${last})))`, result: sumOf(col) };
          c.numFmt = '#,##0'; c.font = F({ bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle' };
        });
        for (let r = 4; r <= tot; r++) if (r !== gap) ws.getRow(r).height = 19.50;
        ws.autoFilter = `A4:${withAcc ? 'M' : 'K'}${last}`;                   // 필터 범위 = 머리글 ~ 마지막 데이터 (합계 행은 필터에 숨겨지지 않음)
        // 테두리 : 4행~합계 바깥 굵게 · 안쪽 실선
        for (let r = 4; r <= tot; r++) for (let c = 1; c <= 11; c++) {
          if (r === gap) continue;
          const thin = { style: 'thin', color: { argb: 'FF000000' } }, thick = { style: 'medium', color: { argb: 'FF000000' } };
          ws.getRow(r).getCell(c).border = { top: r === 4 ? thick : thin, bottom: r === tot ? thick : thin, left: c === 1 ? thick : thin, right: c === 11 ? thick : thin };
        }
        if (withAcc) for (let r = 4; r <= last; r++) {                     // M열(계정) : 머리글 ~ 마지막 데이터 테두리
          const thin = { style: 'thin', color: { argb: 'FF000000' } }, thick = { style: 'medium', color: { argb: 'FF000000' } };
          ws.getRow(r).getCell(13).border = { top: r === 4 ? thick : thin, bottom: r === last ? thick : thin, left: thick, right: thick };
        }
        sorted.forEach((r, idx) => {
          const a = costRcAmounts(r);
          const sh = wb.addWorksheet(names[idx]);
          sh.columns = [{ width: 14 }, { width: 30 }, { width: 14 }, { width: 14 }, { width: 14 }];
          const info = [['거래일자', r.date], ['거래처', r.vendor], ['공급가액', a.supply], ['부가세', a.vat], ['금액', r.total], ['결제카드', r.cardLabel], ['계정명', r.accountName]];
          info.forEach((kv, n) => {
            const row = sh.addRow(kv);
            row.getCell(1).font = { bold: true };
            if (n >= 2 && n <= 4) row.getCell(2).numFmt = '#,##0';
            row.getCell(2).alignment = { horizontal: 'left' };
          });
          sh.getCell('D1').value = { text: '← 목록으로', hyperlink: "#'비용 정산'!A1" };
          sh.getCell('D1').font = { color: { argb: 'FF0563C1' }, underline: true };
          let top = info.length + 1;   // 0부터 시작하는 행 위치
          imgs[idx].forEach(im => {
            const id = wb.addImage({ buffer: im.buf, extension: 'jpeg' });
            const width = Math.min(520, im.w), height = Math.round(im.h * width / im.w);
            sh.addImage(id, { tl: { col: 0, row: top }, ext: { width, height } });
            top += Math.ceil(height / 20) + 2;   // 기본 행 높이 약 20px
          });
        });
        const buf = await wb.xlsx.writeBuffer();
        const fileName = costDlFileName(list, mode, acc);
        const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const aEl = document.createElement('a'); aEl.href = url; aEl.download = fileName; document.body.appendChild(aEl); aEl.click(); aEl.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        hideBusy();
        closeCostDlModal();
        showModal('다운로드 완료', `'${fileName}' 파일이 생성되었습니다. 영수증마다 시트가 있고 사진이 들어 있습니다.`);
      } catch (e) {
        hideBusy();
        console.error('엑셀(사진 포함) 생성 오류:', e);
        showToastNotification('사진 포함 실패', (e && e.message ? e.message : '알 수 없는 오류') + ' 사진 링크 방식으로 다운로드합니다.', 'warning');
        costBuildExcelLinks(list, fileTag, mode, acc);
      }
    }
    function costDownloadDate() {
      const rg = costDlRange(); if (!rg) return;
      costBuildExcel(costDlInRange(costReceipts), rg[0].replace(/-/g, '') + (rg[1] !== rg[0] ? '_' + rg[1].replace(/-/g, '') : ''), rg[1] !== rg[0] ? 'range' : 'date');
    }
    function costDownloadAccount() {
      const name = document.getElementById('costDlAccount').value;
      if (name) costBuildExcel(costDlInRange(costReceipts).filter(r => r.accountName === name), '계정_' + name.replace(/[\\/:*?"<>|]/g, ''), 'account', name);
    }
    function costDownloadAll() {
      const d = new Date();
      costBuildExcel(costReceipts, `전체_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`, 'all');
    }

    // ---------- 설정: 하위 화면 ----------
    function costSetView(v) {
      if (v === 'title') costTitleOpen();
      ['menu', 'upload', 'accounts', 'title'].forEach(n => {
        const id = 'costSet' + n.charAt(0).toUpperCase() + n.slice(1);
        document.getElementById(id).classList.toggle('hidden', n !== v);
      });
      if (v === 'accounts') {
        costDraftViews = new Set(costViews); costDraftGhosts = costGhosts.slice();
        costPickQuery = '';
        { const _i = document.getElementById('costAccountSearch'); if (_i) _i.value = ''; }
        costRenderPickList();
      }
      if (v === 'upload') costUpdateBudgetStats();
    }

    // ---------- 결제 카드 관리 ----------
    function openCostCardModal() {
      costResetCardForm();
      const m = document.getElementById('costCardModal');
      m.classList.remove('pointer-events-none', 'opacity-0'); m.classList.add('opacity-100');
      const b = document.getElementById('costCardModalBox'); b.classList.remove('scale-95'); b.classList.add('scale-100');
    }
    function closeCostCardModal() {
      const m = document.getElementById('costCardModal');
      if (!m) return;
      m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none');
      const b = document.getElementById('costCardModalBox'); b.classList.remove('scale-100'); b.classList.add('scale-95');
    }
    function costResetCardForm() {
      costCardEditingId = null;
      document.getElementById('costCardName').value = '';
      document.getElementById('costCardLast4').value = '';
      document.getElementById('costCardFormTitle').textContent = '새 카드 추가';
      document.getElementById('costCardSaveLabel').textContent = '카드 추가';
      document.getElementById('costCardEditBadge').classList.add('hidden');
      const c = document.getElementById('costCardCancelBtn'); c.classList.add('hidden'); c.classList.remove('flex');
      costRenderCards();
    }
    function costRenderCards() {
      document.getElementById('costCardCount').textContent = `${costCards.length}개`;
      const list = document.getElementById('costCardList');
      if (costCards.length === 0) {
        list.innerHTML = `<div class="py-8 text-center text-xs text-gray-400 bg-gray-50/60 rounded-2xl border border-dashed border-gray-200">등록된 카드가 없습니다.</div>`;
        return;
      }
      list.innerHTML = costCards.map(c => `
        <div class="flex items-center justify-between gap-2 rounded-2xl border ${c.id === costCardEditingId ? 'border-amber-300 ring-2 ring-amber-100' : 'border-gray-200/80'} bg-white px-3.5 py-3">
          <div class="flex items-center space-x-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-blue-50 text-[#007AFF] flex items-center justify-center flex-shrink-0"><i class="ph-bold ph-credit-card text-lg"></i></div>
            <div class="min-w-0"><div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(c.name)}</div><div class="text-[12px] font-mono text-gray-500 tracking-wider">•••• ${svEsc(c.last4)}</div></div>
          </div>
          <div class="flex items-center space-x-1 flex-shrink-0">
            <button type="button" onclick="costEditCard('${c.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#F2F2F7] text-gray-800 font-semibold rounded-lg text-xs border border-gray-200 flex items-center space-x-1"><i class="ph-bold ph-pencil-simple text-amber-600"></i><span>수정</span></button>
            <button type="button" onclick="costDeleteCard('${c.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#FF3B30]/10 text-[#FF3B30] font-semibold rounded-lg text-xs flex items-center space-x-1"><i class="ph-bold ph-trash"></i><span>삭제</span></button>
          </div>
        </div>`).join('');
    }
    function costEditCard(id) {
      const c = costCards.find(x => x.id === id);
      if (!c) return;
      costCardEditingId = id;
      document.getElementById('costCardName').value = c.name;
      document.getElementById('costCardLast4').value = c.last4;
      document.getElementById('costCardFormTitle').textContent = '카드 수정';
      document.getElementById('costCardSaveLabel').textContent = '수정 저장';
      document.getElementById('costCardEditBadge').classList.remove('hidden');
      const b = document.getElementById('costCardCancelBtn'); b.classList.remove('hidden'); b.classList.add('flex');
      costRenderCards();
      document.getElementById('costCardName').focus();
    }
    async function costSaveCard() {
      const name = document.getElementById('costCardName').value.trim();
      const last4 = document.getElementById('costCardLast4').value.replace(/\D/g, '');
      if (!name || last4.length !== 4) {
        showIosAutoToast(!name ? '카드 이름을 입력해주세요.' : '카드번호는 숫자 4자리를 입력해주세요.');
        return;
      }
      if (costCards.some(c => c.id !== costCardEditingId && c.name === name && c.last4 === last4)) {
        showToastNotification('중복 카드', '같은 이름과 번호의 카드가 이미 등록되어 있습니다.', 'warning');
        return;
      }
      const cardId = costCardEditingId || incidentNewId();
      showBusy('저장 중...');
      const res = await dbRun('카드 저장', async () => {
        const { error } = await supabaseClient.from(COST_CARD_TABLE).upsert({ id: cardId, name, last4, updated_at: new Date().toISOString() }, { onConflict: 'id' });
        if (error) throw error;
      });
      hideBusy();
      if (!res.ok) return;
      if (costCardEditingId) {
        const c = costCards.find(x => x.id === costCardEditingId);
        c.name = name; c.last4 = last4;
        showToastNotification('수정 완료', `${name} 카드가 수정되었습니다.`, 'success');
      } else {
        costCards.push({ id: cardId, name, last4 });
        showToastNotification('등록 완료', `${name} 카드가 추가되었습니다.`, 'success');
      }
      costResetCardForm();
    }
    function costDeleteCard(id) {
      const c = costCards.find(x => x.id === id);
      if (!c) return;
      showConfirmModal(async () => {
        showBusy('삭제 중...');
        const res = await dbRun('카드 삭제', async () => {
          const { error } = await supabaseClient.from(COST_CARD_TABLE).delete().eq('id', id);
          if (error) throw error;
        });
        hideBusy();
        if (!res.ok) return;
        costCards = costCards.filter(x => x.id !== id);
        if (costCardEditingId === id) costResetCardForm(); else costRenderCards();
        showToastNotification('삭제 완료', `${c.name} 카드가 삭제되었습니다.`, 'success');
      }, '카드 삭제', `<strong>${svEsc(c.name)}</strong> (•••• ${svEsc(c.last4)}) 카드를 삭제하시겠습니까?`);
    }

    // ---------- 예산 업로드 (텍스트 붙여넣기) ----------
    function costUpdateBudgetStats() {
      const t = document.getElementById('costBudgetTextarea').value;
      const lines = t.split(/\r\n|\r|\n/).filter(l => l.trim()).length;
      document.getElementById('costBudgetStats').textContent = `${lines.toLocaleString()}행 (${t.length.toLocaleString()}자)`;
    }
    const COST_CTRL_MAP = { '분기통제': 'quarter', '분기': 'quarter', '분기별': 'quarter', '월통제': 'month', '월': 'month', '월별': 'month',
                           '년통제': 'year', '연통제': 'year', '연간통제': 'year', '년': 'year', '연': 'year', '연간': 'year' };
    const COST_HEADERS = ['회계월', '부서코드', '부서명', '계정코드', '계정명', '합산계정', '예외처리', '통제여부', '통제코드', '통제명', '예산', '실적', '진행중', '잔액'];
    function costParseBudget(text) {
      const rows = [], errors = [];
      const CTRL = COST_CTRL_MAP;
      const num = v => { const t = String(v ?? '').replace(/[,\s원₩]/g, ''); if (t === '') return 0; const n = Number(t); return isFinite(n) ? n : NaN; };
      const parseYm = v => {
        const m = String(v ?? '').trim().match(/^(\d{4})\s*[-./년]?\s*(\d{1,2})(?:\s*월)?(?:[-./]\d{1,2})?\s*$/);
        if (!m) return null;
        const y = +m[1], mo = +m[2];
        return (mo >= 1 && mo <= 12) ? { y, m: mo } : null;
      };
      let first = true;
      text.split(/\r\n|\r|\n/).forEach((line, i) => {
        if (!line.trim()) return;
        let c = line.split('\t').map(x => x.trim());
        if (c.length < 10) c = line.trim().split(/\s{2,}/).map(x => x.trim());
        const isFirst = first; first = false;
        if (isFirst && (c[0] === COST_HEADERS[0] || !parseYm(c[0]))) return;   // 제목 행 자동 제외
        const n = i + 1;
        const ym = parseYm(c[0]);
        const accName = c[4];
        if (!ym) { errors.push(`${n}행: 회계월 형식이 올바르지 않습니다. (예: 2026-10 또는 202610)`); return; }
        if (!accName) { errors.push(`${n}행: 계정명이 없습니다.`); return; }
        const ctrlName = c[9] || '';
        const control = ctrlName ? CTRL[ctrlName] : null;
        if (ctrlName && !control) { errors.push(`${n}행 (${accName}): 통제명은 분기통제/월통제/년통제 중 하나여야 합니다. (입력: ${ctrlName})`); return; }
        const budget = num(c[10]), actual = num(c[11]), pending = num(c[12]), balance = num(c[13]);
        if ([budget, actual, pending, balance].some(x => isNaN(x))) { errors.push(`${n}행 (${accName}): 예산/실적/진행중/잔액은 숫자여야 합니다.`); return; }
        rows.push({ y: ym.y, m: ym.m, deptCode: c[1] || '', deptName: c[2] || '', accCode: c[3] || '', accName,
          sumAcc: c[5] || '', exception: c[6] || '', ctrlFlag: c[7] || '', ctrlCode: c[8] || '', ctrlName, control,
          budget, actual, pending, balance });
      });
      return { rows, errors };
    }
    // ===== 예산/카드/표시 설정 Supabase 연동 =====
    const COST_BUDGET_TABLE = 'cost_budget_rows', COST_CARD_TABLE = 'cost_cards';
    let costBudgetState = { status: 'idle', message: '' };
    const costIdent = a => a.deptCode + '|' + (a.code || a.name);
    function costRowToDb(r) {
      return { fiscal_year: r.y, fiscal_month: r.m, dept_code: r.deptCode, dept_name: r.deptName, acc_code: r.accCode, acc_name: r.accName,
        sum_acc: r.sumAcc, exception: r.exception, control_flag: r.ctrlFlag, control_code: r.ctrlCode, control_name: r.ctrlName,
        budget: r.budget, actual: r.actual, pending: r.pending, balance: r.balance };
    }
    function costDbToRow(d) {
      const cn = d.control_name || '';
      return { y: d.fiscal_year, m: d.fiscal_month, deptCode: d.dept_code || '', deptName: d.dept_name || '', accCode: d.acc_code || '', accName: d.acc_name,
        sumAcc: d.sum_acc || '', exception: d.exception || '', ctrlFlag: d.control_flag || '', ctrlCode: d.control_code || '', ctrlName: cn, control: cn ? (COST_CTRL_MAP[cn] || null) : null,
        budget: Number(d.budget) || 0, actual: Number(d.actual) || 0, pending: Number(d.pending) || 0, balance: Number(d.balance) || 0 };
    }
    // 홈화면 표시 카드 <-> 저장용 문자열 ('부서코드|계정코드|통제|계정명')
    //  다시 업로드했을 때 : 부서+계정코드가 같으면 유지 → 아니면 같은 계정명이면 유지 → 둘 다 없으면 '(삭제됨)'으로 남김 (계정 항목관리에서 빼기 전까지)
    let costGhosts = [];                 // { dept, code, control, name } : 지금 예산에 없는 계정의 표시 설정
    let costDraftGhosts = [];
    const costParseView = s => { const p = String(s || '').split('|'); return { dept: p[0] || '', code: p[1] || '', control: p[2] || '', name: p.slice(3).join('|') }; };
    function costViewsToIdents(set, ghosts) {
      const out = [];
      set.forEach(k => { const [id, c] = k.split('|'); const a = costItems.find(x => x.id === id); if (a) out.push(costIdent(a) + '|' + c + '|' + a.name); });
      (ghosts || costGhosts).forEach(g => out.push(`${g.dept}|${g.code}|${g.control}|${g.name}`));
      return out;
    }
    function costMatchViews(list, items) {                                    // → { views:Set('accN|통제'), ghosts:[] }
      const views = new Set(), ghosts = [];
      (Array.isArray(list) ? list : []).forEach(s => {
        const v = costParseView(s); if (!COST_CONTROL_ORDER.includes(v.control)) return;
        let a = items.find(x => costIdent(x) === v.dept + '|' + v.code);
        if (!a && v.name) a = items.find(x => x.name === v.name && x.deptCode === v.dept) || items.find(x => x.name === v.name);
        if (a) views.add(a.id + '|' + v.control);
        else if (!ghosts.some(g => g.dept === v.dept && g.code === v.code && g.control === v.control)) ghosts.push({ ...v, name: v.name || v.code || '이름 없음' });
      });
      return { views, ghosts };
    }
    function costViewsFromIdents(list) {
      const r = costMatchViews(list, costItems);
      costGhosts = r.ghosts;
      return r.views;
    }
    async function costBudgetLoad() {
      costBudgetState = { status: 'loading', message: '' };
      if (!supabaseClient) { costBudgetState = { status: 'error', message: 'Supabase가 설정되지 않았습니다.' }; return false; }
      try {
        const all = [];
        for (let from = 0; from < 50000; from += 1000) {
          const { data, error } = await supabaseClient.from(COST_BUDGET_TABLE).select('*').order('id').range(from, from + 999);
          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        const rows = all.map(costDbToRow);
        if (rows.length) { const b = costBuildItems(rows); costItems = b.items; costFiscalYear = b.year; costRows = rows.filter(r => r.y === b.year); }
        else { costItems = []; costRows = []; costFiscalYear = null; }
        const st = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', 'cost_views').maybeSingle();
        if (st.error) throw st.error;
        costViews = costViewsFromIdents(st.data && st.data.value);
        const cd = await supabaseClient.from(COST_CARD_TABLE).select('*').order('created_at');
        if (cd.error) throw cd.error;
        costCards = (cd.data || []).map(c => ({ id: c.id, name: c.name, last4: c.last4 }));
        costBudgetState = { status: 'ok', message: '' };
        return true;
      } catch (e) {
        console.error('비용관리 데이터 불러오기 오류:', e);
        costBudgetState = { status: 'error', message: dbErrorMessage(e) };
        return false;
      }
    }
    // 업로드 행 → 계정 목록 (부서코드 + 계정코드 기준) / 가장 최근 연도만 사용
    function costBuildItems(allRows) {
      const year = Math.max(...allRows.map(r => r.y));
      const rows = allRows.filter(r => r.y === year);
      const map = new Map();
      rows.forEach(r => {
        const k = (r.deptCode || '') + '|' + (r.accCode || r.accName);
        if (!map.has(k)) map.set(k, { name: r.accName, code: r.accCode, deptCode: r.deptCode, deptName: r.deptName, rows: [] });
        map.get(k).rows.push(r);
      });
      const items = [...map.values()].map((a, i) => {
        const ctrls = COST_CONTROL_ORDER.filter(c => a.rows.some(r => r.control === c));
        return { id: 'acc' + (i + 1), ...a, controls: ctrls, control: ctrls.find(c => a.rows.some(r => r.control === c && r.budget)) || ctrls[0] || 'month' };
      });
      return { year, items, skipped: allRows.length - rows.length };
    }
    function costShowBudgetResult(ok, html) {
      const el = document.getElementById('costBudgetResult');
      el.className = `mb-3 text-[12px] rounded-xl px-3 py-2 leading-relaxed ${ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`;
      el.innerHTML = html;
    }
    async function costApplyBudget() {
      const ta = document.getElementById('costBudgetTextarea');
      if (!ta.value.trim()) { showIosAutoToast('예산 데이터를 붙여넣어 주세요.'); return; }
      const { rows, errors } = costParseBudget(ta.value);
      if (rows.length === 0) {
        costShowBudgetResult(false, `적용할 수 있는 행이 없습니다.${errors.length ? '<br>' + errors.slice(0, 5).map(svEsc).join('<br>') : ''}`);
        return;
      }
      const { year, items, skipped } = costBuildItems(rows);
      const yearRows = rows.filter(r => r.y === year);
      // 기존 표시 카드 유지 : (부서|계정코드) → 같은 계정명 순으로 찾고, 없어진 계정은 '(삭제됨)'으로 남김
      const prevIdents = costViewsToIdents(costViews);
      const matched = costMatchViews(prevIdents, items);
      const nextViews = matched.views, nextGhosts = matched.ghosts;
      const nextIdents = [...nextViews].map(k => { const [id, c] = k.split('|'); const a = items.find(x => x.id === id); return costIdent(a) + '|' + c + '|' + a.name; })
        .concat(nextGhosts.map(g => `${g.dept}|${g.code}|${g.control}|${g.name}`));
      showBusy('예산 저장 중...');
      const res = await dbRun('예산 저장', async () => {
        const { error } = await supabaseClient.rpc('replace_cost_budget', { p_rows: yearRows.map(costRowToDb) });   // 기존 예산을 지우고 새로 저장 (한 번에 처리)
        if (error) throw error;
        await settingsSave([{ key: 'cost_views', value: nextIdents }]);
      });
      hideBusy();
      if (!res.ok) { costShowBudgetResult(false, 'Supabase 저장에 실패하여 예산이 적용되지 않았습니다. 알림 내용을 확인한 뒤 다시 시도해주세요.'); return; }
      costRows = yearRows; costItems = items; costFiscalYear = year; costViews = nextViews; costGhosts = nextGhosts;
      costState.overrides = {};
      ta.value = '';
      costUpdateBudgetStats();
      const extraParts = [];
      if (skipped) extraParts.push(`${year}년이 아닌 ${skipped}행은 제외했습니다.`);
      if (errors.length) extraParts.push(`<span class="font-semibold">오류로 제외된 ${errors.length}행</span><br>${errors.slice(0, 5).map(svEsc).join('<br>')}${errors.length > 5 ? '<br>…' : ''}`);
      const keepMsg = (nextViews.size || nextGhosts.length) ? ` 계정 항목관리 설정 ${nextViews.size}개는 그대로 유지했어요.${nextGhosts.length ? ` (새 예산에 없는 ${new Set(nextGhosts.map(g => g.name)).size}개 계정은 '(삭제됨)'으로 표시)` : ''}` : ` 홈화면에 표시할 계정과 통제(분기/월/년)는 '계정 항목관리'에서 선택하세요.`;
      costShowBudgetResult(errors.length === 0, `${year}년 ${costRows.length}행 · ${items.length}개 계정이 Supabase에 저장되었습니다.${keepMsg}${extraParts.length ? '<br>' + extraParts.join('<br>') : ''}`);
      showToastNotification('예산 적용 완료', `${items.length}개 계정이 저장되었습니다.`, 'success');
    }
    function costResetBudget() {
      const ta = document.getElementById('costBudgetTextarea');
      if (costItems.length === 0) {
        ta.value = ''; costUpdateBudgetStats(); document.getElementById('costBudgetResult').classList.add('hidden');
        return;
      }
      showConfirmModal(async () => {
        showBusy('초기화 중...');
        const res = await dbRun('예산 초기화', async () => {
          const { error } = await supabaseClient.rpc('replace_cost_budget', { p_rows: [] });
          if (error) throw error;
          const keep = costViewsToIdents(costViews);                      // 표시 설정은 남김 → 다시 업로드하면 이어서 적용
          await settingsSave([{ key: 'cost_views', value: keep }]);
          costGhosts = costMatchViews(keep, []).ghosts;
        });
        hideBusy();
        if (!res.ok) return;
        costRows = []; costItems = []; costViews = new Set(); costFiscalYear = null; costState.overrides = {};
        ta.value = ''; costUpdateBudgetStats();
        costShowBudgetResult(true, '업로드된 예산 데이터가 초기화되었습니다.');
        showToastNotification('초기화 완료', '업로드된 예산이 모두 초기화되었습니다.', 'info');
      }, '예산 초기화', `업로드된 예산 <strong>${costItems.length}개 계정</strong>이 삭제됩니다.<br><span style="color:#8E8E93;font-size:12px">계정 항목관리(사용 현황 표시) 설정은 남겨 두고, 다시 업로드하면 같은 계정에 그대로 적용됩니다.</span><br>계속하시겠습니까?`);
    }

    // ---------- 계정 항목관리 ----------
    let costPickQuery = '';
    function costPickFiltered() {
      const q = costPickQuery.trim().toLowerCase().replace(/\s+/g, '');
      if (!q) return costItems;
      return costItems.filter(a => {
        const hay = [a.name, a.code, a.deptCode, a.deptName, ...a.controls.map(c => COST_CONTROL_LABEL[c])].join('|').toLowerCase().replace(/\s+/g, '');
        return hay.includes(q);
      });
    }
    function costPickSearch(v, refocus) {
      costPickQuery = v || '';
      const inp = document.getElementById('costAccountSearch');
      if (inp && inp.value !== costPickQuery) inp.value = costPickQuery;
      if (refocus && inp) inp.focus();
      costRenderPickList();
    }
    function costRenderPickList() {
      const list = document.getElementById('costAccountPickList');
      const _shown = costPickFiltered();
      const _clr = document.getElementById('costAccountSearchClear'), _info = document.getElementById('costAccountSearchInfo');
      if (_clr) { _clr.classList.toggle('hidden', !costPickQuery); _clr.classList.toggle('flex', !!costPickQuery); }
      if (_info) { _info.classList.toggle('hidden', !costPickQuery || costItems.length === 0); _info.textContent = `검색 결과 ${_shown.length}개 / 전체 ${costItems.length}개`; }
      // 새 예산에 없는 계정 (전에 선택해 둔 설정) : '(삭제됨)' · 누르면 빼기
      const _gq = costPickQuery.trim().toLowerCase().replace(/\s+/g, '');
      const _gs = costDraftGhosts.filter(g => !_gq || (g.name + g.code).toLowerCase().replace(/\s+/g, '').includes(_gq));
      const _gByName = new Map(); _gs.forEach(g => { const k = g.dept + '|' + g.code; if (!_gByName.has(k)) _gByName.set(k, { ...g, controls: [] }); _gByName.get(k).controls.push(g.control); });
      const ghostHtml = [..._gByName.values()].map(g => `
          <div class="px-4 py-3 bg-gray-50/80">
            <div class="min-w-0 mb-2"><div class="text-[15px] font-semibold text-gray-400 truncate line-through decoration-gray-300">${svEsc(g.name)} <span class="no-underline text-[12px] font-bold text-[#FF3B30]" style="text-decoration:none">(삭제됨)</span></div>
              <div class="text-[12px] text-gray-400 font-mono truncate">${svEsc(g.code || '-')} · 지금 업로드된 예산에 없는 계정이에요 · 같은 이름의 계정이 다시 올라오면 자동으로 이어집니다</div></div>
            <div class="flex items-center gap-1.5 flex-wrap">${g.controls.map(c => `<span class="px-2.5 py-1 rounded-full text-[12px] font-bold border bg-gray-200 text-gray-500 border-gray-300">${COST_CONTROL_LABEL[c] || c}</span>`).join('')}
              <button type="button" onclick="costGhostRemove('${svEsc(g.dept)}','${svEsc(g.code)}')" class="ios-btn-tap px-2.5 py-1 rounded-full text-[12px] font-bold border border-red-200 text-[#FF3B30] bg-white">목록에서 빼기</button></div>
          </div>`).join('');
      if (costItems.length === 0) {
        list.innerHTML = `<div class="py-10 text-center text-xs text-gray-400">업로드된 계정이 없습니다.<br>먼저 '예산 업로드'를 진행해주세요.</div>` + ghostHtml;
      } else if (_shown.length === 0 && !ghostHtml) {
        list.innerHTML = `<div class="py-10 text-center text-xs text-gray-400">'${svEsc(costPickQuery)}'에 해당하는 계정이 없습니다.</div>`;
      } else {
        const multiDept = new Set(costItems.map(a => a.deptCode)).size > 1;
        list.innerHTML = _shown.map(a => {
          const chips = COST_CONTROL_ORDER.map(c => {
            const on = costDraftViews.has(a.id + '|' + c);
            return `<button type="button" onclick="costDraftToggle('${a.id}','${c}')" aria-pressed="${on}" class="ios-btn-tap px-2.5 py-1 rounded-full text-[12px] font-bold border transition-colors ${on ? 'bg-[#007AFF] text-white border-[#007AFF]' : 'bg-white text-gray-600 border-gray-300'}">${COST_CONTROL_LABEL[c]}${a.controls.includes(c) ? '' : '<span class="opacity-50">*</span>'}</button>`;
          }).join('');
          const annual = a.rows.reduce((t, r) => t + r.budget, 0);
          return `
          <div class="px-4 py-3 bg-white">
            <div class="min-w-0 mb-2">
              <div class="text-[15px] font-semibold text-gray-900 truncate">${svEsc(a.name)}</div>
              <div class="text-[12px] text-gray-500 font-mono truncate">${svEsc(a.code || '-')}${multiDept && a.deptName ? ' · ' + svEsc(a.deptName) : ''} · 업로드 통제: ${a.controls.length ? a.controls.map(c => COST_CONTROL_LABEL[c]).join(', ') : '없음'} · 연 예산 ${costFmt(annual)}</div>
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">${chips}</div>
          </div>`;
        }).join('') + ghostHtml + `<div class="px-4 py-2 bg-gray-50 text-[12px] text-gray-500">* 표시는 업로드에 없는 통제입니다. 선택하면 계정의 전체 행을 해당 통제 기준으로 집계합니다.</div>`;
      }
      const changed = costDraftViews.size !== costViews.size || [...costDraftViews].some(x => !costViews.has(x)) || costDraftGhosts.length !== costGhosts.length;
      document.getElementById('costSaveVisibleLabel').textContent = `저장 (사용 현황 카드 ${costDraftViews.size}개)${changed ? ' · 변경됨' : ''}`;
    }
    function costGhostRemove(dept, code) { costDraftGhosts = costDraftGhosts.filter(g => !(g.dept === dept && g.code === code)); costRenderPickList(); }
    function costDraftToggle(id, control) {
      const k = id + '|' + control;
      if (costDraftViews.has(k)) costDraftViews.delete(k); else costDraftViews.add(k);
      costRenderPickList();
    }
    function costDraftAll(on) {
      // 검색 중이면 검색된 계정에만 적용
      const targets = costPickFiltered();
      if (on) targets.forEach(a => costDraftViews.add(a.id + '|' + a.control));
      else targets.forEach(a => COST_CONTROL_ORDER.forEach(c => costDraftViews.delete(a.id + '|' + c)));
      costRenderPickList();
    }
    async function costSaveVisible() {
      if (costItems.length === 0 && costDraftGhosts.length === costGhosts.length) { showToastNotification('저장할 항목 없음', '먼저 예산 업로드를 진행해주세요.', 'warning'); return; }
      showBusy('저장 중...');
      const res = await dbRun('표시 설정 저장', async () => { await settingsSave([{ key: 'cost_views', value: costViewsToIdents(costDraftViews, costDraftGhosts) }]); });
      hideBusy();
      if (!res.ok) return;
      costViews = new Set(costDraftViews); costGhosts = costDraftGhosts.slice();
      costState.overrides = {};
      costRenderPickList();
      showToastNotification('저장 완료', `사용 현황에 ${costViews.size}개 카드가 표시됩니다.`, 'success');
    }
    const COST_TABS = { home: ['사용 현황', 'ph-chart-bar'], receipt: ['영수증 업로드', 'ph-receipt'], list: ['비용 정산 목록', 'ph-list-checks'], settings: ['설정', 'ph-gear'] };
    function switchCostTab(k) {
      Object.keys(COST_TABS).forEach(t => {
        const el = document.getElementById('costTab_' + t);
        if (el) el.classList.toggle('active', t === k);
      });
      const PANES = { home: 'costHomePane', receipt: 'costReceiptPane', list: 'costListPane', settings: 'costSettingsPane' };
      Object.entries(PANES).forEach(([t, id]) => document.getElementById(id).classList.toggle('hidden', t !== k));
      document.getElementById('costPlaceholderPane').classList.add('hidden');
      if (k === 'home') costRenderHome();
      else if (k === 'receipt') costRcInit();
      if (k !== 'receipt') costAiRelease();                         // 영수증 탭을 떠나면 판독기 메모리를 돌려줌
      else if (k === 'list') costRenderList();
      else if (k === 'settings') costSetView('menu');
    }

    function showCostView() {
      if (!(typeof navCanAny === 'function' ? navCanAny('menu-cost-') : (isLoggedIn && currentRole === 'office'))) {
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
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      document.getElementById('costViewArea').classList.remove('hidden');
      headerPageTitle.textContent = '비용관리';
      costState.period = 'm' + (new Date().getMonth() + 1);   // 이번 달 자동 매칭 (변경 가능)
      costState.overrides = {};
      switchCostTab('home');
      costReloadAll();
    }

