/* Snow World — 스키장 상세의 '셔틀버스'·'맛집' (app.js 가 상세 화면을 열 때 불러옴).
   셔틀: shuttle.json (공식 홈페이지 시간표를 옮긴 것). 오늘 운행이 확실한 노선만 '다음 버스'를 계산하고, 예약·조건부 노선은 시간표만.
   맛집: food/<id>.json (한국관광공사 목록 + 인스타그램·웹에서 소개된 것을 확인한 가게). 지도는 네이버 지도(누르기 전엔 안 부르고, 화면에 보일 때 부름).
   자동 갱신으로 상세 화면을 다시 그려도 지도·펼친 시간표가 그대로 있게, 만든 요소를 스키장별로 보관했다가 다시 끼움. */
(() => {
'use strict';
const N = {};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const href = (u) => (/^https?:\/\/[^\s\\]+$/i.test(String(u || '')) ? esc(u) : '#');
const telOf = (t) => (String(t || '').match(/\+?\d[\d-]{6,}/) || [''])[0].replace(/-/g, '');
const files = new Map();
const getJSON = (u) => { if (!files.has(u)) files.set(u, fetch(u).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).catch((e) => { files.delete(u); throw e; })); return files.get(u); };

/* ───────────── 셔틀 ───────────── */
const runsOf = (t) => (/간격/.test(t) ? [String(t)] : String(t || '').split(',')).map((s) => s.trim()).filter(Boolean);
/* 새벽 4시 전 시각(00:15 막차 등)은 전날 운행분 → 24시 이후로 셈 */
const NIGHT = 240;
const mins = (t) => { const m = String(t).match(/^(\d{1,2}):(\d{2})$/); if (!m) return null; const v = +m[1] * 60 + +m[2]; return v < NIGHT ? v + 1440 : v; };
/* 지금 → 운행일 기준 {ymd, min}: 새벽 4시 전이면 전날 */
N.day = (ymd, min) => { if (min >= NIGHT) return { ymd, min }; const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) - 1)); return { ymd: d.toISOString().slice(0, 10).replace(/-/g, ''), min: min + 1440 }; };
/* 이 노선이 그날 확실히 다니는지. run 이 없으면(예약제·조건부·요일 미확인) null = 모름 */
N.runsOn = (route, ymd, hol) => {
  const r = route.run;
  if (!r) return null;
  if (Array.isArray(r)) return r.some((x) => N.runsOn({ run: x }, ymd, hol));  // 기간마다 요일이 다른 노선
  if ((r.from && ymd < r.from) || (r.to && ymd > r.to)) return false;
  const w = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay();
  if (hol && r.xhol) return false;  // 평일 시간표: 공휴일 제외
  return !r.dow || r.dow.includes(w) || (!!r.hol && hol);
};
/* 다음에 탈 수 있는 곳·시각 {t, stop, wait(분)} — 없으면 null.
   rb: 오는 편에서 리조트 안에 타는 곳이 여러 곳이면 그 수(앞에서부터), ok: 그날 다니는 시각만 고르는 거름.
   via: 가는 편처럼 중간 정류장에서도 타는 방향. 첫 정류장은 떠났어도 아직 안 지난 정류장이 있는 편이면 그 정류장 (정류장마다 편수가 같을 때만) */
N.next = (stops, now, via = false, rb = 1, ok = () => true) => {
  if (!stops.length) return null;
  if (!via && rb > 1) return stops.slice(0, rb).flatMap((s) => runsOf(s[1]).filter(ok).map((t) => ({ t, stop: s[0], wait: (mins(t) ?? -1) - now }))).filter((x) => x.wait >= 0).sort((a, b) => a.wait - b.wait)[0] || null;
  const cols = stops.map((s) => runsOf(s[1])), at = (i, k) => { const m = mins(cols[i][k]); return m != null && m >= now ? { t: cols[i][k], stop: stops[i][0], wait: m - now } : null; };
  const n = cols[0].length, last = Math.max(1, stops.length - 1);
  const use = via ? stops.map((_, i) => i).filter((i) => i < last && cols[i].length === n) : [0];
  const runs = cols[0].map((t, k) => [ok(t) ? mins(t) : null, k]).filter((x) => x[0] != null).sort((a, b) => a[0] - b[0]);
  for (const [, k] of runs) for (const i of use) { const x = at(i, k); if (x) return x; }
  return null;
};
const tbl = (stops, title) => {
  if (!stops.length) return '';
  const cols = stops.map((s) => runsOf(s[1])), n = Math.max(...cols.map((c) => c.length)), grid = cols.every((c) => c.length === n) && n > 1;
  return `<div class="sh-dir"><h4>${title}</h4><div class="tbl-wrap"><table class="sh-t"><tbody>${stops.map((s, i) => `<tr><th scope="row"${s[2] ? ` title="${esc(s[2])}"` : ''}>${esc(s[0])}${s[2] ? `<small>${esc(s[2])}</small>` : ''}</th>${grid ? cols[i].map((t) => `<td>${esc(t)}</td>`).join('') : `<td class="one">${esc(s[1] || (i === stops.length - 1 ? '도착' : '경유'))}</td>`}</tr>`).join('')}</tbody></table></div></div>`;
};
const wait = (m) => (m < 1 ? '지금' : m < 60 ? `${m}분 뒤` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''} 뒤`);
/* 기간의 첫 운행일(요일까지 맞는 날) */
const firstDay = (x) => { for (let i = 0; i < 7; i++) { const d = new Date(Date.UTC(+x.from.slice(0, 4), +x.from.slice(4, 6) - 1, +x.from.slice(6) + i)); if (!x.dow || x.dow.includes(d.getUTCDay())) return d.toISOString().slice(0, 10).replace(/-/g, ''); } return x.from; };
/* c: 운행일 기준 {ymd, min, hol, cal: 새벽 4시 전이면 달력 날짜 기준 {ymd, min, hol}} */
function routeSum(q, c) {
  const on = N.runsOn(q, c.ymd, c.hol);
  /* only: 어떤 날에만 다니는 시각 {시각: [기간…]} — ask 가 붙은 기간은 공지를 봐야 아는 날 */
  const when = (t) => { const L = q.only?.[t]; return L ? L.find((x) => N.runsOn({ run: x }, c.ymd, c.hol)) : {}; };
  const left = on ? [N.next(q.go, c.min, true, 1, when), N.next(q.ret, c.min, false, q.rb, when)] : [];
  if (c.cal && !left[0] && !left[1]) return routeSum(q, c.cal);  // 새벽: 어제 막차가 끝났으면 오늘 첫차
  if (on === false || (q.per && N.runsOn({ run: q.per }, c.ymd, c.hol) === false)) {  // per: 예약·조건부 노선의 운행 기간
    const rs = [].concat(on === false ? q.run : q.per), live = rs.some((x) => !(x.from && c.ymd < x.from) && !(x.to && c.ymd > x.to)), from = rs.filter((x) => x.from > c.ymd).map(firstDay).sort()[0];
    return `<span class="sh-off">${live ? '오늘 쉼' : from ? `${+from.slice(4, 6)}/${+from.slice(6)}부터` : '운행 끝'}</span>`;
  }
  if (on) {
    const [g, b] = left;
    const one = (x, t) => (x ? `<span class="sh-next"><small>${t}</small> <b>${esc(x.t)}</b> <small>${esc(short(x.stop))} · ${when(x.t).ask ? '확인 필요' : wait(x.wait)}</small></span>` : '');
    return g || b ? one(g, '가는 편') + one(b, '오는 편') : '<span class="sh-off">오늘 끝</span>';
  }
  const L = q.go.length ? q.go : q.ret, a = L[0], z = L[L.length - 1], t = a && runsOf(a[1]);
  return a ? `<span class="sh-next"><b>${esc(t[0])}</b> <small>${esc(a[0])}${t.length > 1 ? ` 외 ${t.length - 1}회` : z !== a && /도착/.test(z[0]) ? ` → ${esc(runsOf(z[1])[0])}` : ''}</small></span>` : '';
}
N.sum = routeSum;
const short = (s) => s.replace(/\s*\(.*?\)/g, '').trim() || s;
const AREAS = ['서울', '경기', '인천', '강원', '충청', '영남', '호남', '역·터미널', '리조트 내'];
function shuttleBody(d, c) {
  if (!d) return '<div class="empty-state">셔틀 자료가 없습니다.</div>';
  const links = [...(d.book || []).map((b) => `<a class="btn sh-book" href="${href(b[1])}" target="_blank" rel="noopener">${esc(b[0])} ↗</a>`), ...(d.src || []).map((b) => `<a class="btn" href="${href(b[1])}" target="_blank" rel="noopener">${esc(b[0])} ↗</a>`),
    ...(d.tel || []).map((t) => `<a class="btn" href="tel:${telOf(t[0])}">${esc(t[1])} ${esc(t[0])}</a>`)].join('');
  const rs = d.routes || [], areas = AREAS.filter((a) => rs.some((q) => q.a === a));
  return `${d.note ? `<p class="sh-note">${esc(d.note)}</p>` : ''}
    ${areas.length > 1 ? `<div class="sh-areas" role="group" aria-label="지역">${['전체', ...areas].map((a, i) => `<button type="button" class="fchip" data-sharea="${i ? esc(a) : ''}" aria-pressed="${!i}">${esc(a)}</button>`).join('')}</div>` : ''}
    <div class="sh-list">${areas.flatMap((a) => rs.filter((q) => q.a === a)).map((q) => `<details class="sh-r" data-area="${esc(q.a)}"><summary><span class="sh-n"><b>${esc(q.n)}</b><small>${[q.a, q.d, q.f === '무료' && !/무료/.test(q.n) ? '무료' : ''].filter(Boolean).map(esc).join(' · ')}</small></span><span class="sh-s" data-shsum="${rs.indexOf(q)}">${routeSum(q, c)}</span></summary>
      <div class="sh-b">${tbl(q.go, '스키장 가는 편')}${tbl(q.ret, '스키장에서 오는 편')}${q.f && q.f !== '무료' ? `<p class="sh-note">요금 ${esc(q.f)}</p>` : ''}${q.note ? `<p class="sh-note">${esc(q.note)}</p>` : ''}${q.url ? `<p class="sh-note"><a href="${href(q.url)}" target="_blank" rel="noopener">예약·안내 ↗</a></p>` : ''}</div></details>`).join('')}</div>
    <div class="ov-links sh-links">${links}</div>`;
}

/* ───────────── 맛집 ───────────── */
const PAGE = 12;
const GROUP = { 한식: ['한식'], 카페: ['카페', '찻집', '빵집', '음료'] };
/* 소개된 가게: 인스타그램 계정·글(ig, po) 또는 웹 소개 글(w) 이 있는 곳 */
const told = (x) => !!(x.ig || x.po || x.w), fame = (x) => (x.k || 0) + (x.w?.length || 0);
N.pick = (items, f) => items.filter((x) => (f === 'ig' ? told(x) : f === '전체' ? true : f === '그 외' ? !Object.values(GROUP).flat().includes(x.c) : GROUP[f]?.includes(x.c)));
const naverSearch = (x) => `https://map.naver.com/p/search/${encodeURIComponent(`${x.n} ${x.a.split(' ').slice(1, 4).join(' ')}`.trim())}`;
/* 사진이 없거나(또는 주소가 끊겼을 때) 자리 그림: 카페·빵집은 잔, 나머지는 수저 */
const noPic = (x) => `<span class="fd-no" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22">${GROUP['카페'].includes(x.c) ? '<path d="M5 9h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h1.5a2 2 0 0 1 0 5H16M8 6V4M12 6V4"/>' : '<path d="M8 4v16M5.5 4v4a2.5 2.5 0 0 0 5 0V4M16 20v-7M16 4c-2 0-3 2.2-3 4.6S14.2 13 16 13s3-2 3-4.4S18 4 16 4z"/>'}</svg></span>`;
let mapsP = null, denied = false;
const loadMaps = (id) => {
  if (denied) return Promise.reject(new Error('auth'));
  if (window.naver?.maps?.Service) return Promise.resolve();
  if (!mapsP) mapsP = new Promise((ok, no) => {
    const s = document.createElement('script');
    window.navermap_authFailure = () => { denied = true; mapsP = null; no(new Error('auth')); keeps.forEach((k) => k.fd?.dead()); };  // 인증 거부는 지도가 만들어진 뒤에 올 수도 있음
    s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(id)}&submodules=geocoder`;
    s.async = true; s.onerror = () => { mapsP = null; s.remove(); no(new Error('load')); };
    s.onload = () => { const t0 = Date.now(), w = () => (window.naver?.maps?.Service ? ok() : Date.now() - t0 > 10000 ? (mapsP = null, no(new Error('time'))) : setTimeout(w, 60)); w(); };  // geocoder 모듈은 이어서 따로 받아짐
    document.head.appendChild(s);
  });
  return mapsP;
};
const kmBetween = (a, b) => { const R = Math.PI / 180, h = Math.sin((b[0] - a[0]) * R / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(b[0] * R) * Math.sin((b[1] - a[1]) * R / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

/* 그 가게를 소개한 인스타그램 글 (글 번호만 갖고 있음 — 글·사진은 옮기지 않음) */
const posts = (x) => { const L = (x.po || []).filter((c) => /^[\w-]{5,20}$/.test(c)).slice(0, x.w ? 2 : 3); return L.map((c, i) => `<a href="https://www.instagram.com/p/${c}/" target="_blank" rel="noopener"${i ? '' : ` title="${esc(x.n)} 이야기가 나온 글 ${x.k || L.length}개"`}>인스타 글${L.length > 1 ? ` ${i + 1}` : ''} ↗</a>`).join(''); };

/* 웹 소개 글(잡지·신문·지자체 등) 주소만. 인스타그램 글도 있으면 합쳐 셋까지 */
const webs = (x) => { const L = (x.w || []).filter((u) => /^https?:\/\//.test(u)).slice(0, x.po ? 1 : 2); return L.map((u, i) => `<a href="${href(u)}" target="_blank" rel="noopener noreferrer">소개 글${L.length > 1 ? ` ${i + 1}` : ''} ↗</a>`).join(''); };

class Food {
  constructor(el, r, d, mapId) {
    Object.assign(this, { el, r, mapId, items: d.items.map((x, i) => ({ ...x, i })), tags: d.tags || [], q: d.q || '', f: '전체', n: PAGE, sel: -1, map: null, marks: new Map() });
    const igs = N.pick(this.items, 'ig').length;
    if (igs) this.f = 'ig';
    const fs = [igs && ['ig', '소개된 곳'], ['전체', '전체'], ...Object.keys(GROUP).map((g) => [g, g]), ['그 외', '그 외']].filter((x) => x && N.pick(this.items, x[0]).length);
    el.innerHTML = `<div class="fd-bar"><span class="fd-f" role="group" aria-label="갈래">${fs.map(([v, t]) => `<button type="button" class="fchip" data-fdf="${v}" aria-pressed="${v === this.f}">${t}</button>`).join('')}</span>
        ${this.tags.map((t) => `<a class="fd-tag" href="https://www.instagram.com/explore/tags/${encodeURIComponent(t)}/" target="_blank" rel="noopener">#${esc(t)} ↗</a>`).join('')}${this.q ? `<a class="fd-tag" href="https://map.naver.com/p/search/${encodeURIComponent(this.q)}" target="_blank" rel="noopener">네이버 지도 ‘${esc(this.q)}’ ↗</a>` : ''}</div>
      <div class="fd-grid"><div class="fd-map" role="region" aria-label="${esc(r.name)} 주변 음식점 지도"><div class="fd-ph">지도 불러오는 중…</div></div><div class="fd-side"><ul class="fd-list"></ul></div></div>
      <p class="fd-src">자료·사진: 한국관광공사</p>`;
    this.list();
    el.addEventListener('click', (e) => this.click(e));
    el.addEventListener('error', (e) => { const li = e.target.tagName === 'IMG' && e.target.closest('[data-fd]'); if (li) { const x = this.items[+li.dataset.fd]; delete x.p; e.target.outerHTML = noPic(x); } }, true);
    this.wait();
  }
  /* 화면에 보일 때 지도를 만듦 */
  wait() {
    if (!this.mapId) { this.noMap(); return; }
    this.io?.disconnect();
    this.io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { this.io.disconnect(); this.start(); } }, { rootMargin: '300px' });
    this.io.observe(this.el.querySelector('.fd-map'));
  }
  noMap() {
    const box = this.el.querySelector('.fd-map');
    box.innerHTML = `<div class="fd-ph"><span>지도를 불러오지 못했습니다</span>${this.mapId && !denied ? '<button type="button" class="btn">다시 시도</button>' : ''}</div>`;
    box.querySelector('button')?.addEventListener('click', () => { box.innerHTML = '<div class="fd-ph">지도 불러오는 중…</div>'; this.start(); }, { once: true });
  }
  drop() { this.io?.disconnect(); const m = this.map; this.map = null; this.marks.clear(); m?.destroy?.(); }  // 오래전에 본 스키장의 지도는 메모리에서 내림
  dead() { this.map = null; this.marks.clear(); this.noMap(); }
  /* 숨어 있는 동안 창 크기가 바뀌면 네이버 지도가 크기를 0으로 알고 있음 → 다시 보일 때 맞춤 */
  shown() {
    const box = this.el.querySelector('.fd-map'), M = window.naver?.maps;
    if (!this.map || !M || !box.clientWidth) return;
    const z = this.map.getSize();
    if (Math.abs(z.width - box.clientWidth) > 1 || Math.abs(z.height - box.clientHeight) > 1) { this.map.setSize(new M.Size(box.clientWidth, box.clientHeight)); this.draw(true); }
  }
  /* '소개된 곳' 은 글이 많은 순(같으면 받은 순서 — 위치를 찾은 뒤에도 줄이 안 움직이게), 나머지는 가까운 순 */
  rows() { const near = (a, b) => (a.d ?? 1e9) - (b.d ?? 1e9) || a.i - b.i; return N.pick(this.items, this.f).sort(this.f === 'ig' ? (a, b) => fame(b) - fame(a) || a.i - b.i : near); }
  list() {
    const all = this.rows(), rows = all.slice(0, this.n), at = document.activeElement?.dataset?.fdgo, held = at != null && this.el.contains(document.activeElement);
    this.el.querySelector('.fd-list').innerHTML = rows.map((x) => `<li class="${x.i === this.sel ? 'on' : ''}" data-fd="${x.i}">
        ${x.p ? `<img src="${href(x.p)}" alt="" loading="lazy" width="84" height="56" referrerpolicy="no-referrer">` : noPic(x)}
        <div class="fd-t"><button type="button" class="fd-n" data-fdgo="${x.i}">${esc(x.n)}</button><span class="muted">${[x.c, x.m, x.d != null ? `${x.d < 10 ? x.d.toFixed(1) : Math.round(x.d)}km` : ''].filter(Boolean).map(esc).join(' · ')}</span><span class="muted fd-a">${esc(x.a.replace(/^(\S+도|서울\S*|강원|경기|전북|충북|충남|경북)\s+/, ''))}</span>
          <span class="fd-l">${x.ig ? `<a href="${href(x.ig)}" target="_blank" rel="noopener">인스타그램 ↗</a>` : ''}${posts(x)}${webs(x)}<a href="${esc(naverSearch(x))}" target="_blank" rel="noopener">네이버 지도 ↗</a>${telOf(x.t) ? `<a href="tel:${telOf(x.t)}">전화</a>` : ''}</span></div></li>`).join('')
      + (all.length > this.n ? `<li class="fd-more"><button type="button" class="btn" data-fdmore>더 보기 ${all.length - this.n}곳</button></li>` : '');
    if (held) this.el.querySelector(`[data-fdgo="${at}"]`)?.focus({ preventScroll: true });
  }
  async start() {
    try { await loadMaps(this.mapId); } catch { this.noMap(); return; }
    const M = window.naver?.maps, box = this.el.querySelector('.fd-map');
    if (!M || denied) { this.noMap(); return; }
    if (!box.clientWidth) { this.wait(); return; }  // 받는 사이 다른 화면으로 감 — 다시 보일 때 만듦
    box.innerHTML = '';
    this.map = new M.Map(box, { center: new M.LatLng(this.r.lat, this.r.lon), zoom: 13, scrollWheel: false, zoomControl: true, zoomControlOptions: { position: M.Position.TOP_RIGHT, style: M.ZoomControlStyle.SMALL }, mapDataControl: false });
    this.home = new M.Marker({ map: this.map, position: new M.LatLng(this.r.lat, this.r.lon), zIndex: 50, clickable: false, icon: { content: `<div class="fd-home">${esc(this.r.short || this.r.name)}</div>`, anchor: new M.Point(0, 0) } });
    this.draw(true);
    this.locate(true);
  }
  /* 주소만 있는 가게(인스타그램에서 찾은 곳)의 위치: 목록에 나온 것만 네이버 지도에서 그때그때 찾음 — 저장하지 않음 */
  async locate(fit) {
    const M = window.naver?.maps, map = this.map;
    if (!map || !M?.Service) return;
    const lack = this.rows().slice(0, this.n).filter((x) => x.y == null && !x.asked);
    if (!lack.length) return;
    await Promise.all(lack.map((x) => new Promise((ok) => {
      x.asked = true;
      const t = setTimeout(ok, 8000);
      try { M.Service.geocode({ query: x.a }, (st, res) => { clearTimeout(t); const a = st === M.Service.Status.OK && res?.v2?.addresses?.[0]; if (a) { x.y = +a.y; x.x = +a.x; x.d = Math.round(kmBetween([this.r.lat, this.r.lon], [x.y, x.x]) * 10) / 10; } ok(); }); } catch { clearTimeout(t); ok(); }
    })));
    if (this.map === map && lack.some((x) => x.y != null)) { this.list(); this.draw(fit); }
  }
  draw(fit) {
    if (!this.map || !window.naver?.maps) return;
    const M = window.naver.maps, show = new Set(this.rows().filter((x) => x.y != null).slice(0, this.f === 'ig' ? 99 : Math.max(this.n, 30)).map((x) => x.i));
    this.marks.forEach((m, i) => { if (!show.has(i)) { m.setMap(null); this.marks.delete(i); } });
    show.forEach((i) => {
      const x = this.items[i], on = i === this.sel;
      const icon = { content: `<div class="fd-pin${told(x) ? ' ig' : ''}${on ? ' on' : ''}">${on || (told(x) && this.f === 'ig') ? `<b>${esc(x.n)}</b>` : ''}</div>`, anchor: new M.Point(7, 7) };
      let m = this.marks.get(i);
      if (!m) { m = new M.Marker({ map: this.map, position: new M.LatLng(x.y, x.x), title: x.n, icon }); M.Event.addListener(m, 'click', () => this.select(i, true)); this.marks.set(i, m); }
      else m.setIcon(icon);
      m.setZIndex(on ? 100 : told(x) ? 20 : 10);
    });
    if (fit) {
      const got = this.rows().filter((x) => x.y != null), by = got.filter((x) => x.d <= 15), near = (by.length ? by : got).slice(0, this.f === 'ig' ? 8 : 15);  // 먼 가게 하나 때문에 지도가 넓어지지 않게
      if (near.length) { const b = new M.LatLngBounds(new M.LatLng(this.r.lat, this.r.lon), new M.LatLng(this.r.lat, this.r.lon)); near.forEach((x) => b.extend(new M.LatLng(x.y, x.x))); this.map.fitBounds(b, { top: 30, right: 60, bottom: 30, left: 40 }); }
    }
  }
  select(i, fromMap) {
    this.sel = i;
    if (fromMap) { const at = this.rows().findIndex((x) => x.i === i); if (at >= this.n) this.n = at + 1; }
    this.list(); this.draw(false);
    const x = this.items[i], M = window.naver?.maps;
    if (this.map && M && x.y != null) this.map.panTo(new M.LatLng(x.y, x.x));
    const li = this.el.querySelector(`[data-fd="${i}"]`), box = this.el.querySelector('.fd-side');
    if (fromMap && li && box.scrollHeight > box.clientHeight) box.scrollTop = li.offsetTop - 8;
    if (!fromMap) li?.querySelector('.fd-n')?.focus({ preventScroll: true });
  }
  click(e) {
    const f = e.target.closest('[data-fdf]');
    if (f) { this.f = f.dataset.fdf; this.n = PAGE; this.sel = -1; this.el.querySelectorAll('[data-fdf]').forEach((b) => b.setAttribute('aria-pressed', b === f)); this.el.querySelector('.fd-side').scrollTop = 0; this.list(); this.draw(true); this.locate(true); return; }
    if (e.target.closest('[data-fdmore]')) { const n0 = this.n; this.n += 20; this.list(); this.draw(false); this.locate(false); this.el.querySelectorAll('.fd-n')[n0]?.focus({ preventScroll: true }); return; }
    const g = e.target.closest('[data-fdgo]');
    if (g) this.select(+g.dataset.fdgo, false);
  }
}

/* ───────────── 상세 화면에 끼우기 ───────────── */
/* 최근에 본 세 곳까지: 다른 스키장에 갔다 '뒤로' 와도 길이가 그대로라 보던 자리로 돌아감 */
const keeps = new Map();
let cur = null, tick = null;
if (typeof document !== 'undefined' && document.addEventListener) { setInterval(() => { if (!document.hidden) tick?.(); }, 30000); document.addEventListener('visibilitychange', () => { if (!document.hidden) tick?.(); }); }  // '12분 뒤' 가 멈춰 있지 않게
const failed = (box, again) => { box.innerHTML = '<div class="empty-state">자료를 불러오지 못했습니다. <button type="button" class="btn">다시 시도</button></div>'; box.querySelector('button').addEventListener('click', again, { once: true }); };
/* c: { now() → {ymd, min(지금 분)}, isHol(ymd), mapId, short } */
N.mount = (view, r, c) => {
  const mine = keeps.get(r.id) || {};
  keeps.delete(r.id); keeps.set(r.id, mine); cur = mine;
  if (keeps.size > 3) { const [id, old] = keeps.entries().next().value; keeps.delete(id); old.fd?.drop(); }
  const put = (name, make) => {
    const slot = view.querySelector(`[data-near="${name}"]`);
    if (!slot) return null;
    if (mine[name]) { if (slot !== mine[name]) slot.replaceWith(mine[name]); return mine[name]; }
    mine[name] = slot; make(slot);
    return slot;
  };
  const clock = () => { const t = c.now(), d = N.day(t.ymd, t.min); mine.c = { ...d, hol: c.isHol(d.ymd), cal: d.ymd === t.ymd ? null : { ...t, hol: c.isHol(t.ymd) } }; };
  clock();
  const sums = () => { clock(); if (!mine.data) return; mine.shuttle.querySelectorAll('[data-shsum]').forEach((s) => { const h = routeSum(mine.data.routes[+s.dataset.shsum], mine.c); if (s.innerHTML !== h) s.innerHTML = h; }); };
  const makeS = (slot) => { slot.innerHTML = '<div class="muted">불러오는 중…</div>'; getJSON('shuttle.json').then((j) => { mine.data = j.resorts[r.id] || null; slot.innerHTML = shuttleBody(mine.data, mine.c); }).catch(() => failed(slot, () => makeS(slot))); };
  const makeF = (slot) => { slot.innerHTML = '<div class="muted">불러오는 중…</div>'; getJSON(`food/${r.id}.json`).then((d) => { slot.innerHTML = ''; if (!d.items.length) { slot.innerHTML = '<div class="empty-state">음식점 자료가 없습니다.</div>'; return; } mine.fd = new Food(slot, { ...r, short: c.short }, d, c.mapId); }).catch(() => failed(slot, () => makeF(slot))); };
  const s = put('shuttle', (slot) => {
    makeS(slot);
    slot.addEventListener('click', (e) => { const b = e.target.closest('[data-sharea]'); if (!b) return; slot.querySelectorAll('[data-sharea]').forEach((x) => x.setAttribute('aria-pressed', x === b)); slot.querySelectorAll('.sh-r').forEach((x) => { x.hidden = !!b.dataset.sharea && x.dataset.area !== b.dataset.sharea; }); });
  });
  put('food', makeF);
  mine.fd?.shown();
  if (s) sums();
  tick = () => { if (mine === cur && mine.shuttle?.offsetParent) sums(); };
};
window.SWNear = N;
})();
