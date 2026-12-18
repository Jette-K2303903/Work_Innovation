// 사이트(index.html)를 가짜 브라우저(jsdom)에서 여는 도우미.
// - 실제 서버(Supabase)에는 연결하지 않고 tests/fake-supabase.js 의 예시 데이터를 씀
// - /assets/js/*.js 처럼 저장소 안 파일을 부르는 <script src> 는 같은 자리에 따로 된 <script> 로 넣음
//   (브라우저처럼 파일마다 따로 실행되는 방식을 그대로 흉내냄)
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');

function siteHtml() {
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/<script src="(\/assets\/js\/[^"?]+)(\?[^"]*)?"><\/script>/g, (m, src) => {
    const js = fs.readFileSync(path.join(ROOT, src), 'utf8');
    return '<script>\n' + js + '\n</script>';
  });
  return html;
}

function openSite() {
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', e => errs.push(String((e && e.message) || e).slice(0, 300)));
  const dom = new JSDOM(siteHtml(), {
    runScripts: 'dangerously', url: 'https://online-office.test/', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.supabase = { createClient: () => require('./fake-supabase.js').client() };
      w.matchMedia = () => ({ matches: true, addEventListener() {}, addListener() {} });
      w.fetch = () => Promise.resolve({ ok: true, json: async () => ({}), text: async () => '' });
      w.XLSX = {};
      w.IntersectionObserver = class { observe() {} disconnect() {} };
      w.ResizeObserver = class { observe() {} disconnect() {} };
      w.HTMLCanvasElement.prototype.getContext = () => null;
      Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { get() { return 700; } });
      Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { get() { return 1100; } });
      w.innerHeight = 900; w.innerWidth = 1440;
      w.scrollTo = () => {}; w.Element.prototype.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
      w.alert = () => {}; w.confirm = () => false; w.prompt = () => null; w.open = () => null;
    },
  });
  dom.window.document.execCommand = () => true;
  return { dom, errs };
}

module.exports = { ROOT, siteHtml, openSite };
