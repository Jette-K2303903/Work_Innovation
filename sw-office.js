// 메인 홈페이지(Cloudflare) 비상 우회용 서비스 워커
//  - 화면 파일은 저장(캐시)하지 않음. 평소에는 아무것도 바꾸지 않고 그대로 통과
//  - 메인 화면('/', '/index.html')을 열 때 Cloudflare 가 응답하지 않거나 500번대 오류를 주면
//    Render 보조 주소로 옮기는 안내 화면을 대신 보여 줌 (주소 뒤 ?fb=cf-down 표시로 되돌아오기 반복 막음)
//  - driver/ · safety/ · assets/ 등 다른 요청은 손대지 않음
//  - 끄려면: 이 파일 내용을 self.registration.unregister() 한 줄로 바꿔 올리면 다음 방문 때 해제됨
const BACKUP = 'https://work-innovation.onrender.com';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function fallbackPage(url) {
  const target = BACKUP + url.pathname + (url.search ? url.search + '&' : '?') + 'fb=cf-down' + url.hash;
  const t = JSON.stringify(target);
  return new Response(`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>보조 서버로 이동 중</title></head><body style="font-family:-apple-system,system-ui,sans-serif;padding:40px 24px;text-align:center;color:#111">
<p style="font-size:17px;font-weight:600">메인 서버가 응답하지 않아 보조 서버로 이동해요</p>
<p id="m" style="font-size:14px;color:#666">잠시만 기다려 주세요…</p>
<p><a href=${t} style="color:#007AFF">바로 이동</a></p>
<script>
  if (navigator.onLine === false) { document.getElementById('m').textContent = '인터넷 연결이 끊겨 있어요. 연결을 확인해 주세요.'; }
  else setTimeout(() => location.replace(${t}), 800);
</script></body></html>`, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== '/' && url.pathname !== '/index.html') return;
  e.respondWith((async () => {
    try {
      // 12초 안에 응답이 없으면 멈춘 것으로 봄 (요청은 그대로 두고 기다리기만 끝냄)
      const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 12000))]);
      if (res.status >= 500) return fallbackPage(url);
      return res;
    } catch (err) {
      return fallbackPage(url);
    }
  })());
});
