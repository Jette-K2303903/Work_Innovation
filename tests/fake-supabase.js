// 자동 점검용 가짜 데이터 (실제 데이터 아님 · 이름 · 번호 모두 예시)
const D='2026-12-18', T='2026-12-18T09:30:00+09:00';
const names=['홍길동','김철수','이영희','박민수','최지은','정하늘','강다온','윤서준'];
const roles=['센터장','팀장','사무','현장 관리','배차','입고 담당','출고 담당','사무'];
const stores=['샘플마트 1호점','샘플마트 2호점','예시상회','가나다식자재','라마바유통','사아자마트'];
const prods=['예시 우유 1L','샘플 두부 300g','예시 계란 30구','샘플 사과 3kg','예시 냉동만두','샘플 생수 2L'];
const centers=['A센터','B센터','C센터'];
const R={};
R.contacts=[...names.map((n,i)=>({id:'c'+i,category:'office',name:n,phone:`010-0000-00${10+i}`,role:roles[i],created_at:T,updated_at:T})),
  ...names.slice(0,6).map((n,i)=>({id:'f'+i,category:'field',name:n,phone:`010-0000-01${10+i}`,role:'현장',created_at:T,updated_at:T})),
  ...names.slice(0,6).map((n,i)=>({id:'d'+i,category:'driver',name:n,phone:`010-0000-02${10+i}`,role:'배송기사',created_at:T,updated_at:T}))];
R.issue_sheet_rows=Array.from({length:14},(_, i)=>({id:1000+i,issue_date:D,delivery_date:D,main_center:centers[i%3],client_code:'',client_name:'',store_code:String(20100+i),store_name:stores[i%6],product_code:String(880100+i),product_name:prods[i%6],inbound_center:centers[(i+1)%3],unit:'EA',qty:String(1+i%4),issue_type:'',temperature:['냉장','냉동','상온'][i%3],stock_type:['재고','비재고'][i%2],content:['파손','누락','오배송','수량 부족'][i%4],subject:['센터','기사','협력사'][i%3],fault:['센터 귀책','기사 귀책','협력사 귀책'][i%3],inbound:i%2?'입고':'',data_reg:i%3?'등록':'',detail:'박스 모서리 파손, 사진 첨부',action_taken:i%2?'재배송 요청':'',status:i%3?'처리완료':'미처리',text_colors:'',item_designation:'',created_by:names[i%4],updated_by:names[i%4],created_at:T,updated_at:T}));
R.pallet_records=Array.from({length:8},(_, i)=>({id:'p'+i,record_date:D,type:i%2?'출고':'입고',location:centers[i%3],car_no:`12가 34${50+i}`,ton:['5톤','11톤','2.5톤'][i%3],arrival_time:`0${7+i%3}:${10+i}`,kpp_n11:3+i,kpp_n12:i,aj_11a:2,aj_12a:i%3,worker:names[i%5],note:i%3?'':'파렛트 1개 파손',created_at:T,updated_at:T}));
R.dispatch_data=Array.from({length:24},(_, i)=>({id:5000+i,batch_id:'b1',row_no:i+1,delivery_date:D,center_code:'C'+(i%3),center_name:centers[i%3],main_center:centers[i%3],business_code:String(20100+i),business_name:stores[i%6]+(i>5?' '+(i+1):''),address:'경상남도 예시시 예시로 '+(10+i),store_phone:'055-000-00'+(10+i),vehicle_no:`80바 ${1200+i%6}`,driver_name:names[i%6],driver_phone:`010-0000-02${10+i%6}`,region_type:'시내',vehicle_type:i%2?'월임':'지입',route_order:1+Math.floor(i/6),is_completed:i<8,depart_time:'05:30',format_type:'기본',sms_template:'기본',started_ts:i<12?T:null,arrived_ts:i<8?T:null,completed_ts:i<8?T:null,eta_ts:T,created_at:T}));
R.logistics_centers=centers.map((n,i)=>({id:'l'+i,name:n,address:'예시시',sort_order:i,created_at:T}));
R.upload_batches=[['dispatch',412],['order',1280],['store',96],['product',2210],['dispatch',398]].map(([k,n],i)=>({id:'ub'+i,kind:k,row_count:n,created_at:`2026-12-${18-i}T06:1${i}:00+09:00`}));
R.upload_batches.push({id:'b1',kind:'dispatch',row_count:24,created_at:T,missing:{store:[{row:3,code:'20102',name:stores[2],dates:[D]},{row:9,code:'20108',name:stores[2]+' 9',dates:[D]}],product:[]}});
R.expense_receipts=Array.from({length:7},(_, i)=>({id:'r'+i,receipt_date:`2026-12-${String(18-i).padStart(2,'0')}`,vendor:['예시문구','샘플철물','가나다마트','예시주유소'][i%4],total:[12500,48000,9800,70000][i%4],memo:'',tax_free:false,excluded:false,card_id:'k1',card_label:'법인카드 1234',account_name:['소모품비','수선비','복리후생비','차량유지비'][i%4],photos:[],created_at:T,updated_at:T,deleted_at:null,budget_off:false}));
R.cost_cards=[{id:'k1',name:'법인카드',last4:'1234',created_at:T},{id:'k2',name:'법인카드',last4:'5678',created_at:T}];
R.cost_budget_rows=['소모품비','수선비','복리후생비','차량유지비','통신비','여비교통비'].map((a,i)=>({id:i+1,fiscal_year:2026,fiscal_month:12,dept_code:'D1',dept_name:'예시센터',acc_code:'A'+i,acc_name:a,sum_acc:a,exception:'',control_flag:'',control_code:'',control_name:'',budget:500000+i*100000,actual:120000+i*60000,pending:0,balance:380000+i*40000,created_at:T}));
R.safety_uploads=names.slice(0,6).map((n,i)=>({id:i+1,driver_name:n,vehicle_no:`80바 ${1200+i}`,upload_date:D,photo_urls:[],photo_count:i%3?4:0,created_at:T,photo_meta:[],dup_status:null}));
R.sms_templates=[{id:1,category:'기본',title:'도착 안내',sender:'',body:'잠시 후 도착 예정입니다.',sort_order:0,created_at:T}];
R.issue_sheet_messages=[{id:1,author:names[0],body:'오늘 파손 건 확인 부탁드려요',mentions:[],created_at:T}];

R.incident_records=Array.from({length:9},(_, i)=>({id:'u'+i,doc_date:D,delivery_date:D,author:names[i%5],reason:['파손','누락','오배송'][i%3],store_name:stores[i%6],store_code:String(20100+i),driver:names[(i+2)%6],main_center:centers[i%3],product_name:prods[i%6],product_code:String(880100+i),inbound_center:centers[(i+1)%3],unit_display:'EA',product_quantity:1+i%3,detail_content:'박스 파손',photos:[],history_logs:[],status:i===2?'delete_requested':'submitted',created_at:`2026-12-18T0${1+i%8}:2${i}:00+09:00`,updated_at:T,issue_status:i%2?'처리완료':'미처리',submit_role:'field'}));
R.app_settings=[{key:'cost_views',value:['D1|A0|month|소모품비','D1|A1|month|수선비','D1|A2|month|복리후생비','D1|A3|month|차량유지비','D1|A4|quarter|통신비'],updated_at:T}];
R.cost_budget_rows.forEach((r,i)=>{ r.control_name=i==4?'분기통제':'월통제'; });
R.purchase_vendors=[{id:'pv1',name:'예시 MRO',method:'mro',domain:'mro.example.com',note:'',mail:{},sort_order:0,created_at:T},{id:'pv2',name:'예시포장',method:'mail',domain:null,note:'',mail:{to:[{name:'담당',email:'order@example.com'}],cc:[],subject:'발주 요청',body:'#[자료사진]',gap:10,gap_bottom:0},sort_order:1,created_at:T}];
R.purchase_items=[['예시 복사용지','80g · 2500매','박스','shop',null,'https://www.coupang.com/vp/products/1',23900],['예시 목장갑','10켤레','묶음','mro','pv1','',6800],['예시 커터칼','18mm','개','mro','pv1','',1200],['예시 스트레치 필름','500mm','박스','mail','pv2','',48000]].map(([n,sp,u,m,v,l,p],i)=>({id:'pi'+i,name:n,spec:sp,unit:u,method:m,vendor_id:v,link:l,price:p,order_qty:m==='mail'?10:null,account_name:'소모품비',memo:'',photos:[],created_by:names[0],deleted_at:null,created_at:T,updated_at:T}));
R.purchase_orders=[{id:'po1',buy_date:D,vendor_id:'pv1',vendor_name:'예시 MRO',method:'mro',buyer:names[1],link:'https://mro.example.com/order/1',lines:[{item_id:'pi1',name:'예시 목장갑',spec:'10켤레',unit:'묶음',qty:20,price:6800},{item_id:'pi2',name:'예시 커터칼',spec:'18mm',unit:'개',qty:10,price:1200}],total:148000,receipt_id:'r0',memo:'',created_by:names[1],created_at:T,updated_at:T},{id:'po2',buy_date:'2026-12-10',vendor_id:null,vendor_name:'쿠팡',method:'shop',buyer:names[0],link:'',lines:[{item_id:'pi0',name:'예시 복사용지',spec:'',unit:'박스',qty:2,price:24500}],total:49000,receipt_id:null,memo:'',created_by:names[0],created_at:T,updated_at:T}];
R.edu_notices=[{id:1,start_date:D,end_date:D,current_version:2,target_mode:'auto',target_names:[],excluded:[{name:names[5],reason:'휴가',by:'사무실',at:T}],trainer:'예시 담당',method:'서면 (모바일 공지)',created_by:'사무실',created_at:T,updated_by:'사무실',updated_at:T,deleted_at:null},{id:2,start_date:'2026-12-01',end_date:'2026-12-10',current_version:1,target_mode:'auto',target_names:[],excluded:[],trainer:'',method:'서면 (모바일 공지)',created_by:'사무실',created_at:T,updated_by:null,updated_at:T,deleted_at:null}];
R.edu_notice_versions=[{notice_id:1,version:1,title:'예시 안전 교육',content:'1판 내용',photos:[],agree_items:['읽었습니다'],content_sha:'a',created_at:T,created_by:'사무실'},{notice_id:1,version:2,title:'예시 안전 교육',content:'1. 예시 안전수칙\n2. 예시 안전수칙',photos:[],agree_items:['읽었습니다','지키겠습니다'],content_sha:'b',created_at:T,created_by:'사무실'},{notice_id:2,version:1,title:'예시 고임목 교육',content:'예시 내용',photos:[],agree_items:['읽었습니다'],content_sha:'c',created_at:T,created_by:'사무실'}];
const PNG='data:image/png;base64,'+'A'.repeat(600);
R.edu_signatures=[{id:11,sign_png:PNG},{id:12,sign_png:PNG},{id:13,sign_png:PNG}];
const EDU_STATUS={rows:names.slice(0,6).map((n,i)=>({name:n,excluded:i===5?{name:n,reason:'휴가'}:null,request:i===3?{id:1,reason:'기간 안에 서명하지 않았어요',due_date:D,requested_at:T,requested_by:'사무실'}:null,signature:i<3?{id:11+i,version:i===2?1:2,signed_at:T,in_period:true,by_request:false,vehicle_no:'80바 1200',meta:{strokes:i===1?1:4,height_ratio:i===1?0.02:0.4,ms:900,length:300},review:null}:null}))};
function rowsFor(t,ops){ let rows=(R[t]||[]).slice();
  for(const [op,c,v] of ops){ if(op==='eq'&&rows.length&&rows.every(r=>c in r)) rows=rows.filter(r=>String(r[c])===String(v)); }
  const lim=ops.find(o=>o[0]==='limit'); if(lim) rows=rows.slice(0,lim[1]);
  const rg=ops.find(o=>o[0]==='range'); if(rg) rows=rows.slice(rg[1],rg[2]+1);
  return rows; }
function q(t){ const ops=[]; let one=false, head=false; const p=new Proxy({}, {get(_,k){
  if(k==='then') return (res,rej)=>{ const rows=t?rowsFor(t,ops):null; const data=head?null:(one?(rows&&rows[0])||null:rows); return Promise.resolve({data,error:null,count:(R[t]||[]).length,status:200}).then(res,rej); };
  if(k==='single'||k==='maybeSingle') return ()=>{one=true;return p;};
  if(k==='select') return (s,o)=>{ if(o&&o.head) head=true; return p; };
  return (...a)=>{ ops.push([k,...a]); return p; }; }}); return p; }
function chainAny(){ const p=new Proxy(function(){},{get:(_,k)=>k==='then'?(res)=>res({data:null,error:null}):chainAny(),apply:()=>chainAny()}); return p; }
function client(){ return { from:t=>q(t), rpc:(fn)=>fn==='edu_status'?{then:(res,rej)=>Promise.resolve({data:{notice_id:1,current_version:2,rows:EDU_STATUS.rows},error:null}).then(res,rej)}:q(null), channel:()=>chainAny(), removeChannel:()=>{}, removeAllChannels:()=>{},
  auth:{ getSession:async()=>({data:{session:null},error:null}), onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}), signInWithPassword:async()=>({data:{},error:null}), signOut:async()=>({}) },
  storage:{ from:()=>({ getPublicUrl:()=>({data:{publicUrl:''}}), list:async()=>({data:[],error:null}), upload:async()=>({data:null,error:null}), remove:async()=>({}) , createSignedUrl:async()=>({data:{signedUrl:''}}) }) },
  functions:{ invoke:async()=>({data:null,error:null}) } }; }
module.exports={client};
