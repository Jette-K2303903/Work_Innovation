// 때때 도우미 (특이사항 등록 챗봇 · 홈페이지 전체 도우미 · 때때 개선함 · 때때 연결 설정) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // ==========================================
    // [특이사항 관리] 등록 도우미 챗봇 — 외부 AI 없이 규칙 + Supabase 자료로 동작
    //   문장에서 배송일 · 거래처 · 제품 · 수량 · 내용 · 주체 · 귀책 · 입고 · 자료등록 · 상세내용을 찾아
    //   초안 카드로 보여주고, '시트에 추가'를 누르면 저장 전 새 행으로 들어감 (저장 버튼으로 반영)
    // ==========================================
    const IB_CONTENT_BASE = ['파손', '누락', '오배송', '오출고', '수량 부족', '수량부족', '과입고', '유통기한', '이물질', '품질 불량', '품질불량', '온도 이탈', '온도이탈', '해동', '변질', '반품', '미입고', '미배송', '지연', '포장 불량', '포장불량', '라벨 오류', '교환'];
    const IB_UNITS = '개|ea|EA|박스|box|BOX|팩|pk|PK|봉|병|캔|kg|KG|g|입|ct|CT|판|통|묶음|세트|set|팔레트|plt|PLT';
    const IB_FILLER = new Set(['등록', '등록해줘', '등록해', '추가', '추가해줘', '해줘', '해주세요', '부탁', '부탁해', '건', '특이사항', '이슈', '문제', '발생', '있음', '있어', '좀', '제품', '거래처', '매장', '점포', '은', '는', '이', '가', '을', '를', '에서', '에', '의', '으로', '로', '하고', '및', '그리고', '그', '수량', '배송일', '날짜']);
    const ib = { open: false, draft: null, pending: null, msgs: [] };
    const ibEl = (id) => document.getElementById(id);
    const ibToday = (off = 0) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const ibFmtDate = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${+m[2]}/${+m[3]}(${'일월화수목금토'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})` : (v || '-'); };

    // 처음 열었을 때 추천 질문 (나중에 문구만 바꾸면 됨)
    const IB_SUGGESTIONS = [
      { label: '사진으로 특이사항 등록하기', action: 'photo' },
      { label: '문장으로 특이사항 등록하기', action: 'text' },
      { label: '부서활동비 얼마나 남았어?', action: 'say' },
      { label: '사용 방법 알려주세요', action: 'help' }
    ];

    // PC(넓은 화면) + 사무실 로그인일 때 어느 화면에서나 오른쪽 아래 때때 아이콘 표시
    function ibUpdateLauncher() {
      const on = isLoggedIn && currentRole === 'office';
      const l = ibEl('ibLauncher');
      l.classList.toggle('hidden', !on); l.classList.toggle('flex', on);
      if (!(isLoggedIn && currentRole === 'office') && ib.open) ibToggle(false);
    }
    window.addEventListener('resize', () => { try { ibUpdateLauncher(); } catch (e) {} });
    function ibToggle(force) {
      ib.open = force === undefined ? !ib.open : force;
      const pnl = ibEl('ibPanel');
      clearTimeout(ib.closeTimer);
      if (ib.open) { pnl.classList.remove('hidden', 'ib-panel-out'); pnl.classList.add('ib-panel-in'); }
      else if (!pnl.classList.contains('hidden')) { pnl.classList.remove('ib-panel-in'); pnl.classList.add('ib-panel-out'); ib.closeTimer = setTimeout(() => { pnl.classList.add('hidden'); pnl.classList.remove('ib-panel-out'); }, 190); }
      if (ib.open) {
        ibRender();
        ibRenderChips();
        setTimeout(() => ibEl('ibInput').focus(), 60);
      }
    }
    function ibReset() { ib.draft = null; ib.pending = null; ib.step = null; ib.photo = null; ib.guess = null; ib.msgs = []; ibRender(); ibRenderChips(); }
    function ibWelcome() { ib.msgs = []; ibRender(); ibRenderChips(); }
    function ibHelp() {
      ibBot(`<b>이렇게 쓰시면 돼요</b>
        <div class="mt-1.5 text-[13px] leading-relaxed">① 제품 사진을 복사해서 <b>Ctrl+V</b> (선택) → ② 때때가 보여 드린 유형이 맞는지 고르기 → ③ <b>배송일 · 매장명 · 제품명 · 수량 · 내용 · 상세내용 · 주체 · 귀책</b> 순서로 답하기 → ④ 정리 카드에서 <b>맞아요</b> 누르면 등록</div>
        <div class="mt-2 text-[12px] text-gray-500">사진 없이 문장으로만도 돼요.</div>
        <div class="mt-1 space-y-0.5 text-[13px] text-gray-700">
          <div>· 부산광안 김치 필라프 파손 2개</div>
          <div>· 내일 200577 P1 누락 3박스 귀책 센터</div>
          <div>· 11/12 광안 우유 유통기한, 상세: 12일자 입고분</div>
        </div>
        <div class="mt-2 text-[12px] text-gray-500">배송일을 말하지 않으면 오늘로 넣어요. 나중에 "수량 5", "귀책 기사", "날짜 어제"처럼 고칠 수 있어요.</div>
        <div class="mt-2.5 pt-2 border-t border-gray-200"><b class="text-[13px]">이런 것도 물어보세요</b>
          <div class="mt-1 space-y-0.5 text-[13px] text-gray-700">
            <div>· 부서활동비 얼마나 남았어? / 예산 잔액</div>
            <div>· 배차 부산광안 → 가는 기사님 · 도착 예정</div>
            <div>· 기사 홍길동 → 배송하는 매장 · 시간</div>
            <div>· 이번 주 파손 현황 / 부산광안 특이사항 몇 건</div>
            <div>· 상남점에 무슨 클레임 있었지? → 기간 · 매장 선택 → 설명</div>
            <div>· 상남점 배송 누가 갔어? → 날짜 선택 → 기사 이름</div>
            <div>· 이천 김치 출고 처리해줘 → 품목 · 출고일자 · 출고매장 → 처리</div>
            <div>· 출고 원복해줘 → 최근 출고에서 골라 되돌리기</div>
            <div>· 부산광안 주문 / 내일 부산광안 콜라 주문</div>
            <div>· 비용관리 열어줘 · 때때 버전 · 건의: …</div>
          </div></div>`);
    }
    function ibSuggest(action, label) {
      if (action === 'say') { ibSend(label); return; }
      ibPush('me', svEsc(label));
      if (action === 'photo') { ibBot('제품 사진을 복사해서 이 창에 <b>Ctrl+V</b> 하거나, 왼쪽 사진 버튼으로 골라 주세요. 때때가 어떤 문제인지 먼저 볼게요.'); ibEl('ibFile').click(); }
      else if (action === 'text') { ib.draft = ibNewDraft(); ibBot('순서대로 여쭤볼게요. 한 번에 말씀하셔도 돼요.<div class="mt-1 text-[12px] text-gray-500">예: 11/12 부산광안 김치 필라프 2개 파손, 귀책 기사</div>'); ibNext(); return; }
      else ibHelp();
      ibRenderChips();
    }
    // 때때 답은 '입력 중(점 바운스)'을 잠깐 보여준 뒤 단어가 차례로 나타나게 (사용자 말은 바로)
    function ibBotDelay(html) {
      if (window.__ibFast) return 0;
      const len = String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
      return Math.round(Math.min(1600, 650 + len * 7 + Math.random() * 250));
    }
    function ibPush(who, html, opts) {
      const m = { who, html };
      if (who === 'bot' && !(opts && opts.instant)) {
        const d = ibBotDelay(html);
        if (d > 0) {
          m.revealAt = Math.max(Date.now(), ib.lastReveal || 0) + d;
          ib.lastReveal = m.revealAt;
          setTimeout(() => { if (ib.msgs.includes(m)) ibRender(); }, m.revealAt - Date.now() + 10);
        }
        m.fx = !window.__ibFast;
      }
      ib.msgs.push(m); ibRender();
    }
    function ibWordFx(el, elapsed) {             // 단어마다 순서대로 페이드
      let i = 0;
      const walk = (node) => {
        [...node.childNodes].forEach(ch => {
          if (ch.nodeType === 3) {
            if (!ch.textContent.trim()) return;
            const frag = document.createDocumentFragment();
            ch.textContent.split(/(\s+)/).forEach(w => {
              if (!w) return;
              if (/^\s+$/.test(w)) { frag.appendChild(document.createTextNode(w)); return; }
              const sp = document.createElement('span'); sp.className = 'ib-w'; sp.textContent = w;
              sp.style.animationDelay = (Math.min(i++ * 32, 1100) - elapsed) + 'ms';
              frag.appendChild(sp);
            });
            ch.replaceWith(frag);
          } else if (ch.nodeType === 1 && !/^(INPUT|TEXTAREA|SELECT|IMG|SVG)$/i.test(ch.tagName)) {
            if (ch.tagName === 'BUTTON') { ch.style.animationDelay = (Math.min(i++ * 32, 1100) - elapsed) + 'ms'; ch.classList.add('ib-w'); return; }
            walk(ch);
          }
        });
      };
      walk(el);
    }

    const ibBot = (html) => ibPush('bot', html);
    function ibRender() {
      const list = ibEl('ibList');
      if (!ib.msgs.length) {                       // 첫 화면 : 인사 + 추천 질문
        list.innerHTML = `<div class="min-h-full flex flex-col justify-end pb-2 ib-pop">
            <h3 class="text-[26px] leading-[1.3] font-extrabold text-gray-900 tracking-tight">안녕하세요! 때때예요.<br>무엇을 도와드릴까요?</h3>
            <div class="mt-5 mb-2.5 flex items-center gap-1.5 text-[13px] font-semibold text-gray-500"><i class="ph-fill ph-sparkle text-[#007AFF]"></i>추천 질문</div>
            <div class="flex flex-col items-start gap-2">${IB_SUGGESTIONS.map((q, i) => `<button type="button" data-ib-suggest="${i}" style="animation-delay:${120 + i * 70}ms" class="ib-pop ios-btn-tap inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-blue-200 text-[14px] font-semibold text-[#007AFF] text-left shadow-sm active:bg-blue-50"><i class="ph-fill ph-sparkle text-[13px]"></i>${svEsc(q.label)}</button>`).join('')}</div>
          </div>`;
        return;
      }
      const now = Date.now();
      const vis = ib.msgs.filter(m => !m.revealAt || m.revealAt <= now);
      const waiting = vis.length < ib.msgs.length;
      let lastBot = -1; vis.forEach((m, i) => { if (m.who === 'bot') lastBot = i; });
      list.innerHTML = vis.map((m, i) => m.who === 'me'
        ? `<div class="flex justify-end ${!m.seen ? 'ib-new ib-me' : ''}"><div class="max-w-[80%] px-3.5 py-2.5 rounded-[20px] rounded-br-md bg-[#007AFF] text-white text-[14px] leading-snug break-words">${m.html}</div></div>`
        : `<div data-ib-mi="${i}" class="flex items-end gap-2 ${i < lastBot ? 'ib-old' : ''} ${!m.seen ? 'ib-new ib-bot' : ''}"><img src="assets/ttaettae-icon.svg" alt="" aria-hidden="true" class="w-8 h-8 flex-none rounded-full ring-2 ring-white shadow-sm"><div class="max-w-[82%] min-w-0 px-3.5 py-2.5 rounded-[20px] rounded-bl-md bg-white text-[14px] text-gray-900 leading-snug break-words shadow-sm">${m.html}</div></div>`).join('');
      vis.forEach((m, i) => {                      // 새 답 : 단어 페이드 (그리는 도중 다시 그려져도 이어서)
        if (m.who !== 'bot' || !m.fx) return;
        if (!m.fxAt) m.fxAt = now;
        const el = now - m.fxAt < 1500 ? list.querySelector(`[data-ib-mi="${i}"] > div:last-child`) : null;
        if (el) ibWordFx(el, now - m.fxAt); else m.fx = false;
      });
      vis.forEach(m => { m.seen = true; });
      if (ib.typing || waiting) list.insertAdjacentHTML('beforeend', `<div class="flex items-end gap-2 ib-new ib-bot"><img src="assets/ttaettae-icon.svg" alt="" aria-hidden="true" class="w-8 h-8 flex-none rounded-full ring-2 ring-white shadow-sm"><div class="px-4 py-3 rounded-[20px] rounded-bl-md bg-white shadow-sm flex gap-1" aria-label="때때가 입력 중"><span class="ib-dot"></span><span class="ib-dot"></span><span class="ib-dot"></span></div></div>`);
      requestAnimationFrame(() => { list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' }); });
    }
    function ibRenderChips() {
      const chips = !ib.msgs.length ? [] : ib.draft ? ['사진 넣기', '취소'] : ['사진 넣기', '도움말', '건의하기'];
      ibEl('ibChips').innerHTML = chips.map((c, i) => `<button type="button" data-ib-chip="${svEsc(c)}" style="animation-delay:${i * 40}ms" class="ib-pop ios-btn-tap flex-none px-3 py-1.5 rounded-full bg-white border border-blue-200 text-[12px] font-semibold text-[#007AFF] whitespace-nowrap">${svEsc(c.trim())}</button>`).join('');
    }

    // ---------- 문장 해석 ----------
    function ibParseDate(text) {
      const t = text;
      if (/모레/.test(t)) return { v: ibToday(2), m: '모레' };
      if (/(내일|명일)/.test(t)) return { v: ibToday(1), m: RegExp.$1 };
      if (/(어제|전일)/.test(t)) return { v: ibToday(-1), m: RegExp.$1 };
      if (/(오늘|금일|당일)/.test(t)) return { v: ibToday(0), m: RegExp.$1 };
      let m = t.match(/(20\d{2})[-.\/년\s]*(\d{1,2})[-.\/월\s]*(\d{1,2})일?/);
      if (m) return { v: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, m: m[0] };
      m = t.match(/(?<![\d])(\d{1,2})\s*(?:\/|월\s*|\.)\s*(\d{1,2})\s*일?(?![\d])/);
      if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
        const y = new Date().getFullYear();
        return { v: `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`, m: m[0] };
      }
      return null;
    }
    function ibContentList() { const l = (issueSheetOptions.content || []).filter(Boolean); return l.length ? l : IB_CONTENT_BASE.filter((x, i, a) => a.indexOf(x) === i); }
    function ibOptList(k) {
      if (k === 'content') return ibContentList().slice().sort((a, b) => b.length - a.length);     // 내용은 특이사항 양식 목록만
      return [...new Set(issueSheetOptions[k] || [])].sort((a, b) => b.length - a.length);
    }
    function ibReasonWords() {                                         // 사유(문제 모양) : 때때 유형 + 흔한 말 중 내용 목록에 없는 것
      const inList = new Set(ibContentList().map(ibNorm));
      return [...new Set(IB_LABELS.map(x => x[1]).concat(IB_CONTENT_BASE, ['찢어짐', '찌그러짐', '젖음', '샘', '누수', '터짐', '깨짐', '변형']))].filter(w => w && !inList.has(ibNorm(w))).sort((a, b) => b.length - a.length);
    }
    const ibDetailOf = (d) => [d._reason, d.detail].filter(Boolean).join('\n');
    // 문장 → 항목 (거래처·제품은 아직 후보 단어만)
    function ibParse(text) {
      let rest = ' ' + String(text || '').replace(/\s+/g, ' ').trim() + ' ';
      const f = {}, take = (str) => { rest = rest.replace(str, ' '); };
      // 상세내용 : "상세: ..." / "상세내용 ..." / "내용: ..."
      let m = rest.match(/상세(?:내용)?\s*[:：]?\s*(.+)$/);
      if (m) { f.detail = m[1].trim(); take(m[0]); }
      // 사유 → 내용(양식 목록) 순서로 먼저 찾음 ('오입고' 가 '입고' 라벨로 잘못 읽히지 않게)
      // 사유 (파손 또는 찢어짐 · 찌그러짐 등) → 상세내용
      for (const w of ibReasonWords()) {
        const mm = rest.match(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')));
        if (mm) { f.reason = w; take(mm[0]); break; }
      }
      // 내용 (문제 유형) : 목록에 있는 말
      for (const c of ibOptList('content')) {
        const cc = c.replace(/\s+/g, '\\s*');
        const mm = rest.match(new RegExp(cc));
        if (mm) { f.content = c; take(mm[0]); break; }
      }
      // 라벨이 붙은 항목 : "주체 센터", "귀책 기사", "입고 완료", "자료등록 O", "수량 3"
      [['subject', '주체'], ['fault', '귀책'], ['data_reg', '자료\\s*등록'], ['inbound', '입고']].forEach(([k, w]) => {
        let mm = rest.match(new RegExp(`${w}\\s*[:：은는이가]?\\s*([^\\s,]+)`));
        if (!mm) mm = rest.match(new RegExp(`([^\\s,]+)\\s*${w}(?![가-힣])`));
        if (mm && !/^(으로|로|은|는)$/.test(mm[1])) { f[k] = mm[1].replace(/(으로|로|은|는|이|가)$/, ''); take(mm[0]); }
      });
      // 날짜
      const d = ibParseDate(rest);
      if (d) { f.delivery_date = d.v; take(d.m); }
      // 수량
      m = rest.match(new RegExp(`수량\\s*[:：]?\\s*(\\d+(?:\\.\\d+)?)\\s*(${IB_UNITS})?`)) || rest.match(new RegExp(`(?<![\\w가-힣])(\\d+(?:\\.\\d+)?)\\s*(${IB_UNITS})(?![a-zA-Z])`));
      if (m) { f.qty = m[1]; take(m[0]); }
      // 주체/귀책 목록에 있는 말이 단독으로 있으면 (예: "기사 귀책" 은 위에서 처리)
      // 남은 단어 = 거래처/제품 후보
      const words = rest.replace(/[,，.。!?~]/g, ' ').split(' ').map(w => w.trim().replace(/(에서|으로|에게|의|을|를|은|는|이|가|에|로)$/, '')).filter(w => w && !IB_FILLER.has(w));
      f._words = words;
      f._rest = rest;
      return f;
    }

    // ---------- 자료에서 거래처 · 제품 찾기 ----------
    async function ibFindStores(word, date) {
      const out = new Map();
      const add = (code, name, sub) => { if (name && !out.has(code + '|' + name)) out.set(code + '|' + name, { code: code || '', name, sub: sub || '' }); };
      if (/^\d{3,}$/.test(word)) {
        let q = supabaseClient.from('dispatch_data').select('business_code,business_name,main_center').eq('business_code', word);
        if (date) q = q.eq('delivery_date', date);
        const { data } = await q.limit(5);
        (data || []).forEach(r => add(r.business_code, r.business_name, r.main_center));
        if (!out.size) { const r = await supabaseClient.from('store_master').select('store_code,store_name,client_name').eq('store_code', word).limit(5); (r.data || []).forEach(x => add(x.store_code, x.store_name, x.client_name)); }
        return [...out.values()];
      }
      if (word.length < 2) return [];
      const like = `%${homeLikeEsc(word)}%`;
      let q = supabaseClient.from('dispatch_data').select('business_code,business_name,main_center').ilike('business_name', like);
      if (date) q = q.eq('delivery_date', date);
      const { data } = await q.limit(100);
      (data || []).forEach(r => add(r.business_code, r.business_name, r.main_center));
      if (!out.size) { const r = await supabaseClient.from('store_master').select('store_code,store_name,client_name').ilike('store_name', like).limit(50); (r.data || []).forEach(x => add(x.store_code, x.store_name, x.client_name)); }
      return [...out.values()];
    }
    async function ibFindProducts(words, date, store) {
      // 여러 단어 조합으로 검색 (예: "김치 필라프")
      const tries = [];
      for (let n = Math.min(3, words.length); n >= 1; n--) for (let i = 0; i + n <= words.length; i++) tries.push(words.slice(i, i + n));
      for (const ws of tries) {
        const out = new Map();
        const add = (code, name, sub) => { if (name && !out.has(code)) out.set(code, { code: code || '', name, sub: sub || '', used: ws }); };
        if (ws.length === 1 && /^[A-Za-z]*\d+[A-Za-z\d-]*$/.test(ws[0])) {
          const c = ws[0];
          const get = async (useStore) => { let q = supabaseClient.from('order_data').select('product_code,product_name,temperature').eq('product_code', c); if (date) q = q.eq('delivery_date', date); if (useStore) q = q.eq('store_code', store); const { data } = await q.limit(3); return data || []; };
          let rows = store ? await get(true) : []; if (!rows.length) rows = await get(false);
          rows.forEach(r => add(r.product_code, r.product_name, r.temperature));
          if (!out.size) { const r = await supabaseClient.from('product_master').select('product_code,product_name,temperature').eq('product_code', c).limit(3); (r.data || []).forEach(x => add(x.product_code, x.product_name, x.temperature)); }
        } else {
          const pat = '%' + ws.map(w => homeLikeEsc(w)).join('%') + '%';
          if (ws.join('').length < 2) continue;
          const get = async (useStore) => { let q = supabaseClient.from('order_data').select('product_code,product_name,temperature').ilike('product_name', pat); if (date) q = q.eq('delivery_date', date); if (useStore) q = q.eq('store_code', store); const { data } = await q.limit(200); return data || []; };
          let rows = store ? await get(true) : []; if (!rows.length) rows = await get(false);
          rows.forEach(r => add(r.product_code, r.product_name, r.temperature));
          if (!out.size) { const r = await supabaseClient.from('product_master').select('product_code,product_name,temperature').ilike('product_name', pat).limit(50); (r.data || []).forEach(x => add(x.product_code, x.product_name, x.temperature)); }
        }
        if (out.size) return [...out.values()];
      }
      return [];
    }

    // ---------- 대화 : 배송일 → 매장명 → 제품명 → 수량 → 내용 → 상세내용 → 주체 → 귀책 순서로 받기 ----------
    //  · 매장명 · 제품명은 그 배송일의 배차 업로드 · 주문 업로드에서 찾고, 딱 맞지 않으면 비슷한 목록에서 고르게 함
    //  · 제품을 쉼표로 여러 개 말하면(김치 필라프 1개, 코카콜라 1박스 …) 제품별로 각 행을 만듦
    //  · 마지막에 정리 카드 → '맞아요'를 누르면 바로 저장(업로드)
    const IB_ORDER = ['delivery_date', 'store', 'product', 'qty', 'content', 'detail', 'subject', 'fault'];
    const IB_FIELD_KO = { delivery_date: '배송일', store: '매장명', product: '제품명', qty: '수량', content: '내용', detail: '상세내용', subject: '주체', fault: '귀책' };
    const IB_OPTIONAL = new Set(['qty', 'detail', 'subject', 'fault']);
    const ibCache = { dates: null, stores: new Map(), products: new Map(), dispatch: new Map() };
    function ibHas(d, f) {
      const skip = d._skip || {};
      if (f === 'delivery_date') return !!d._dateOk;
      if (f === 'store') return !!d.store_name;
      if (f === 'product') return d.items ? d.items.every(it => it.product_name) : !!d.product_name;
      if (f === 'qty') return d.items ? d.items.every(it => it.qty || it.qtySkip) : (!!d.qty || !!skip.qty);
      return !!d[f] || !!skip[f];
    }
    function ibNewDraft() { return { delivery_date: '', _skip: {} }; }
    async function ibRecentDates() {            // 최근 배차 업로드 배송일 (최대 4개)
      if (ibCache.dates) return ibCache.dates;
      const set = new Set();
      try {
        const { data } = await supabaseClient.from('dispatch_data').select('delivery_date').order('delivery_date', { ascending: false }).limit(3000);
        (data || []).forEach(r => r.delivery_date && set.size < 4 && set.add(r.delivery_date));
      } catch (e) {}
      ibCache.dates = [...set];
      return ibCache.dates;
    }
    async function ibStoresOn(date) {           // 그 배송일의 매장 (배차 업로드 + 주문 업로드)
      if (ibCache.stores.has(date)) return ibCache.stores.get(date);
      const map = new Map();
      try {
        const d = await supabaseClient.from('dispatch_data').select('business_code,business_name,main_center,center_name').eq('delivery_date', date).limit(5000);
        (d.data || []).forEach(r => { if (r.business_name) map.set((r.business_code || '') + '|' + r.business_name, { code: r.business_code || '', name: r.business_name, sub: r.main_center || r.center_name || '' }); });
        const o = await supabaseClient.from('order_data').select('store_code,store_name,center_name').eq('delivery_date', date).limit(20000);
        (o.data || []).forEach(r => { const k = (r.store_code || '') + '|' + r.store_name; if (r.store_name && !map.has(k)) map.set(k, { code: r.store_code || '', name: r.store_name, sub: r.center_name || '' }); });
      } catch (e) {}
      const list = [...map.values()];
      ibCache.stores.set(date, list);
      return list;
    }
    async function ibProductsOn(date, store) {  // 그 배송일의 주문 제품 (매장이 정해졌으면 그 매장 주문)
      const key = date + '|' + (store || '');
      if (ibCache.products.has(key)) return ibCache.products.get(key);
      const map = new Map();
      try {
        let q = supabaseClient.from('order_data').select('product_code,product_name,temperature,unit').eq('delivery_date', date);
        if (store) q = q.eq('store_code', store);
        const { data } = await q.limit(20000);
        (data || []).forEach(r => { if (r.product_name && !map.has(r.product_code || r.product_name)) map.set(r.product_code || r.product_name, { code: r.product_code || '', name: r.product_name, sub: [r.temperature, r.unit].filter(Boolean).join(' · ') }); });
      } catch (e) {}
      const list = [...map.values()];
      ibCache.products.set(key, list);
      return list;
    }
    // 비슷한 정도 (포함 여부 + 두 글자 묶음 겹침)
    const ibNorm = (v) => String(v || '').toLowerCase().replace(/[\s()\[\]_\-·.,/]/g, '');
    function ibScore(q, item) {
      const a = ibNorm(q), b = ibNorm(item.name);
      if (!a) return 0;
      if (item.code && ibNorm(item.code) === a) return 100;
      if (a === b) return 99;
      if (b.includes(a)) return 80 + Math.min(10, a.length);
      const bi = (s) => { const out = new Set(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); return out; };
      const A = bi(a), B = bi(b);
      if (!A.size || !B.size) return 0;
      let hit = 0; A.forEach(x => { if (B.has(x)) hit++; });
      return Math.round(60 * (2 * hit) / (A.size + B.size));
    }
    function ibRank(q, list, limit = 6) {
      return list.map(it => ({ it, s: ibScore(q, it) })).filter(x => x.s >= 20).sort((x, y) => y.s - x.s).slice(0, limit);
    }
    function ibBtn(attrs, label, primary) {
      return `<button type="button" ${attrs} class="ios-btn-tap ib-pop px-3 py-1.5 rounded-full ${primary ? 'bg-[#007AFF] text-white' : 'bg-white border border-blue-200 text-[#007AFF]'} text-[13px] font-semibold">${label}</button>`;
    }
    const ibItemName = (i) => `${i + 1}번째 제품`;
    // 다음에 받을 항목을 물어봄
    async function ibNext() {
      const d = ib.draft || (ib.draft = ibNewDraft());
      const f = IB_ORDER.find(x => !ibHas(d, x));
      ib.step = f || 'confirm';
      ib.pending = null;
      ibRenderChips();
      if (!f) { ibConfirm(); return; }
      if (f === 'delivery_date') {
        const dates = await ibRecentDates();
        const opts = [...new Set([ibToday(0)].concat(dates))].slice(0, 5);
        ibBot(`<b>배송일</b>이 언제인가요?<div class="mt-2 flex flex-wrap gap-1.5">${opts.map(v => ibBtn(`data-ib-ans="${v}"`, ibFmtDate(v) + (v === ibToday(0) ? ' 오늘' : dates[0] === v ? ' 최신 배차' : ''))).join('')}</div><div class="mt-1.5 text-[12px] text-gray-500">"어제", "11/12"처럼 입력해도 돼요.</div>`);
      } else if (f === 'store') {
        if (d._words && d._words.length && await ibTryStoreWords()) return;
        ibBot(`<b>매장명</b>을 알려 주세요. <span class="text-gray-400 text-[12px]">(${ibFmtDate(d.delivery_date)} 배차 · 주문 기준)</span>`);
      } else if (f === 'product') {
        if (d.items) {
          const i = d.items.findIndex(it => !it.product_name);
          ib.curItem = i;
          const it = d.items[i];
          if (it.words && it.words.length) { const w = it.words.join(' '); it.words = []; if (await ibAnswerProduct(w, true, i)) return; }
          ibBot(`<b>${ibItemName(i)}</b>의 제품명을 알려 주세요. <span class="text-gray-400 text-[12px]">(${svEsc(d.store_name)} · ${ibFmtDate(d.delivery_date)} 주문 기준)</span>`);
          return;
        }
        if (d._words && d._words.length && await ibTryProductWords()) return;
        ibBot(`<b>제품명</b>을 알려 주세요. <span class="text-gray-400 text-[12px]">(${svEsc(d.store_name)} · ${ibFmtDate(d.delivery_date)} 주문 기준)</span>`);
      } else if (f === 'qty') {
        const label = d.items ? (() => { const i = d.items.findIndex(it => !(it.qty || it.qtySkip)); ib.curItem = i; return `<b>${svEsc(d.items[i].product_name)}</b>의 수량`; })() : '<b>수량</b>';
        ibBot(`${label}은 몇 개인가요?<div class="mt-2 flex flex-wrap gap-1.5">${['1', '2', '3', '5'].map(v => ibBtn(`data-ib-ans="${v}"`, v)).join('')}${ibBtn('data-ib-ans="__skip"', '모름 · 건너뛰기')}</div>`);
      } else if (f === 'content') {
        const opts = ibContentList();
        ibBot(`<b>내용</b>(문제 유형)을 골라 주세요.<div class="mt-2 flex flex-wrap gap-1.5">${opts.map(v => ibBtn(`data-ib-ans="${svEsc(v)}"`, svEsc(v))).join('')}</div><div class="mt-1.5 text-[12px] text-gray-500">목록에 없으면 직접 입력해 주세요.</div>`);
      } else if (f === 'detail') {
        ibBot(`<b>상세내용</b>이 있으면 적어 주세요.<div class="mt-2">${ibBtn('data-ib-ans="__skip"', '없음')}</div>`);
      } else if (f === 'subject' || f === 'fault') {
        const opts = (issueSheetOptions[f] || []).slice(0, 10);
        ibBot(`<b>${IB_FIELD_KO[f]}</b>${f === 'subject' ? '는' : '은'} 누구인가요?<div class="mt-2 flex flex-wrap gap-1.5">${opts.map(v => ibBtn(`data-ib-ans="${svEsc(v)}"`, svEsc(v))).join('')}${ibBtn('data-ib-ans="__skip"', '모름 · 건너뛰기')}</div>`);
      }
    }
    // 문장 안에 있던 단어로 매장 · 제품 먼저 찾아보기
    async function ibTryStoreWords() {
      const d = ib.draft, list = await ibStoresOn(d.delivery_date);
      let best = null;
      for (const w of d._words) {
        const r = ibRank(w, list, 6);
        if (!r.length) continue;
        if (r[0].s >= 99 || (r.length === 1 && r[0].s >= 80)) { best = { pick: r[0].it, w }; break; }
        if (!best) best = { cands: r, w };
      }
      if (!best) return false;
      d._words = d._words.filter(x => x !== best.w);
      if (d.items && d.items[0]) d.items[0].words = (d.items[0].words || []).filter(x => x !== best.w);
      if (best.pick) { d.store_code = best.pick.code; d.store_name = best.pick.name; await ibNext(); return true; }
      ibAskPick('store', best.cands.map(x => x.it), best.w);
      return true;
    }
    async function ibTryProductWords() {
      const d = ib.draft, words = d._words.slice();
      d._words = [];
      return await ibAnswerProduct(words.join(' '), true);
    }
    function ibAskPick(kind, items, typed, idx, onPick, noun) {
      ib.pending = { kind, items, typed, idx, onPick };
      const d = ib.draft;
      const what = noun || (kind === 'store' ? '매장' : kind === 'product' ? '제품' : '항목');
      const base = d && d.delivery_date && (kind === 'store' || kind === 'product') ? ` <span class="text-gray-400 text-[12px]">(${ibFmtDate(d.delivery_date)} 기준)</span>` : '';
      ibBot(`${typed ? `'${svEsc(typed)}'${ibJosaWa(typed)} 딱 맞는 ${what}이 없어서 비슷한 목록을 찾았어요.` : `${what} 후보가 여러 개예요.`} 골라 주세요${base}
        <div class="mt-2 space-y-1">${items.map((it, i) => `<button type="button" data-ib-pick="${i}" class="ios-btn-tap ib-pop w-full flex items-center gap-2 px-2.5 py-2 rounded-xl border border-gray-200 bg-gray-50 hover:bg-blue-50 text-left" style="animation-delay:${i * 35}ms"><span class="w-5 h-5 flex-none rounded-full bg-[#007AFF] text-white text-[12px] font-bold flex items-center justify-center">${i + 1}</span><span class="flex-1 min-w-0 truncate font-semibold">${svEsc(it.name)}</span><span class="font-mono text-[12px] text-[#007AFF] flex-none">${svEsc(it.code || it.sub || '')}</span></button>`).join('')}
        ${typed && (kind === 'store' || kind === 'product') ? `<button type="button" data-ib-pick="manual" class="ios-btn-tap w-full px-2.5 py-2 rounded-xl border border-dashed border-gray-300 text-left text-[13px] text-gray-600">목록에 없음 · '${svEsc(typed)}' 그대로 쓰기</button>` : ''}</div>`);
    }
    async function ibApplyPick(kind, it, pend) {
      pend = pend || {};
      if (kind === 'choice') { ibPush('me', svEsc(it.name)); if (pend.onPick) await pend.onPick(it); return; }
      const d = ib.draft || (ib.draft = ibNewDraft());
      if (kind === 'store') { d.store_code = it.code || ''; d.store_name = it.name; }
      else if (d.items && pend.idx != null && d.items[pend.idx]) { d.items[pend.idx].product_code = it.code || ''; d.items[pend.idx].product_name = it.name; }
      else { d.product_code = it.code || ''; d.product_name = it.name; }
      ibPush('me', svEsc(it.name));
      ib.pending = null;
      await ibNext();
    }
    // ----- 단계별 답 처리 -----
    async function ibAnswerStore(text) {
      const d = ib.draft, list = await ibStoresOn(d.delivery_date);
      const r = ibRank(text, list, 6);
      if (r.length && r[0].s >= 99) { d.store_code = r[0].it.code; d.store_name = r[0].it.name; await ibNext(); return; }
      if (r.length) { ibAskPick('store', r.map(x => x.it), text); return; }
      ib.pending = { kind: 'store', items: [], typed: text };
      ibBot(`${ibFmtDate(d.delivery_date)} 배차 · 주문 자료에서 '${svEsc(text)}'${ibJosaWa(text)} 비슷한 매장을 찾지 못했어요. 다시 입력하거나 그대로 쓸까요?<div class="mt-2">${ibBtn('data-ib-pick="manual"', `'${svEsc(text)}' 그대로 쓰기`)}</div>`);
    }
    async function ibAnswerProduct(text, quiet, idx) {
      const d = ib.draft;
      const target = idx != null && d.items ? d.items[idx] : d;
      let list = await ibProductsOn(d.delivery_date, d.store_code);
      let r = ibRank(text, list, 6);
      if (!r.length && d.store_code) { list = await ibProductsOn(d.delivery_date, ''); r = ibRank(text, list, 6); }
      if (r.length && r[0].s >= 99) { target.product_code = r[0].it.code; target.product_name = r[0].it.name; await ibNext(); return true; }
      if (r.length) { ibAskPick('product', r.map(x => x.it), text, idx); return true; }
      if (quiet) return false;
      ib.pending = { kind: 'product', items: [], typed: text, idx };
      ibBot(`${ibFmtDate(d.delivery_date)} 주문 자료에서 '${svEsc(text)}'${ibJosaWa(text)} 비슷한 제품을 찾지 못했어요. 다시 입력하거나 그대로 쓸까요?<div class="mt-2">${ibBtn('data-ib-pick="manual"', `'${svEsc(text)}' 그대로 쓰기`)}</div>`);
      return true;
    }
    async function ibAnswer(step, text) {
      const d = ib.draft;
      const skip = text === '__skip' || /^(없음|없어|모름|몰라|건너뛰기|패스|-)$/.test(text);
      if (step === 'delivery_date') {
        const dt = ibParseDate(text) || (/^\d{4}-\d{2}-\d{2}$/.test(text) ? { v: text } : null);
        if (!dt) { ibBot('날짜를 알아듣지 못했어요. "오늘", "어제", "11/12"처럼 입력해 주세요.'); return; }
        d.delivery_date = dt.v; d._dateOk = true;
      } else if (step === 'store') { if (skip) { ibBot('매장명은 꼭 필요해요. 알려 주세요.'); return; } await ibAnswerStore(text); return; }
      else if (step === 'product') { if (skip) { ibBot('제품명은 꼭 필요해요. 알려 주세요.'); return; } await ibAnswerProduct(text, false, d.items ? ib.curItem : null); return; }
      else if (step === 'qty') {
        const target = d.items ? d.items[ib.curItem] : null;
        if (skip) { if (target) target.qtySkip = true; else d._skip.qty = true; }
        else { const m = text.match(/\d+(?:\.\d+)?/); if (!m) { ibBot('숫자로 알려 주세요. (모르면 "건너뛰기")'); return; } if (target) target.qty = m[0]; else d.qty = m[0]; }
      } else if (step === 'content') {
        if (skip) { ibBot('내용은 꼭 필요해요. 골라 주세요.'); return; }
        const list = ibContentList(), exact = list.find(c => ibNorm(c) === ibNorm(text));
        if (exact) d.content = exact;
        else {
          const r = ibRank(text, list.map(c => ({ name: c, code: '' })), 6);
          if (r.length && r[0].s >= 80 && (r.length === 1 || r[0].s - r[1].s >= 10)) d.content = r[0].it.name;
          else if (r.length) { ibAskPick('choice', r.map(x => x.it), text, null, async (it) => { d.content = it.name; await ibNext(); }, '내용'); return; }
          else {                                                       // 목록에 없는 말 = 사유 → 상세내용에 넣고 내용은 다시 고르기
            d._reason = [d._reason, text].filter(Boolean).join(', ');
            ibBot(`'${svEsc(text)}'${ibJosaRo(text) === '로' ? '는' : '은'} 특이사항 양식의 내용 목록에 없어서 <b>상세내용(사유)</b>에 넣었어요.`);
          }
        }
      }
      else if (step === 'detail' || step === 'subject' || step === 'fault') { if (skip) d._skip[step] = true; else d[step] = text; }
      await ibNext();
    }
    // ----- 정리 카드 → 맞아요 = 저장 -----
    function ibConfirm() {
      const d = ib.draft;
      ib.step = 'confirm';
      const row = (f, label, v) => `<div class="flex items-start gap-2 py-1 border-b border-gray-200/70 last:border-0"><span class="w-[58px] flex-none text-gray-400">${label}</span><span class="flex-1 min-w-0 break-words ${v ? 'font-semibold text-gray-900' : 'text-gray-300'}">${v || '-'}</span><button type="button" data-ib-edit="${f}" class="ios-btn-tap flex-none text-[12px] font-semibold text-[#007AFF]">수정</button></div>`;
      const products = d.items
        ? d.items.map((it, i) => `<div>${i + 1}. ${svEsc(it.product_name)}${it.product_code ? ` <span class="text-gray-400 font-normal">(${svEsc(it.product_code)})</span>` : ''} <span class="text-[#007AFF]">× ${svEsc(it.qty || '-')}</span></div>`).join('')
        : (d.product_name ? svEsc(d.product_name) + (d.product_code ? ` <span class="text-gray-400 font-normal">(${svEsc(d.product_code)})</span>` : '') : '');
      const photos = (d._photos || []).filter(p => p.recordId).length;
      ibBot(`<b>이대로 등록할까요?</b>${d.items ? ` <span class="text-[12px] text-gray-500">제품 ${d.items.length}개 → ${d.items.length}행</span>` : ''}
        <div class="mt-1.5 px-3 py-1.5 rounded-2xl bg-[#F2F2F7] text-[13px]">
          ${row('delivery_date', '배송일', svEsc(ibFmtDate(d.delivery_date)))}
          ${row('store', '매장명', d.store_name ? svEsc(d.store_name) + (d.store_code ? ` <span class="text-gray-400 font-normal">(${svEsc(d.store_code)})</span>` : '') : '')}
          ${row('product', '제품명', products)}
          ${d.items ? '' : row('qty', '수량', svEsc(d.qty || ''))}${row('content', '내용', svEsc(d.content || ''))}${row('detail', '상세내용', svEsc(ibDetailOf(d)).replace(/\n/g, ' / '))}
          ${row('subject', '주체', svEsc(d.subject || ''))}${row('fault', '귀책', svEsc(d.fault || ''))}
        </div>
        ${photos ? `<div class="mt-1 text-[12px] text-gray-500">사진 ${photos}장이 함께 저장돼요.</div>` : ''}
        <div class="mt-2 grid grid-cols-2 gap-1.5">
          <button type="button" data-ib-ans="__yes" class="ios-btn-tap py-2 rounded-xl bg-[#007AFF] text-white text-[13px] font-bold">맞아요, 등록</button>
          <button type="button" data-ib-ans="__cancel" class="ios-btn-tap py-2 rounded-xl bg-white border border-gray-300 text-gray-700 text-[13px] font-semibold">취소</button>
        </div>`);
      ibRenderChips();
    }
    function ibEditField(f) {
      const d = ib.draft; if (!d) return;
      if (f === 'delivery_date') { d._dateOk = false; }
      else if (f === 'store') { d.store_code = ''; d.store_name = ''; d.product_code = ''; d.product_name = ''; if (d.items) d.items.forEach(it => { it.product_code = ''; it.product_name = ''; it.words = []; }); }
      else if (f === 'product') { d.product_code = ''; d.product_name = ''; if (d.items) d.items.forEach(it => { it.product_code = ''; it.product_name = ''; it.words = []; }); }
      else if (f === 'qty' && d.items) { d.items.forEach(it => { it.qty = ''; it.qtySkip = false; }); }
      else { d[f] = ''; if (d._skip) delete d._skip[f]; }
      ibPush('me', `${IB_FIELD_KO[f]} 수정`);
      ibNext();               // 수정한 항목만 다시 묻고, 나머지는 그대로 둔 채 정리 카드로 돌아옴
    }
    // 문장 → 등록 초안 (제품이 여러 개면 제품별 항목으로 나눔)
    function ibSentenceToDraft(t) {
      const f = ibParse(t);
      const d = ib.draft || (ib.draft = ibNewDraft());
      if (f.delivery_date) { d.delivery_date = f.delivery_date; d._dateOk = true; }
      ['content', 'detail', 'subject', 'fault'].forEach(k => { if (f[k]) d[k] = f[k]; });
      if (f.reason) d._reason = f.reason;
      // 제품 구분은 원래 문장을 쉼표 등으로 나눠서 (각 조각의 수량을 지키기 위해) — 조각마다 날짜 · 내용 · 귀책 같은 공통 정보는 빠짐
      const segs = String(t || '').split(/[,，]|\s\/\s|\s(?:및|그리고|하고|랑)\s/).map(x => x.trim()).filter(x => x && ibParse(x)._words.length);
      if (segs.length >= 2) {
        d.items = segs.map(seg => { const g = ibParse(seg); return { words: g._words, qty: g.qty || '', product_code: '', product_name: '' }; });
        d._words = d.items[0].words.slice();
        delete d.qty;
      } else {
        if (f.qty) d.qty = f.qty;
        d._words = f._words || [];
      }
    }

    // ========== 홈페이지 전체 도우미 : 질문 종류 판단 → 자료에서 찾아 답변 ==========
    //  확실하면 바로 답하고, 비슷하기만 하면 "○○ 맞나요?"로 확인한 뒤 답함
    function ibIntent(t) {
      const issueWords = (issueSheetOptions.content || []).concat(IB_CONTENT_BASE);
      if (/(원복|복구|되돌|출고\s*취소|차감\s*취소|출고\s*한\s*거\s*취소)/.test(t)) return 'undoout';
      if (/(차감|출고\s*(처리|해|할|하자|등록|시켜|하기)|출고해)/.test(t) || (/출고/.test(t) && /(웰스토리|유통물류|원앤원|오산|이천|목록|리스트|탭)/.test(t))) return 'tabout';
      if (/(누가\s*(갔|가|배송|배달)|배송\s*누가|기사님?\s*(누구|이름)|누가\s*기사)/.test(t) && !/^\s*기사\s/.test(t)) return 'whodrove';
      if (/(클레임|컴플레인|이슈|문제|불량)/.test(t) && !/등록|접수\s*해/.test(t) && !/\d+\s*(개|박스|ea|봉|팩)/i.test(t)) return 'claim';
      if (/(무슨|어떤|뭐)\s*(특이사항|일)/.test(t) || /특이사항.*(있었|뭐|무슨|알려|보고|요약)/.test(t)) return 'claim';
      if (/(현황|통계|집계|몇\s*건|건수|얼마나\s*있|요약)/.test(t) && !/등록|접수/.test(t)) return 'stats';
      if (/주문|출고/.test(t) && !/특이사항|등록/.test(t)) return 'order';
      if (/^\s*(기사|배차)(\s|$)|기사님?\s*(누구|어디)|배송\s*(가는|하는)|배송지|가는\s*기사/.test(t)) return 'dispatch';
      if (/등록|특이사항|접수/.test(t) || issueWords.some(w => w && t.includes(w)) || new RegExp(`\\d+\\s*(${IB_UNITS})`).test(t)) return 'register';
      if (/예산|잔액|잔여|남았|남은|남아|얼마나\s*썼|사용(금)?액|활동비|추진비|소모품비|비용/.test(t)) return 'budget';
      if (/(기사|배차|차량|도착|출발)/.test(t) && !/귀책|주체/.test(t)) return 'dispatch';
      if (/연락처|전화번호|전화|번호/.test(t)) return 'contact';
      return null;
    }
    const ibStrip = (t, re) => t.replace(re, ' ').replace(/[?？!.~]/g, ' ').replace(/\s+/g, ' ').trim();
    function ibYesNo(question, onYes, onNo) {
      ib.ask = { onYes, onNo };
      ibBot(`${question}<div class="mt-2 flex gap-1.5">${ibBtn('data-ib-ans="__ok"', '네, 맞아요', true)}${ibBtn('data-ib-ans="__no"', '아니요')}</div>`);
    }
    // 예산 (비용관리와 같은 계산)
    async function ibSkillBudget(t) {
      if (!costItems.length) { try { await Promise.all([costBudgetLoad(), costReceiptsLoad()]); } catch (e) {} }
      if (!costItems.length) { ibBot('비용관리에 예산 자료가 아직 없어요. 비용관리 &gt; 예산 업로드를 먼저 해 주세요.'); return; }
      const q = ibStrip(t, /(얼마나|얼마|남았(어|지|나|니|어요|나요)?|남은|남아\s*있어|잔액|잔여|예산|사용(금)?액|썼(어|지)?|알려\s*줘|알려|좀|현재|지금|이번\s*(달|분기)?|은|는|이|가|요)/g);
      const list = costItems.map(a => ({ code: '', name: a.name, acc: a }));
      if (!q) { await ibBudgetPicker(); return; }
      const r = ibRank(q, list, 5);
      if (r.length && (r[0].s >= 99 || (r[0].s >= 80 && (r.length === 1 || r[1].s < 80)))) { ibBudgetAnswer(r[0].it.acc); return; }
      if (r.length && r[0].s >= 40) { ibYesNo(`<b>${svEsc(r[0].it.name)}</b> 맞나요?`, () => ibBudgetAnswer(r[0].it.acc), () => r.length > 1 ? ibAskPick('choice', r.slice(1).map(x => ({ name: x.it.name, acc: x.it.acc })), '', null, (it) => ibBudgetAnswer(it.acc)) : ibBot('계정 이름을 다시 알려 주세요.')); return; }
      await ibBudgetPicker(`'${svEsc(q)}' 계정을 찾지 못했어요. 목록에서 고르거나 검색해 주세요.`);
    }
    function ibBudgetAnswer(acc) {
      const vis = costVisibleItems().find(v => v.acc.id === acc.id);
      const control = vis ? vis.control : ((acc.rows || []).find(r => r.control) || {}).control || 'month';
      const v = costAccountView({ acc, control, key: acc.id + '|' + control });
      const pct = v.budget > 0 ? Math.round(v.used / v.budget * 100) : 0;
      ibBot(`<b>${svEsc(acc.name)}</b> <span class="text-[12px] text-gray-500">${COST_CONTROL_LABEL[control] || ''} · ${svEsc(v.label)}</span>
        <div class="mt-1.5 text-[22px] font-extrabold tracking-tight ${v.remain < 0 ? 'text-[#FF3B30]' : 'text-gray-900'}">${v.remain < 0 ? '-' : ''}${costFmt(Math.abs(v.remain))}원 <span class="text-[13px] font-semibold text-gray-500">${v.remain < 0 ? '초과' : '남았어요'}</span></div>
        <div class="mt-1 h-1.5 rounded-full bg-gray-200 overflow-hidden"><div class="h-full rounded-full ib-bar" style="width:${Math.min(pct, 100)}%;background:${costBarColor(pct)}"></div></div>
        <div class="mt-1.5 text-[12px] text-gray-600">예산 ${costFmt(v.budget)}원 · 사용 ${costFmt(v.actual)}원${v.pending ? ` · 진행중 ${costFmt(v.pending)}원` : ''} (${pct}%)</div>
        <div class="mt-2">${ibBtn(`data-ib-go="비용관리"`, '비용관리 열기')}</div>`);
    }
    // 배차 · 기사 (그 배송일의 배차 업로드 기준)
    async function ibSkillDispatch(t) {
      const dt = ibParseDate(t);
      const dates = await ibRecentDates();
      const date = dt ? dt.v : (dates[0] || ibToday(0));
      const q = ibStrip(dt ? t.replace(dt.m, ' ') : t, /(기사님?|배차|차량(번호)?|누구(야|예요|인가요)?|몇\s*시|도착|출발|예정|시간|알려\s*줘|알려|연락처|전화(번호)?|번호|은|는|이|가|의|좀|요|오늘|내일|어제)/g);
      if (!q) { ibBot(`어느 매장의 배차를 볼까요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 기준)</span>`); ib.awaitKind = 'dispatch'; ib.await = (ans) => ibSkillDispatch(`${date} ${ans} 기사`); return; }
      const list = (await ibStoresOn(date)).filter(s => s.code);
      const r = ibRank(q, list, 6);
      const go = (s) => ibDispatchAnswer(s, date);
      if (r.length && (r[0].s >= 99 || (r[0].s >= 80 && (r.length === 1 || r[1].s < 80)))) { go(r[0].it); return; }
      if (r.length && r[0].s >= 40 && (r.length === 1 || r[0].s - r[1].s >= 10)) { ibYesNo(`<b>${svEsc(r[0].it.name)}</b> 맞나요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 배차)</span>`, () => go(r[0].it), () => ibBot('매장명을 다시 알려 주세요.')); return; }
      if (r.length) { ibAskPick('choice', r.map(x => ({ name: x.it.name, code: x.it.code, s: x.it })), q, null, (it) => go(it.s), '매장'); return; }
      ibBot(`${ibFmtDate(date)} 배차에서 '${svEsc(q)}'${ibJosaWa(q)} 비슷한 매장을 찾지 못했어요.`);
    }
    async function ibDispatchAnswer(store, date) {
      const { data } = await supabaseClient.from('dispatch_data').select('driver_name,driver_phone,vehicle_no,main_center,route_order,eta_ts,started_ts,arrived_ts,completed_ts').eq('delivery_date', date).eq('business_code', store.code).limit(5);
      const row = (data || [])[0];
      if (!row) { ibBot(`${ibFmtDate(date)} <b>${svEsc(store.name)}</b> 배차를 찾지 못했어요.`); return; }
      const hm = (ts) => { if (!ts) return ''; const x = new Date(ts); return isNaN(x) ? '' : `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
      const status = row.completed_ts ? `하차 완료 ${hm(row.completed_ts)}` : row.arrived_ts ? `도착 ${hm(row.arrived_ts)}` : row.eta_ts ? `도착 예정 ${hm(row.eta_ts)}` : row.started_ts ? `배송 시작 ${hm(row.started_ts)}` : '';
      ibBot(`<b>${svEsc(store.name)}</b> <span class="text-[12px] text-gray-500">${ibFmtDate(date)} 배차</span>
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] text-[13px] leading-relaxed">
          <div>기사 <b>${svEsc(row.driver_name || '-')}</b>${row.vehicle_no ? ` · ${svEsc(row.vehicle_no)}` : ''}</div>
          ${row.driver_phone ? `<div>연락처 <a href="tel:${svEsc(row.driver_phone)}" class="text-[#007AFF] font-semibold">${svEsc(row.driver_phone)}</a></div>` : ''}
          ${row.main_center ? `<div>메인센터 ${svEsc(row.main_center)}${row.route_order ? ` · ${svEsc(String(row.route_order))}번째` : ''}</div>` : ''}
          ${status ? `<div class="text-[#007AFF] font-semibold">${status}</div>` : ''}
        </div>`);
    }
    // 연락처 (연락처 메뉴의 사무실 · 현장 연락처)
    async function ibSkillContact(t) {
      const q = ibStrip(t, /(연락처|전화번호|전화|번호|찾기|찾아\s*줘|알려\s*줘|알려|뭐(야|예요)?|님|씨|은|는|이|가|의|좀|요)/g);
      if (!q) { ibBot('누구의 연락처를 찾을까요?'); ib.awaitKind = 'contact'; ib.await = (ans) => ibSkillContact(ans + ' 연락처'); return; }
      const { data } = await supabaseClient.from('contacts').select('name,phone,role,category').limit(3000);
      const list = (data || []).filter(c => c.name).map(c => ({ code: '', name: c.name, c }));
      const r = ibRank(q, list, 6);
      const go = (c) => ibBot(`<b>${svEsc(c.name)}</b> <span class="text-[12px] text-gray-500">${{ office: '사무실', field: '현장' }[c.category] || '연락처'}${c.role && c.role !== '-' ? ' · ' + svEsc(c.role) : ''}</span><div class="mt-1.5">${c.phone ? `<a href="tel:${svEsc(c.phone)}" class="text-[20px] font-bold text-[#007AFF]">${svEsc(c.phone)}</a>` : '<span class="text-gray-400">전화번호가 등록돼 있지 않아요.</span>'}</div>`);
      if (r.length && r[0].s >= 99) { go(r[0].it.c); return; }
      if (r.length && r[0].s >= 40 && (r.length === 1 || r[0].s - r[1].s >= 10)) { ibYesNo(`<b>${svEsc(r[0].it.name)}</b> 맞나요?`, () => go(r[0].it.c), () => ibBot('이름을 다시 알려 주세요.')); return; }
      if (r.length) { ibAskPick('choice', r.map(x => ({ name: x.it.name, code: x.it.c.role || '', c: x.it.c })), q, null, (it) => go(it.c), '이름'); return; }
      ibBot(`'${svEsc(q)}'${ibJosaWa(q)} 비슷한 이름을 연락처에서 찾지 못했어요.`);
    }

    // ========== 때때 대화 확장 : 인사 · 버전 · 예산 목록 · 배차/기사 · 특이사항 현황 · 주문 · 메뉴 이동 · 가르친 답 · 건의 ==========
    const IB_FAQ_KEY = 'ttaettae_faq';            // app_settings : [{ q: '질문', a: '답변' }] (특이사항 관리 설정 > 때때 개선함에서 관리)
    const IB_FB_TABLE = 'ttaettae_feedback';
    let ibFaq = [], ibFaqLoaded = false;
    const ibPickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const ibSiteVersion = () => ((document.body.textContent || '').match(/물류관리\s*(v[\d.]+)/) || [])[1] || '';
    const ibMeName = () => (isState.me ? `${isState.me}님` : '');
    async function ibLoadFaq(force) {
      if (ibFaqLoaded && !force) return ibFaq;
      try {
        const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', IB_FAQ_KEY).limit(1);
        const v = data && data[0] && data[0].value;
        ibFaq = Array.isArray(v) ? v.filter(x => x && x.q && x.a) : [];
        ibFaqLoaded = true;
      } catch (e) {}
      return ibFaq;
    }
    async function ibLogFeedback(kind, text, context) {
      try { await supabaseClient.from(IB_FB_TABLE).insert({ kind, text: String(text || '').slice(0, 2000), context: String(context || '').slice(0, 4000), created_by: isState.me || null }); return true; } catch (e) { return false; }
    }
    const ibRecentText = (n) => ib.msgs.slice(-n).map(m => `${m.who === 'me' ? '사용자' : '때때'}: ${String(m.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`).join('\n');

    // ----- 자유 대화 (인사 · 감사 · 안부 · 소개 · 버전 · 시간) -----
    function ibSmallTalk(t) {
      const s = t.replace(/[!?.~^ㅎㅋ\s]+$/g, '').trim();
      const h = new Date().getHours();
      const tod = h < 6 ? '새벽부터 고생 많으세요' : h < 11 ? '좋은 아침이에요' : h < 14 ? '점심은 맛있게 드셨어요?' : h < 18 ? '오후도 힘내세요' : '늦게까지 수고 많으세요';
      const nm = ibMeName();
      if (/(버전|version|ver\b)/i.test(s)) { ibVersion(); return true; }
      if ((/^(안녕|안뇽|하이|ㅎㅇ|헬로|hello|hi|hey|반가|좋은\s*(아침|저녁|하루)|굿모닝|여보세요|저기요)/i.test(s) || /^때때(야|아|님)?$/.test(s)) && s.length <= 14) {
        ibBot(ibPickOne([
          `안녕하세요${nm ? ', ' + nm : ''}! ${tod} 😊 무엇을 도와드릴까요?`,
          `${nm ? nm + ', ' : ''}반가워요! 때때예요. ${tod}.`,
          `하이~ ${tod}! 특이사항 등록이든 예산이든 편하게 물어보세요.`
        ]));
        return true;
      }
      if (/(고마워|고맙|감사|땡큐|thank|수고했|잘했|최고|굿굿|좋아요)/i.test(s) && s.length <= 16) { ibBot(ibPickOne(['천만에요! 또 필요하면 언제든 불러 주세요 😊', '도움이 됐다니 기뻐요!', '별말씀을요. 오늘도 화이팅이에요!'])); return true; }
      if (/^(잘\s*가|바이|bye|수고하세요|수고하셨|퇴근|내일\s*봐|이만)/i.test(s)) { ibBot(ibPickOne(['수고하셨어요! 조심히 들어가세요 👋', '네, 다음에 또 불러 주세요!'])); return true; }
      if (/(잘\s*지내|기분\s*어때|뭐\s*해|심심|피곤|힘들)/.test(s) && s.length <= 16) { ibBot(ibPickOne(['저는 늘 쌩쌩해요! 오늘 일은 어떠세요? 제가 덜어 드릴 일이 있으면 말씀해 주세요.', '오늘도 바쁘시죠? 반복되는 일은 저한테 맡겨 주세요 💪'])); return true; }
      if (/(너는?\s*누구|넌\s*누구|이름이?\s*뭐|자기\s*소개|뭘?\s*할\s*수\s*있|뭐\s*할\s*줄|기능)/.test(s)) { ibCapabilities('저는 <b>때때</b>예요. 제때 밀양센터 업무를 돕는 AI 도우미예요. 이런 걸 할 수 있어요.'); return true; }
      if (/^(지금\s*)?(몇\s*시|시간)/.test(s) || /오늘\s*(며칠|몇\s*일|날짜|무슨\s*요일)/.test(s)) {
        const d = new Date(), wk = '일월화수목금토'[d.getDay()];
        ibBot(`지금은 <b>${d.getMonth() + 1}월 ${d.getDate()}일(${wk}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</b>이에요.`);
        return true;
      }
      return false;
    }
    async function ibVersion() {
      const site = ibSiteVersion();
      ibPush('bot', `<span class="text-gray-500"><i class="ph-bold ph-spinner-gap animate-spin"></i> 버전을 확인하는 중…</span>`, { instant: true });
      const wait = ib.msgs[ib.msgs.length - 1];
      let brain = null;
      try {
        await ibLoadConn();
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 7000);
        const r = await fetch(ibConn.url + '/api/health', { signal: ctl.signal }); clearTimeout(tm);
        brain = await r.json();
      } catch (e) {}
      const wi = ib.msgs.indexOf(wait); if (wi >= 0) ib.msgs.splice(wi, 1);
      ibBot(`<b>때때 버전</b>
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] text-[13px] leading-relaxed">
          <div>때때 도우미 <b>${svEsc(site || '-')}</b> <span class="text-gray-400 text-[12px]">(홈페이지와 같은 버전)</span></div>
          ${brain && brain.ok ? `<div>사진 판단(때때 두뇌) <b>${svEsc(String(brain.version || brain.activeModelVersion || '-'))}</b>${brain.exampleCount != null ? ` <span class="text-gray-400 text-[12px]">· 학습 사진 ${Number(brain.exampleCount).toLocaleString()}장</span>` : ''}</div>`
            : '<div class="text-gray-500">사진 판단(때때 두뇌) : 지금은 연결 확인이 안 돼요 (잠들어 있으면 처음 사진을 보낼 때 깨어나요)</div>'}
        </div>`);
    }
    function ibCapabilities(head) {
      ibBot(`${head || '무엇을 도와드릴까요?'}
        <div class="mt-2 grid grid-cols-2 gap-1.5">
          ${ibBtn('data-ib-suggest="1"', '📝 특이사항 등록')}
          ${ibBtn('data-ib-act="budget"', '💰 예산 잔액')}
          ${ibBtn('data-ib-say="배차 "', '🚚 매장 배차')}
          ${ibBtn('data-ib-say="기사 "', '👤 기사 배송지')}
          ${ibBtn('data-ib-say="오늘 특이사항 현황"', '📊 특이사항 현황')}
          ${ibBtn('data-ib-say="매장 클레임 알려줘"', '🧾 매장 클레임')}
          ${ibBtn('data-ib-say="매장 배송 누가 갔어?"', '🚛 배송 간 기사')}
          ${ibBtn('data-ib-say="출고 처리할래"', '📤 출고(차감)')}
          ${ibBtn('data-ib-say="주문 "', '📦 매장 주문')}
          ${ibBtn('data-ib-say="연락처 "', '📞 연락처')}
          ${ibBtn('data-ib-act="feedback"', '💬 건의하기')}
        </div>
        <div class="mt-2 text-[12px] text-gray-500">"비용관리 열어줘", "때때 버전"처럼 말해도 돼요.</div>`);
    }

    // ----- 예산 : 목록에서 고르거나 검색 (비용관리 홈화면에 보이는 계정은 ▶ 로 먼저) -----
    async function ibBudgetPicker(head) {
      if (!costItems.length) { try { await Promise.all([costBudgetLoad(), costReceiptsLoad()]); } catch (e) {} }
      if (!costItems.length) { ibBot('비용관리에 예산 자료가 아직 없어요. 비용관리 &gt; 예산 업로드를 먼저 해 주세요.'); return; }
      ib.budgetList = ibBudgetOrder();
      ib.awaitKind = 'budget'; ib.await = (ans) => ibSkillBudget(ans + ' 예산');          // 아래 입력창에 쳐도 검색됨
      ibBot(`${head || '어떤 계정의 예산을 볼까요?'} <span class="text-[12px] text-gray-400">▶ 비용 관리 사용 현황에 보이는 계정</span>
        <input type="search" data-ib-bsearch placeholder="계정명 검색" class="mt-2 w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px] outline-none focus:ring-2 focus:ring-blue-200">
        <div data-ib-blist class="mt-1.5 max-h-[240px] overflow-y-auto space-y-1 pr-0.5">${ibBudgetListHtml('')}</div>`);
      setTimeout(() => { const box = ibEl('ibList').querySelector('div:last-child [data-ib-bsearch]'); if (box && window.innerWidth >= 1024) box.focus(); }, 80);
    }
    function ibBudgetOrder() {
      const vis = costVisibleItems(), seen = new Set(), out = [];
      vis.forEach(v => { if (!seen.has(v.acc.id)) { seen.add(v.acc.id); out.push({ acc: v.acc, star: true }); } });
      costItems.filter(a => !seen.has(a.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko')).forEach(a => out.push({ acc: a, star: false }));
      return out;
    }
    function ibBudgetListHtml(q) {
      const list = ib.budgetList || [];
      let items = list;
      if (q) {
        const r = ibRank(q, list.map(x => ({ code: '', name: x.acc.name, x })), 30);
        items = r.filter(y => y.s >= 30).map(y => y.it.x).sort((a, b) => (b.star - a.star));
      }
      if (!items.length) return `<div class="px-2 py-2 text-[12px] text-gray-400">'${svEsc(q)}'${ibJosaWa(q)} 비슷한 계정이 없어요.</div>`;
      return items.map(x => `<button type="button" data-ib-bpick="${svEsc(x.acc.id)}" class="ios-btn-tap w-full flex items-center gap-2 px-2.5 py-2 rounded-xl border ${x.star ? 'border-blue-200 bg-blue-50/60' : 'border-gray-200 bg-gray-50'} hover:bg-blue-50 text-left">
          <span class="flex-1 min-w-0 truncate text-[13px] font-semibold text-gray-900">${x.star ? '<span class="text-[#007AFF]">▶</span> ' : ''}${svEsc(x.acc.name)}</span><i class="ph-bold ph-caret-right text-gray-300 text-[11px]"></i></button>`).join('');
    }

    // ----- 배차 · 기사 : 실시간 대시보드 자료 (가장 최근 배송일) -----
    let ibDashAt = 0;
    async function ibDashData() {
      if (!svDrvList.length || Date.now() - ibDashAt > 60000) { try { await svDrvLoad(false); ibDashAt = Date.now(); } catch (e) {} }
      return svDrvList;
    }
    function ibStoreStatus(s, now) {
      if (s.done) return { t: `완료 ${s.doneAt || ''}`.trim(), c: 'text-emerald-700' };
      if (s.arrived) return { t: `도착 ${s.arrAt || ''} · 하차 중`.trim(), c: 'text-amber-700' };
      if (s.eta) { const late = Math.round((now - s.eta) / 60000); return late >= 3 ? { t: `예정 ${svHmMs(s.eta)} · ${late}분 지연`, c: 'text-rose-600' } : { t: `도착 예정 ${svHmMs(s.eta)}`, c: 'text-[#007AFF]' }; }
      return { t: '대기', c: 'text-gray-400' };
    }
    async function ibSkillDispatch2(t) {
      const wantDriver = /기사/.test(t) && !/배차|매장|거래처|누구/.test(t);
      const dt0 = ibParseDate(t);
      const q = ibStrip(dt0 ? t.replace(dt0.m, ' ') : t, /(기사님?|배차|매장|거래처|차량(번호)?|누구(야|예요|인가요)?|어디(야|예요)?|몇\s*시|도착|출발|예정|시간|배송(지|하는|가는)?|가는|리스트|목록|알려\s*줘|알려|보여\s*줘|연락처|전화(번호)?|번호|은|는|이|가|의|좀|요|오늘|현황)/g);
      const drivers = await ibDashData();
      if (!drivers.length) {                                   // 대시보드 자료가 없으면 예전 방식(배차 업로드)으로
        if (!q) { ibBot('오늘 배차 자료가 아직 없어요. 업로드 관리 &gt; 배차 업로드를 확인해 주세요.'); return; }
        await ibSkillDispatch(t); return;
      }
      const date = svDrvDate;
      if (dt0 && dt0.v !== date) { await ibSkillDispatch(t); return; }     // 다른 배송일은 배차 업로드 기준으로
      if (!q) {
        ibBot(wantDriver ? `어느 기사님의 배송지를 볼까요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 배차)</span>` : `어느 매장의 배차를 볼까요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 배차)</span>`);
        ib.awaitKind = 'dispatch'; ib.await = (ans) => ibSkillDispatch2((wantDriver ? '기사 ' : '배차 ') + ans);
        return;
      }
      const dList = drivers.map(d => ({ code: d.vehicleNo || '', name: d.name, d }));
      const sMap = new Map();
      drivers.forEach(d => d.stores.forEach(s => { const k = s.code || s.name; if (!sMap.has(k)) sMap.set(k, { code: s.code, name: s.name }); }));
      const sList = [...sMap.values()];
      const dr = ibRank(q, dList, 6), sr = ibRank(q, sList, 6);
      const dTop = dr.length ? dr[0].s : 0, sTop = sr.length ? sr[0].s : 0;
      const driverMode = (dTop >= 80 && dTop >= sTop) || (wantDriver && dTop >= 40 && dTop >= sTop) || (wantDriver && sTop < 40);
      if (!driverMode && sTop < 40) { await ibSkillDispatch(t); return; }   // 기사 배정이 없는 매장 등은 배차 업로드에서 찾기
      const decide = (r, go, noun, label) => {
        if (r.length && (r[0].s >= 99 || (r[0].s >= 80 && (r.length === 1 || r[1].s < 80)))) { go(r[0].it); return; }
        if (r.length && r[0].s >= 40 && (r.length === 1 || r[0].s - r[1].s >= 10)) { ibYesNo(`<b>${svEsc(r[0].it.name)}</b> 맞나요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 배차)</span>`, () => go(r[0].it), () => r.length > 1 ? ibAskPick('choice', r.slice(1).map(x => ({ name: x.it.name, code: x.it.code, it: x.it })), '', null, (p) => go(p.it), noun) : ibBot(`${label}을 다시 알려 주세요.`)); return; }
        if (r.length) { ibAskPick('choice', r.map(x => ({ name: x.it.name, code: x.it.code, it: x.it })), q, null, (p) => go(p.it), noun); return; }
        ibBot(`${ibFmtDate(date)} 배차에서 '${svEsc(q)}'${ibJosaWa(q)} 비슷한 ${noun}을 찾지 못했어요.`);
      };
      if (driverMode) decide(dr, (it) => ibDriverAnswer(it.d), '기사님', '기사님 이름');
      else decide(sr, (it) => ibStoreDriversAnswer(it), '매장', '매장명');
    }
    function ibStoreDriversAnswer(store) {
      const now = Date.now();
      const hits = svDrvList.map(d => { const i = d.stores.findIndex(s => (store.code && s.code === store.code) || s.name === store.name); return i < 0 ? null : { d, s: d.stores[i] }; }).filter(Boolean);
      if (!hits.length) { ibBot(`<b>${svEsc(store.name)}</b>${ibJosaRo(store.name)} 가는 기사님을 찾지 못했어요.`); return; }
      ibBot(`<b>${svEsc(store.name)}</b> <span class="text-[12px] text-gray-500">${ibFmtDate(svDrvDate)} 배송 기사님</span>
        ${hits.map(({ d, s }) => {
          const st = ibStoreStatus(s, now), stt = svDashState(d);
          const pending = d.stores.filter(x => !x.done);
          const ahead = s.done ? 0 : pending.indexOf(s);
          return `<div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] text-[13px] leading-relaxed">
            <div class="flex items-center justify-between gap-2"><span>기사 <b>${svEsc(d.name)}</b>${d.vehicleNo ? ` · ${svEsc(d.vehicleNo)}` : ''}</span><span class="text-[12px] font-bold px-1.5 py-0.5 rounded-full border ${stt.chip[1]}">${stt.chip[0]}</span></div>
            ${d.phone ? `<div>연락처 <a href="tel:${svEsc(d.phone)}" class="text-[#007AFF] font-semibold">${svEsc(d.phone)}</a></div>` : ''}
            <div class="${st.c} font-semibold">${svEsc(st.t)}${!s.done && !s.arrived && ahead > 0 ? ` <span class="text-gray-500 font-normal">· 앞에 ${ahead}곳</span>` : ''}</div>
            <div class="text-[12px] text-gray-500">현재 ${svEsc(stt.where)} · ${d.done}/${d.total} 완료</div>
          </div>`;
        }).join('')}
        <div class="mt-2 flex gap-1.5">${ibBtn('data-ib-go="실시간 대시보드"', '실시간 대시보드')}${hits.length === 1 ? ibBtn(`data-ib-say="기사 ${svEsc(hits[0].d.name)}"`, `${svEsc(hits[0].d.name)} 기사님 배송지`) : ''}</div>`);
    }
    function ibDriverAnswer(d) {
      const now = Date.now(), stt = svDashState(d);
      const pct = d.total ? Math.round(d.done / d.total * 100) : 0;
      const nextEta = d.next && !d.atStore ? ibStoreStatus(d.next, now) : null;
      const late = d.stores.filter(s => !s.done && !s.arrived && s.eta && now - s.eta >= 180000).length;
      ibBot(`<b>${svEsc(d.name)}</b> 기사님 <span class="text-[12px] text-gray-500">${ibFmtDate(svDrvDate)}${d.vehicleNo ? ' · ' + svEsc(d.vehicleNo) : ''}${d.vehicleType === '구간' ? ' · 구간' : ''}</span>
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] text-[13px] leading-relaxed">
          <div class="flex items-center justify-between gap-2"><span class="font-semibold">${svEsc(stt.where)}</span><span class="text-[12px] font-bold px-1.5 py-0.5 rounded-full border ${stt.chip[1]}">${stt.chip[0]}</span></div>
          ${nextEta && d.next ? `<div class="${nextEta.c} font-semibold">다음 ${svEsc(d.next.name)} · ${svEsc(nextEta.t)}</div>` : ''}
          <div class="text-[12px] text-gray-600">남은 배송 <b>${d.total - d.done}곳</b> · ${d.done}/${d.total} 완료 (${pct}%)${late ? ` · <span class="text-rose-600 font-semibold">지연 ${late}곳</span>` : ''}${d.startedAt ? ` · 출발 ${d.startedAt}` : ''}</div>
          <div class="mt-1 h-1.5 rounded-full bg-gray-200 overflow-hidden"><div class="h-full rounded-full ib-bar bg-emerald-500" style="width:${pct}%"></div></div>
          ${d.phone ? `<div class="mt-1">연락처 <a href="tel:${svEsc(d.phone)}" class="text-[#007AFF] font-semibold">${svEsc(d.phone)}</a></div>` : ''}
        </div>
        <div class="mt-1.5 text-[12px] font-bold text-gray-400">매장별 시간</div>
        <div class="mt-1 space-y-0.5 max-h-[260px] overflow-y-auto">${d.stores.map((s, i) => { const st = ibStoreStatus(s, now); return `<div class="flex items-center justify-between gap-2 text-[13px] px-1"><span class="min-w-0 truncate ${s.done ? 'text-gray-400' : 'text-gray-800 font-semibold'}">${s.done ? '✓' : (i + 1) + '.'} ${svEsc(s.name)}</span><span class="flex-none text-[12px] font-semibold ${st.c}">${svEsc(st.t)}</span></div>`; }).join('')}</div>
        <div class="mt-2">${ibBtn('data-ib-go="실시간 대시보드"', '실시간 대시보드 열기')}</div>`);
    }

    // ----- 특이사항 현황 (특이사항 관리 표 기준) -----
    async function ibSkillIssueStats(t) {
      if (!isState.loaded) { try { await isLoad(); } catch (e) {} }
      const rows = isState.rows || [];
      const today = ibToday(0);
      let from = null, to = null, label = '전체';
      const dt = ibParseDate(t);
      if (/이번\s*주|금주/.test(t)) { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); from = ibIso(d); to = today; label = '이번 주'; }
      else if (/지난\s*주/.test(t)) { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day - 7); from = ibIso(d); const e = new Date(d); e.setDate(e.getDate() + 6); to = ibIso(e); label = '지난주'; }
      else if (/이번\s*달|금월/.test(t)) { from = today.slice(0, 8) + '01'; to = today; label = '이번 달'; }
      else if (/지난\s*달|전월/.test(t)) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); from = ibIso(d); const e = new Date(d.getFullYear(), d.getMonth() + 1, 0); to = ibIso(e); label = '지난달'; }
      else if (dt) { from = to = dt.v; label = ibFmtDate(dt.v); }
      const words = ibStrip(dt ? t.replace(dt.m, ' ') : t, /(특이사항|현황|통계|집계|몇\s*건|건수|얼마나|있(어|나|니|었어)?|보여\s*줘|알려\s*줘|알려|이번\s*(주|달)|지난\s*(주|달)|금주|금월|전월|전체|요약|은|는|이|가|의|좀|요)/g);
      const contents = [...new Set([...(issueSheetOptions.content || []), ...rows.map(r => r.content).filter(Boolean)])];
      const ct = contents.find(c => c && words.includes(c));
      let storeQ = ct ? words.replace(ct, ' ').trim() : words;
      let list = rows.filter(r => { const d = String(r.delivery_date || '').slice(0, 10); return (!from || d >= from) && (!to || d <= to); });
      if (ct) list = list.filter(r => r.content === ct);
      if (storeQ) { const f = list.filter(r => [r.store_name, r.product_name, r.store_code].some(v => v && String(v).includes(storeQ))); if (f.length || storeQ.length >= 2) list = f; }
      const by = (k) => { const m = new Map(); list.forEach(r => { const v = r[k] || '(빈칸)'; m.set(v, (m.get(v) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5); };
      const cond = [label, ct, storeQ].filter(Boolean).join(' · ');
      if (!list.length) { ibBot(`<b>${svEsc(cond)}</b> 특이사항이 없어요.`); return; }
      const bar = (arr) => arr.map(([k, n]) => `<div class="flex items-center gap-2 text-[13px]"><span class="w-[86px] truncate text-gray-700">${svEsc(k)}</span><div class="flex-1 h-1.5 rounded-full bg-gray-200 overflow-hidden"><div class="h-full rounded-full bg-[#007AFF] ib-bar" style="width:${Math.round(n / list.length * 100)}%"></div></div><b class="w-8 text-right text-gray-900">${n}</b></div>`).join('');
      ibBot(`<b>${svEsc(cond)}</b> 특이사항 <span class="text-[20px] font-extrabold text-gray-900">${list.length}건</span>
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] space-y-1"><div class="text-[12px] font-bold text-gray-400">내용별</div>${bar(by('content'))}</div>
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] space-y-1"><div class="text-[12px] font-bold text-gray-400">${storeQ ? '제품별' : '매장별'}</div>${bar(by(storeQ ? 'product_name' : 'store_name'))}</div>
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] space-y-1"><div class="text-[12px] font-bold text-gray-400">귀책별</div>${bar(by('fault'))}</div>
        <div class="mt-2">${ibBtn('data-ib-go="특이사항 관리"', '특이사항 관리 열기')}</div>`);
    }
    const ibIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    // ----- 매장 주문 (주문 업로드 기준) -----
    async function ibSkillOrder(t) {
      const dt = ibParseDate(t);
      let date = dt ? dt.v : null;
      if (!date) { const { data } = await supabaseClient.from('order_data').select('delivery_date').order('delivery_date', { ascending: false }).limit(1); date = data && data[0] && data[0].delivery_date; }
      if (!date) { ibBot('주문 업로드 자료가 아직 없어요.'); return; }
      const q = ibStrip(dt ? t.replace(dt.m, ' ') : t, /(주문(량|수량|내역)?|출고(량|수량)?|몇\s*개|얼마나|뭐(야|예요)?|들어(왔어|와|온)|보여\s*줘|알려\s*줘|알려|은|는|이|가|의|좀|요|오늘|내일|어제)/g);
      if (!q) { ibBot(`어느 매장의 주문을 볼까요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 주문)</span>`); ib.awaitKind = 'order'; ib.await = (ans) => ibSkillOrder(`${date} ${ans} 주문`); return; }
      const stores = (await ibStoresOn(date)).filter(s => s.code);
      const words = q.split(' ');
      let store = null, prodQ = '';
      for (let n = words.length; n >= 1 && !store; n--) {
        const head = words.slice(0, n).join(' '), r = ibRank(head, stores, 3);
        if (r.length && r[0].s >= 80) { store = r[0].it; prodQ = words.slice(n).join(' '); }
      }
      const go = async (s, pq) => {
        const { data } = await supabaseClient.from('order_data').select('product_code,product_name,order_qty,ship_qty,unit,temperature').eq('delivery_date', date).eq('store_code', s.code).limit(2000);
        let items = data || [];
        if (pq) { const f = items.filter(x => (x.product_name || '').includes(pq) || x.product_code === pq); if (f.length) items = f; else { const r = ibRank(pq, items.map(x => ({ code: x.product_code, name: x.product_name, x })), 10).filter(y => y.s >= 40); items = r.map(y => y.it.x); } }
        if (!items.length) { ibBot(`${ibFmtDate(date)} <b>${svEsc(s.name)}</b> 주문${pq ? `에서 '${svEsc(pq)}'` : ''}을 찾지 못했어요.`); return; }
        const sum = items.reduce((a, x) => a + (+x.order_qty || 0), 0);
        ibBot(`<b>${svEsc(s.name)}</b> <span class="text-[12px] text-gray-500">${ibFmtDate(date)} 주문 · ${items.length}품목 · 합계 ${sum.toLocaleString()}</span>
          <div class="mt-1.5 max-h-[260px] overflow-y-auto space-y-0.5 px-3 py-2 rounded-2xl bg-[#F2F2F7]">${items.slice(0, 80).map(x => `<div class="flex items-center justify-between gap-2 text-[13px]"><span class="min-w-0 truncate text-gray-800">${svEsc(x.product_name || x.product_code)}</span><span class="flex-none font-bold text-gray-900">${(+x.order_qty || 0).toLocaleString()}${x.unit ? `<span class="text-gray-400 font-normal text-[12px]"> ${svEsc(x.unit)}</span>` : ''}${x.ship_qty != null && +x.ship_qty !== +x.order_qty ? ` <span class="text-rose-600 text-[12px]">출고 ${(+x.ship_qty).toLocaleString()}</span>` : ''}</span></div>`).join('')}${items.length > 80 ? `<div class="text-[12px] text-gray-400">외 ${items.length - 80}품목</div>` : ''}</div>`);
      };
      if (store) { await go(store, prodQ); return; }
      const r = ibRank(q, stores, 6);
      if (r.length && r[0].s >= 40 && (r.length === 1 || r[0].s - r[1].s >= 10)) { ibYesNo(`<b>${svEsc(r[0].it.name)}</b> 맞나요? <span class="text-gray-400 text-[12px]">(${ibFmtDate(date)} 주문)</span>`, () => go(r[0].it, ''), () => ibBot('매장명을 다시 알려 주세요.')); return; }
      if (r.length) { ibAskPick('choice', r.map(x => ({ name: x.it.name, code: x.it.code, it: x.it })), q, null, (p) => go(p.it, ''), '매장'); return; }
      ibBot(`${ibFmtDate(date)} 주문에서 '${svEsc(q)}'${ibJosaWa(q)} 비슷한 매장을 찾지 못했어요.`);
    }

    // ----- 메뉴 이동 ("비용관리 열어줘") -----
    const IB_MENUS = [['홈화면', '홈화면|홈 화면|메인'], ['특이사항 관리', '특이사항\\s*관리|특이사항\\s*시트'], ['비용관리', '비용\\s*관리|비용'], ['실시간 대시보드', '실시간\\s*대시보드|대시보드'], ['구간차량 관리', '구간\\s*차량|구간차량'],
      ['업로드 관리', '업로드\\s*관리|배차\\s*업로드|주문\\s*업로드'], ['업로드 내역', '업로드\\s*내역'], ['연락처', '연락처'], ['파렛트 입고현황', '파렛트|팔레트'], ['매장정보 관리', '매장\\s*정보|매장정보']];
    function ibMenuIntent(t) {
      if (!/(열어|가\s*줘|이동|들어가|보여\s*줘|켜\s*줘|화면|메뉴|페이지)/.test(t)) return null;
      const hit = IB_MENUS.find(([, re]) => new RegExp(re).test(t));
      return hit ? hit[0] : null;
    }
    function ibGo(name) {
      if (window.innerWidth < 1024) ibToggle(false);
      if (name === '실시간 대시보드') { handleMenuClick('구간차량 관리'); setTimeout(() => { try { switchSectionTab('dashboard'); } catch (e) {} }, 420); return; }
      handleMenuClick(name);
    }

    // ----- 가르친 답 (때때 개선함에서 등록한 질문 · 답) -----
    async function ibTryFaq(t) {
      const faq = await ibLoadFaq();
      if (!faq.length) return false;
      const r = ibRank(t, faq.map((f, i) => ({ code: '', name: f.q, f })), 3);
      if (r.length && r[0].s >= 80) { ibBot(`${svEsc(r[0].it.f.a).replace(/\n/g, '<br>')}<div class="mt-1 text-[12px] text-gray-400">때때가 배운 답이에요</div>`); return true; }
      return false;
    }

    // ----- 건의 · 불편 신고 -----
    function ibAskFeedback(prefill) {
      if (prefill) { ibSaveFeedback(prefill); return; }
      ibBot('어떤 점이 불편하셨거나, 때때가 무엇을 더 했으면 좋겠나요? 편하게 적어 주세요. 관리자가 보고 때때를 고쳐 나갈게요.');
      ib.awaitKind = 'feedback'; ib.await = (ans) => ibSaveFeedback(ans);
    }
    async function ibSaveFeedback(text) {
      const ok = await ibLogFeedback('feedback', text, ibRecentText(8));
      ibBot(ok ? '고마워요! 건의가 잘 전달됐어요 🙏 <span class="text-[12px] text-gray-500">(특이사항 관리 설정 &gt; 때때 개선함에서 볼 수 있어요)</span>' : '건의를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    }

    // ----- 매장별 클레임 요약 : 기간 선택 → 매장 선택 → 배송일 · 매장 · 제품 · 수량 · 내용 · 상세내용 순으로 설명 -----
    const IB_CLAIM_PERIODS = [['today', '오늘'], ['yday', '어제'], ['7d', '최근 7일'], ['month', '이번 달'], ['all', '전체 기간']];
    function ibClaimRange(t) {
      const today = ibToday(0);
      const m = t.match(/(?:(20\d{2})[-.\/년\s]*)?(\d{1,2})\s*[\/.월]\s*(\d{1,2})\s*일?\s*[~\-–부터]+\s*(?:(20\d{2})[-.\/년\s]*)?(\d{1,2})\s*[\/.월]\s*(\d{1,2})\s*일?(?:까지)?/);
      if (m) { const y = new Date().getFullYear(); const a = `${m[1] || y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, b = `${m[4] || m[1] || y}-${m[5].padStart(2, '0')}-${m[6].padStart(2, '0')}`; return { from: a, to: b, label: `${ibFmtDate(a)} ~ ${ibFmtDate(b)}`, m: m[0] }; }
      if (/전체\s*(기간)?|모든\s*기간|전부/.test(t)) return { from: null, to: null, label: '전체 기간', m: RegExp.lastMatch };
      if (/(최근\s*)?(7일|일주일|1주일?)/.test(t)) { const d = new Date(); d.setDate(d.getDate() - 6); return { from: ibIso(d), to: today, label: '최근 7일', m: RegExp.lastMatch }; }
      if (/이번\s*주|금주/.test(t)) { const d = new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return { from: ibIso(d), to: today, label: '이번 주', m: RegExp.lastMatch }; }
      if (/이번\s*달|금월/.test(t)) return { from: today.slice(0, 8) + '01', to: today, label: '이번 달', m: RegExp.lastMatch };
      if (/지난\s*달|전월/.test(t)) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); const e = new Date(d.getFullYear(), d.getMonth() + 1, 0); return { from: ibIso(d), to: ibIso(e), label: '지난달', m: RegExp.lastMatch }; }
      const dt = ibParseDate(t);
      if (dt) return { from: dt.v, to: dt.v, label: ibFmtDate(dt.v), m: dt.m };
      return null;
    }
    function ibClaimPeriodKey(k) {
      const today = ibToday(0);
      if (k === 'today') return { from: today, to: today, label: '오늘' };
      if (k === 'yday') { const y = ibToday(-1); return { from: y, to: y, label: '어제' }; }
      if (k === '7d') { const d = new Date(); d.setDate(d.getDate() - 6); return { from: ibIso(d), to: today, label: '최근 7일' }; }
      if (k === 'month') return { from: today.slice(0, 8) + '01', to: today, label: '이번 달' };
      return { from: null, to: null, label: '전체 기간' };
    }
    async function ibSkillClaim(t) {
      if (!isState.loaded) { try { await isLoad(); } catch (e) {} }
      const per = ibClaimRange(t);
      const q = ibStrip(per ? t.replace(per.m, ' ') : t, /(클레임|이슈|특이사항|문제|불량|무슨|뭐(가|야|였어|있어)?|어떤|있었(지|어|나|니|는지)?|있어|접수(된|됐어)?|들어온|들어왔(어|지)?|에서?|은|는|이|가|좀|알려\s*줘|알려|요약(해\s*줘)?|보고(해\s*줘)?|해\s*줘|내역|목록|건|매장)/g);
      ib.claimQ = q;
      if (!per) {
        ibBot(`${q ? `<b>${svEsc(q)}</b> ` : ''}클레임을 어느 기간으로 볼까요?<div class="mt-2 flex flex-wrap gap-1.5">${IB_CLAIM_PERIODS.map(([k, l]) => ibBtn(`data-ib-cp="${k}"`, l)).join('')}</div><div class="mt-1.5 text-[12px] text-gray-500">"11/12"나 "11/1~11/10"처럼 입력해도 돼요.</div>`);
        ib.awaitKind = 'claim'; ib.await = (ans) => { const p = ibClaimRange(ans); if (p) return ibClaimStore(p, ib.claimQ); ibBot('기간을 알아듣지 못했어요. "11/12", "11/1~11/10", "전체 기간"처럼 알려 주세요.'); };
        return;
      }
      await ibClaimStore(per, q);
    }
    async function ibClaimStore(per, q) {
      if (!isState.loaded) { try { await isLoad(); } catch (e) {} }
      const inPer = (isState.rows || []).filter(r => { const d = String(r.delivery_date || '').slice(0, 10); return (!per.from || d >= per.from) && (!per.to || d <= per.to); });
      if (!inPer.length) { ibBot(`<b>${svEsc(per.label)}</b>에는 접수된 클레임이 없어요.`); return; }
      const cnt = new Map(); inPer.forEach(r => { const n = r.store_name || r.store_code || '(매장 없음)'; cnt.set(n, (cnt.get(n) || 0) + 1); });
      const list = [...cnt.entries()].map(([name, n]) => ({ code: `${n}건`, name, n }));
      const go = (name) => ibClaimAnswer(per, name, inPer.filter(r => (r.store_name || r.store_code || '(매장 없음)') === name));
      if (!q) {
        ibAskPick('choice', list.sort((a, b) => b.n - a.n).slice(0, 10), '', null, (it) => go(it.name), '매장');
        ib.msgs[ib.msgs.length - 1].html = ib.msgs[ib.msgs.length - 1].html.replace('매장 후보가 여러 개예요.', `<b>${svEsc(per.label)}</b> 클레임이 있는 매장이에요. 어느 매장을 볼까요?`); ibRender();
        return;
      }
      const r = ibRank(q, list, 8);
      if (r.length && (r[0].s >= 99 || (r[0].s >= 80 && (r.length === 1 || r[1].s < 80)))) { await go(r[0].it.name); return; }
      if (r.length && r[0].s >= 30) { ibAskPick('choice', r.map(x => x.it), q, null, (it) => go(it.name), '매장'); return; }
      ibBot(`<b>${svEsc(per.label)}</b>에 '${svEsc(q)}'${ibJosaWa(q)} 비슷한 매장의 클레임이 없어요.`);
    }
    function ibClaimAnswer(per, name, rows) {
      rows = rows.slice().sort((a, b) => String(a.delivery_date || '').localeCompare(String(b.delivery_date || '')) || a.id - b.id);
      const byC = new Map(); rows.forEach(r => { const c = r.content || '기타'; byC.set(c, (byC.get(c) || 0) + 1); });
      const sum = [...byC.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}건`).join(', ');
      ibBot(`<b>${svEsc(name)}</b>의 <b>${svEsc(per.label)}</b> 클레임은 <b>${rows.length}건</b>이에요. <span class="text-gray-500">(${svEsc(sum)})</span>
        <div class="mt-2 space-y-1.5 max-h-[320px] overflow-y-auto pr-0.5">${rows.slice(0, 60).map((r, i) => `<div class="px-3 py-2 rounded-2xl bg-[#F2F2F7] text-[13px] leading-relaxed">
            <div class="font-bold text-gray-900">${i + 1}. ${ibFmtDate(String(r.delivery_date || '').slice(0, 10))} · ${svEsc(r.store_name || r.store_code || '')}</div>
            <div class="text-gray-800">${svEsc(r.product_name || r.product_code || '제품 미기재')}${r.qty ? ` · 수량 ${svEsc(r.qty)}${r.unit ? ' ' + svEsc(r.unit) : ''}` : ''}${r.content ? ` · <b>${svEsc(r.content)}</b>` : ''}</div>
            ${r.detail ? `<div class="text-gray-600 whitespace-pre-line">${svEsc(r.detail)}</div>` : ''}
          </div>`).join('')}${rows.length > 60 ? `<div class="text-[12px] text-gray-400 px-1">외 ${rows.length - 60}건은 특이사항 관리에서 확인해 주세요.</div>` : ''}</div>
        <div class="mt-2">${ibBtn('data-ib-go="특이사항 관리"', '특이사항 관리 열기')}</div>`);
    }

    // ----- ○○매장 배송 누가 갔어? / 기사 누구야? → 날짜 선택 → 그날 배송 간 기사 -----
    async function ibSkillWhoDrove(t) {
      const dt = ibParseDate(t);
      const q = ibStrip(dt ? t.replace(dt.m, ' ') : t, /(누가|누구(야|예요|였어|였지|인가요)?|배송|배달|갔(어|지|나|니|었어)?|가(는|던)?|기사님?|이름|매장|에|은|는|이|가|의|좀|알려\s*줘|알려|요)/g);
      if (!q) { ibBot('어느 매장인가요?'); ib.awaitKind = 'whodrove'; ib.await = (ans) => ibSkillWhoDrove(`${dt ? dt.v + ' ' : ''}${ans} 누가 갔어`); return; }
      if (dt) { await ibSkillDispatch(`${dt.v} ${q} 기사`); return; }
      ib.whoQ = q;
      const dates = (await ibRecentDates()).slice(0, 6);
      ibBot(`<b>${svEsc(q)}</b> 배송, 어느 날짜를 볼까요?<div class="mt-2 flex flex-wrap gap-1.5">${dates.map(d => ibBtn(`data-ib-wd="${d}"`, ibFmtDate(d))).join('')}</div><div class="mt-1.5 text-[12px] text-gray-500">"11/10", "어제"처럼 입력해도 돼요.</div>`);
      ib.awaitKind = 'whodrove'; ib.await = (ans) => { const d = ibParseDate(ans); if (d) return ibSkillDispatch(`${d.v} ${ib.whoQ} 기사`); ibBot('날짜를 알아듣지 못했어요. "11/10", "어제"처럼 알려 주세요.'); };
    }

    // ----- 출고(차감) : 목록 → 품목 → 출고일자 → 출고매장 → 확인 후 처리 -----
    const ibOut = { key: null, ids: [], date: null, store: '', words: '' };
    function ibOutListFrom(t) {
      const lists = isAllLists();
      if (/이천/.test(t)) return lists.filter(l => l.key === 'distrib_icheon');
      if (/오산/.test(t)) return lists.filter(l => l.key === 'distrib');
      const hit = lists.filter(l => t.includes(l.tab.name));
      return hit;
    }
    async function ibSkillOut(t) {
      if (!isState.me) { ibBot('출고하려면 먼저 사용자를 골라 주세요.'); isOpenUserPicker(); return; }
      if (!isState.tabs.length) await isLoadTabs();                    // 특이사항 관리를 아직 안 열었으면 탭 목록부터 불러옴
      const lists = isAllLists();
      if (!lists.length) { ibBot('출고할 목록(탭)이 없어요.'); return; }
      const names = lists.map(l => l.tab.name).concat(['오산', '이천', '밀양']).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      ibOut.words = ibStrip(t, new RegExp(`(${names}|차감|출고|처리|해\\s*줘|할게|하자|하기|시켜\\s*줘|등록|이고|리스트|목록|탭|에서|은|는|이|가|을|를|좀|요|→)`, 'g'));
      const hit = ibOutListFrom(t);
      if (hit.length === 1) { await ibOutPickItems(hit[0].key); return; }
      ibBot(`어느 목록에서 출고(차감)할까요?<div class="mt-2 flex flex-col items-start gap-1.5">${(hit.length ? hit : lists).map(l => ibBtn(`data-ib-ol="${svEsc(l.key)}"`, svEsc(l.name))).join('')}</div>`);
    }
    async function ibOutPickItems(key) {
      ibOut.key = key; ibOut.ids = []; ibOut.date = null; ibOut.store = ''; ibOut.qty = {}; ibOut.items = [];
      const { data, error } = await supabaseClient.from(IS_TAB_ITEMS).select('*').eq('tab', key).order('id').limit(500);
      if (error) { ibBot('목록을 불러오지 못했어요: ' + svEsc(dbErrorMessage(error))); return; }
      const items = data || [];
      ibOut.items = items;
      if (!items.length) { ibBot(`<b>${svEsc(isListName(key))}</b> 목록이 비어 있어요.`); return; }
      const w = (ibOut.words || '').split(' ').filter(x => x.length >= 1);
      const pre = (r) => w.length && w.every(x => String(r.product_name || '').includes(x) || String(r.product_code || '') === x);
      const anyPre = items.some(pre);
      ibBot(`<b>${svEsc(isListName(key))}</b>에서 출고할 품목을 골라 주세요.
        <div class="mt-2 max-h-[240px] overflow-y-auto space-y-1 pr-0.5">${items.map(r => `<label class="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer"><input type="checkbox" data-ib-oi="${r.id}" ${anyPre && pre(r) ? 'checked' : ''} class="w-4 h-4 accent-[#007AFF]"><span class="flex-1 min-w-0 truncate text-[13px] font-semibold text-gray-900">${svEsc(r.product_name || r.product_code || '')}</span><span class="flex-none text-[12px] font-bold text-gray-700">${svEsc(r.qty || '')}</span></label>`).join('')}</div>
        <div class="mt-2 flex gap-1.5">${ibBtn('data-ib-onext="all"', '전체 선택')}${ibBtn('data-ib-onext="1"', '다음', true)}</div>`);
    }
    function ibOutAskQty(from) {                                         // 수량 2개 이상인 품목 : 몇 개 출고할지 (1개는 바로)
      const list = ibOut.ids.map(id => ibOut.items.find(r => r.id === id)).filter(Boolean);
      const i = list.findIndex((r, k) => k >= from && (isQtyNum(r.qty) || 0) >= 2);
      if (i < 0) { ibOutAskDate(); return; }
      const r = list[i], tot = isQtyNum(r.qty), nm = r.product_name || r.product_code || '';
      const opts = [...new Set([1, 2, 3, 5].filter(n => n < tot))];
      ibBot(`<b>${svEsc(nm)}</b>${ibJosaRo(nm) === '로' ? '는' : '은'} <b>${svEsc(r.qty)}개</b> 있어요. 몇 개 출고할까요?<div class="mt-2 flex flex-wrap gap-1.5">${opts.map(n => ibBtn(`data-ib-oq="${r.id}|${n}|${i}"`, `${n}개`)).join('')}${ibBtn(`data-ib-oq="${r.id}|${tot}|${i}"`, `전부 (${svEsc(r.qty)}개)`, true)}</div><div class="mt-1.5 text-[12px] text-gray-500">숫자로 입력해도 돼요.</div>`);
      ib.awaitKind = 'tabout';
      const handler = (ans) => { const n = parseFloat(String(ans).replace(/[^\d.]/g, '')); if (!(n > 0) || n > tot) { ibBot(`1 ~ ${tot} 사이 숫자로 알려 주세요.`); ib.awaitKind = 'tabout'; ib.await = handler; return; } ibOutSetQty(r.id, n, i); };
      ib.await = handler;
    }
    function ibOutSetQty(id, n, i) {
      ib.await = null; ib.awaitKind = null;
      ibOut.qty[id] = n;
      ibOutAskQty(i + 1);
    }
    function ibOutAskDate() {
      ibBot(`출고일자는 언제인가요?<div class="mt-2 flex flex-wrap gap-1.5">${[0, -1].map(o => ibBtn(`data-ib-od="${ibToday(o)}"`, `${o ? '어제' : '오늘'} ${ibFmtDate(ibToday(o))}`)).join('')}</div><div class="mt-1.5 text-[12px] text-gray-500">"11/12"처럼 입력해도 돼요.</div>`);
      const handler = (ans) => { const d = ibParseDate(ans); if (!d) { ibBot('날짜를 알아듣지 못했어요. "오늘", "11/12"처럼 알려 주세요.'); ib.awaitKind = 'tabout'; ib.await = handler; return; } ibOutSetDate(d.v); };
      ib.awaitKind = 'tabout'; ib.await = handler;
    }
    function ibOutSetDate(v) {
      ibOut.date = v;
      ibBot('출고매장은 어디인가요? <span class="text-[12px] text-gray-500">(매장명을 입력해 주세요)</span>');
      ib.awaitKind = 'tabout'; ib.await = (ans) => ibOutSetStore(ans);
    }
    // 출고매장 : 주문 업로드 · 배차 업로드에서 가장 최근 매장을 찾아 추천 → 없으면 비슷한 매장 / 입력한 그대로
    let ibStorePool = null, ibStorePoolAt = 0;
    async function ibOutStorePool() {                                   // 최근 배차 · 주문 매장 (비슷한 이름 찾기용)
      if (ibStorePool && Date.now() - ibStorePoolAt < 10 * 60 * 1000) return ibStorePool;
      const m = new Map();
      const add = (name, code, date) => { name = String(name || '').trim(); if (!name) return; const p = m.get(name); if (!p || String(date || '') > String(p.date || '')) m.set(name, { name, code: code || (p && p.code) || '', date: date || (p && p.date) || '' }); };
      try { const { data } = await supabaseClient.from('dispatch_data').select('business_name,business_code,delivery_date').order('delivery_date', { ascending: false }).limit(5000); (data || []).forEach(r => add(r.business_name, r.business_code, r.delivery_date)); } catch (e) {}
      try { const { data } = await supabaseClient.from('order_data').select('store_name,store_code,delivery_date').order('delivery_date', { ascending: false }).limit(5000); (data || []).forEach(r => add(r.store_name, r.store_code, r.delivery_date)); } catch (e) {}
      ibStorePool = [...m.values()]; ibStorePoolAt = Date.now();
      return ibStorePool;
    }
    async function ibOutSetStore(text) {
      const q = String(text || '').trim();
      if (!q) { ibOutSetDate(ibOut.date); return; }
      const m = new Map();
      const add = (name, code, date) => { name = String(name || '').trim(); if (!name) return; const p = m.get(name); if (!p || String(date || '') > String(p.date || '')) m.set(name, { name, code: code || (p && p.code) || '', date: date || (p && p.date) || '' }); };
      const like = `%${homeLikeEsc(q)}%`;
      try {
        const [d, o] = await Promise.all([
          supabaseClient.from('dispatch_data').select('business_name,business_code,delivery_date').ilike('business_name', like).order('delivery_date', { ascending: false }).limit(300),
          supabaseClient.from('order_data').select('store_name,store_code,delivery_date').ilike('store_name', like).order('delivery_date', { ascending: false }).limit(300)]);
        (d.data || []).forEach(r => add(r.business_name, r.business_code, r.delivery_date));
        (o.data || []).forEach(r => add(r.store_name, r.store_code, r.delivery_date));
      } catch (e) {}
      // 정렬 : 이름이 똑같은 매장 → 가장 최근 배송일 → 이름이 짧은 순
      let list = [...m.values()].sort((a, b) => (b.name === q) - (a.name === q) || String(b.date).localeCompare(String(a.date)) || a.name.length - b.name.length);
      let similar = false;
      if (!list.length) {                                                // 이름이 들어간 매장이 없으면 비슷한 이름
        const pool = await ibOutStorePool();
        list = ibRank(q, pool, 6).map(x => x.it); similar = true;
      }
      ibOut.storeCands = list.slice(0, 6);
      const when = (it) => it.date ? ` · 최근 ${ibFmtDate(String(it.date).slice(0, 10))}` : '';
      const raw = ibBtn(`data-ib-os="__raw"`, `입력한 그대로 '${svEsc(q)}'`);
      ibOut.storeRaw = q;
      if (!list.length) {
        ibBot(`주문 · 배차 업로드에서 <b>'${svEsc(q)}'</b>${ibJosaWa(q)} 비슷한 매장을 찾지 못했어요.<div class="mt-2 flex flex-wrap gap-1.5">${raw}</div><div class="mt-1.5 text-[12px] text-gray-500">다른 이름으로 다시 입력해도 돼요.</div>`);
        ib.awaitKind = 'tabout'; ib.await = (ans) => ibOutSetStore(ans);
        return;
      }
      const top = list[0];
      const others = list.slice(1, 6);
      ibBot(`${similar ? `<b>'${svEsc(q)}'</b>${ibJosaWa(q)} 딱 맞는 매장이 없어 비슷한 매장을 찾았어요.` : `주문 · 배차 업로드 기준 가장 최근 매장이에요.`}
        <div class="mt-2 space-y-1">
          <button type="button" data-ib-os="0" class="ios-btn-tap ib-pop w-full flex items-center gap-2 px-2.5 py-2 rounded-xl border border-[#007AFF] bg-blue-50 text-left"><span class="flex-1 min-w-0"><b class="block truncate text-[13px] text-gray-900">${svEsc(top.name)}</b><span class="block text-[12px] text-gray-500">${svEsc(top.code || '')}${when(top)}</span></span><span class="flex-none px-2 py-1 rounded-lg bg-[#007AFF] text-white text-[12px] font-bold">${similar ? '이 매장' : '추천'}</span></button>
          ${others.map((it, k) => `<button type="button" data-ib-os="${k + 1}" class="ios-btn-tap ib-pop w-full flex items-center gap-2 px-2.5 py-2 rounded-xl border border-gray-200 bg-gray-50 text-left"><span class="flex-1 min-w-0"><span class="block truncate text-[13px] font-semibold text-gray-800">${svEsc(it.name)}</span><span class="block text-[12px] text-gray-500">${svEsc(it.code || '')}${when(it)}</span></span></button>`).join('')}
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">${raw}</div>`);
      ib.awaitKind = 'tabout'; ib.await = (ans) => ibOutSetStore(ans);   // 다른 이름을 입력하면 다시 찾기
    }
    function ibOutConfirm(store) {
      ibOut.store = store;
      const L = isLs(ibOut.key);
      ibBot(`이대로 출고(차감)할까요?
        <div class="mt-1.5 px-3 py-2 rounded-2xl bg-[#F2F2F7] text-[13px] leading-relaxed">
          <div>목록 <b>${svEsc(isListName(ibOut.key))}</b></div>
          <div>품목 <b>${ibOut.ids.length}개</b>${ibOut.names ? ` <span class="text-gray-500">(${svEsc(ibOut.names)})</span>` : ''}</div>
          ${Object.keys(ibOut.qty || {}).length ? `<div>수량 ${Object.entries(ibOut.qty).map(([id, n]) => { const r = (ibOut.items || []).find(x => x.id === +id) || {}; return `<b>${svEsc(r.product_name || r.product_code || '')} ${svEsc(String(n))}${(isQtyNum(r.qty) || 0) > n ? ` / ${svEsc(r.qty)}` : ''}개</b>`; }).join(', ')}</div>` : ''}
          <div>출고일자 <b>${ibFmtDate(ibOut.date)}</b></div>
          <div>출고매장 <b>${svEsc(store)}</b></div>
        </div>
        <div class="mt-2 flex gap-1.5">${ibBtn('data-ib-ogo="1"', '출고 처리', true)}${ibBtn('data-ib-ogo="0"', '취소')}</div>`);
    }
    // 때때 : 출고 원복 ("출고 취소", "원복", "복구")
    async function ibSkillUndoOut() {
      if (!isState.tabs.length) await isLoadTabs();                    // 목록 이름 표시용
      const { data, error } = await supabaseClient.from(IS_TAB_OUT).select('*').order('id', { ascending: false }).limit(30);
      if (error) { ibBot('출고 기록을 불러오지 못했어요: ' + svEsc(dbErrorMessage(error))); return; }
      const list = (data || []);
      if (!list.length) { ibBot('되돌릴 출고 기록이 없어요.'); return; }
      ibBot(`어떤 출고를 원복할까요? <span class="text-[12px] text-gray-500">(최근 30건 · '때때' 표시는 때때에서 처리한 건)</span>
        <div class="mt-2 max-h-[260px] overflow-y-auto space-y-1 pr-0.5">${list.map(r => `<label class="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer"><input type="checkbox" data-ib-ui="${r.id}" class="w-4 h-4 accent-[#007AFF]"><span class="flex-1 min-w-0"><span class="block truncate text-[13px] font-semibold text-gray-900">${svEsc(r.product_name || r.product_code || '')} <b>${svEsc(r.qty || '')}</b></span><span class="block truncate text-[12px] text-gray-500">${svEsc(isListName(r.tab))} · ${ibFmtDate(r.out_date)} · ${svEsc(r.out_store || '')}${r.via === 'ttaettae' ? ' · 때때' : ''}</span></span></label>`).join('')}</div>
        <div class="mt-2">${ibBtn('data-ib-undosel="1"', '선택한 출고 원복', true)}</div>`);
    }
    async function ibUndoOut(ids) {
      try {
        const recs = await isTabOutUndo(ids, { via: 'ttaettae' });
        ibBot(`<b>원복했어요.</b> ${recs.length}개 품목을 원래 목록으로 되돌렸어요.<div class="mt-1 text-[12px] text-gray-600">${recs.slice(0, 5).map(r => `${svEsc(isListName(r.tab))} · ${svEsc(r.product_name || '')} ${svEsc(r.qty || '')}`).join('<br>')}</div>`);
      } catch (e) { ibBot('원복하지 못했어요: ' + svEsc(dbErrorMessage(e))); }
    }
    async function ibOutGo() {
      try {
        const items = await isTabOutRun(ibOut.key, ibOut.ids, ibOut.date, ibOut.store, { via: 'ttaettae', qty: ibOut.qty || {} });
        ib.lastOut = items.outIds || [];
        ibBot(`<b>출고 처리했어요.</b> ${items.length}개 품목 · ${ibFmtDate(ibOut.date)} · ${svEsc(ibOut.store)}${ib.lastOut.length ? `<div class="mt-2">${ibBtn(`data-ib-undo="${ib.lastOut.join(',')}"`, '되돌리기 (원복)')}</div>` : ''}<div class="mt-1 text-[12px] text-gray-500">기록은 해당 탭의 <b>다운로드</b>로 받을 수 있어요.</div>`);
        if (isState.tab !== 'home' && isTabSt.tab) isReloadTabLists();
      } catch (e) { ibBot('출고하지 못했어요: ' + svEsc(dbErrorMessage(e))); }
    }

    async function ibSend(textArg) {
      const el = ibEl('ibInput');
      const text = String(textArg ?? el.value).trim();
      if (!text) return;
      el.value = ''; el.dispatchEvent(new Event('input'));
      const LABEL = { __skip: '건너뛰기', __yes: '맞아요, 등록', __cancel: '취소', __ok: '네, 맞아요', __no: '아니요' };
      const shown = LABEL[text] || (/^\d{4}-\d{2}-\d{2}$/.test(text) ? ibFmtDate(text) : text);
      ibPush('me', svEsc(shown).replace(/\n/g, '<br>'));
      if (!supabaseClient) { ibBot('서버에 연결되어 있지 않아요.'); return; }
      const t = text.replace(/\s+/g, ' ');
      if ((t === '__yes' && ib.step !== 'confirm') || (t === '__skip' && !IB_OPTIONAL.has(ib.step)) || ((t === '__ok' || t === '__no') && !ib.ask)) { ib.msgs.pop(); ibRender(); return; }
      ib.typing = true; ibRender();
      try {
        // 네 / 아니요 확인 대기
        if (ib.ask) {
          const a = ib.ask; ib.ask = null;
          if (/^(__ok|네|응|맞아|맞아요|ㅇㅇ|예|yes)/i.test(t)) { await a.onYes(); return; }
          if (/^(__no|아니|아뇨|노|no)/i.test(t)) { if (a.onNo) await a.onNo(); return; }
        }
        if (ib.await && !ib.step) {
          // 답을 기다리는 중이라도 다른 종류의 질문을 하면 그 질문으로 넘어감 (건의는 그대로 받음)
          const k = ib.awaitKind, it = ibIntent(t);
          const other = k !== 'feedback' && (!!ibMenuIntent(t) || (it && it !== k && it !== 'register') || /^(안녕|하이|고마워|감사|버전|때때\s*버전)/.test(t) || (it === 'register' && /\s/.test(t) && k !== 'budget' && !/^\S+$/.test(t) && /\d+\s*(개|박스|ea|봉|팩)/i.test(t)));
          if (!other) { const fn = ib.await; ib.await = null; ib.awaitKind = null; await fn(t); return; }
          ib.await = null; ib.awaitKind = null;
        }
        if (/^(도움말|사용 방법|help|\?)$/i.test(t)) { ibHelp(); ibRenderChips(); return; }
        if (/^(__cancel|취소|그만|처음|새로|초기화)$/.test(t)) { ib.draft = null; ib.pending = null; ib.step = null; ib.photo = null; ib.guess = null; ibBot('취소했어요. 새로 시작하려면 사진을 붙여넣거나 말씀해 주세요.'); ibRenderChips(); return; }
        if (ib.step === 'confirm') {
          if (/^(__yes|맞아요.*|네|응|ㅇㅇ|좋아|ok|오케이|등록|저장)$/i.test(t)) { await ibCommit(true, true); return; }
          const m = t.match(/^(배송일|날짜|매장명?|거래처|제품명?|수량|내용|상세(?:내용)?|주체|귀책)\s*[:：]?\s*(.*)$/);
          if (m) {
            const map = { 배송일: 'delivery_date', 날짜: 'delivery_date', 매장: 'store', 매장명: 'store', 거래처: 'store', 제품: 'product', 제품명: 'product', 수량: 'qty', 내용: 'content', 상세: 'detail', 상세내용: 'detail', 주체: 'subject', 귀책: 'fault' };
            const f = map[m[1]];
            if (m[2] && !(ib.draft.items && (f === 'product' || f === 'qty'))) { ib.step = f; if (f === 'store') { ib.draft.product_code = ''; ib.draft.product_name = ''; } await ibAnswer(f, m[2].trim()); }
            else ibEditField(f);
            return;
          }
          ibBot('등록하려면 <b>맞아요, 등록</b>을 눌러 주세요. 고치려면 항목 옆 <b>수정</b>을 누르거나 "수량 5"처럼 말씀해 주세요.');
          return;
        }
        // 후보 고르기 대기 중이면 번호 · 이름으로 선택
        if (ib.pending) {
          const p = ib.pending, n = parseInt(t, 10);
          const pick = Number.isInteger(n) && String(n) === t && n >= 1 && n <= p.items.length ? p.items[n - 1] : p.items.find(it => it.name === t || it.code === t);
          if (pick) { ib.pending = null; ib.msgs.pop(); await ibApplyPick(p.kind, pick, p); return; }
          ib.pending = null;                   // 다른 말을 했으면 그 말로 다시 처리
        }
        // 단계 중간에 여러 정보를 한 번에 말한 경우 → 문장으로 해석
        const pre = ib.step && !t.startsWith('__') ? ibParse(t) : null;
        const isSentence = pre && (
          (ib.step === 'delivery_date' && !ibParseDate(t) && /\s/.test(t)) ||
          ((ib.step === 'store' || ib.step === 'product') && (['delivery_date', 'qty', 'content', 'subject', 'fault', 'detail'].some(k => pre[k]) || /[,，]/.test(t))));
        if (ib.step && !isSentence) { await ibAnswer(ib.step, text); return; }
        // 새 질문 : 특이사항 등록이 아니면 홈페이지 도우미로 답변
        if (!ib.step && !ib.draft) {
          if (ibSmallTalk(t)) return;
          const menu = ibMenuIntent(t);
          if (menu) { ibBot(`<b>${svEsc(menu)}</b> 화면을 열게요.`); ibGo(menu); return; }
          if (/^(건의|불편|개선|제안|요청)(사항)?/.test(t) || /(불편해|개선해\s*줘|이상해|틀렸어|잘못\s*(알려|답))/.test(t)) { const rest = t.replace(/^(건의|불편|개선|제안|요청)(사항)?\s*[:：]?\s*/, ''); ibAskFeedback(rest.length >= 4 ? t : ''); return; }
          if (await ibTryFaq(t)) return;
          const intent = ibIntent(t);
          if (intent === 'budget') { await ibSkillBudget(t); return; }
          if (intent === 'undoout') { await ibSkillUndoOut(); return; }
          if (intent === 'tabout') { await ibSkillOut(t); return; }
          if (intent === 'claim') { await ibSkillClaim(t); return; }
          if (intent === 'whodrove') { await ibSkillWhoDrove(t); return; }
          if (intent === 'stats') { await ibSkillIssueStats(t); return; }
          if (intent === 'order') { await ibSkillOrder(t); return; }
          if (intent === 'dispatch') { await ibSkillDispatch2(t); return; }
          if (intent === 'contact') { await ibSkillContact(t); return; }
          if (!intent && ibParse(t)._words.length <= 1 && !ibParseDate(t)) {
            ibLogFeedback('unanswered', t, ibRecentText(4));
            ibCapabilities(`'${svEsc(t)}'${ibJosaRo(t)}는 아직 잘 모르겠어요. 이런 걸 도와드릴 수 있어요.`);
            return;
          }
        }
        if (!isState.me) { ibBot('특이사항을 등록하려면 먼저 사용자를 골라 주세요.'); isOpenUserPicker(); return; }
        ibSentenceToDraft(t);
        await ibNext();
      } catch (e) {
        ibBot('자료를 찾는 중 오류가 났어요: ' + svEsc(e.message || String(e)));
      } finally {
        ib.typing = false; ibRender();
      }
    }
    async function ibCommit(save) {
      const d = ib.draft; if (!d) return;
      if (!isState.me) { ibBot('먼저 사용자를 골라 주세요.'); isOpenUserPicker(); return; }
      const photoIds = (d._photos || []).map(x => x.recordId).filter(Boolean);
      if (isState.tab !== 'home') isSwitchTab('home');
      const shared = {};
      ['delivery_date', 'store_code', 'store_name', 'content', 'detail', 'subject', 'fault', 'inbound', 'data_reg'].forEach(k => { if (d[k]) shared[k] = d[k]; });
      shared.detail = ['■ 때때에서 작성됨', ibDetailOf(d)].filter(Boolean).join('\n');   // 때때로 등록한 건 표시
      const lines = d.items ? d.items.map(it => ({ product_code: it.product_code, product_name: it.product_name, qty: it.qty })) : [{ product_code: d.product_code, product_name: d.product_name, qty: d.qty }];
      const ids = [];
      for (const ln of lines) {
        const fields = { ...shared };
        ['product_code', 'product_name', 'qty'].forEach(k => { if (ln[k]) fields[k] = ln[k]; });
        const id = isAddRow(fields);
        if (!id) { ibBot('행을 추가하지 못했어요. 사용자 선택과 서버 상태를 확인해 주세요.'); return; }
        await isDraftSet(id, fields, true);               // 코드로 자동 칸 채우기 (메인센터 · 고객사 · 온도 등)
        const dd = isState.drafts.get(id);                // 사용자가 고른 이름은 그대로 유지
        if (dd) { if (fields.store_name) dd.patch.store_name = fields.store_name; if (fields.product_name) dd.patch.product_name = fields.product_name; }
        ids.push(id);
      }
      if (photoIds.length) ibLinks.set(ids[0], photoIds);
      try { isSelect(ids[0], 'content', { noScroll: true }); } catch (e) {}
      ib.draft = null; ib.pending = null; ib.step = null; ib.photo = null; ib.guess = null;
      ibRenderChips();
      if (!save) return;
      const before = isState.rows.length;
      await isSaveDrafts();
      const failed = ids.filter(id => isState.drafts.has(id)).length;
      const saved = isState.rows.slice(before);
      ibBot(failed ? `${ids.length - failed}행 저장, ${failed}행은 저장하지 못했어요. 특이사항 관리 시트에서 <b>저장</b>을 다시 눌러 주세요.`
        : `<b>등록했어요.</b>${saved.length > 1 ? ` <span class="text-[12px] text-gray-500">${saved.length}행</span>` : ''}<div class="mt-1.5 px-3 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-[13px] leading-relaxed text-emerald-900">${saved.map(r => [ibFmtDate(r.delivery_date), r.store_name, r.product_name, r.qty ? '수량 ' + r.qty : '', r.content, r.fault ? '귀책 ' + r.fault : ''].filter(Boolean).map(svEsc).join(' · ')).join('<br>')}${photoIds.length ? `<br>사진 ${photoIds.length}장` : ''}</div><div class="mt-1 text-[12px] text-gray-500">잘못 들어간 건 특이사항 관리 시트에서 고칠 수 있어요.</div>`);
    }
    // ---------- 등록 도우미 : 사진 → 때때 판단 → 유형 선택 → 설명 → 자동 등록 ----------
    //  때때 연결 정보(주소 · 봇 키)는 코드에 넣지 않고 Supabase app_settings('ttaettae_bot')에 저장
    const IB_BRAIN_DEFAULT = 'https://ttaettae-brain.jette-miryang.workers.dev';
    const IB_PHOTO_BUCKET = 'issue-photos';
    let ibConn = { url: IB_BRAIN_DEFAULT, key: '' }, ibConnLoaded = false;
    // 때때 유형 (때때 서버 /api/v1/labels 와 같은 이름 · 서버에서 다시 받아 최신으로 맞춤)
    let IB_LABELS = [['package_tear', '파손 또는 찢어짐'], ['dent', '찌그러짐'], ['wet', '젖음'], ['leak', '내용물 샘'], ['content_damage', '상품 파손'], ['label_damage', '훼손'], ['quality_foreign', '품질불량(이물질)'], ['quality_spoiled', '품질불량(변질)'], ['weight_short', '중량 부족']];
    let ibLabelsLoaded = false;
    const ibLinks = new Map();          // 저장 전 행 id → 사진 기록 id 목록
    async function ibLoadConn(force) {
      if (ibConnLoaded && !force) return ibConn;
      try {
        const { data } = await supabaseClient.from(SETTINGS_TABLE).select('value').eq('key', 'ttaettae_bot').limit(1);
        const v = data && data[0] && data[0].value;
        ibConn = { url: String((v && v.url) || IB_BRAIN_DEFAULT).replace(/\/$/, ''), key: String((v && v.key) || '') };
        ibConnLoaded = true;
      } catch (e) {}
      return ibConn;
    }
    async function ibLoadLabels() {
      if (ibLabelsLoaded) return;
      ibLabelsLoaded = true;
      try {
        await ibLoadConn();
        const r = await fetch(ibConn.url + '/api/v1/labels');
        const j = await r.json();
        const list = (Array.isArray(j) ? j : j.labels || []).filter(x => x && x.id && x.id !== 'none' && x.id !== 'unknown').map(x => [x.id, x.ko || x.label_ko || x.id]);
        if (list.length) IB_LABELS = list;
      } catch (e) {}
    }
    function ibJosaWa(word) {             // 받침에 맞춰 '와/과'
      const h = String(word || '').match(/[가-힣](?=[^가-힣]*$)/);
      if (!h) return '와(과)';
      return (h[0].charCodeAt(0) - 0xAC00) % 28 === 0 ? '와' : '과';
    }
    function ibJosaRo(word) {             // 받침에 맞춰 '으로/로' (괄호로 끝나면 괄호 안 마지막 글자 기준)
      const hangul = String(word || '').match(/[가-힣](?=[^가-힣]*$)/);
      const ch = hangul ? hangul[0] : '', code = ch.charCodeAt(0) - 0xAC00;
      if (code < 0 || code > 11171) return '(으)로';
      const jong = code % 28;
      return jong === 0 || jong === 8 ? '로' : '으로';
    }
    async function ibPrepImage(file) {    // 최대 1600px JPEG 로 줄임 (비율 유지)
      try {
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        if (scale === 1 && file.size < 1.5e6 && /jpe?g/i.test(file.type)) return file;
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
        return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
      } catch (e) { return file; }
    }
    async function ibSavePhoto(file) {    // Supabase 저장소(issue-photos)에 보관 + 기록
      const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const tab = isState.tab || 'home';
      const ext = /png/i.test(file.type) ? 'png' : 'jpg';
      const path = `${tab}/${day}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const up = await supabaseClient.storage.from(IB_PHOTO_BUCKET).upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
      if (up.error) throw up.error;
      const { data, error } = await supabaseClient.from('issue_sheet_photos').insert({ tab, storage_path: path, mime: file.type || 'image/jpeg', size_bytes: file.size || null, created_by: isState.me }).select('id').single();
      if (error) throw error;
      return data.id;
    }
    async function ibAnalyze(file) {      // 때때 두뇌에게 사진 판단 요청
      await ibLoadConn();
      if (!ibConn.key) throw Object.assign(new Error('no_key'), { noKey: true });
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 80000);
      try {
        const fd = new FormData(); fd.append('image', file, file.name || 'photo.jpg');
        const r = await fetch(ibConn.url + '/api/v1/analyze', { method: 'POST', headers: { 'X-Bot-Key': ibConn.key }, body: fd, signal: ctl.signal });
        if (r.status === 401) throw Object.assign(new Error('bad_key'), { badKey: true });
        if (!r.ok) throw new Error('때때 응답 ' + r.status);
        return await r.json();
      } finally { clearTimeout(timer); }
    }
    function ibFeedback(photo, issueId, confirmed) {     // 고른 유형을 때때 검토 대기열로 (학습은 관리자 승인 후)
      if (!photo || !photo.analysisId || !ibConn.key) return;
      const fd = new FormData();
      fd.append('analysisId', photo.analysisId);
      fd.append('action', confirmed ? 'confirm_yes' : 'selected:' + issueId);
      fd.append('customerLabel', issueId);
      fetch(ibConn.url + '/api/v1/feedback', { method: 'POST', headers: { 'X-Bot-Key': ibConn.key }, body: fd }).catch(() => {});
    }
    // 붙여넣은(Ctrl+V) 사진은 바로 올리지 않고 먼저 확인 (잘못 붙여넣기 방지)
    function ibConfirmPaste(files) {
      files = [...files].filter(f => f && /^image\//.test(f.type)).slice(0, 6);
      if (!files.length) return;
      const thumbs = files.map(f => `<img src="${URL.createObjectURL(f)}" alt="붙여넣은 사진" class="max-w-[150px] max-h-[160px] rounded-xl object-cover border border-gray-200">`).join('');
      ibYesNo(`붙여넣은 사진${files.length > 1 ? ` ${files.length}장` : ''}이 맞나요?<div class="mt-2 flex flex-wrap gap-1.5">${thumbs}</div>`,
        () => ibHandlePhotos(files),
        () => ibBot('사진을 넣지 않았어요. 필요하면 다시 붙여넣어 주세요.'));
      ib.msgs[ib.msgs.length - 1].html = ib.msgs[ib.msgs.length - 1].html.replace('네, 맞아요', '네, 이 사진이에요').replace('>아니요<', '>아니요, 취소<');
      ibRender();
    }
    async function ibHandlePhotos(files) {
      files = [...files].filter(f => f && /^image\//.test(f.type));
      if (!files.length) return;
      if (!supabaseClient) { ibBot('서버에 연결되어 있지 않아요.'); return; }
      if (!isState.me) { ibBot('먼저 사용자를 골라 주세요.'); isOpenUserPicker(); return; }
      ibLoadLabels();
      if (!ib.draft) ib.draft = ibNewDraft();
      const d = ib.draft;
      d._photo = true; d._photos = d._photos || [];
      for (const raw of files) {
        const url = URL.createObjectURL(raw);
        ibPush('me', `<img src="${url}" alt="사진" class="max-w-[190px] max-h-[220px] rounded-xl object-cover">`);
        ibPush('bot', '<span class="text-gray-500"><i class="ph-bold ph-spinner-gap animate-spin"></i> 때때가 사진을 보는 중…</span>', { instant: true });
        const waitMsg = ib.msgs[ib.msgs.length - 1];
        const slow = setTimeout(() => { waitMsg.html = '<span class="text-gray-500"><i class="ph-bold ph-spinner-gap animate-spin"></i> 때때를 깨우는 중이라 조금 걸릴 수 있어요…</span>'; ibRender(); }, 8000);
        const file = await ibPrepImage(raw);
        const photo = { recordId: null, analysisId: null };
        d._photos.push(photo);
        const [saved, result] = await Promise.allSettled([ibSavePhoto(file), ibAnalyze(file)]);
        clearTimeout(slow);
        const wi = ib.msgs.indexOf(waitMsg); if (wi >= 0) ib.msgs.splice(wi, 1);
        if (saved.status === 'fulfilled') photo.recordId = saved.value;
        else ibBot('사진을 저장하지 못했어요: ' + svEsc(dbErrorMessage(saved.reason)) + ' (등록은 계속할 수 있어요)');
        const a = result.status === 'fulfilled' ? result.value : null;
        if (a) {
          photo.analysisId = a.id || null;
          if (photo.recordId) supabaseClient.from('issue_sheet_photos').update({ brain_analysis_id: a.id || null, brain_issue: a.issue || null, brain_label: a.label_ko || null, model_version: a.model_version != null ? String(a.model_version) : null }).eq('id', photo.recordId).then(() => {}, () => {});
        }
        ib.photo = photo;
        if (a && a.issue && !['unknown', 'none'].includes(a.issue) && a.label_ko) {
          ib.guess = { id: a.issue, ko: a.label_ko };
          ibBot(`<b>${svEsc(a.label_ko)}${ibJosaRo(a.label_ko)} 보여요. 맞나요?</b>
            <div class="mt-2 grid grid-cols-2 gap-1.5">
              <button type="button" data-ib-type="yes" class="py-1.5 rounded-lg bg-[#007AFF] text-white text-[12px] font-bold">맞아요</button>
              <button type="button" data-ib-type="other" class="py-1.5 rounded-lg bg-white border border-[#007AFF] text-[#007AFF] text-[12px] font-bold">다른 유형</button>
            </div>`);
        } else {
          ib.guess = null;
          const why = result.status === 'rejected' ? (result.reason || {}) : {};
          ibAskType(a ? (a.issue === 'none' ? '뚜렷한 문제가 보이지 않아요. 어떤 문제인지 골라 주세요.' : '사진만으로는 확실하지 않아요. 어떤 문제인지 골라 주세요.')
            : why.noKey ? '때때 봇 키가 아직 설정되지 않았어요(특이사항 관리 &gt; 설정). 우선 어떤 문제인지 골라 주세요.'
            : why.badKey ? '때때 봇 키가 맞지 않아요. 특이사항 관리 &gt; 설정에서 새 키를 넣어 주세요. 우선 어떤 문제인지 골라 주세요.'
            : '지금 때때와 연결이 안 돼요. 어떤 문제인지 골라 주세요.');
        }
      }
      ibRenderChips();
    }
    function ibAskType(msg) {
      ibBot(`${msg || '어떤 유형인가요?'}<div class="mt-2 flex flex-wrap gap-1.5">${IB_LABELS.map(([id, ko]) => `<button type="button" data-ib-type="${svEsc(id)}" data-ib-ko="${svEsc(ko)}" class="px-2.5 py-1 rounded-full bg-white border border-gray-300 text-[12px] font-bold text-gray-800 hover:border-[#007AFF] hover:text-[#007AFF]">${svEsc(ko)}</button>`).join('')}</div>`);
    }
    async function ibChooseType(id, ko, confirmed) {
      const d = ib.draft || (ib.draft = { ...ibNewDraft(), _photo: true, _photos: [] });
      d._reason = ko;                                                  // 사진 유형 = 사유 → 상세내용 (내용은 양식 목록에서 따로 고름)
      ibPush('me', svEsc(ko));
      const photo = ib.photo;
      if (photo && photo.recordId) supabaseClient.from('issue_sheet_photos').update({ chosen_issue: id, chosen_label: ko }).eq('id', photo.recordId).then(() => {}, () => {});
      ibFeedback(photo, id, confirmed);
      ib.guess = null;
      ibBot(`좋아요, 사유 <b>${svEsc(ko)}</b>${ibJosaRo(ko) === '로' ? '는' : '은'} 상세내용에 넣을게요.`);
      await ibNext();
    }
    function ibLinkPhotos(tempId, realId) {
      const ids = ibLinks.get(tempId);
      if (!ids || !ids.length) return;
      ibLinks.delete(tempId);
      supabaseClient.from('issue_sheet_photos').update({ row_id: realId }).in('id', ids).then(() => {}, () => {});
    }
    // ----- 설정 : 때때 연결 (Supabase app_settings) -----

    // ---------- 특이사항 관리 설정 > 때때 개선함 ----------
    const ibImp = { tab: 'open', rows: [], faq: [], teachQ: '' };
    async function ibOpenImprove() {
      if (!(isLoggedIn && currentRole === 'office')) return;
      ibCloseSettings();
      ibImp.tab = 'open'; ibImp.teachQ = '';
      const m = ibEl('ibImpModal'); m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      await ibImpLoad();
    }
    function ibCloseImprove() { const m = ibEl('ibImpModal'); m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none'); }
    async function ibImpLoad() {
      ibEl('ibImpBody').innerHTML = '<div class="py-8 text-center text-[13px] text-gray-400">불러오는 중…</div>';
      const [fb] = await Promise.all([supabaseClient.from(IB_FB_TABLE).select('*').order('created_at', { ascending: false }).limit(300), ibLoadFaq(true)]);
      ibImp.rows = fb.error ? [] : (fb.data || []);
      ibImp.err = fb.error ? dbErrorMessage(fb.error) : '';
      ibImp.faq = ibFaq.slice();
      ibImpRender();
      ibImpBadge();
    }
    async function ibImpBadge() {
      try {
        const { count } = await supabaseClient.from(IB_FB_TABLE).select('id', { count: 'exact', head: true }).eq('status', 'open');
        const b = ibEl('ibImpBadge'); b.textContent = count ? String(count) : ''; b.classList.toggle('hidden', !count);
      } catch (e) {}
    }
    function ibImpRender() {
      ibEl('ibImpModal').querySelectorAll('[data-imp-tab]').forEach(b => b.classList.toggle('active', b.dataset.impTab === ibImp.tab));
      const body = ibEl('ibImpBody');
      const KIND = { feedback: ['건의', 'bg-blue-50 text-[#007AFF]'], unanswered: ['모른 질문', 'bg-amber-50 text-amber-700'], bad: ['답 오류', 'bg-red-50 text-[#FF3B30]'] };
      const fmt = (ts) => { const d = new Date(ts); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
      if (ibImp.tab === 'faq') {
        body.innerHTML = `<div class="p-3 rounded-2xl border border-[#AF52DE]/30 bg-[#AF52DE]/5">
            <div class="text-[12px] font-bold text-gray-700">새 답 가르치기</div>
            <input id="ibFaqQ" type="text" value="${svEsc(ibImp.teachQ)}" placeholder="질문 (예: 택배 마감 몇 시야?)" class="mt-1.5 w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px] outline-none focus:ring-2 focus:ring-purple-200">
            <textarea id="ibFaqA" rows="3" placeholder="때때가 할 답 (예: 택배 마감은 매일 16시예요.)" class="mt-1.5 w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px] outline-none focus:ring-2 focus:ring-purple-200 resize-y"></textarea>
            <div class="mt-1.5 flex justify-end"><button type="button" onclick="ibFaqAdd()" class="ios-btn-tap px-3.5 py-2 rounded-xl bg-[#AF52DE] text-white text-[13px] font-bold">가르치기</button></div>
          </div>` + (ibImp.faq.length ? ibImp.faq.map((f, i) => `<div class="p-3 rounded-2xl border border-gray-200 bg-white">
            <div class="flex items-start gap-2"><span class="flex-none text-[12px] font-bold text-[#AF52DE] mt-0.5">Q</span><div class="flex-1 min-w-0 text-[13px] font-semibold text-gray-900">${svEsc(f.q)}</div><button type="button" onclick="ibFaqDel(${i})" class="flex-none text-[12px] font-bold text-[#FF3B30]">삭제</button></div>
            <div class="mt-1 flex items-start gap-2"><span class="flex-none text-[12px] font-bold text-gray-400 mt-0.5">A</span><div class="flex-1 min-w-0 text-[13px] text-gray-700 whitespace-pre-line">${svEsc(f.a)}</div></div>
          </div>`).join('') : '<div class="py-6 text-center text-[13px] text-gray-400">아직 가르친 답이 없어요.</div>');
        if (ibImp.teachQ) setTimeout(() => ibEl('ibFaqA') && ibEl('ibFaqA').focus(), 60);
        return;
      }
      if (ibImp.err) { body.innerHTML = `<div class="py-6 text-center text-[13px] text-[#FF3B30]">불러오지 못했어요: ${svEsc(ibImp.err)}</div>`; return; }
      const list = ibImp.rows.filter(r => (ibImp.tab === 'done') === (r.status === 'done'));
      if (!list.length) { body.innerHTML = `<div class="py-8 text-center text-[13px] text-gray-400">${ibImp.tab === 'done' ? '처리한 항목이 없어요.' : '새 건의나 모른 질문이 없어요 👍'}</div>`; return; }
      body.innerHTML = list.map(r => { const k = KIND[r.kind] || [r.kind, 'bg-gray-100 text-gray-600']; return `<div class="p-3 rounded-2xl border border-gray-200 bg-white">
          <div class="flex items-center gap-2 text-[12px]"><span class="px-1.5 py-0.5 rounded-md font-bold ${k[1]}">${k[0]}</span><span class="text-gray-500">${svEsc(r.created_by || '알 수 없음')} · ${fmt(r.created_at)}</span></div>
          <div class="mt-1.5 text-[14px] font-semibold text-gray-900 whitespace-pre-line break-words">${svEsc(r.text || '')}</div>
          ${r.context ? `<details class="mt-1"><summary class="text-[12px] text-gray-400 cursor-pointer">대화 보기</summary><div class="mt-1 p-2 rounded-xl bg-gray-50 text-[12px] text-gray-600 whitespace-pre-line break-words">${svEsc(r.context)}</div></details>` : ''}
          <div class="mt-2 flex flex-wrap gap-1.5">
            ${r.kind === 'unanswered' ? `<button type="button" onclick="ibImpTeach(${r.id})" class="ios-btn-tap px-2.5 py-1 rounded-lg bg-[#AF52DE] text-white text-[12px] font-bold">답 가르치기</button>` : ''}
            <button type="button" onclick="ibImpSet(${r.id}, '${r.status === 'done' ? 'open' : 'done'}')" class="ios-btn-tap px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 text-[12px] font-bold">${r.status === 'done' ? '다시 열기' : '처리 완료'}</button>
            <button type="button" onclick="ibImpDel(${r.id})" class="ios-btn-tap px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[#FF3B30] text-[12px] font-bold">삭제</button>
          </div></div>`; }).join('');
    }
    ibEl('ibImpModal').addEventListener('click', (e) => { const b = e.target.closest('[data-imp-tab]'); if (b) { ibImp.tab = b.dataset.impTab; ibImp.teachQ = ''; ibImpRender(); } });
    async function ibImpSet(id, status) {
      const { error } = await supabaseClient.from(IB_FB_TABLE).update({ status }).eq('id', id);
      if (error) { showToastNotification('저장 실패', dbErrorMessage(error), 'warning'); return; }
      const r = ibImp.rows.find(x => x.id === id); if (r) r.status = status;
      ibImpRender(); ibImpBadge();
    }
    function ibImpDel(id) {
      showConfirmModal(async () => {
        const { error } = await supabaseClient.from(IB_FB_TABLE).delete().eq('id', id);
        if (error) { showToastNotification('삭제 실패', dbErrorMessage(error), 'warning'); return; }
        ibImp.rows = ibImp.rows.filter(x => x.id !== id); ibImpRender(); ibImpBadge();
      }, '항목 삭제', '이 건의(질문)를 삭제할까요?');
    }
    function ibImpTeach(id) {
      const r = ibImp.rows.find(x => x.id === id); if (!r) return;
      ibImp.teachQ = r.text || ''; ibImp.teachFrom = id; ibImp.tab = 'faq'; ibImpRender();
    }
    async function ibFaqSave(list) {
      const res = await dbRun('때때 답 저장', async () => { await settingsSave([{ key: IB_FAQ_KEY, value: list }]); });
      if (!res.ok) return false;
      ibFaq = list.slice(); ibImp.faq = list.slice(); ibFaqLoaded = true;
      return true;
    }
    async function ibFaqAdd() {
      const q = ibEl('ibFaqQ').value.trim(), a = ibEl('ibFaqA').value.trim();
      if (!q || !a) { showToastNotification('입력 확인', '질문과 답을 모두 적어 주세요.', 'warning'); return; }
      const list = ibImp.faq.filter(f => f.q !== q).concat([{ q, a }]);
      if (!(await ibFaqSave(list))) return;
      if (ibImp.teachFrom) { await supabaseClient.from(IB_FB_TABLE).update({ status: 'done' }).eq('id', ibImp.teachFrom); const r = ibImp.rows.find(x => x.id === ibImp.teachFrom); if (r) r.status = 'done'; ibImp.teachFrom = null; ibImpBadge(); }
      ibImp.teachQ = '';
      ibImpRender();
      showToastNotification('가르치기 완료', '이제 비슷한 질문에 때때가 바로 답해요.', 'success');
    }
    async function ibFaqDel(i) {
      const list = ibImp.faq.slice(); list.splice(i, 1);
      if (await ibFaqSave(list)) ibImpRender();
    }
    async function ibOpenSettings() {
      if (!(isLoggedIn && currentRole === 'office')) { showToastNotification('접근 제한', '사무실 담당자만 설정할 수 있습니다.', 'warning'); return; }
      await ibLoadConn(true);
      ibEl('ibSetUrl').value = ibConn.url; ibEl('ibSetKey').value = ibConn.key;
      const st = ibEl('ibSetStatus'); st.className = 'mt-2 text-[12px] text-gray-500 min-h-[18px]';
      st.textContent = ibConn.key ? '저장된 키가 있어요.' : '아직 키가 없어요. 키가 없으면 사진 유형을 직접 고르게 됩니다.';
      const m = ibEl('ibSetModal'); m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      ibImpBadge();
      isRenderSetTabs();
    }
    function ibCloseSettings() { const m = ibEl('ibSetModal'); m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none'); }
    async function ibTestConn() {
      const url = (ibEl('ibSetUrl').value.trim() || IB_BRAIN_DEFAULT).replace(/\/$/, ''), key = ibEl('ibSetKey').value.trim();
      const st = ibEl('ibSetStatus');
      st.className = 'mt-2 text-[12px] text-gray-500 min-h-[18px]'; st.textContent = '확인 중… (때때가 잠들어 있으면 30초~1분 걸려요)';
      try {
        const r = await fetch(url + '/api/v1/connection-status', { headers: { 'X-Bot-Key': key } });
        if (r.status === 401) { st.className = 'mt-2 text-[12px] text-[#FF3B30] font-bold min-h-[18px]'; st.textContent = '봇 키가 맞지 않아요.'; return; }
        if (!r.ok) throw new Error('응답 ' + r.status);
        st.className = 'mt-2 text-[12px] text-emerald-600 font-bold min-h-[18px]'; st.textContent = '연결됐어요. 저장을 눌러 주세요.';
      } catch (e) {
        st.className = 'mt-2 text-[12px] text-[#FF3B30] font-bold min-h-[18px]'; st.textContent = '연결하지 못했어요: ' + (e.message || e) + ' (주소 또는 때때 서버 상태를 확인해 주세요)';
      }
    }
    async function ibSaveSettings() {
      const value = { url: (ibEl('ibSetUrl').value.trim() || IB_BRAIN_DEFAULT).replace(/\/$/, ''), key: ibEl('ibSetKey').value.trim() };
      const res = await dbRun('때때 연결 저장', async () => { await settingsSave([{ key: 'ttaettae_bot', value }]); });
      if (!res.ok) return;
      ibConn = value; ibConnLoaded = true; ibLabelsLoaded = false;
      ibCloseSettings();
      showToastNotification('저장 완료', value.key ? '때때 연결 정보가 저장되었습니다.' : '봇 키를 비웠습니다. 사진 유형은 직접 고르게 됩니다.', 'success');
    }
    // 입력 · 버튼
    ibEl('ibInput').addEventListener('paste', (e) => {
      const files = [...((e.clipboardData && e.clipboardData.items) || [])].filter(it => it.kind === 'file' && /^image\//.test(it.type)).map(it => it.getAsFile()).filter(Boolean);
      if (files.length) { e.preventDefault(); ibConfirmPaste(files); }
    });
    ibEl('ibInput').addEventListener('input', () => {
      const el = ibEl('ibInput'); el.style.height = 'auto'; el.style.height = Math.min(110, el.scrollHeight) + 'px';
      ibEl('ibSendBtn').className = 'ios-btn-tap w-9 h-9 flex-none rounded-full text-white flex items-center justify-center ' + (el.value.trim() ? 'bg-[#007AFF] ib-ready' : 'bg-gray-300');
    });
    ibEl('ibFile').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; ibHandlePhotos(f); });
    ibEl('ibPanel').addEventListener('dragover', (e) => { if ([...(e.dataTransfer.items || [])].some(i => i.kind === 'file')) e.preventDefault(); });
    ibEl('ibPanel').addEventListener('drop', (e) => { const f = [...(e.dataTransfer.files || [])]; if (f.length) { e.preventDefault(); ibHandlePhotos(f); } });
    ibEl('ibInput').addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ibSend(); }
      else if (e.key === 'Escape') ibToggle(false);
    });
    ibEl('ibPanel').addEventListener('paste', (e) => e.stopPropagation());
    // 예산 목록 안 검색 (입력하면 바로 추천 목록)
    ibEl('ibPanel').addEventListener('input', (e) => {
      const inp = e.target.closest('[data-ib-bsearch]'); if (!inp) return;
      const box = inp.parentElement.querySelector('[data-ib-blist]'); if (box) box.innerHTML = ibBudgetListHtml(inp.value.trim());
    });
    ibEl('ibPanel').addEventListener('keydown', (e) => {
      const inp = e.target.closest('[data-ib-bsearch]'); if (!inp) return;
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); const b = inp.parentElement.querySelector('[data-ib-bpick]'); if (b) b.click(); }
    });
    ibEl('ibPanel').addEventListener('click', (e) => {
      const p = e.target.closest('[data-ib-pick]');
      if (p && ib.pending) {
        const pend = ib.pending; ib.pending = null;
        if (p.dataset.ibPick === 'manual') { ibApplyPick(pend.kind, { code: '', name: pend.typed }, pend); return; }
        const it = pend.items[+p.dataset.ibPick]; if (it) ibApplyPick(pend.kind, it, pend); return;
      }
      const an = e.target.closest('[data-ib-ans]'); if (an) { ibSend(an.dataset.ibAns); return; }
      const sy = e.target.closest('[data-ib-say]'); if (sy) { ibSend(sy.dataset.ibSay); return; }
      const gm = e.target.closest('[data-ib-go]'); if (gm) { ibGo(gm.dataset.ibGo); return; }
      const bp = e.target.closest('[data-ib-bpick]');
      if (bp) { const x = (ib.budgetList || []).find(y => String(y.acc.id) === bp.dataset.ibBpick); if (x) { ib.await = null; ibPush('me', svEsc(x.acc.name)); ibBudgetAnswer(x.acc); } return; }
      const un = e.target.closest('[data-ib-undo]'); if (un) { ibPush('me', '되돌리기'); ibUndoOut(un.dataset.ibUndo.split(',').map(Number)); un.disabled = true; return; }
      const us = e.target.closest('[data-ib-undosel]');
      if (us) { const bub = us.closest('[data-ib-mi]') || ibEl('ibList'); const ids = [...bub.querySelectorAll('[data-ib-ui]')].filter(b => b.checked).map(b => +b.dataset.ibUi); if (!ids.length) { ibBot('원복할 출고를 하나 이상 체크해 주세요.'); return; } ibPush('me', `${ids.length}건 원복`); ibUndoOut(ids); return; }
      const ol = e.target.closest('[data-ib-ol]'); if (ol) { ibPush('me', svEsc(isListName(ol.dataset.ibOl))); ibOutPickItems(ol.dataset.ibOl); return; }
      const on = e.target.closest('[data-ib-onext]');
      if (on) {
        const bub = on.closest('[data-ib-mi]') || ibEl('ibList');
        const boxes = [...bub.querySelectorAll('[data-ib-oi]')];
        if (on.dataset.ibOnext === 'all') { boxes.forEach(b => { b.checked = true; }); return; }
        const sel = boxes.filter(b => b.checked);
        if (!sel.length) { ibBot('출고할 품목을 하나 이상 체크해 주세요.'); return; }
        ibOut.ids = sel.map(b => +b.dataset.ibOi);
        ibOut.names = sel.slice(0, 3).map(b => b.closest('label').querySelector('span').textContent).join(', ') + (sel.length > 3 ? ` 외 ${sel.length - 3}개` : '');
        ibPush('me', `${sel.length}개 선택`); ibOut.qty = {}; ibOutAskQty(0); return;
      }
      const os = e.target.closest('[data-ib-os]');
      if (os) {
        ib.await = null; ib.awaitKind = null;
        const v = os.dataset.ibOs, it = v === '__raw' ? null : (ibOut.storeCands || [])[+v];
        const name = it ? it.name : ibOut.storeRaw;
        if (!name) return;
        ibPush('me', svEsc(name)); ibOutConfirm(name); return;
      }
      const oq = e.target.closest('[data-ib-oq]');
      if (oq) { const [id, n, i] = oq.dataset.ibOq.split('|'); const r = (ibOut.items || []).find(x => x.id === +id); ibPush('me', +n >= (isQtyNum(r && r.qty) || 0) ? `전부 (${n}개)` : `${n}개`); ibOutSetQty(+id, +n, +i); return; }
      const od = e.target.closest('[data-ib-od]'); if (od) { ib.await = null; ib.awaitKind = null; ibPush('me', ibFmtDate(od.dataset.ibOd)); ibOutSetDate(od.dataset.ibOd); return; }
      const og = e.target.closest('[data-ib-ogo]'); if (og) { if (og.dataset.ibOgo === '1') { ibPush('me', '출고 처리'); ibOutGo(); } else { ibPush('me', '취소'); ibBot('출고를 취소했어요.'); } return; }
      const cp = e.target.closest('[data-ib-cp]');
      if (cp) { const per = ibClaimPeriodKey(cp.dataset.ibCp); ib.await = null; ib.awaitKind = null; ibPush('me', svEsc(per.label)); ibClaimStore(per, ib.claimQ || ''); return; }
      const wd = e.target.closest('[data-ib-wd]');
      if (wd) { ib.await = null; ib.awaitKind = null; ibPush('me', ibFmtDate(wd.dataset.ibWd)); ibSkillDispatch(`${wd.dataset.ibWd} ${ib.whoQ || ''} 기사`); return; }
      const ac = e.target.closest('[data-ib-act]');
      if (ac) { const a = ac.dataset.ibAct; if (a === 'budget') { ibPush('me', '예산 잔액'); ibBudgetPicker(); } else if (a === 'feedback') { ibPush('me', '건의하기'); ibAskFeedback(); } return; }
      const ed = e.target.closest('[data-ib-edit]'); if (ed && ib.step === 'confirm') { ibEditField(ed.dataset.ibEdit); return; }
      const sg = e.target.closest('[data-ib-suggest]');
      if (sg) { const q = IB_SUGGESTIONS[+sg.dataset.ibSuggest]; if (q) ibSuggest(q.action, q.label); return; }
      const ty = e.target.closest('[data-ib-type]');
      if (ty) {
        const tv = ty.dataset.ibType;
        if (tv === 'yes' && ib.guess) ibChooseType(ib.guess.id, ib.guess.ko, true);
        else if (tv === 'other') ibAskType('어떤 유형인가요?');
        else if (ty.dataset.ibKo) ibChooseType(tv, ty.dataset.ibKo, false);
        return;
      }
      const c = e.target.closest('[data-ib-chip]'); if (!c) return;
      const v = c.dataset.ibChip;
      if (v === '사진 넣기') { ibEl('ibFile').click(); return; }
      if (v === '건의하기') { ibPush('me', '건의하기'); ibAskFeedback(); return; }
      if (/ $/.test(v)) { const el = ibEl('ibInput'); el.value = v; el.focus(); return; }
      ibSend(v);
    });

