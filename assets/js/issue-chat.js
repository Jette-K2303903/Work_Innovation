// 특이사항 관리 > 채팅 · @태그 알림 · 수정 기록 — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // ==========================================
    // [특이사항 관리] 채팅 · @태그 알림 · 수정 기록
    // ==========================================
    function isKeepCutoff() { return new Date(Date.now() - (retentionSettings.issueChatDays || 60) * 86400000).toISOString(); }
    function isRowLabel(r) { return [r.store_name || r.store_code, r.product_name || r.product_code].filter(Boolean).join(' / ') || `#${r.id}`; }
    function isFmtChat(ts) {
      const d = new Date(ts); if (isNaN(d)) return '';
      const p = (v) => String(v).padStart(2, '0'), t = new Date();
      const hm = `${d.getHours() < 12 ? '오전' : '오후'} ${((d.getHours() + 11) % 12) + 1}:${p(d.getMinutes())}`;
      return d.toDateString() === t.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
    }
    // ----- 패널 열고 닫기 -----
    function isApplyPanels() {
      if (!isState.panels) isState.panels = { chat: false, log: false };
      [['chat', 'isChatPanel', 'isChatBtn'], ['log', 'isLogPanel', 'isLogBtn']].forEach(([k, pid, bid]) => {
        const on = !!isState.panels[k];
        isEl(pid).classList.toggle('hidden', !on);
        isEl(bid).className = 'ios-btn-tap relative px-3 py-1.5 rounded-xl text-[12px] font-bold whitespace-nowrap flex items-center gap-1 ' + (on ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700');
      });
      requestAnimationFrame(() => { isPlaceEditor(); isDrawLayer(); });
    }
    function isTogglePanel(k) {
      isState.panels[k] = !isState.panels[k];
      if (window.innerWidth < 768 && isState.panels[k]) isState.panels[k === 'chat' ? 'log' : 'chat'] = false;
      isApplyPanels();
      if (k === 'chat' && isState.panels.chat) { isScrollChat(true); setTimeout(() => isEl('isChatInput').focus(), 50); }
    }
    // ----- 채팅 불러오기 / 그리기 -----
    async function isLoadChat() {
      if (!supabaseClient) return;
      const { data, error } = await supabaseClient.from(IS_MSG_TABLE).select('*').gte('created_at', isKeepCutoff()).order('id', { ascending: false }).limit(300);
      isState.chatMissing = isMissingErr(error);
      const n = isEl('isChatNotice');
      n.classList.toggle('hidden', !isState.chatMissing);
      if (isState.chatMissing) n.textContent = "채팅 표가 서버에 아직 없습니다. '특이사항관리_채팅_기록_DB.sql' 을 실행해 주세요.";
      if (!error) isState.msgs = (data || []).reverse();
      await isLoadRead();
      isRenderChat();
      isScrollChat(true);
      // 나를 태그한 새 메시지가 있으면 채팅창을 열어서 보여줌
      if (isUnreadMentions().length && !isState.panels.chat) {
        isState.panels.chat = true;
        if (window.innerWidth < 768) isState.panels.log = false;
        isApplyPanels();
        setTimeout(isJumpMentionView, 80);
      }
    }
    function isJumpMentionView() {
      const first = isUnreadMentions()[0]; if (!first) return;
      const el = document.querySelector(`#isChatList [data-msg="${first.id}"]`);
      if (el) el.scrollIntoView({ block: 'center' });
    }
    async function isLoadRead() {
      if (!isState.me || !supabaseClient) { isState.lastRead = null; return; }
      try {
        const { data } = await supabaseClient.from(IS_READ_TABLE).select('last_read_at').eq('user_name', isState.me).limit(1);
        isState.lastRead = (data && data[0] && data[0].last_read_at) || null;
      } catch (e) { isState.lastRead = null; }
    }
    const isMentionsMe = (m) => !!isState.me && m.author !== isState.me && (m.mentions || []).includes(isState.me);
    function isUnreadMentions() { const t = isState.lastRead ? new Date(isState.lastRead).getTime() : 0; return isState.msgs.filter(m => isMentionsMe(m) && new Date(m.created_at).getTime() > t); }
    function isMsgHtml(body) {
      let h = svEsc(body || '');
      const names = isState.users.map(u => u.name).concat(isState.msgs.map(m => m.author)).filter(Boolean);
      [...new Set(names)].sort((a, b) => b.length - a.length).forEach(n => {
        const e = svEsc('@' + n);
        h = h.split(e).join(`\u0000${n}\u0001`);
      });
      return h.replace(/\u0000([^\u0001]*)\u0001/g, (_, n) => `<span class="font-extrabold ${n === isState.me ? 'text-[#FF3B30]' : 'text-[#007AFF]'}">@${n}</span>`).replace(/\n/g, '<br>');
    }
    function isRenderChat() {
      const list = isEl('isChatList'); if (!list) return;
      const unread = new Set(isUnreadMentions().map(m => m.id));
      list.innerHTML = !isState.msgs.length
        ? `<div class="h-full flex flex-col items-center justify-center text-center text-[13px] text-gray-400 leading-relaxed"><i class="ph-duotone ph-chats-circle text-4xl mb-2 text-gray-300"></i>아직 메시지가 없습니다.<br>@이름 으로 담당자를 태그할 수 있어요.</div>`
        : isState.msgs.map((m, i) => {
          const mine = m.author === isState.me, prev = isState.msgs[i - 1];
          const head = !prev || prev.author !== m.author || (new Date(m.created_at) - new Date(prev.created_at)) > 5 * 60000;
          const tagged = isMentionsMe(m), isNew = unread.has(m.id);
          return `<div data-msg="${m.id}" class="flex ${mine ? 'justify-end' : 'justify-start'} gap-2 ${head ? 'pt-1' : '-mt-1.5'}">
            ${!mine ? (head ? `<span class="is-ava flex-none" style="background:${isColor(m.author)};width:26px;height:26px;font-size:12px;border:0">${svEsc(isShort(m.author))}</span>` : '<span class="w-[26px] flex-none"></span>') : ''}
            <div class="max-w-[78%] min-w-0">
              ${head ? `<div class="text-[12px] text-gray-400 mb-0.5 ${mine ? 'text-right' : ''}">${mine ? '' : `<b class="text-gray-700">${svEsc(m.author)}</b> · `}${isFmtChat(m.created_at)}</div>` : ''}
              <div class="px-3 py-2 rounded-2xl text-[13px] leading-snug break-words ${mine ? 'bg-[#007AFF] text-white rounded-tr-md [&_span]:!text-white [&_span]:underline' : tagged ? 'bg-red-50 text-gray-900 border border-red-200 rounded-tl-md' : 'bg-gray-100 text-gray-900 rounded-tl-md'}">${isMsgHtml(m.body)}</div>
              ${isNew ? '<div class="text-[12px] font-extrabold text-[#FF3B30] mt-0.5">나를 태그함 · 새 메시지</div>' : ''}
            </div>
          </div>`;
        }).join('');
      isRenderBadges();
    }
    function isRenderBadges() {
      const n = isUnreadMentions().length;
      const b = isEl('isChatBadge'); b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n);
      const pill = isEl('isMentionPill'); pill.textContent = `@나 ${n}`; pill.classList.toggle('hidden', !n);
      const mb = isEl('issueMenuBadge'); if (mb) { mb.textContent = n > 99 ? '99+' : n; mb.classList.toggle('hidden', !n); }
    }
    function isScrollChat(force) {
      const l = isEl('isChatList'); if (!l) return;
      const near = l.scrollHeight - l.scrollTop - l.clientHeight < 120;
      if (force || near) requestAnimationFrame(() => { l.scrollTop = l.scrollHeight; });
    }
    function isJumpMention() {
      const first = isUnreadMentions()[0]; if (!first) return;
      const el = document.querySelector(`#isChatList [data-msg="${first.id}"]`);
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      isMarkRead();
    }
    // 태그 알림 읽음 처리 : 채팅창을 직접 누르거나 입력할 때 (화면만 열어서는 숫자가 사라지지 않음)
    let isReadBusy = false;
    async function isMarkRead() {
      if (!isState.me || isReadBusy || !isUnreadMentions().length) return;
      isReadBusy = true;
      // 서버 시각 기준 (마지막 메시지 시각) — 컴퓨터마다 시계가 달라도 정확하게
      const at = isState.msgs.reduce((mx, m) => (new Date(m.created_at) > new Date(mx) ? m.created_at : mx), new Date(0).toISOString());
      isState.lastRead = at;
      isRenderChat();
      try { await supabaseClient.from(IS_READ_TABLE).upsert({ user_name: isState.me, last_read_at: at }, { onConflict: 'user_name' }); } catch (e) {}
      isReadBusy = false;
    }
    function isAddMsg(m, live) {
      if (!m || m.id == null || isState.msgs.some(x => x.id === m.id)) return;
      isState.msgs.push(m);
      isState.msgs.sort((a, b) => a.id - b.id);
      isRenderChat();
      isScrollChat(m.author === isState.me);
      if (live && isMentionsMe(m)) {
        showToastNotification('태그 알림', `${m.author} 님이 회원님을 태그했습니다: ${String(m.body).slice(0, 40)}`, 'info');
        if (!isVisible()) isRefreshMentionBadge(true);
      }
    }
    async function isSendChat() {
      if (!isState.me) { isOpenUserPicker(); return; }
      if (isState.chatMissing) { showToastNotification('서버 준비 필요', "채팅 표를 만든 뒤(SQL 실행) 사용할 수 있습니다.", 'warning'); return; }
      const el = isEl('isChatInput'); const body = el.value.trim();
      if (!body) return;
      const names = [...new Set(isState.users.map(u => u.name))];
      const mentions = names.filter(n => body.includes('@' + n));
      el.value = ''; isCloseMentionBox();
      const { data, error } = await supabaseClient.from(IS_MSG_TABLE).insert({ author: isState.me, body, mentions }).select().single();
      if (error) { el.value = body; showToastNotification('전송 실패', dbErrorMessage(error), 'warning'); return; }
      isAddMsg(data, false);
      isBroadcast('msg', { msg: data });
      isScrollChat(true);
    }
    // ----- @태그 자동완성 -----
    function isMentionQuery() {
      const el = isEl('isChatInput');
      const before = el.value.slice(0, el.selectionStart);
      const m = before.match(/(^|\s)@([^\s@]*)$/);
      return m ? { q: m[2], start: before.length - m[2].length - 1 } : null;
    }
    function isOpenMentionBox() {
      const mq = isMentionQuery();
      if (!mq) { isCloseMentionBox(); return; }
      const list = isState.users.filter(u => u.name !== isState.me && u.name.includes(mq.q)).slice(0, 8);
      if (!list.length) { isCloseMentionBox(); return; }
      const idx = isState.mBox && isState.mBox.q === mq.q ? Math.min(isState.mBox.idx, list.length - 1) : 0;
      isState.mBox = { ...mq, list, idx };
      const box = isEl('isMentionBox');
      const online = new Set(isState.peers.map(p => p.name));
      box.innerHTML = '<div class="px-2 pt-1 pb-1.5 text-[12px] font-bold text-gray-400">태그할 사람 (사무실 연락처)</div>' + list.map((u, i) => `<button type="button" data-mention="${i}" class="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left ${i === idx ? 'bg-blue-50' : ''}">
          <span class="is-ava flex-none" style="background:${isColor(u.name)};width:24px;height:24px;font-size:12px;border:0">${svEsc(isShort(u.name))}</span>
          <span class="flex-1 min-w-0 text-[13px] font-bold text-gray-900 truncate">${svEsc(u.name)}</span>
          ${online.has(u.name) ? '<span class="text-[12px] font-bold text-emerald-600">접속 중</span>' : ''}
        </button>`).join('');
      box.classList.remove('hidden');
    }
    function isCloseMentionBox() { isState.mBox = null; const b = isEl('isMentionBox'); if (b) b.classList.add('hidden'); }
    function isPickMention(i) {
      const mb = isState.mBox; if (!mb || !mb.list[i]) return;
      const el = isEl('isChatInput'), name = mb.list[i].name;
      const after = el.value.slice(el.selectionStart);
      el.value = el.value.slice(0, mb.start) + '@' + name + ' ' + after.replace(/^\S*/, '');
      const pos = mb.start + name.length + 2;
      el.setSelectionRange(pos, pos);
      el.focus();
      isCloseMentionBox();
    }
    isEl('isChatInput').addEventListener('input', () => { isOpenMentionBox(); isMarkRead(); });
    isEl('isChatInput').addEventListener('click', isOpenMentionBox);
    isEl('isChatInput').addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mb = isState.mBox;
      if (mb) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mb.idx = (mb.idx + (e.key === 'ArrowDown' ? 1 : -1) + mb.list.length) % mb.list.length; isOpenMentionBox(); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); isPickMention(mb.idx); return; }
        if (e.key === 'Escape') { e.preventDefault(); isCloseMentionBox(); return; }
      }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); isSendChat(); }
    });
    isEl('isChatInput').addEventListener('blur', () => setTimeout(isCloseMentionBox, 150));
    isEl('isMentionBox').addEventListener('mousedown', (e) => { const b = e.target.closest('[data-mention]'); if (b) { e.preventDefault(); isPickMention(+b.dataset.mention); } });
    isEl('isChatPanel').addEventListener('pointerdown', () => isMarkRead());
    isEl('isChatList').addEventListener('wheel', () => isMarkRead(), { passive: true });

    // ----- 메뉴 카드 알림 숫자 (특이사항 관리 화면 밖에서도) -----
    let isBadgeAt = 0;
    async function isRefreshMentionBadge(force) {
      const mb = isEl('issueMenuBadge'); if (!mb) return;
      if (!(isLoggedIn && currentRole === 'office' && isState.me && supabaseClient)) { mb.classList.add('hidden'); return; }
      if (isVisible()) { isRenderBadges(); return; }
      if (!force && Date.now() - isBadgeAt < 20000) return;
      isBadgeAt = Date.now();
      try {
        await isLoadRead();
        let q = supabaseClient.from(IS_MSG_TABLE).select('id,author,mentions,created_at').contains('mentions', [isState.me]).order('id', { ascending: false }).limit(100);
        if (isState.lastRead) q = q.gt('created_at', isState.lastRead);
        const { data, error } = await q;
        if (error) { mb.classList.add('hidden'); return; }
        const n = (data || []).filter(m => m.author !== isState.me).length;
        mb.textContent = n > 99 ? '99+' : n; mb.classList.toggle('hidden', !n);
      } catch (e) { mb.classList.add('hidden'); }
    }
    setInterval(() => { if (!isVisible()) isRefreshMentionBadge(); }, 60000);

    // ----- 수정 기록 -----
    async function isLoadLogs() {
      if (!supabaseClient) return;
      const { data, error } = await supabaseClient.from(IS_LOG_TABLE).select('*').gte('created_at', isKeepCutoff()).order('id', { ascending: false }).limit(500);
      isState.logMissing = isMissingErr(error);
      const n = isEl('isLogNotice');
      n.classList.toggle('hidden', !isState.logMissing);
      if (isState.logMissing) n.textContent = "수정 기록 표가 서버에 아직 없습니다. '특이사항관리_채팅_기록_DB.sql' 을 실행해 주세요.";
      if (!error) isState.logs = data || [];
      isRenderLogs();
    }
    function isAddLog(l) {
      if (!l || l.id == null || isState.logs.some(x => x.id === l.id)) return;
      isState.logs.unshift(l);
      isState.logs.sort((a, b) => b.id - a.id);
      if (isState.logs.length > 800) isState.logs.length = 800;
    }
    async function isLog(entries) {
      if (!entries || !entries.length || isState.logMissing || !supabaseClient) return;
      const rows = entries.map(e => ({ actor: isState.me, ...e }));
      const { data, error } = await supabaseClient.from(IS_LOG_TABLE).insert(rows).select();
      if (error) { if (isMissingErr(error)) { isState.logMissing = true; isLoadLogs(); } return; }
      (data || []).forEach(isAddLog);
      isRenderLogs();
      isBroadcast('log', { logs: data || [] });
    }
    function isRenderLogs() {
      const list = isEl('isLogList'); if (!list) return;
      const whoSel = isEl('isLogWho'), cur = whoSel.value;
      const names = [...new Set(isState.logs.map(l => l.actor).filter(Boolean))].sort();
      whoSel.innerHTML = '<option value="">전체</option>' + names.map(n => `<option ${n === cur ? 'selected' : ''}>${svEsc(n)}</option>`).join('');
      const q = isEl('isLogSearch').value.trim().toLowerCase();
      const logs = isState.logs.filter(l => (!cur || l.actor === cur) && (!q || [l.row_label, l.field, l.old_value, l.new_value, l.actor].join(' ').toLowerCase().includes(q))).slice(0, 300);
      const tag = { '추가': 'bg-emerald-50 text-emerald-700', '수정': 'bg-blue-50 text-[#007AFF]', '삭제': 'bg-red-50 text-red-600' };
      const cut = (v) => { v = String(v ?? ''); return v.length > 40 ? v.slice(0, 40) + '…' : v; };
      list.innerHTML = !logs.length
        ? `<div class="py-10 text-center text-[13px] text-gray-400">${isState.logs.length ? '조건에 맞는 기록이 없습니다.' : '아직 수정 기록이 없습니다.'}</div>`
        : logs.map(l => `<button type="button" data-log="${l.id}" class="w-full text-left px-2.5 py-2 rounded-xl border border-gray-100 hover:bg-gray-50 active:bg-gray-100">
            <div class="flex items-center gap-1.5 text-[12px]">
              <span class="w-2 h-2 rounded-full flex-none" style="background:${isColor(l.actor || '?')}"></span>
              <b class="text-gray-800 truncate">${svEsc(l.actor || '-')}</b>${l.field_key === 'via:ttaettae' ? '<span class="flex-none px-1.5 rounded-md bg-blue-50 text-[#007AFF] text-[12px] font-bold">때때에서 처리함</span>' : ''}
              <span class="is-pill ${tag[l.action] || 'bg-gray-100 text-gray-600'}" style="padding:1px 6px;font-size:12px">${svEsc(l.action || '')}</span>
              <span class="ml-auto text-gray-400 flex-none">${isFmtChat(l.created_at)}</span>
            </div>
            <div class="mt-1 text-[12px] font-semibold text-gray-900 truncate">${svEsc(l.row_label || '')}</div>
            ${l.action === '수정' ? `<div class="mt-0.5 text-[12px] text-gray-600 leading-snug break-words"><b class="text-gray-700">${svEsc(l.field || '')}</b> : <span class="line-through text-gray-400">${svEsc(cut(l.old_value) || '(빈칸)')}</span> → <span class="text-gray-900 font-semibold">${svEsc(cut(l.new_value) || '(빈칸)')}</span></div>`
              : l.action === '삭제' && l.old_value ? `<div class="mt-0.5 text-[12px] text-gray-500 truncate">${svEsc(cut(l.old_value))}</div>`
              : l.new_value ? `<div class="mt-0.5 text-[12px] text-gray-600 break-words">${svEsc(cut(l.new_value))}</div>` : ''}
          </button>`).join('');
    }
    isEl('isLogList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-log]'); if (!b) return;
      const l = isState.logs.find(x => x.id === +b.dataset.log); if (!l) return;
      isOpenLogDetail(l);
    });
    // ----- 수정 기록 상세 팝업 : 배송일 · 거래처명 · 제품명 · 수량(단위) · 처리내용(수정 전/후) · 수정일 · 수정자 -----
    function isLogModalEl() {
      let m = isEl('isLogModal'); if (m) return m;
      m = document.createElement('div'); m.id = 'isLogModal';
      m.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.4);display:none;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = `<div style="background:#fff;border-radius:24px;width:100%;max-width:440px;max-height:86vh;display:flex;flex-direction:column;overflow:hidden" class="shadow-2xl">
          <div class="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-2"><h3 class="text-[15px] font-bold text-gray-900 flex-1">수정 기록 상세</h3><button type="button" onclick="isCloseLogDetail()" class="w-8 h-8 rounded-full bg-gray-100 text-gray-600"><i class="ph-bold ph-x"></i></button></div>
          <div id="isLogBody" class="px-5 py-3 overflow-y-auto" style="overflow-y:auto"></div>
          <div id="isLogFoot" class="px-5 py-3 border-t border-gray-100 flex gap-2"></div></div>`;
      xlModalGuard(m, isCloseLogDetail);
      document.body.appendChild(m);
      return m;
    }
    function xlModalGuard(m, close) {                                   // 팝업 공통 : 바깥(어두운 곳)을 눌렀다 떼야 닫힘 · 창 안의 입력은 다른 기능에 넘기지 않음
      let downOut = false;
      m.addEventListener('pointerdown', (e) => { downOut = e.target === m; });
      m.addEventListener('click', (e) => { if (downOut && e.target === m) close(); downOut = false; });
      const box = m.firstElementChild;
      if (box) ['mousedown', 'pointerdown', 'click', 'keydown', 'keyup', 'input'].forEach(t => box.addEventListener(t, (e) => { if (!(t === 'keydown' && e.key === 'Escape')) e.stopPropagation(); }));
      m.style.pointerEvents = 'auto'; if (box) { box.style.pointerEvents = 'auto'; box.style.position = 'relative'; }
    }
    function isCloseLogDetail() { const m = isEl('isLogModal'); if (m) m.style.display = 'none'; }
    document.addEventListener('keydown', (e) => { const m = isEl('isLogModal'); if (e.key === 'Escape' && m && m.style.display === 'flex') isCloseLogDetail(); });
    function isFmtLogTime(ts) {
      const d = new Date(ts); if (isNaN(d)) return '-';
      const p = (v) => String(v).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}(${'일월화수목금토'[d.getDay()]}) ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    }
    function isOpenLogDetail(l) {
      const m = isLogModalEl();
      const row = l.row_id != null ? isState.rows.find(r => r.id === l.row_id) : null;
      const t0 = new Date(l.created_at).getTime();
      // 같은 사람이 같은 행을 같은 때(5초 안) 함께 고친 기록은 묶어서
      const group = l.action === '수정' && l.row_id != null
        ? isState.logs.filter(x => x.action === '수정' && x.row_id === l.row_id && x.actor === l.actor && Math.abs(new Date(x.created_at).getTime() - t0) <= 5000).sort((a, b) => a.id - b.id)
        : [l];
      const lbl = String(l.row_label || '').split(' / ');
      const dash = '<span class="text-gray-300">-</span>';
      const v = (x) => { x = String(x ?? '').trim(); return x ? svEsc(x) : dash; };
      const line = (k, val, extra) => `<div class="flex gap-3 py-1.5 ${extra || ''}"><span class="flex-none w-[64px] text-[13px] font-bold text-gray-500">${k}</span><span class="flex-1 min-w-0 text-[14px] text-gray-900" style="white-space:pre-wrap;word-break:break-all">${val}</span></div>`;
      let h = '';
      if (l.row_id != null) {
        h += line('배송일', row ? v(String(row.delivery_date || '').slice(0, 10)) : dash);
        h += line('거래처명', row ? v(row.store_name || row.store_code) : v(lbl[0]));
        h += line('제품명', row ? v(row.product_name || row.product_code) : v(lbl[1]));
        h += line('수량', row ? v([row.qty, row.unit].map(x => String(x ?? '').trim()).filter(Boolean).join(' ')) : dash);
      } else if (l.row_label) h += line('대상', v(l.row_label));
      h += '<div class="my-1.5 border-t border-gray-100"></div>';
      const via = l.field_key === 'via:ttaettae' ? ' <span class="px-1.5 rounded-md bg-blue-50 text-[#007AFF] text-[12px] font-bold">때때에서 처리함</span>' : '';
      if (l.action === '수정') {
        h += line('처리내용', `<b>수정</b>${group.length > 1 ? ` · ${group.length}칸` : ''}${via}`);
        group.forEach(x => {
          h += `<div class="mt-1 mb-1.5 p-2.5 rounded-xl bg-gray-50 border border-gray-100"><div class="text-[12px] font-bold text-[#007AFF] mb-1">${svEsc(x.field || x.field_key || '')}</div>`
            + line('수정 전', x.old_value ? `<span class="text-gray-500">${svEsc(x.old_value)}</span>` : '<span class="text-gray-400">(빈칸)</span>', '!py-1')
            + line('수정 후', x.new_value ? `<b>${svEsc(x.new_value)}</b>` : '<span class="text-gray-400">(빈칸)</span>', '!py-1') + '</div>';
        });
      } else {
        const what = [l.field, l.action === '삭제' ? l.old_value : l.new_value].map(x => String(x ?? '').trim()).filter(Boolean).join(' · ');
        h += line('처리내용', `<b>${svEsc(l.action || '')}</b>${what ? ' · ' + svEsc(what) : ''}${via}`);
      }
      h += line('수정일', svEsc(isFmtLogTime(l.created_at)));
      h += line('수정자', v(l.actor));
      isEl('isLogBody').innerHTML = h;
      const canGo = row && l.row_id != null;
      isEl('isLogFoot').innerHTML = (canGo ? `<button type="button" onclick="isLogGoRow(${l.row_id}, '${svEsc(l.field_key && !/^via:/.test(l.field_key) && IS_COLS.some(c => c.k === l.field_key) ? l.field_key : 'store_code')}')" class="flex-1 py-2.5 rounded-xl bg-[#007AFF] text-white text-[14px] font-bold">이 행으로 이동</button>`
          : l.row_id != null ? '<span class="flex-1 self-center text-[12px] text-gray-500">삭제되었거나 지금 표에 없는 행이에요.</span>' : '<span class="flex-1"></span>')
        + '<button type="button" onclick="isCloseLogDetail()" class="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[14px] font-bold">닫기</button>';
      m.style.display = 'flex';
    }
    function isLogGoRow(id, col) {
      isCloseLogDetail();
      const l = { row_id: id, field_key: col };
      if (!isState.rows.some(r => r.id === l.row_id)) { showToastNotification('수정 기록', '이 행은 삭제되었거나 현재 검색 조건에 없습니다.', 'warning'); return; }
      if (isState.tab !== 'home') isSwitchTab('home');
      if (!isRowsView().some(r => r.id === l.row_id)) { isState.q = ''; isEl('isSearch').value = ''; isRender(); }
      isSelect(l.row_id, l.field_key || 'store_code');
      if (window.innerWidth < 768) isTogglePanel('log');
    }

