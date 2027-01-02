/* Snow World — 미니게임 (#/games/roulette · ladder · team). app.js 가 이 화면을 열 때만 불러옴.
   이름은 이 브라우저 안에서만 씀 (sessionStorage — 탭을 닫으면 사라짐). 룰렛은 lazygyu/roulette 공식 페이지를 그대로 띄움(누를 때만) —
   이름은 그 페이지의 이름 칸에 직접 적음(주소에 붙여 보내지 않음). 카풀 명단은 누를 때 글을 고름(carpool.js 의 pick). */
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
const LV = (s) => { const t = String(s || '').replace(/이상|이하|상관\s*없[음이]?|무관|아무[거데]*나?/g, ' ');  // '초급 이상'·'상관없음' 의 '상' 을 상급으로 읽지 않게
  const v = [[/최상|선수|강사/, 4], [/중\s*상/, 2.5], [/초\s*중/, 1.5], [/상/, 3], [/중/, 2], [/초|입문|처음/, 1]].find(([re]) => re.test(t)); return v ? v[1] : null; };
G.level = LV;
/* 비슷한 실력끼리: 실력 순으로 세워 차례로 자름. 인원은 최대 1명 차이 — 어느 팀을 한 명 많게 할지는 팀 안의 실력 차이가 가장 작게(같으면 아무거나).
   lead: 서로 다른 팀에 들어갈 사람(조장) — 조장도 실력 순으로 세워, 어느 자리의 팀을 맡을지 함께 고름 */
G.leagues = (names, k, levels, rand = G.rand, lead = []) => {
  const n = names.length, H = lead.length;
  k = Math.max(1, H, Math.min(k, n));
  const v = (i) => levels[i] ?? 2, line = (L) => G.shuffle(L, rand).map((i, o) => [i, o]).sort((a, b) => v(a[0]) - v(b[0]) || a[1] - b[1]).map(([i]) => i);
  const ids = line([...names.keys()].filter((i) => !lead.includes(i))), hs = line(lead), big = n % k, lo = Math.floor(n / k), P = [0], Q = [0];
  ids.forEach((i, j) => { P.push(P[j] + v(i)); Q.push(Q[j] + v(i) ** 2); });
  const gap = (a, b, h) => { const x = h == null ? 0 : v(h), m = b - a + (h == null ? 0 : 1); return Q[b] - Q[a] + x * x - (P[b] - P[a] + x) ** 2 / m; };  // a~b 번째 사람(+조장 h)을 한 팀으로 할 때 실력 차이(제곱합)
  /* D[t][h][b] = 앞의 t 팀에 조장 h 명을 쓰고 b 팀이 한 명 많을 때 가장 작은 차이, W = 마지막 팀 [조장이 있는지, 한 명 많은지] */
  const D = [], W = [];
  for (let t = 0; t <= k; t++) {
    D.push([]); W.push([]);
    for (let h = Math.max(0, t - (k - H)); h <= Math.min(H, t); h++) {
      D[t][h] = []; W[t][h] = [];
      for (let b = Math.max(0, t - (k - big)); b <= Math.min(big, t); b++) {
        if (!t) { D[0][0][0] = 0; continue; }
        const e = t * lo + b - h, C = [];
        for (const c of [0, 1]) for (const g of [0, 1]) { const was = D[t - 1][h - c]?.[b - g]; if (was != null) C.push([was + gap(e - (lo + g - c), e, c ? hs[h - 1] : null), c, g]); }
        const min = Math.min(...C.map((x) => x[0])), best = C.filter((x) => x[0] - min < 1e-9), x = best[best.length > 1 ? rand(best.length) : 0];
        D[t][h][b] = min; W[t][h][b] = [x[1], x[2]];
      }
    }
  }
  const T = [];
  for (let t = k, h = H, b = big, e = n - H; t > 0; t--) { const [c, g] = W[t][h][b], m = lo + g - c; T.unshift([...(c ? [hs[h - 1]] : []), ...ids.slice(e - m, e)]); e -= m; h -= c; b -= g; }
  return T;
};
/* 팀: 인원은 최대 1명 차이. levels 가 있으면 실력 합이 비슷하게(높은 사람부터 합이 작은 팀에). lead 는 먼저 한 팀에 한 명씩 */
G.teams = (names, k, levels = null, rand = G.rand, lead = []) => {
  k = Math.max(1, lead.length, Math.min(k, names.length));
  const T = Array.from({ length: k }, () => ({ m: [], s: 0 })), cap = Math.ceil(names.length / k), big = names.length % k || k;
  lead.forEach((i, j) => { T[j].m.push(i); T[j].s += levels ? levels[i] ?? 2 : 0; });
  let ids = G.shuffle([...names.keys()].filter((i) => !lead.includes(i)), rand);
  if (levels) ids = ids.map((i) => [i, levels[i] ?? 2]).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  ids.forEach((i) => {
    const full = T.filter((t) => t.m.length === cap).length;
    let open = T.filter((t) => t.m.length < cap - 1 || (t.m.length === cap - 1 && full < big));
    if (!levels) { const m = Math.min(...open.map((t) => t.m.length)); open = open.filter((t) => t.m.length === m); }
    const lo = Math.min(...open.map((t) => t.s)); open = levels ? open.filter((t) => t.s === lo) : open;
    const t = open[rand(open.length)];
    t.m.push(i); t.s += levels ? levels[i] ?? 2 : 0;
  });
  /* 두 사람을 바꿔 합이 더 비슷해지면 바꿈(조장은 그대로) */
  const f = (i) => levels[i] ?? 2;
  for (let go = !!levels, r = 0; go && r < 50; r++) {
    go = false;
    T.forEach((A, x) => T.slice(x + 1).forEach((B) => A.m.forEach((_, p) => B.m.forEach((__, q) => {
      const i = A.m[p], j = B.m[q], g = f(i) - f(j), d = A.s - B.s;
      if (Math.abs(d - 2 * g) < Math.abs(d) - 1e-9 && !lead.includes(i) && !lead.includes(j)) { A.m[p] = j; B.m[q] = i; A.s -= g; B.s += g; go = true; }
    }))));
  }
  return G.shuffle(T, rand).map((t) => t.m);
};
/* 스키 a 명·보드 b 명을 모두 k 팀으로: 팀 인원이 가장 고르게(제곱합이 가장 작게). 조장 la·lb 명이 서로 다른 팀에 들 만큼은 있어야 함 → [스키 팀, 보드 팀] | null */
G.quota = (a, b, k, la = 0, lb = 0, rand = G.rand) => {
  const sq = (n, t) => { const lo = Math.floor(n / t), r = n % t; return r * (lo + 1) ** 2 + (t - r) * lo * lo; };
  let min = Infinity, best = [];
  for (let x = Math.max(1, la); x <= Math.min(a, k - Math.max(1, lb)); x++) { const y = k - x; if (y > b) continue; const c = sq(a, x) + sq(b, y); if (c < min) { min = c; best = []; } if (c === min) best.push([x, y]); }
  return best.length ? best[best.length > 1 ? rand(best.length) : 0] : null;  // 똑같이 고르면 아무거나
};
/* 사람들 P = [{ gear: 'ski'|'board'|'', level: 수|null, lead }] 을 나눔. o: { how, apart: 스키·보드 따로, by: 'k'|'size', k, size }
   → { T: [{ gear, ids: [조장, …나머지] }] } | { err, … }. 조장을 안 정한 팀은 그 팀에서 실력이 가장 높은 사람(실력 상관없이면 아무나) */
G.divide = (P, o, rand = G.rand) => {
  const all = [...P.keys()], none = all.filter((i) => !P[i].gear);
  if (o.apart && none.length) return { err: 'gear', n: none.length, at: none[0] };
  if (o.how !== 'any' && P.every((p) => p.level == null)) return { err: 'level' };
  const S = (o.apart ? ['ski', 'board'] : ['']).map((g) => { const ids = all.filter((i) => !g || P[i].gear === g); return { gear: g, ids, lead: ids.filter((i) => P[i].lead) }; }).filter((x) => x.ids.length);
  if (o.by === 'size') S.forEach((x) => { x.k = Math.ceil(x.ids.length / Math.max(1, o.size)); });
  else {
    const k = Math.min(P.length, Math.max(1, o.k)), need = S.reduce((s, x) => s + Math.max(1, x.lead.length), 0);
    if (k < need) return S.some((x) => x.lead.length > 1) || S.length < 2 ? { err: 'lead', n: S.reduce((s, x) => s + x.lead.length, 0), need } : { err: 'two' };
    if (S.length === 2) [S[0].k, S[1].k] = G.quota(S[0].ids.length, S[1].ids.length, k, S[0].lead.length, S[1].lead.length, rand); else S[0].k = k;
  }
  const bad = S.find((x) => x.lead.length > x.k);
  if (bad) return { err: 'size', gear: bad.gear, n: bad.lead.length, k: bad.k };
  return { T: S.flatMap((x) => {
    const lv = x.ids.map((i) => P[i].level), lead = x.lead.map((i) => x.ids.indexOf(i));
    return (o.how === 'like' ? G.leagues(x.ids, x.k, lv, rand, lead) : G.teams(x.ids, x.k, o.how === 'even' ? lv : null, rand, lead)).map((m) => {
      const y = (i) => (o.how === 'any' ? 0 : lv[i] ?? 0), top = Math.max(...m.map(y)), c = m.filter((i) => y(i) === top), h = m.find((i) => lead.includes(i)) ?? c[rand(c.length)];
      return { gear: x.gear, ids: [h, ...m.filter((i) => i !== h)].map((i) => x.ids[i]) };
    });
  }) };
};

/* ═════════════ 화면 ═════════════ */
const KEY = 'sw-games', URL_R = 'https://lazygyu.github.io/roulette/';
const TABS = { roulette: '마블 룰렛', ladder: '사다리타기', team: '팀 나누기' };
let asked = false;  // 나누기를 눌렀는데 스키·보드를 안 고른 사람이 있었음 → 그 줄을 표시
let S = null, root = null, ctx = null, tab = 'roulette', L = null, shown = new Set(), moving = new Set(), T = null, playing = false, drew = [], ready = null;  // ready: 고른 뒤 브라우저가 바로 복사를 못 하게 한 명단
const bag = (o) => Object.assign(Object.create(null), o);  // 이름 → 값. 'constructor' 같은 이름도 그냥 이름
const load = () => { S = { names: '', results: '', by: 'k', k: 2, size: 4, how: 'like', kind: 'apart', lv: {}, gd: {}, ld: {} }; try { Object.assign(S, JSON.parse(sessionStorage.getItem(KEY) || '{}')); } catch { /* 처음 값 */ } ['lv', 'gd', 'ld'].forEach((k) => { S[k] = bag(S[k]); }); if (!KINDS[S.kind]) S.kind = 'apart'; };
/* 사람 한 줄을 고친 뒤 다시 그림: 위에 있던 결과가 사라져도 누른 자리가 그대로 있게 */
const redo = (el, find) => { const y = el.getBoundingClientRect().top; T = null; save(); paintBody(); const e = find(); if (!e) return; e.focus({ preventScroll: true }); scrollBy({ top: e.getBoundingClientRect().top - y, behavior: 'instant' }); };
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 저장 못 해도 됨 */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const list = () => G.names(S.names);
const LEVELS = ['초급', '초중급', '중급', '중상급', '상급'], HOW = { like: '비슷한 실력끼리', even: '팀마다 고르게', any: '실력 상관없이' }, KINDS = { apart: '스키·보드 따로', mix: '섞어서' }, GEAR = { ski: '스키', board: '보드' };
/* 팀의 실력 범위: '초급 ~ 중급' */
const span = (m) => { const L = m.map((x) => S.lv[x]).filter((x) => LV(x) != null).sort((a, b) => LV(a) - LV(b)); return !L.length ? '' : LV(L[0]) === LV(L[L.length - 1]) ? L[0] : `${L[0]} ~ ${L[L.length - 1]}`; };
const note = ({ gear, m }) => [GEAR[gear], S.how === 'like' && span(m)].filter(Boolean).join(' · ');  // 복사할 때 팀 이름 옆에
const HUE = ['#2563EB', '#EA580C', '#15803D', '#C026D3', '#A16207', '#0891B2', '#E11D48', '#6D28D9', '#64A30D', '#7C2D12', '#64748B', '#DB7093'];
const hue = (i) => HUE[i] || `oklch(var(--hl) .15 ${Math.round(i * 137.5) % 360})`;  // 열두 명이 넘으면 색을 이어서 만듦
const MAXL = 50;

const COPY = '카풀 명단 복사', againTxt = () => `${ready.length}명 이름 복사`;
function rouletteHTML() {
  return `<div class="toolbar"><button type="button" class="btn" data-gm="copyC">${ready ? againTxt() : COPY}</button></div><div class="card gm-frame">${playing ? `<iframe src="${URL_R}" title="마블 룰렛" allow="autoplay; fullscreen" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" referrerpolicy="no-referrer"></iframe>`
    : '<button type="button" class="btn gm-go" data-gm="play">룰렛 열기</button>'}</div>
    <p class="gm-src"><a href="${URL_R}" target="_blank" rel="noopener noreferrer">새 창에서 열기 ↗</a><a href="https://github.com/lazygyu/roulette" target="_blank" rel="noopener noreferrer">lazygyu/roulette ↗</a></p>`;
}
/* 사람이 많으면 칸을 좁고 낮게 */
const PAD = 14, colW = (n) => (n > 12 ? 62 : 74), rowH = (n) => (n > 24 ? 13 : n > 12 ? 17 : 22);
const X = (c) => colW(L.n) * (c + 0.5), Y = (r) => PAD + (r + 1) * rowH(L.n);
function pathOf(i) { return G.walk(L, i).map(([c, r], k) => `${k ? 'L' : 'M'}${X(c)} ${Y(r)}`).join(''); }
function ladderHTML() {
  const ns = list();
  if (ns.length < 2) return '<div class="card pad gm-empty">이름을 2명 이상 넣어 주세요.</div>';
  if (ns.length > MAXL) return `<div class="card pad gm-empty">사다리는 ${MAXL}명까지 됩니다. 지금 ${ns.length}명입니다.</div>`;
  if (!L || L.n !== ns.length) { L = null; }
  const nr = G.names(S.results).length;
  if (nr > ns.length) return `<div class="card pad gm-empty">결과가 ${nr}개, 이름이 ${ns.length}명입니다. 결과를 줄여 주세요.</div>`;  // 잘라내면 당첨이 빠질 수 있음
  const n = ns.length, w = colW(n) * n, res = drew;
  const bar = `<div class="toolbar"><button type="button" class="btn gm-main" data-gm="ladder">${L ? '다시 만들기' : '사다리 만들기'}</button>${L ? `<button type="button" class="btn" data-gm="all"${shown.size === n ? ' aria-disabled="true"' : ''}>모두 보기</button>` : ''}${L && shown.size === n ? '<span class="push"><button type="button" class="btn" data-gm="copyL">결과 복사</button></span>' : ''}</div>`;
  if (!L) return bar;
  const h = PAD * 2 + (L.rows + 1) * rowH(n);
  return `${bar}<div class="card gm-ladder" tabindex="0" role="group" aria-label="사다리"><div style="width:${w}px;--c:${colW(n)}px">
    <div class="gm-top">${ns.map((s, i) => `<button type="button" data-gmrun="${i}" style="--h:${hue(i)}" class="${shown.has(i) ? 'on' : ''}" title="${esc(s)}"><span>${esc(s)}</span><small>${shown.has(i) ? esc(res[L.end[i]]) : ''}</small></button>`).join('')}</div>
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><g class="gm-l">${ns.map((_, c) => `<path d="M${X(c)} ${Y(-1)}V${Y(L.rows)}"/>`).join('')}${L.rungs.map((g) => `<path d="M${X(g.c)} ${Y(g.r)}H${X(g.c + 1)}"/>`).join('')}</g>
      <g class="gm-p">${[...shown].map((i) => `<path data-p="${i}" d="${pathOf(i)}" style="stroke:${hue(i)}"/>`).join('')}</g></svg>
    <div class="gm-bot">${res.map((s, c) => { const who = L.end.indexOf(c), on = shown.has(who); return `<span class="${on ? 'on' : ''}" style="--h:${hue(who)}"><b title="${esc(s)}">${esc(s)}</b><small>${on ? esc(ns[who]) : ''}</small></span>`; }).join('')}</div></div></div>`;
}
function teamHTML() {
  const ns = list();
  if (ns.length < 2) return '<div class="card pad gm-empty">이름을 2명 이상 넣어 주세요.</div>';
  const who = [...new Set(ns)], lv = S.how !== 'any', apart = S.kind === 'apart', nl = who.filter((x) => S.ld[x]).length;
  const lack = [apart && ['스키·보드', who.filter((x) => !GEAR[S.gd[x]]).length], lv && ['실력', who.filter((x) => LV(S.lv[x]) == null).length]].filter((x) => x && x[1]).map(([t, n]) => `${t} ${n}명`).join(' · ');
  const seg = (act, cur, o, label) => `<span class="seg" role="group" aria-label="${label}">${Object.entries(o).map(([v, t]) => `<button type="button" data-gm="${act}" data-v="${v}" aria-pressed="${cur === v}">${t}</button>`).join('')}</span>`;
  const pick = (x) => { const c = S.lv[x] || ''; return `<div class="gm-lv${LV(c) == null ? ' no' : ''}${asked && !GEAR[S.gd[x]] ? ' miss' : ''}"><span>${esc(x)}</span><button type="button" class="chip-btn" data-gmld="${esc(x)}" aria-pressed="${!!S.ld[x]}" aria-label="${esc(x)} 조장">조장</button>${apart ? `<span class="seg" role="group" aria-label="${esc(x)} 장비">${Object.entries(GEAR).map(([g, t]) => `<button type="button" data-gmgd="${esc(x)}" data-v="${g}" aria-pressed="${S.gd[x] === g}">${t}</button>`).join('')}</span>` : ''}${lv ? `<select data-gmlv="${esc(x)}" aria-label="${esc(x)} 실력"><option value="">실력</option>${(c && !LEVELS.includes(c) ? [...LEVELS, c] : LEVELS).map((t) => `<option${t === c ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}</div>`; };
  return `<div class="toolbar">${seg('kind', S.kind, KINDS, '스키와 보드')}${seg('how', S.how, HOW, '실력')}${seg('by', S.by, { k: '팀 수', size: '팀 인원' }, '나누는 기준')}
      <label class="gm-num"><input type="number" min="${S.by === 'k' ? 2 : 1}" max="50" value="${S.by === 'k' ? S.k : S.size}" data-gmopt="${S.by}" aria-label="${S.by === 'k' ? '팀 수' : '팀 인원'}">${S.by === 'k' ? '팀' : '명씩'}</label>
      <button type="button" class="btn gm-main" data-gm="team">${T ? '다시 나누기' : '나누기'}</button>${T ? '<span class="push"><button type="button" class="btn" data-gm="copyT">결과 복사</button></span>' : ''}</div>
    <p class="cp-msg" id="gm-msg" role="alert" hidden></p>
    ${T ? `<div class="gm-teams">${T.map(({ gear, m }, i) => `<div class="card pad"><h3>${i + 1}팀 <small class="muted">${gear ? `${GEAR[gear]} ` : ''}${m.length}명${S.how !== 'any' && span(m) ? ` · ${esc(span(m))}` : ''}</small></h3><ul>${m.map((x, j) => `<li>${esc(x)}${j ? '' : ' <b class="gm-cap">조장</b>'}${S.how === 'any' ? '' : ` <small class="muted">${LV(S.lv[x]) == null ? '실력 모름' : esc(S.lv[x])}</small>`}</li>`).join('')}</ul></div>`).join('')}</div>` : ''}
    <div class="card pad gm-lvs${apart && lv ? '' : ' few'}"><h3>${[`조장${nl ? ` ${nl}명` : ''}`, apart && '스키·보드', lv && '실력'].filter(Boolean).join(' · ')} ${lack ? `<small class="cp-flag">${lack} 안 고름</small>` : ''}</h3><div>${who.map(pick).join('')}</div></div>`;
}
const body = () => ({ roulette: rouletteHTML, ladder: ladderHTML, team: teamHTML }[tab]());
function paintBody() { const e = root.querySelector('#gm-body'); if (e) e.innerHTML = body(); }
const resTxt = () => { const n = G.names(S.results).length; return n ? `${n}개` : ''; };
const countTxt = () => { const n = list().length; return n ? `${n}명` : ''; };
function paint() {
  const side = tab === 'roulette' ? '' : `<div class="card pad gm-side">
      <div class="gm-lab"><label for="gm-names">이름</label><span class="muted" id="gm-cnt">${countTxt()}</span></div>
      <textarea id="gm-names" rows="7" spellcheck="false" placeholder="한 줄에 한 명">${esc(S.names)}</textarea>
      <div class="gm-btns"><button type="button" class="btn" data-gm="import">카풀 명단 가져오기</button><button type="button" class="btn" data-gm="copyN">이름 복사</button><button type="button" class="btn" data-gm="clear">지우기</button></div>
      ${tab === 'ladder' ? `<div class="gm-lab"><label for="gm-res">결과</label><span class="muted" id="gm-rcnt">${resTxt()}</span></div><textarea id="gm-res" rows="4" spellcheck="false" placeholder="당첨&#10;꽝">${esc(S.results)}</textarea>` : ''}
    </div>`;  // 룰렛은 자체 이름 칸이 있어 여기서는 뺌 (2026-12-28 사용자 요청)
  root.innerHTML = `<div class="page-head"><h1>미니게임</h1></div>
    <nav class="gm-tabs seg" aria-label="게임">${Object.entries(TABS).map(([k, t]) => `<a href="#/games/${k}"${k === tab ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    <div${side ? ' class="gm-grid"' : ''}>${side}<div id="gm-body">${body()}</div></div>`;
}
function fill() {
  root.querySelector('#gm-names').value = S.names; root.querySelector('#gm-cnt').textContent = countTxt();
  const r = root.querySelector('#gm-res'); if (r) { r.value = S.results; root.querySelector('#gm-rcnt').textContent = resTxt(); }
  paintBody();
}
/* 어느 카풀에서 가져올지 고르게 해서 그 명단을 받음(같은 이름은 뒤에 번호). 안 고르면 null */
const btn = (act) => root.querySelector(`[data-gm="${act}"]`);
async function crew(act) {
  const t0 = tab;
  let C = null;
  btn(act).setAttribute('aria-disabled', 'true');
  try { C = await ctx.carpool(); } catch { /* 아래에서 알림 */ }
  const b = btn(act);  // 받는 동안 룰렛을 열면 단추가 새로 그려짐 → 다시 찾음
  b?.removeAttribute('aria-disabled');
  if (root.hidden || tab !== t0 || root.querySelector('dialog')) return null;  // 그새 다른 화면으로 감 · 이미 창이 뜸
  if (!C) { flash(b, false, '불러오지 못했습니다'); return null; }
  const L = await C.pick(root, { resorts: ctx.resorts }), all = new Set(L?.map((p) => p.name)), seen = new Set();
  return L && L.map((p) => { let name = p.name; for (let i = 2; seen.has(name); i++) { const x = `${p.name.slice(0, 17)} ${i}`; if (!all.has(x)) name = x; } seen.add(name); return { ...p, name }; });
}
const flash = (b, ok, bad = '복사하지 못했습니다') => { b.dataset.t ||= b.textContent; clearTimeout(+b.dataset.tm); b.textContent = ok ? '복사됨' : bad; b.dataset.tm = setTimeout(() => { b.textContent = b.dataset.t; }, 1500); };
const mark = (i) => { const n = root.querySelector(`[data-gmrun="${i}"]`); if (n) { n.classList.add('on'); n.querySelector('small').textContent = drew[L.end[i]]; } const b = root.querySelectorAll('.gm-bot > span')[L.end[i]]; if (b) { b.classList.add('on'); b.querySelector('small').textContent = list()[i]; } };
/* 한 명씩: 선이 내려가는 동안 결과를 가리고, 끝나면 표시 */
function run(ids) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, L0 = L, M0 = moving;
  const todo = ids.filter((i) => !shown.has(i) && !moving.has(i));
  if (!todo.length) return;
  const g = root.querySelector('.gm-p');
  todo.forEach((i) => {
    if (still) return;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', pathOf(i)); p.style.stroke = hue(i); g.appendChild(p);
    const len = p.getTotalLength();
    p.style.strokeDasharray = len; p.style.strokeDashoffset = len;
    p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 1600, easing: 'linear', fill: 'forwards' });
  });
  todo.forEach((i) => M0.add(i));
  setTimeout(() => {
    todo.forEach((i) => M0.delete(i));
    if (L !== L0) return;
    todo.forEach((i) => shown.add(i));
    const box = root.querySelector('.gm-ladder');
    if (tab !== 'ladder' || !box || moving.size) { if (box && tab === 'ladder') todo.forEach(mark); return; }  // 다른 줄이 내려가는 중이면 다시 그리지 않고 결과만 표시
    const sc = box.scrollLeft, e = document.activeElement, f = !root.contains(e) ? null : e === box ? '.gm-ladder' : e.dataset.gmrun ? `[data-gmrun="${e.dataset.gmrun}"]` : e.dataset.gm ? `[data-gm="${e.dataset.gm}"]` : null; paintBody(); root.querySelector('.gm-ladder').scrollLeft = sc; if (f) root.querySelector(f)?.focus({ preventScroll: true });
  }, still ? 0 : 1650);
}
const onClick = async (e) => {
  const r = e.target.closest('[data-gmrun]');
  if (r) { run([+r.dataset.gmrun]); return; }
  const w = e.target.closest('[data-gmld], [data-gmgd]');
  if (w) {
    const x = w.dataset.gmld ?? w.dataset.gmgd, g = w.dataset.v;
    if (g) S.gd[x] = g; else if (S.ld[x]) delete S.ld[x]; else S.ld[x] = 1;
    redo(w, () => [...root.querySelectorAll(g ? '[data-gmgd]' : '[data-gmld]')].find((q) => (g ? q.dataset.gmgd === x && q.dataset.v === g : q.dataset.gmld === x))); return;
  }
  const b = e.target.closest('[data-gm]');
  if (!b || b.getAttribute('aria-disabled') === 'true') return;
  const a = b.dataset.gm, ns = list();
  if (a === 'play') { playing = true; paintBody(); }
  else if (a === 'import') { const c = await crew(a); if (!c) return; S.names = c.map((p) => p.name).join('\n'); const by = (k) => Object.fromEntries(c.filter((p) => p[k]).map((p) => [p.name.slice(0, 20), p[k]])); const was = S, names = list(), pick = (k, now) => { const o = bag(now); names.forEach((x) => { if (!o[x] && was[k][x]) o[x] = was[k][x]; }); return o; };  // 카풀에 안 적힌 것은 여기서 고른 것을 그대로 둠
    S = { ...S, lv: pick('lv', by('level')), gd: pick('gd', by('gear')), ld: pick('ld') }; L = T = null; asked = false; save(); fill(); }
  else if (a === 'copyC') {
    const was = ready, c = was || await crew(a);
    if (!c) return;
    const ok = await ctx.copy(c.map((p) => p.name).join('\n')), e = btn(a);
    if (!e) return;
    ready = ok || was ? null : c; e.dataset.t = COPY;
    if (ready) { clearTimeout(+e.dataset.tm); e.textContent = againTxt(); } else flash(e, ok);  // 명단을 받아 오는 사이 '누른 직후' 가 지나 막는 브라우저가 있음 → 한 번 더 누르면 복사
  }
  else if (a === 'copyN') flash(b, ns.length > 0 && await ctx.copy(ns.join('\n')));
  else if (a === 'clear') { S.names = S.results = ''; S.lv = bag(); S.gd = bag(); S.ld = bag(); asked = false; L = T = null; save(); fill(); root.querySelector('#gm-names').focus(); }
  else if (a === 'ladder') { const w = G.names(S.results); while (w.length < ns.length) w.push(w.length || S.results.trim() ? '통과' : '당첨'); if (!S.results.trim()) w.fill('통과', 1); L = G.ladder(ns.length); drew = G.shuffle(w); shown = new Set(); moving = new Set(); paintBody(); root.querySelector('[data-gm="ladder"]').focus({ preventScroll: true }); }
  else if (a === 'all') run(ns.map((_, i) => i));
  else if (a === 'copyL') flash(b, await ctx.copy(`[사다리타기]\n${ns.map((n, i) => `${n} → ${drew[L.end[i]]}`).join('\n')}`));
  else if (a === 'by') { S.by = b.dataset.v; save(); paintBody(); root.querySelector(`[data-gm="by"][data-v="${S.by}"]`).focus({ preventScroll: true }); }
  else if (a === 'how' || a === 'kind') { S[a] = b.dataset.v; T = null; save(); paintBody(); root.querySelector(`[data-gm="${a}"][data-v="${S[a]}"]`).focus({ preventScroll: true }); }
  else if (a === 'team') {
    const seen = new Set(), R = G.divide(ns.map((x) => { const lead = !!S.ld[x] && !seen.has(x); seen.add(x); return { gear: GEAR[S.gd[x]] ? S.gd[x] : '', level: LV(S.lv[x]), lead }; }), { how: S.how, apart: S.kind === 'apart', by: S.by, k: S.k, size: S.size });  // 같은 이름이 둘이면 앞사람만 조장
    if (R.err) {
      const lost = [...new Set(ns)].filter((x) => !GEAR[S.gd[x]]);
      T = null; asked = R.err === 'gear'; paintBody();
      const m = root.querySelector('#gm-msg'); m.hidden = false;
      m.textContent = { gear: `스키·보드를 골라 주세요: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` 외 ${lost.length - 5}명` : ''}`, level: '실력을 먼저 골라 주세요.', two: '스키·보드를 따로 나누려면 2팀 이상이어야 합니다.', lead: `조장이 ${R.n}명이라 ${R.need}팀 이상이어야 합니다.`, size: `${R.gear ? `${GEAR[R.gear]} ` : ''}조장은 ${R.n}명인데 ${R.k}팀이 됩니다. 조장이나 팀 인원을 줄여 주세요.` }[R.err];
      (R.err === 'gear' ? [...root.querySelectorAll('[data-gmgd]')].find((q) => q.dataset.gmgd === ns[R.at]) : R.err === 'level' ? root.querySelector('[data-gmlv]') : root.querySelector('[data-gmopt]'))?.focus({ preventScroll: true });
      return;
    }
    asked = false; T = R.T.map((x) => ({ gear: x.gear, m: x.ids.map((i) => ns[i]) })); paintBody(); root.querySelector('[data-gm="team"]').focus({ preventScroll: true });
  }
  else if (a === 'copyT') flash(b, await ctx.copy(`[팀 나누기]\n${T.map((x, i) => `${i + 1}팀${note(x) ? ` (${note(x)})` : ''}: ${x.m.map((n, j) => (j ? n : `${n}(조장)`)).join(', ')}`).join('\n')}`));
};
const onInput = (e) => {
  const t = e.target;
  if (t.id === 'gm-names') { S.names = t.value; L = T = null; asked = false; root.querySelector('#gm-cnt').textContent = countTxt(); save(); paintBody(); }
  else if (t.id === 'gm-res') { S.results = t.value; L = null; root.querySelector('#gm-rcnt').textContent = resTxt(); paintBody(); save(); }
  else if (t.dataset.gmlv != null) { const x = t.dataset.gmlv; if (t.value) S.lv[x] = t.value; else delete S.lv[x]; redo(t, () => [...root.querySelectorAll('[data-gmlv]')].find((q) => q.dataset.gmlv === x)); }
  else if (t.dataset.gmopt) { const v = Math.max(1, Math.min(50, Math.floor(+t.value) || 1)); S[t.dataset.gmopt] = v; save(); }
};
window.SWGames = {
  G, TABS,
  mount(el, c, t) {
    ctx = c; if (!S) load();
    if (root !== el) { root = el; el.addEventListener('click', onClick); el.addEventListener('input', onInput); }
    tab = Object.prototype.hasOwnProperty.call(TABS, t) ? t : 'roulette'; playing = false; ready = null;
    paint();
  },
  busy: () => playing || !!L || !!T || !!root?.querySelector('dialog'),
  leave() { playing = false; if (root) { root.querySelector('dialog')?.remove(); const f = root.querySelector('iframe'); if (f) paintBody(); } },  // 다른 화면으로 가면 룰렛(소리·애니메이션) 멈춤
};
})();
