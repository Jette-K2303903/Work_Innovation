// 연락처 관리 (목록 · 수정 · 업로드) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // 11. 연락처 관리 시스템
    let currentContactTab = 'office';
    let contactSearchQuery = '';
    let selectedContactIds = new Set();
    let pendingNewContacts = [];
    let expandedDriverId = null;

    // 사무실/현장 연락처 = Supabase(contacts), 배송기사 = Supabase(dispatch_data) 최신 배송일 기준 (읽기 전용)
    let contactDatabase = { office: [], field: [], driver: [] };
    let contactLoadState = { status: 'idle', message: '' };
    let contactDriverDate = '';
    const CONTACT_TABLE = 'contacts';
    async function contactsLoadAll() {
      contactLoadState = { status: 'loading', message: '' };
      if (!supabaseClient) { contactDatabase = { office: [], field: [], driver: [] }; contactLoadState = { status: 'error', message: 'Supabase가 설정되지 않았습니다.' }; return false; }
      try {
        const { data, error } = await supabaseClient.from(CONTACT_TABLE).select('*').order('created_at', { ascending: false }).limit(2000);
        if (error) throw error;
        const toRec = r => ({ id: r.id, name: r.name, phone: r.phone, role: r.role || '-' });
        const office = (data || []).filter(r => r.category === 'office').map(toRec);
        const field = (data || []).filter(r => r.category === 'field').map(toRec);

        // 배송기사: dispatch_data 의 가장 최근 배송일 기준 (차량번호 / 운전자명 / 기사 전화번호)
        const latest = await supabaseClient.from('dispatch_data').select('delivery_date').order('delivery_date', { ascending: false }).limit(1);
        if (latest.error) throw latest.error;
        contactDriverDate = (latest.data && latest.data[0] && latest.data[0].delivery_date) || '';
        const rows = [];
        if (contactDriverDate) {
          for (let from = 0; from < 20000; from += 1000) {
            const { data: part, error: e2 } = await supabaseClient.from('dispatch_data')
              .select('vehicle_no,driver_name,driver_phone,business_code,business_name,center_name')
              .eq('delivery_date', contactDriverDate).not('driver_name', 'is', null).order('id').range(from, from + 999);
            if (e2) throw e2;
            rows.push(...(part || []));
            if (!part || part.length < 1000) break;
          }
        }
        const map = new Map();
        rows.forEach(r => {
          const name = (r.driver_name || '').trim();
          if (!name) return;
          const key = `${name}|${r.vehicle_no || ''}|${r.driver_phone || ''}`;
          if (!map.has(key)) map.set(key, { id: 'drv-' + (map.size + 1), name, phone: r.driver_phone || '-', carNum: r.vehicle_no || '-', stores: [] });
          map.get(key).stores.push({ name: r.business_name || r.business_code || '-', code: r.business_code || '', center: r.center_name || '' });
        });
        const driver = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
        await contactOrderLoad();
        contactDatabase = { office: contactOrderApply(office, 'office'), field: contactOrderApply(field, 'field'), driver };
        contactLoadState = { status: 'ok', message: '' };
        return true;
      } catch (e) {
        console.error('연락처 불러오기 오류:', e);
        contactDatabase = { office: [], field: [], driver: [] };
        contactLoadState = { status: 'error', message: dbErrorMessage(e) };
        return false;
      }
    }

    const contactSearchInput = document.getElementById('contactSearchInput');
    const contactSearchClearBtn = document.getElementById('contactSearchClearBtn');
    const contactSuggestBox = document.getElementById('contactSuggestBox');
    const contactTableBody = document.getElementById('contactTableBody');
    const contactTableHeaderRow = document.getElementById('contactTableHeaderRow');
    const contactCountBadge = document.getElementById('contactCountBadge');
    const contactToolbarBox = document.getElementById('contactToolbarBox');
    const contactActionButtonsGroup = document.getElementById('contactActionButtonsGroup');
    const contactUploadBtn = document.getElementById('contactUploadBtn');
    const tabOfficeContacts = document.getElementById('tabOfficeContacts');
    const tabFieldContacts = document.getElementById('tabFieldContacts');
    const tabDriverContacts = document.getElementById('tabDriverContacts');

    function hasContactEditPermission() {
      if (!isLoggedIn) return false;
      if (currentContactTab === 'driver') return false;      // 배송기사 연락처는 배차 데이터 기준 자동 표시 (읽기 전용)
      if (currentRole === 'office') return true;
      // 현장 : 설정 › 데이터 관리 › 메뉴 목록의 연락처 하위 폴더 수정 ON/OFF
      if (currentRole === 'field') return typeof navCan === 'function' ? navCan('menu-contacts:' + currentContactTab, 'edit') : currentContactTab === 'field';
      return false;
    }
    // 현장 · 로그인 전 : 표시 OFF 인 연락처 하위 폴더는 탭 · 검색에서 뺌
    function contactTabAllowed(t) {
      return typeof navCan === 'function' ? navCan('menu-contacts:' + t, 'view') : true;
    }

    function canContactUpload() {
      return isLoggedIn && currentRole === 'office' && currentContactTab !== 'driver';
    }

    function updateContactToolbarPermissions() {
      if (!contactToolbarBox) return;

      const canEdit = hasContactEditPermission();
      const canUpload = canContactUpload();

      if (!canEdit) {
        contactActionButtonsGroup.classList.add('hidden');
      } else {
        contactActionButtonsGroup.classList.remove('hidden');
      }

      if (contactUploadBtn) {
        if (canUpload) {
          contactUploadBtn.classList.remove('hidden');
          contactUploadBtn.classList.add('flex');
        } else {
          contactUploadBtn.classList.remove('flex');
          contactUploadBtn.classList.add('hidden');
        }
      }
    }

    function showContactsView() {
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      palletViewArea.classList.add('hidden');
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('uploadManageViewArea').classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      contactsViewArea.classList.remove('hidden');
      headerPageTitle.textContent = '연락처';
      if (typeof permApplyTabs === 'function') permApplyTabs();
      if (!contactTabAllowed(currentContactTab)) {
        const firstOk = ['office', 'field', 'driver'].find(contactTabAllowed);
        if (firstOk) switchContactTab(firstOk);
      }

      selectedContactIds.clear();
      pendingNewContacts = [];
      expandedDriverId = null;
      updateContactToolbarPermissions();
      contactLoadState = { status: 'loading', message: '' };
      renderContactsTable();
      contactsLoadAll().then(() => { if (!contactsViewArea.classList.contains('hidden')) renderContactsTable(); });
    }

    function switchContactTab(tabName) {
      if (!contactTabAllowed(tabName)) return;
      currentContactTab = tabName;
      selectedContactIds.clear();
      pendingNewContacts = [];
      expandedDriverId = null;

      tabOfficeContacts.classList.toggle('active', tabName === 'office');
      tabFieldContacts.classList.toggle('active', tabName === 'field');
      tabDriverContacts.classList.toggle('active', tabName === 'driver');

      updateContactToolbarPermissions();
      renderContactsTable();
    }

    function handleContactSearchInput(rawVal) {
      contactSearchQuery = (rawVal || '').trim();

      if (contactSearchQuery) {
        contactSearchClearBtn.classList.remove('hidden');
        contactSearchClearBtn.classList.add('flex');
      } else {
        contactSearchClearBtn.classList.remove('flex');
        contactSearchClearBtn.classList.add('hidden');
        contactSuggestBox.classList.add('hidden');
        renderContactsTable();
        return;
      }

      const q = contactSearchQuery.toLowerCase();
      const allResults = [];

      if (contactTabAllowed('office')) contactDatabase.office.forEach(c => {
        if (c.name.toLowerCase().includes(q) || c.phone.includes(q) || (c.role && c.role.toLowerCase().includes(q))) {
          allResults.push({ ...c, category: '사무실', tab: 'office' });
        }
      });

      if (contactTabAllowed('field')) contactDatabase.field.forEach(c => {
        if (c.name.toLowerCase().includes(q) || c.phone.includes(q) || (c.role && c.role.toLowerCase().includes(q))) {
          allResults.push({ ...c, category: '현장', tab: 'field' });
        }
      });

      if (contactTabAllowed('driver')) contactDatabase.driver.forEach(c => {
        const matchedStores = (c.stores || []).filter(s => s.name.toLowerCase().includes(q) || (s.code && s.code.toLowerCase().includes(q)));
        const isSelfMatch = c.name.toLowerCase().includes(q) || c.phone.includes(q) || (c.carNum && c.carNum.toLowerCase().includes(q));

        if (isSelfMatch || matchedStores.length > 0) {
          allResults.push({ 
            ...c, 
            category: '배송기사', 
            tab: 'driver',
            matchedStoreNames: matchedStores.map(s => s.name)
          });
        }
      });

      if (allResults.length > 0) {
        contactSuggestBox.innerHTML = allResults.map(item => {
          const highlightedName = item.name.replace(new RegExp(`(${contactSearchQuery})`, 'gi'), '<strong class="text-[#007AFF] font-bold">$1</strong>');
          const badgeClass = item.category === '사무실' ? 'bg-blue-50 text-blue-600' : (item.category === '현장' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600');
          
          let detailToken = item.category === '배송기사' ? (item.carNum || '-') : (item.role || '-');
          if (item.matchedStoreNames && item.matchedStoreNames.length > 0) {
            detailToken = `배송매장: ${item.matchedStoreNames.join(', ')}`;
          }

          return `
            <div class="px-4 py-2.5 hover:bg-blue-50 active:bg-blue-100 flex items-center justify-between cursor-pointer transition-colors" onclick="selectContactSearchResult('${item.tab}', '${item.id}')">
              <div class="flex items-center space-x-2.5 min-w-0">
                <span class="text-[12px] font-bold px-2 py-0.5 rounded-md flex-shrink-0 ${badgeClass}">${item.category}</span>
                <span class="text-[14px] font-medium text-gray-900 truncate">${highlightedName}</span>
                <span class="text-[12px] text-gray-400 font-mono flex-shrink-0">${item.phone}</span>
              </div>
              <span class="text-[12px] text-gray-500 truncate max-w-[140px] ml-2 text-right">${detailToken}</span>
            </div>
          `;
        }).join('');
        contactSuggestBox.classList.remove('hidden');
      } else {
        contactSuggestBox.innerHTML = `
          <div class="px-4 py-3 text-center text-xs text-gray-400">
            일치하는 연락처 정보가 없습니다.
          </div>
        `;
        contactSuggestBox.classList.remove('hidden');
      }

      renderContactsTable();
    }

    function selectContactSearchResult(tabName, contactId) {
      contactSuggestBox.classList.add('hidden');
      if (currentContactTab !== tabName) {
        switchContactTab(tabName);
      }
      setTimeout(() => {
        const rowEl = document.querySelector(`tr[data-contact-id="${contactId}"]`);
        if (rowEl) {
          rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          rowEl.classList.add('bg-blue-100/70');
          setTimeout(() => rowEl.classList.remove('bg-blue-100/70'), 1500);

          if (tabName === 'driver') {
            toggleDriverStores(contactId);
          }
        }
      }, 150);
    }

    function clearContactSearch() {
      contactSearchInput.value = '';
      contactSearchQuery = '';
      contactSearchClearBtn.classList.remove('flex');
      contactSearchClearBtn.classList.add('hidden');
      contactSuggestBox.classList.add('hidden');
      renderContactsTable();
      contactSearchInput.focus();
    }

    function toggleDriverStores(driverId) {
      if (expandedDriverId === driverId) {
        expandedDriverId = null;
      } else {
        expandedDriverId = driverId;
      }
      renderContactsTable();
    }

    function addNewInlineContactRow() {
      if (!hasContactEditPermission()) return;
      if (pendingNewContacts.length >= 10) {
        showIosAutoToast('최대 10명까지만 동시 추가할 수 있습니다.');
        return;
      }

      const newRow = {
        tempId: 'draft-cnt-' + Date.now() + Math.random().toString(36).substr(2, 5),
        name: '',
        phone: '',
        role: '',
        carNum: ''
      };

      pendingNewContacts.unshift(newRow);
      renderContactsTable();

      setTimeout(() => {
        const firstInput = document.querySelector(`tr[data-draft-contact="${newRow.tempId}"] input[data-field="name"]`);
        if (firstInput) firstInput.focus();
      }, 50);
    }

    function updateContactDraftField(tempId, field, value) {
      const target = pendingNewContacts.find(r => r.tempId === tempId);
      if (target) {
        target[field] = value;
      }
    }

    function removeContactDraftRow(tempId) {
      pendingNewContacts = pendingNewContacts.filter(r => r.tempId !== tempId);
      renderContactsTable();
    }

    async function saveAllContactData() {
      if (!hasContactEditPermission()) return;
      if (pendingNewContacts.length === 0) {
        showModal('저장 안내', '새로 작성 중인 연락처가 없습니다.');
        return;
      }

      const toSave = [];
      let hasRequiredError = false;

      pendingNewContacts.forEach(row => {
        const detailVal = currentContactTab === 'driver' ? (row.carNum || '') : (row.role || '');
        const isPartiallyFilled = row.name.trim() || row.phone.trim() || detailVal.trim();

        if (!isPartiallyFilled) return;

        if (!row.name.trim() || !row.phone.trim()) {
          hasRequiredError = true;
          const rowEl = document.querySelector(`tr[data-draft-contact="${row.tempId}"]`);
          if (rowEl) {
            const nameInput = rowEl.querySelector('input[data-field="name"]');
            const phoneInput = rowEl.querySelector('input[data-field="phone"]');
            if (nameInput && !row.name.trim()) nameInput.classList.add('req-error');
            if (phoneInput && !row.phone.trim()) phoneInput.classList.add('req-error');
          }
        } else {
          if (currentContactTab === 'driver') {
            toSave.push({
              id: 'cnt-drv-' + Date.now() + Math.random().toString(36).substr(2, 5),
              name: row.name.trim(),
              phone: row.phone.trim(),
              carNum: row.carNum.trim() || '-',
              stores: []
            });
          } else {
            toSave.push({
              id: row.origId || incidentNewId(),
              name: row.name.trim(),
              phone: row.phone.trim(),
              role: row.role.trim() || '-'
            });
          }
        }
      });

      if (hasRequiredError) {
        showIosAutoToast('필수 입력값(성명, 전화번호)이 누락되어 있습니다.');
        return;
      }

      if (toSave.length === 0) {
        pendingNewContacts = [];
        renderContactsTable();
        showIosAutoToast('빈 행이 자동 정리되었습니다.');
        return;
      }

      showBusy('저장 중...');
      const res = await dbRun('저장', async () => {
        const rows = toSave.map(c => ({ id: c.id, category: currentContactTab, name: c.name, phone: c.phone, role: c.role === '-' ? null : c.role, updated_at: new Date().toISOString() }));
        const { error } = await supabaseClient.from(CONTACT_TABLE).upsert(rows, { onConflict: 'id' });
        if (error) throw error;
      });
      hideBusy();
      if (!res.ok) return;
      const savedIds = new Set(toSave.map(c => c.id));
      contactDatabase[currentContactTab] = [...toSave, ...contactDatabase[currentContactTab].filter(c => !savedIds.has(c.id))];
      pendingNewContacts = [];
      renderContactsTable();
      showModal('저장 완료', `총 ${toSave.length}명의 연락처가 성공적으로 저장되었습니다.`);
    }

    function toggleSelectContact(id, checked) {
      if (checked) {
        selectedContactIds.add(id);
      } else {
        selectedContactIds.delete(id);
      }
      renderContactsTable();
    }

    function toggleSelectAllContacts(checked) {
      const list = getFilteredContactList();
      if (checked) {
        selectedContactIds = new Set(list.map(c => c.id));
      } else {
        selectedContactIds.clear();
      }
      renderContactsTable();
    }

    function editSelectedContact() {
      if (!hasContactEditPermission()) return;
      if (selectedContactIds.size === 0) {
        showModal('수정 안내', '수정할 연락처를 목록에서 1개 선택해주세요.');
        return;
      }
      if (selectedContactIds.size > 1) {
        showModal('수정 안내', '수정은 1명씩만 가능합니다.');
        return;
      }

      const id = Array.from(selectedContactIds)[0];
      const contact = contactDatabase[currentContactTab].find(c => c.id === id);
      if (!contact) return;

      selectedContactIds.clear();

      pendingNewContacts.unshift({
        origId: contact.id,
        tempId: 'edit-' + contact.id,
        name: contact.name,
        phone: contact.phone,
        role: contact.role === '-' ? '' : (contact.role || ''),
        carNum: contact.carNum === '-' ? '' : (contact.carNum || '')
      });

      renderContactsTable();
    }

    function deleteContactRecords() {
      if (!hasContactEditPermission()) return;
      if (selectedContactIds.size === 0) {
        showModal('삭제 안내', '삭제할 연락처를 1명 이상 선택해주세요.');
        return;
      }

      const count = selectedContactIds.size;
      showConfirmModal(async () => {
        const ids = [...selectedContactIds];
        showBusy('삭제 중...');
        const res = await dbRun('삭제', async () => {
          const { error } = await supabaseClient.from(CONTACT_TABLE).delete().in('id', ids);
          if (error) throw error;
        });
        hideBusy();
        if (!res.ok) return;
        contactDatabase[currentContactTab] = contactDatabase[currentContactTab].filter(c => !selectedContactIds.has(c.id));
        selectedContactIds.clear();
        renderContactsTable();
        showModal('삭제 완료', `${count}명의 연락처가 삭제되었습니다.`);
      }, '삭제 확인', `선택된 <strong>${count}명</strong>의 연락처를 삭제하시겠습니까?`);
    }

    function getFilteredContactList() {
      const editingIds = new Set(pendingNewContacts.map(d => d.origId).filter(Boolean));
      const currentList = (contactDatabase[currentContactTab] || []).filter(c => !editingIds.has(c.id));
      if (!contactSearchQuery) return currentList;

      const q = contactSearchQuery.toLowerCase();
      return currentList.filter(c => {
        const storeMatch = currentContactTab === 'driver' && (c.stores || []).some(s => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q));
        return (c.name && c.name.toLowerCase().includes(q)) ||
               (c.phone && c.phone.toLowerCase().includes(q)) ||
               (c.role && c.role.toLowerCase().includes(q)) ||
               (c.carNum && c.carNum.toLowerCase().includes(q)) ||
               storeMatch;
      });
    }

    function renderContactsTable() {
      const filtered = getFilteredContactList();
      contactCountBadge.textContent = `총 ${filtered.length}명`;
      const canEdit = hasContactEditPermission();
      const isDriverTab = currentContactTab === 'driver';
      const canDrag = canEdit && !isDriverTab && !contactSearchQuery && pendingNewContacts.length === 0;   // 끌어서 순서 바꾸기 (검색 · 작성 중에는 끔)

      let headerHtml = '';
      if (canEdit) {
        headerHtml += `
          <th class="${canDrag ? 'w-20 whitespace-nowrap' : 'w-10'}">${canDrag ? '<span class="text-[11px] font-bold text-[#007AFF] mr-1.5 align-middle">순서</span>' : ''}
            <input type="checkbox" id="contactSelectAllCheckbox" onchange="toggleSelectAllContacts(this.checked)" class="w-4 h-4 rounded text-blue-600 cursor-pointer accent-[#007AFF]">
          </th>
        `;
      }
      headerHtml += `
        <th class="text-center font-bold">성명*</th>
        <th class="text-center font-bold">${isDriverTab ? '연락처*' : '전화번호*'}</th>
        <th class="text-center font-bold">${isDriverTab ? '차량번호' : '직책'}</th>
      `;
      if (isDriverTab) {
        headerHtml += `<th class="w-12 text-center text-xs font-semibold text-gray-400">매장</th>`;
      }
      contactTableHeaderRow.innerHTML = headerHtml;

      let html = '';

      if (isDriverTab && contactLoadState.status === 'ok' && contactDriverDate) {
        html += `<tr><td colspan="4" class="py-2 text-center text-[12px] font-semibold text-[#007AFF] bg-blue-50/60">배차 데이터(${svEsc(contactDriverDate)} 배송일 기준)에서 자동 표시됩니다 · 수정/삭제는 배차 업로드로 반영하세요</td></tr>`;
      }

      if (canEdit && pendingNewContacts.length > 0) {
        pendingNewContacts.forEach(draft => {
          html += `
            <tr data-draft-contact="${draft.tempId}" class="new-inline-row border-b border-blue-100/60">
              <td class="w-10 text-center">
                <button type="button" onclick="removeContactDraftRow('${draft.tempId}')" title="작성 취소" class="ios-btn-tap w-5 h-5 rounded-full bg-red-100 text-red-500 hover:bg-red-200 inline-flex items-center justify-center text-xs">
                  <i class="ph-bold ph-minus"></i>
                </button>
              </td>
              <td>
                <input type="text" data-field="name" placeholder="성명*" value="${draft.name}" oninput="this.classList.remove('req-error'); updateContactDraftField('${draft.tempId}', 'name', this.value)" class="inline-cell-input w-[100px] font-bold text-gray-900">
              </td>
              <td>
                <input type="text" data-field="phone" placeholder="전화번호*" value="${draft.phone}" oninput="this.classList.remove('req-error'); updateContactDraftField('${draft.tempId}', 'phone', this.value)" class="inline-cell-input w-[130px] font-mono font-medium text-blue-600">
              </td>
              <td>
                <input type="text" placeholder="${isDriverTab ? '차량번호' : '직책'}" value="${isDriverTab ? draft.carNum : draft.role}" oninput="updateContactDraftField('${draft.tempId}', '${isDriverTab ? 'carNum' : 'role'}', this.value)" class="inline-cell-input w-[120px]">
              </td>
              ${isDriverTab ? '<td>-</td>' : ''}
            </tr>
          `;
        });
      }

      if (filtered.length === 0 && pendingNewContacts.length === 0) {
        const colSpan = (canEdit ? 1 : 0) + (isDriverTab ? 4 : 3);
        html += `
          <tr>
            <td colspan="${colSpan}" class="py-12 text-center text-gray-400">
              <i class="ph-bold ph-address-book text-3xl mb-1.5 block text-gray-300"></i>
              ${contactLoadState.status === 'loading' ? '불러오는 중...' : contactLoadState.status === 'error' ? `<span class="text-red-500 font-semibold">연락처를 불러오지 못했습니다.</span><br><span class="text-xs break-all">${svEsc(contactLoadState.message)}</span><br><button type="button" onclick="showContactsView()" class="ios-btn-tap mt-2 px-4 py-2 bg-[#007AFF] text-white font-semibold rounded-xl text-xs">다시 시도</button>` : (isDriverTab ? '배차 데이터가 없습니다. 업로드 관리에서 배차 데이터를 먼저 업로드해주세요.' : '등록된 연락처가 없습니다.')}
            </td>
          </tr>
        `;
        contactTableBody.innerHTML = html;
        return;
      }

      filtered.forEach(item => {
        const isChecked = selectedContactIds.has(item.id);
        const isExpanded = isDriverTab && expandedDriverId === item.id;
        const stores = item.stores || [];

        html += `
          <tr data-contact-id="${item.id}" class="${isChecked ? 'selected-row' : ''} ${isDriverTab ? 'cursor-pointer hover:bg-blue-50/40' : 'hover:bg-gray-50/70'} transition-all" ${isDriverTab ? `onclick="toggleDriverStores('${item.id}')"` : ''}>
            ${canEdit ? `
              <td class="${canDrag ? 'w-20 whitespace-nowrap' : 'w-10'} text-center" onclick="event.stopPropagation()">
                ${canDrag ? `<span data-ct-drag="${item.id}" title="잡고 위아래로 끌면 순서가 바뀌어요" aria-label="순서 바꾸기 손잡이" class="ct-drag inline-flex items-center justify-center w-7 h-7 mr-1.5 align-middle rounded-lg bg-blue-50 border border-blue-200 text-[#007AFF] hover:bg-[#007AFF] hover:text-white active:bg-[#007AFF] active:text-white cursor-grab active:cursor-grabbing shadow-sm transition-colors" style="touch-action:none"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style="pointer-events:none"><rect x="2" y="3" width="12" height="2.2" rx="1.1" fill="currentColor"/><rect x="2" y="6.9" width="12" height="2.2" rx="1.1" fill="currentColor"/><rect x="2" y="10.8" width="12" height="2.2" rx="1.1" fill="currentColor"/></svg></span>` : ''}
                <input type="checkbox" value="${item.id}" ${isChecked ? 'checked' : ''} onchange="toggleSelectContact('${item.id}', this.checked)" class="w-4 h-4 rounded text-blue-600 cursor-pointer accent-[#007AFF]">
              </td>
            ` : ''}
            <td class="font-bold text-gray-900 text-center">
              <div class="inline-flex items-center space-x-1">
                <span>${svEsc(item.name)}</span>
                ${isDriverTab ? `<i class="ph-bold ph-caret-down text-xs text-gray-400 transform transition-transform ${isExpanded ? 'rotate-180 text-[#007AFF]' : ''}"></i>` : ''}
              </div>
            </td>
            <td class="text-center" onclick="event.stopPropagation()">
              <a href="tel:${svEsc(item.phone)}" class="inline-flex items-center space-x-1 font-mono font-semibold text-[#007AFF] hover:underline bg-blue-50/70 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors">
                <i class="ph-bold ph-phone-call text-xs"></i>
                <span>${svEsc(item.phone)}</span>
              </a>
            </td>
            <td class="text-center font-medium text-gray-700">
              ${isDriverTab ? `<span class="font-mono bg-gray-100 px-2 py-0.5 rounded-md text-xs font-semibold text-gray-800">${svEsc(item.carNum) || '-'}</span>` : (svEsc(item.role) || '-')}
            </td>
            ${isDriverTab ? `
              <td class="text-center text-xs text-gray-500 font-semibold">
                <span class="inline-flex items-center px-1.5 py-0.5 rounded-full ${stores.length > 0 ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-100 text-gray-400'}">
                  ${stores.length}곳
                </span>
              </td>
            ` : ''}
          </tr>
        `;

        if (isDriverTab) {
          const colSpan = (canEdit ? 1 : 0) + 4;
          html += `
            <tr class="driver-subrow ${isExpanded ? 'expanded' : ''}">
              <td colspan="${colSpan}" class="p-0 border-b border-gray-200">
                <div class="px-4 py-3 bg-gradient-to-b from-blue-50/60 to-gray-50/90 border-l-4 border-[#007AFF]">
                  <div class="flex items-center justify-between mb-2">
                    <span class="text-xs font-bold text-gray-800 flex items-center space-x-1.5">
                      <i class="ph-bold ph-storefront text-[#007AFF]"></i>
                      <span><strong>${svEsc(item.name)}</strong> 담당 배송 매장 목록 (${stores.length}곳)</span>
                    </span>
                    <span class="text-[12px] text-gray-400 font-medium">다시 누르면 닫힙니다</span>
                  </div>
                  ${stores.length > 0 ? `
                    <div class="grid grid-cols-1 gap-1.5">
                      ${stores.map(s => `
                        <div class="bg-white px-3.5 py-2.5 rounded-xl border border-gray-200/80 shadow-sm flex items-center space-x-2">
                          <i class="ph-bold ph-storefront text-[#007AFF] text-sm flex-shrink-0"></i>
                          <span class="font-bold text-[13px] text-gray-900 truncate">${svEsc(s.name)}</span>
                        </div>
                      `).join('')}
                    </div>
                  ` : `
                    <p class="text-xs text-gray-400 py-1">배정된 배송 매장이 없습니다.</p>
                  `}
                </div>
              </td>
            </tr>
          `;
        }
      });

      contactTableBody.innerHTML = html;

      const chkAll = document.getElementById('contactSelectAllCheckbox');
      if (chkAll) {
        chkAll.checked = filtered.length > 0 && selectedContactIds.size === filtered.length;
      }
    }

    // ===== 끌어서 순서 바꾸기 (사무실 · 현장 연락처) : 11/10 사이트 교체 때 빠졌던 기능 되살림 =====
    //  · 순서는 설정 표(app_settings 'contact_order')에 { office: [id...], field: [id...] } 로 저장 (연락처 표는 그대로)
    //  · 순서에 없는 새 연락처는 맨 위(지금처럼 최근 추가 순)
    const CONTACT_ORDER_KEY = 'contact_order';
    let contactOrder = { office: [], field: [] };
    const contactSettingsTable = () => (typeof SETTINGS_TABLE !== 'undefined' ? SETTINGS_TABLE : 'app_settings');
    async function contactOrderLoad() {
      try {
        const { data } = await supabaseClient.from(contactSettingsTable()).select('value').eq('key', CONTACT_ORDER_KEY).maybeSingle();
        const v = data && data.value;
        contactOrder = { office: Array.isArray(v && v.office) ? v.office : [], field: Array.isArray(v && v.field) ? v.field : [] };
      } catch (e) { /* 순서를 못 읽으면 최근 추가 순 */ }
    }
    function contactOrderApply(list, tab) {
      const pos = new Map((contactOrder[tab] || []).map((id, i) => [id, i]));
      const fresh = list.filter(c => !pos.has(c.id));
      const known = list.filter(c => pos.has(c.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id));
      return [...fresh, ...known];
    }
    async function contactOrderSave(tab, ids) {
      const tbl = contactSettingsTable();
      try {
        let cur = {};
        try { const { data } = await supabaseClient.from(tbl).select('value').eq('key', CONTACT_ORDER_KEY).maybeSingle(); if (data && data.value && typeof data.value === 'object') cur = data.value; } catch (e) {}
        const value = { office: Array.isArray(cur.office) ? cur.office : [], field: Array.isArray(cur.field) ? cur.field : [], [tab]: ids };
        const { error } = await supabaseClient.from(tbl).upsert({ key: CONTACT_ORDER_KEY, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        if (error) throw error;
        contactOrder = value;
        showToastNotification('순서 저장', '연락처 순서를 바꿨어요.', 'success');
      } catch (e) {
        console.error('연락처 순서 저장 오류:', e);
        showToastNotification('순서 저장 실패', dbErrorMessage(e), 'warning');
        await contactsLoadAll(); renderContactsTable();
      }
    }
    let ctDrag = null;
    if (contactTableBody) {
      contactTableBody.addEventListener('pointerdown', (e) => {
        const h = e.target.closest('[data-ct-drag]'); if (!h || !hasContactEditPermission() || currentContactTab === 'driver') return;
        const row = h.closest('tr[data-contact-id]'); if (!row) return;
        e.preventDefault();
        try { h.setPointerCapture(e.pointerId); } catch (er) {}
        const before = [...contactTableBody.querySelectorAll('tr[data-contact-id]')].map(r => r.dataset.contactId);
        ctDrag = { row, handle: h, before, tab: currentContactTab };
        row.classList.add('bg-blue-50', 'shadow-lg'); row.style.opacity = '0.85';
      });
      contactTableBody.addEventListener('pointermove', (e) => {
        if (!ctDrag) return;
        e.preventDefault();
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const over = el && el.closest ? el.closest('tr[data-contact-id]') : null;
        if (!over || over === ctDrag.row || over.parentNode !== contactTableBody) return;
        const r = over.getBoundingClientRect();
        contactTableBody.insertBefore(ctDrag.row, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
      });
      const end = () => {
        if (!ctDrag) return;
        const d = ctDrag; ctDrag = null;
        d.row.classList.remove('bg-blue-50', 'shadow-lg'); d.row.style.opacity = '';
        const ids = [...contactTableBody.querySelectorAll('tr[data-contact-id]')].map(r => r.dataset.contactId);
        if (ids.join('|') === d.before.join('|') || d.tab !== currentContactTab) return;
        const byId = new Map((contactDatabase[d.tab] || []).map(c => [c.id, c]));
        contactDatabase[d.tab] = [...ids.map(id => byId.get(id)).filter(Boolean), ...(contactDatabase[d.tab] || []).filter(c => !ids.includes(c.id))];
        contactOrderSave(d.tab, contactDatabase[d.tab].map(c => c.id));
      };
      contactTableBody.addEventListener('pointerup', end);
      contactTableBody.addEventListener('pointercancel', end);
    }

    const contactUploadModal = document.getElementById('contactUploadModal');
    const contactUploadModalBox = document.getElementById('contactUploadModalBox');
    const contactUploadTextarea = document.getElementById('contactUploadTextarea');
    const contactUploadStats = document.getElementById('contactUploadStats');
    const contactUploadModalTitle = document.getElementById('contactUploadModalTitle');
    const contactUploadGuideText = document.getElementById('contactUploadGuideText');

    function openContactUploadModal() {
      if (!canContactUpload()) return;
      if (!contactUploadModal) return;

      const tabTitle = currentContactTab === 'office' ? '사무실 연락처' : (currentContactTab === 'field' ? '현장 연락처' : '배송기사 연락처');
      contactUploadModalTitle.textContent = `${tabTitle} 텍스트 업로드`;
      
      if (currentContactTab === 'driver') {
        contactUploadGuideText.textContent = '입력 규격: 기사성명 [탭/쉼표] 연락처 [탭/쉼표] 차량번호 (줄바꿈 구분)';
        contactUploadTextarea.placeholder = '예시:\n강기사\t010-1111-2222\t88가 1234\n조기사\t010-3333-4444\t99나 5678';
      } else {
        contactUploadGuideText.textContent = '입력 규격: 성명 [탭/쉼표] 전화번호 [탭/쉼표] 직책 (줄바꿈 구분)';
        contactUploadTextarea.placeholder = '예시:\n김철수\t010-1234-5678\t팀장\n이영희\t010-9876-5432\t과장';
      }

      contactUploadTextarea.value = '';
      contactUploadStats.textContent = '0행 (0자)';

      contactUploadModal.classList.remove('pointer-events-none', 'opacity-0');
      contactUploadModal.classList.add('opacity-100');
      contactUploadModalBox.classList.remove('scale-95');
      contactUploadModalBox.classList.add('scale-100');
      setTimeout(() => contactUploadTextarea.focus(), 250);
    }

    function closeContactUploadModal() {
      if (!contactUploadModal) return;
      contactUploadModal.classList.remove('opacity-100');
      contactUploadModal.classList.add('opacity-0', 'pointer-events-none');
      contactUploadModalBox.classList.remove('scale-100');
      contactUploadModalBox.classList.add('scale-95');
    }

    if (contactUploadTextarea) {
      contactUploadTextarea.addEventListener('input', () => {
        const text = contactUploadTextarea.value;
        if (!text.trim()) {
          contactUploadStats.textContent = '0행 (0자)';
          return;
        }
        const lines = text.split(/\r\n|\r|\n/).filter(line => line.trim().length > 0);
        contactUploadStats.textContent = `${lines.length.toLocaleString()}행 (${text.length.toLocaleString()}자)`;
      });
    }

    async function startContactUploadProcess() {
      const rawText = contactUploadTextarea.value.trim();
      if (!rawText) {
        showModal('입력 확인', '업로드할 연락처 텍스트 데이터를 붙여넣어 주세요.');
        return;
      }

      const lines = rawText.split(/\r\n|\r|\n/).filter(line => line.trim().length > 0);
      const parsedContacts = [];

      lines.forEach((line, idx) => {
        const tokens = line.includes('\t') ? line.split('\t') : line.split(',');
        const name = (tokens[0] || '').trim();
        const phone = (tokens[1] || '').trim();
        const third = (tokens[2] || '').trim();

        if (name && phone) {
          if (currentContactTab === 'driver') {
            parsedContacts.push({
              id: 'cnt-drv-' + Date.now() + Math.random().toString(36).substr(2, 5) + '-' + idx,
              name: name,
              phone: phone,
              carNum: third || '-',
              stores: []
            });
          } else {
            parsedContacts.push({
              id: incidentNewId(),
              name: name,
              phone: phone,
              role: third || '-'
            });
          }
        }
      });

      if (parsedContacts.length === 0) {
        showModal('업로드 실패', '유효한 성명과 전화번호가 포함된 데이터가 없습니다.');
        return;
      }

      showBusy('업로드 중...');
      const res = await dbRun('업로드', async () => {
        const rows = parsedContacts.map(c => ({ id: c.id, category: currentContactTab, name: c.name, phone: c.phone, role: c.role === '-' ? null : c.role }));
        const { error } = await supabaseClient.from(CONTACT_TABLE).insert(rows);
        if (error) throw error;
      });
      hideBusy();
      if (!res.ok) return;
      contactDatabase[currentContactTab] = [...parsedContacts, ...contactDatabase[currentContactTab]];
      closeContactUploadModal();
      renderContactsTable();
      showModal('업로드 완료', `총 ${parsedContacts.length}명의 연락처가 성공적으로 등록되었습니다.`);
    }

