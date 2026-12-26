/* Snow World — 미니게임 (#/games/roulette · ladder · team). app.js 가 이 화면을 열 때만 불러옴.
   이름은 이 브라우저 안에서만 씀 (sessionStorage — 탭을 닫으면 사라짐). 룰렛은 lazygyu/roulette 공식 페이지를 그대로 띄움(누를 때만) —
   이름을 주소에 붙여 보내지 않고, 복사해서 직접 붙여넣게 함. */
(() => {
'use strict';
const G = {};
/* 치우침 없는 난수: 0 ≤ x < n */
G.rand = (n) => { const lim = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
G.shuffle = (list, rand = G.rand) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
G.names = (t) => String(t || '').split(/\n+|,(?!\d{3}(?!\d))/).map((s) => s.trim().slice(0, 20)).filter(Boolean).slice(0, 500);  // '10,000원' 은 나누지 않음

/* 사다리: 도착 자리를 먼저 고르게 뽑고(모든 결과가 같은 확률), 그 결과가 나오는 가로줄을 만든 뒤
   효과 없는 짝(같은 자리 두 줄)을 섞어 넣음 → rungs: [{c: 왼쪽 세로줄, r: 높이 순서}], end[i]: i번이 도착하는 자리 */
G.ladder = (n, rand = G.rand) => {
  const end = G.shuffle([...Array(n).keys()], rand), cur = [...end], seq = [];
  for (;;) { const inv = []; for (let c = 0; c < n - 1; c++) if (cur[c] > cur[c + 1]) inv.push(c); if (!inv.length) break; const c = inv[rand(inv.length)]; [cur[c], cur[c + 1]] = [cur[c + 1], cur[c]]; seq.push(c); }
  while (seq.length < n * 3) { const c = rand(n - 1), i = rand(seq.length + 1); seq.splice(i, 0, c, c); }
  const last = Array(n).fill(-1), rungs = seq.map((c) => { const r = Math.max(last[c], last[c + 1]) + 1; last[c] = last[c + 1] = r; return { c, r }; });
  return { n, end, rungs, rows: Math.max(...last) + 1 };
};
/* i번 줄이 지나는 점들 [세로줄, 높이] */
G.walk = (L, i) => {
  let c = i;
  const pts = [[c, -1]];
  for (const g of [...L.rungs].sort((a, b) => a.r - b.r)) if (g.c === c || g.c === c - 1) { pts.push([c, g.r]); c = g.c === c ? c + 1 : c - 1; pts.push([c, g.r]); }
  pts.push([c, L.rows]);
  return pts;
};
const LV = (s) => { const t = String(s || ''); const v = [[/최상|선수|강사/, 4], [/중\s*상/, 2.5], [/초\s*중/, 1.5], [/상/, 3], [/중/, 2], [/초|입문|처음/, 1]].find(([re]) => re.test(t)); return v ? v[1] : null; };
G.level = LV;
/* 팀: 인원은 최대 1명 차이. levels 가 있으면 실력 합이 비슷하게(높은 사람부터 합이 작은 팀에) */
G.teams = (names, k, levels = null, rand = G.rand) => {
  k = Math.max(1, Math.min(k, names.length));
  const T = Array.from({ length: k }, () => ({ m: [], s: 0 })), cap = Math.ceil(names.length / k), big = names.length % k || k;
  let ids = G.shuffle([...names.keys()], rand);
  if (levels) ids = ids.map((i) => [i, levels[i] ?? 2]).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  ids.forEach((i) => {
    const full = T.filter((t) => t.m.length === cap).length;
    let open = T.filter((t) => t.m.length < cap - 1 || (t.m.length === cap - 1 && full < big));
    if (!levels) { const m = Math.min(...open.map((t) => t.m.length)); open = open.filter((t) => t.m.length === m); }
    const lo = Math.min(...open.map((t) => t.s)); open = levels ? open.filter((t) => t.s === lo) : open;
    const t = open[rand(open.length)];
    t.m.push(i); t.s += levels ? levels[i] ?? 2 : 0;
  });
  return G.shuffle(T, rand).map((t) => t.m);
};

/* ═════════════ 화면 ═════════════ */
const KEY = 'sw-games', URL_R = 'https://lazygyu.github.io/roulette/';
const TABS = { roulette: '마블 룰렛', ladder: '사다리타기', team: '팀 나누기' };
let S = null, root = null, ctx = null, tab = 'roulette', L = null, shown = new Set(), moving = new Set(), T = null, playing = false, drew = [];
const load = () => { S = { names: '', results: '', by: 'k', k: 2, size: 4, even: true, lv: {} }; try { Object.assign(S, JSON.parse(sessionStorage.getItem(KEY) || '{}')); } catch { /* 처음 값 */ } };
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 저장 못 해도 됨 */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const list = () => G.names(S.names);
const HUE = ['#2563EB', '#EA580C', '#15803D', '#C026D3', '#A16207', '#0891B2', '#E11D48', '#6D28D9', '#64A30D', '#7C2D12', '#64748B', '#DB7093'];
const MAXL = 12;

function rouletteHTML() {
  return `<div class="card gm-frame">${playing ? `<iframe src="${URL_R}" title="마블 룰렛" allow="autoplay; fullscreen" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" referrerpolicy="no-referrer"></iframe>`
    : '<button type="button" class="btn gm-go" data-gm="play">룰렛 열기</button>'}</div>
    <p class="gm-src"><a href="${URL_R}" target="_blank" rel="noopener noreferrer">새 창에서 열기 ↗</a><a href="https://github.com/lazygyu/roulette" target="_blank" rel="noopener noreferrer">lazygyu/roulette ↗</a></p>`;
}
const COL = 74, ROWH = 22, PAD = 14;
const X = (c) => COL * c + COL / 2, Y = (r, L0) => PAD + (r + 1) * ROWH + (r === L0.rows ? 0 : 0);
function pathOf(i) { return G.walk(L, i).map(([c, r], k) => `${k ? 'L' : 'M'}${X(c)} ${Y(r, L)}`).join(''); }
function ladderHTML() {
  const ns = list();
  if (ns.length < 2) return '<div class="card pad gm-empty">이름을 2명 이상 넣어 주세요.</div>';
  if (ns.length > MAXL) return `<div class="card pad gm-empty">사다리는 ${MAXL}명까지 됩니다. 지금 ${ns.length}명입니다.</div>`;
  if (!L || L.n !== ns.length) { L = null; }
  const nr = G.names(S.results).length;
  if (nr > ns.length) return `<div class="card pad gm-empty">결과가 ${nr}개, 이름이 ${ns.length}명입니다. 결과를 줄여 주세요.</div>`;  // 잘라내면 당첨이 빠질 수 있음
  const n = ns.length, w = COL * n, res = drew;
  const bar = `<div class="toolbar"><button type="button" class="btn gm-main" data-gm="ladder">${L ? '다시 만들기' : '사다리 만들기'}</button>${L ? `<button type="button" class="btn" data-gm="all"${shown.size === n ? ' aria-disabled="true"' : ''}>모두 보기</button>` : ''}${L && shown.size === n ? '<span class="push"><button type="button" class="btn" data-gm="copyL">결과 복사</button></span>' : ''}</div>`;
  if (!L) return bar;
  const h = PAD * 2 + (L.rows + 1) * ROWH;
  return `${bar}<div class="card gm-ladder" tabindex="0" role="group" aria-label="사다리"><div style="width:${w}px">
    <div class="gm-top">${ns.map((s, i) => `<button type="button" data-gmrun="${i}" style="--h:${HUE[i]}" class="${shown.has(i) ? 'on' : ''}" title="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><g class="gm-l">${ns.map((_, c) => `<path d="M${X(c)} ${Y(-1, L)}V${Y(L.rows, L)}"/>`).join('')}${L.rungs.map((g) => `<path d="M${X(g.c)} ${Y(g.r, L)}H${X(g.c + 1)}"/>`).join('')}</g>
      <g class="gm-p">${[...shown].map((i) => `<path data-p="${i}" d="${pathOf(i)}" style="stroke:${HUE[i]}"/>`).join('')}</g></svg>
    <div class="gm-bot">${res.map((s, c) => { const who = L.end.indexOf(c), on = shown.has(who); return `<span class="${on ? 'on' : ''}" style="--h:${HUE[who]}"><b title="${esc(s)}">${esc(s)}</b><small>${on ? esc(ns[who]) : ''}</small></span>`; }).join('')}</div></div></div>`;
}
function teamHTML() {
  const ns = list();
  if (ns.length < 2) return '<div class="card pad gm-empty">이름을 2명 이상 넣어 주세요.</div>';
  const lv = ns.some((n) => LV(S.lv[n]) != null);
  const k = S.by === 'k' ? S.k : Math.ceil(ns.length / Math.max(1, S.size));
  return `<div class="toolbar"><span class="seg" role="group" aria-label="나누는 기준"><button type="button" data-gm="by" data-v="k" aria-pressed="${S.by === 'k'}">팀 수</button><button type="button" data-gm="by" data-v="size" aria-pressed="${S.by === 'size'}">팀 인원</button></span>
      <label class="gm-num"><input type="number" min="${S.by === 'k' ? 2 : 1}" max="50" value="${S.by === 'k' ? S.k : S.size}" data-gmopt="${S.by}" aria-label="${S.by === 'k' ? '팀 수' : '팀 인원'}">${S.by === 'k' ? '팀' : '명씩'}</label>
      ${lv ? `<label class="gm-num"><input type="checkbox" data-gmopt="even"${S.even ? ' checked' : ''}> 실력 고르게</label>` : ''}
      <button type="button" class="btn gm-main" data-gm="team" data-k="${k}">${T ? '다시 나누기' : '나누기'}</button>${T ? '<span class="push"><button type="button" class="btn" data-gm="copyT">결과 복사</button></span>' : ''}</div>
    ${T ? `<div class="gm-teams">${T.map((m, i) => `<div class="card pad"><h3>${i + 1}팀 <small class="muted">${m.length}명</small></h3><ul>${m.map((x) => `<li>${esc(x)}${lv && S.lv[x] ? ` <small class="muted">${esc(S.lv[x])}</small>` : ''}</li>`).join('')}</ul></div>`).join('')}</div>` : ''}`;
}
const body = () => ({ roulette: rouletteHTML, ladder: ladderHTML, team: teamHTML }[tab]());
function paintBody() { const e = root.querySelector('#gm-body'); if (e) e.innerHTML = body(); }
const resTxt = () => { const n = G.names(S.results).length; return n ? `${n}개` : ''; };
const countTxt = () => { const n = list().length; return n ? `${n}명` : ''; };
function paint() {
  const cp = window.SWCarpool?.names() || carNames();
  root.innerHTML = `<div class="page-head"><h1>미니게임</h1></div>
    <nav class="gm-tabs seg" aria-label="게임">${Object.entries(TABS).map(([k, t]) => `<a href="#/games/${k}"${k === tab ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    <div class="gm-grid"><div class="card pad gm-side">
      <div class="gm-lab"><label for="gm-names">이름</label><span class="muted" id="gm-cnt">${countTxt()}</span></div>
      <textarea id="gm-names" rows="7" spellcheck="false" placeholder="한 줄에 한 명">${esc(S.names)}</textarea>
      <div class="gm-btns">${cp.length ? '<button type="button" class="btn" data-gm="import">카풀 명단 가져오기</button>' : ''}<button type="button" class="btn" data-gm="copyN">이름 복사</button><button type="button" class="btn" data-gm="clear">지우기</button></div>
      ${tab === 'ladder' ? `<div class="gm-lab"><label for="gm-res">결과</label><span class="muted" id="gm-rcnt">${resTxt()}</span></div><textarea id="gm-res" rows="4" spellcheck="false" placeholder="당첨&#10;꽝">${esc(S.results)}</textarea>` : ''}
    </div><div id="gm-body">${body()}</div></div>`;
}
/* 이름 칸만 새로 채움 — 열어 둔 룰렛은 그대로 */
function fill() {
  root.querySelector('#gm-names').value = S.names; root.querySelector('#gm-cnt').textContent = countTxt();
  const r = root.querySelector('#gm-res'); if (r) { r.value = S.results; root.querySelector('#gm-rcnt').textContent = resTxt(); }
  if (tab !== 'roulette') paintBody();
}
/* 카풀 화면을 아직 안 열었어도 저장된 명단이 있으면 */
function carNames() { try { return (JSON.parse(sessionStorage.getItem('sw-carpool') || '{}').people || []).filter((p) => p && !p.out).map((p) => ({ name: p.name, level: p.level })); } catch { return []; } }
const flash = (b, ok) => { b.dataset.t ||= b.textContent; clearTimeout(+b.dataset.tm); b.textContent = ok ? '복사됨' : '복사하지 못했습니다'; b.dataset.tm = setTimeout(() => { b.textContent = b.dataset.t; }, 1500); };
const mark = (i) => { root.querySelector(`[data-gmrun="${i}"]`)?.classList.add('on'); const b = root.querySelectorAll('.gm-bot > span')[L.end[i]]; if (b) { b.classList.add('on'); b.querySelector('small').textContent = list()[i]; } };
/* 한 명씩: 선이 내려가는 동안 결과를 가리고, 끝나면 표시 */
function run(ids) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, L0 = L;
  const todo = ids.filter((i) => !shown.has(i) && !moving.has(i));
  if (!todo.length) return;
  const g = root.querySelector('.gm-p');
  todo.forEach((i) => {
    if (still) return;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', pathOf(i)); p.style.stroke = HUE[i]; g.appendChild(p);
    const len = p.getTotalLength();
    p.style.strokeDasharray = len; p.style.strokeDashoffset = len;
    p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 1600, easing: 'linear', fill: 'forwards' });
  });
  todo.forEach((i) => moving.add(i));
  setTimeout(() => {
    todo.forEach((i) => moving.delete(i));
    if (L !== L0) return;
    todo.forEach((i) => shown.add(i));
    const box = root.querySelector('.gm-ladder');
    if (tab !== 'ladder' || !box || moving.size) { if (box && tab === 'ladder') todo.forEach(mark); return; }  // 다른 줄이 내려가는 중이면 다시 그리지 않고 결과만 표시
    const sc = box.scrollLeft, f = document.activeElement?.dataset?.gmrun; paintBody(); root.querySelector('.gm-ladder').scrollLeft = sc; if (f != null) root.querySelector(`[data-gmrun="${f}"]`)?.focus({ preventScroll: true });
  }, still ? 0 : 1650);
}
const onClick = async (e) => {
  const r = e.target.closest('[data-gmrun]');
  if (r) { run([+r.dataset.gmrun]); return; }
  const b = e.target.closest('[data-gm]');
  if (!b || b.getAttribute('aria-disabled') === 'true') return;
  const a = b.dataset.gm, ns = list();
  if (a === 'play') { playing = true; paintBody(); }
  else if (a === 'import') { const c = window.SWCarpool?.names() || carNames(); S.names = c.map((p) => p.name).join('\n'); S.lv = Object.fromEntries(c.filter((p) => p.level).map((p) => [p.name.slice(0, 20), p.level])); L = T = null; save(); fill(); }
  else if (a === 'copyN') flash(b, ns.length > 0 && await ctx.copy(ns.join('\n')));
  else if (a === 'clear') { S.names = S.results = ''; S.lv = {}; L = T = null; save(); fill(); root.querySelector('#gm-names').focus(); }
  else if (a === 'ladder') { const w = G.names(S.results); while (w.length < ns.length) w.push(w.length || S.results.trim() ? '통과' : '당첨'); if (!S.results.trim()) w.fill('통과', 1); L = G.ladder(ns.length); drew = G.shuffle(w); shown = new Set(); paintBody(); root.querySelector('[data-gm="ladder"]').focus({ preventScroll: true }); }
  else if (a === 'all') run(ns.map((_, i) => i));
  else if (a === 'copyL') flash(b, await ctx.copy(`[사다리타기]\n${ns.map((n, i) => `${n} → ${drew[L.end[i]]}`).join('\n')}`));
  else if (a === 'by') { S.by = b.dataset.v; save(); paintBody(); root.querySelector(`[data-gm="by"][data-v="${S.by}"]`).focus({ preventScroll: true }); }
  else if (a === 'team') { const lv = ns.map((n) => LV(S.lv[n])); T = G.teams(ns, +b.dataset.k, S.even && lv.some((x) => x != null) ? lv : null).map((m) => m.map((i) => ns[i])); paintBody(); root.querySelector('[data-gm="team"]').focus({ preventScroll: true }); }
  else if (a === 'copyT') flash(b, await ctx.copy(`[팀 나누기]\n${T.map((m, i) => `${i + 1}팀: ${m.join(', ')}`).join('\n')}`));
};
const onInput = (e) => {
  const t = e.target;
  if (t.id === 'gm-names') { S.names = t.value; L = T = null; root.querySelector('#gm-cnt').textContent = countTxt(); save(); if (tab !== 'roulette') paintBody(); }
  else if (t.id === 'gm-res') { S.results = t.value; L = null; root.querySelector('#gm-rcnt').textContent = resTxt(); paintBody(); save(); }
  else if (t.dataset.gmopt === 'even') { S.even = t.checked; save(); }
  else if (t.dataset.gmopt) { const v = Math.max(1, Math.min(50, Math.floor(+t.value) || 1)); S[t.dataset.gmopt] = v; save(); const b = root.querySelector('[data-gm="team"]'); if (b) b.dataset.k = S.by === 'k' ? v : Math.ceil(list().length / v); }
};
window.SWGames = {
  G, TABS,
  mount(el, c, t) {
    ctx = c; if (!S) load();
    if (root !== el) { root = el; el.addEventListener('click', onClick); el.addEventListener('input', onInput); }
    tab = TABS[t] ? t : 'roulette'; playing = false;
    paint();
  },
  busy: () => playing || !!L || !!T,
  leave() { playing = false; if (root) { const f = root.querySelector('iframe'); if (f) paintBody(); } },  // 다른 화면으로 가면 룰렛(소리·애니메이션) 멈춤
};
})();
