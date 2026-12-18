// 파렛트 입고현황 (입고 목록 · 수정 · 엑셀 다운로드 달력) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // 7. 파렛트 입고현황 CRUD 및 인라인 시스템
    let palletRecords = [];      // Supabase(pallet_records)에서 불러온 데이터만 표시합니다.
    let palletLoadState = { status: 'idle', message: '' };
    const PALLET_TABLE = 'pallet_records';
    function palletRowToRec(r) {
      return { id: r.id, date: r.record_date, type: r.type, location: r.location || '-', carNum: r.car_no || '-', ton: r.ton || '-',
        arrivalTime: r.arrival_time || '-', kppN11: r.kpp_n11 || 0, kppN12: r.kpp_n12 || 0, aj11A: r.aj_11a || 0, aj12A: r.aj_12a || 0,
        worker: r.worker || '', note: r.note || '-' };
    }
    function palletRecToRow(r) {
      return { id: r.id, record_date: r.date, type: r.type, location: r.location, car_no: r.carNum, ton: r.ton, arrival_time: r.arrivalTime,
        kpp_n11: r.kppN11, kpp_n12: r.kppN12, aj_11a: r.aj11A, aj_12a: r.aj12A, worker: r.worker, note: r.note };
    }
    async function palletLoadAll() {
      palletLoadState = { status: 'loading', message: '' };
      if (!supabaseClient) { palletRecords = []; palletLoadState = { status: 'error', message: 'Supabase가 설정되지 않았습니다.' }; return false; }
      try {
        const { data, error } = await supabaseClient.from(PALLET_TABLE).select('*')
          .order('record_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000);
        if (error) throw error;
        palletRecords = (data || []).map(palletRowToRec);
        selectedPalletIds = new Set([...selectedPalletIds].filter(id => palletRecords.some(r => r.id === id)));
        palletLoadState = { status: 'ok', message: '' };
        return true;
      } catch (e) {
        console.error('파렛트 불러오기 오류:', e);
        palletRecords = [];
        palletLoadState = { status: 'error', message: dbErrorMessage(e) };
        return false;
      }
    }

    let selectedPalletIds = new Set();
    let pendingNewRows = [];
    let currentPalletPage = 1;
    const ITEMS_PER_PAGE = 15;

    const palletTableBody = document.getElementById('palletTableBody');
    const palletSelectAllCheckbox = document.getElementById('palletSelectAllCheckbox');
    const palletFormModal = document.getElementById('palletFormModal');
    const palletFormModalBox = document.getElementById('palletFormModalBox');
    const palletModalTitle = document.getElementById('palletModalTitle');
    const palletCrudForm = document.getElementById('palletCrudForm');
    const pagePrevBtn = document.getElementById('pagePrevBtn');
    const pageNextBtn = document.getElementById('pageNextBtn');
    const pageNumberButtons = document.getElementById('pageNumberButtons');

    function addNewInlinePalletRow() {
      if (pendingNewRows.length >= 10) {
        showIosAutoToast('최대 10개 행까지만 동시 추가할 수 있습니다.');
        return;
      }

      const todayStr = kstToday();
      const newDraft = {
        tempId: 'draft-' + Date.now() + Math.random().toString(36).substr(2, 5),
        date: todayStr,
        type: '입고',
        location: '',
        carNum: '',
        ton: '',
        arrivalTime: '',
        kppN11: '',
        kppN12: '',
        aj11A: '',
        aj12A: '',
        worker: '',
        note: ''
      };

      pendingNewRows.unshift(newDraft);
      currentPalletPage = 1;
      renderPalletTable();

      setTimeout(() => {
        const firstInput = document.querySelector(`tr[data-draft-id="${newDraft.tempId}"] input[data-field="location"]`);
        if (firstInput) firstInput.focus();
      }, 50);
    }

    function updateDraftField(tempId, field, value) {
      const row = pendingNewRows.find(r => r.tempId === tempId);
      if (row) {
        row[field] = value;
      }
    }

    function removeDraftRow(tempId) {
      pendingNewRows = pendingNewRows.filter(r => r.tempId !== tempId);
      renderPalletTable();
    }

    async function saveAllPalletData() {
      if (pendingNewRows.length === 0) {
        showModal('저장 안내', '새로 작성 중인 내역이 없습니다.');
        return;
      }

      const toSave = [];
      let hasRequiredError = false;

      pendingNewRows.forEach(row => {
        const isPartiallyFilled = 
          row.location.trim() || 
          row.carNum.trim() || 
          row.ton.trim() || 
          row.arrivalTime.trim() || 
          row.kppN11.toString().trim() || 
          row.kppN12.toString().trim() || 
          row.aj11A.toString().trim() || 
          row.aj12A.toString().trim() || 
          row.worker.trim() || 
          row.note.trim();

        if (!isPartiallyFilled) return;

        if (!row.type || !row.type.trim() || !row.worker || !row.worker.trim()) {
          hasRequiredError = true;
          const rowEl = document.querySelector(`tr[data-draft-id="${row.tempId}"]`);
          if (rowEl) {
            const workerInput = rowEl.querySelector('input[data-field="worker"]');
            if (workerInput && !row.worker.trim()) {
              workerInput.classList.add('req-error');
            }
          }
        } else {
          toSave.push({
            id: incidentNewId(),
            date: row.date || kstToday(),
            type: row.type.trim(),
            location: row.location.trim() || '-',
            carNum: row.carNum.trim() || '-',
            ton: row.ton.trim() || '-',
            arrivalTime: row.arrivalTime.trim() || '-',
            kppN11: parseInt(row.kppN11 || '0', 10),
            kppN12: parseInt(row.kppN12 || '0', 10),
            aj11A: parseInt(row.aj11A || '0', 10),
            aj12A: parseInt(row.aj12A || '0', 10),
            worker: row.worker.trim(),
            note: row.note.trim() || '-'
          });
        }
      });

      if (hasRequiredError) {
        showIosAutoToast('필수 입력값(구분, 작성인원)이 누락되어 있습니다.');
        return;
      }

      if (toSave.length === 0) {
        pendingNewRows = [];
        renderPalletTable();
        showIosAutoToast('빈 행이 자동 삭제 정리되었습니다.');
        return;
      }

      showBusy('저장 중...');
      const res = await dbRun('저장', async () => {
        const { error } = await supabaseClient.from(PALLET_TABLE).insert(toSave.map(palletRecToRow));
        if (error) throw error;
      });
      hideBusy();
      if (!res.ok) return;
      palletRecords = [...toSave, ...palletRecords];
      palletSyncOnenone(toSave);
      pendingNewRows = [];
      currentPalletPage = 1;
      renderPalletTable();

      showModal('저장 완료', `작성하신 ${toSave.length}건의 파렛트 내역이 안전하게 저장되었습니다.`);
    }

    function renderPalletTable() {
      const totalItems = palletRecords.length;
      const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE) || 1;
      if (currentPalletPage > totalPages) currentPalletPage = totalPages;
      if (currentPalletPage < 1) currentPalletPage = 1;

      const startIndex = (currentPalletPage - 1) * ITEMS_PER_PAGE;
      const currentSavedRecords = palletRecords.slice(startIndex, startIndex + ITEMS_PER_PAGE);

      let html = '';

      if (currentPalletPage === 1 && pendingNewRows.length > 0) {
        pendingNewRows.forEach(draft => {
          html += `
            <tr data-draft-id="${draft.tempId}" class="new-inline-row border-b border-blue-100/60">
              <td class="w-10">
                <button type="button" onclick="removeDraftRow('${draft.tempId}')" title="작성 취소" class="ios-btn-tap w-5 h-5 rounded-full bg-red-100 text-red-500 hover:bg-red-200 inline-flex items-center justify-center text-xs">
                  <i class="ph-bold ph-minus"></i>
                </button>
              </td>
              <td>
                <input type="date" value="${draft.date}" onchange="updateDraftField('${draft.tempId}', 'date', this.value)" class="inline-cell-input w-[118px]">
              </td>
              <td>
                <select onchange="updateDraftField('${draft.tempId}', 'type', this.value)" class="inline-cell-input w-[72px] font-semibold text-blue-600">
                  <option value="입고" ${draft.type === '입고' ? 'selected' : ''}>입고</option>
                  <option value="출고" ${draft.type === '출고' ? 'selected' : ''}>출고</option>
                  <option value="이동" ${draft.type === '이동' ? 'selected' : ''}>이동</option>
                  <option value="반납" ${draft.type === '반납' ? 'selected' : ''}>반납</option>
                </select>
              </td>
              <td>
                <input type="text" data-field="location" placeholder="상하차지" value="${draft.location}" oninput="updateDraftField('${draft.tempId}', 'location', this.value)" class="inline-cell-input w-[110px]">
              </td>
              <td>
                <input type="text" placeholder="차량번호" value="${draft.carNum}" oninput="updateDraftField('${draft.tempId}', 'carNum', this.value)" class="inline-cell-input w-[95px] font-mono">
              </td>
              <td>
                <input type="text" placeholder="톤수" value="${draft.ton}" oninput="updateDraftField('${draft.tempId}', 'ton', this.value)" class="inline-cell-input w-[65px]">
              </td>
              <td>
                <input type="time" value="${draft.arrivalTime}" onchange="updateDraftField('${draft.tempId}', 'arrivalTime', this.value)" class="inline-cell-input w-[85px] font-mono">
              </td>
              <td>
                <input type="number" placeholder="0" value="${draft.kppN11}" oninput="updateDraftField('${draft.tempId}', 'kppN11', this.value)" class="inline-cell-input w-[58px] font-semibold text-blue-600">
              </td>
              <td>
                <input type="number" placeholder="0" value="${draft.kppN12}" oninput="updateDraftField('${draft.tempId}', 'kppN12', this.value)" class="inline-cell-input w-[58px] font-semibold text-blue-600">
              </td>
              <td>
                <input type="number" placeholder="0" value="${draft.aj11A}" oninput="updateDraftField('${draft.tempId}', 'aj11A', this.value)" class="inline-cell-input w-[58px] font-semibold text-emerald-600">
              </td>
              <td>
                <input type="number" placeholder="0" value="${draft.aj12A}" oninput="updateDraftField('${draft.tempId}', 'aj12A', this.value)" class="inline-cell-input w-[58px] font-semibold text-emerald-600">
              </td>
              <td>
                <input type="text" data-field="worker" placeholder="성함*" value="${draft.worker}" oninput="this.classList.remove('req-error'); updateDraftField('${draft.tempId}', 'worker', this.value)" class="inline-cell-input w-[85px] font-medium">
              </td>
              <td>
                <input type="text" placeholder="특이사항 입력" value="${draft.note}" oninput="updateDraftField('${draft.tempId}', 'note', this.value)" class="inline-cell-input w-[130px] text-left">
              </td>
            </tr>
          `;
        });
      }

      if (currentSavedRecords.length === 0 && pendingNewRows.length === 0) {
        palletTableBody.innerHTML = `
          <tr>
            <td colspan="13" class="py-12 text-center text-gray-400">
              <i class="ph-bold ph-archive text-3xl mb-1.5 block text-gray-300"></i>
              ${palletLoadState.status === 'loading' ? '불러오는 중...' : palletLoadState.status === 'error' ? `<span class="text-red-500 font-semibold">내역을 불러오지 못했습니다.</span><br><span class="text-xs break-all">${svEsc(palletLoadState.message)}</span><br><button type="button" onclick="showPalletView()" class="ios-btn-tap mt-2 px-4 py-2 bg-[#007AFF] text-white font-semibold rounded-xl text-xs">다시 시도</button>` : '등록된 파렛트 내역이 없습니다.'}
            </td>
          </tr>
        `;
        palletSelectAllCheckbox.checked = false;
        renderPaginationUI(1, 1);
        return;
      }

      currentSavedRecords.forEach(item => {
        const isChecked = selectedPalletIds.has(item.id);
        html += `
          <tr class="${isChecked ? 'selected-row' : ''} hover:bg-gray-50/70 transition-colors">
            <td>
              <input type="checkbox" value="${item.id}" ${isChecked ? 'checked' : ''} onchange="toggleSelectPallet('${item.id}', this.checked)" class="w-4 h-4 rounded text-blue-600 cursor-pointer accent-[#007AFF]">
            </td>
            <td class="font-medium text-gray-700 font-mono text-xs">${item.date}</td>
            <td>
              <span class="px-2 py-0.5 rounded-md text-xs font-bold ${item.type === '입고' ? 'bg-blue-50 text-blue-600' : item.type === '출고' ? 'bg-amber-50 text-amber-600' : 'bg-gray-100 text-gray-700'}">
                ${item.type}
              </span>
            </td>
            <td class="font-medium text-gray-900">${svEsc(item.location)}</td>
            <td class="font-mono font-medium">${svEsc(item.carNum)}</td>
            <td>${svEsc(item.ton) || '-'}</td>
            <td class="font-mono text-gray-600 text-xs">${item.arrivalTime || '-'}</td>
            <td class="font-semibold text-blue-700">${item.kppN11 || 0}</td>
            <td class="font-semibold text-blue-700">${item.kppN12 || 0}</td>
            <td class="font-semibold text-emerald-700">${item.aj11A || 0}</td>
            <td class="font-semibold text-emerald-700">${item.aj12A || 0}</td>
            <td class="font-medium text-gray-800">${svEsc(item.worker) || '-'}</td>
            <td class="text-left text-gray-500 max-w-[130px] truncate" title="${svEsc(item.note)}">${svEsc(item.note) || '-'}</td>
          </tr>
        `;
      });

      palletTableBody.innerHTML = html;
      palletSelectAllCheckbox.checked = palletRecords.length > 0 && selectedPalletIds.size === palletRecords.length;

      renderPaginationUI(currentPalletPage, totalPages);
    }

    function renderPaginationUI(currentPage, totalPages) {
      pagePrevBtn.disabled = currentPage <= 1;
      pageNextBtn.disabled = currentPage >= totalPages;

      let btnHtml = '';
      for (let i = 1; i <= totalPages; i++) {
        const isActive = i === currentPage;
        btnHtml += `
          <button type="button" onclick="goToPalletPage(${i})" class="ios-btn-tap w-7 h-7 rounded-lg text-xs font-semibold ${isActive ? 'bg-[#007AFF] text-white shadow-sm shadow-blue-500/30' : 'bg-transparent text-gray-600 hover:bg-gray-200'}">
            ${i}
          </button>
        `;
      }
      pageNumberButtons.innerHTML = btnHtml;
    }

    function goToPalletPage(page) {
      const totalPages = Math.ceil(palletRecords.length / ITEMS_PER_PAGE) || 1;
      if (page >= 1 && page <= totalPages) {
        currentPalletPage = page;
        renderPalletTable();
      }
    }

    function toggleSelectPallet(id, checked) {
      if (checked) {
        selectedPalletIds.add(id);
      } else {
        selectedPalletIds.delete(id);
      }
      renderPalletTable();
    }

    function toggleSelectAllPallets(checked) {
      if (checked) {
        selectedPalletIds = new Set(palletRecords.map(item => item.id));
      } else {
        selectedPalletIds.clear();
      }
      renderPalletTable();
    }

    function showPalletView() {
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      palletViewArea.classList.remove('hidden');
      headerPageTitle.textContent = '파렛트 입고현황';
      palletLoadState = { status: 'loading', message: '' };
      renderPalletTable();
      palletLoadAll().then(() => { if (!palletViewArea.classList.contains('hidden')) renderPalletTable(); });
    }

    function openPalletModal(mode = 'add', data = null) {
      palletCrudForm.reset();
      document.getElementById('palletRecordId').value = '';
      document.getElementById('p_date').value = kstToday();

      if (mode === 'edit' && data) {
        palletModalTitle.textContent = '파렛트 정보 수정';
        document.getElementById('palletRecordId').value = data.id;
        document.getElementById('p_date').value = data.date;
        document.getElementById('p_type').value = data.type;
        document.getElementById('p_location').value = data.location;
        document.getElementById('p_carNum').value = data.carNum;
        document.getElementById('p_ton').value = data.ton || '';
        document.getElementById('p_arrivalTime').value = data.arrivalTime || '';
        document.getElementById('p_kppN11').value = data.kppN11 || 0;
        document.getElementById('p_kppN12').value = data.kppN12 || 0;
        document.getElementById('p_aj11A').value = data.aj11A || 0;
        document.getElementById('p_aj12A').value = data.aj12A || 0;
        document.getElementById('p_worker').value = data.worker || '';
        document.getElementById('p_note').value = data.note || '';
      }

      palletFormModal.classList.remove('pointer-events-none', 'opacity-0');
      palletFormModal.classList.add('opacity-100');
      palletFormModalBox.classList.remove('scale-95');
      palletFormModalBox.classList.add('scale-100');
    }

    function closePalletModal() {
      palletFormModal.classList.remove('opacity-100');
      palletFormModal.classList.add('opacity-0', 'pointer-events-none');
      palletFormModalBox.classList.remove('scale-100');
      palletFormModalBox.classList.add('scale-95');
    }

    async function savePalletRecord() {
      const type = document.getElementById('p_type').value.trim();
      const worker = document.getElementById('p_worker').value.trim();

      if (!type || !worker) {
        showIosAutoToast('필수 입력값(구분, 작성인원)이 누락되어 있습니다.');
        return;
      }

      const id = document.getElementById('palletRecordId').value;
      const recordData = {
        id: id || incidentNewId(),
        date: document.getElementById('p_date').value,
        type: type,
        location: document.getElementById('p_location').value.trim() || '-',
        carNum: document.getElementById('p_carNum').value.trim() || '-',
        ton: document.getElementById('p_ton').value.trim() || '-',
        arrivalTime: document.getElementById('p_arrivalTime').value || '-',
        kppN11: parseInt(document.getElementById('p_kppN11').value || '0', 10),
        kppN12: parseInt(document.getElementById('p_kppN12').value || '0', 10),
        aj11A: parseInt(document.getElementById('p_aj11A').value || '0', 10),
        aj12A: parseInt(document.getElementById('p_aj12A').value || '0', 10),
        worker: worker,
        note: document.getElementById('p_note').value.trim() || '-'
      };

      showBusy('저장 중...');
      const res = await dbRun('저장', async () => {
        const row = palletRecToRow(recordData);
        const { error } = id ? await supabaseClient.from(PALLET_TABLE).update({ ...row, updated_at: new Date().toISOString() }).eq('id', id)
                             : await supabaseClient.from(PALLET_TABLE).insert(row);
        if (error) throw error;
      });
      hideBusy();
      if (!res.ok) return;
      palletSyncOnenone([recordData]);
      if (id) {
        const index = palletRecords.findIndex(r => r.id === id);
        if (index !== -1) palletRecords[index] = recordData;
        showModal('수정 완료', '파렛트 정보가 정상적으로 수정되었습니다.');
      } else {
        palletRecords.unshift(recordData);
        showModal('등록 완료', '신규 파렛트 정보가 등록되었습니다.');
      }

      closePalletModal();
      renderPalletTable();
    }

    function editSelectedPallet() {
      if (selectedPalletIds.size === 0) {
        showModal('수정 안내', '수정할 파렛트 내역을 목록에서 1개 선택해주세요.');
        return;
      }
      if (selectedPalletIds.size > 1) {
        showModal('수정 안내', '수정은 한 번에 1개의 항목만 가능합니다. 1개 항목만 선택해주세요.');
        return;
      }

      const selectedId = Array.from(selectedPalletIds)[0];
      const targetRecord = palletRecords.find(r => r.id === selectedId);
      if (targetRecord) {
        openPalletModal('edit', targetRecord);
      }
    }

    function deletePalletRecords() {
      if (selectedPalletIds.size === 0) {
        showModal('삭제 안내', '삭제할 파렛트 항목을 1개 이상 선택해주세요.');
        return;
      }

      const count = selectedPalletIds.size;
      showConfirmModal(async () => {
        const ids = [...selectedPalletIds];
        showBusy('삭제 중...');
        const res = await dbRun('삭제', async () => {
          const { error } = await supabaseClient.from(PALLET_TABLE).delete().in('id', ids);
          if (error) throw error;
        });
        hideBusy();
        if (!res.ok) return;
        palletRecords = palletRecords.filter(item => !selectedPalletIds.has(item.id));
        palletSyncOnenone([], ids);
        selectedPalletIds.clear();
        renderPalletTable();
        showModal('삭제 완료', `선택하신 ${count}건의 파렛트 내역이 삭제되었습니다.`);
      }, '삭제 확인', `선택된 <strong>${count}건</strong>의 파렛트 내역을 정말 삭제하시겠습니까?`);
    }

    // 8. 엑셀 다운로드 달력 시스템
    let calendarCurrentYear = new Date().getFullYear();
    let calendarCurrentMonth = new Date().getMonth() + 1;
    let selectedCalendarDateStr = null;

    const excelDownloadModal = document.getElementById('excelDownloadModal');
    const excelDownloadModalBox = document.getElementById('excelDownloadModalBox');
    const calendarMonthLabel = document.getElementById('calendarMonthLabel');
    const calendarGrid = document.getElementById('calendarGrid');
    const downloadSelectedDateBtn = document.getElementById('downloadSelectedDateBtn');
    const downloadSelectedDateLabel = document.getElementById('downloadSelectedDateLabel');

    function getUniqueDatesWithData() {
      const dates = new Set();
      palletRecords.forEach(r => {
        if (r.date) dates.add(r.date);
      });
      return dates;
    }

    function openExcelDownloadModal() {
      if (!excelDownloadModal) return;
      selectedCalendarDateStr = null;
      const now = new Date(); calendarCurrentYear = now.getFullYear(); calendarCurrentMonth = now.getMonth() + 1;   // 열 때마다 오늘 기준 월
      downloadSelectedDateBtn.disabled = true;
      downloadSelectedDateLabel.textContent = '선택 날짜 엑셀 다운로드';

      renderCalendarGrid();

      excelDownloadModal.classList.remove('pointer-events-none', 'opacity-0');
      excelDownloadModal.classList.add('opacity-100');
      excelDownloadModalBox.classList.remove('scale-95');
      excelDownloadModalBox.classList.add('scale-100');
    }

    function closeExcelDownloadModal() {
      if (!excelDownloadModal) return;
      excelDownloadModal.classList.remove('opacity-100');
      excelDownloadModal.classList.add('opacity-0', 'pointer-events-none');
      excelDownloadModalBox.classList.remove('scale-100');
      excelDownloadModalBox.classList.add('scale-95');
    }

    function changeCalendarMonth(offset) {
      calendarCurrentMonth += offset;
      if (calendarCurrentMonth > 12) {
        calendarCurrentMonth = 1;
        calendarCurrentYear++;
      } else if (calendarCurrentMonth < 1) {
        calendarCurrentMonth = 12;
        calendarCurrentYear--;
      }
      renderCalendarGrid();
    }

    function renderCalendarGrid() {
      if (!calendarMonthLabel || !calendarGrid) return;
      calendarMonthLabel.textContent = `${calendarCurrentYear}. ${calendarCurrentMonth < 10 ? '0' + calendarCurrentMonth : calendarCurrentMonth}`;

      const activeDates = getUniqueDatesWithData();
      const firstDay = new Date(calendarCurrentYear, calendarCurrentMonth - 1, 1).getDay();
      const daysInMonth = new Date(calendarCurrentYear, calendarCurrentMonth, 0).getDate();

      let gridHtml = '';
      for (let i = 0; i < firstDay; i++) {
        gridHtml += `<div class="w-9 h-9"></div>`;
      }

      for (let d = 1; d <= daysInMonth; d++) {
        const dStr = `${calendarCurrentYear}-${String(calendarCurrentMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const hasData = activeDates.has(dStr);
        const isSelected = selectedCalendarDateStr === dStr;

        gridHtml += `
          <button type="button" 
                  ${hasData ? `onclick="selectCalendarDate('${dStr}')"` : 'disabled'}
                  class="calendar-day-btn ${hasData ? 'has-data' : 'disabled'} ${isSelected ? 'active-selected' : ''}">
            ${d}
          </button>
        `;
      }

      calendarGrid.innerHTML = gridHtml;
    }

    function selectCalendarDate(dateStr) {
      selectedCalendarDateStr = dateStr;
      downloadSelectedDateBtn.disabled = false;
      downloadSelectedDateLabel.textContent = `${dateStr} 엑셀 다운로드`;
      renderCalendarGrid();
    }

    function cleanCarNumber(carNum) {
      if (!carNum) return '-';
      const nums = carNum.replace(/[^0-9]/g, '');
      if (nums.length >= 4) {
        return nums.slice(-4);
      }
      return carNum.trim() || '-';
    }

    function downloadSelectedDateExcel() {
      if (!selectedCalendarDateStr) return;
      const filtered = palletRecords.filter(r => r.date === selectedCalendarDateStr);
      if (filtered.length === 0) {
        showModal('다운로드 불가', '선택하신 일자에 저장된 데이터가 없습니다.');
        return;
      }
      generateExcelWorkbook(filtered, selectedCalendarDateStr.replace(/-/g, ''));
    }

    function downloadAllExcel() {
      if (palletRecords.length === 0) {
        showModal('다운로드 불가', '저장된 파렛트 데이터가 없습니다.');
        return;
      }
      const todayStr = kstToday().replace(/-/g, '');
      generateExcelWorkbook(palletRecords, todayStr);
    }

    function generateExcelWorkbook(records, dateTag) {
      const sheet1Rows = [];
      sheet1Rows.push([
        "구분", "일자", "파렛트 유형", "입출고수량", "상하차지", "도착시간", "차량번호", "차량톤수", "작성자", "비고"
      ]);

      const sheet1Temp = [];
      records.forEach(r => {
        const car4 = cleanCarNumber(r.carNum);
        const palletTypes = [
          { name: "N11", qty: r.kppN11 },
          { name: "N12", qty: r.kppN12 },
          { name: "11A", qty: r.aj11A },
          { name: "12A", qty: r.aj12A }
        ];

        let hasSpecific = false;
        palletTypes.forEach(p => {
          if (p.qty && p.qty > 0) {
            hasSpecific = true;
            sheet1Temp.push({
              type: r.type,
              date: r.date,
              pType: p.name,
              qty: p.qty,
              loc: r.location,
              time: r.arrivalTime || '',
              carNum: car4,
              ton: r.ton || '-',
              worker: r.worker,
              note: r.note || '-'
            });
          }
        });

        if (!hasSpecific) {
          sheet1Temp.push({
            type: r.type,
            date: r.date,
            pType: '-',
            qty: 0,
            loc: r.location,
            time: r.arrivalTime || '',
            carNum: car4,
            ton: r.ton || '-',
            worker: r.worker,
            note: r.note || '-'
          });
        }
      });

      sheet1Temp.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
      sheet1Temp.forEach(row => {
        sheet1Rows.push([
          row.type, row.date, row.pType, row.qty, row.loc, row.time, row.carNum, row.ton, row.worker, row.note
        ]);
      });

      const sheet2Rows = [];
      sheet2Rows.push([
        "상차지", "하차지", "소속", "차량번호", "톤수", "도착시간", "KPP 전표", "아주전표"
      ]);

      const sheet2Temp = records.map(r => {
        let origin = r.location || '-';
        if (origin.includes('천안')) {
          origin = '천안(원앤원)';
        }
        return {
          origin: origin,
          dest: '-',
          affil: '구간',
          carNum: cleanCarNumber(r.carNum),
          ton: r.ton || '-',
          time: r.arrivalTime || '',
          kppTotal: (parseInt(r.kppN11 || 0, 10) + parseInt(r.kppN12 || 0, 10)),
          ajTotal: (parseInt(r.aj11A || 0, 10) + parseInt(r.aj12A || 0, 10))
        };
      });

      sheet2Temp.sort((a, b) => {
        const isAChonan = a.origin.includes('천안');
        const isBChonan = b.origin.includes('천안');
        if (isAChonan && !isBChonan) return -1;
        if (!isAChonan && isBChonan) return 1;
        return (a.time || '99:99').localeCompare(b.time || '99:99');
      });

      sheet2Temp.forEach(row => {
        sheet2Rows.push([
          row.origin, row.dest, row.affil, row.carNum, row.ton, row.time, row.kppTotal, row.ajTotal
        ]);
      });

      const wb = XLSX.utils.book_new();
      const ws1 = XLSX.utils.aoa_to_sheet(sheet1Rows);
      const ws2 = XLSX.utils.aoa_to_sheet(sheet2Rows);

      ws1['!cols'] = [
        { wch: 11.38 }, { wch: 14.38 }, { wch: 14.38 }, { wch: 11.38 }, { wch: 14.38 },
        { wch: 14.38 }, { wch: 14.38 }, { wch: 11.38 }, { wch: 11.38 }, { wch: 29.38 }
      ];

      ws2['!cols'] = [
        { wch: 14.38 }, { wch: 14.38 }, { wch: 11.38 }, { wch: 14.38 },
        { wch: 11.38 }, { wch: 14.38 }, { wch: 14.38 }, { wch: 14.38 }
      ];

      XLSX.utils.book_append_sheet(wb, ws1, "파렛트 입고");
      XLSX.utils.book_append_sheet(wb, ws2, "간선현황 파일");

      const fileName = `파렛트_입출고현황_${dateTag}.xlsx`;
      XLSX.writeFile(wb, fileName);

      closeExcelDownloadModal();
      showModal('다운로드 완료', `'${fileName}' 파일이 정상 생성되어 다운로드되었습니다.`);
    }

