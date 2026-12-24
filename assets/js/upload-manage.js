// 업로드 관리 (배차 · 주문 업로드 · 주소 자동 보정 · 연결 확인 · 업로드 이력관리 · 매장정보 / 제품정보 업로드 · 제품정보 검색) — index.html 안에 있던 코드를 그대로 옮김 (내용 변경 없음)
    // ==========================================
    // [배차/주문 업로드 → Supabase] 스피너 + 진행률(%)
    // ==========================================
    // TODO(Supabase 연동 시): 실제 테이블명/컬럼에 맞게 수정하세요.
    const UPLOAD_TABLES = { order: 'order_data', dispatch: 'dispatch_data' };
    // 업로드 양식 정의 (열 순서 = 엑셀에서 복사한 열 순서). k = DB 컬럼명, h = 엑셀 제목, t = 값 형식
    const UPLOAD_SPECS = {
      order: { label: '주문', table: 'order_data', cols: [{k:"delivery_date",h:"배송일",t:"date",req:true},{k:"center_code",h:"센터",t:"code"},{k:"center_name",h:"센터명",t:""},{k:"client_code",h:"고객사코드",t:"code"},{k:"client_name",h:"고객사명",t:""},{k:"store_code",h:"거래처코드",t:"code",req:true},{k:"store_name",h:"거래처명",t:""},{k:"product_code",h:"제품코드",t:"code",req:true},{k:"product_name",h:"제품명",t:""},{k:"business_area",h:"사업영역",t:""},{k:"temperature",h:"온도",t:""},{k:"unit",h:"단위",t:""},{k:"item_designation",h:"품목지정",t:""},{k:"stock_type",h:"재고타입",t:""},{k:"order_qty",h:"주문수량",t:"num"},{k:"ship_qty",h:"출고수량",t:"num"}] },
      dispatch: { label: '배차', table: 'dispatch_data', cols: [{k:"delivery_date",h:"배송일",t:"date",req:true},{k:"center_code",h:"센터",t:"code"},{k:"center_name",h:"센터명",t:""},{k:"business_code",h:"사업자코드",t:"code",req:true},{k:"business_name",h:"사업장명",t:""},{k:"address",h:"주소",t:"address"},{k:"store_phone",h:"매장 전화번호",t:"phones"},{k:"vehicle_no",h:"차량번호",t:""},{k:"driver_name",h:"운전자명",t:""},{k:"driver_phone",h:"기사 전화번호",t:"phone"},{k:"region_type",h:"경남경북구분",t:""},{k:"coord_x",h:"좌표X",t:"num"},{k:"coord_y",h:"좌표Y",t:"num"},{k:"has_key",h:"열쇠유무",t:""},{k:"main_driver",h:"본코스 배송기사",t:""},{k:"main_driver_phone",h:"연락처",t:"phone"},{k:"main_center",h:"메인센터",t:""},{k:"vehicle_type",h:"차량구분",t:""},{k:"sms_template",h:"문자템플릿 양식",t:""},{k:"load_minutes",h:"상하차시간(분)",t:"int"}] }
    };

    // ---------- 업로드 데이터 검증 / 변환 ----------
    const UPLOAD_CODE_RE = /^[A-Za-z0-9_-]+$/;       // 코드: 영문, 숫자, 영문+숫자 (하이픈/밑줄 허용)
    const UPLOAD_PHONE_RE = /^[0-9\-+\s()]+$/;
    const UPLOAD_PHONE_NA = '010-0000-0000(사무실 확인필요)';
    function uploadParseDate(v) {
      let t = String(v || '').trim();
      if (!t) return null;
      if (/^\d{5}$/.test(t)) {                                   // 엑셀 일련번호
        const d = new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000);
        t = d.toISOString().slice(0, 10);
      }
      const m = /^(\d{4})[-./]?\s?(\d{1,2})[-./]?\s?(\d{1,2})\.?$/.exec(t);
      if (!m) return null;
      const y = +m[1], mo = +m[2], d = +m[3];
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    // 엑셀에서 복사한 텍스트(TSV) 분석: 셀 안의 줄바꿈(ALT+ENTER)은 큰따옴표로 감싸져 있으므로 이를 한 칸으로 처리
    function uploadParseTsv(text) {
      const recs = [];
      let row = [], cell = '', inQ = false, line = 1, recLine = 1;
      const pushCell = () => { row.push(cell); cell = ''; };
      const pushRow = () => { pushCell(); recs.push({ line: recLine, cells: row }); row = []; };
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQ) {
          if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
          else { cell += ch; if (ch === '\n') line++; }
        } else if (ch === '"' && cell === '') inQ = true;
        else if (ch === '\t') pushCell();
        else if (ch === '\r') { if (text[i + 1] !== '\n') { pushRow(); line++; recLine = line; } }
        else if (ch === '\n') { pushRow(); line++; recLine = line; }
        else cell += ch;
      }
      if (cell !== '' || row.length) pushRow();
      return recs;
    }
    // ---------- 배차 주소 자동 보정 ----------
    // 지도(TMAP·카카오맵 등) 검색이 되도록 '건물번호'까지만 남기고 상세주소(층/호/상호/괄호/쉼표 뒤)를 제거합니다.
    //  예) 부산광역시 남구 수영로 298번지 21, 3층 (자체)301호(대연동,도네누) → 부산광역시 남구 수영로 298번지 21
    // ※ 지도 서비스에 실제로 조회하는 것은 아닙니다(브라우저에서 키 노출 없이 호출 불가) - 형식 기준 보정입니다.
    // 띄어쓰기 보정: 울산광역시 남구삼산로277번길6-2 → 울산광역시 남구 삼산로 277번길 6-2
    const ADDR_SIDO_FULL = '서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|경기도|강원특별자치도|강원도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|경상북도|경상남도|제주특별자치도|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주';
    function addrFixSpacing(str) {
      let a = String(str || '').replace(/\s+/g, ' ').trim();
      a = a.replace(new RegExp('^(' + ADDR_SIDO_FULL + ')(?!특별시|광역시|특별자치시|특별자치도|도)(?=[가-힣])'), '$1 ');
      const t = a.split(' ');
      for (let i = 1; i < t.length && i <= 3; i++) {
        const m = /^([가-힣]{1,5}?(?:시|군|구))(?=[가-힣0-9]*(?:로|길|동|읍|면|리))([가-힣0-9].*)$/.exec(t[i]);
        if (m && m[2].length >= 3) { t.splice(i, 1, m[1], m[2]); }   // 동대구로·화명신도시로 처럼 도로명 안의 구/시는 나누지 않음
      }
      a = t.join(' ');
      a = a.replace(/([가-힣0-9]) (로|길)(?= |$)/g, '$1$2');          // 이전 버전이 잘못 나눈 '동대구 로' 복구
      a = a.replace(/([로길])(\d)/g, '$1 $2').replace(/(번길)(\d)/g, '$1 $2');
      return a;
    }
    function uploadCleanAddress(raw) {
      const orig = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!orig) return { value: orig, changed: false };
      let a = addrFixSpacing(orig);
      let prev;
      do { prev = a; a = a.replace(/[(（][^()（）]*[)）]/g, ' '); } while (a !== prev);
      a = a.replace(/[(（].*$/, ' ');                 // 닫히지 않은 괄호
      a = a.split(/[,，;、]/)[0];                      // 쉼표 뒤는 상세주소
      a = a.replace(/\s+/g, ' ').trim();
      const t = a.split(' ');
      const NUM = /^\d+(-\d+)?(번지)?$/;
      const ROAD = /^[가-힣0-9]+(로|길)$/;
      const ROADNUM = /^[가-힣0-9]*(로|길)\d+(-\d+)?$/;
      let end = -1;
      for (let i = 1; i < t.length && end < 0; i++) {
        if (ROADNUM.test(t[i])) { end = i; break; }
        if (ROAD.test(t[i]) || /^\d+번길$/.test(t[i])) {
          let j = i + 1;
          while (j < t.length && (/^\d+번길$/.test(t[j]) || ROAD.test(t[j]))) j++;
          if (j < t.length && NUM.test(t[j])) {
            end = j;
            if (/번지$/.test(t[j]) && t[j + 1] && /^\d+(-\d+)?$/.test(t[j + 1])) end = j + 1;
          }
        }
      }
      if (end < 0) {                                   // 지번 주소: ○○동/리 123-4
        for (let i = 2; i < t.length && end < 0; i++) {
          if (/[가-힣0-9]+(동|리|읍|면|가)$/.test(t[i])) {
            let j = i + 1;
            if (t[j] === '산') j++;
            if (j < t.length && NUM.test(t[j])) end = j;
          }
        }
      }
      if (end >= 0) a = t.slice(0, end + 1).join(' ');
      else {                                           // 구조를 못 찾으면 끝의 층/호/동 표기만 제거
        const DETAIL = /^(지하)?B?\d*(층|호|호실)$|^\d+동$|^제?\d+호$/;
        while (t.length > 2 && DETAIL.test(t[t.length - 1])) t.pop();
        a = t.join(' ');
      }
      return { value: a, changed: a !== orig };
    }
    function uploadNormalize(kind, rawText) {
      const spec = UPLOAD_SPECS[kind], n = spec.cols.length;
      const rows = [], errors = [];
      let header = false, adjusted = 0;
      uploadParseTsv(rawText).forEach(rec => {
        if (rec.cells.every(c => !String(c).trim())) return;
        const lineNo = rec.line;
        let cells = rec.cells.map(c => String(c).trim());
        if (rows.length === 0 && !header && cells[0] === spec.cols[0].h) { header = true; return; }   // 제목 행 자동 제외
        if (cells.length > n) {
          if (cells.slice(n).some(c => c !== '')) { errors.push({ row: lineNo, col: '', msg: `열이 ${cells.length}개입니다. ${spec.label} 양식은 ${n}개 열이어야 합니다.`, val: '' }); return; }
          cells = cells.slice(0, n);
        }
        while (cells.length < n) cells.push('');
        const obj = { row_no: lineNo };
        let bad = false;
        spec.cols.forEach((c, i) => {
          let v = cells[i];
          const fail = msg => { errors.push({ row: lineNo, col: c.h, msg, val: v }); bad = true; };
          if (v === '') {
            if (c.req) fail('값이 비어 있습니다');
            obj[c.k] = null; if (c.t === 'phones') obj[c.k + '2'] = null; if (c.t === 'address') obj.address_raw = null; return;
          }
          // 엑셀 오류값 #N/A 는 사무실 확인용 번호로 자동 변환 (연락처 열 전체)
          let naFixed = false;
          if ((c.t === 'phone' || c.t === 'phones') && /#N\/A/i.test(v)) { v = v.replace(/#N\/A/gi, UPLOAD_PHONE_NA); naFixed = true; }
          if (c.t === 'date') { const d = uploadParseDate(v); if (!d) fail('날짜 형식이 올바르지 않습니다'); obj[c.k] = d; }
          else if (c.t === 'code') { if (!UPLOAD_CODE_RE.test(v)) fail('코드는 영문/숫자만 가능합니다'); obj[c.k] = v; }
          else if (c.t === 'phone') { if (!naFixed && !UPLOAD_PHONE_RE.test(v)) fail('전화번호 형식이 올바르지 않습니다'); obj[c.k] = v; }
          else if (c.t === 'phones') {
            // 번호가 여러 개면 ( / 또는 셀 안 줄바꿈 ) 첫 번째는 연락처, 두 번째부터는 연락처2
            const parts = v.split(/\s*(?:\/|\r\n|\r|\n)\s*/).map(x => x.trim()).filter(Boolean);
            // 매장 연락처는 번호 개수와 상관없이 설명 문구/특수문자가 있어도 그대로 저장 (사용 방식은 추후 기사 페이지에서 구분)
            obj[c.k] = parts[0] || null;
            obj[c.k + '2'] = parts.length > 1 ? parts.slice(1).join(' / ') : null;
          }
          else if (c.t === 'address') {
            const cl = uploadCleanAddress(v);
            obj[c.k] = cl.value; obj.address_raw = cl.changed ? v : null;
            if (cl.changed) adjusted++;
          }
          else if (c.t === 'num' || c.t === 'int') {
            const num = Number(v.replace(/,/g, ''));
            if (!isFinite(num) || (c.t === 'int' && !Number.isInteger(num))) fail(c.t === 'int' ? '정수만 가능합니다' : '숫자만 가능합니다');
            obj[c.k] = num;
          } else obj[c.k] = v;
        });
        if (!bad) rows.push(obj);
      });
      return { rows, errors, header, adjusted };
    }
    // 입력 오류 안내: 어느 행/열이 왜 틀렸는지 한눈에 보이도록 정리 (값은 따로 표시)
    function uploadShowErrors(label, errors) {
      const SHOW = 30;
      const byCol = {};
      errors.forEach(e => { const k = e.col || '열 개수'; byCol[k] = (byCol[k] || 0) + 1; });
      const chips = Object.entries(byCol).map(([k, n]) => `<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:999px;background:#FFE9E7;color:#D70015;font-size:12px;font-weight:700">${svEsc(k)} ${n}건</span>`).join('');
      const items = errors.slice(0, SHOW).map(e => `
        <div style="padding:8px 0;border-top:1px solid #E5E5EA;text-align:left">
          <div style="font-size:12px;font-weight:700;color:#111">${svEsc(String(e.row))}행${e.col ? ` <span style="color:#6B7280;font-weight:600">›</span> ${svEsc(e.col)}` : ''}</div>
          <div style="font-size:12px;color:#D70015;margin-top:2px">${svEsc(e.msg)}</div>
          ${e.val !== '' && e.val != null ? `<div style="margin-top:3px;font-size:12px;color:#6B7280">입력값 <span style="font-family:ui-monospace,monospace;background:#F2F2F7;padding:1px 6px;border-radius:6px;color:#111;word-break:break-all">${svEsc(String(e.val).replace(/\n/g, '↵'))}</span></div>` : ''}
        </div>`).join('');
      showModal('입력 오류', { html: `${svEsc(label)} 데이터에서 <b>${errors.length}건</b>의 오류를 찾았습니다.<br>수정한 뒤 다시 붙여넣어 주세요.
        <div style="text-align:left;margin-top:8px">${chips}</div>
        <div style="max-height:38vh;overflow-y:auto;margin-top:6px;-webkit-overflow-scrolling:touch">${items}${errors.length > SHOW ? `<div style="padding:8px 0;border-top:1px solid #E5E5EA;font-size:12px;color:#6B7280">… 외 ${errors.length - SHOW}건</div>` : ''}</div>` });
    }

    // ---------- Supabase 연결 상태 / 테스트 ----------
    function updateSupabaseStatus() {
      const dot = document.getElementById('sbStatusDot'), txt = document.getElementById('sbStatusText');
      if (!dot || !txt) return;
      dot.className = `inline-block w-2 h-2 rounded-full ${supabaseClient ? 'bg-[#34C759]' : 'bg-[#FF9500]'}`;
      txt.textContent = supabaseClient ? 'Supabase 설정됨 · 연결 테스트로 확인' : 'Supabase 미설정 (테스트 모드)';
    }
    async function testSupabaseConnection() {
      if (!supabaseClient) {
        showModal('연결 설정 필요', 'SUPABASE_URL / SUPABASE_ANON_KEY를 코드 상단 설정에 입력하면 연결 테스트를 할 수 있습니다.');
        return;
      }
      const results = [];
      let netFail = false;
      for (const t of ['upload_batches', 'order_data', 'dispatch_data']) {
        try {
          const { error, count } = await supabaseClient.from(t).select('*', { count: 'exact', head: true });
          if (error && isNetworkError(error)) netFail = true;
          results.push(error ? `✗ ${t}: ${error.message}` : `✓ ${t} (${(count ?? 0).toLocaleString()}행)`);
        } catch (e) { results.push(`✗ ${t}: ${(e && e.message) || '통신 오류'}`); }
      }
      try {
        const { error } = await supabaseClient.rpc('verify_login', { p_role: 'office', p_password: '' });
        results.push(error ? `✗ verify_login: ${error.message}` : '✓ verify_login 함수');
      } catch (e) { results.push(`✗ verify_login: ${(e && e.message) || '통신 오류'}`); }
      if (netFail) results.push('※ 네트워크 오류: 이 화면(캔버스)에서는 외부 접속이 막혀 있을 수 있습니다. 파일을 내려받아 로컬/호스팅 환경에서 확인하세요.');
      showModal('연결 테스트 결과', { html: `<span style="display:block;text-align:left;font-size:13px;line-height:1.7">${results.map(svEsc).join('<br>')}</span>` });
    }

    const UPLOAD_CHUNK_SIZE = 50;
    let uploadInProgress = false;
    let uploadShownPercent = 0;
    let uploadTargetPercent = 0;
    let uploadAnimTimer = null;

    const progressSpinner = document.getElementById('progressSpinner');
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    function parseUploadRows(rawText) {
      return rawText.split(/\r\n|\r|\n/)
        .filter(line => line.trim().length > 0)
        .map((line, i) => ({ row_no: i + 1, cols: line.split('\t').map(c => c.trim()) }));
    }

    function startUploadProgressAnim() {
      uploadShownPercent = 0;
      uploadTargetPercent = 0;
      setProgress(0);
      if (uploadAnimTimer) clearInterval(uploadAnimTimer);
      uploadAnimTimer = setInterval(() => {
        const diff = uploadTargetPercent - uploadShownPercent;
        if (diff > 0) {
          uploadShownPercent = Math.min(uploadTargetPercent, uploadShownPercent + Math.max(0.6, diff * 0.18));
          setProgress(uploadShownPercent);
        }
      }, 30);
    }

    function stopUploadProgressAnim() {
      if (uploadAnimTimer) { clearInterval(uploadAnimTimer); uploadAnimTimer = null; }
    }

    async function waitUntilShown(percent) {
      while (uploadShownPercent < percent - 0.01) await sleep(30);
    }

    function showProgressModal(color, title, desc) {
      progressPercentText.classList.remove('hidden');
      progressCheckIcon.classList.add('hidden');
      if (progressSpinner) { progressSpinner.classList.remove('hidden'); progressSpinner.style.borderTopColor = color; }
      progressCircle.style.color = color;
      progressBarLine.style.backgroundColor = color;
      progressStatusTitle.textContent = title;
      progressStatusDesc.textContent = desc;
      progressModal.classList.remove('pointer-events-none', 'opacity-0');
      progressModal.classList.add('opacity-100');
      progressModalBox.classList.remove('scale-90');
      progressModalBox.classList.add('scale-100');
    }

    function hideProgressModal() {
      progressModal.classList.remove('opacity-100');
      progressModal.classList.add('opacity-0', 'pointer-events-none');
      progressModalBox.classList.remove('scale-100');
      progressModalBox.classList.add('scale-90');
    }

    // ===== 업로드 전 확인 (경고만 보여주고 저장은 막지 않음 · 서버는 읽기만 함) =====
    // 경고 4가지: 매장정보에 없는 거래처 · 제품정보에 없는 제품(주문) · 지난주 같은 요일 대비 건수 30% 이상 차이 · 같은 배송일 기존 자료 교체
    const UPLOAD_CHECK_DIFF = 0.3;
    function ucDate(d, add) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); if (!m) return null; const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + add)); return t.toISOString().slice(0, 10); }
    async function ucMissing(table, col, codes) {
      const have = new Set();
      for (let i = 0; i < codes.length; i += 200) {
        const part = codes.slice(i, i + 200);
        const { data, error } = await supabaseClient.from(table).select(col).in(col, part);
        if (error) throw error;
        (data || []).forEach(x => have.add(String(x[col])));
      }
      return codes.filter(c => !have.has(c));
    }
    async function ucCount(table, date) {
      const { count, error } = await supabaseClient.from(table).select('id', { count: 'exact', head: true }).eq('delivery_date', date);
      if (error) throw error;
      return count || 0;
    }
    async function uploadCheckWarnings(kind, rows) {
      const out = { warnings: [], total: rows.length, compare: null, replace: 0 };
      if (!supabaseClient) return out;
      const table = UPLOAD_TABLES[kind];
      const codeKey = kind === 'order' ? 'store_code' : 'business_code';
      const nameKey = kind === 'order' ? 'store_name' : 'business_name';
      // 코드마다 첫 행 번호 · 이름 · 나오는 배송일(업로드 이력관리 비고 칸에서 날짜별로 나눠 보여줄 때 씀)
      const pick = (key, nm, list) => { const seen = new Map(); rows.forEach(r => { const c = r[key]; if (c == null || !list.has(String(c))) return; let x = seen.get(String(c)); if (!x) { x = { row: r.row_no, code: String(c), name: r[nm] || '', dates: [] }; seen.set(String(c), x); } if (r.delivery_date && !x.dates.includes(r.delivery_date)) x.dates.push(r.delivery_date); }); return [...seen.values()]; };
      // 1) 매장정보에 없는 거래처
      try {
        const codes = [...new Set(rows.map(r => r[codeKey]).filter(Boolean).map(String))];
        const miss = new Set(await ucMissing('store_master', 'store_code', codes));
        if (miss.size) out.warnings.push({ key: 'store', title: `매장정보에 없는 ${kind === 'order' ? '거래처' : '사업장'} ${miss.size}곳`, items: pick(codeKey, nameKey, miss) });
      } catch (e) { console.warn('업로드 확인(매장) 건너뜀', e); }
      // 2) 제품정보에 없는 제품 (주문만)
      if (kind === 'order') try {
        const codes = [...new Set(rows.map(r => r.product_code).filter(Boolean).map(String))];
        const miss = new Set(await ucMissing('product_master', 'product_code', codes));
        if (miss.size) out.warnings.push({ key: 'product', title: `제품정보에 없는 제품 ${miss.size}개`, items: pick('product_code', 'product_name', miss) });
      } catch (e) { console.warn('업로드 확인(제품) 건너뜀', e); }
      const dates = [...new Set(rows.map(r => r.delivery_date).filter(Boolean))].sort();
      // 3) 건수 비교: 배송일이 하나일 때만, 지난주 같은 요일(없으면 바로 앞 배송일)과 비교
      if (dates.length === 1) try {
        const d = dates[0];
        let base = ucDate(d, -7), baseN = await ucCount(table, base), baseLabel = '지난주 같은 요일';
        if (!baseN) {
          const { data, error } = await supabaseClient.from(table).select('delivery_date').lt('delivery_date', d).order('delivery_date', { ascending: false }).limit(1);
          if (error) throw error;
          base = data && data[0] ? data[0].delivery_date : null; baseN = base ? await ucCount(table, base) : 0; baseLabel = '직전 배송일';
        }
        if (base && baseN) {
          const diff = (rows.length - baseN) / baseN;
          out.compare = { base, baseN, diff, label: baseLabel };
          if (Math.abs(diff) >= UPLOAD_CHECK_DIFF) out.warnings.push({ key: 'count', title: `${baseLabel}(${base})보다 ${diff > 0 ? '많아요' : '적어요'} · ${baseN.toLocaleString()}행 → ${rows.length.toLocaleString()}행`, items: [] });
        }
      } catch (e) { console.warn('업로드 확인(건수) 건너뜀', e); }
      // 4) 같은 배송일 기존 자료 (저장 뒤 교체됨)
      try {
        for (const d of dates) out.replace += await ucCount(table, d);
        if (out.replace) out.warnings.push({ key: 'replace', title: `같은 배송일 기존 자료 ${out.replace.toLocaleString()}행이 새 자료로 바뀌어요`, items: [] });
      } catch (e) { console.warn('업로드 확인(교체) 건너뜀', e); }
      return out;
    }
    // 확인 창: '그대로 올리기' → true, '취소하고 고치기' · 바깥 누름 · Esc → false
    function uploadConfirmModal(label, chk) {
      return new Promise(resolve => {
        const SHOW = 50;
        const pct = chk.compare ? `${chk.compare.diff >= 0 ? '+' : ''}${Math.round(chk.compare.diff * 100)}%` : '-';
        const tile = (t, v, warn) => `<div style="flex:1;min-width:0;padding:10px 6px;border-radius:14px;background:${warn ? '#FFF4E5' : '#F2F2F7'}"><div style="font-size:11px;color:#6B7280">${t}</div><div style="font-size:17px;font-weight:800;color:${warn ? '#C93400' : '#111'};margin-top:2px">${v}</div></div>`;
        const warnBlock = (w, i) => `
          <div style="border-top:1px solid #E5E5EA;padding:9px 0;text-align:left">
            <button type="button" data-uc-toggle="${i}" style="all:unset;cursor:${w.items.length ? 'pointer' : 'default'};display:flex;align-items:center;gap:6px;width:100%;font-size:13px;font-weight:700;color:#C93400">
              <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#FF9500;flex:none"></span><span style="flex:1">${svEsc(w.title)}</span>${w.items.length ? '<span data-uc-arrow style="color:#6B7280;font-weight:600">보기 ›</span>' : ''}
            </button>
            ${w.items.length ? `<div data-uc-list="${i}" style="display:none;margin-top:6px;max-height:22vh;overflow-y:auto;-webkit-overflow-scrolling:touch">${w.items.slice(0, SHOW).map(x => `<div style="display:flex;gap:8px;font-size:12px;padding:3px 0;color:#111"><span style="color:#6B7280;flex:none;width:44px">${svEsc(String(x.row))}행</span><span style="font-family:ui-monospace,monospace;flex:none">${svEsc(x.code)}</span><span style="color:#6B7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${svEsc(x.name)}</span></div>`).join('')}${w.items.length > SHOW ? `<div style="font-size:12px;color:#6B7280;padding-top:4px">… 외 ${w.items.length - SHOW}개</div>` : ''}</div>` : ''}
          </div>`;
        const wrap = document.createElement('div');
        wrap.id = 'uploadCheckModal';
        wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.4)';
        wrap.innerHTML = `
          <div data-uc-box style="background:#fff;border-radius:22px;width:100%;max-width:380px;max-height:86vh;overflow-y:auto;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.25);text-align:center">
            <div style="width:48px;height:48px;margin:0 auto 10px;border-radius:50%;background:#FFF4E5;color:#FF9500;display:flex;align-items:center;justify-content:center"><i class="ph-fill ph-warning text-3xl"></i></div>
            <div style="font-size:17px;font-weight:800;color:#111">업로드 전 확인</div>
            <div style="font-size:13px;color:#6B7280;margin-top:4px">${svEsc(label)} 자료를 저장하기 전에 확인해 주세요.</div>
            <div style="display:flex;gap:6px;margin-top:12px">${tile('올릴 행', chk.total.toLocaleString(), false)}${tile(chk.compare ? (chk.compare.label === '직전 배송일' ? '직전 배송일 대비' : '지난주 대비') : '지난주 대비', pct, !!chk.warnings.find(w => w.key === 'count'))}${tile('바뀔 기존 자료', chk.replace ? chk.replace.toLocaleString() + '행' : '없음', !!chk.replace)}</div>
            <div style="margin-top:12px">${chk.warnings.map(warnBlock).join('')}</div>
            <div style="font-size:12px;color:#6B7280;margin-top:8px">경고는 저장을 막지 않아요.</div>
            <div style="display:flex;gap:8px;margin-top:14px">
              <button type="button" data-uc-cancel style="flex:1;padding:12px 0;border-radius:14px;border:none;background:#F2F2F7;color:#111;font-size:15px;font-weight:700;cursor:pointer">취소하고 고치기</button>
              <button type="button" data-uc-ok style="flex:1;padding:12px 0;border-radius:14px;border:none;background:#007AFF;color:#fff;font-size:15px;font-weight:700;cursor:pointer">그대로 올리기</button>
            </div>
          </div>`;
        const done = ok => { document.removeEventListener('keydown', onKey, true); wrap.remove(); resolve(ok); };
        const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); done(false); } };
        wrap.addEventListener('click', e => {
          if (e.target === wrap || e.target.closest('[data-uc-cancel]')) return done(false);
          if (e.target.closest('[data-uc-ok]')) return done(true);
          const t = e.target.closest('[data-uc-toggle]');
          if (t) { const l = wrap.querySelector(`[data-uc-list="${t.dataset.ucToggle}"]`); if (l) { const open = l.style.display === 'none'; l.style.display = open ? 'block' : 'none'; const a = t.querySelector('[data-uc-arrow]'); if (a) a.textContent = open ? '접기 ‹' : '보기 ›'; } }
        });
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(wrap);
        const ok = wrap.querySelector('[data-uc-ok]'); if (ok) ok.focus();
      });
    }

    // 확인 창에서 '그대로 올리기'를 누른 경우, 매장 · 제품 경고 목록을 업로드 기록(upload_batches.missing)에 같이 남김
    function uploadMissingRecord(chk) {
      if (!chk) return null;
      const get = k => { const w = chk.warnings.find(x => x.key === k); return w ? w.items.map(x => ({ row: x.row, code: x.code, name: x.name, dates: x.dates || [] })) : []; };
      const store = get('store'), product = get('product');
      return store.length || product.length ? { store, product } : null;
    }
    function uploadMissingColGone(e) { const m = String((e && (e.message || e.details)) || ''); return (e && e.code === 'PGRST204') || /missing/.test(m) && /column/i.test(m); }

    async function runUpload(kind) {
      if (uploadInProgress) return;
      const isOrder = kind === 'order';
      const ta = isOrder ? orderDataTextarea : dispatchDataTextarea;
      const stats = isOrder ? orderDataStats : dispatchDataStats;
      const label = isOrder ? '주문' : '배차';
      const color = isOrder ? '#007AFF' : '#34C759';

      const rawText = ta.value.trim();
      if (!rawText) {
        showModal('입력 확인', `${label} 데이터를 붙여넣어 주세요.`);
        return;
      }

      const parsed = uploadNormalize(kind, rawText);
      if (parsed.errors.length) { uploadShowErrors(label, parsed.errors); return; }
      if (parsed.rows.length === 0) { showModal('입력 확인', '업로드할 데이터 행이 없습니다.'); return; }
      const rows = parsed.rows;
      const addrAdjusted = parsed.adjusted || 0;
      let missing = null;                 // 경고를 넘기고 올린 미등록 매장 · 제품 (업로드 이력관리 비고 칸)
      if (supabaseClient) {
        uploadInProgress = true;          // 확인하는 동안 두 번 눌러도 다시 시작하지 않게
        let chk = null;
        showBusy('업로드 전 확인 중...');
        try { chk = await uploadCheckWarnings(kind, rows); } catch (e) { console.warn('업로드 전 확인 건너뜀', e); }
        hideBusy();
        uploadInProgress = false;
        if (chk && chk.warnings.length && !(await uploadConfirmModal(label, chk))) return;
        missing = uploadMissingRecord(chk);
      }
      uploadInProgress = true;
      startUploadProgressAnim();
      showProgressModal(color, `${label} 데이터 업로드 중`, supabaseClient ? 'Supabase에 데이터를 저장하는 중입니다...' : '테스트 모드: Supabase 미연결 (저장 시뮬레이션)');
      uploadTargetPercent = 8;

      try {
        const batchId = 'b' + Date.now();
        let simulate = !supabaseClient;
        let replacedCount = 0, replaceWarn = '';
        if (supabaseClient) try {
          let { error: bErr } = await supabaseClient.from('upload_batches').insert(missing ? { id: batchId, kind, row_count: rows.length, missing } : { id: batchId, kind, row_count: rows.length });
          if (bErr && missing && uploadMissingColGone(bErr)) {   // 서버에 missing 칸이 아직 없으면 기록 없이 그대로 올림
            console.warn('미등록 목록 저장 건너뜀', bErr);
            ({ error: bErr } = await supabaseClient.from('upload_batches').insert({ id: batchId, kind, row_count: rows.length }));
          }
          if (bErr) throw bErr;
          try {
            for (let i = 0; i < rows.length; i += UPLOAD_CHUNK_SIZE) {
              const slice = rows.slice(i, i + UPLOAD_CHUNK_SIZE).map(r => ({ batch_id: batchId, ...r }));
              const { error } = await supabaseClient.from(UPLOAD_TABLES[kind]).insert(slice);
              if (error) throw error;
              uploadTargetPercent = Math.max(uploadTargetPercent, 8 + (Math.min(i + UPLOAD_CHUNK_SIZE, rows.length) / rows.length) * 92);
            }
          } catch (e) {
            // 일부만 저장되는 것을 막기 위해 이번 업로드(배치) 전체 삭제 (FK cascade)
            await supabaseClient.from('upload_batches').delete().eq('id', batchId);
            throw e;
          }
          // 같은 배송일의 이전 업로드는 교체: 새 데이터가 모두 저장된 뒤에만 이전 행을 삭제 (실패해도 기존 데이터는 보존)
          try {
            const table = UPLOAD_TABLES[kind];
            const dates = [...new Set(rows.map(r => r.delivery_date).filter(Boolean))];
            const oldBatches = new Set();
            for (const d of dates) {
              const { data: olds, error: sErr } = await supabaseClient.from(table).select('batch_id').eq('delivery_date', d).neq('batch_id', batchId).limit(100000);
              if (sErr) throw sErr;
              (olds || []).forEach(o => oldBatches.add(o.batch_id));
              const { error: dErr, count } = await supabaseClient.from(table).delete({ count: 'exact' }).eq('delivery_date', d).neq('batch_id', batchId);
              if (dErr) throw dErr;
              replacedCount += count || 0;
            }
            for (const b of oldBatches) {      // 행이 하나도 남지 않은 이전 업로드 기록 정리
              const { count: left } = await supabaseClient.from(table).select('id', { count: 'exact', head: true }).eq('batch_id', b);
              if (!left) await supabaseClient.from('upload_batches').delete().eq('id', b);
            }
          } catch (e) {
            console.warn('이전 업로드 교체 실패', e);
            replaceWarn = '이전 업로드를 정리하지 못해 같은 배송일 데이터가 중복될 수 있습니다. (' + dbErrorMessage(e) + ')';
          }
        } catch (e) {
          if (DEV_OFFLINE_FALLBACK && isNetworkError(e)) {
            simulate = true;   // [DEV 전용] 네트워크 차단 환경 → 저장 시뮬레이션
            showToastNotification('오프라인 테스트 모드', 'Supabase에 연결할 수 없어 저장을 시뮬레이션합니다.', 'info');
          } else throw e;
        }
        if (simulate) {
          const steps = 10;
          for (let i = 1; i <= steps; i++) {
            await sleep(160);
            uploadTargetPercent = Math.max(uploadTargetPercent, 8 + (i / steps) * 92);
          }
        }

        if (kind === 'dispatch') {
          if (supabaseClient && !simulate) { try { await svLoadFromDb(true); } catch (e) { console.warn(e); } }
          else if (typeof svApplyDispatchUpload === 'function') svApplyDispatchUpload(rows);
        }

        uploadTargetPercent = 100;
        await waitUntilShown(100);

        if (progressSpinner) progressSpinner.classList.add('hidden');
        progressPercentText.classList.add('hidden');
        progressCheckIcon.classList.remove('hidden');
        progressStatusTitle.textContent = '업로드 완료';
        progressStatusDesc.textContent = `총 ${rows.length.toLocaleString()}개 행 ${label} 데이터가 정상 반영되었습니다.` + (replacedCount ? ` (같은 배송일 이전 데이터 ${replacedCount.toLocaleString()}행 교체)` : '');
        await sleep(750);

        hideProgressModal();
        // 업로드 완료 후 입력 텍스트 자동 삭제
        ta.value = '';
        stats.textContent = '0행 (0자)';
        stopUploadProgressAnim();
        uploadInProgress = false;

        await sleep(300);
        showModal('저장 완료', addrAdjusted ? { html: `${svEsc(label)} 데이터가 성공적으로 저장되었습니다.<div style="margin-top:8px;padding:8px 10px;border-radius:10px;background:#FFF7E6;color:#8A5A00;font-size:12px;text-align:left">주소 <b>${addrAdjusted}건</b>은 지도 검색이 되도록 상세주소(층/호/상호 등)를 제외하고 저장했습니다. 원본은 DB(address_raw)에 보관됩니다.</div>` } : `${label} 데이터가 성공적으로 저장되었습니다.`);
      } catch (err) {
        console.error('업로드 오류:', err);
        stopUploadProgressAnim();
        hideProgressModal();
        uploadInProgress = false;
        await sleep(300);
        showModal('업로드 실패', { html: `저장 중 오류가 발생했습니다. 입력한 내용은 그대로 유지됩니다.<div style="margin-top:8px;padding:8px 10px;border-radius:10px;background:#FFE9E7;color:#D70015;font-size:12px;text-align:left;word-break:break-all">${svEsc(dbErrorMessage(err))}</div>` });
      }
    }

    function startOrderUploadProcess() { runUpload('order'); }
    function startDispatchUploadProcess() { runUpload('dispatch'); }

    // ==========================================
    // [업로드 관리 > 업로드 이력관리] 배송일별 배차 · 주문 업로드 내역 (최근 날짜가 맨 위)
    // 날짜는 delivery_date 색인으로 한 건씩 건너뛰며 찾고, 건수는 날짜마다 head count 로 셈 (행 전체를 읽지 않음)
    // ==========================================
    const uhx = { at: 0, busy: false, dates: { dispatch: null, order: null }, rows: [] };
    async function uhxDates(kind) {
      const table = UPLOAD_SPECS[kind].table, out = [];
      let last = null;
      for (let i = 0; i < 120; i++) {
        let q = supabaseClient.from(table).select('delivery_date,batch_id').not('delivery_date', 'is', null).order('delivery_date', { ascending: false }).limit(1);
        if (last) q = q.lt('delivery_date', last);
        const { data, error } = await q;
        if (error) throw error;
        if (!data || !data.length) break;
        last = data[0].delivery_date;
        out.push({ date: last, batch: data[0].batch_id || null });
      }
      return out;
    }
    async function uhxPool(jobs, n) {
      let i = 0;
      const run = async () => { while (i < jobs.length) { const k = i++; await jobs[k](); } };
      await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, run));
    }
    async function uhxLoad(force) {
      const body = document.getElementById('uhxBody');
      if (!body || uhx.busy) return;
      if (!force && uhx.at && Date.now() - uhx.at < 60000) { uhxRender(); return; }
      if (!supabaseClient) { body.innerHTML = '<tr><td colspan="4" class="p-6 text-center text-gray-400">서버에 연결되지 않았어요.</td></tr>'; return; }
      uhx.busy = true;
      body.innerHTML = '<tr><td colspan="4" class="p-6 text-center text-gray-400">불러오는 중…</td></tr>';
      try {
        const [dd, od] = await Promise.all([uhxDates('dispatch'), uhxDates('order')]);
        const map = new Map();
        [['dispatch', dd], ['order', od]].forEach(([kind, list]) => list.forEach(x => {
          if (!map.has(x.date)) map.set(x.date, { date: x.date, dispatch: null, order: null });
          map.get(x.date)[kind] = { n: null, batch: x.batch, at: null };
        }));
        uhx.rows = [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
        uhx.dates = { dispatch: dd.map(x => x.date), order: od.map(x => x.date) };
        uhxRender();
        const jobs = [];
        uhx.rows.forEach(r => ['dispatch', 'order'].forEach(kind => { const c = r[kind]; if (c) jobs.push(async () => {
          const { count, error } = await supabaseClient.from(UPLOAD_SPECS[kind].table).select('id', { count: 'exact', head: true }).eq('delivery_date', r.date);
          if (!error) c.n = count || 0;
        }); }));
        await uhxPool(jobs, 4);
        const ids = [...new Set(uhx.rows.flatMap(r => [r.dispatch, r.order].filter(Boolean).map(c => c.batch)).filter(Boolean))];
        if (ids.length) {
          let { data, error } = await supabaseClient.from('upload_batches').select('id,created_at,missing').in('id', ids);
          if (error) ({ data } = await supabaseClient.from('upload_batches').select('id,created_at').in('id', ids));   // missing 칸이 없을 때
          const bm = new Map((data || []).map(b => [b.id, b]));
          uhx.rows.forEach(r => [r.dispatch, r.order].forEach(c => {
            if (!c || !c.batch) return;
            const b = bm.get(c.batch);
            c.at = b ? b.created_at : null;
            c.miss = b ? uhxMissFor(b.missing, r.date) : null;
          }));
          uhxRender();
          await uhxCheckResolved(true);
        }
        uhx.at = Date.now();
      } catch (e) {
        showToastNotification('업로드 이력 불러오기 실패', dbErrorMessage(e), 'warning');
      } finally {
        uhx.busy = false;
        uhxRender();
      }
    }
    // ----- 비고 칸 : 경고를 넘기고 올린 미등록 매장 · 제품 (그 배송일에 나온 것만) -----
    // 해결 = 지금 매장정보(store_master) · 제품정보(product_master)에 그 코드가 있음 (업로드 전 확인과 같은 기준)
    uhx.have = { store: new Set(), product: new Set() };
    uhx.checked = { store: new Set(), product: new Set() };
    function uhxMissFor(m, date) {
      if (!m || typeof m !== 'object') return null;
      const f = list => (Array.isArray(list) ? list : []).filter(x => x && x.code != null && (!Array.isArray(x.dates) || !x.dates.length || x.dates.includes(date)));
      const store = f(m.store), product = f(m.product);
      return store.length || product.length ? { store, product } : null;
    }
    function uhxMissCodes(type, only) {
      const out = new Set();
      uhx.rows.forEach(r => [r.dispatch, r.order].forEach(c => { if (c && c.miss) c.miss[type].forEach(x => out.add(String(x.code))); }));
      return only ? [...out].filter(c => !uhx.checked[type].has(c)) : [...out];
    }
    async function uhxCheckResolved(all) {
      if (!supabaseClient) return;
      for (const [type, table] of [['store', 'store_master'], ['product', 'product_master']]) {
        const codes = uhxMissCodes(type, !all);
        if (!codes.length) continue;
        try {
          const miss = new Set(await ucMissing(table, type === 'store' ? 'store_code' : 'product_code', codes));
          codes.forEach(c => { uhx.checked[type].add(c); if (miss.has(c)) uhx.have[type].delete(c); else uhx.have[type].add(c); });
        } catch (e) { console.warn('미등록 해결 확인 건너뜀', e); }
      }
    }
    function uhxMissCount(miss) {
      const n = type => miss[type].filter(x => !uhx.have[type].has(String(x.code))).length;
      return { store: n('store'), product: n('product'), all: miss.store.length + miss.product.length };
    }
    // 비고 칸은 한 줄 : 매장(배차 · 주문에서 같은 코드는 한 번만) · 제품(주문) 두 개
    function uhxMissCell(r) {
      const out = [];
      ['store', 'product'].forEach(type => {
        const items = uhxMissItems(type, r.date);
        if (!items.length) return;
        const open = items.filter(x => !x.done).length, name = type === 'store' ? '매장' : '제품';
        if (!open) return;                                             // 모두 등록되면 버튼을 감춤 (둘 다면 '-')
        out.push(`<button type="button" onclick="uhxMissOpen('${type}', '${r.date}')" title="누르면 미등록 ${name} 목록을 보고 엑셀로 받을 수 있어요" class="ios-btn-tap inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-bold whitespace-nowrap bg-orange-50 text-[#C93400]">${name} ${open.toLocaleString()}건<i class="ph-bold ph-caret-right text-[11px]"></i></button>`);
      });
      return out.length ? `<div class="flex flex-nowrap items-center justify-center gap-1.5">${out.join('')}</div>` : '<span class="text-gray-300">-</span>';
    }
    // 한 날짜의 미등록 목록 (type: store | product). 같은 코드는 한 번만 (배차 행 우선), 주문에만 있는 매장도 함께
    function uhxMissItems(type, date) {
      const r = uhx.rows.find(x => x.date === date);
      if (!r) return [];
      const seen = new Map();
      ['dispatch', 'order'].forEach(kind => {
        const c = r[kind];
        if (!c || !c.miss) return;
        c.miss[type].forEach(x => {
          const code = String(x.code), up = kind === 'order' ? '주문' : '배차';
          const had = seen.get(code);
          if (had) { if (!had.ups.includes(up)) had.ups.push(up); if (!had.name && x.name) had.name = x.name; return; }
          seen.set(code, { type, up, ups: [up], row: x.row, code, name: x.name || '', done: uhx.have[type].has(code) });
        });
      });
      return [...seen.values()].sort((a, b) => (a.done - b.done) || (a.up === b.up ? 0 : a.up === '배차' ? -1 : 1) || ((+a.row || 0) - (+b.row || 0)));
    }
    async function uhxMissOpen(type, date) {
      document.getElementById('uhxMissModal')?.remove();
      const label = type === 'product' ? '제품' : '매장', reup = type === 'product' ? '주문' : '배차 · 주문';
      const wrap = document.createElement('div');
      wrap.id = 'uhxMissModal';
      wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.4)';
      const paint = (checking) => {
        const items = uhxMissItems(type, date), open = items.filter(x => !x.done).length;
        wrap.innerHTML = `
          <div style="background:#fff;border-radius:22px;width:100%;max-width:560px;max-height:86vh;display:flex;flex-direction:column;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.25)">
            <div style="display:flex;align-items:center;gap:8px">
              <div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:800;color:#111">미등록 ${svEsc(label)} 목록 · ${svEsc(date)}</div>
              <div style="font-size:12px;color:#6B7280;margin-top:2px">${checking ? '등록 여부 확인 중…' : `다시 올릴 것 ${open}건 · 해결 ${items.length - open}건`}</div></div>
              <button type="button" data-mx-close aria-label="닫기" style="width:32px;height:32px;border-radius:50%;border:none;background:#F2F2F7;color:#4B5563;cursor:pointer;flex:none"><i class="ph-bold ph-x"></i></button>
            </div>
            <div style="font-size:12px;color:#6B7280;margin-top:8px;line-height:1.5">업로드할 때 경고를 넘기고 올린 코드예요. ${label}정보에 등록하면 '해결'로 바뀌어요. 등록한 뒤 이 날짜의 ${svEsc(reup)} 자료를 다시 올려 주세요.</div>
            <div style="flex:1;min-height:0;overflow:auto;margin-top:10px;border:1px solid #E5E5EA;border-radius:14px">
              <table style="width:100%;border-collapse:collapse;font-size:12px">
                <thead><tr style="background:#F9FAFB;color:#6B7280;text-align:left">${['업로드', '행', '코드', '이름', '상태'].map(h => `<th style="padding:7px 8px;font-weight:700;position:sticky;top:0;background:#F9FAFB;white-space:nowrap">${h}</th>`).join('')}</tr></thead>
                <tbody>${items.length ? items.map(x => `<tr style="border-top:1px solid #F2F2F7;${x.done ? 'color:#9CA3AF' : 'color:#111'}"><td style="padding:6px 8px;white-space:nowrap">${svEsc(x.ups.join(' · '))}</td><td style="padding:6px 8px;white-space:nowrap">${svEsc(String(x.row ?? ''))}행</td><td style="padding:6px 8px;font-family:ui-monospace,monospace;white-space:nowrap">${svEsc(x.code)}</td><td style="padding:6px 8px;word-break:break-all">${svEsc(x.name)}</td><td style="padding:6px 8px;white-space:nowrap;font-weight:700;color:${x.done ? '#248A3D' : '#C93400'}">${checking ? '…' : x.done ? '해결' : '미등록'}</td></tr>`).join('') : '<tr><td colspan="5" style="padding:20px;text-align:center;color:#9CA3AF">목록이 없어요.</td></tr>'}</tbody>
              </table>
            </div>
            <div style="display:flex;gap:8px;margin-top:12px">
              <button type="button" data-mx-close style="flex:1;padding:11px 0;border-radius:14px;border:none;background:#F2F2F7;color:#111;font-size:14px;font-weight:700;cursor:pointer">닫기</button>
              <button type="button" data-mx-xlsx ${items.length ? '' : 'disabled'} style="flex:1;padding:11px 0;border-radius:14px;border:none;background:#34C759;color:#fff;font-size:14px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px"><i class="ph-bold ph-file-xls"></i>엑셀 받기</button>
            </div>
          </div>`;
      };
      const done = () => { document.removeEventListener('keydown', onKey, true); wrap.remove(); };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); done(); } };
      wrap.addEventListener('click', e => {
        if (e.target === wrap || e.target.closest('[data-mx-close]')) return done();
        if (e.target.closest('[data-mx-xlsx]')) uhxMissExcel(type, date);
      });
      document.addEventListener('keydown', onKey, true);
      paint(true);
      document.body.appendChild(wrap);
      await uhxCheckResolved(true);          // 창을 열 때마다 지금 등록 상태로 다시 확인
      if (document.body.contains(wrap)) paint(false);
      uhxRender();
    }
    // 제품 목록 엑셀 : 고객사 코드 · 고객사명을 D · E 칸에 넣음 (그 날 주문 자료에서 찾음).
    // 한 제품이 여러 고객사에서 나왔으면 고객사마다 한 줄 (행 = 그 고객사의 첫 행)
    async function uhxMissClients(date, codes) {
      const r = uhx.rows.find(x => x.date === date), batch = r && r.order && r.order.batch;
      const out = new Map();
      if (!supabaseClient || !codes.length) return out;
      for (let i = 0; i < codes.length; i += 150) {
        const part = codes.slice(i, i + 150);
        for (let from = 0; ; from += 1000) {
          let q = supabaseClient.from('order_data').select('product_code,client_code,client_name,row_no').eq('delivery_date', date).in('product_code', part);
          if (batch) q = q.eq('batch_id', batch);
          const { data, error } = await q.order('row_no').range(from, from + 999);
          if (error) throw error;
          (data || []).forEach(x => {
            const code = String(x.product_code), key = String(x.client_code || '') + '|' + String(x.client_name || '');
            if (!out.has(code)) out.set(code, new Map());
            const m = out.get(code);
            if (!m.has(key)) m.set(key, { code: x.client_code || '', name: x.client_name || '', row: x.row_no });
          });
          if (!data || data.length < 1000) break;
        }
      }
      return out;
    }
    async function uhxMissExcel(type, date) {
      const items = uhxMissItems(type, date);
      if (!items.length) return;
      if (typeof XLSX === 'undefined') { showModal('엑셀 받기', '엑셀 도구를 불러오지 못했어요. 새로고침 뒤 다시 눌러 주세요.'); return; }
      const label = type === 'product' ? '제품' : '매장';
      const state = x => x.done ? '해결' : '미등록';
      let aoa, cols;
      if (type === 'product') {
        let cl = new Map();
        showBusy('고객사 찾는 중...');
        try { cl = await uhxMissClients(date, items.map(x => x.code)); } catch (e) { console.warn('고객사 찾기 건너뜀', e); showToastNotification('엑셀 받기', '고객사를 찾지 못해 고객사 칸은 비워 둘게요.', 'warning'); }
        hideBusy();
        aoa = [['배송일', '구분', '업로드', '고객사코드', '고객사명', '행', '코드', '이름', '상태']];
        items.forEach(x => {
          const cs = cl.get(x.code) ? [...cl.get(x.code).values()] : [];
          if (!cs.length) aoa.push([date, label, x.ups.join(' · '), '', '', x.row ?? '', x.code, x.name, state(x)]);
          else cs.forEach(c => aoa.push([date, label, x.ups.join(' · '), c.code, c.name, c.row ?? x.row ?? '', x.code, x.name, state(x)]));
        });
        cols = [{ wch: 11 }, { wch: 6 }, { wch: 10 }, { wch: 12 }, { wch: 20 }, { wch: 6 }, { wch: 14 }, { wch: 36 }, { wch: 8 }];
      } else {
        aoa = [['배송일', '구분', '업로드', '행', '코드', '이름', '상태']].concat(items.map(x => [date, label, x.ups.join(' · '), x.row ?? '', x.code, x.name, state(x)]));
        cols = [{ wch: 11 }, { wch: 6 }, { wch: 10 }, { wch: 6 }, { wch: 14 }, { wch: 36 }, { wch: 8 }];
      }
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = cols;
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, '미등록 목록');
      XLSX.writeFile(wb, `미등록_${label}_${date}.xlsx`);
    }
    function uhxRender() {
      const body = document.getElementById('uhxBody');
      if (!body) return;
      const meta = document.getElementById('uhxMeta');
      if (meta) meta.textContent = uhx.rows.length ? `보관 중인 배송일 ${uhx.rows.length}일 · 최근 날짜가 맨 위` : '배송일별 배차 · 주문 업로드 내역 (최근 날짜가 맨 위)';
      if (!uhx.rows.length) { if (!uhx.busy) body.innerHTML = '<tr><td colspan="4" class="p-6 text-center text-gray-400">업로드된 배차 · 주문 자료가 없어요.</td></tr>'; return; }
      const wd = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}(${'일월화수목금토'[new Date(+m[1], +m[2] - 1, +m[3]).getDay()]})` : svEsc(d); };
      const at = (t) => { const d = t ? new Date(t) : null; return d && !isNaN(d) ? `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 올림` : ''; };
      const cell = (kind, r) => {
        const c = r[kind];
        if (!c) return '<span class="text-gray-300">-</span>';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return c.n == null ? '…' : `${c.n.toLocaleString()}건`;
        return `<button type="button" onclick="uhxOpen('${kind}', '${r.date}')" class="ios-btn-tap inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-blue-50 text-[#0A63D6] text-[13px] font-bold">${c.n == null ? '…' : c.n.toLocaleString() + '건'}<i class="ph-bold ph-caret-right text-xs"></i></button>`
          + (c.at ? `<div class="text-[12px] text-gray-400 mt-0.5">${at(c.at)}</div>` : '');
      };
      body.innerHTML = uhx.rows.map(r => `<tr><td class="font-bold text-gray-900 whitespace-nowrap">${wd(r.date)}</td><td>${cell('dispatch', r)}</td><td>${cell('order', r)}</td><td>${uhxMissCell(r)}</td></tr>`).join('');
    }
    function uhxOpen(kind, date) {
      const m = document.getElementById('svHistModal');
      m.classList.remove('opacity-0', 'pointer-events-none'); m.classList.add('opacity-100');
      svHist.dates = { dispatch: uhx.dates.dispatch ? uhx.dates.dispatch.slice() : null, order: uhx.dates.order ? uhx.dates.order.slice() : null };
      svHist.pick = date;
      svHistSwitch(kind, true);
    }

    function showUploadManageView() {
      if (!(typeof navCanAny === 'function' ? navCanAny('menu-up-') : (isLoggedIn && currentRole === 'office'))) return;
      mainScrollArea.classList.add('hidden');
      homeFooterBar.classList.add('hidden');
      palletViewArea.classList.add('hidden');
      contactsViewArea.classList.add('hidden');
      uploadHistoryViewArea.classList.add('hidden');
      document.getElementById('sectionVehicleViewArea').classList.add('hidden');
      document.getElementById('specialNotesViewArea').classList.add('hidden');
      document.getElementById('issueSheetViewArea').classList.add('hidden');
      document.getElementById('safetyViewArea').classList.add('hidden');
      document.getElementById('costViewArea').classList.add('hidden');
      document.querySelectorAll('main[id$="ViewArea"]').forEach(m => m.classList.add('hidden'));   // 다른 화면 모두 숨김 (화면 겹침 방지)
      document.getElementById('uploadManageViewArea').classList.remove('hidden');
      headerPageTitle.textContent = '업로드 관리';
    }
    updateSupabaseStatus();
    function switchUploadManageTab(tab) {
      [['dispatch', 'Dispatch'], ['order', 'Order'], ['store', 'Store'], ['product', 'Product'], ['history', 'History']].forEach(([k, id]) => {
        document.getElementById('tabUpload' + id).classList.toggle('active', tab === k);
        document.getElementById('paneUpload' + id).classList.toggle('hidden', tab !== k);
      });
      if (tab === 'store') muRefreshMeta('Store');
      if (tab === 'product') muRefreshMeta('Product');
      if (tab === 'history') uhxLoad();
    }
    // 매장정보 / 제품정보 업로드 : 임시 화면 (저장하지 않음 · 추후 디자인 예정)
    function uploadTempStats(key) {
      muFile[key] = null;
      const t = document.getElementById('upload' + key + 'Textarea').value;
      const n = t.trim() ? t.trim().split(/\r?\n/).length : 0;
      document.getElementById('upload' + key + 'Stats').textContent = `${n.toLocaleString()}행 (${t.length.toLocaleString()}자)`;
    }
    // ===== 매장정보 / 제품정보 업로드 (Supabase store_master · product_master · 누적 + 같은 키는 덮어쓰기) =====
    const MU_SPECS = {
      Store: { label: '매장정보', table: 'store_master', conflict: 'client_code,store_code', first: '고객사코드',
        cols: ['client_code', 'client_name', 'store_code', 'store_name', 'address'], req: ['store_code'], key: r => r.client_code + '|' + r.store_code },
      Product: { label: '제품정보', table: 'product_master', conflict: 'product_code,client', first: '제품코드',
        cols: ['product_code', 'product_name', 'item_designation', 'client', 'temperature', 'stock_type', 'unit'], req: ['product_code'], key: r => r.product_code + '|' + r.client }
    };
    const muFile = { Store: null, Product: null };      // 파일로 읽은 행 (붙여넣기 대신)
    async function muRefreshMeta(key) {
      const el = document.getElementById('mu' + key + 'Meta'); if (!el || !supabaseClient) return;
      const { count, error } = await supabaseClient.from(MU_SPECS[key].table).select('id', { count: 'exact', head: true });
      el.textContent = error ? "서버에 표가 없습니다 · '제품_매장정보_DB.sql' 실행 필요" : `현재 등록 ${Number(count || 0).toLocaleString()}건 · 누적 관리`;
    }
    function muPickFile(key, input) {
      const f = input.files && input.files[0]; input.value = '';
      if (!f) return;
      if (typeof XLSX === 'undefined') { showToastNotification('파일 오류', '엑셀 기능을 불러오지 못했습니다.', 'warning'); return; }
      showBusy('파일 읽는 중...');
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const wb = /\.(csv|txt)$/i.test(f.name) ? XLSX.read(new TextDecoder('utf-8').decode(new Uint8Array(rd.result)), { type: 'string', raw: true }) : XLSX.read(rd.result, { type: 'array' });
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
          muFile[key] = rows;
          document.getElementById('upload' + key + 'Textarea').value = `[파일] ${f.name}\n${rows.length.toLocaleString()}행을 읽었습니다. '업로드'를 누르세요.\n\n` + rows.slice(0, 8).map(r => r.join('\t')).join('\n') + (rows.length > 8 ? '\n…' : '');
          document.getElementById('upload' + key + 'Stats').textContent = `${rows.length.toLocaleString()}행 (파일)`;
        } catch (e) { showToastNotification('파일 오류', '파일을 읽지 못했습니다: ' + (e.message || e), 'warning'); }
        hideBusy();
      };
      rd.onerror = () => { hideBusy(); showToastNotification('파일 오류', '파일을 읽지 못했습니다.', 'warning'); };
      rd.readAsArrayBuffer(f);
    }
    async function muUpload(key) {
      const spec = MU_SPECS[key];
      if (!supabaseClient) { showToastNotification('연결 필요', 'Supabase에 연결되어 있지 않습니다.', 'warning'); return; }
      let grid = muFile[key];
      if (!grid) {
        const text = document.getElementById('upload' + key + 'Textarea').value;
        grid = text.replace(/\r/g, '').split('\n').filter(l => l.trim()).map(l => l.split('\t'));
      }
      if (!grid.length) { showModal('입력 확인', `${spec.label} 데이터를 붙여넣거나 파일을 선택해 주세요.`); return; }
      if (String(grid[0][0] || '').trim() === spec.first) grid = grid.slice(1);           // 제목 행 건너뜀
      const byKey = new Map(), errors = [];
      grid.forEach((cells, i) => {
        if (!cells.some(c => String(c ?? '').trim())) return;
        const r = {};
        spec.cols.forEach((k, j) => { r[k] = String(cells[j] ?? '').trim(); });
        const miss = spec.req.filter(k => !r[k]);
        if (miss.length) { errors.push(i + 1); return; }
        byKey.set(spec.key(r), r);                       // 같은 파일 안에서 키가 겹치면 아래쪽 행 사용
      });
      const rows = [...byKey.values()];
      if (!rows.length) { showModal('입력 확인', `업로드할 행이 없습니다.${errors.length ? ` (${spec.label === '제품정보' ? '제품코드' : '거래처코드'}가 빈 행 ${errors.length}개)` : ''}`); return; }
      const before = await supabaseClient.from(spec.table).select('id', { count: 'exact', head: true });
      if (before.error) { showModal('업로드 실패', { html: `서버에 ${spec.label} 표가 없습니다. Supabase SQL Editor에서 <b>제품_매장정보_DB.sql</b> 을 먼저 실행해 주세요.<div style="margin-top:6px;font-size:12px;color:#D70015">${svEsc(dbErrorMessage(before.error))}</div>` }); return; }
      const CH = 1000, now = new Date().toISOString();
      let done = 0;
      showBusy(`${spec.label} 업로드 중... 0 / ${rows.length.toLocaleString()}`);
      try {
        for (let i = 0; i < rows.length; i += CH) {
          const slice = rows.slice(i, i + CH).map(r => ({ ...r, updated_at: now }));
          const { error } = await supabaseClient.from(spec.table).upsert(slice, { onConflict: spec.conflict });
          if (error) throw error;
          done += slice.length;
          document.getElementById('busyOverlayText').textContent = `${spec.label} 업로드 중... ${done.toLocaleString()} / ${rows.length.toLocaleString()}`;
        }
      } catch (e) {
        hideBusy();
        showModal('업로드 실패', { html: `${done.toLocaleString()}행까지 저장된 뒤 오류가 발생했습니다. 다시 업로드하면 같은 키는 덮어쓰므로 중복되지 않습니다.<div style="margin-top:8px;padding:8px 10px;border-radius:10px;background:#FFE9E7;color:#D70015;font-size:12px;text-align:left;word-break:break-all">${svEsc(dbErrorMessage(e))}</div>` });
        muRefreshMeta(key);
        return;
      }
      hideBusy();
      const after = await supabaseClient.from(spec.table).select('id', { count: 'exact', head: true });
      const added = Math.max(0, (after.count || 0) - (before.count || 0));
      clearUploadText('upload' + key + 'Textarea', 'upload' + key + 'Stats'); muFile[key] = null;
      muRefreshMeta(key);
      try { isState.cache.store.clear(); isState.cache.product.clear(); } catch (e) {}
      showModal('저장 완료', { html: `${svEsc(spec.label)} <b>${rows.length.toLocaleString()}건</b>을 반영했습니다.<div style="margin-top:8px;font-size:13px;text-align:left;line-height:1.7">· 신규 등록 <b>${added.toLocaleString()}건</b><br>· 기존 정보 덮어쓰기 <b>${(rows.length - added).toLocaleString()}건</b>${errors.length ? `<br>· 코드가 비어 제외 <b>${errors.length}건</b>` : ''}${grid.length - errors.length > rows.length ? `<br>· 같은 파일 안 중복 정리 <b>${(grid.length - errors.length - rows.length).toLocaleString()}건</b>` : ''}</div>` });
    }
    // ===== 매장정보 검색 (store_master) : 매장코드 · 매장명 (제품정보 검색과 같은 방식, 비슷한 이름 추천) =====
    const msSt = { seq: 0, timer: null };
    function msSearchSoon() { clearTimeout(msSt.timer); msSt.timer = setTimeout(msSearch, 250); }
    async function msSearch() {
      const list = isEl('msList'), info = isEl('msInfo'); if (!list || !info || !supabaseClient) return;
      const kw = mpClean(isEl('msQ').value);
      const seq = ++msSt.seq;
      if (!kw) { list.innerHTML = ''; info.textContent = '매장코드나 매장명을 입력하세요. 이름이 비슷한 매장도 추천해요.'; return; }
      const COLS = 'id,client_code,client_name,store_code,store_name,address';
      let rows = [], similar = false;
      try {
        const words = kw.split(' ').filter(Boolean), pat = '%' + words.join('%') + '%';
        const r = await supabaseClient.from('store_master').select(COLS).or(`store_code.ilike.%${kw}%,store_name.ilike.${pat}`).order('store_name').limit(100);
        rows = r.data || [];
        if (!rows.length) {                                            // 비슷한 이름 추천 : 낱말 하나씩 · 두 글자씩 나눠 찾고 많이 겹치는 순으로
          const parts = [...new Set(words.flatMap(w => w.length > 2 ? [w, ...Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))] : [w]))].filter(x => x.length >= 2 || /\d/.test(x)).slice(0, 12);
          if (parts.length) {
            const r2 = await supabaseClient.from('store_master').select(COLS).or(parts.map(x => `store_name.ilike.%${x}%`).join(',')).limit(300);
            const score = (n) => parts.reduce((a, x) => a + (String(n || '').includes(x) ? x.length : 0), 0);
            rows = (r2.data || []).map(x => [x, score(x.store_name)]).sort((a, b) => b[1] - a[1]).slice(0, 50).map(a => a[0]);
            similar = rows.length > 0;
          }
        }
      } catch (e) { rows = []; }
      if (seq !== msSt.seq) return;
      info.textContent = rows.length ? `${similar ? '딱 맞는 매장이 없어 비슷한 매장을 추천해요 · ' : ''}${rows.length >= 100 ? '100건 이상 · 검색어를 더 입력해 주세요' : rows.length + '건'}` : '찾는 매장이 없어요.';
      list.innerHTML = rows.map(r => `<div class="flex items-center gap-2 px-2 py-1.5 border-t border-gray-100 text-[12px]">
          <span class="flex-none font-mono text-[12px] text-[#007AFF]">${svEsc(r.store_code || '')}</span>
          <span class="flex-1 min-w-0 truncate font-semibold text-gray-900">${svEsc(r.store_name || '')}</span>
          <span class="flex-none text-[12px] text-gray-500 truncate max-w-[45%]" title="${svEsc([r.client_name, r.address].filter(Boolean).join(' · '))}">${svEsc([r.client_name, r.address].filter(Boolean).join(' · '))}</span></div>`).join('');
    }
    // ===== 제품정보 검색 · 추천 · 수정 (product_master) =====
    const mpSt = { seq: 0, timer: null, rows: [] };
    const MP_FIELDS = [['product_code', '제품코드'], ['product_name', '제품명'], ['item_designation', '품목지정'], ['client', '고객사'], ['temperature', '온도구분'], ['stock_type', '재고타입'], ['unit', '단위']];
    function mpClean(v) { return String(v || '').replace(/[,()"\\%_*]/g, ' ').replace(/\s+/g, ' ').trim(); }
    function mpSearchSoon() { clearTimeout(mpSt.timer); mpSt.timer = setTimeout(mpSearch, 250); }
    async function mpSearch() {
      const list = isEl('mpList'), info = isEl('mpInfo'); if (!list || !supabaseClient) return;
      const cli = mpClean(isEl('mpQClient').value), kw = mpClean(isEl('mpQ').value);
      const seq = ++mpSt.seq;
      if (!cli && !kw) { list.innerHTML = ''; info.textContent = '고객사를 입력하면 그 고객사 제품 중에서만 찾아요. 이름이 비슷한 제품도 추천해요.'; return; }
      const COLS = 'id,product_code,product_name,item_designation,client,temperature,stock_type,unit';
      const base = () => { let q = supabaseClient.from('product_master').select(COLS); if (cli) q = q.ilike('client', '%' + cli + '%'); return q; };
      let rows = [], similar = false;
      try {
        if (!kw) { const r = await base().order('product_name').limit(100); rows = r.data || []; }
        else {
          const words = kw.split(' ').filter(Boolean), pat = '%' + words.join('%') + '%';
          const ors = [`product_code.ilike.%${kw}%`, `product_name.ilike.${pat}`]; if (!cli) ors.push(`client.ilike.%${kw}%`);
          const r = await base().or(ors.join(',')).limit(100); rows = r.data || [];
          if (!rows.length) {                                          // 비슷한 이름 추천 : 낱말 하나씩 · 두 글자씩 나눠 찾고 많이 겹치는 순으로
            const parts = [...new Set(words.flatMap(w => w.length > 2 ? [w, ...Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))] : [w]))].filter(x => x.length >= 2 || /\d/.test(x)).slice(0, 12);
            if (parts.length) {
              const r2 = await base().or(parts.map(x => `product_name.ilike.%${x}%`).join(',')).limit(300);
              const score = (n) => parts.reduce((a, x) => a + (String(n || '').includes(x) ? x.length : 0), 0);
              rows = (r2.data || []).map(x => [x, score(x.product_name)]).sort((a, b) => b[1] - a[1]).slice(0, 50).map(a => a[0]);
              similar = rows.length > 0;
            }
          }
        }
      } catch (e) { rows = []; }
      if (seq !== mpSt.seq) return;
      mpSt.rows = rows;
      info.textContent = rows.length ? `${similar ? '딱 맞는 제품이 없어 비슷한 제품을 추천해요 · ' : ''}${rows.length >= 100 ? '100건 이상 · 검색어를 더 입력해 주세요' : rows.length + '건'}${cli ? ` · 고객사 '${cli}' 안에서` : ''}` : `찾는 제품이 없어요${cli ? ` (고객사 '${cli}' 안에서)` : ''}.`;
      list.innerHTML = rows.map((r, i) => `<div class="flex items-center gap-2 px-2 py-1.5 border-t border-gray-100 text-[12px]">
          <span class="flex-none font-mono text-[12px] text-[#007AFF]">${svEsc(r.product_code || '')}</span>
          <span class="flex-1 min-w-0 truncate font-semibold text-gray-900">${svEsc(r.product_name || '')}</span>
          <span class="flex-none text-[12px] text-gray-500 truncate max-w-[40%]">${svEsc([r.client, r.temperature, r.stock_type, r.unit].filter(Boolean).join(' · '))}</span>
          <button type="button" onclick="mpOpenEdit(${i})" class="flex-none ios-btn-tap px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[#007AFF] text-[12px] font-bold">수정</button></div>`).join('');
    }
    function mpModalEl() {
      let m = isEl('mpEditModal'); if (m) return m;
      m = document.createElement('div'); m.id = 'mpEditModal';
      m.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.4);display:none;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = `<div style="background:#fff;border-radius:24px;width:100%;max-width:440px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden" class="shadow-2xl">
          <div class="px-5 pt-4 pb-3 border-b border-gray-100 flex items-center gap-2"><h3 class="text-[15px] font-bold text-gray-900 flex-1">제품정보 수정</h3><button type="button" onclick="mpCloseEdit()" class="w-8 h-8 rounded-full bg-gray-100 text-gray-600"><i class="ph-bold ph-x"></i></button></div>
          <div class="px-5 py-4 space-y-2.5" style="overflow-y:auto">${MP_FIELDS.map(([k, h]) => `<div><div class="text-[12px] font-bold text-gray-600 mb-1">${h}${k === 'product_code' ? ' <span class="text-[#FF3B30]">*</span>' : ''}</div><input id="mpE_${k}" autocomplete="off" style="display:block;width:100%" class="px-3 py-2 rounded-xl bg-white border border-gray-200 text-[13px]"></div>`).join('')}
            <div class="text-[12px] text-gray-400">제품코드 + 고객사가 다른 제품과 같아지면 저장할 수 없어요.</div></div>
          <div class="px-5 py-3 border-t border-gray-100 flex gap-2">
            <button type="button" onclick="mpCloseEdit()" class="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-[14px] font-bold">취소</button>
            <button type="button" onclick="mpSaveEdit()" class="flex-[2] py-2.5 rounded-xl bg-[#007AFF] text-white text-[14px] font-bold">저장</button>
          </div></div>`;
      xlModalGuard(m, mpCloseEdit);
      document.body.appendChild(m);
      return m;
    }
    function mpOpenEdit(i) {
      const r = mpSt.rows[i]; if (!r) return;
      const m = mpModalEl(); m.dataset.id = r.id;
      MP_FIELDS.forEach(([k]) => { isEl('mpE_' + k).value = r[k] || ''; });
      m.style.display = 'flex'; setTimeout(() => isEl('mpE_product_name').focus(), 30);
    }
    function mpCloseEdit() { const m = isEl('mpEditModal'); if (m) m.style.display = 'none'; }
    async function mpSaveEdit() {
      const m = isEl('mpEditModal'); if (!m || !supabaseClient) return;
      const v = {}; MP_FIELDS.forEach(([k]) => { v[k] = isEl('mpE_' + k).value.trim(); });
      if (!v.product_code) { showToastNotification('입력 확인', '제품코드는 비워 둘 수 없어요.', 'warning'); return; }
      showBusy('제품정보 저장 중...');
      const { error } = await supabaseClient.from('product_master').update({ ...v, updated_at: new Date().toISOString() }).eq('id', +m.dataset.id);
      hideBusy();
      if (error) {
        const dup = /duplicate|unique|23505/i.test(String(error.message || error.code || ''));
        showModal('저장 실패', dup ? `제품코드 '${v.product_code}' + 고객사 '${v.client}' 제품이 이미 있어요. 다른 값으로 바꿔 주세요.` : dbErrorMessage(error));
        return;
      }
      try { isState.cache.product.clear(); } catch (e) {}
      mpCloseEdit();
      showToastNotification('제품정보', `${v.product_name || v.product_code} 저장했어요.`, 'success');
      mpSearch();
    }
    function clearUploadText(taId, statId) {
      document.getElementById(taId).value = '';
      document.getElementById(statId).textContent = '0행 (0자)';
    }
