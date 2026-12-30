// 업로드 내역 화면 (목록 · 엑셀 다운로드 · 사진 보기 · 수정 · 삭제 요청 · 수정사유) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    function showUploadHistoryView() {
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      palletViewArea.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      uploadHistoryViewArea.classList.remove('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      headerPageTitle.textContent = '업로드 내역';
      incidentLoadState = { status: 'loading', message: '' };
      renderUploadHistoryList();
      incidentLoadAll().then(() => { if (!uploadHistoryViewArea.classList.contains('hidden')) renderUploadHistoryList(); });
    }

    function renderUploadHistoryList() {
      if (!uploadHistoryCardsContainer || !uploadHistoryCountBadge) return;

      const isOffice = isLoggedIn && currentRole === 'office';
      const uhBtn = document.getElementById('uploadHistoryDownloadBtn');
      if (uhBtn) { uhBtn.classList.toggle('hidden', !isOffice); uhBtn.classList.toggle('flex', isOffice); }
      if (!isOffice) closeUhDownloadModal();

      // 권한별 표시 대상 필터링:
      // 사무실 담당자는 삭제요청 항목도 검증을 위해 노출
      // 비로그인 / 현장 담당자에게는 삭제요청된 항목은 삭제된 것처럼 숨김 처리
      const deleteRequestedCount = uploadHistoryRecords.filter(r => r.status === 'delete_requested').length;
      if (!isOffice) uhPendOnly = false;
      const displayRecords = isOffice
        ? (uhPendOnly ? uploadHistoryRecords.filter(r => r.status === 'delete_requested') : uploadHistoryRecords)
        : uploadHistoryRecords.filter(r => r.status !== 'delete_requested');

      uploadHistoryCountBadge.textContent = `총 ${displayRecords.length}건`;
      if (uploadHistoryPendingBadge) uploadHistoryPendingBadge.classList.add('hidden');
      if (incidentLoadState.status === 'ok' && isOffice) uhSetPendCount(deleteRequestedCount);
      uhPaintToggle(isOffice);
      uhPickSync(isOffice, displayRecords);                          // 체크해서 골라 받기 · 지우기 (사무실)

      if (displayRecords.length === 0 && uhPendOnly && incidentLoadState.status === 'ok') {
        uploadHistoryCardsContainer.innerHTML = `
          <div class="bg-white rounded-[22px] border border-gray-200/80 p-10 text-center text-gray-400 ios-card-shadow">
            <i class="ph-bold ph-check-circle text-4xl mb-2 text-[#34C759] block"></i>
            <span class="text-sm font-semibold">처리할 삭제 요청이 없어요.</span>
            <button type="button" onclick="uhTogglePend(false)" class="ios-btn-tap mt-3 px-4 py-2 bg-gray-100 text-gray-700 font-semibold rounded-xl text-xs block mx-auto">전체 내역 보기</button>
          </div>`;
        return;
      }
      if (displayRecords.length === 0) {
        uploadHistoryCardsContainer.innerHTML = `
          <div class="bg-white rounded-[22px] border border-gray-200/80 p-10 text-center text-gray-400 ios-card-shadow">
            <i class="ph-bold ph-folder-open text-4xl mb-2 text-gray-300 block"></i>
            ${incidentLoadState.status === 'loading'
              ? '<span class="text-sm font-semibold">불러오는 중...</span>'
              : incidentLoadState.status === 'error'
                ? `<span class="text-sm font-semibold text-red-500">내역을 불러오지 못했습니다.</span><p class="text-xs text-gray-500 mt-1 break-all">${svEsc(incidentLoadState.message)}</p><button type="button" onclick="showUploadHistoryView()" class="ios-btn-tap mt-3 px-4 py-2 bg-[#007AFF] text-white font-semibold rounded-xl text-xs">다시 시도</button>`
                : `<span class="text-sm font-semibold">등록된 업로드 내역이 없습니다.</span><p class="text-xs text-gray-400 mt-1">야간 특이사항 등록에서 작성완료를 누르면 이곳에 저장됩니다.</p>`}
          </div>
        `;
        return;
      }

      // 날짜별 정렬: 최신 일자가 위로, 같은 일자 안에서는 등록 순서 유지
      const sortedRecords = displayRecords.map((r, i) => ({ r, i }))
        .sort((a, b) => (b.r.docDate || '').localeCompare(a.r.docDate || '') || a.i - b.i)
        .map(x => x.r);
      const dayCounts = {};
      sortedRecords.forEach(r => { const k = r.docDate || ''; dayCounts[k] = (dayCounts[k] || 0) + 1; });
      const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
      let lastDate = null;

      uploadHistoryCardsContainer.innerHTML = sortedRecords.map(item => {
        let dateHeader = '';
        if (item.docDate !== lastDate) {
          lastDate = item.docDate;
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.docDate || '');
          const label = m
            ? `${m[1]}.${m[2]}.${m[3]} (${WEEK[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})`
            : '일자 미지정';
          dateHeader = `
            <div class="flex items-center justify-between px-1 pt-2 pb-0.5">
              <div class="flex items-center space-x-1.5 min-w-0">
                <i class="ph-bold ph-calendar-blank text-[#AF52DE] text-sm flex-shrink-0"></i>
                <span class="text-[14px] font-bold text-gray-900 font-mono">${label}</span>
              </div>
              <span class="text-[12px] font-bold text-gray-500 bg-gray-200/70 px-2 py-0.5 rounded-full whitespace-nowrap">${dayCounts[item.docDate || '']}건</span>
            </div>`;
        }
        const photos = item.photos || [];
        const hasPhotos = photos.length > 0;
        const qtyText = item.productQuantity ? `(수량:${item.productQuantity})` : '(수량:0)';
        const safeReason = item.reason || '사유 미입력';
        const safeAuthor = item.author || '미상';
        const safeDriver = item.driver || '배차기사 미지정';
        const safeNote = item.detailContent ? item.detailContent : '비고 없음';
        const isDeleteRequested = item.status === 'delete_requested';

        // 수정내역 렌더링 로직 (사무실 담당자: 전체 내역 / 비로그인·현장 담당자: 최신 수정사유만)
        const logs = Array.isArray(item.historyLogs) ? item.historyLogs : [];
        let historyMarkup = '';

        if (logs.length === 0) {
          historyMarkup = '<span class="text-gray-400">수정내역 없음</span>';
        } else if (isOffice) {
          // 사무실 담당자: 전체 수정 이력 목록 표시
          historyMarkup = `
            <div class="space-y-1 mt-0.5">
              ${logs.map((log, idx) => `
                <div class="text-[12px] leading-tight flex items-start space-x-1">
                  <span class="text-purple-900 font-semibold font-mono whitespace-nowrap">[${fmtLogTime(log.time)}]</span>
                  <span class="text-purple-800 font-medium">(${svEsc(log.author || '')})</span>
                </div>
              `).join('')}
            </div>
          `;
        } else {
          // 비로그인 / 현장 담당자: 가장 최신의 수정사유만 표시
          const latestLog = logs[logs.length - 1];
          historyMarkup = `
            <div class="text-[12px] leading-tight flex items-start space-x-1 mt-0.5">
              <span class="text-purple-900 font-semibold font-mono whitespace-nowrap">[${fmtLogTime(latestLog.time)}]</span>
              <span class="text-purple-800 font-medium">(${svEsc(latestLog.author || '')})</span>
            </div>
          `;
        }

        return dateHeader + `
          <div class="bg-white rounded-[22px] border ${isDeleteRequested ? 'border-rose-300 ring-2 ring-rose-100 bg-rose-50/20' : 'border-gray-200/80'} p-4 ios-card-shadow flex flex-col space-y-3 relative overflow-hidden">
            ${isDeleteRequested ? `
              <div class="flex items-center justify-between bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl text-rose-700 text-xs font-semibold">
                <span class="flex items-center space-x-1">
                  <i class="ph-bold ph-warning-octagon text-sm"></i>
                  <span>현장 삭제요청 접수 건 (${item.deleteRequestedBy || '현장담당자'} - ${item.deleteRequestedAt || ''})</span>
                </span>
                <span class="text-[12px] bg-rose-200 text-rose-800 px-1.5 py-0.5 rounded font-bold">2단계 검증 대기</span>
              </div>
            ` : ''}

            <div class="flex items-start space-x-3.5">
              ${isOffice ? `<label class="flex-shrink-0 -ml-1 -mt-1 p-1 cursor-pointer" title="골라 받기 · 지우기"><input type="checkbox" data-uh-pick="${item.id}" ${uhPick.has(item.id) ? 'checked' : ''} onchange="uhPickToggle('${item.id}', this.checked)" class="w-5 h-5 rounded accent-[#007AFF] cursor-pointer align-middle"></label>` : ''}
              <!-- 조그마한 사진 미리보기 -->
              <div class="flex-shrink-0">
                ${hasPhotos ? `
                  <div onclick="openUploadHistoryPhotos('${item.id}', 0)" class="w-16 h-16 rounded-2xl overflow-hidden border border-gray-200/90 shadow-sm cursor-pointer relative group bg-gray-100">
                    <img src="${photos[0].thumb || photos[0].dataUrl}" alt="미리보기" loading="lazy" decoding="async" class="w-full h-full object-cover">
                    ${photos.length > 1 ? `
                      <div class="absolute bottom-1 right-1 bg-black/60 backdrop-blur-sm text-white text-[12px] font-bold px-1.5 py-0.5 rounded-full">
                        +${photos.length}
                      </div>
                    ` : ''}
                  </div>
                ` : `
                  <div class="w-16 h-16 rounded-2xl bg-gray-100 border border-gray-200 flex flex-col items-center justify-center text-gray-400 text-xs font-medium">
                    <i class="ph-bold ph-image text-xl mb-0.5 text-gray-300"></i>
                    <span>No Pic</span>
                  </div>
                `}
              </div>

              <!-- 핵심 데이터 표시 규격 -->
              <!-- [매장명] 제품명(수량:#) / 등록일자, 배송기사 / 사유 (작성자) / 비고 / [수정내역:] -->
              <div class="flex-1 min-w-0">
                <div class="text-[15px] font-bold text-gray-900 leading-tight">
                  <span class="text-[#007AFF]">[${item.storeName || '매장미지정'}]</span> 
                  <span>${item.productName || '제품미지정'}${qtyText}</span>
                </div>

                <div class="text-[12px] text-gray-500 mt-1 font-medium space-y-0.5 leading-relaxed">
                  <div class="text-gray-700">
                    <span class="font-mono text-gray-500">${item.docDate}</span>, <span class="font-semibold text-gray-800">${safeDriver}</span>
                  </div>
                  <div>
                    <span class="inline-block text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[12px] font-semibold">${safeReason}</span>
                    <span class="text-gray-600 font-medium">(${safeAuthor})</span>
                  </div>
                  <div class="text-gray-600 text-[12px] break-all">
                    <strong class="text-gray-500 font-semibold">비고:</strong> ${safeNote}
                  </div>
                  <div class="text-[12px] text-purple-900 bg-purple-50/80 p-2 rounded-xl mt-1.5 border border-purple-100/70">
                    <strong class="text-purple-700 font-bold block mb-0.5">[수정내역:]</strong>
                    ${historyMarkup}
                  </div>
                </div>
              </div>
            </div>

            <!-- 하단 수정 / 삭제 / 삭제확정 버튼 -->
            <div class="pt-2 border-t border-gray-100">
              ${isDeleteRequested && isOffice ? `
                <div class="grid grid-cols-2 gap-2">
                  <button type="button" onclick="cancelDeleteRequest('${item.id}')" class="ios-btn-tap py-2 bg-gray-100 active:bg-gray-200 text-gray-700 font-semibold rounded-xl text-xs flex items-center justify-center space-x-1.5">
                    <i class="ph-bold ph-arrow-counter-clockwise text-sm"></i>
                    <span>요청 반려(복구)</span>
                  </button>
                  <button type="button" onclick="confirmFinalDeleteRecord('${item.id}')" class="ios-btn-tap py-2 bg-red-600 active:bg-red-700 text-white font-semibold rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow-md shadow-red-600/25">
                    <i class="ph-bold ph-trash text-sm"></i>
                    <span>삭제확정 (영구삭제)</span>
                  </button>
                </div>
              ` : `
                <div class="grid grid-cols-2 gap-2">
                  <button type="button" onclick="editUploadHistoryRecord('${item.id}')" class="ios-btn-tap py-2 bg-gray-100 active:bg-gray-200 text-gray-800 font-semibold rounded-xl text-xs flex items-center justify-center space-x-1.5 transition-colors">
                    <i class="ph-bold ph-pencil-simple text-amber-600 text-sm"></i>
                    <span>수정</span>
                  </button>
                  <button type="button" onclick="deleteUploadHistoryRecord('${item.id}')" class="ios-btn-tap py-2 bg-red-50 active:bg-red-100 text-[#FF3B30] font-semibold rounded-xl text-xs flex items-center justify-center space-x-1.5 transition-colors">
                    <i class="ph-bold ph-trash text-sm"></i>
                    <span>삭제</span>
                  </button>
                </div>
              `}
            </div>
          </div>
        `;
      }).join('');
    }

    // ==========================================
    // [업로드 내역 엑셀 다운로드 (사무실 전용)]
    // ==========================================
    let uhYear = 2026, uhMonth = 10, uhSelectedDate = null;

    function uhDates() {
      const set = new Set();
      uploadHistoryRecords.forEach(r => { if (r.docDate) set.add(r.docDate); });
      return set;
    }
    function openUhDownloadModal() {
      if (!(isLoggedIn && currentRole === 'office')) return;
      const modal = document.getElementById('uhDownloadModal');
      uhSelectedDate = null;
      document.getElementById('uhDownloadSelectedBtn').disabled = true;
      document.getElementById('uhDownloadSelectedLabel').textContent = '선택 날짜 엑셀 다운로드';
      // 가장 최근 내역이 있는 달로 열기
      const dates = [...uhDates()].sort();
      const last = dates[dates.length - 1];
      if (last) { uhYear = +last.slice(0, 4); uhMonth = +last.slice(5, 7); }
      renderUhCalendar();
      modal.classList.remove('pointer-events-none', 'opacity-0');
      modal.classList.add('opacity-100');
      const box = document.getElementById('uhDownloadModalBox');
      box.classList.remove('scale-95'); box.classList.add('scale-100');
    }
    function closeUhDownloadModal() {
      const modal = document.getElementById('uhDownloadModal');
      if (!modal) return;
      modal.classList.remove('opacity-100');
      modal.classList.add('opacity-0', 'pointer-events-none');
      const box = document.getElementById('uhDownloadModalBox');
      box.classList.remove('scale-100'); box.classList.add('scale-95');
    }
    function changeUhMonth(offset) {
      uhMonth += offset;
      if (uhMonth > 12) { uhMonth = 1; uhYear++; }
      else if (uhMonth < 1) { uhMonth = 12; uhYear--; }
      renderUhCalendar();
    }
    function renderUhCalendar() {
      document.getElementById('uhMonthLabel').textContent = `${uhYear}. ${String(uhMonth).padStart(2, '0')}`;
      const active = uhDates();
      const firstDay = new Date(uhYear, uhMonth - 1, 1).getDay();
      const days = new Date(uhYear, uhMonth, 0).getDate();
      let html = '';
      for (let i = 0; i < firstDay; i++) html += '<div class="w-9 h-9"></div>';
      for (let d = 1; d <= days; d++) {
        const k = `${uhYear}-${String(uhMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const has = active.has(k);
        html += `<button type="button" ${has ? `onclick="selectUhDate('${k}')"` : 'disabled'} class="calendar-day-btn ${has ? 'has-data' : 'disabled'} ${uhSelectedDate === k ? 'active-selected' : ''}">${d}</button>`;
      }
      document.getElementById('uhCalendarGrid').innerHTML = html;
    }
    function selectUhDate(k) {
      uhSelectedDate = k;
      document.getElementById('uhDownloadSelectedBtn').disabled = false;
      document.getElementById('uhDownloadSelectedLabel').textContent = `${k} 엑셀 다운로드`;
      renderUhCalendar();
    }
    // 엑셀 양식은 추후 디자인 예정 - 이 함수의 열 구성만 바꾸면 됩니다.
    const UH_COLS = [['배송일자',12],['메인센터',14],['고객사코드',12],['고객사명',16],['거래처코드',12],['거래처명',18],['제품코드',14],['제품명',22],['온도',8],['단위',12],['품목지정',10],['재고타입',10],['수량',8],['전체 발주량',12],['내용',24],['상세내용',30],['수정사유',40]];
    function uhMainRow(r) {
      return [r.deliveryDate || r.docDate || '', r.mainCenter || '', r.clientCode || '', r.clientName || '', r.storeCode || '', r.storeName || '', r.productCode || '', r.productName || '',
        r.temperature || '', r.unitDisplay || '', inboundCenterLabel(r.itemDesignation), r.stockType || '', r.productQuantity ?? '', r.orderQty ?? '', r.reason || '', r.detailContent || '',
        (r.historyLogs || []).map(l => `${fmtLogLine(l)}${l.reason ? ' ' + l.reason : ''}`).join('\n')];
    }
    function uhBuildExcelPlain(records, tag) {
      if (typeof XLSX === 'undefined') {
        showToastNotification('다운로드 불가', '엑셀 라이브러리를 불러오지 못했습니다.', 'warning');
        return false;
      }
      if (records.length === 0) {
        showToastNotification('다운로드할 내역 없음', '해당하는 업로드 내역이 없습니다.', 'info');
        return false;
      }
      const sorted = records.map((r, i) => ({ r, i }))
        .sort((a, b) => (b.r.docDate || '').localeCompare(a.r.docDate || '') || a.i - b.i).map(x => x.r);
      const aoa = [UH_COLS.map(c => c[0])];
      sorted.forEach(r => aoa.push(uhMainRow(r)));
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = UH_COLS.map(c => ({ wch: c[1] }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '업로드 내역');
      const fileName = `업로드내역_${tag}.xlsx`;
      XLSX.writeFile(wb, fileName);
      closeUhDownloadModal();
      showModal('다운로드 완료', `'${fileName}' 파일이 정상 생성되어 다운로드되었습니다.`);
      return true;
    }
    // 영수증 다운로드와 동일: 첫 시트 목록 + 사진이 있는 내역마다 시트(사진 삽입) 생성
    // 다운로드 시 order_data 에서 고객사/온도/품목지정/재고타입을 직접 조회해 채움 (이전에 저장된 내역 포함)
    async function uhEnrichRecords(records) {
      const cache = new Map();
      for (const r of records) {
        if (!r.storeCode || !r.productCode) continue;
        const key = `${r.storeCode}|${r.productCode}|${r.docDate}`;
        if (!cache.has(key)) cache.set(key, fetchOrderInfo(r.storeCode, r.productCode, r.docDate));
      }
      const out = [];
      for (const r of records) {
        const info = (await cache.get(`${r.storeCode}|${r.productCode}|${r.docDate}`)) || {};
        out.push({ ...r,
          deliveryDate: info.deliveryDate || r.deliveryDate, clientCode: info.clientCode || r.clientCode, clientName: info.clientName || r.clientName,
          temperature: info.temperature || r.temperature, itemDesignation: info.itemDesignation || r.itemDesignation, stockType: info.stockType || r.stockType,
          orderQty: info.orderQty != null ? info.orderQty : r.orderQty });
      }
      return out;
    }
    async function uhBuildExcel(records, tag) {
      if (records.length) { showBusy('발주 정보 조회 중...'); try { records = await uhEnrichRecords(records); } catch (e) { console.warn(e); } hideBusy(); }
      if (records.length === 0) { showToastNotification('다운로드할 내역 없음', '해당하는 업로드 내역이 없습니다.', 'info'); return false; }
      const sorted = records.map((r, i) => ({ r, i }))
        .sort((a, b) => (b.r.docDate || '').localeCompare(a.r.docDate || '') || a.i - b.i).map(x => x.r);
      showBusy('엑셀 생성 중... (사진 포함)');
      try {
        await costLoadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
        const withPhotos = sorted.filter(r => r.photos && r.photos.length);
        const names = costSheetNames(withPhotos.map(r => ({ vendor: `${r.storeName || ''}_${r.productName || ''}`, date: r.docDate || '0000-00-00' })));
        const nameOf = new Map(withPhotos.map((r, i) => [r.id, names[i]]));
        const imgs = new Map();
        const jobs = [];
        withPhotos.forEach(r => r.photos.forEach((ph, k) => jobs.push({ id: r.id, k, url: ph.dataUrl })));
        for (let n = 0; n < jobs.length; n += 6) {
          await Promise.all(jobs.slice(n, n + 6).map(async j => { if (!imgs.has(j.id)) imgs.set(j.id, []); imgs.get(j.id)[j.k] = await costFetchImage({ url: j.url }); }));   // costFetchImage 는 { path, url } 를 받음 (v087). path 는 영수증 저장소 기준이라 넘기지 않고 공개 주소로 받음
        }
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('업로드 내역');
        ws.columns = UH_COLS.map(c => ({ width: c[1] }));
        const head = ws.addRow(UH_COLS.map(c => c[0]));
        head.font = { bold: true }; head.alignment = { horizontal: 'center' };
        head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E5EA' } }; });
        sorted.forEach(r => {
          const row = ws.addRow(uhMainRow(r));
          row.getCell(17).alignment = { wrapText: true, vertical: 'top' };
          row.getCell(16).alignment = { wrapText: true, vertical: 'top' };
          // 사진이 있으면 자기 사진 시트로, 동시입력 건이면 대표(사진이 있는) 건의 시트로 연결
          const grpRep = r.groupId ? withPhotos.find(x => x.groupId === r.groupId) : null;
          const nm = nameOf.get(r.id) || (grpRep ? nameOf.get(grpRep.id) : null);
          if (nm) { row.getCell(15).value = { text: r.reason || (r.photos && r.photos.length ? `사진 ${r.photos.length}장` : '사진 보기(대표)'), hyperlink: `#'${nm.replace(/'/g, "''")}'!A1` }; row.getCell(15).font = { color: { argb: 'FF0563C1' }, underline: true }; }
        });
        withPhotos.forEach(r => {
          const sh = wb.addWorksheet(nameOf.get(r.id));
          sh.columns = [{ width: 14 }, { width: 34 }, { width: 14 }, { width: 14 }, { width: 14 }];
          const info = [['등록일자', r.docDate || ''], ['매장코드', r.storeCode || ''], ['매장명', r.storeName || ''], ['제품코드', r.productCode || ''], ['제품명', r.productName || ''],
            ['수량', `${r.productQuantity ?? ''} ${r.unitDisplay || ''}`.trim()], ['사유', r.reason || ''], ['작성자', r.author || ''], ['배차기사', r.driver || ''], ['입고센터', inboundCenterLabel(r.itemDesignation) || r.inboundCenter || ''], ['비고', r.detailContent || '']];
          info.forEach(kv => { const row = sh.addRow(kv); row.getCell(1).font = { bold: true }; row.getCell(2).alignment = { horizontal: 'left', wrapText: true, vertical: 'top' }; });
          sh.getCell('D1').value = { text: '← 목록으로', hyperlink: "#'업로드 내역'!A1" };
          sh.getCell('D1').font = { color: { argb: 'FF0563C1' }, underline: true };
          let top = info.length + 1;
          (imgs.get(r.id) || []).forEach(im => {
            const id = wb.addImage({ buffer: im.buf, extension: 'jpeg' });
            const width = Math.min(520, im.w), height = Math.round(im.h * width / im.w);
            sh.addImage(id, { tl: { col: 0, row: top }, ext: { width, height } });
            top += Math.ceil(height / 20) + 2;
          });
        });
        const buf = await wb.xlsx.writeBuffer();
        const fileName = `업로드내역_${tag}.xlsx`;
        const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const aEl = document.createElement('a'); aEl.href = url; aEl.download = fileName; document.body.appendChild(aEl); aEl.click(); aEl.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        hideBusy();
        closeUhDownloadModal();
        showModal('다운로드 완료', `'${fileName}' 파일이 생성되었습니다. 사진이 있는 내역은 시트별로 사진이 들어 있습니다.`);
        return true;
      } catch (e) {
        hideBusy();
        console.error('엑셀(사진 포함) 생성 오류:', e);
        showToastNotification('사진 포함 실패', (e && e.message ? e.message : '알 수 없는 오류') + ' 사진 없이 목록만 다운로드합니다.', 'warning');
        return uhBuildExcelPlain(records, tag);
      }
    }
    function downloadUhSelectedExcel() {
      if (!uhSelectedDate) return;
      uhBuildExcel(uploadHistoryRecords.filter(r => r.docDate === uhSelectedDate), uhSelectedDate.replace(/-/g, ''));
    }
    function downloadUhAllExcel() {
      const d = new Date();
      const tag = `전체_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      uhBuildExcel(uploadHistoryRecords, tag);
    }
    // ===== 체크해서 골라 받기 · 골라 지우기 (사무실) : 11/10 사이트 교체 때 빠졌던 기능 되살림 =====
    //  · 카드마다 체크 → 위 줄의 '선택 다운로드'(사진 시트 포함 엑셀) · '선택 삭제'(영구 삭제, 사진도 같이)
    //  · 지금 보이는 목록(삭제요청만 보기 포함) 기준으로 '전체 선택'
    const uhPick = new Set();
    let uhPickShown = [];
    function uhPickSync(isOffice, shown) {
      const bar = document.getElementById('uhPickBar');
      if (!isOffice) { uhPick.clear(); uhPickShown = []; if (bar) bar.classList.add('hidden'); return; }
      const all = new Set(uploadHistoryRecords.map(r => r.id));
      [...uhPick].forEach(id => { if (!all.has(id)) uhPick.delete(id); });   // 지워진 내역은 선택에서 뺌
      uhPickShown = shown.map(r => r.id);
      if (bar) { bar.classList.toggle('hidden', !uhPickShown.length); bar.classList.toggle('flex', !!uhPickShown.length); }
      uhPickPaint();
    }
    function uhPickPaint() {
      const n = uhPick.size;
      const lab = document.getElementById('uhPickCount'); if (lab) lab.textContent = n ? `${n}건 선택` : '선택 없음';
      const all = document.getElementById('uhPickAll');
      if (all) { const k = uhPickShown.filter(id => uhPick.has(id)).length; all.checked = !!uhPickShown.length && k === uhPickShown.length; all.indeterminate = k > 0 && k < uhPickShown.length; }
      ['uhPickDl', 'uhPickDel', 'uhPickClear'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = !n; });
    }
    function uhPickToggle(id, on) { if (on) uhPick.add(id); else uhPick.delete(id); uhPickPaint(); }
    function uhPickAllToggle(on) {
      uhPickShown.forEach(id => { if (on) uhPick.add(id); else uhPick.delete(id); });
      document.querySelectorAll('[data-uh-pick]').forEach(el => { el.checked = uhPick.has(el.dataset.uhPick); });
      uhPickPaint();
    }
    function uhPickClear() { uhPick.clear(); document.querySelectorAll('[data-uh-pick]').forEach(el => { el.checked = false; }); uhPickPaint(); }
    function uhPickRecords() { return uploadHistoryRecords.filter(r => uhPick.has(r.id)); }
    function uhPickDownload() {
      if (!(isLoggedIn && currentRole === 'office')) return;
      const recs = uhPickRecords();
      if (!recs.length) { showToastNotification('선택한 내역 없음', '받을 내역을 체크해 주세요.', 'info'); return; }
      const d = new Date();
      uhBuildExcel(recs, `선택${recs.length}건_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`);
    }
    function uhPickDelete() {
      if (!(isLoggedIn && currentRole === 'office')) return;
      const recs = uhPickRecords();
      if (!recs.length) { showToastNotification('선택한 내역 없음', '지울 내역을 체크해 주세요.', 'info'); return; }
      showConfirmModal(async () => {
        showBusy(`삭제 중... (0/${recs.length})`);
        let ok = 0, fail = 0;
        for (const r of recs) {
          const res = await incidentPersistDelete(r);
          if (res.ok) { ok++; uhPick.delete(r.id); uploadHistoryRecords = uploadHistoryRecords.filter(x => x.id !== r.id); } else fail++;
          const bt = document.getElementById('busyOverlayText'); if (bt) bt.textContent = `삭제 중... (${ok + fail}/${recs.length})`;
        }
        hideBusy();
        renderUploadHistoryList();
        if (fail) showToastNotification('일부 삭제 실패', `${ok}건 삭제 · ${fail}건 실패 (실패한 건은 체크된 채로 남겨 뒀어요)`, 'warning');
        else showToastNotification('삭제 완료', `선택한 ${ok}건을 완전히 삭제했습니다.`, 'success');
      }, '선택 삭제', `체크한 <strong>${recs.length}건</strong>을 영구 삭제할까요?<br><span class="text-xs text-rose-500 font-semibold">사진도 함께 지워지고 되돌릴 수 없어요.</span>`);
    }

    function openUploadHistoryPhotos(recordId, photoIndex = 0) {
      const record = uploadHistoryRecords.find(r => r.id === recordId);
      if (!record || !record.photos || record.photos.length === 0) {
        showToastNotification('사진 알림', '해당 내역에 첨부된 사진이 없습니다.', 'warning');
        return;
      }
      openPhotoViewer(photoIndex, record.photos);
    }

    function editUploadHistoryRecord(recordId) {
      const record = uploadHistoryRecords.find(r => r.id === recordId);
      if (!record) return;

      // 폼에 기존 내역 로드
      editingRecordId.value = record.id;
      document.getElementById('docDate').value = record.docDate || kstToday();
      document.getElementById('author').value = record.author || '';
      document.getElementById('reason').value = record.reason || '';

      document.getElementById('storeName').value = record.storeName || '';
      document.getElementById('driver').value = record.driver || '';
      document.getElementById('storeCode').value = record.storeCode || '';
      document.getElementById('mainCenter').value = record.mainCenter || '';

      if (record.storeName) {
        storeAutoWrapper.classList.add('expanded');
      } else {
        storeAutoWrapper.classList.remove('expanded');
      }

      document.getElementById('productName').value = record.productName || '';
      document.getElementById('productCode').value = record.productCode || '';
      document.getElementById('inboundCenter').value = record.inboundCenter || '';
      document.getElementById('unitDisplay').value = record.unitDisplay || '';
      document.getElementById('productQuantity').value = record.productQuantity || '';

      if (record.productName) {
        productAutoTopWrapper.classList.add('expanded');
        productAutoBottomWrapper.classList.add('expanded');
      } else {
        productAutoTopWrapper.classList.remove('expanded');
        productAutoBottomWrapper.classList.remove('expanded');
      }

      document.getElementById('detailContent').value = record.detailContent || '';

      uploadedPhotos = record.photos ? JSON.parse(JSON.stringify(record.photos)) : [];
      renderThumbnails();

      // 홈 화면으로 전환 후 수정 배너 노출
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      palletViewArea.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      mainScrollArea.classList.remove('hidden');
      homeFooterBar.classList.remove('hidden');

      headerPageTitle.textContent = '내역 수정';
      editModeBanner.classList.remove('hidden');
      submitBtnLabel.textContent = '수정 내용 저장';
      productCountSelect.value = '1'; xpApplyCount(); productCountWrap.classList.add('hidden');   // 수정 중에는 동시 입력 없음

      mainScrollArea.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function cancelEditingRecord() {
      editingRecordId.value = '';
      editModeBanner.classList.add('hidden');
      submitBtnLabel.textContent = '작성완료';
      resetToHome();
    }

    // ===== 업로드 내역 실시간 동기화 · 삭제 요청 알림 (사무실) =====
    let uhPendOnly = false, uhPendN = 0, uhPendKnown = false, uhLiveCh = null, uhLiveT = null;
    function uhIsOffice() { return isLoggedIn && currentRole === 'office'; }
    function uhSetPendCount(n) {
      const prev = uhPendN; uhPendN = Math.max(0, n | 0);
      const show = uhIsOffice() && uhPendN > 0, txt = uhPendN > 99 ? '99+' : String(uhPendN);
      const b = document.getElementById('uhMenuBadge'); if (b) { b.textContent = txt; b.classList.toggle('hidden', !show); }
      const d = document.getElementById('uhMenuDot'); if (d) d.classList.toggle('hidden', !show);
      const t = document.getElementById('uhPendToggleN'); if (t) { t.textContent = txt; t.style.background = uhPendN ? '#FF3B30' : '#C7C7CC'; }
      if (uhPendKnown && uhIsOffice() && uhPendN > prev) showToastNotification('업로드 내역', `삭제 요청이 들어왔어요. (처리 대기 ${uhPendN}건)`, 'warning');
      uhPendKnown = true;
    }
    function uhPaintToggle(isOffice) {
      const t = document.getElementById('uhPendToggle'); if (!t) return;
      t.classList.toggle('hidden', !isOffice); t.classList.toggle('flex', isOffice);
      t.style.background = uhPendOnly ? '#FFF1F0' : '#fff'; t.style.borderColor = uhPendOnly ? '#FF3B30' : '';
      t.style.color = uhPendOnly ? '#D70015' : '';
      const sw = document.getElementById('uhPendSw');
      if (sw) { sw.style.background = uhPendOnly ? '#FF3B30' : '#D1D1D6'; sw.firstElementChild.style.transform = uhPendOnly ? 'translateX(12px)' : ''; }
    }
    function uhTogglePend(v) {
      uhPendOnly = typeof v === 'boolean' ? v : !uhPendOnly;
      renderUploadHistoryList();
      try { uploadHistoryViewArea.scrollTop = 0; } catch (e) {}
    }
    async function uhPendRefresh() {
      if (!supabaseClient || !uhIsOffice()) { uhSetPendCount(0); uhPendKnown = false; return; }
      try {
        const { count, error } = await supabaseClient.from(INCIDENT_TABLE).select('id', { count: 'exact', head: true }).eq('status', 'delete_requested')
          .gte('created_at', new Date(Date.now() - retentionSettings.uploadHistoryDays * 86400000).toISOString());
        if (!error) uhSetPendCount(count || 0);
      } catch (e) {}
    }
    async function uhLiveReload() {
      uhPendRefresh();
      if (!uploadHistoryViewArea || uploadHistoryViewArea.classList.contains('hidden')) return;
      const top = uploadHistoryViewArea.scrollTop;
      const keep = uploadHistoryRecords, keepSt = incidentLoadState;
      const ok = await incidentLoadAll();
      if (!ok) { uploadHistoryRecords = keep; incidentLoadState = keepSt.status === 'loading' ? { status: 'ok', message: '' } : keepSt; return; }   // 잠깐 끊겨도 보던 목록 유지
      if (uploadHistoryViewArea.classList.contains('hidden')) return;
      renderUploadHistoryList();
      uploadHistoryViewArea.scrollTop = top;
    }
    function uhLiveKick() { clearTimeout(uhLiveT); uhLiveT = setTimeout(uhLiveReload, 500); }
    function uhLiveStart() {
      if (uhLiveCh || !supabaseClient || !supabaseClient.channel) return;
      try {
        const ch = uhLiveCh = supabaseClient.channel('uh-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: INCIDENT_TABLE }, uhLiveKick);
        // 끊김 처리 : 이 채널에서 한 번만, 콜백 밖에서 지움 (콜백 안에서 removeChannel 하면 CLOSED 가 다시 불려 무한 반복 → 'Maximum call stack size exceeded')
        ch.subscribe((st) => { if ((st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') && uhLiveCh === ch) { uhLiveCh = null; setTimeout(() => { try { Promise.resolve(supabaseClient.removeChannel(ch)).catch(() => {}); } catch (e) {} }, 0); setTimeout(uhLiveStart, 5000); } });
      } catch (e) { uhLiveCh = null; }
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) uhLiveKick(); });
    setInterval(() => { if (!document.hidden) { if (!uhLiveCh) uhLiveStart(); uhPendRefresh(); } }, 60000);

    // 2단계 검증 삭제 로직
    function deleteUploadHistoryRecord(recordId) {
      const target = uploadHistoryRecords.find(r => r.id === recordId);
      if (!target) return;

      const storeTag = target.storeName ? `[${target.storeName}] ` : '';
      const prodTag = target.productName || '접수 내역';
      const isOffice = isLoggedIn && currentRole === 'office';

      if (isOffice) {
        // 사무실 담당자: 즉시 영구 삭제
        showConfirmModal(async () => {
          showBusy('삭제 중...');
          const res = await incidentPersistDelete(target);
          hideBusy();
          if (!res.ok) return;
          uploadHistoryRecords = uploadHistoryRecords.filter(r => r.id !== recordId);
          renderUploadHistoryList();
          showToastNotification('삭제 완료', `${storeTag}${prodTag} 내역이 완전히 삭제되었습니다.`, 'success');
        }, '즉시 삭제 확인', `<strong>${storeTag}${prodTag}</strong> 내역을 즉시 영구 삭제하시겠습니까?`);
      } else {
        // 비로그인 / 현장 담당자: 2단계 삭제요청 처리 (자신에게는 삭제된 것처럼 숨김 처리)
        const requester = document.getElementById('author').value.trim() || '현장 담당자';
        const nowStr = new Date().toLocaleString('ko-KR', { hour12: false });

        showConfirmModal(async () => {
          const res = await incidentPatch(recordId, { status: 'delete_requested', delete_requested_by: requester, delete_requested_at: nowStr });
          if (!res.ok) return;
          target.status = 'delete_requested';
          target.deleteRequestedBy = requester;
          target.deleteRequestedAt = nowStr;
          renderUploadHistoryList();
          showToastNotification('삭제 완료', `${storeTag}${prodTag} 내역이 삭제 처리되었습니다.`, 'success');
        }, '내역 삭제', `<strong>${storeTag}${prodTag}</strong> 내역을 삭제하시겠습니까?`);
      }
    }

    // 사무실 담당자 전용: 2단계 삭제확정 (영구 삭제)
    function confirmFinalDeleteRecord(recordId) {
      const target = uploadHistoryRecords.find(r => r.id === recordId);
      if (!target) return;

      const storeTag = target.storeName ? `[${target.storeName}] ` : '';
      const prodTag = target.productName || '접수 내역';

      showConfirmModal(async () => {
        showBusy('삭제 중...');
        const res = await incidentPersistDelete(target);
        hideBusy();
        if (!res.ok) return;
        uploadHistoryRecords = uploadHistoryRecords.filter(r => r.id !== recordId);
        renderUploadHistoryList();
        showToastNotification('삭제확정 완료', `${storeTag}${prodTag} 내역이 최종 영구 삭제되었습니다.`, 'success');
      }, '삭제확정 (2단계 최종)', `현장에서 요청된 <strong>${storeTag}${prodTag}</strong> 내역을 최종 삭제확정하시겠습니까?<br><span class="text-xs text-rose-500 font-semibold">이 작업은 취소할 수 없습니다.</span>`);
    }

    // 사무실 담당자 전용: 삭제요청 반려
    async function cancelDeleteRequest(recordId) {
      const target = uploadHistoryRecords.find(r => r.id === recordId);
      if (!target) return;

      const res = await incidentPatch(recordId, { status: 'active', delete_requested_by: null, delete_requested_at: null });
      if (!res.ok) return;
      target.status = 'active';
      target.deleteRequestedBy = null;
      target.deleteRequestedAt = null;
      renderUploadHistoryList();
      showToastNotification('요청 반려', '삭제요청이 반려되어 내역이 정상 복구되었습니다.', 'info');
    }

    // ==========================================
    // [수정사유 입력 전용 모달 핸들러]
    // ==========================================
    const editReasonModal = document.getElementById('editReasonModal');
    const editReasonModalBox = document.getElementById('editReasonModalBox');
    const editReasonInput = document.getElementById('editReasonInput');
    const editReasonError = document.getElementById('editReasonError');

    let pendingEditPayload = null;

    function openEditReasonModal(payload) {
      if (!editReasonModal) return;
      pendingEditPayload = payload;
      editReasonInput.value = '';
      if (editReasonError) editReasonError.classList.add('hidden');

      editReasonModal.classList.remove('pointer-events-none', 'opacity-0');
      editReasonModal.classList.add('opacity-100');
      editReasonModalBox.classList.remove('scale-95');
      editReasonModalBox.classList.add('scale-100');
      setTimeout(() => editReasonInput.focus(), 200);
    }

    function closeEditReasonModal() {
      if (!editReasonModal) return;
      editReasonModal.classList.remove('opacity-100');
      editReasonModal.classList.add('opacity-0', 'pointer-events-none');
      editReasonModalBox.classList.remove('scale-100');
      editReasonModalBox.classList.add('scale-95');
      pendingEditPayload = null;
    }

    async function confirmEditSubmission() {
      const editReasonText = editReasonInput ? editReasonInput.value.trim() : '';
      if (!editReasonText) {
        if (editReasonError) editReasonError.classList.remove('hidden');
        editReasonInput.focus();
        return;
      }

      if (!pendingEditPayload) return;

      const { existingId, author, docDate, reason, storeName, driver, storeCode, mainCenter, productName, productCode, inboundCenter, unitDisplay, productQuantity, detailContent } = pendingEditPayload;

      const index = uploadHistoryRecords.findIndex(r => r.id === existingId);
      if (index !== -1) {
        const nowTimestamp = new Date().toLocaleString('ko-KR', { hour12: false });
        const existingLogs = Array.isArray(uploadHistoryRecords[index].historyLogs) ? uploadHistoryRecords[index].historyLogs : [];

        existingLogs.push({
          time: nowTimestamp,
          author: author,
          reason: editReasonText
        });

        const oldPhotos = uploadHistoryRecords[index].photos || [];
        const prev = uploadHistoryRecords[index];
        let orderInfo = {};
        if (storeCode !== prev.storeCode || productCode !== prev.productCode || docDate !== prev.docDate || prev.orderQty == null) {
          showBusy('발주 정보 확인 중...');
          orderInfo = await fetchOrderInfo(storeCode, productCode, docDate);
          hideBusy();
        }
        const updated = {
          ...uploadHistoryRecords[index],
          ...orderInfo,
          docDate,
          author,
          reason,
          storeName,
          driver,
          storeCode,
          mainCenter,
          productName,
          productCode,
          inboundCenter,
          unitDisplay,
          productQuantity,
          detailContent,
          historyLogs: existingLogs,
          photos: uploadedPhotos.map(p => ({ ...p }))
        };

        showBusy('수정 내용 저장 중...');
        const res = await incidentPersistUpdate(updated, oldPhotos);
        hideBusy();
        if (!res.ok) { existingLogs.pop(); return; }
        uploadHistoryRecords[index] = updated;

        closeEditReasonModal();
        resetToHome();
        showToastNotification('수정 완료', '수정사유와 함께 내역이 성공적으로 업데이트되었습니다.', 'success');
        setTimeout(() => showUploadHistoryView(), 300);
      }
    }
