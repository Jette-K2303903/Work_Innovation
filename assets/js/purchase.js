// 비용관리 > 비용 정산 목록 > 물품 구매 관리 (물품 · 구매처 · 구매 기록 · 정산 연결)
//  표 : purchase_vendors (구매처) · purchase_items (물품) · purchase_orders (구매 기록, 줄은 lines 에 여러 개)
//  사진 : purchase-items 저장소 (원본 1600px + 작은 사진 360px, 특이사항 사진과 같은 방식)
//  최근 단가 · 지난번 대비 차이 · 최근 구매일은 구매 기록에서 계산 (기록이 없으면 물품에 적은 단가)
    const PM_VENDOR_TABLE = 'purchase_vendors';
    const PM_ITEM_TABLE = 'purchase_items';
    const PM_ORDER_TABLE = 'purchase_orders';
    const PM_BUCKET = 'purchase-items';
    const PM_MAX_PHOTOS = 5;
    const PM_METHOD = { shop: ['쇼핑몰', 'text-gray-600 bg-gray-100'], mro: ['MRO 계약', 'text-[#007AFF] bg-blue-50'], mail: ['메일 발주', 'text-orange-700 bg-orange-50'] };
    const PM_SHOP_NAMES = { 'coupang.com': '쿠팡', 'smartstore.naver.com': '네이버 스마트스토어', 'brand.naver.com': '네이버 브랜드스토어', 'shopping.naver.com': '네이버쇼핑', '11st.co.kr': '11번가', 'gmarket.co.kr': 'G마켓', 'auction.co.kr': '옥션', 'ssg.com': 'SSG닷컴', 'lotteon.com': '롯데ON', 'kurly.com': '컬리', 'wemakeprice.com': '위메프', 'tmon.co.kr': '티몬', 'interpark.com': '인터파크', 'danawa.com': '다나와', 'ohou.se': '오늘의집', 'aliexpress.com': '알리익스프레스', 'temu.com': '테무', 'office-depot.co.kr': '오피스디포', 'alpha.co.kr': '알파' };
    const PM_WEEK = ['일', '월', '화', '수', '목', '금', '토'];
    const pmS = { loaded: false, error: '', vendors: [], items: [], orders: [], buyers: [], stats: new Map(), tab: 'items', filter: 'all', q: '', period: 'this' };

    const pmEl = (id) => document.getElementById(id);
    const pmEsc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const pmFmt = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
    const pmNum = (v) => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
    const pmToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const pmMe = () => { try { return (typeof isState !== 'undefined' && isState.me) || ''; } catch (e) { return ''; } };
    const pmDay = (d) => { const [y, m, dd] = String(d || '').split('-').map(Number); if (!y) return ''; return `${String(y).slice(2)}.${String(m).padStart(2, '0')}.${String(dd).padStart(2, '0')} (${PM_WEEK[new Date(y, m - 1, dd).getDay()]})`; };
    const pmShort = (d) => String(d || '').slice(2).replace(/-/g, '.');
    const pmSafeUrl = (u) => /^https?:\/\/[^\s"'<>]+$/i.test(String(u || '').trim()) ? String(u).trim() : '';
    const pmVendor = (id) => pmS.vendors.find(v => v.id === id) || null;
    const pmItem = (id) => pmS.items.find(i => i.id === id) || null;
    function pmHost(u) { try { return new URL(u).hostname.toLowerCase().replace(/^(www|m)\./, ''); } catch (e) { return ''; } }
    function pmDomainOf(v) { const s = String(v || '').trim().toLowerCase(); if (!s) return ''; return (pmHost(/^https?:\/\//.test(s) ? s : 'https://' + s) || s).replace(/\/.*$/, ''); }
    function pmVendorByUrl(u) { const h = pmHost(u); if (!h) return null; return pmS.vendors.find(v => v.domain && (h === v.domain || h.endsWith('.' + v.domain))) || null; }
    function pmShopFromUrl(u) {
      const h = pmHost(u); if (!h) return '';
      const reg = pmVendorByUrl(u); if (reg) return reg.name;
      const k = Object.keys(PM_SHOP_NAMES).find(d => h === d || h.endsWith('.' + d)); return k ? PM_SHOP_NAMES[k] : h;
    }
    const pmItemVendorName = (it) => { const v = pmVendor(it.vendorId); return v ? v.name : (pmShopFromUrl(it.link) || '구매처 없음'); };

    // ---------- 불러오기 ----------
    const pmVendorRow = (r) => ({ id: r.id, name: r.name || '', method: r.method || 'shop', domain: r.domain || '', note: r.note || '', mail: r.mail && typeof r.mail === 'object' ? r.mail : {}, sort: r.sort_order || 0 });
    const pmItemRow = (r) => ({ id: r.id, name: r.name || '', spec: r.spec || '', unit: r.unit || '', method: r.method || 'shop', vendorId: r.vendor_id || null, link: r.link || '', price: Number(r.price) || 0,
      qty: r.order_qty == null ? null : Number(r.order_qty), account: r.account_name || '', memo: r.memo || '', createdAt: r.created_at || '',
      photos: (Array.isArray(r.photos) ? r.photos : []).map(ph => ({ id: ph.path, path: ph.path, thumbPath: ph.thumb_path, dataUrl: ph.url, thumb: ph.thumb_url || ph.url, name: ph.name || '' })) });
    const pmOrderRow = (r) => ({ id: r.id, date: r.buy_date, vendorId: r.vendor_id || null, vendorName: r.vendor_name || '', method: r.method || 'shop', buyer: r.buyer || '', link: r.link || '',
      lines: (Array.isArray(r.lines) ? r.lines : []).map(l => ({ itemId: l.item_id || null, name: l.name || '', spec: l.spec || '', unit: l.unit || '', qty: Number(l.qty) || 0, price: Number(l.price) || 0 })),
      total: Number(r.total) || 0, receiptId: r.receipt_id || null, memo: r.memo || '', createdAt: r.created_at || '' });
    function pmIndex() {
      const st = new Map();
      const sorted = pmS.orders.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
      sorted.forEach(o => o.lines.forEach(l => { if (!l.itemId) return; if (!st.has(l.itemId)) st.set(l.itemId, []); st.get(l.itemId).push({ o, l }); }));
      pmS.stats = st;
      pmS.orders = sorted;
    }
    function pmItemStat(it) {
      const h = pmS.stats.get(it.id) || [];
      if (!h.length) return { price: it.price, prev: 0, last: '', hist: h };
      return { price: h[0].l.price, prev: h[1] ? h[1].l.price : 0, last: h[0].o.date, hist: h };
    }
    async function pmLoadAll() {
      if (!supabaseClient) { pmS.error = 'Supabase가 설정되지 않았습니다.'; return false; }
      try {
        const [v, i, o] = await Promise.all([
          supabaseClient.from(PM_VENDOR_TABLE).select('*').order('sort_order').order('created_at'),
          supabaseClient.from(PM_ITEM_TABLE).select('*').is('deleted_at', null).order('created_at').limit(2000),
          supabaseClient.from(PM_ORDER_TABLE).select('*').order('buy_date', { ascending: false }).order('created_at', { ascending: false }).limit(3000)]);
        if (v.error) throw v.error; if (i.error) throw i.error; if (o.error) throw o.error;
        pmS.vendors = (v.data || []).map(pmVendorRow); pmS.items = (i.data || []).map(pmItemRow); pmS.orders = (o.data || []).map(pmOrderRow);
        pmIndex(); pmS.loaded = true; pmS.error = '';
        return true;
      } catch (e) {
        console.error('물품 구매 관리 불러오기 오류:', e);
        pmS.error = dbErrorMessage(e);
        return false;
      }
    }
    async function pmLoadBuyers() {
      try {
        const { data } = await supabaseClient.from('contacts').select('name,category').eq('category', 'office').limit(500);
        const seen = new Set(); pmS.buyers = (data || []).map(r => (r.name || '').trim()).filter(n => n && !seen.has(n) && seen.add(n));
      } catch (e) { /* 구매자 목록이 없어도 직접 고를 수 있게 둠 */ }
    }

    // ---------- 창 열고 닫기 (사이트의 다른 창과 같은 방식) ----------
    function pmOpenM(id) { const m = pmEl(id), b = pmEl(id + 'Box'); if (!m) return; m.classList.remove('pointer-events-none', 'opacity-0'); m.classList.add('opacity-100'); if (b) { b.classList.remove('scale-95'); b.classList.add('scale-100'); } }
    function pmCloseM(id) {
      const m = pmEl(id), b = pmEl(id + 'Box'); if (!m) return; m.classList.remove('opacity-100'); m.classList.add('opacity-0', 'pointer-events-none'); if (b) { b.classList.add('scale-95'); b.classList.remove('scale-100'); }
      if (id === 'pmModal') pmRaiseAlerts(false);
    }
    const pmIsOpen = (id) => { const m = pmEl(id); return !!m && m.classList.contains('opacity-100'); };
    // 이 창이 열려 있는 동안 확인 · 알림 창이 물품 창보다 위에 보이게
    function pmRaiseAlerts(on) { ['iosConfirmModal', 'iosAutoToast', 'iosModal'].forEach(id => { const el = pmEl(id); if (el) el.style.zIndex = on ? '85' : ''; }); }
    document.addEventListener('click', (e) => { const c = e.target.closest && e.target.closest('[data-pm-close]'); if (c) pmCloseM(c.dataset.pmClose); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const pv = pmEl('photoViewerModal'); if (pv && pv.classList.contains('opacity-100')) return;
      if (pmIsOpen('iosConfirmModal')) return;
      for (const id of ['pmTplModal', 'pmVendorModal', 'pmMailModal', 'pmBuyModal', 'pmItemModal', 'pmModal']) if (pmIsOpen(id)) { pmCloseM(id); return; }
    });

    async function openPurchaseModal(tab) {
      pmRaiseAlerts(true);
      pmSetTab(tab || pmS.tab);
      pmOpenM('pmModal');
      if (!pmS.buyers.length && supabaseClient) pmLoadBuyers();
      const ok = await pmLoadAll();
      if (!ok) showToastNotification('물품 구매 관리', pmS.error || '불러오지 못했어요.', 'warning');
      pmRender();
    }
    function pmSetTab(t) {
      pmS.tab = t;
      document.querySelectorAll('#pmTabs [data-pmtab]').forEach(b => b.classList.toggle('active', b.dataset.pmtab === t));
      [['items', 'pmPaneItems'], ['history', 'pmPaneHistory'], ['vendors', 'pmPaneVendors']].forEach(([k, id]) => { const el = pmEl(id); el.classList.toggle('hidden', k !== t); el.classList.toggle('flex', k === t); });
      pmRender();
    }
    function pmRender() {
      if (pmEl('pmTabItemsN')) pmEl('pmTabItemsN').textContent = pmS.items.length;
      if (pmS.tab === 'items') pmRenderItems(); else if (pmS.tab === 'history') pmRenderHistory(); else pmRenderVendors();
      if (typeof costRenderList === 'function' && pmEl('costListPane') && !pmEl('costListPane').classList.contains('hidden')) costRenderList();
    }
    const pmEmpty = (t, sub) => `<div class="p-10 text-center text-gray-400"><i class="ph-bold ph-folder-open text-4xl mb-2 text-gray-300 block"></i><span class="text-sm font-semibold">${t}</span>${sub ? `<p class="text-xs mt-1">${sub}</p>` : ''}</div>`;

    // ---------- 물품 목록 ----------
    function pmLinkChip(it) {
      const v = pmVendor(it.vendorId), url = pmSafeUrl(it.link), name = pmItemVendorName(it);
      if (it.method === 'mail') return v ? `<button type="button" data-pm-mail="${v.id}" data-pm-mail-item="${it.id}" class="inline-flex items-center gap-1 text-[12px] font-semibold text-orange-700 min-w-0 hover:underline" title="메일 발주"><i class="ph-bold ph-envelope-simple text-[13px] flex-shrink-0"></i><span class="truncate">${pmEsc(name)}</span></button>` : `<span class="inline-flex items-center gap-1 text-[12px] font-semibold text-orange-700 min-w-0"><i class="ph-bold ph-envelope-simple text-[13px] flex-shrink-0"></i><span class="truncate">${pmEsc(name)}</span></span>`;
      if (!url) return `<span class="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-500 min-w-0"><span class="truncate">${pmEsc(v ? v.name : name)}</span></span>`;
      return `<a href="${pmEsc(url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-[12px] font-semibold text-[#007AFF] min-w-0 hover:underline" title="${pmEsc(url)}"><i class="ph-bold ph-link text-[13px] flex-shrink-0"></i><span class="truncate">${pmEsc(it.method === 'shop' ? pmShopFromUrl(url) || name : name)}</span></a>`;
    }
    function pmDiff(st) {
      if (!st.prev || st.prev === st.price) return `<span class="text-[12px] text-gray-400">${st.last ? '변동 없음' : ''}</span>`;
      const up = st.price > st.prev;
      return `<span class="text-[12px] font-bold ${up ? 'text-[#FF3B30]' : 'text-[#007AFF]'}" title="지난 구매 ${pmFmt(st.prev)}원"><i class="ph-bold ${up ? 'ph-arrow-up' : 'ph-arrow-down'} text-[11px]"></i>${pmFmt(Math.abs(st.price - st.prev))}</span>`;
    }
    function pmThumb(it, size) {
      const ph = it.photos[0], s = size || 12;
      const inner = ph ? `<img src="${pmEsc(ph.thumb || ph.dataUrl)}" loading="lazy" alt="${pmEsc(it.name)}" class="w-full h-full object-cover">` : '<div class="w-full h-full flex items-center justify-center text-gray-300"><i class="ph-bold ph-package text-lg"></i></div>';
      return `<div ${ph ? `data-pm-itph="${it.id}"` : ''} class="cubic-thumb w-${s} bg-gray-100 rounded-lg overflow-hidden border border-gray-200/90 ${ph ? 'cursor-pointer ios-card-tap' : ''} relative" ${ph ? 'title="눌러서 크게 보기"' : ''}>${inner}${it.photos.length > 1 ? `<span class="absolute right-0.5 bottom-0.5 text-[10px] font-bold text-white bg-black/55 rounded px-1">${it.photos.length}</span>` : ''}</div>`;
    }
    function pmRenderItems() {
      const box = pmEl('pmItemList'); if (!box) return;
      const cnt = { all: pmS.items.length, shop: 0, mro: 0, mail: 0 }; pmS.items.forEach(i => { cnt[i.method] = (cnt[i.method] || 0) + 1; });
      pmEl('pmFilter').innerHTML = [['all', '전체'], ['shop', '쇼핑몰'], ['mro', 'MRO'], ['mail', '메일 발주']].map(([k, t]) => `<button type="button" data-pmf="${k}" class="ios-btn-tap text-[12px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${pmS.filter === k ? 'bg-[#007AFF] text-white' : 'bg-gray-100 text-gray-600'}">${t} ${cnt[k] || 0}</button>`).join('');
      if (!pmS.loaded && pmS.error) { box.innerHTML = pmEmpty('물품 목록을 불러오지 못했어요.', pmEsc(pmS.error)); return; }
      const q = pmS.q.trim().toLowerCase();
      const list = pmS.items.filter(i => (pmS.filter === 'all' || i.method === pmS.filter) && (!q || [i.name, i.spec, pmItemVendorName(i), i.account, i.memo].join(' ').toLowerCase().includes(q)))
        .map(it => ({ it, st: pmItemStat(it) })).sort((a, b) => String(b.st.last).localeCompare(String(a.st.last)) || a.it.name.localeCompare(b.it.name, 'ko'));
      if (!list.length) { box.innerHTML = pmS.items.length ? pmEmpty('맞는 물품이 없어요.') : pmEmpty(pmS.loaded ? '등록된 물품이 없어요.' : '불러오는 중...', pmS.loaded ? "'물품 추가'로 자주 사는 물품을 등록해 주세요." : ''); return; }
      box.innerHTML = list.map(({ it, st }) => {
        const [mt, mc] = PM_METHOD[it.method] || PM_METHOD.shop;
        return `<div class="grid grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[48px_minmax(0,1.7fr)_minmax(0,1.1fr)_120px_196px] gap-x-3 gap-y-1.5 items-center px-3 py-2.5 hover:bg-gray-50/70">
            <div class="row-span-2 md:row-span-1">${pmThumb(it)}</div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 min-w-0"><span class="text-[14px] font-bold text-gray-900 truncate">${pmEsc(it.name)}</span><span class="text-[12px] font-bold ${mc} px-1.5 py-0.5 rounded flex-shrink-0">${mt}</span></div>
              <div class="text-[12px] text-gray-500 truncate">${pmEsc(it.spec)}${it.unit ? ` / ${pmEsc(it.unit)}` : ''}${it.account ? ` <span class="text-amber-700">· ${pmEsc(it.account)}</span>` : ''}</div>
            </div>
            <div class="min-w-0 hidden md:block">${pmLinkChip(it)}<div class="text-[12px] text-gray-400 font-mono">${st.last ? '최근 구매 ' + pmShort(st.last) : '구매 기록 없음'}</div></div>
            <div class="text-right"><div class="text-[14px] font-bold font-mono text-gray-900">${st.price ? pmFmt(st.price) + '원' : '-'}</div>${pmDiff(st)}</div>
            <div class="col-start-2 col-span-2 md:col-auto flex items-center justify-start md:justify-end gap-1.5 flex-wrap">
              <span class="md:hidden min-w-0 mr-auto">${pmLinkChip(it)}</span>
              ${it.method === 'mail' && it.vendorId ? `<button type="button" data-pm-mail="${it.vendorId}" data-pm-mail-item="${it.id}" class="ios-btn-tap px-2.5 py-1.5 bg-orange-50 active:bg-orange-100 text-orange-700 border border-orange-100 font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-envelope-simple text-sm"></i><span>메일 발주</span></button>` : ''}
              <button type="button" data-pm-buy-item="${it.id}" class="ios-btn-tap px-2.5 py-1.5 bg-gray-100 active:bg-gray-200 text-gray-800 font-semibold rounded-xl text-xs flex items-center space-x-1" title="이 물품 구매 기록 남기기"><i class="ph-bold ph-plus text-sm"></i><span>구매 기록</span></button>
              <button type="button" data-pm-edit-item="${it.id}" class="ios-btn-tap w-8 h-8 bg-gray-100 active:bg-gray-200 text-amber-600 rounded-xl flex items-center justify-center" title="수정"><i class="ph-bold ph-pencil-simple text-sm"></i></button>
            </div>
          </div>`;
      }).join('');
    }
    function pmViewItemPhotos(id, k) {
      const it = pmItem(id); if (!it || !it.photos.length) return;
      const st = pmItemStat(it), pv = new Map(it.photos.map(p => [p.dataUrl, p.thumb]));
      const lines = [it.name, [it.spec, it.unit].filter(Boolean).join(' / ') || ' ', `${pmItemVendorName(it)}${st.price ? ` · 최근 단가 ${pmFmt(st.price)}원` : ''}`];
      openPhotoViewer(k || 0, it.photos.map(p => p.dataUrl), null, { zoom: true, pv: (u) => pv.get(u) || u, lines: it.photos.map(() => lines), outside: true });
    }

    // ---------- 구매 이력 ----------
    function pmPeriodMonth(k) { const d = new Date(); if (k === 'prev') d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
    function pmRenderHistory() {
      const box = pmEl('pmHistList'); if (!box) return;
      const lab = (k) => `${+pmPeriodMonth(k).slice(5)}월`;
      pmEl('pmHistPeriod').innerHTML = [['this', lab('this')], ['prev', lab('prev')], ['all', '전체']].map(([k, t]) => `<button type="button" data-pmp="${k}" class="ios-btn-tap text-[12px] font-bold px-2.5 py-1 rounded-full ${pmS.period === k ? 'bg-[#007AFF] text-white' : 'bg-gray-100 text-gray-600'}">${t}</button>`).join('');
      const list = pmS.orders.filter(o => pmS.period === 'all' || String(o.date).slice(0, 7) === pmPeriodMonth(pmS.period));
      pmEl('pmHistCount').textContent = `총 ${list.length}건`;
      pmEl('pmHistTotal').textContent = `합계 ${pmFmt(list.reduce((t, o) => t + o.total, 0))}원`;
      if (!pmS.loaded && pmS.error) { box.innerHTML = pmEmpty('구매 이력을 불러오지 못했어요.', pmEsc(pmS.error)); return; }
      if (!list.length) { box.innerHTML = `<div class="bg-white rounded-2xl border border-gray-200/80">${pmEmpty(pmS.orders.length ? '이 기간에는 구매 기록이 없어요.' : '구매 기록이 없어요.', "'구매 기록'으로 산 물품 · 수량 · 단가를 남겨 주세요.")}</div>`; return; }
      const rcs = typeof costReceipts !== 'undefined' ? costReceipts : [];
      box.innerHTML = list.map(o => {
        const [mt, mc] = PM_METHOD[o.method] || PM_METHOD.shop, multi = o.lines.length > 1, url = pmSafeUrl(o.link);
        const rc = o.receiptId ? rcs.find(r => r.id === o.receiptId) : null;
        const lines = o.lines.map(l => { const it = l.itemId ? pmItem(l.itemId) : null; return `<div class="grid grid-cols-[32px_minmax(0,1fr)_56px_84px_92px] gap-2 items-center px-3 py-1.5">
            ${it ? pmThumb(it, 8) : '<div class="cubic-thumb w-8 bg-gray-100 rounded-md border border-gray-200/90 flex items-center justify-center text-gray-300"><i class="ph-bold ph-package text-sm"></i></div>'}
            <div class="min-w-0"><div class="text-[13px] font-semibold text-gray-900 truncate">${pmEsc(it ? it.name : l.name)}${!it && l.itemId ? ' <span class="text-[11px] text-gray-400">(지운 물품)</span>' : ''}</div><div class="text-[12px] text-gray-400 truncate">${pmEsc(it ? it.spec : l.spec)}</div></div>
            <span class="text-[13px] font-mono text-right text-gray-700">${pmFmt(l.qty)}${pmEsc((it ? it.unit : l.unit) || '')}</span>
            <span class="text-[13px] font-mono text-right text-gray-500">${pmFmt(l.price)}</span>
            <span class="text-[13px] font-mono font-bold text-right text-gray-900">${pmFmt(l.qty * l.price)}</span></div>`; }).join('');
        return `<div data-pm-order="${o.id}" class="bg-white rounded-2xl border border-gray-200/80 ios-card-shadow overflow-hidden transition-shadow">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 pt-3 pb-2">
            <span class="text-[14px] font-bold text-gray-900 font-mono">${pmDay(o.date)}</span>
            <span class="text-[14px] font-bold text-gray-900">${pmEsc((pmVendor(o.vendorId) || {}).name || o.vendorName || '구매처 없음')}</span>
            <span class="text-[12px] font-bold ${mc} px-1.5 py-0.5 rounded">${mt}${multi ? ` · ${o.lines.length}품목 한 주문` : ''}</span>
            ${o.buyer ? `<span class="text-[12px] font-semibold text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded inline-flex items-center gap-1"><i class="ph-bold ph-user text-[12px]"></i>${pmEsc(o.buyer)}</span>` : ''}
            <span class="ml-auto text-[15px] font-bold font-mono text-[#007AFF]">${pmFmt(o.total)}원</span>
          </div>
          <div class="border-t border-gray-100">
            <div class="grid grid-cols-[32px_minmax(0,1fr)_56px_84px_92px] gap-2 px-3 pt-1.5 text-[11px] font-semibold text-gray-400"><span></span><span>물품</span><span class="text-right">수량</span><span class="text-right">단가</span><span class="text-right">금액</span></div>
            ${lines}
          </div>
          ${o.memo ? `<div class="px-3.5 pb-2 text-[12px] text-gray-600 break-all"><strong class="text-gray-500 font-semibold">비고:</strong> ${pmEsc(o.memo)}</div>` : ''}
          <div class="flex flex-wrap items-center gap-2 px-3.5 py-2.5 border-t border-gray-100 bg-gray-50/60">
            ${url ? `<a href="${pmEsc(url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-[12px] font-semibold text-[#007AFF] hover:underline"><i class="ph-bold ph-link text-[13px]"></i>${multi ? '주문 링크' : '구매 링크'}</a>` : ''}
            ${rc ? `<span class="inline-flex items-center gap-1 text-[12px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full"><i class="ph-bold ph-check text-[12px]"></i>정산 연결 · ${pmEsc(String(rc.date).slice(5).replace('-', '.'))} ${pmEsc(rc.vendor)} ${pmFmt(rc.total)}원</span>`
              : o.receiptId ? '<span class="inline-flex items-center gap-1 text-[12px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">정산 연결 (지운 정산 건)</span>'
              : `<button type="button" data-pm-edit-order="${o.id}" class="inline-flex items-center gap-1 text-[12px] font-bold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-full"><i class="ph-bold ph-link text-[12px]"></i>정산 연결하기</button>`}
            <span class="ml-auto flex items-center gap-1.5">
              <button type="button" data-pm-edit-order="${o.id}" class="ios-btn-tap px-2.5 py-1 bg-white border border-gray-200 text-gray-800 font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-pencil-simple text-amber-600 text-sm"></i><span>수정</span></button>
              <button type="button" data-pm-del-order="${o.id}" class="ios-btn-tap px-2.5 py-1 bg-red-50 text-[#FF3B30] font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-trash text-sm"></i><span>삭제</span></button>
            </span>
          </div>
        </div>`;
      }).join('');
    }
    function pmDeleteOrder(id) {
      const o = pmS.orders.find(x => x.id === id); if (!o) return;
      showConfirmModal(async () => {
        const res = await dbRun('구매 기록 삭제', async () => { const { error } = await supabaseClient.from(PM_ORDER_TABLE).delete().eq('id', id); if (error) throw error; });
        if (!res.ok) return;
        pmS.orders = pmS.orders.filter(x => x.id !== id); pmIndex(); pmRender();
        showToastNotification('삭제 완료', '구매 기록을 지웠어요. 물품의 최근 단가도 다시 계산했어요.', 'success');
      }, '구매 기록 삭제', `<strong>${pmEsc(pmDay(o.date))} ${pmEsc(o.vendorName)}</strong> (${pmFmt(o.total)}원) 구매 기록을 지울까요?<br><span style="color:#8E8E93;font-size:12px">지우면 되돌릴 수 없어요. 연결된 비용 정산 건은 그대로 있어요.</span>`);
    }
    // 정산 목록 카드에서 연결된 구매 기록 열기
    async function pmOpenOrder(id) {
      await openPurchaseModal('history');
      const o = pmS.orders.find(x => x.id === id);
      if (o && pmS.period !== 'all' && String(o.date).slice(0, 7) !== pmPeriodMonth(pmS.period)) { pmS.period = 'all'; pmRenderHistory(); }
      setTimeout(() => { const el = document.querySelector(`[data-pm-order="${id}"]`); if (!el) return; el.scrollIntoView({ block: 'center' }); el.classList.add('ring-2', 'ring-purple-300'); setTimeout(() => el.classList.remove('ring-2', 'ring-purple-300'), 1600); }, 80);
    }
    // 정산 목록 카드에 붙는 '구매 기록 N품목' 칩 (cost.js costRenderList 에서 부름)
    function pmReceiptChip(rid) {
      const list = pmS.orders.filter(o => o.receiptId === rid); if (!list.length) return '';
      const label = list.length === 1 ? `구매 기록 ${list[0].lines.length}품목` : `구매 기록 ${list.length}건`;
      return `<button type="button" onclick="pmOpenOrder('${list[0].id}')" class="text-[12px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded inline-flex items-center gap-1" title="연결된 구매 기록 열기"><i class="ph-bold ph-package text-[12px]"></i>${label}</button>`;
    }

    // ---------- 구매처 ----------
    function pmRenderVendors() {
      const box = pmEl('pmVendorList'); if (!box) return;
      if (!pmS.vendors.length) { box.innerHTML = `<div class="md:col-span-2 bg-white rounded-2xl border border-gray-200/80">${pmEmpty(pmS.loaded ? '등록된 구매처가 없어요.' : (pmS.error ? '구매처를 불러오지 못했어요.' : '불러오는 중...'), pmS.loaded ? '쇼핑몰은 링크 주소에서 자동으로 알아봐요. MRO · 메일 발주 구매처는 여기서 추가해 주세요.' : pmEsc(pmS.error))}</div>`; return; }
      box.innerHTML = pmS.vendors.map(v => {
        const [mt, mc] = PM_METHOD[v.method] || PM_METHOD.shop, n = pmS.items.filter(i => i.vendorId === v.id).length, mail = v.mail || {};
        const to = (mail.to || []).map(r => r.email).filter(Boolean), cc = (mail.cc || []).filter(r => r.email);
        const sub = v.method === 'mail' ? `<div class="text-[12px] text-gray-500 font-mono truncate"><i class="ph-bold ph-envelope-simple text-[12px]"></i> ${to.length ? pmEsc(to.join(', ')) : '받는 사람 없음'}${cc.length ? ` · 참조 ${cc.length}` : ''}</div>`
          : v.domain ? `<div class="text-[12px] text-gray-500 font-mono truncate"><i class="ph-bold ph-link text-[12px]"></i> ${pmEsc(v.domain)}</div>` : '';
        return `<div class="bg-white rounded-2xl border border-gray-200/80 ios-card-shadow p-3.5 flex flex-col gap-2">
          <div class="flex items-center gap-2 min-w-0"><span class="text-[15px] font-bold text-gray-900 truncate">${pmEsc(v.name)}</span><span class="text-[12px] font-bold ${mc} px-1.5 py-0.5 rounded flex-shrink-0">${mt}</span><span class="ml-auto text-[12px] font-bold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-full flex-shrink-0">물품 ${n}</span></div>
          ${sub}
          ${v.note ? `<div class="text-[12px] text-gray-500">${pmEsc(v.note)}</div>` : ''}
          ${v.method === 'mail' && mail.subject ? `<div class="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2 text-[12px] text-gray-600 truncate"><b class="text-gray-800">제목</b> yymmdd ${pmEsc(mail.subject)}</div>` : ''}
          <div class="flex items-center gap-1.5 justify-end mt-auto pt-1">
            ${v.method === 'mail' ? `<button type="button" data-pm-tpl="${v.id}" class="ios-btn-tap px-2.5 py-1.5 bg-gray-100 text-gray-800 font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-gear-six text-sm"></i><span>메일 양식</span></button>
              <button type="button" data-pm-mail="${v.id}" class="ios-btn-tap px-2.5 py-1.5 bg-orange-50 text-orange-700 border border-orange-100 font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-envelope-simple text-sm"></i><span>메일 발주</span></button>` : ''}
            <button type="button" data-pm-edit-vendor="${v.id}" class="ios-btn-tap px-2.5 py-1.5 bg-gray-100 text-gray-800 font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-pencil-simple text-amber-600 text-sm"></i><span>수정</span></button>
          </div>
        </div>`;
      }).join('');
    }
    const pmVf = { id: null, method: 'shop', after: null };
    function pmSetVdMethod(m) {
      pmVf.method = m;
      document.querySelectorAll('#pmVdMethod [data-m]').forEach(b => b.classList.toggle('active', b.dataset.m === m));
      pmEl('pmVdDomainRow').classList.toggle('hidden', m === 'mail');
      pmEl('pmVdMailHint').classList.toggle('hidden', m !== 'mail');
    }
    function pmOpenVendor(id, presetMethod, after) {
      const v = id ? pmVendor(id) : null; pmVf.id = id; pmVf.after = after || null;
      pmEl('pmVdTitle').textContent = v ? '구매처 수정' : '구매처 추가';
      pmEl('pmVdName').value = v ? v.name : ''; pmEl('pmVdDomain').value = v ? v.domain : ''; pmEl('pmVdNote').value = v ? v.note : '';
      pmEl('pmVdDelBtn').classList.toggle('hidden', !v);
      pmSetVdMethod(v ? v.method : (presetMethod || 'mro'));
      pmOpenM('pmVendorModal');
      setTimeout(() => pmEl('pmVdName').focus(), 50);
    }
    async function pmSaveVendor() {
      const name = pmEl('pmVdName').value.trim();
      if (!name) { showIosAutoToast('구매처명을 적어 주세요.'); return; }
      const cur = pmVf.id ? pmVendor(pmVf.id) : null;
      const row = { id: pmVf.id || incidentNewId(), name, method: pmVf.method, domain: pmVf.method === 'mail' ? null : (pmDomainOf(pmEl('pmVdDomain').value) || null), note: pmEl('pmVdNote').value.trim() || null, updated_at: new Date().toISOString() };
      if (!cur) { row.mail = pmVf.method === 'mail' ? pmDefaultMail() : {}; row.sort_order = pmS.vendors.length; }
      const res = await dbRun('구매처 저장', async () => { const { error } = cur ? await supabaseClient.from(PM_VENDOR_TABLE).update(row).eq('id', row.id) : await supabaseClient.from(PM_VENDOR_TABLE).insert(row); if (error) throw error; });
      if (!res.ok) return;
      const rec = pmVendorRow({ ...(cur ? { mail: cur.mail, sort_order: cur.sort } : {}), ...row });
      if (cur) Object.assign(cur, rec); else pmS.vendors.push(rec);
      pmCloseM('pmVendorModal');
      showToastNotification('저장 완료', `구매처 '${name}'을 저장했어요.`, 'success');
      if (pmVf.after) pmVf.after(rec.id);
      pmRender();
    }
    function pmDeleteVendor() {
      const v = pmVendor(pmVf.id); if (!v) return;
      const n = pmS.items.filter(i => i.vendorId === v.id).length;
      showConfirmModal(async () => {
        const res = await dbRun('구매처 삭제', async () => { const { error } = await supabaseClient.from(PM_VENDOR_TABLE).delete().eq('id', v.id); if (error) throw error; });
        if (!res.ok) return;
        pmS.vendors = pmS.vendors.filter(x => x.id !== v.id);
        pmS.items.forEach(i => { if (i.vendorId === v.id) i.vendorId = null; }); pmS.orders.forEach(o => { if (o.vendorId === v.id) o.vendorId = null; });
        pmCloseM('pmVendorModal'); pmRender();
        showToastNotification('삭제 완료', '구매처를 지웠어요. 구매 기록에는 이름이 그대로 남아요.', 'success');
      }, '구매처 삭제', `<strong>${pmEsc(v.name)}</strong> 구매처를 지울까요?${n ? `<br><span style="color:#8E8E93;font-size:12px">이 구매처의 물품 ${n}개는 '구매처 없음'이 돼요.</span>` : ''}`);
    }

    // ---------- 메일 양식 (구매처마다) ----------
    const pmDefaultMail = () => ({ to: [], cc: [], subject: '[제때 밀양센터] 발주 요청', body: '안녕하세요. 제때 밀양센터입니다.\n\n아래와 같이 발주 요청드립니다.\n\n#[자료사진]\n\n감사합니다.', gap: 10, gap_bottom: 0 });
    const pmTf = { id: null, rows: [] };
    function pmOpenTpl(id) {
      const v = pmVendor(id); if (!v) return; pmTf.id = id;
      const m = { ...pmDefaultMail(), ...(v.mail || {}) };
      pmTf.rows = [...(m.to || []).map(r => ({ kind: 'to', name: r.name || '', email: r.email || '' })), ...(m.cc || []).map(r => ({ kind: 'cc', name: r.name || '', email: r.email || '' }))];
      pmEl('pmTplVendorName').textContent = v.name;
      pmEl('pmTplSubject').value = m.subject || ''; pmEl('pmTplBody').value = m.body || ''; pmEl('pmTplGap').value = m.gap ?? 10; pmEl('pmTplGapB').value = m.gap_bottom ?? 0;
      pmDrawTplRows(); pmOpenM('pmTplModal');
    }
    function pmDrawTplRows() {
      const td = 'px-2 py-1.5 border-t border-gray-100', inp = 'w-full px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-[13px]';
      const sel = (k, i) => `<select data-pm-tr="${i}" data-f="kind" class="${inp}"><option value="to" ${k !== 'cc' ? 'selected' : ''}>수신자</option><option value="cc" ${k === 'cc' ? 'selected' : ''}>참조자</option></select>`;
      pmEl('pmTplRows').innerHTML = `<tr class="bg-blue-50/40"><td class="${td}">${sel('to', 'n')}</td><td class="${td}"><input data-pm-tr="n" data-f="name" class="${inp}" placeholder="이름"></td><td class="${td}"><input type="email" data-pm-tr="n" data-f="email" class="${inp}" placeholder="메일주소"></td><td class="${td} text-center"><button type="button" id="pmTplAdd" class="ios-btn-tap px-2.5 py-1.5 rounded-lg bg-[#007AFF] text-white text-[12px] font-bold">추가</button></td></tr>`
        + pmTf.rows.map((r, i) => `<tr><td class="${td}">${sel(r.kind, i)}</td><td class="${td}"><input data-pm-tr="${i}" data-f="name" value="${pmEsc(r.name)}" class="${inp}"></td><td class="${td}"><input type="email" data-pm-tr="${i}" data-f="email" value="${pmEsc(r.email)}" class="${inp}"></td><td class="${td} text-center"><button type="button" data-pm-tr-del="${i}" class="text-[#FF3B30] text-[12px] font-bold">빼기</button></td></tr>`).join('');
      pmEl('pmTplCount').textContent = `수신자 ${pmTf.rows.filter(r => r.kind === 'to').length}명 · 참조자 ${pmTf.rows.filter(r => r.kind === 'cc').length}명`;
    }
    const pmEmailOk = (s) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s);
    function pmTplAddRow() {
      const get = (f) => pmEl('pmTplRows').querySelector(`[data-pm-tr="n"][data-f="${f}"]`);
      const email = get('email').value.trim();
      if (!pmEmailOk(email)) { showIosAutoToast('메일주소를 확인해 주세요.'); return; }
      pmTf.rows.push({ kind: get('kind').value, name: get('name').value.trim(), email }); pmDrawTplRows();
    }
    async function pmSaveTpl() {
      const v = pmVendor(pmTf.id); if (!v) return;
      const pend = pmEl('pmTplRows').querySelector('[data-pm-tr="n"][data-f="email"]');
      if (pend && pend.value.trim()) { if (!pmEmailOk(pend.value.trim())) { showIosAutoToast('추가하려던 메일주소를 확인해 주세요.'); return; } pmTplAddRow(); }
      const bad = pmTf.rows.find(r => !pmEmailOk(r.email)); if (bad) { showIosAutoToast(`메일주소를 확인해 주세요: ${bad.email || '(빈칸)'}`); return; }
      const mail = { to: pmTf.rows.filter(r => r.kind === 'to').map(r => ({ name: r.name, email: r.email })), cc: pmTf.rows.filter(r => r.kind === 'cc').map(r => ({ name: r.name, email: r.email })),
        subject: pmEl('pmTplSubject').value.trim(), body: pmEl('pmTplBody').value, gap: Math.max(0, Math.min(200, pmNum(pmEl('pmTplGap').value))), gap_bottom: Math.max(0, Math.min(200, pmNum(pmEl('pmTplGapB').value))) };
      const res = await dbRun('메일 양식 저장', async () => { const { error } = await supabaseClient.from(PM_VENDOR_TABLE).update({ mail, updated_at: new Date().toISOString() }).eq('id', v.id); if (error) throw error; });
      if (!res.ok) return;
      v.mail = mail; pmCloseM('pmTplModal'); pmRender();
      if (pmIsOpen('pmMailModal') && pmMf.vendor === v.id) pmOpenMail(v.id);
      showToastNotification('메일 양식', `${v.name} 메일 양식을 저장했어요.`, 'success');
    }

    // ---------- 물품 추가 · 수정 ----------
    const pmIf = { id: null, method: 'shop', photos: [], removed: [] };
    function pmFill(el, opts, val) { el.innerHTML = opts.map(([v, t]) => `<option value="${pmEsc(v)}">${pmEsc(t)}</option>`).join(''); if (val != null && opts.some(o => o[0] === val)) el.value = val; }
    function pmAccountOpts(cur) {
      const names = []; try { (typeof costItems !== 'undefined' ? costItems : []).forEach(a => { if (a.name && !names.includes(a.name)) names.push(a.name); }); } catch (e) { /* 무시 */ }
      if (cur && !names.includes(cur)) names.unshift(cur);
      return [['', '선택 안 함'], ...names.map(n => [n, n])];
    }
    function pmSetItMethod(m, vendorId) {
      pmIf.method = m;
      document.querySelectorAll('#pmItMethod [data-m]').forEach(b => b.classList.toggle('active', b.dataset.m === m));
      const vs = pmS.vendors.filter(v => v.method === m);
      const opts = (m === 'shop' ? [['auto', '링크 주소에서 자동']] : vs.length ? [] : [['', '구매처를 골라 주세요']]).concat(vs.map(v => [v.id, v.name]), [['new', '+ 새 구매처']]);
      pmFill(pmEl('pmItVendor'), opts, vendorId || (m === 'shop' ? 'auto' : (vs[0] ? vs[0].id : '')));
      pmEl('pmItLinkRow').classList.toggle('hidden', m === 'mail');
      pmEl('pmItQtyRow').classList.toggle('opacity-40', m !== 'mail');
      pmEl('pmItQty').disabled = m !== 'mail';
      pmEl('pmItLink').placeholder = m === 'mro' ? 'MRO 사이트의 이 물품 주소 (선택)' : '상품 페이지 주소를 붙여 넣으세요';
      pmShopHint();
    }
    function pmShopHint() {
      const u = pmEl('pmItLink').value.trim(), h = pmEl('pmItShopHint');
      if (pmIf.method === 'mail') { h.innerHTML = ''; return; }
      if (!u) { h.innerHTML = '<span class="text-gray-400">주소를 붙이면 쇼핑몰 이름을 자동으로 채워요.</span>'; return; }
      const n = pmSafeUrl(u) ? pmShopFromUrl(u) : '';
      h.innerHTML = n ? `<i class="ph-bold ph-check text-[#34C759]"></i> 쇼핑몰: <b class="text-gray-800">${pmEsc(n)}</b> <span class="text-gray-400">(주소에서 자동)</span>` : '<span class="text-[#FF3B30]">주소 모양이 아니에요. https:// 로 시작하는 주소를 붙여 넣어 주세요.</span>';
    }
    function pmDrawItPhotos() {
      pmEl('pmItPhCount').textContent = `${pmIf.photos.length} / ${PM_MAX_PHOTOS}`;
      pmEl('pmItGrid').innerHTML = pmIf.photos.map((p, k) => `<div class="ph-ed-tile" data-pm-itf-view="${k}" title="눌러서 크게 보기"><img src="${pmEsc(p.thumb || p.dataUrl)}" alt="">${p.path ? '' : '<span class="ph-ed-new">새 사진</span>'}<button type="button" data-pm-itf-del="${k}" title="빼기"><i class="ph-bold ph-x"></i></button></div>`).join('');
      pmEl('pmItGrid').classList.toggle('hidden', !pmIf.photos.length);
      pmEl('pmItPaste').classList.toggle('full', pmIf.photos.length >= PM_MAX_PHOTOS);
    }
    function pmAddPhotoFiles(files) {
      const list = Array.from(files || []).filter(f => f && /^image\//.test(f.type));
      if (!list.length) return false;
      const room = PM_MAX_PHOTOS - pmIf.photos.length;
      if (room <= 0) { showIosAutoToast(`사진은 ${PM_MAX_PHOTOS}장까지 넣을 수 있어요.`); return true; }
      if (list.length > room) showIosAutoToast(`${room}장만 넣었어요. (최대 ${PM_MAX_PHOTOS}장)`);
      list.slice(0, room).forEach(f => { const rd = new FileReader(); rd.onload = (e) => { if (pmIf.photos.length >= PM_MAX_PHOTOS) return; pmIf.photos.push({ dataUrl: e.target.result, name: f.name || 'paste.png' }); pmDrawItPhotos(); }; rd.readAsDataURL(f); });
      return true;
    }
    function pmOpenItem(id) {
      const it = id ? pmItem(id) : null; pmIf.id = id; pmIf.removed = [];
      pmEl('pmItTitle').textContent = it ? '물품 수정' : '물품 추가'; pmEl('pmItIcon').className = `ph-bold ${it ? 'ph-pencil-simple' : 'ph-plus'} text-base`;
      pmEl('pmItName').value = it ? it.name : ''; pmEl('pmItSpec').value = it ? it.spec : ''; pmEl('pmItUnitIn').value = it ? it.unit : '';
      pmEl('pmItLink').value = it ? it.link : ''; pmEl('pmItMemo').value = it ? it.memo : '';
      const st = it ? pmItemStat(it) : { price: 0, hist: [] };
      pmEl('pmItPrice').value = st.price ? pmFmt(st.price) : ''; pmEl('pmItPrice').disabled = st.hist.length > 0;
      pmEl('pmItPriceRow').classList.toggle('opacity-60', st.hist.length > 0); pmEl('pmItPriceHint').classList.toggle('hidden', !st.hist.length);
      pmEl('pmItQty').value = it && it.qty ? pmFmt(it.qty) : ''; pmEl('pmItUnit').textContent = (it && it.unit) || '개';
      pmFill(pmEl('pmItAccount'), pmAccountOpts(it ? it.account : ''), it ? it.account : '');
      pmSetItMethod(it ? it.method : 'shop', it ? (it.method === 'shop' && !it.vendorId ? 'auto' : it.vendorId) : null);
      pmIf.photos = it ? it.photos.map(p => ({ ...p })) : [];
      pmDrawItPhotos();
      pmEl('pmItDelBtn').classList.toggle('hidden', !it);
      pmEl('pmItHistBox').classList.toggle('hidden', !st.hist.length);
      pmEl('pmItHist').innerHTML = st.hist.slice(0, 12).map(({ o, l }) => `<div class="flex items-center justify-between gap-2 px-3 py-1.5"><span class="font-mono text-gray-500 flex-shrink-0">${pmShort(o.date)}</span><span class="text-gray-600 truncate">${pmEsc((pmVendor(o.vendorId) || {}).name || o.vendorName)} · ${pmFmt(l.qty)}${pmEsc(it.unit || '')}${o.buyer ? ' · ' + pmEsc(o.buyer) : ''}</span><span class="font-mono font-bold text-gray-900 flex-shrink-0">${pmFmt(l.price)}원</span></div>`).join('');
      pmOpenM('pmItemModal');
      if (!it) setTimeout(() => pmEl('pmItName').focus(), 50);
    }
    async function pmSaveItem() {
      const name = pmEl('pmItName').value.trim();
      if (!name) { showIosAutoToast('물품명을 적어 주세요.'); return; }
      const link = pmIf.method === 'mail' ? '' : pmEl('pmItLink').value.trim();
      if (link && !pmSafeUrl(link)) { showIosAutoToast('구매 링크는 https:// 로 시작하는 주소로 넣어 주세요.'); return; }
      let vid = pmEl('pmItVendor').value;
      if (vid === 'new') { showIosAutoToast('구매처를 골라 주세요.'); return; }
      if (vid === 'auto' || !vid) vid = pmIf.method === 'shop' && link ? ((pmVendorByUrl(link) || {}).id || null) : (vid === 'auto' ? null : null);
      if (pmIf.method !== 'shop' && !vid) { showIosAutoToast('구매처를 골라 주세요. (없으면 + 새 구매처)'); return; }
      const cur = pmIf.id ? pmItem(pmIf.id) : null, id = pmIf.id || incidentNewId(), unit = pmEl('pmItUnitIn').value.trim();
      const row = { id, name, spec: pmEl('pmItSpec').value.trim() || null, unit: unit || null, method: pmIf.method, vendor_id: vid || null, link: link || null,
        price: pmEl('pmItPrice').disabled && cur ? cur.price : pmNum(pmEl('pmItPrice').value), order_qty: pmIf.method === 'mail' && pmNum(pmEl('pmItQty').value) ? pmNum(pmEl('pmItQty').value) : (cur ? cur.qty : null),
        account_name: pmEl('pmItAccount').value || null, memo: pmEl('pmItMemo').value.trim() || null, updated_at: new Date().toISOString() };
      if (!cur) row.created_by = pmMe() || null;
      showBusy('물품 저장 중...');
      const uploaded = [];
      const res = await dbRun('물품 저장', async () => {
        try {
          const photos = await incidentUploadPhotos(id, pmIf.photos, uploaded, PM_BUCKET);
          row.photos = photos.map(ph => ({ path: ph.path, thumb_path: ph.thumbPath, url: ph.dataUrl, thumb_url: ph.thumb, name: ph.name || '' }));
          const { error } = cur ? await supabaseClient.from(PM_ITEM_TABLE).update(row).eq('id', id) : await supabaseClient.from(PM_ITEM_TABLE).insert(row);
          if (error) throw error;
        } catch (e) { await incidentRemoveFiles(uploaded, PM_BUCKET); throw e; }
      });
      hideBusy();
      if (!res.ok) return;
      if (pmIf.removed.length) incidentRemoveFiles(pmIf.removed, PM_BUCKET);
      const rec = pmItemRow({ ...row, created_at: cur ? cur.createdAt : new Date().toISOString() });
      if (cur) Object.assign(cur, rec); else pmS.items.push(rec);
      pmCloseM('pmItemModal'); pmRender();
      showToastNotification('저장 완료', `'${name}' 물품을 저장했어요.`, 'success');
    }
    function pmDeleteItem() {
      const it = pmItem(pmIf.id); if (!it) return;
      showConfirmModal(async () => {
        const res = await dbRun('물품 삭제', async () => { const { error } = await supabaseClient.from(PM_ITEM_TABLE).update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', it.id); if (error) throw error; });
        if (!res.ok) return;
        pmS.items = pmS.items.filter(x => x.id !== it.id);
        pmCloseM('pmItemModal'); pmRender();
        showToastNotification('삭제 완료', '물품 목록에서 뺐어요. 지난 구매 기록에는 이름이 그대로 남아요.', 'success');
      }, '물품 삭제', `<strong>${pmEsc(it.name)}</strong> 물품을 목록에서 뺄까요?<br><span style="color:#8E8E93;font-size:12px">지난 구매 기록은 그대로 남아요.</span>`);
    }

    // ---------- 구매 기록 ----------
    const pmBf = { id: null, lines: [] };
    function pmBuyVendorInfo() {
      const vid = pmEl('pmBuyVendor').value, v = vid ? pmVendor(vid) : null;
      return { vid: v ? v.id : null, v, method: v ? v.method : 'shop' };
    }
    function pmLineOpts(sel, line) {
      const { vid } = pmBuyVendorInfo();
      const own = pmS.items.filter(i => vid ? i.vendorId === vid : i.method === 'shop'), rest = pmS.items.filter(i => !own.includes(i));
      const opt = (i) => `<option value="${i.id}" ${i.id === sel ? 'selected' : ''}>${pmEsc(i.name)}${i.spec ? ` (${pmEsc(i.spec)})` : ''}</option>`;
      let h = '<option value="">물품 고르기</option>';
      if (sel && !pmItem(sel)) h += `<option value="${pmEsc(sel)}" selected>${pmEsc(line.name)} (지운 물품)</option>`;
      if (own.length) h += own.map(opt).join('');
      if (rest.length) h += `<optgroup label="다른 구매처 물품">${rest.map(opt).join('')}</optgroup>`;
      return h;
    }
    function pmDrawBuyLines() {
      pmEl('pmBuyLines').innerHTML = pmBf.lines.map((l, k) => `<div class="grid grid-cols-[minmax(0,1fr)_64px_92px_92px_28px] gap-2 items-center px-3 py-1.5">
          <select data-pm-bl="${k}" data-f="item" class="min-w-0 bg-gray-100 rounded-lg px-2 py-1.5 text-[13px] font-medium">${pmLineOpts(l.itemId, l)}</select>
          <input data-pm-bl="${k}" data-f="qty" value="${l.qty ? pmFmt(l.qty) : ''}" inputmode="numeric" class="bg-gray-100 rounded-lg px-2 py-1.5 text-[13px] font-mono text-right min-w-0">
          <input data-pm-bl="${k}" data-f="price" value="${l.price ? pmFmt(l.price) : ''}" inputmode="numeric" class="bg-gray-100 rounded-lg px-2 py-1.5 text-[13px] font-mono text-right min-w-0">
          <span class="text-[13px] font-mono font-bold text-right text-gray-900">${pmFmt(l.qty * l.price)}</span>
          <button type="button" data-pm-bl-del="${k}" class="w-7 h-7 rounded-full text-gray-400 hover:bg-gray-100 flex items-center justify-center ${pmBf.lines.length < 2 ? 'invisible' : ''}" title="줄 빼기"><i class="ph-bold ph-x text-sm"></i></button></div>`).join('');
      pmBuyTotals();
    }
    function pmBuyTotals() {
      const total = pmBf.lines.reduce((t, l) => t + l.qty * l.price, 0);
      pmEl('pmBuyTotal').textContent = pmFmt(total);
      const { method } = pmBuyVendorInfo(), [mt, mc] = PM_METHOD[method] || PM_METHOD.shop;
      pmEl('pmBuyMethod').className = `text-[12px] font-bold px-1.5 py-0.5 rounded flex-shrink-0 ${mc}`; pmEl('pmBuyMethod').textContent = mt;
      pmEl('pmBuyLinkRow').classList.toggle('hidden', method === 'mail');
      pmEl('pmBuyLink').placeholder = method === 'mro' ? 'MRO 주문서 주소 (여러 물품이 한 링크)' : '구매한 상품 페이지 주소';
      pmEl('pmBuyHint').innerHTML = method === 'mro' ? '<i class="ph-bold ph-info text-[12px]"></i> MRO는 한 주문 링크에 물품 줄을 여러 개 넣어요. 단가는 물품마다 따로 적고, 저장하면 각 물품의 최근 단가도 바뀌어요.'
        : '<i class="ph-bold ph-info text-[12px]"></i> 저장하면 물품의 최근 단가와 최근 구매일이 바뀌어요.';
      // 정산 연결 : 금액이 같은 정산 건을 맨 위에
      const sel = pmEl('pmBuyLinkRc'), cur = sel.value || sel.dataset.want || '';
      const rcs = (typeof costReceipts !== 'undefined' ? costReceipts : []).filter(r => !r.deletedAt);
      const same = (r) => total > 0 && Math.abs(r.total - total) < 1;
      const list = rcs.slice().sort((a, b) => (same(b) - same(a)) || String(b.date).localeCompare(String(a.date))).slice(0, 300);
      if (cur && !list.some(r => r.id === cur)) { const r = rcs.find(x => x.id === cur); if (r) list.unshift(r); }
      sel.innerHTML = '<option value="">연결 안 함</option>' + list.map(r => `<option value="${pmEsc(r.id)}">${pmEsc(String(r.date).slice(5).replace('-', '.'))} ${pmEsc(r.vendor)} ${pmFmt(r.total)}원${same(r) ? '  (금액 같음)' : ''}</option>`).join('')
        + (cur && !list.some(r => r.id === cur) ? `<option value="${pmEsc(cur)}">(지운 정산 건)</option>` : '');
      sel.value = cur; delete sel.dataset.want;
    }
    function pmNewLine(it) { const st = it ? pmItemStat(it) : null; return { itemId: it ? it.id : '', name: it ? it.name : '', spec: it ? it.spec : '', unit: it ? it.unit : '', qty: 1, price: st ? st.price : 0 }; }
    function pmOpenBuy(orderId, itemId) {
      const o = orderId ? pmS.orders.find(x => x.id === orderId) : null, it = itemId ? pmItem(itemId) : null;
      pmBf.id = o ? o.id : null;
      pmEl('pmBuyTitle').textContent = o ? '구매 기록 수정' : '구매 기록';
      const me = pmMe(), names = pmS.buyers.slice(); [o && o.buyer, me].forEach(n => { if (n && !names.includes(n)) names.unshift(n); });
      pmFill(pmEl('pmBuyBuyer'), [['', '구매자 고르기'], ...names.map(n => [n, n])], o ? o.buyer : me);
      const vid = o ? o.vendorId : it ? it.vendorId : null;
      pmFill(pmEl('pmBuyVendor'), [['', '쇼핑몰 (링크 주소로 구분)'], ...pmS.vendors.map(v => [v.id, `${v.name} · ${PM_METHOD[v.method][0]}`])], vid || '');
      pmEl('pmBuyDate').value = o ? o.date : pmToday();
      pmEl('pmBuyLink').value = o ? o.link : (it && it.link) || '';
      pmEl('pmBuyMemo').value = o ? o.memo : '';
      pmBf.lines = o ? o.lines.map(l => ({ ...l })) : [pmNewLine(it)];
      const sel = pmEl('pmBuyLinkRc'); sel.innerHTML = ''; sel.dataset.want = o && o.receiptId ? o.receiptId : '';
      pmDrawBuyLines();
      pmOpenM('pmBuyModal');
    }
    async function pmSaveBuy() {
      const date = pmEl('pmBuyDate').value;
      if (!date) { showIosAutoToast('구매일을 골라 주세요.'); return; }
      const lines = pmBf.lines.filter(l => l.itemId || l.qty || l.price);
      if (!lines.length) { showIosAutoToast('물품 줄을 하나 이상 넣어 주세요.'); return; }
      if (lines.some(l => !l.itemId)) { showIosAutoToast('물품을 고르지 않은 줄이 있어요.'); return; }
      if (lines.some(l => !(l.qty > 0))) { showIosAutoToast('수량을 적어 주세요.'); return; }
      const { vid, v, method } = pmBuyVendorInfo();
      const link = method === 'mail' ? '' : pmEl('pmBuyLink').value.trim();
      if (link && !pmSafeUrl(link)) { showIosAutoToast('주문 링크는 https:// 로 시작하는 주소로 넣어 주세요.'); return; }
      const firstItem = pmItem(lines[0].itemId);
      const vendorName = v ? v.name : (pmShopFromUrl(link) || (firstItem ? pmItemVendorName(firstItem) : '') || '쇼핑몰');
      const cur = pmBf.id ? pmS.orders.find(x => x.id === pmBf.id) : null, id = pmBf.id || incidentNewId();
      const row = { id, buy_date: date, vendor_id: vid, vendor_name: vendorName, method, buyer: pmEl('pmBuyBuyer').value || null, link: link || null,
        lines: lines.map(l => { const it = pmItem(l.itemId); return { item_id: l.itemId, name: it ? it.name : l.name, spec: it ? it.spec : l.spec, unit: it ? it.unit : l.unit, qty: l.qty, price: l.price }; }),
        total: lines.reduce((t, l) => t + l.qty * l.price, 0), receipt_id: pmEl('pmBuyLinkRc').value || null, memo: pmEl('pmBuyMemo').value.trim() || null, updated_at: new Date().toISOString() };
      if (!cur) row.created_by = pmMe() || null;
      const res = await dbRun('구매 기록 저장', async () => { const { error } = cur ? await supabaseClient.from(PM_ORDER_TABLE).update(row).eq('id', id) : await supabaseClient.from(PM_ORDER_TABLE).insert(row); if (error) throw error; });
      if (!res.ok) return;
      const rec = pmOrderRow({ ...row, created_at: cur ? cur.createdAt : new Date().toISOString() });
      if (cur) Object.assign(cur, rec); else pmS.orders.push(rec);
      pmIndex();
      pmCloseM('pmBuyModal');
      if (pmS.tab !== 'history' && !cur) pmS.tab = pmS.tab; // 보던 탭 그대로
      pmRender();
      showToastNotification('저장 완료', `구매 기록을 저장했어요. (${lines.length}품목 · ${pmFmt(row.total)}원)`, 'success');
    }

    // ---------- 메일 발주 : 발주서 엑셀(.xlsm) + 숨긴 '메일발송' 시트 + '✉ 메일' 버튼 (웰스토리 메일과 같은 매크로, 시트 이름만 '발주서') ----------
    const pmMf = { vendor: null, sel: {} };
    const pmYymmdd = () => pmToday().slice(2).replace(/-/g, '');
    const pmOrg = () => { try { return (typeof costOrg !== 'undefined' && costOrg) || '제때 밀양센터'; } catch (e) { return '제때 밀양센터'; } };
    const pmFileSafe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || '구매처';
    function pmOpenMail(vid, onlyItem) {
      const v = pmVendor(vid); if (!v) return;
      const its = pmS.items.filter(i => i.vendorId === vid);
      if (!its.length) { showIosAutoToast(`${v.name} 구매처에 등록된 물품이 없어요. 물품을 먼저 추가해 주세요.`); return; }
      pmMf.vendor = vid; pmMf.sel = {};
      its.forEach(i => { pmMf.sel[i.id] = { on: !onlyItem || onlyItem === i.id, q: i.qty || 1 }; });
      const m = { ...pmDefaultMail(), ...(v.mail || {}) };
      pmEl('pmMailVendorName').textContent = v.name;
      pmEl('pmMailTo').textContent = (m.to || []).map(r => r.email).filter(Boolean).join('; ') || '없음 (양식 수정에서 넣어 주세요)';
      pmEl('pmMailCc').textContent = (m.cc || []).map(r => r.email).filter(Boolean).join('; ') || '없음';
      pmEl('pmMailSubject').textContent = `${pmYymmdd()} ${m.subject || ''}`;
      pmEl('pmMailFileName').textContent = `발주서_${pmFileSafe(v.name)}_${pmYymmdd()}.xlsm`;
      pmDrawMail(); pmOpenM('pmMailModal');
    }
    function pmMailRows() { return pmS.items.filter(i => i.vendorId === pmMf.vendor && pmMf.sel[i.id] && pmMf.sel[i.id].on); }
    function pmDrawMail() {
      const v = pmVendor(pmMf.vendor); if (!v) return;
      const its = pmS.items.filter(i => i.vendorId === pmMf.vendor);
      pmEl('pmMailLines').innerHTML = its.map(i => { const s = pmMf.sel[i.id] || { on: false, q: 1 }, ph = i.photos[0]; return `<div class="grid grid-cols-[28px_minmax(0,1fr)_96px] gap-2 items-center px-3 py-2">
          <input type="checkbox" data-pm-ms="${i.id}" ${s.on ? 'checked' : ''} class="w-4 h-4 accent-[#007AFF]">
          <div class="min-w-0 flex items-center gap-2">${ph ? `<img src="${pmEsc(ph.thumb || ph.dataUrl)}" alt="" class="w-8 h-8 rounded-md object-cover border border-gray-200 flex-shrink-0">` : '<div class="w-8 h-8 rounded-md bg-gray-100 border border-gray-200 flex-shrink-0"></div>'}<div class="min-w-0"><div class="text-[13px] font-semibold text-gray-900 truncate">${pmEsc(i.name)}</div><div class="text-[12px] text-gray-400 truncate">${pmEsc(i.spec)}${i.qty ? ` · 등록 수량 ${pmFmt(i.qty)}${pmEsc(i.unit)}` : ''}</div></div></div>
          <div class="flex items-center gap-1 justify-end"><input data-pm-mq="${i.id}" value="${pmFmt(s.q)}" inputmode="numeric" class="w-14 bg-gray-100 rounded-lg px-2 py-1.5 text-[13px] font-mono font-bold text-right ${s.on ? '' : 'opacity-40'}"><span class="text-[12px] text-gray-500 w-7 truncate">${pmEsc(i.unit || '개')}</span></div></div>`; }).join('');
      const rows = pmMailRows(), cells = [];
      const H = (t) => cells.push(`<div class="h">${t}</div>`), C = (t, c) => cells.push(`<div class="${c || ''}">${t}</div>`);
      H(''); ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach(H);
      H('1'); for (let k = 0; k < 8; k++) C('');
      H('2'); C(''); C(''); C('발주서', 't'); C(''); C(''); C(''); C(''); C('<span>✉ 메일</span>', 'bt');
      H('3'); C(''); C(''); C(`발주일 ${pmToday()} · ${pmEsc(v.name)} 귀중`); C(''); C(''); C(''); C(''); C('');
      H('4'); C(''); C(''); C(`${pmEsc(pmOrg())}${pmMe() ? ' · 담당 ' + pmEsc(pmMe()) : ''}`); C(''); C(''); C(''); C(''); C('');
      H('5'); C(''); ['No', '물품명', '규격', '수량', '단위', '비고'].forEach(t => C(t, 'th')); C('');
      rows.forEach((i, k) => { H(String(6 + k)); C(''); C(String(k + 1), 'td'); C(pmEsc(i.name), 'td'); C(pmEsc(i.spec), 'td'); C(pmFmt(pmMf.sel[i.id].q), 'td n'); C(pmEsc(i.unit), 'td'); C('', 'td'); C(''); });
      for (let k = rows.length; k < 2; k++) { H(String(6 + k)); C(''); for (let j = 0; j < 6; j++) C('', 'td'); C(''); }
      pmEl('pmMailSheet').innerHTML = cells.join('');
      const to = ((v.mail || {}).to || []).filter(r => r.email);
      pmEl('pmMailOpen').disabled = !rows.length || !to.length; pmEl('pmMailOpen').classList.toggle('opacity-40', !rows.length || !to.length);
      pmEl('pmMailOpen').title = !to.length ? '메일 양식에서 받는 사람을 먼저 넣어 주세요' : !rows.length ? '발주할 물품을 골라 주세요' : '';
    }
    function pmXlMailSheet(wb, v) {
      const m = { ...pmDefaultMail(), ...(v.mail || {}) };
      const ws = wb.addWorksheet('메일발송'); ws.state = 'hidden';
      [10, 30, 3, 10, 30, 3, 12, 60].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      const hd = (ref, val) => { const c = ws.getCell(ref); c.value = val; c.font = { bold: true }; c.fill = xlFill(XL_GREEN); c.alignment = { horizontal: 'center', vertical: 'middle' }; };
      ws.mergeCells('A1:B1'); hd('A1', '수신자'); hd('A2', '담당자'); hd('B2', '메일주소');
      ws.mergeCells('D1:E1'); hd('D1', '참조자'); hd('D2', '담당자'); hd('E2', '메일주소');
      (m.to || []).filter(r => r.email).forEach((r, i) => { ws.getCell(`A${3 + i}`).value = r.name || ''; ws.getCell(`B${3 + i}`).value = r.email; });
      (m.cc || []).filter(r => r.email).forEach((r, i) => { ws.getCell(`D${3 + i}`).value = r.name || ''; ws.getCell(`E${3 + i}`).value = r.email; });
      hd('G1', '메일제목');
      const h1 = ws.getCell('H1'); h1.value = { formula: 'TODAY()' }; h1.numFmt = `yymmdd" ${String(m.subject || '').replace(/["\\]/g, '')}"`; h1.alignment = { horizontal: 'left', vertical: 'middle' };
      ws.mergeCells('G2:G16'); hd('G2', '내용');
      ws.mergeCells('H2:H16'); const h2 = ws.getCell('H2'); h2.value = m.body || ''; h2.alignment = { horizontal: 'left', vertical: 'top', wrapText: true };
      hd('G17', '표간격'); ws.getCell('H17').value = Number(m.gap ?? 10) || 0;
      hd('G18', '표아래간격'); ws.getCell('H18').value = Number(m.gap_bottom ?? 0) || 0;
    }
    async function pmMailDownload() {
      const v = pmVendor(pmMf.vendor); if (!v) return;
      const rows = pmMailRows(); if (!rows.length) { showIosAutoToast('발주할 물품을 골라 주세요.'); return; }
      if (!((v.mail || {}).to || []).some(r => r.email)) { showIosAutoToast('메일 양식에서 받는 사람을 먼저 넣어 주세요.'); return; }
      if (typeof xlFinish !== 'function') { showToastNotification('발주서 엑셀', '엑셀 만들기 기능을 불러오지 못했어요. 새로고침 뒤 다시 해 주세요.', 'warning'); return; }
      showBusy('발주서 엑셀 만드는 중...');
      try {
        await costLoadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
        if (!window.ExcelJS) throw new Error('엑셀 기능을 불러오지 못했어요.');
        const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('발주서', XL_NOGRID);
        [1.5, 6, 30, 24, 9, 7, 18, 10].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
        ws.getRow(2).height = 28;
        ws.mergeCells('B2:G2'); const t = ws.getCell('B2'); t.value = '발주서'; t.font = { bold: true, size: 16 }; t.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.mergeCells('B3:G3'); ws.getCell('B3').value = `발주일 ${pmToday()} · ${v.name} 귀중`;
        ws.mergeCells('B4:G4'); ws.getCell('B4').value = `${pmOrg()}${pmMe() ? ' · 담당 ' + pmMe() : ''}`;
        ['No', '물품명', '규격', '수량', '단위', '비고'].forEach((h, k) => { const c = ws.getRow(5).getCell(2 + k); c.value = h; c.font = { bold: true }; c.fill = xlFill(XL_BLUE1); });
        rows.forEach((i, k) => { const r = ws.getRow(6 + k); r.getCell(2).value = k + 1; r.getCell(3).value = i.name; r.getCell(4).value = i.spec || ''; r.getCell(5).value = pmMf.sel[i.id].q; r.getCell(6).value = i.unit || ''; r.getCell(7).value = ''; r.getCell(5).numFmt = '#,##0'; });
        xlBox(ws, 5, 2, 5 + rows.length, 7);
        rows.forEach((i, k) => { ws.getRow(6 + k).getCell(3).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }; ws.getRow(6 + k).getCell(4).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }; });
        pmXlMailSheet(wb, v);
        await xlFinish(wb, `발주서_${pmFileSafe(v.name)}_${pmYymmdd()}.xlsx`, null, { nsheets: 2, vba: PM_VBA_ORDER,
          buttons: [{ sheet: '발주서', col: 7, row: 1, x1: 4, y1: 4, x2: 64, y2: 32, macro: 'JetteSendMail', text: '✉ 메일', color: '34C759', name: 'JetteMailButton', descr: '메일발송 시트 내용으로 Outlook 메일 보내기' }] });
      } catch (e) {
        console.error('발주서 엑셀 오류:', e); hideBusy();
        showToastNotification('발주서 엑셀', (e && e.message) || '만들지 못했어요.', 'warning'); return;
      }
      hideBusy();
      if (pmEl('pmMailLog').checked) {
        const id = incidentNewId();
        const lines = rows.map(i => ({ item_id: i.id, name: i.name, spec: i.spec, unit: i.unit, qty: pmMf.sel[i.id].q, price: pmItemStat(i).price || 0 }));
        const row = { id, buy_date: pmToday(), vendor_id: v.id, vendor_name: v.name, method: 'mail', buyer: pmMe() || null, link: null, lines, total: lines.reduce((t, l) => t + l.qty * l.price, 0), receipt_id: null, memo: '발주서 엑셀로 메일 발주', created_by: pmMe() || null, updated_at: new Date().toISOString() };
        const res = await dbRun('구매 이력 남기기', async () => { const { error } = await supabaseClient.from(PM_ORDER_TABLE).insert(row); if (error) throw error; });
        if (res.ok) { pmS.orders.push(pmOrderRow({ ...row, created_at: new Date().toISOString() })); pmIndex(); pmRender(); }
      }
      pmCloseM('pmMailModal');
      showToastNotification('발주서 엑셀', "내려받았어요. 엑셀을 열고 '콘텐츠 사용' → '✉ 메일'을 누르면 Outlook으로 보내져요.", 'success');
    }

    // ---------- 이벤트 ----------
    (function pmBind() {
      const on = (id, ev, fn) => { const el = pmEl(id); if (el) el.addEventListener(ev, fn); };
      on('pmTabs', 'click', (e) => { const b = e.target.closest('[data-pmtab]'); if (b) pmSetTab(b.dataset.pmtab); });
      on('pmSearch', 'input', (e) => { pmS.q = e.target.value; pmRenderItems(); });
      on('pmFilter', 'click', (e) => { const b = e.target.closest('[data-pmf]'); if (b) { pmS.filter = b.dataset.pmf; pmRenderItems(); } });
      on('pmHistPeriod', 'click', (e) => { const b = e.target.closest('[data-pmp]'); if (b) { pmS.period = b.dataset.pmp; pmRenderHistory(); } });
      on('pmAddItemBtn', 'click', () => pmOpenItem(null));
      on('pmAddBuyBtn', 'click', () => pmOpenBuy(null));
      on('pmAddVendorBtn', 'click', () => pmOpenVendor(null));
      on('pmModal', 'click', (e) => {
        const t = (s) => e.target.closest(s);
        let x;
        if ((x = t('[data-pm-itph]'))) { pmViewItemPhotos(x.dataset.pmItph); return; }
        if ((x = t('[data-pm-edit-item]'))) { pmOpenItem(x.dataset.pmEditItem); return; }
        if ((x = t('[data-pm-buy-item]'))) { pmOpenBuy(null, x.dataset.pmBuyItem); return; }
        if ((x = t('[data-pm-edit-order]'))) { pmOpenBuy(x.dataset.pmEditOrder); return; }
        if ((x = t('[data-pm-del-order]'))) { pmDeleteOrder(x.dataset.pmDelOrder); return; }
        if ((x = t('[data-pm-edit-vendor]'))) { pmOpenVendor(x.dataset.pmEditVendor); return; }
        if ((x = t('[data-pm-tpl]'))) { pmOpenTpl(x.dataset.pmTpl); return; }
        if ((x = t('[data-pm-mail]'))) { pmOpenMail(x.dataset.pmMail, x.dataset.pmMailItem); return; }
      });
      // 물품 창
      on('pmItMethod', 'click', (e) => { const b = e.target.closest('[data-m]'); if (b) pmSetItMethod(b.dataset.m); });
      on('pmItVendor', 'change', (e) => {
        if (e.target.value !== 'new') return;
        const m = pmIf.method; pmSetItMethod(m);
        pmOpenVendor(null, m === 'shop' ? 'shop' : m, (newId) => pmSetItMethod(m, newId));
      });
      on('pmItLink', 'input', pmShopHint);
      on('pmItPrice', 'input', (e) => { const n = pmNum(e.target.value); e.target.value = n ? pmFmt(n) : ''; });
      on('pmItQty', 'input', (e) => { const n = pmNum(e.target.value); e.target.value = n ? pmFmt(n) : ''; });
      on('pmItUnitIn', 'input', (e) => { pmEl('pmItUnit').textContent = e.target.value.trim() || '개'; });
      on('pmItGrid', 'click', (e) => {
        const d = e.target.closest('[data-pm-itf-del]'); if (d) { e.stopPropagation(); const p = pmIf.photos.splice(+d.dataset.pmItfDel, 1)[0]; if (p && p.path) pmIf.removed.push(p.path, p.thumbPath); pmDrawItPhotos(); return; }
        const v = e.target.closest('[data-pm-itf-view]'); if (v) { const pv = new Map(pmIf.photos.map(p => [p.dataUrl, p.thumb || p.dataUrl])); openPhotoViewer(+v.dataset.pmItfView, pmIf.photos.map(p => p.dataUrl), null, { zoom: true, pv: (u) => pv.get(u) || u, outside: true }); }
      });
      on('pmItPaste', 'click', () => pmEl('pmItPaste').focus());
      on('pmItPickBtn', 'click', () => pmEl('pmItFile').click());
      on('pmItFile', 'change', (e) => { pmAddPhotoFiles(e.target.files); e.target.value = ''; });
      on('pmItSaveBtn', 'click', pmSaveItem);
      on('pmItDelBtn', 'click', pmDeleteItem);
      document.addEventListener('paste', (e) => {
        if (!pmIsOpen('pmItemModal') || pmIsOpen('pmVendorModal')) return;
        const files = [...((e.clipboardData && e.clipboardData.items) || [])].filter(x => x.kind === 'file' && /^image\//.test(x.type)).map(x => x.getAsFile()).filter(Boolean);
        if (!files.length) { if (document.activeElement === pmEl('pmItPaste')) showIosAutoToast('클립보드에 사진이 없어요. 사진을 복사한 뒤 다시 Ctrl+V 해 주세요.'); return; }
        e.preventDefault(); pmAddPhotoFiles(files);
      });
      // 구매 기록 창
      on('pmBuyVendor', 'change', () => { pmDrawBuyLines(); });
      on('pmBuyAddLine', 'click', () => { pmBf.lines.push(pmNewLine(null)); pmDrawBuyLines(); });
      on('pmBuyLines', 'change', (e) => {
        const el = e.target.closest('[data-pm-bl]'); if (!el) return; const l = pmBf.lines[+el.dataset.pmBl]; if (!l) return;
        if (el.dataset.f === 'item') { const it = pmItem(el.value); if (it) { const st = pmItemStat(it); Object.assign(l, { itemId: it.id, name: it.name, spec: it.spec, unit: it.unit, price: st.price || l.price }); } else l.itemId = el.value; pmDrawBuyLines(); }
      });
      on('pmBuyLines', 'input', (e) => {
        const el = e.target.closest('[data-pm-bl]'); if (!el || el.dataset.f === 'item') return; const l = pmBf.lines[+el.dataset.pmBl]; if (!l) return;
        l[el.dataset.f] = pmNum(el.value); el.value = l[el.dataset.f] ? pmFmt(l[el.dataset.f]) : '';
        const amt = el.parentElement.children[3]; if (amt) amt.textContent = pmFmt(l.qty * l.price);
        pmBuyTotals();
      });
      on('pmBuyLines', 'click', (e) => { const d = e.target.closest('[data-pm-bl-del]'); if (d) { pmBf.lines.splice(+d.dataset.pmBlDel, 1); pmDrawBuyLines(); } });
      on('pmBuySaveBtn', 'click', pmSaveBuy);
      // 구매처 · 메일 양식 창
      on('pmVdMethod', 'click', (e) => { const b = e.target.closest('[data-m]'); if (b) pmSetVdMethod(b.dataset.m); });
      on('pmVdSaveBtn', 'click', pmSaveVendor);
      on('pmVdDelBtn', 'click', pmDeleteVendor);
      on('pmTplRows', 'click', (e) => {
        if (e.target.closest('#pmTplAdd')) { pmTplAddRow(); return; }
        const d = e.target.closest('[data-pm-tr-del]'); if (d) { pmTf.rows.splice(+d.dataset.pmTrDel, 1); pmDrawTplRows(); }
      });
      on('pmTplRows', 'change', (e) => { const el = e.target.closest('[data-pm-tr]'); if (!el || el.dataset.pmTr === 'n') return; const r = pmTf.rows[+el.dataset.pmTr]; if (r) { r[el.dataset.f] = el.value.trim(); if (el.dataset.f === 'kind') pmDrawTplRows(); } });
      on('pmTplSave', 'click', pmSaveTpl);
      // 메일 발주 창
      on('pmMailLines', 'change', (e) => { const c = e.target.closest('[data-pm-ms]'); if (c && pmMf.sel[c.dataset.pmMs]) { pmMf.sel[c.dataset.pmMs].on = c.checked; pmDrawMail(); return; } const q = e.target.closest('[data-pm-mq]'); if (q && pmMf.sel[q.dataset.pmMq]) { pmMf.sel[q.dataset.pmMq].q = pmNum(q.value) || 1; pmDrawMail(); } });
      on('pmMailTplBtn', 'click', () => pmOpenTpl(pmMf.vendor));
      on('pmMailOpen', 'click', pmMailDownload);
      on('pmTplReset', 'click', () => { const d = pmDefaultMail(); pmEl('pmTplSubject').value = d.subject; pmEl('pmTplBody').value = d.body; pmEl('pmTplGap').value = d.gap; pmEl('pmTplGapB').value = d.gap_bottom; });
    })();
    // 발주서용 VBA 프로젝트 : 웰스토리 메일(XL_VBA_2)과 같고, JetteMail 모듈이 '웰스토리' 대신 '발주서' 시트를 그림으로 붙임 (소스만 있는 프로젝트 · 엑셀이 열 때 컴파일)
    const PM_VBA_ORDER = '0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAPgADAP7/CQAGAAAAAAAAAAAAAAABAAAAAgAAAAAAAAAAEAAAAQAAAAEAAAD+////AAAAAAAAAAD////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////9/////v///wMAAAAEAAAA/v///wYAAAAHAAAACAAAAAkAAAAKAAAACwAAAAwAAAANAAAADgAAAA8AAAAQAAAAEQAAABIAAAATAAAAFAAAABUAAAAWAAAAFwAAABgAAAAZAAAAGgAAABsAAAAcAAAAHQAAAB4AAAAfAAAAIAAAACEAAAD+////IwAAACQAAAAlAAAAJgAAACcAAAAoAAAAKQAAACoAAAArAAAALAAAAC0AAAAuAAAALwAAADAAAAAxAAAA/v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7////+/////v////7///8CAAAAAwAAAAQAAAAFAAAABgAAAAcAAAD+////CQAAAAoAAAALAAAADAAAAP7///8OAAAADwAAAP7///8RAAAAEgAAAP7///8UAAAAFQAAABYAAAAXAAAAGAAAABkAAAAaAAAAGwAAABwAAAAdAAAAHgAAAB8AAAAgAAAAIQAAACIAAAAjAAAAJAAAACUAAAAmAAAAJwAAACgAAAApAAAAKgAAACsAAAAsAAAALQAAAC4AAAAvAAAAMAAAADEAAAAyAAAAMwAAADQAAAA1AAAANgAAADcAAAA4AAAAOQAAADoAAAA7AAAAPAAAAD0AAAA+AAAAPwAAAEAAAABBAAAAQgAAAEMAAABEAAAARQAAAEYAAABHAAAASAAAAEkAAABKAAAASwAAAEwAAABNAAAATgAAAE8AAAD+////UQAAAFIAAABTAAAAVAAAAFUAAABWAAAAVwAAAFgAAABZAAAAWgAAAFsAAABcAAAAXQAAAF4AAABfAAAAYAAAAGEAAABiAAAAYwAAAGQAAABlAAAAZgAAAGcAAABoAAAAaQAAAGoAAABrAAAAbAAAAG0AAABuAAAA/v///3AAAABxAAAAcgAAAHMAAAB0AAAAdQAAAHYAAAB3AAAAeAAAAP7///96AAAAewAAAP7////+/////v////7////+////UgBvAG8AdAAgAEUAbgB0AHIAeQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABYABQH//////////woAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAiAAAAAB8AAAAAAABWAEIAQQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAABAf//////////CQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP7///8AAAAAAAAAAF8AVgBCAEEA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';
