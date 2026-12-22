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
      for (const id of ['pmTplModal', 'pmVendorModal', 'pmBuyModal', 'pmItemModal', 'pmModal']) if (pmIsOpen(id)) { pmCloseM(id); return; }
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
      if (it.method === 'mail') return `<span class="inline-flex items-center gap-1 text-[12px] font-semibold text-orange-700 min-w-0"><i class="ph-bold ph-envelope-simple text-[13px] flex-shrink-0"></i><span class="truncate">${pmEsc(name)}</span></span>`;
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
            ${v.method === 'mail' ? `<button type="button" data-pm-tpl="${v.id}" class="ios-btn-tap px-2.5 py-1.5 bg-gray-100 text-gray-800 font-semibold rounded-xl text-xs flex items-center space-x-1"><i class="ph-bold ph-gear-six text-sm"></i><span>메일 양식</span></button>` : ''}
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
      on('pmTplReset', 'click', () => { const d = pmDefaultMail(); pmEl('pmTplSubject').value = d.subject; pmEl('pmTplBody').value = d.body; pmEl('pmTplGap').value = d.gap; pmEl('pmTplGapB').value = d.gap_bottom; });
    })();
