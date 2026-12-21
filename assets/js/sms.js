// 구간차량 관리 > 도착안내 문자 (문자 양식 · 발송 대기 목록 · 다운로드) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // ==========================================
    // [구간차량 관리 > 도착안내 문자] 문자 양식 / 발송 대기 목록
    // ==========================================
    // ---------- 문자 양식(템플릿) ----------
    function svUpdateTplCount() {
      const el = document.getElementById('svTplBodyCount');
      if (el) el.textContent = `${document.getElementById('svTplBody').value.length.toLocaleString()}자`;
    }
    function svRenderTemplates() {
      const list = document.getElementById('svTplList');
      if (!list) return;
      document.getElementById('svTplCount').textContent = `${svTemplates.length}개`;
      // 배차 업로드의 문자템플릿 중 문자 양식에 없는 것 → 안내 + 바로 등록
      const unknown = [...new Set(svRows.map(r => r.formatType).filter(n => n && !svTplKnown(n)))];
      let warn = document.getElementById('svTplUnknown');
      if (!warn) { warn = document.createElement('div'); warn.id = 'svTplUnknown'; list.parentNode.insertBefore(warn, list); }
      warn.className = unknown.length ? 'mb-2 px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[12px] text-amber-900' : 'hidden';
      warn.innerHTML = unknown.length ? `<b class="block mb-1.5">배차 업로드에 있지만 등록되지 않은 양식 ${unknown.length}개</b><div class="flex flex-wrap gap-1.5">${unknown.map(n => `<button type="button" data-tpl-new="${svEsc(n)}" class="px-2.5 py-1 rounded-full bg-white border border-amber-300 font-bold text-[12px] active:scale-95">+ ${svEsc(n)}</button>`).join('')}</div><span class="block mt-1.5 text-[12px] text-amber-700">누르면 양식 구분명이 채워집니다. 나머지를 입력하고 등록하면 해당 배차에 자동으로 매칭됩니다.</span>` : '';
      if (svTemplates.length === 0) {
        list.innerHTML = `<div class="py-10 text-center text-xs text-gray-400 bg-gray-50/60 rounded-2xl border border-dashed border-gray-200">등록된 양식이 없습니다.<br>왼쪽에서 새 양식을 추가해주세요.</div>`;
        return;
      }
      list.innerHTML = svTemplates.map(t => {
        const exp = svExpandedTpl.has(t.id);
        return `
          <div class="rounded-2xl border ${t.id === svTplEditingId ? 'border-amber-300 ring-2 ring-amber-100' : 'border-gray-200/80'} bg-white overflow-hidden">
            <div onclick="svToggleTemplate('${t.id}')" class="flex items-center justify-between gap-2 px-3.5 py-3 cursor-pointer active:bg-gray-50 transition-colors">
              <div class="flex items-center space-x-2 min-w-0">
                <i id="svTplCaret_${t.id}" class="ph-bold ph-caret-right text-gray-400 text-sm flex-shrink-0 transition-transform duration-300 ${exp ? 'rotate-90 text-[#007AFF]' : ''}"></i>
                <div class="min-w-0">
                  <div class="text-[14px] font-bold text-gray-900 truncate">${svEsc(t.category)}</div>
                  <div class="text-[12px] text-gray-500 truncate">${svEsc(t.title)}</div>
                </div>
              </div>
              <div class="flex items-center space-x-1 flex-shrink-0">
                <button type="button" onclick="event.stopPropagation();svEditTemplate('${t.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#F2F2F7] text-gray-800 font-semibold rounded-lg text-xs border border-gray-200 flex items-center space-x-1"><i class="ph-bold ph-pencil-simple text-amber-600"></i><span>수정</span></button>
                <button type="button" onclick="event.stopPropagation();svDeleteTemplate('${t.id}')" class="ios-btn-tap px-2.5 py-1.5 bg-[#FF3B30]/10 text-[#FF3B30] font-semibold rounded-lg text-xs flex items-center space-x-1"><i class="ph-bold ph-trash"></i><span>삭제</span></button>
              </div>
            </div>
            <div id="svTplBody_${t.id}" class="accordion-collapse ${exp ? 'expanded' : ''}">
              <div class="accordion-content">
                <div class="px-3.5 pb-3.5 pt-3 border-t border-gray-100 bg-gray-50/70 text-[13px] space-y-2">
                  <div class="flex items-start space-x-2"><span class="text-[12px] font-bold text-gray-400 w-14 flex-shrink-0 pt-0.5">발송 제목</span><span class="text-gray-800 font-medium min-w-0 break-words">${svEsc(t.title)}</span></div>
                  <div class="flex items-start space-x-2"><span class="text-[12px] font-bold text-gray-400 w-14 flex-shrink-0 pt-0.5">발신 번호</span><span class="text-gray-800 font-mono min-w-0">${svEsc(t.sender)}</span></div>
                  <div class="flex items-start space-x-2"><span class="text-[12px] font-bold text-gray-400 w-14 flex-shrink-0 pt-0.5">본문</span><span class="text-gray-800 min-w-0 whitespace-pre-wrap break-words leading-relaxed">${svEsc(t.body)}</span></div>
                </div>
              </div>
            </div>
          </div>`;
      }).join('');
    }
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tpl-new]'); if (!b) return;
      svResetTplForm();
      document.getElementById('svTplCategory').value = b.dataset.tplNew;
      document.getElementById('svTplTitle').focus();
    });
    function svToggleTemplate(id) {
      const body = document.getElementById('svTplBody_' + id);
      const caret = document.getElementById('svTplCaret_' + id);
      if (!body) return;
      const willExpand = !body.classList.contains('expanded');
      body.classList.toggle('expanded', willExpand);
      if (caret) { caret.classList.toggle('rotate-90', willExpand); caret.classList.toggle('text-[#007AFF]', willExpand); }
      if (willExpand) svExpandedTpl.add(id); else svExpandedTpl.delete(id);
    }
    function svResetTplForm() {
      svTplEditingId = null;
      ['svTplCategory', 'svTplTitle', 'svTplSender', 'svTplBody'].forEach(id => { document.getElementById(id).value = ''; });
      document.getElementById('svTplFormTitle').textContent = '새 양식 추가';
      document.getElementById('svTplSaveLabel').textContent = '양식 등록';
      document.getElementById('svTplEditBadge').classList.add('hidden');
      const cancel = document.getElementById('svTplCancelBtn');
      cancel.classList.add('hidden'); cancel.classList.remove('flex');
      svUpdateTplCount();
      svRenderTemplates();
    }
    function svEditTemplate(id) {
      const t = svTemplates.find(x => x.id === id);
      if (!t) return;
      svTplEditingId = id;
      document.getElementById('svTplCategory').value = t.category;
      document.getElementById('svTplTitle').value = t.title;
      document.getElementById('svTplSender').value = t.sender;
      document.getElementById('svTplBody').value = t.body;
      document.getElementById('svTplFormTitle').textContent = '양식 수정';
      document.getElementById('svTplSaveLabel').textContent = '수정 저장';
      document.getElementById('svTplEditBadge').classList.remove('hidden');
      const cancel = document.getElementById('svTplCancelBtn');
      cancel.classList.remove('hidden'); cancel.classList.add('flex');
      svUpdateTplCount();
      svRenderTemplates();
      document.getElementById('svTplCategory').focus();
    }
    async function svSaveTemplate() {
      const category = document.getElementById('svTplCategory').value.trim();
      const title = document.getElementById('svTplTitle').value.trim();
      const sender = document.getElementById('svTplSender').value.trim();
      const body = document.getElementById('svTplBody').value.trim();
      if (!category || !title || !sender || !body) {
        showIosAutoToast('양식 구분명, 발송 제목, 발신 번호, 본문 내용을 모두 입력해주세요.');
        return;
      }
      const digits = sender.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 11 || /[^0-9\-\s+]/.test(sender)) {
        showToastNotification('발신 번호 확인', '발신 번호 형식을 확인해주세요.', 'warning');
        return;
      }
      if (svTemplates.some(t => t.id !== svTplEditingId && t.category === category)) {
        showToastNotification('중복 양식', '이미 사용 중인 양식 구분명입니다.', 'warning');
        return;
      }
      if (svTplEditingId) {
        const t = svTemplates.find(x => x.id === svTplEditingId);
        const oldName = t.category;
        if (supabaseClient && svTplDb) {
          const res = await dbRun('문자 양식 수정', async () => {
            const { error } = await supabaseClient.from(SV_TPL_TABLE).update({ category, title, sender, body, updated_at: new Date().toISOString() }).eq('id', t.id);
            if (error) throw error;
            if (oldName !== category) {          // 배차에 지정된 양식 이름도 함께 변경
              await supabaseClient.from('dispatch_data').update({ format_type: category }).eq('format_type', oldName);
              await supabaseClient.from('dispatch_data').update({ sms_template: category }).eq('sms_template', oldName);
            }
          });
          if (!res.ok) return;
        }
        Object.assign(t, { category, title, sender, body });
        if (oldName !== category) {
          svRows.forEach(r => {
            if (r.formatType === oldName) r.formatType = category;
            if (r.saved && r.saved.formatType === oldName) r.saved.formatType = category;
          });
        }
        showToastNotification('수정 완료', `${category} 양식이 수정되었습니다.`, 'success');
      } else {
        let row = { id: 'tpl-' + Date.now(), category, title, sender, body };
        if (supabaseClient && svTplDb) {
          let saved = null;
          const res = await dbRun('문자 양식 등록', async () => {
            const { data, error } = await supabaseClient.from(SV_TPL_TABLE).insert({ category, title, sender, body, sort_order: svTemplates.length + 1 }).select().single();
            if (error) throw error;
            saved = data;
          });
          if (!res.ok) return;
          row = { id: saved.id, category, title, sender, body };
        } else if (supabaseClient) showToastNotification('임시 저장', "서버에 문자 양식 표가 없어 이 화면에만 저장됩니다. '도착안내문자_양식_DB.sql' 을 실행해 주세요.", 'warning');
        svTemplates.push(row);
        showToastNotification('등록 완료', `${category} 양식이 등록되었습니다.`, 'success');
      }
      svResetTplForm();
      svRenderTable();
      svRenderSendList();
    }
    function svDeleteTemplate(id) {
      const t = svTemplates.find(x => x.id === id);
      if (!t) return;
      showConfirmModal(async () => {
        if (supabaseClient && svTplDb) {
          const res = await dbRun('문자 양식 삭제', async () => {
            const { error } = await supabaseClient.from(SV_TPL_TABLE).delete().eq('id', t.id);
            if (error) throw error;
          });
          if (!res.ok) return;
        }
        svTemplates = svTemplates.filter(x => x.id !== id);
        svExpandedTpl.delete(id);
        svRows.forEach(r => {
          if (r.formatType === t.category) r.formatType = '미지정';
          if (r.saved && r.saved.formatType === t.category) r.saved.formatType = '미지정';
        });
        if (svTplEditingId === id) svResetTplForm();
        svRenderTemplates();
        svRenderTable();
        svRenderSendList();
        showToastNotification('삭제 완료', `${t.category} 양식이 삭제되었습니다.`, 'success');
      }, '양식 삭제', `<strong>${svEsc(t.category)}</strong> 양식을 삭제하시겠습니까?<br><span class="text-xs text-gray-500">이 양식을 지정한 배차는 '미지정'으로 변경됩니다.</span>`);
    }

    // ---------- 발송 대기 목록 ----------
    // 기준: 홈화면에서 '출발'이 등록(저장)된 배차만 대상. 수신 번호 = 저장된 매장 연락처.
    // TODO: 도착예상시간 데이터가 생기면 svEta()를 교체하세요. (현재는 출발 시간을 사용)
    function svEta(r) {
      if (r.etaTs) { const d = new Date(r.etaTs); if (!isNaN(d)) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
      return (r.saved && r.saved.departTime) || '';
    }
    function svStorePhone(r) { return (r.saved && r.saved.storePhone) || ''; }
    function svNowHHMM() {
      const d = new Date();
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function svSendRows() {
      let rows = svRows.filter(r => svEta(r));
      if (svSendCenter) rows = rows.filter(r => r.center === svSendCenter);
      if (svOnlyUpcoming) {
        const now = svNowHHMM();
        // '완료'(추후 개발)된 매장은 제외, 현 시각 이후 도착예상 매장만 시간순 정렬
        rows = rows.filter(r => !r.completed && svEta(r) >= now).sort((a, b) => svEta(a).localeCompare(svEta(b)));
      }
      return rows;
    }
    function svSetSendCenter(v) {
      svSendCenter = v || '';
      svRenderSendList();
    }
    function svToggleUpcoming() {
      svOnlyUpcoming = !svOnlyUpcoming;
      svRenderSendList();
    }
    function svRenderSendList() {
      const body = document.getElementById('svSendTableBody');
      if (!body) return;
      const btn = document.getElementById('svUpcomingBtn');
      if (btn) {
        btn.className = 'ios-btn-tap px-3.5 py-2.5 font-semibold rounded-xl text-[13px] flex items-center space-x-1.5 border ' +
          (svOnlyUpcoming ? 'bg-[#007AFF] text-white border-[#007AFF] shadow-sm shadow-blue-500/25' : 'bg-[#F2F2F7] text-gray-800 border-gray-200');
      }
      const rows = svSendRows();
      const sendable = rows.filter(r => svStorePhone(r)).length;
      document.getElementById('svSendCount').textContent = `총 ${rows.length}건 · 발송 가능 ${sendable}건`;
      if (rows.length === 0) {
        body.innerHTML = `<tr><td colspan="8" class="py-10 text-center text-gray-400">
          <i class="ph-bold ph-archive text-3xl mb-1.5 block text-gray-300"></i>
          ${svOnlyUpcoming ? '현 시점 이후 도착 예정인 매장이 없습니다.' : '출발이 등록된 배차가 없습니다.'}<br>
          <span class="text-[12px]">구간차량 관리에서 출발 시간을 지정하고 '변경사항 일괄 저장'을 누르면 표시됩니다.</span></td></tr>`;
        return;
      }
      body.innerHTML = rows.map((r, i) => {
        const phone = svStorePhone(r);
        const fmt = r.saved ? r.saved.formatType : r.formatType;
        return `
          <tr class="hover:bg-gray-50/70 transition-colors">
            <td class="font-mono text-gray-500">${i + 1}</td>
            <td class="font-semibold text-gray-800">${svEsc(r.center) || '-'}</td>
            <td class="font-semibold text-gray-900">${svEsc(r.driver) || '-'}</td>
            <td><div class="font-mono text-xs text-gray-500">${svEsc(r.storeCode)}</div><div class="font-semibold text-gray-900">${svEsc(r.storeName)}</div></td>
            <td>${phone ? `<span class="font-mono text-[12px] font-semibold text-[#007AFF]">${svEsc(phone)}</span>` : `<span class="text-[12px] font-bold text-red-700 bg-yellow-200 px-1.5 py-0.5 rounded-md">번호 없음</span>`}</td>
            <td class="font-mono font-semibold text-gray-800">${svEsc(svEta(r))}</td>
            <td class="text-xs font-semibold ${fmt && fmt !== '미지정' ? 'text-gray-800' : 'text-gray-400'}">${svEsc(fmt || '미지정')}</td>
            <td>${phone
              ? `<span class="text-[12px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">발송 대기</span>`
              : `<span class="text-[12px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">발송 불가</span>`}</td>
          </tr>`;
      }).join('');
    }

    // ---------- 다운로드 ----------
    // 템플릿 변수 치환 : #[매장명] #[기사명] #[차량정보] #[기사연락처] #[예상시간] (+ #[센터명])
    //  예전 표기 #{매장명} #{기사명} #{도착예상시간} #{센터명} 도 그대로 사용 가능
    const SV_TPL_VARS = [['매장명', r => r.storeName], ['기사명', r => r.driver], ['차량정보', r => r.vehicleNo], ['기사연락처', r => (r.saved && r.saved.driverPhone) || r.driverPhone], ['예상시간', r => svEta(r)], ['센터명', r => r.center], ['도착예상시간', r => svEta(r)]];
    function svFillTemplate(text, r) {
      let out = String(text || '');
      SV_TPL_VARS.forEach(([k, fn]) => { const v = String(fn(r) || ''); out = out.split('#[' + k + ']').join(v).split('#{' + k + '}').join(v); });
      return out;
    }
    function svInsertTplVar(name) {
      const ta = document.getElementById('svTplBody'); if (!ta) return;
      const tag = '#[' + name + ']', a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
      ta.value = ta.value.slice(0, a) + tag + ta.value.slice(b);
      ta.focus(); ta.setSelectionRange(a + tag.length, a + tag.length);
      svUpdateTplCount();
    }
    function svDownloadArrivalSms() {
      if (typeof XLSX === 'undefined') {
        showToastNotification('다운로드 불가', '엑셀 라이브러리를 불러오지 못했습니다.', 'warning');
        return;
      }
      const all = svSendRows();
      const rows = all.filter(r => svStorePhone(r));
      if (rows.length === 0) {
        showToastNotification('다운로드할 내역 없음', '발송 가능한 대기 목록이 없습니다.', 'info');
        return;
      }
      const aoa = [['센터명', '기사명', '매장코드', '매장명', '수신번호', '도착예상시간', '양식구분', '문자 제목', '발신번호', '문자 내용']];
      rows.forEach(r => {
        const fmt = r.saved ? r.saved.formatType : r.formatType;
        const t = svTemplates.find(x => x.category === fmt);
        aoa.push([r.center, r.driver, r.storeCode, r.storeName, svStorePhone(r), svEta(r), fmt || '미지정',
          t ? svFillTemplate(t.title, r) : '', t ? t.sender : '', t ? svFillTemplate(t.body, r) : '']);
      });
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = [14, 12, 12, 16, 15, 12, 12, 20, 14, 60].map(w => ({ wch: w }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '도착안내 문자');
      const d = new Date();
      const tag = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      XLSX.writeFile(wb, `도착안내문자_${tag}.xlsx`);
      const skipped = all.length - rows.length;
      showToastNotification('다운로드 완료', `${rows.length}건 다운로드${skipped > 0 ? ` (번호 없는 ${skipped}건 제외)` : ''}`, 'success');
    }
    function svDownloadDispatchSms() {
      showToastNotification('준비 중', '배차정보 문자 다운로드는 추후 기능이 추가됩니다.', 'info');
    }


