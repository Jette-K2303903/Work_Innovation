// 1) 문법 검사: index.html · driver/index.html · safety/index.html 안의 코드와 assets/js, safety-module.js
// 2) 나눈 코드 순서 검사: index.html 의 코드 묶음(따로 된 <script>)이 여럿일 때,
//    앞 묶음이 불러오자마자 실행하는 코드가 뒤 묶음의 함수를 부르면 실패
//    (한 파일일 때는 되던 것이 나누면 '정의되지 않음' 오류가 나기 때문)
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const walk = require('acorn-walk');
const ROOT = path.resolve(__dirname, '..');
let fail = 0;

function inlineScripts(html) { return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]); }
function parse(code, name) {
  try { return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch (e) { fail++; console.log(`✗ 문법 오류: ${name} — ${e.message}`); return null; }
}

// 1) 문법
const files = [];
for (const f of ['index.html', 'driver/index.html', 'safety/index.html']) {
  const p = path.join(ROOT, f); if (!fs.existsSync(p)) continue;
  inlineScripts(fs.readFileSync(p, 'utf8')).forEach((c, i) => files.push([`${f} 코드 묶음 ${i + 1}`, c]));
}
for (const dir of ['assets/js', 'safety']) {
  const d = path.join(ROOT, dir); if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) if (f.endsWith('.js') && f !== 'sw.js') files.push([`${dir}/${f}`, fs.readFileSync(path.join(d, f), 'utf8')]);
}
let ok = 0; for (const [n, c] of files) if (parse(c, n)) ok++;
console.log(`문법: ${ok}/${files.length} 통과`);

// 2) 나눈 코드 순서 (index.html, 실행 순서대로)
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const segs = [];
for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
  const src = (m[1].match(/\bsrc="([^"?]+)/) || [])[1];
  if (src && src.startsWith('/assets/js/')) segs.push([src, fs.readFileSync(path.join(ROOT, src), 'utf8')]);
  else if (!src && m[2].trim()) segs.push(['index.html 코드', m[2]]);
}
const funcSeg = {}, funcRefs = {};
function refs(node) {
  const direct = new Set(), all = new Set();
  (function rec(n, deferred) {
    walk.recursive(n, null, {
      Identifier(x) { all.add(x.name); if (!deferred) direct.add(x.name); },
      FunctionExpression(x) { rec(x.body, true); }, ArrowFunctionExpression(x) { rec(x.body, true); },
      FunctionDeclaration(x) { rec(x.body, true); },
    }, walk.base);
  })(node, false);
  return { direct, all };
}
const asts = segs.map(([n, c]) => parse(c, n));
asts.forEach((ast, i) => { if (!ast) return; for (const st of ast.body) if (st.type === 'FunctionDeclaration') { funcSeg[st.id.name] = i; funcRefs[st.id.name] = refs(st.body).all; } });
let bad = 0;
asts.forEach((ast, i) => {
  if (!ast) return;
  const start = new Set();
  for (const st of ast.body) if (st.type !== 'FunctionDeclaration') refs(st).direct.forEach(x => start.add(x));
  // 바로 실행되는 코드에서 '부르는' 경우만: 이름을 넘기기만 하는 것(addEventListener 등)은 나중에 실행되므로 제외
  const called = new Set();
  for (const st of ast.body) if (st.type !== 'FunctionDeclaration') {
    (function rec(n) { walk.recursive(n, null, {
      CallExpression(x, s, c) { if (x.callee.type === 'Identifier') called.add(x.callee.name); c(x.callee); x.arguments.forEach(a => c(a)); },
      FunctionExpression() {}, ArrowFunctionExpression() {}, FunctionDeclaration() {},
    }, walk.base); })(st);
  }
  const seen = new Set(); const q = [...called].filter(n => n in funcSeg).map(n => [n, [n]]);
  while (q.length) {
    const [n, p] = q.shift(); if (seen.has(n)) continue; seen.add(n);
    if (funcSeg[n] > i) { bad++; fail++; console.log(`✗ 순서 문제: ${segs[i][0]} 가 바로 ${p.join(' → ')} 를 부르는데, ${n} 은 뒤 묶음(${segs[funcSeg[n]][0]})에 있음`); continue; }
    for (const m of funcRefs[n] || []) if (m in funcSeg && !seen.has(m)) q.push([m, [...p, m]]);
  }
});
console.log(`나눈 코드 순서: 묶음 ${segs.length}개, 문제 ${bad}건`);
process.exit(fail ? 1 : 0);
