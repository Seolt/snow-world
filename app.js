/* Snow World — 방문객용 스키장 기상 정보 서비스 (프레임워크 없음).
   data.json 하나만 읽는다: GitHub Pages 에선 30분마다 빌드된 정적 파일, 로컬에선 server.py 가 즉석 생성.

   화면
     #/               Overview      — 전체 스키장 비교 (요약 답변 + 비교 테이블)
     #/forecast       Weather Matrix — 스키장 × 날짜, 7가지 기상 요소, 주간/월간
     #/r/<id>[/<ymd>] Resort Detail — 현재 · 슬로프 · 초단기 · 시간별 · 일별 · 주간 · 월간

   데이터 원칙: 제공되지 않는 값은 만들지 않는다. 미확인(null)과 0 을 구분하고,
   관측(obs) · 단기예보(short) · 중기예보(mid) · 미제공(none) 을 모든 화면에서 같은 규칙으로 구분한다. */

/* ───────────────────────── utils ───────────────────────── */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* 외부 데이터(리조트 사이트·API)에서 온 주소는 http(s)·사이트 내부 경로만 허용 — javascript:/data: 등 차단 */
const safeUrl = (u) => { const t = String(u ?? '').trim(); if (!t || /[\x00-\x20\x7f\\]/.test(t) || t.startsWith('//')) return '#'; if (/^https?:\/\//i.test(t)) return t; return /:/.test(t.split(/[/?#]/)[0]) ? '#' : t; };
const hrefOf = (u) => esc(safeUrl(u));
const YT_EMBED = /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]+$/;
const isNum = (v) => v != null && !Number.isNaN(v);
const fmt = (v, d = 1) => (isNum(v) ? Number(v).toFixed(d) : '—');
const signed = (v, d = 1) => { if (!isNum(v)) return '—'; const r = +Number(v).toFixed(d); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(d); };
const deg = (v) => (isNum(v) ? `${signed(v, 0)}°` : '—');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const PTY = { 0: '', 1: '비', 2: '비/눈', 3: '눈', 4: '소나기', 5: '빗방울', 6: '빗방울눈날림', 7: '눈날림' };
const SKY = { 1: '맑음', 3: '구름많음', 4: '흐림' };
const DIR16 = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
const dirName = (d) => (isNum(d) ? DIR16[Math.round(d / 22.5) % 16] + '풍' : '');
// 공휴일 (양력 고정 + 2027 설 연휴·대체공휴일)
const HOLIDAYS = { '20261225': '성탄절', '20270101': '신정', '20270205': '설 연휴', '20270206': '설날', '20270207': '설 연휴', '20270208': '대체공휴일', '20270301': '삼일절' };

// YYYYMMDD 날짜 연산 (UTC 기준 순수 달력 계산)
const ymdToDate = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)));
const dateToYmd = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
const addDays = (s, n) => dateToYmd(new Date(ymdToDate(s).getTime() + n * 864e5));
const dow = (s) => ymdToDate(s).getUTCDay();
const isWe = (s) => { const w = dow(s); return w === 0 || w === 6; };
const md = (s) => `${+s.slice(4, 6)}/${+s.slice(6, 8)}`;
const dayLabel = (s) => `${md(s)} ${DOW[dow(s)]}`;
const hhmm = (t) => (t && t.length >= 12 ? `${t.slice(8, 10)}:${t.slice(10, 12)}` : '');
const baseLabel = (b) => (b && b.length >= 12 ? `${md(b.slice(0, 8))} ${hhmm(b)}` : b || '—');

/* 기상청 겨울철 체감온도 (기온 ≤ 10°C, 풍속 ≥ 1.3 m/s 에서만 적용) */
function feels(t, ws) {
  if (!isNum(t)) return null;
  if (!isNum(ws) || t > 10 || ws < 1.3) return t;
  const v = Math.pow(ws * 3.6, 0.16);
  return 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * v * t;
}

/* 일출·일몰 (NOAA 근사식, 계산값) → "07:38" */
function sunTimes(lat, lon, ymd) {
  const d = ymdToDate(ymd);
  const n = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5);
  const g = (2 * Math.PI / 365) * (n - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const r = Math.PI / 180;
  const ha = Math.acos(Math.cos(90.833 * r) / (Math.cos(lat * r) * Math.cos(decl)) - Math.tan(lat * r) * Math.tan(decl)) / r;
  const f = (m) => { m = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`; };
  return { rise: f(720 - 4 * (lon + ha) - eq + 540), set: f(720 - 4 * (lon - ha) - eq + 540) };
}

/* ───────────────────────── icons ───────────────────────── */
const ICON = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
  partly: '<circle cx="9" cy="9" r="3.2"/><path d="M9 2.8v1.5M3 9H1.6M4.6 4.6l1 1M13.4 4.6l-1 1"/><path d="M8.5 19.5h9a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.3 1.2 2.9 2.9 0 0 0 0 5.8z"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .4-8 5.8 5.8 0 0 0-11 1.4A3.3 3.3 0 0 0 7 18.5z"/>',
  snow: '<path d="M7 14.5h10.5a4 4 0 0 0 .4-8 5.8 5.8 0 0 0-11 1.4A3.3 3.3 0 0 0 7 14.5z"/><path d="M8.5 18v.01M12 20v.01M15.5 18v.01M10.2 21.5v.01M13.8 21.5v.01" stroke-width="2.4"/>',
  rain: '<path d="M7 14.5h10.5a4 4 0 0 0 .4-8 5.8 5.8 0 0 0-11 1.4A3.3 3.3 0 0 0 7 14.5z"/><path d="M9 17l-1 3M13 17l-1 3M17 17l-1 3"/>',
  sleet: '<path d="M7 14.5h10.5a4 4 0 0 0 .4-8 5.8 5.8 0 0 0-11 1.4A3.3 3.3 0 0 0 7 14.5z"/><path d="M9 17l-1 3M16 17l-1 3"/><path d="M12.5 19v.01" stroke-width="2.4"/>',
};
const KIND_RANK = { snow: 5, sleet: 4, rain: 3, cloud: 2, partly: 1, sun: 0 };
function wxKind(wf) {
  if (!wf) return null;
  if (wf.includes('비/눈') || wf.includes('눈/비') || wf.includes('빗방울눈')) return 'sleet';
  if (wf.includes('눈')) return 'snow';
  if (wf.includes('비') || wf.includes('소나기') || wf.includes('빗방울')) return 'rain';
  if (wf.includes('흐')) return 'cloud';
  if (wf.includes('구름')) return 'partly';
  return 'sun';
}
const hourWf = (h) => (h.pty ? PTY[h.pty] : SKY[h.sky] || '');
function wxIcon(wf, label = '') {
  const k = wxKind(wf);
  if (!k) return '';
  const color = k === 'snow' || k === 'sleet' ? 'var(--snow)' : k === 'sun' ? 'var(--ink)' : 'var(--ink-2)';
  const t = `${label ? label + ' ' : ''}${wf}`;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${esc(t)}"><title>${esc(t)}</title>${ICON[k]}</svg>`;
}
const worstWf = (a, b) => ((KIND_RANK[wxKind(a)] ?? -1) >= (KIND_RANK[wxKind(b)] ?? -1) ? a : b);

/* ───────────────────────── scales ─────────────────────────
   같은 기상 요소는 모든 스키장·날짜에 같은 범례/스케일. 0 과 미확인(null, 빗금)은 다르게 그린다. */
const TBINS = [
  { max: -10, c: '#1E40AF', l: '≤−10' }, { max: -6, c: '#3B82F6', l: '−6' }, { max: -2, c: '#BFDBFE', l: '−2' },
  { max: 2, c: '#EEF2F6', l: '2' }, { max: 6, c: '#FED7AA', l: '6' }, { max: 10, c: '#FB923C', l: '10' }, { max: Infinity, c: '#C2410C', l: '>10' },
];
const ZERO = '#F8FAFC';  // 0 (값 있음) — 미제공(빗금)과 구분
const METRICS = {
  summary: { label: '종합' },
  tmx: { label: '최고기온', unit: '°C', get: (d) => d.tmx, bins: TBINS, fmt: (v) => signed(v, 0), dir: -1 },
  tmn: { label: '최저기온', unit: '°C', get: (d) => d.tmn, bins: TBINS, fmt: (v) => signed(v, 0), dir: 1 },
  snow: { label: '강설량', unit: 'cm', get: (d) => d.snow, fmt: (v) => (v === 0 ? '0' : fmt(v, v < 10 ? 1 : 0)), dir: -1,
    bins: [{ max: 0, c: ZERO, l: '0' }, { max: 1, c: '#E0F2FE', l: '<1' }, { max: 3, c: '#BAE6FD', l: '1' }, { max: 5, c: '#7DD3FC', l: '3' }, { max: 10, c: '#0EA5E9', l: '5' }, { max: Infinity, c: '#075985', l: '10+' }] },
  pcp: { label: '강수량', unit: 'mm', get: (d) => d.pcp, fmt: (v) => (v === 0 ? '0' : fmt(v, v < 10 ? 1 : 0)), dir: -1,
    bins: [{ max: 0, c: ZERO, l: '0' }, { max: 1, c: '#CCFBF1', l: '<1' }, { max: 5, c: '#99F6E4', l: '1' }, { max: 10, c: '#2DD4BF', l: '5' }, { max: 20, c: '#0D9488', l: '10' }, { max: Infinity, c: '#115E59', l: '20+' }] },
  pop: { label: '강수확률', unit: '%', get: (d) => d.pop, fmt: (v) => fmt(v, 0), dir: -1,
    bins: [{ max: 10, c: ZERO, l: '0' }, { max: 30, c: '#E0E7FF', l: '20' }, { max: 50, c: '#C7D2FE', l: '40' }, { max: 70, c: '#A5B4FC', l: '60' }, { max: 90, c: '#6366F1', l: '80' }, { max: Infinity, c: '#3730A3', l: '100' }] },
  wind: { label: '풍속', unit: 'm/s', get: (d) => d.wmax, fmt: (v) => fmt(v, 0), dir: -1,
    bins: [{ max: 4, c: ZERO, l: '0' }, { max: 7, c: '#FEF3C7', l: '4' }, { max: 10, c: '#FCD34D', l: '7' }, { max: 14, c: '#F97316', l: '10' }, { max: Infinity, c: '#9A3412', l: '14+' }] },
};
const binOf = (bins, v) => bins.find((b) => v <= b.max) || bins[bins.length - 1];
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const inkOn = (hex) => (lum(hex) > 0.36 ? '#102A43' : '#FFFFFF');
const bgOf = (c) => (c === ZERO ? 'var(--zero)' : c);  // 0 칸은 테마 따라 (다크에서 흰 칸 방지)
const inkOf = (c) => (c === ZERO ? 'var(--ink)' : inkOn(c));
const tColor = (t) => (isNum(t) ? binOf(TBINS, t).c : 'transparent');

/* ───────────────────────── state ───────────────────────── */
const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
const state = {
  data: null, today: null,
  favs: new Set(LS.get('sw:favs', [])),
  filter: { region: 'all', favOnly: false, q: '' },
  ovMore: LS.get('sw:ovMore', false),
  sort: { k: null, dir: -1 },
  mx: { range: 'week', start: null, mode: 'summary', sortDate: null, sortDir: -1, scroll: [0, 0], month: null, mview: 'list', selDate: null },
  scroll: {},
  view: null,
};
const toggleFav = (id) => { state.favs.has(id) ? state.favs.delete(id) : state.favs.add(id); LS.set('sw:favs', [...state.favs]); };
const regionOf = (r) => r.region.split(' ')[0];

/* ───────────────────────── day model ─────────────────────────
   dayRec(resort, ymd) → { kind: obs|short|mid|none, tmx, tmn, pcp, snow, pop, wmax, wf_am, wf_pm, sd, ... } */
function indexResort(r) {
  r._hist = Object.fromEntries((r.history || []).map((h) => [h.date, h]));
  r._week = Object.fromEntries((r.weekly || []).map((w) => [w.date, w]));
  r._days = {};
}
function dayRec(r, ymd) {
  if (r._days[ymd]) return r._days[ymd];
  let d = { date: ymd, kind: 'none' };
  if (ymd < state.today) {
    const h = r._hist[ymd];
    if (h && (isNum(h.tmn) || isNum(h.tmx) || isNum(h.tavg))) {
      const next = r._hist[addDays(ymd, 1)];
      const sdNext = ymd === addDays(state.today, -1) ? r._todaySd09 : next?.sd;
      // 관측 강설 추정: 다음날 09시 적설 − 당일 09시 적설 (관측소, 0 미만은 0)
      const snow = isNum(h.sd) && isNum(sdNext) ? Math.max(0, +(sdNext - h.sd).toFixed(1)) : null;
      // ASOS 일강수: 기록 없음(-9)은 무강수로 취급 (관측 행 자체가 있을 때만)
      const pcp = isNum(h.rn) ? h.rn : 0;
      const wet = pcp > 0 ? ((snow ?? 0) > 0 || (h.tavg ?? 9) <= 0.5 ? '눈' : '비') : null;
      d = { date: ymd, kind: 'obs', tmx: h.tmx, tmn: h.tmn, tavg: h.tavg, pcp, pcpNoRec: !isNum(h.rn), snow, pop: null, wmax: h.ws_max, gust: h.ws_ins, sd: h.sd, wf_am: wet, wf_pm: wet };
    }
  } else {
    const w = r._week[ymd];
    if (w && w.src) {
      d = { date: ymd, kind: w.src, tmx: w.tmx ?? null, tmn: w.tmn ?? null, pcp: w.src === 'short' ? w.pcp ?? null : null,
        snow: w.src === 'short' ? w.snow ?? null : null, pop: Math.max(w.pop_am ?? -1, w.pop_pm ?? -1), wmax: w.src === 'short' ? w.wmax ?? null : null,
        wf_am: w.wf_am, wf_pm: w.wf_pm, pop_am: w.pop_am, pop_pm: w.pop_pm, hours: w.hours };
      if (d.pop < 0) d.pop = null;
    }
  }
  d.today = ymd === state.today;
  r._days[ymd] = d;
  return d;
}
const KIND_LABEL = { obs: '관측', short: '단기예보', mid: '중기예보', none: '미제공' };
const kindBadge = (k) => (k === 'short' || k === 'mid' ? '' : `<span class="kbadge ${k}">${KIND_LABEL[k]}</span>`);

/* ───────────────────────── 상태 판단 ───────────────────────── */
function windMax24(r) { const w = r.hourly.slice(0, 24).map((x) => x.wsd).filter(isNum); return Math.max(r.now.wsd ?? 0, ...w, 0); }
function statuses(r) {
  const out = [];
  const w = windMax24(r);
  if (w >= 14) out.push({ cls: 'crit', icon: '⚠', label: '운휴 위험', rank: 0 });
  else if (w >= 10) out.push({ cls: 'warn', icon: '≋', label: '강풍 주의', rank: 1 });
  if (r.stats.snow24 >= 5) out.push({ cls: 'powder', icon: '❄', label: '파우더', rank: 2 });
  if (isNum(r.now.tw) && r.now.tw <= -2) out.push({ cls: 'good', icon: '✓', label: '제설 가능', rank: 3 });
  else if (isNum(r.now.tmp) && r.now.tmp > 2) out.push({ cls: 'warn', icon: '↑', label: '영상권', rank: 4 });
  return out;
}
const chipsHTML = (r) => statuses(r).map((s) => `<span class="chip ${s.cls}"><span aria-hidden="true">${s.icon}</span>${s.label}</span>`).join('');
const nowWf = (r) => (r.now.pty ? PTY[r.now.pty] : SKY[r.hourly[0]?.sky] || '');
const sdOf = (r) => r.obs?.sd_tot ?? null;
/* ── 슬로프 (공식 홈페이지 운영현황) ──
   슬로프 1면 상태: 주간·야간 중 하나라도 OPEN → 개방 / 둘 다 CLOSE(또는 한쪽 CLOSE·한쪽 미제공) → 미개방 / 그 외 미확인 */
const SL_LV = ['초급', '초중급', '중급', '중상급', '상급', '최상급', '익스트림', '파크'];
const slState = (s) => (s.day === 'open' || s.night === 'open' ? 'open'
  : (s.day === 'closed' && s.night !== 'open') || (s.night === 'closed' && s.day == null) ? 'closed' : 'unknown');
function slopeSum(r) {
  const S = r.slopes; if (!S || !S.slopes?.length) return null;
  const c = { open: 0, closed: 0, unknown: 0, total: S.slopes.length, night: 0 };
  S.slopes.forEach((x) => { c[slState(x)]++; if (x.night === 'open') c.night++; });
  c.state = c.unknown === c.total ? 'unknown' : c.open === 0 ? 'closed' : c.open === c.total ? 'open' : 'partial';
  return c;
}
const SL_STATE_LABEL = { open: '전면 개방', partial: '부분 운영', closed: '미개장·운휴', unknown: '정보 미확인' };
const slBar = (r, cls = 'segbar') => {
  const S = r.slopes.slopes;
  if (cls === 'segbar') { // 목록용: 비율 막대 (개방 / 미개방 / 미확인)
    const c = slopeSum(r);
    return `<span class="segbar prop">${['open', 'closed', 'unknown'].filter((k) => c[k]).map((k) => `<i class="${k}" style="flex:${c[k]}"></i>`).join('')}</span>`;
  }
  return `<span class="${cls}">${S.map((x) => `<i class="${slState(x)}" title="${esc(x.name)} · ${{ open: '개방', closed: '미개방', unknown: '미확인' }[slState(x)]}"></i>`).join('')}</span>`;
};
function slopeMini(r) {
  const c = slopeSum(r);
  if (!c) return `<span class="slope-mini" title="${esc(r.slopes_unavailable || '슬로프 정보 미연동')} — 임의의 값을 표시하지 않습니다"><span class="segbar">${'<i></i>'.repeat(6)}</span><span class="unk">미연동</span></span>`;
  if (c.state === 'unknown') return `<span class="slope-mini" title="${r.slopes.outdated ? `홈페이지 기준일 ${esc(r.slopes.board_date)} — 이번 시즌 미갱신` : '상태 미확인'}">${slBar(r)}<span class="unk">${r.slopes.outdated ? '미갱신' : '미확인'}</span></span>`;
  return `<span class="slope-mini" title="${SL_STATE_LABEL[c.state]}${r.slopes.basis === 'schedule' ? ' · 운영 일정 기준' : ''}">${slBar(r)}<span class="tnum"><b>${c.open}</b>/${c.total}</span></span>`;
}

/* 방문 적합도 (예보 기반 단순 점수 — 근거를 같이 표시) */
function dayScore(r, d) {
  if (d.kind !== 'short' && d.kind !== 'mid') return null;
  let s = 0; const why = [];
  const k = [wxKind(d.wf_am), wxKind(d.wf_pm)];
  if (d.kind === 'short' && (d.snow ?? 0) > 0) { s += Math.min(10, d.snow * 2); why.push(`신적설 ${fmt(d.snow)}cm`); }
  else if (k.includes('snow')) { s += 3; why.push('눈 예보'); }
  if (k.includes('rain') || k.includes('sleet')) { s -= 6; why.push(k.includes('sleet') ? '비/눈' : '비 예보'); }
  if (isNum(d.wmax) && d.wmax >= 14) { s -= 6; why.push(`강풍 ${fmt(d.wmax, 0)}m/s`); } else if (isNum(d.wmax) && d.wmax >= 10) { s -= 3; why.push(`바람 ${fmt(d.wmax, 0)}m/s`); }
  if (isNum(d.tmx) && d.tmx > 5) { s -= 3; why.push(`낮 ${signed(d.tmx, 0)}°`); }
  if (isNum(d.tmn) && d.tmn < -15) { s -= 2; why.push(`혹한 ${signed(d.tmn, 0)}°`); }
  if (isNum(d.pop) && d.pop <= 20 && !k.includes('snow')) { s += 1; why.push('맑음'); }
  if ((sdOf(r) ?? 0) >= 20) { s += 2; }
  return { s, why };
}

/* ───────────────────────── tooltip / drawer ───────────────────────── */
const tip = () => $('#tip');
function showTip(html, x, y) {
  const t = tip(); t.innerHTML = html; t.style.opacity = 1;
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = `${x + 16 + w > innerWidth ? x - w - 12 : x + 16}px`;
  t.style.top = `${clamp(y - 10, 8, innerHeight - h - 8)}px`;
}
const hideTip = () => { tip().style.opacity = 0; };

function openDrawer(rid, ymd) {
  const r = state.data.resorts.find((x) => x.id === rid);
  const d = dayRec(r, ymd);
  const sun = sunTimes(r.lat, r.lon, ymd);
  const hs = r.hourly.filter((h) => h.t.startsWith(ymd));
  const kv = (k, v, u = '') => `<div><div class="k">${k}</div><div class="v ${isNum(v) || (typeof v === 'string' && v) ? '' : 'na'}">${isNum(v) || (typeof v === 'string' && v) ? `${v}<small>${u}</small>` : '미제공'}</div></div>`;
  let body = '';
  if (d.kind === 'none') {
    body = `<div class="empty-state"><b>이 날짜의 예보가 제공되지 않습니다.</b><br>단기예보는 약 5일, 중기예보는 10일까지 제공됩니다. ${ymd < state.today ? '이 날은 관측 기록이 없습니다.' : '장기 전망은 확정적인 일별 예보가 아니므로 표시하지 않습니다.'}</div>`;
  } else {
    body = `<div class="kv">
      ${kv('최고', isNum(d.tmx) ? signed(d.tmx, d.kind === 'obs' ? 1 : 0) : null, '°C')}
      ${kv('최저', isNum(d.tmn) ? signed(d.tmn, d.kind === 'obs' ? 1 : 0) : null, '°C')}
      ${kv(d.kind === 'obs' ? '강수량' : '강수량(예상)', isNum(d.pcp) ? fmt(d.pcp) : null, 'mm')}
      ${kv(d.kind === 'obs' ? '적설 증가' : '신적설(예상)', isNum(d.snow) ? fmt(d.snow) : null, 'cm')}
      ${kv(d.kind === 'obs' ? '최대풍속' : '최대풍속(예상)', isNum(d.wmax) ? fmt(d.wmax) : null, 'm/s')}
      ${kv(d.kind === 'obs' ? '09시 적설' : '강수확률', d.kind === 'obs' ? (isNum(d.sd) ? fmt(d.sd) : null) : (isNum(d.pop) ? fmt(d.pop, 0) : null), d.kind === 'obs' ? 'cm' : '%')}
    </div>`;
    if (d.kind !== 'obs') body += `<div class="dd-halves"><div>${wxIcon(d.wf_am, '오전')}<span>오전 ${esc(d.wf_am || '—')}${isNum(d.pop_am) ? ` · ${d.pop_am}%` : ''}</span></div><div>${wxIcon(d.wf_pm, '오후')}<span>오후 ${esc(d.wf_pm || '—')}${isNum(d.pop_pm) ? ` · ${d.pop_pm}%` : ''}</span></div></div>`;
    if (d.kind === 'obs') body += `<p class="note-line">${esc(r.station.name)} 관측소(스키장에서 약 ${r.station.dist_km}km, 해발 ${r.station.elev}m) 실측. 적설 증가는 다음날 09시 적설과의 차이로 추정한 값입니다.${d.pcpNoRec ? ' 이 날은 강수 기록이 없어 0mm로 표시합니다.' : ''}</p>`;
    if (hs.length) {
      body += `<table class="mini-hourly"><thead><tr><th>시각</th><th></th><th class="num">기온</th><th class="num">체감</th><th class="num">강수%</th><th class="num">강수mm</th><th class="num">눈cm</th><th class="num">풍속</th></tr></thead><tbody>
        ${hs.map((h) => `<tr><td class="tnum">${hhmm(h.t)}</td><td>${wxIcon(hourWf(h))}</td><td class="num tnum">${signed(h.tmp, 0)}</td><td class="num tnum">${signed(feels(h.tmp, h.wsd), 0)}</td><td class="num tnum">${h.pop ?? '—'}</td><td class="num tnum">${h.pcp ? fmt(h.pcp) : '0'}</td><td class="num tnum">${h.sno ? fmt(h.sno) : '0'}</td><td class="num tnum">${fmt(h.wsd)}</td></tr>`).join('')}
      </tbody></table>`;
    }
  }
  $('#drawer').innerHTML = `
    <div class="dr-h"><div><div class="eyebrow">${esc(r.region)} · ${kindBadge(d.kind)}</div><h3>${esc(r.name)}</h3><div class="muted" style="font-size:.8rem">${dayLabel(ymd)}${HOLIDAYS[ymd] ? ` · ${HOLIDAYS[ymd]}` : ''}${d.today ? ' · 오늘' : ''} · 일출 ${sun.rise} · 일몰 ${sun.set}</div></div>
      <button class="icon-btn close" type="button" aria-label="닫기" data-close>×</button></div>
    ${body}
    <p class="note-line">${(() => { const c = slopeSum(r); if (ymd !== state.today) return '슬로프 운영 현황은 오늘 기준만 제공합니다 — 다른 날짜의 운영 상태는 예측하지 않습니다.'; return c && c.state !== 'unknown' ? `오늘 슬로프: ${c.open}/${c.total}면 개방 (공식 홈페이지${r.slopes.basis === 'schedule' ? ' · 운영 일정 기준' : ''})` : '오늘 슬로프: 정보 미확인'; })()}</p>
    <div class="ov-links"><a class="btn" href="#/r/${r.id}/${ymd}">스키장 상세 보기 →</a></div>`;
  $('#drawer').hidden = false; $('#scrim').hidden = false;
  $('#drawer').focus();
}
function closeDrawer() { $('#drawer').hidden = true; $('#scrim').hidden = true; }

/* ───────────────────────── Overview ───────────────────────── */
const amt = (v) => (v === 0 ? '0' : fmt(v, v < 10 ? 1 : 0));  // 양: 0 은 '0', 소수는 10 미만만
const normQ = (x) => String(x || '').toLowerCase().replace(/\s+/g, '');
function visibleResorts() {
  const q = normQ(state.filter.q);
  return state.data.resorts.filter((r) => (state.filter.region === 'all' || regionOf(r) === state.filter.region)
    && (!state.filter.favOnly || state.favs.has(r.id))
    && (!q || normQ(r.name).includes(q) || normQ(r.region).includes(q) || normQ(shortName(r.name)).includes(q)));
}
const filtersActive = () => state.filter.region !== 'all' || state.filter.favOnly || !!normQ(state.filter.q);
const favFirst = (rs) => [...rs].sort((a, b) => (state.favs.has(b.id) ? 1 : 0) - (state.favs.has(a.id) ? 1 : 0));

function filterBar() {
  const regions = ['all', ...new Set(state.data.resorts.map(regionOf))];
  return `<div class="group" role="group" aria-label="지역 필터">${regions.map((g) => `<button class="fchip" type="button" data-region="${g}" aria-pressed="${state.filter.region === g}">${g === 'all' ? '전체' : g}</button>`).join('')}
    <button class="fchip" type="button" data-favonly aria-pressed="${state.filter.favOnly}">★ 즐겨찾기</button></div>`;
}
const emptyFilterHTML = () => `<div class="empty-filter">조건에 맞는 스키장이 없습니다.<br><button class="btn" type="button" data-clearfilter>검색·필터 모두 해제</button></div>`;

/* 값 표시 규칙: 숫자 0 은 "0cm", 값 없음은 데이터 의미에 맞는 문구 (0 으로 채우지 않음) */
const obsSdText = (r) => (isNum(sdOf(r)) ? { v: fmt(sdOf(r)), u: 'cm' } : { na: r.obs ? '기록 없음' : '미확인', why: r.obs ? `${r.station.name} 관측소에 적설 기록이 없음` : '관측 자료를 받지 못함' });
const snow72Text = (r) => (isNum(r.stats.snow72) ? { v: amt(r.stats.snow72), u: 'cm', zero: r.stats.snow72 === 0 } : { na: '예보 없음' });
function slopeText(r) {
  const c = slopeSum(r);
  if (!c) return { na: '미연동', why: r.slopes_unavailable || '공식 홈페이지 미연동' };
  if (c.state === 'unknown') return { na: r.slopes.outdated ? '미갱신' : '미확인', why: r.slopes.outdated ? `홈페이지 기준일 ${r.slopes.board_date}` : '상태 미확인' };
  return { v: `${c.open}/${c.total}`, u: '면 개방', sched: r.slopes.basis === 'schedule' };
}

function answersHTML() {
  const all = state.data.resorts;
  // 1) 주말 예보
  let sat = state.today; while (dow(sat) !== 6 && dow(sat) !== 0) sat = addDays(sat, 1);
  const wkDays = dow(sat) === 6 ? [sat, addDays(sat, 1)] : [sat];
  let best = null;
  for (const r of all) {
    let tot = 0, n = 0; const why = new Set();
    for (const ymd of wkDays) { const sc = dayScore(r, dayRec(r, ymd)); if (sc) { tot += sc.s; n++; sc.why.forEach((w) => why.add(w)); } }
    if (n && (!best || tot / n > best.v)) best = { r, v: tot / n, why: [...why].slice(0, 2) };
  }
  const wkLabel = wkDays.map((d) => `${md(d)}(${DOW[dow(d)]})`).join('–');
  state.mx.selDate = state.mx.selDate || null;
  const a1 = `<a href="#/forecast/week/summary" data-wkpick="${wkDays[0]}"><div class="q">주말 예보 보기 · ${wkLabel}</div>
    <div class="a">${best ? `${esc(best.r.name)} 추천` : '주말 예보 범위 밖'}</div>
    <div class="why">${best ? (best.why.map(esc).join(' · ') || '특이 기상 없음') : '단기·중기 예보가 주말까지 닿지 않았습니다.'}</div><div class="go">주말 날씨 비교 →</div></a>`;
  // 2) 72시간 눈 예보
  const snowy = all.filter((r) => isNum(r.stats.snow72) && r.stats.snow72 > 0).sort((a, b) => b.stats.snow72 - a.stats.snow72);
  const a2 = snowy.length
    ? `<a href="#/r/${snowy[0].id}"><div class="q">향후 72시간 눈 예보</div><div class="a">${snowy.length}곳 <small>최대 ${esc(shortName(snowy[0].name))} ${fmt(snowy[0].stats.snow72)}cm</small></div>
      <div class="why">${snowy.slice(0, 4).map((r) => `${esc(shortName(r.name))} ${fmt(r.stats.snow72)}cm`).join(' · ')}</div><div class="go">${esc(shortName(snowy[0].name))} 상세 →</div></a>`
    : '<div><div class="q">향후 72시간 눈 예보</div><div class="a">눈 예보 없음</div><div class="why">72시간 안에 신적설 예보가 있는 스키장이 없습니다.</div></div>';
  return `<div class="card answers two"><div class="answer">${a1}</div><div class="answer">${a2}</div></div>`;
}

const OV_SORT = {
  name: (r) => r.name, tmp: (r) => r.now.tmp, feels: (r) => feels(r.now.tmp, r.now.wsd), wsd: (r) => r.now.wsd,
  sd: (r) => sdOf(r), snow72: (r) => r.stats.snow72, tmin72: (r) => r.stats.tmin72,
  slope: (r) => { const c = slopeSum(r); return c && c.state !== 'unknown' ? c.open : null; },
  status: (r) => Math.min(9, ...statuses(r).map((s) => s.rank)),
};
const valHTML = (x, big) => (x.na ? `<span class="unk" title="${esc(x.why || '')}">${x.na}</span>` : `<span class="${big ? 'big' : ''} ${x.u === 'cm' && !x.zero && x.v !== '0' ? 'snowv' : ''}">${x.v}</span>${x.u}`);
function cardHTML(r) {
  const fav = state.favs.has(r.id);
  const sd = obsSdText(r), s72 = snow72Text(r), sl = slopeText(r);
  const kv = (k, x) => `<div><div class="k">${k}</div><div class="v ${x.na ? 'na' : ''}" ${x.why ? `title="${esc(x.why)}"` : ''}>${x.na ? x.na : `<span class="${x.u === 'cm' && !x.zero ? 'snowv' : ''}">${x.v}</span><small>${x.u}</small>`}</div></div>`;
  return `<li class="rc ${fav ? 'fav' : ''}">
    <div class="rc-h"><a class="rname" href="#/r/${r.id}">${esc(r.name)}<small>${esc(r.region)}${r.stale_at ? ` · <span class="stale">이전 자료 ${r.stale_at.slice(11, 16)}</span>` : ''}</small></a>
      <button class="icon-btn fav ${fav ? 'on' : ''}" type="button" data-fav="${r.id}" aria-label="${esc(r.name)} 즐겨찾기${fav ? ' 해제' : ''}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button></div>
    <div class="rc-now">${wxIcon(nowWf(r)) || ''}<span class="t">${signed(r.now.tmp)}°</span><span>${esc(nowWf(r) || '')}${isNum(r.now.wsd) ? ` · 바람 ${fmt(r.now.wsd)}m/s` : ''}</span></div>
    <div class="rc-grid">${kv('슬로프', sl)}${kv('관측소 적설', sd)}${kv('72시간 예상 적설', s72)}</div>
    ${statuses(r).length ? `<div class="chips">${chipsHTML(r)}</div>` : ''}
  </li>`;
}
function renderOvList() {
  const box = $('#ov-list'); if (!box) return;
  let rs = visibleResorts();
  const { k, dir } = state.sort;
  if (k) rs.sort((a, b) => { const x = OV_SORT[k](a), y = OV_SORT[k](b); if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * dir; });
  rs = favFirst(rs);
  const more = state.ovMore;
  const th = (key, label, cls = '') => `<th data-k="${key}" tabindex="0" class="${cls} ${k === key ? `sorted ${dir > 0 ? 'asc' : ''}` : ''}" aria-sort="${k === key ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${label}</th>`;
  const rows = rs.map((r) => {
    const fl = feels(r.now.tmp, r.now.wsd);
    const fav = state.favs.has(r.id);
    return `<tr class="link" data-id="${r.id}">
      <td><button class="icon-btn fav ${fav ? 'on' : ''}" type="button" data-fav="${r.id}" aria-label="${esc(r.name)} 즐겨찾기${fav ? ' 해제' : ''}" aria-pressed="${fav}">★</button></td>
      <td><a class="rname" href="#/r/${r.id}">${esc(r.name)}</a><span class="rsub">${esc(r.region)}${r.stale_at ? ` · <span style="color:var(--warn)">이전 자료 ${r.stale_at.slice(11, 16)}</span>` : ''}</span></td>
      <td class="wxcell">${wxIcon(nowWf(r)) || '<span class="unk">—</span>'}</td>
      <td class="num"><span class="big">${signed(r.now.tmp)}°</span></td>
      <td class="num tnum xcol">${signed(fl, 0)}°</td>
      <td class="num tnum">${fmt(r.now.wsd)}<span class="rsub">${dirName(r.now.vec)}</span></td>
      <td>${slopeMini(r)}</td>
      <td class="num tnum">${valHTML(obsSdText(r), true)}<span class="rsub">${esc(r.station.name)} 관측소</span></td>
      <td class="num tnum">${valHTML(snow72Text(r), true)}</td>
      <td class="num tnum xcol">${isNum(r.stats.tmin72) ? `${signed(r.stats.tmin72)}°` : '<span class="unk">예보 없음</span>'}</td>
      <td><div class="chips">${chipsHTML(r) || '<span class="chip">특이사항 없음</span>'}</div></td>
      <td class="tnum muted xcol">${hhmm(r.bases.ncst) || '—'}</td>
    </tr>`;
  }).join('');
  box.innerHTML = `
    <div class="sec-h"><h2>스키장 ${rs.length}곳</h2><span class="result-count">${filtersActive() ? `전체 ${state.data.resorts.length}곳 중` : ''}</span>
      <button class="btn ov-more-btn push" type="button" data-ovmore aria-pressed="${more}">${more ? '보조 항목 접기' : '보조 항목 보기'}</button></div>
    ${rs.length ? '' : emptyFilterHTML()}
    <ul class="ov-cards">${rs.map(cardHTML).join('')}</ul>
    <div class="card tbl-wrap ov-table-wrap" ${rs.length ? '' : 'hidden'}>
      <table class="ov ${more ? 'more' : ''}">
        <thead><tr><th aria-label="즐겨찾기"></th>${th('name', '스키장')}<th>날씨</th>${th('tmp', '기온', 'num')}${th('feels', '체감', 'num xcol')}${th('wsd', '풍속 m/s', 'num')}${th('slope', '슬로프 개방<span class="th-sub">공식 홈페이지</span>')}${th('sd', '관측소 적설<span class="th-sub">현재 실측</span>', 'num')}${th('snow72', '72시간 예상 적설<span class="th-sub">단기예보 합계</span>', 'num')}${th('tmin72', '72시간 최저', 'num xcol')}${th('status', '기상 특이사항')}<th class="xcol">관측 시각</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
function renderOverview() {
  const el = $('#view-overview');
  const d = state.data;
  el.innerHTML = `
    <div class="page-head"><h1>오늘 스키장 현황</h1><span class="sub">${md(state.today)}(${DOW[dow(state.today)]}) · 실황 ${baseLabel(d.resorts[0]?.bases.ncst)} 기준</span></div>
    <div class="ov-search">
      ${filterBar()}
    </div>
    ${answersHTML()}
    <div class="sec" id="ov-list"></div>`;
  renderOvList();
}

/* ───────────────────────── Weather Matrix ───────────────────────── */
/* 주간 = 오늘부터 예보(단기+중기)가 있는 마지막 날까지 (최소 7일) */
function weekLen() {
  let last = state.today;
  (state.data?.resorts || []).forEach((r) => (r.weekly || []).forEach((w) => { if (w.src && w.date > last) last = w.date; }));
  let n = 1; while (addDays(state.today, n) <= last && n < 15) n++;
  return Math.max(7, n);
}
function mxDates() {
  const n = state.mx.range === 'week' ? weekLen() : 35;
  if (!state.mx.start) state.mx.start = state.mx.range === 'week' ? state.today : addDays(state.today, -27);
  return Array.from({ length: n }, (_, i) => addDays(state.mx.start, i));
}
function mxCell(r, ymd) {
  const d = dayRec(r, ymd);
  const mode = state.mx.mode, M = METRICS[mode];
  const cls = [`c`, `k-${d.kind}`, d.today ? 'today' : ''];
  const month = state.mx.range === 'month';
  let inner = '', style = '';
  if (d.kind === 'none') {
    inner = month ? '' : `<span class="na">${ymd < state.today ? '기록 없음' : '예보<br>미제공'}</span>`;
  } else if (mode === 'summary') {
    const ic = month ? wxIcon(worstWf(d.wf_am, d.wf_pm)) : `${wxIcon(d.wf_am, '오전')}${wxIcon(d.wf_pm, '오후')}`;
    const sub = isNum(d.snow) && d.snow > 0 ? `<div class="t3 snow">❄${fmt(d.snow)}cm</div>` : !month && isNum(d.pop) ? `<div class="t3">${d.pop}%</div>` : !month && d.kind === 'obs' && d.pcp > 0 ? `<div class="t3">${fmt(d.pcp)}mm</div>` : '';
    inner = `<div class="ic">${ic}</div><div class="t2">${month ? `<b>${deg(d.tmx)}</b><br>${deg(d.tmn)}` : `${deg(d.tmn)} / <b>${deg(d.tmx)}</b>`}</div>${sub}`;
  } else {
    const v = M.get(d);
    if (isNum(v)) {
      const c = binOf(M.bins, v).c;
      style = `background:${bgOf(c)};color:${inkOf(c)}`;
      inner = `<span class="v">${M.fmt(v)}</span>`;
    } else {
      cls.push('nov');
      inner = `<span class="na">${d.kind === 'obs' && mode === 'pop' ? '관측일' : '미제공'}</span>`;
    }
  }
  return `<td class="${cls.join(' ')}" data-r="${r.id}" data-d="${ymd}" style="${style}"${d.kind !== 'none' ? ` tabindex="0" role="button" aria-label="${esc(r.name)} ${dayLabel(ymd)} 상세"` : ''}>${inner}</td>`;
}
/* 모바일 기본: 날짜 선택 → 그날의 스키장별 예보 (실제 예보가 있는 날짜만) */
function fcDates() {
  const out = [];
  for (let i = 0; i < 11; i++) { const d = addDays(state.today, i); if (state.data.resorts.some((r) => dayRec(r, d).kind !== 'none')) out.push(d); }
  return out;
}
function dayListHTML() {
  const dates = fcDates();
  if (!dates.length) return '<div class="day-list"><div class="state">예보 자료가 없습니다.</div></div>';
  if (!dates.includes(state.mx.selDate)) state.mx.selDate = dates[0];
  const sel = state.mx.selDate;
  const rs = favFirst(visibleResorts());
  const kindOf = (d) => { const k = new Set(state.data.resorts.map((r) => dayRec(r, d).kind)); return ''; };
  const pick = dates.map((d) => `<button type="button" data-selday="${d}" aria-pressed="${d === sel}" class="${isWe(d) || HOLIDAYS[d] ? 'we' : ''}" aria-label="${dayLabel(d)}${HOLIDAYS[d] ? ` ${HOLIDAYS[d]}` : ''}">
      <span class="w">${d === state.today ? '오늘' : DOW[dow(d)]}</span><span class="d">${+d.slice(6)}</span><span class="k">${kindOf(d)}</span></button>`).join('');
  const item = (r) => {
    const d = dayRec(r, sel);
    if (d.kind === 'none') return `<div class="dl-item" aria-disabled="true"><div class="nm">${esc(r.name)}<small>${esc(r.region)}</small></div><div class="tt na">예보 없음</div></div>`;
    const snow = isNum(d.snow) ? `❄ <b class="${d.snow > 0 ? 'snowv' : ''}">${amt(d.snow)}cm</b>` : `<span class="na">❄ 적설 예보 없음</span>`;
    const rain = isNum(d.pcp) ? `☂ ${amt(d.pcp)}mm${isNum(d.pop) ? ` · ${d.pop}%` : ''}` : isNum(d.pop) ? `☂ 강수확률 ${d.pop}%` : '<span class="na">☂ 예보 없음</span>';
    const wind = isNum(d.wmax) ? (d.wmax >= 14 ? `<span class="wind-warn">⚠ 운휴 위험 ${fmt(d.wmax, 0)}m/s</span>` : d.wmax >= 10 ? `<span class="wind-warn">≋ 강풍 주의 ${fmt(d.wmax, 0)}m/s</span>` : `바람 ${fmt(d.wmax, 0)}m/s`) : '<span class="na">풍속 예보 없음</span>';
    return `<div class="dl-item" role="button" tabindex="0" data-calopen data-r="${r.id}" data-d="${sel}" aria-label="${esc(r.name)} ${dayLabel(sel)} 상세">
      <div class="nm">${esc(r.name)}</div>
      <div class="tt"><span class="lo">${isNum(d.tmn) ? `${signed(d.tmn, 0)}°` : '–'}</span> / <span class="hi">${isNum(d.tmx) ? `${signed(d.tmx, 0)}°` : '–'}</span></div>
      <div class="row2">${wxIcon(d.wf_am, '오전')}${wxIcon(d.wf_pm, '오후')}<span>${esc(d.wf_pm || d.wf_am || '')}</span>${snow}<span>${rain}</span>${wind}</div></div>`;
  };
  return `<div class="day-list">
    <div class="date-pick" role="group" aria-label="날짜 선택">${pick}</div>
    <div class="dl-head">${dayLabel(sel)}${HOLIDAYS[sel] ? ` · ${HOLIDAYS[sel]}` : ''} · 스키장 ${rs.length}곳 · 최저 / 최고 기온</div>
    ${rs.length ? rs.map(item).join('') : emptyFilterHTML()}
    </div>`;
}
function renderForecast() {
  const el = $('#view-forecast');
  const want = `#/forecast/${state.mx.range}/${state.mx.mode}`;
  if (location.hash !== want) history.replaceState(null, '', want);
  el.classList.toggle('fc-list', state.mx.range === 'week' && state.mx.mview === 'list');
  if (state.mx.range === 'month') { renderMonthCal(el); return; }
  const keep = $('.mx-scroll', el); if (keep) state.mx.scroll = [keep.scrollLeft, keep.scrollTop];
  const dates = mxDates();
  const mode = state.mx.mode, M = METRICS[mode];
  let rs = visibleResorts();
  if (state.mx.sortDate) {
    const key = mode === 'summary' ? METRICS.snow : M;
    rs.sort((a, b) => { const x = key.get(dayRec(a, state.mx.sortDate)), y = key.get(dayRec(b, state.mx.sortDate)); if (!isNum(x)) return 1; if (!isNum(y)) return -1; return (y - x) * (state.mx.sortDir === -1 ? 1 : -1); });
  } else if (state.mx.sortName) rs.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  rs = favFirst(rs);
  // 날짜별 데이터 종류: 가장 많은 스키장 기준 (헤더 띠)
  const kindOf = (ymd) => { const c = {}; state.data.resorts.forEach((r) => { const k = dayRec(r, ymd).kind; c[k] = (c[k] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; };
  const head = dates.map((ymd, i) => {
    const hol = HOLIDAYS[ymd];
    const first = i === 0 || ymd.slice(6) === '01';
    return `<th class="dh ${isWe(ymd) ? 'we' : ''} ${hol ? 'hol' : ''} ${ymd === state.today ? 'today' : ''} ${state.mx.sortDate === ymd ? 'sorted' : ''}" data-sortdate="${ymd}" title="${dayLabel(ymd)}${hol ? ` · ${hol}` : ''} — 눌러서 이 날짜 기준 정렬">
      <span class="mon">${first ? `${+ymd.slice(4, 6)}월` : ''}</span><span class="dw">${ymd === state.today ? '오늘' : DOW[dow(ymd)]}</span><span class="dn">${+ymd.slice(6)}</span><span class="kind ${kindOf(ymd)}"></span></th>`;
  }).join('');
  const body = rs.map((r) => `<tr class="${state.favs.has(r.id) ? 'fav-row' : ''}"><th class="rh" scope="row"><a class="rname" href="#/r/${r.id}">${esc(r.name)}</a><span class="rsub">${esc(r.region)}</span></th>${dates.map((d) => mxCell(r, d)).join('')}</tr>`).join('');
  const scale = mode === 'summary' ? '' : `<span class="scale" aria-label="${M.label} 범례">${M.bins.map((b) => `<span><i style="background:${bgOf(b.c)}"></i>${b.l}</span>`).join('')}</span><span>${M.label} (${M.unit}) · 모든 스키장·날짜 같은 스케일</span>`;
  const rangeLbl = `${md(dates[0])} – ${md(dates[dates.length - 1])}`;
  el.innerHTML = `
    <div class="page-head"><h1>날짜별 스키장 날씨 비교</h1></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="조회 기간">${['week', 'month'].map((v) => `<button type="button" data-range="${v}" aria-pressed="${state.mx.range === v}">${v === 'week' ? '주간' : '월간'}</button>`).join('')}</div>
      <div class="group tbl-only"><button class="btn" type="button" data-shift="-1" aria-label="이전 기간">‹</button><span class="range-label">${rangeLbl}</span><button class="btn" type="button" data-shift="1" aria-label="다음 기간">›</button><button class="btn" type="button" data-gotoday>오늘</button></div>
      <div class="seg tbl-only" role="group" aria-label="표시 요소">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-mode="${k}" aria-pressed="${mode === k}">${m.label}</button>`).join('')}</div>
    </div>
    <div class="toolbar">${filterBar()}${state.mx.sortDate ? `<button class="btn push" type="button" data-clearsort>${dayLabel(state.mx.sortDate)} 정렬 해제 ×</button>` : ''}</div>
    <div class="fc-wrap mv-${state.mx.mview}">
    <div class="mv-switch seg" role="group" aria-label="보기 방식"><button type="button" data-mview="list" aria-pressed="${state.mx.mview === 'list'}">날짜별 목록</button><button type="button" data-mview="table" aria-pressed="${state.mx.mview === 'table'}">표로 보기</button></div>
    ${dayListHTML()}
    <div class="mx-table">
    <div class="card mx-${state.mx.range}">
      <div class="mx-scroll"><table class="mx"><thead><tr><th class="rh" data-sortname title="이름순 정렬">스키장</th>${head}</tr></thead><tbody>${body || `<tr><td colspan="${dates.length + 1}"><div class="state">조건에 맞는 스키장이 없습니다.</div></td></tr>`}</tbody></table></div>
    </div>
    <div class="mx-legend">
      <span class="kd"><i class="kind obs"></i>관측(ASOS)</span><span class="kd"><i class="kind none"></i>미제공·장기전망 없음</span>
      ${scale}
      <span>날짜 주황 = 주말·공휴일 · 과거 강설은 관측소 09시 적설 변화로 추정</span>
    </div>
    </div></div>`;
  const sc = $('.mx-scroll', el);
  sc.scrollLeft = state.mx.scroll[0]; sc.scrollTop = state.mx.scroll[1];
  if (!state.mx._scrolledToday && state.mx.range === 'month') { const t = $('.dh.today', el); if (t) sc.scrollLeft = Math.max(0, t.offsetLeft - sc.clientWidth + 260); state.mx._scrolledToday = true; }
}

/* ── 월간: 캘린더 1개, 칸마다 모든 스키장 ──
   칸 = 하루, 칸 안 한 줄 = 스키장 1곳 (순서 고정·같은 스케일). 줄을 누르면 그 스키장 그날 상세 */
const shortName = (n) => n.replace(/^모나\s*/, '').replace(/\s*(평창|강촌)$/, '').replace(/파크$/, '').replace(/덕유산$/, '');
function monthBounds(ym) {
  const first = `${ym}01`;
  const last = addDays(dateToYmd(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(4, 6), 1))), -1);
  return { first, last, start: addDays(first, -((dow(first) + 6) % 7)), end: addDays(last, 6 - ((dow(last) + 6) % 7)) };
}
function calRow(r, d) {
  const mode = state.mx.mode, M = METRICS[mode];
  const nm = `<span class="cr-n">${esc(shortName(r.name))}</span>`;
  if (d.kind === 'none') return `<div class="cr none">${nm}<span class="cr-na">${d.date < state.today ? '기록 없음' : '예보 없음'}</span></div>`;
  if (mode === 'summary') {
    const ic = d.wf_am || d.wf_pm ? wxIcon(worstWf(d.wf_am, d.wf_pm)) : '<span class="cr-noic"></span>';
    // 강수: 관측·단기 = 양(mm), 중기 = 확률(%)만 제공 / 적설: 관측(09시 적설 변화)·단기 = cm, 중기 = 미제공
    const pcp = isNum(d.pcp) ? `<span class="cr-p ${d.pcp > 0 ? 'on' : ''}" title="강수량${d.pcpNoRec ? ' (기록 없음 → 0)' : ''}">☂ ${d.pcp > 0 ? fmt(d.pcp, d.pcp < 10 ? 1 : 0) : 0}<small>mm</small></span>`
      : isNum(d.pop) ? `<span class="cr-p ${d.pop >= 60 ? 'on' : ''}" title="강수확률 (중기예보는 양 미제공)">☂ ${d.pop}<small>%</small></span>` : '<span class="cr-p na">☂ –</span>';
    const sn = isNum(d.snow) ? `<span class="cr-s ${d.snow > 0 ? 'on' : ''}" title="${d.kind === 'obs' ? '적설 증가(관측소 09시 기준 추정)' : '신적설'}">❄ ${d.snow > 0 ? fmt(d.snow, d.snow < 10 ? 1 : 0) : 0}<small>cm</small></span>`
      : '<span class="cr-s na" title="적설 정보 미제공">❄ –</span>';
    return `<div class="cr two k-${d.kind}" data-r="${r.id}" data-d="${d.date}" data-calopen tabindex="0" role="button" aria-label="${esc(r.name)} ${dayLabel(d.date)} 상세">
      <div class="cr-l1">${nm}<span class="cr-ic">${ic}</span><span class="cr-t"><b>${isNum(d.tmx) ? Math.round(d.tmx) : '–'}°</b> ${isNum(d.tmn) ? Math.round(d.tmn) : '–'}°</span></div>
      <div class="cr-l2">${pcp}${sn}</div></div>`;
  }
  const v = M.get(d);
  const body = isNum(v) ? (() => { const c = binOf(M.bins, v).c; return `<span class="cr-v" style="background:${bgOf(c)};color:${inkOf(c)}">${M.fmt(v)}<small>${M.unit}</small></span>`; })() : '<span class="cr-na">미제공</span>';
  return `<div class="cr k-${d.kind}" data-r="${r.id}" data-d="${d.date}" data-calopen tabindex="0" role="button" aria-label="${esc(r.name)} ${dayLabel(d.date)} 상세">${nm}${body}</div>`;
}
/* 월간 캘린더에 보일 스키장 (기본 6곳, 칩으로 추가·제거 — 브라우저에 저장) */
const CAL_DEFAULT = ['yongpyong', 'alpensia', 'jisan', 'welli', 'elysian', 'high1'];
state.calSel = LS.get('sw:calSel', CAL_DEFAULT);
const calResorts = () => state.data.resorts.filter((r) => state.calSel.includes(r.id));
const calPicker = () => `<div class="cal-pick" role="group" aria-label="캘린더에 표시할 스키장"><span class="muted" style="font-size:.72rem">표시할 스키장</span>${state.data.resorts.map((r) => `<button type="button" class="chip-btn" data-calpick="${r.id}" aria-pressed="${state.calSel.includes(r.id)}">${esc(shortName(r.name))}</button>`).join('')}<button type="button" class="btn" data-calpick="__default">기본 6곳</button></div>`;
function renderMonthCal(el) {
  if (!state.mx.month) state.mx.month = state.today.slice(0, 6);
  const ym = state.mx.month, B = monthBounds(ym);
  const mode = state.mx.mode, M = METRICS[mode];
  const vis = calResorts();
  let cells = '';
  for (let ymd = B.start; ymd <= B.end; ymd = addDays(ymd, 1)) {
    const out = ymd < B.first || ymd > B.last;
    const hol = HOLIDAYS[ymd];
    const recs = vis.map((r) => dayRec(r, ymd));
    const kinds = new Set(recs.map((d) => d.kind));
    const allNone = kinds.size === 1 && kinds.has('none');
    const kind = ['short', 'obs', 'mid'].find((k) => kinds.has(k)) || 'none';
    const cls = ['mc-cell', out ? 'out' : '', `k-${allNone ? 'none' : kind}`, ymd === state.today ? 'today' : '', isWe(ymd) ? 'we' : '', hol ? 'hol' : ''].join(' ');
    const tag = ymd === state.today ? '<b>오늘</b>' : hol ? `<em>${hol}</em>` : !allNone && !out ? (kind === 'obs' ? '<span class="kind-tag obs">관측</span>' : '') : '';
    const body = out ? '' : allNone || !vis.length ? `<div class="na">${ymd < state.today ? '기록 없음' : '예보 미제공'}</div>` : `<div class="cr-list">${vis.map((r, k) => calRow(r, recs[k])).join('')}</div>`;
    cells += `<div class="${cls}"><div class="mc-d"><span>${+ymd.slice(6)}<i class="dwm">${DOW[dow(ymd)]}</i></span>${tag}</div>${body}</div>`;
  }
  const monthName = `${ym.slice(0, 4)}년 ${+ym.slice(4, 6)}월`;
  const scale = mode === 'summary'
    ? '<span>스키장마다 2줄: 날씨 · <b style="color:var(--ink)">최고</b>/최저 기온 / ☂ 강수량(mm, 중기예보는 강수확률 %) · ❄ 적설(cm, 과거는 관측소 09시 적설 변화 추정) · – = 미제공</span>'
    : `<span class="scale">${M.bins.map((b) => `<span><i style="background:${bgOf(b.c)}"></i>${b.l}</span>`).join('')}</span><span>${M.label} (${M.unit}) · 모든 스키장 같은 스케일</span>`;
  el.innerHTML = `
    <div class="page-head"><h1>월간 날씨 캘린더</h1></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="조회 기간">${['week', 'month'].map((v) => `<button type="button" data-range="${v}" aria-pressed="${state.mx.range === v}">${v === 'week' ? '주간' : '월간'}</button>`).join('')}</div>
      <div class="group"><button class="btn" type="button" data-mshift="-1" aria-label="이전 달">‹</button><span class="range-label">${monthName}</span><button class="btn" type="button" data-mshift="1" aria-label="다음 달">›</button><button class="btn" type="button" data-mtoday>이번 달</button></div>
      <div class="seg" role="group" aria-label="표시 요소">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-mode="${k}" aria-pressed="${mode === k}">${m.label}</button>`).join('')}</div>
    </div>
    <div class="toolbar">${calPicker()}</div>
    <div class="card pad">
      <div class="mcal ${mode === 'summary' ? 'sum' : ''}">${['월', '화', '수', '목', '금', '토', '일'].map((w, i) => `<div class="mcal-h ${i >= 5 ? 'we' : ''}">${w}</div>`).join('')}${cells}</div>
    </div>
    <div class="mx-legend">
      <span class="kd"><i class="kind obs"></i>관측(ASOS)</span><span class="kd"><i class="kind none"></i>미제공 (장기 전망은 일별 예보가 아니어서 표시 안 함)</span>
      ${scale}<span>날짜 주황 = 주말·공휴일</span>
    </div>`;
}

function mxTip(cell) {
  const r = state.data.resorts.find((x) => x.id === cell.dataset.r);
  const d = dayRec(r, cell.dataset.d);
  const row = (k, v) => `<div class="row"><span>${k}</span><b${/^(미제공|관측일)$/.test(v) ? ' class="na"' : ''}>${v}</b></div>`;
  let rows = '';
  if (d.kind === 'none') rows = `<div>${cell.dataset.d < state.today ? '관측 기록 없음' : '예보 제공 범위 밖 (장기 전망은 일별 예보 아님)'}</div>`;
  else {
    rows += row('최고/최저', `${deg(d.tmx)} / ${deg(d.tmn)}`);
    if (d.kind !== 'obs') rows += row('오전/오후', `${esc(d.wf_am || '—')} / ${esc(d.wf_pm || '—')}`);
    rows += row('강수확률', isNum(d.pop) ? `${d.pop}%` : d.kind === 'obs' ? '관측일' : '미제공');
    rows += row('강수량', isNum(d.pcp) ? `${fmt(d.pcp)}mm` : '미제공');
    rows += row(d.kind === 'obs' ? '적설 증가' : '신적설', isNum(d.snow) ? `${fmt(d.snow)}cm` : '미제공');
    rows += row('최대풍속', isNum(d.wmax) ? `${fmt(d.wmax)}m/s` : '미제공');
    if (d.kind === 'obs' && isNum(d.sd)) rows += row('09시 적설', `${fmt(d.sd)}cm`);
  }
  return `<div class="tt">${esc(r.name)} · ${dayLabel(d.date)}${HOLIDAYS[d.date] ? ` · ${HOLIDAYS[d.date]}` : ''}${d.kind === 'obs' ? ' · 관측' : ''}</div>${rows}`;
}

/* ───────────────────────── Resort Detail ───────────────────────── */
const COLW = 50;
function hourlyHTML(r) {
  const hs = r.hourly.slice(0, 72);
  const o = r.now;
  const cols = [{ now: true, t: r.bases.ncst || '', tmp: o.tmp, wsd: o.wsd, pty: o.pty, sky: hs[0]?.sky, reh: o.reh, pop: null, pcp: o.rn1 ?? null, sno: null }, ...hs];
  const n = cols.length;
  const temps = cols.flatMap((c) => [c.tmp, feels(c.tmp, c.wsd)]).filter(isNum);
  const lo = Math.floor(Math.min(...temps) - 1), hi = Math.ceil(Math.max(...temps) + 1);
  const H = 96, pad = 8;
  const y = (v) => pad + (1 - (v - lo) / (hi - lo || 1)) * (H - pad * 2);
  const x = (i) => i * COLW + COLW / 2;
  const line = (f) => { let p = ''; cols.forEach((c, i) => { const v = f(c); if (isNum(v)) p += `${p ? 'L' : 'M'}${x(i)},${y(v).toFixed(1)}`; }); return p; };
  const zero = lo < 0 && hi > 0 ? `<line class="zero-line" x1="0" x2="${n * COLW}" y1="${y(0)}" y2="${y(0)}"/>` : '';
  const dayLines = cols.map((c, i) => (i > 1 && c.t.slice(8, 10) === '00' ? `<line x1="${i * COLW}" x2="${i * COLW}" y1="0" y2="${H}" stroke="var(--border-strong)"/>` : '')).join('');
  const svg = `<svg width="${n * COLW}" height="${H}" viewBox="0 0 ${n * COLW} ${H}" role="img" aria-label="시간별 기온·체감온도">${zero}${dayLines}
    <path d="${line((c) => feels(c.tmp, c.wsd))}" fill="none" stroke="var(--ink-3)" stroke-width="1.5" stroke-dasharray="4 3"/>
    <path d="${line((c) => c.tmp)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    ${cols.map((c, i) => (isNum(c.tmp) ? `<circle cx="${x(i)}" cy="${y(c.tmp)}" r="${c.now ? 4 : 2}" fill="${c.now ? 'var(--accent)' : 'var(--bg-elev)'}" stroke="var(--accent)" stroke-width="1.5"/>` : '')).join('')}</svg>`;
  const maxS = Math.max(5, ...cols.map((c) => c.sno || 0)), maxP = Math.max(10, ...cols.map((c) => c.pcp || 0)); // 고정 기준(강수 10mm·적설 5cm = 막대 최대) — 적은 양이 꽉 차 보이지 않게
  const cell = (c, i, html, extra = '') => `<div class="hr-c ${c.now ? 'now' : ''} ${i > 1 && c.t.slice(8, 10) === '00' ? 'd0' : ''} ${extra}">${html}</div>`;
  const row = (label, f, extra = '') => `<div class="hr-lab">${label}</div>${cols.map((c, i) => cell(c, i, f(c, i), typeof extra === 'function' ? extra(c) : extra)).join('')}`;
  const grid = `<div class="hr-grid" style="grid-template-columns: 92px repeat(${n}, ${COLW}px)">
    ${row('시각', (c) => `<span class="day">${c.now ? '' : c.t.slice(8, 10) === '00' ? md(c.t.slice(0, 8)) : ''}</span><b>${c.now ? '지금' : c.t.slice(8, 10)}</b>`, 'time')}
    ${row('날씨', (c) => wxIcon(hourWf(c)) || '—')}
    <div class="hr-lab">기온 · 체감</div><div class="hr-chart">${svg}</div>
    ${row('기온 °C', (c) => `<span style="color:var(--ink)">${signed(c.tmp, 0)}</span>`)}
    ${row('체감 °C', (c) => signed(feels(c.tmp, c.wsd), 0))}
    ${row('강수확률 %', (c) => (c.now ? '<span class="muted">실황</span>' : isNum(c.pop) ? c.pop : '—'), (c) => (isNum(c.pop) && c.pop < 30 ? 'z' : ''))}
    ${row('강수량 mm', (c) => (isNum(c.pcp) && c.pcp > 0 ? `<i class="rain" style="height:${Math.max(2, Math.round((c.pcp / maxP) * 34))}px"></i><span>${fmt(c.pcp)}</span>` : `<span class="${isNum(c.pcp) ? 'z' : ''}">${isNum(c.pcp) ? '0' : '—'}</span>`), 'bars')}
    ${row('신적설 cm', (c) => (isNum(c.sno) && c.sno > 0 ? `<i style="height:${Math.max(2, Math.round((c.sno / maxS) * 34))}px"></i><span>${fmt(c.sno)}</span>` : `<span class="${isNum(c.sno) ? 'z' : ''}">${c.now ? '—' : '0'}</span>`), 'bars')}
    ${row('풍속 m/s', (c) => `<span style="${isNum(c.wsd) && c.wsd >= 10 ? 'color:var(--warn)' : ''}">${fmt(c.wsd, 0)}</span>`)}
  </div>`;
  return `<div class="hr-scroll">${grid}</div>
    <div class="hr-legend"><span><i style="border-color:var(--accent)"></i>기온</span><span><i class="dash" style="border-color:var(--ink-3)"></i>체감온도</span><span><i class="box" style="background:#6f8fb8"></i>강수량(mm)</span><span><i class="box" style="background:var(--snow)"></i>신적설(cm)</span></div>`;
}

function nowcastHTML(r) {
  const nc = r.nowcast;
  if (!nc || !nc.hours?.length) return '<div class="empty-state">초단기예보 자료를 받지 못했습니다. 다음 갱신 때 다시 시도합니다.</div>';
  const nowKey = state.data.generated_at.slice(0, 13).replace(/[-T]/g, '') + '00';
  const hs = nc.hours.filter((h) => h.t >= nowKey).slice(0, 6);
  if (!hs.length) return '<div class="empty-state">초단기예보 시간대가 지났습니다. 다음 갱신 때 새 예보로 바뀝니다.</div>';
  const gcols = `style="grid-template-columns:repeat(${hs.length}, minmax(0, 1fr))"`;
  const wet = hs.map((h) => h.pty > 0 || (h.rn1 ?? 0) > 0);
  const kindOfH = (h) => ({ 1: 'rain', 2: 'sleet', 3: 'snow', 4: 'rain', 5: 'rain', 6: 'sleet', 7: 'snow' }[h.pty] || '');
  let head;
  const si = wet.indexOf(true);
  if (si < 0) head = `향후 ${hs.length}시간 <b style="color:var(--ink)">강수 없음</b>`;
  else {
    let ei = si; while (ei + 1 < hs.length && wet[ei + 1]) ei++;
    const word = PTY[hs[si].pty] || '강수';
    const start = si === 0 ? '지금부터' : `${hs[si].t.slice(8, 10)}시경부터`;
    const end = ei === hs.length - 1 ? `${hs.length}시간 이후까지 계속` : `${String((+hs[ei].t.slice(8, 10) + 1) % 24).padStart(2, '0')}시경 그침`;
    head = `<b>${word}</b> ${start} · ${end}`;
  }
  const max = Math.max(1, ...hs.map((h) => h.rn1 || 0));
  return `<div class="nc-head">${head}</div>
    <div class="nc-sub">1시간 강수량(mm)</div>
    <div class="nc-bars" ${gcols}>${hs.map((h) => `<div class="b">${(h.rn1 ?? 0) > 0 ? `<span>${fmt(h.rn1)}</span>` : ''}<i class="${kindOfH(h)}" style="height:${(h.rn1 ?? 0) > 0 ? Math.max(6, (h.rn1 / max) * 70) : 2}px"></i></div>`).join('')}</div>
    <div class="nc-axis" ${gcols}>${hs.map((h) => `<div>${h.t.slice(8, 10)}시<span class="p">${h.pty ? PTY[h.pty] : (h.rn1 ?? 0) > 0 ? '강수' : '—'}</span><span class="p muted">${signed(h.t1h, 0)}°</span></div>`).join('')}</div>`;
}

const SL_MARK = { 초급: '●', 초중급: '●■', 중급: '■', 중상급: '■◆', 상급: '◆', 최상급: '◆◆', 익스트림: '◆◆', 파크: '▲' };
const lvIdx = (lv) => { const k = SL_LV.indexOf(lv); return k < 0 ? 3 : k; };
/* 슬로프 개략도: 공식 슬로프 맵을 베끼지 않고 직접 그린 도식 (실제 위치·지형 아님).
   선 = 슬로프 1면, 위쪽 시작 높이 = 난이도, 선 모양 = 상태(실선 개방 / 점선 미개방 / 점 미확인) */
function slopeMapSVG(r) {
  const S = r.slopes.slopes.map((x, k) => ({ ...x, k: k + 1 })).sort((a, b) => lvIdx(a.level) - lvIdx(b.level) || a.k - b.k);
  const W = 640, H = 230, base = H - 26, n = S.length;
  const ridge = (x) => 46 + 30 * Math.cos(((x - W / 2) / W) * Math.PI * 1.6);
  let paths = '', marks = '';
  S.forEach((x, i) => {
    const xt = 30 + ((i + 0.5) * (W - 60)) / n;
    const yt = Math.min(base - 40, ridge(xt) + (6 - Math.min(lvIdx(x.level), 6)) * 14);
    const xb = W / 2 + (xt - W / 2) * 0.42;
    const st = slState(x);
    const cx = (xt + xb) / 2 + (i % 2 ? 14 : -14);
    const dash = st === 'open' ? '' : st === 'closed' ? 'stroke-dasharray="5 4"' : 'stroke-dasharray="1.5 4"';
    paths += `<path class="sl-p ${st}" d="M${xt.toFixed(1)},${yt.toFixed(1)} Q${cx.toFixed(1)},${((yt + base) / 2).toFixed(1)} ${xb.toFixed(1)},${base}" ${dash} data-sl="${x.k}"><title>${esc(x.name)} · ${esc(x.level || '')} · 주간 ${x.day ? (x.day === 'open' ? 'OPEN' : 'CLOSE') : '미확인'} · 야간 ${x.night ? (x.night === 'open' ? 'OPEN' : 'CLOSE') : '미확인'}</title></path>`;
    marks += `<g class="sl-m ${st}" transform="translate(${xt.toFixed(1)},${(yt - 9).toFixed(1)})"><circle r="8"></circle><text text-anchor="middle" dy="3">${x.k}</text></g>`;
  });
  const ridgePts = Array.from({ length: 33 }, (_, i) => { const x = (i * W) / 32; return `${x.toFixed(1)},${ridge(x).toFixed(1)}`; }).join(' ');
  return `<svg class="sl-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(r.name)} 슬로프 개략도 — 개방 ${slopeSum(r).open}면">
    <polygon class="sl-mtn" points="0,${base} ${ridgePts} ${W},${base}"></polygon>
    <line class="sl-base" x1="${W * 0.22}" x2="${W * 0.78}" y1="${base}" y2="${base}"></line>
    <text class="sl-cap" x="${W / 2}" y="${H - 8}" text-anchor="middle">베이스</text>
    ${paths}${marks}</svg>`;
}

/* ── 실제 위치 지도: OSM 슬로프·리프트 + 표고 음영 (tools/maps.py 가 만든 static/maps/{id}.json/.png) ──
   공식 슬로프 이름 ↔ OSM 이름을 정규화·별칭으로 맞춘다. 못 맞춘 OSM 슬로프는 회색(상태 없음). */
const MAPS = {};
const OSM_ALIAS = {
  alpha: '알파', bravo: '브라보', charlie: '찰리', delta: '델타', eco: '에코', echo: '에코', foxtrot: '폭스트롯',
  ballards: '발라드', blues: '블루스', classic: '클래식', funky: '펑키', hiphop: '힙합', jazz: '재즈', reggae: '레게', rock: '락', techno: '테크노',
  deer: '디어', dragon: '드래곤', horse: '호스', jeguar: '재규어', jaguar: '재규어', leopard: '레퍼드', pegasus: '페가수스', penda: '팬더', panda: '팬더', puma: '퓨마', rabbit: '래빗', zebra: '제브라',
  래퍼드: '레퍼드', redparadise: '레드파라다이스', redtogold: '레드골드브릿지', 골드계곡: '골드밸리', 뉴엘로우: '뉴옐로우', 챔피언: '챔피온',
};
const ROMAN = { 'Ⅰ': 1, 'Ⅱ': 2, 'Ⅲ': 3, 'Ⅳ': 4, 'Ⅴ': 5, 'Ⅵ': 6, 'Ⅶ': 7, 'Ⅷ': 8 };
const slKey = (t) => { const k = String(t || '').replace(/\([^)]*\)/g, '').replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧ]/g, (c) => ROMAN[c]).toLowerCase().replace(/[\s·.\-_']/g, ''); return OSM_ALIAS[k] || k; };
function slMatch(off, osm) {
  if (!off || !osm) return false;
  if (off === osm) return true;
  const tail = (a, b) => a.startsWith(b) && /^\d+$/.test(a.slice(b.length)); // 호크 ↔ 호크1, 힙합1 ↔ 힙합
  return tail(osm, off) || tail(off, osm);
}
function mapSlopes(r, M) {
  const off = r.slopes.slopes.map((x, k) => ({ ...x, k: k + 1, keys: x.name.replace(/\([^)]*\)/g, '').split('/').map((n) => slKey(n.replace(/(상단|하단|중단)$/, ''))) }));
  const used = new Set();
  const P = M.pistes.map((p) => {
    const keys = [p.n, p.en].filter(Boolean).flatMap((n) => n.split('/')).flatMap((n) => [slKey(n), ...(n.match(/\b[A-Z]\d+\b|\b[A-Z]\+/g) || []).map((c) => c.toLowerCase())]); // 웰리힐리 '알파 A2 (초급)' → a2
    const exact = off.filter((o) => o.keys.some((a) => keys.includes(a))); // 같은 이름 우선 — 지산 '1' ≠ '1-1'
    const hit = exact.length ? exact : off.filter((o) => o.keys.some((a) => keys.some((b) => slMatch(a, b))));
    hit.forEach((o) => used.add(o.k));
    const sts = hit.map(slState);
    const st = !hit.length ? 'none' : sts.includes('open') ? 'open' : sts.every((x) => x === 'closed') ? 'closed' : 'unknown';
    return { ...p, hit, st };
  });
  return { P, missing: off.filter((o) => !used.has(o.k)) };
}
/* 지형 지도 방향을 공식 맵과 맞춤 — 양쪽에 다 있는 슬로프 위치 쌍으로 회전각을 최소제곱 추정 (2D Procrustes) */
const ORIENT = {};
// OSM 슬로프 이름이 공식 이름과 달라 자동 추정이 안 되는 곳 — 지형·공식 맵을 눈으로 비교한 값 (곤지암: 정상 남서, 베이스 북동)
const ORIENT_FIX = { konjiam: 135 };
const ptsOf = (d) => d.trim().split(/\s+/).map((q) => q.split(',').map(Number));
function mapOrient(r, M, P) {
  if (r.id in ORIENT) return ORIENT[r.id];
  const I = SLOPEINFO?.[r.id];
  if (!SLOPEINFO) return null; // 정보 로드 전 — 캐시하지 않음 (로드되면 다시 그림)
  let best = null;
  (I?.images || []).forEach((im, idx) => {
    if (!im.width || !im.height || (im.hotlink === false && !im.local)) return;
    const pl = offPlaces(r, idx); if (!pl) return;
    const fp = new Map();
    pl.groups.forEach((ks, f) => ks.forEach((k) => fp.set(k + 1, [f.x * im.width, f.y * im.height])));
    const acc = new Map();
    P.forEach((p) => {
      let pt = p.t;
      if (!pt) { const q = ptsOf(p.p[0] || ''); pt = q[q.length >> 1]; }
      if (!pt) return;
      p.hit.forEach((o) => {
        if (!fp.has(o.k)) return;
        const a = acc.get(o.k) || [0, 0, 0]; a[0] += pt[0]; a[1] += pt[1]; a[2]++; acc.set(o.k, a);
      });
    });
    const pairs = [...acc].map(([k, a]) => [[a[0] / a[2], a[1] / a[2]], fp.get(k)]);
    if (pairs.length >= 4 && (!best || pairs.length > best.pairs.length)) best = { pairs, label: im.label };
  });
  let out = null;
  if (best) {
    const n = best.pairs.length;
    const ca = [0, 0], cb = [0, 0];
    best.pairs.forEach(([a, b]) => { ca[0] += a[0] / n; ca[1] += a[1] / n; cb[0] += b[0] / n; cb[1] += b[1] / n; });
    let c = 0, d = 0, nm = 0;
    best.pairs.forEach(([a, b]) => {
      const ax = a[0] - ca[0], ay = a[1] - ca[1], bx = b[0] - cb[0], by = b[1] - cb[1];
      c += ax * by - ay * bx; d += ax * bx + ay * by; nm += Math.hypot(ax, ay) * Math.hypot(bx, by);
    });
    const q = nm ? Math.hypot(c, d) / nm : 0; // 1 = 완전히 일치, 원근 그림이라 0.7~0.9 정도
    if (q >= 0.55) out = { deg: Math.atan2(c, d) * 180 / Math.PI, q, n, label: best.label };
  }
  if (!out && ORIENT_FIX[r.id] != null) out = { deg: ORIENT_FIX[r.id], label: I?.images?.[0]?.label, manual: true };
  ORIENT[r.id] = out;
  return out;
}
function realMapSVG(r, M) {
  const { P } = mapSlopes(r, M);
  const O = mapOrient(r, M, P);
  const th = O && Math.abs(O.deg) >= 4 ? O.deg * Math.PI / 180 : 0;
  const cs = Math.cos(th), sn = Math.sin(th), cx = M.w / 2, cy = M.h / 2;
  const R = (x, y) => [cs * (x - cx) - sn * (y - cy), sn * (x - cx) + cs * (y - cy)];
  let vb = [0, 0, M.w, M.h], gtf = '';
  if (th) {
    const xs = [], ys = [];
    [...M.pistes, ...M.lifts].forEach((o) => o.p.forEach((d) => ptsOf(d).forEach(([x, y]) => { const [u, v] = R(x, y); xs.push(u); ys.push(v); })));
    const corners = [[0, 0], [M.w, 0], [0, M.h], [M.w, M.h]].map(([x, y]) => R(x, y));
    const ix0 = Math.min(...corners.map((t) => t[0])), ix1 = Math.max(...corners.map((t) => t[0]));
    const iy0 = Math.min(...corners.map((t) => t[1])), iy1 = Math.max(...corners.map((t) => t[1]));
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
    x0 = Math.max(ix0, x0 - pad); x1 = Math.min(ix1, x1 + pad); y0 = Math.max(iy0, y0 - pad); y1 = Math.min(iy1, y1 + pad);
    vb = [x0, y0, x1 - x0, y1 - y0].map((v) => +v.toFixed(1));
    gtf = ` transform="rotate(${(th * 180 / Math.PI).toFixed(2)}) translate(${-cx},${-cy})"`;
  }
  const at = (x, y) => (th ? R(x, y).map((v) => v.toFixed(1)) : [x, y]);
  const order = { none: 0, closed: 1, unknown: 2, open: 3 };
  const line = (p, cls) => p.p.map((d) => (p.a ? `<polygon class="${cls}" points="${d}"></polygon>` : `<polyline class="${cls}" points="${d}"></polyline>`)).join('');
  const tip = (p) => `<title>${esc(p.hit.length ? p.hit.map((o) => o.name).join(', ') : (p.n || '이름 없는 슬로프'))}${p.hit.length ? ` · ${{ open: 'OPEN', closed: 'CLOSE', unknown: '미확인' }[p.st]}` : ' · 공식 현황과 연결 안 됨'}</title>`;
  const sorted = [...P].sort((a, b) => order[a.st] - order[b.st]);
  const halo = sorted.map((p) => line(p, `rm-halo${p.a ? ' a' : ''}`)).join('');
  const pist = sorted.map((p) => `<g class="rm-p ${p.st}${p.a ? ' a' : ''}">${tip(p)}${line(p, '')}</g>`).join('');
  const lifts = M.lifts.map((l) => `<g class="rm-lift"><title>${esc(l.n || '리프트')}</title>${l.p.map((d) => `<polyline points="${d}"></polyline>`).join('')}</g>`).join('');
  const fs = Math.max(10, vb[2] / 58);
  const seen = new Set();
  const marks = P.filter((p) => p.hit.length && p.t).map((p) => {
    const ks = p.hit.map((o) => o.k).filter((k) => !seen.has(k)); if (!ks.length) return '';
    ks.forEach((k) => seen.add(k));
    const label = ks.length > 2 ? `${ks[0]}…` : ks.join('·');
    const rw = Math.max(fs * 1.5, label.length * fs * 0.62 + fs * 0.6);
    return `<g class="rm-m ${p.st}" transform="translate(${at(p.t[0], p.t[1]).join(',')})"><title>${esc(p.hit.map((o) => `${o.k}. ${o.name}`).join(', '))}</title><rect x="${-rw / 2}" y="${-fs * 0.78}" width="${rw}" height="${fs * 1.56}" rx="${fs * 0.78}"></rect><text text-anchor="middle" dy="${fs * 0.36}" style="font-size:${fs}px">${label}</text></g>`;
  }).join('');
  const peaks = M.peaks.map((k) => `<g class="rm-peak" transform="translate(${at(k.x, k.y).join(',')})"><path d="M0,${-fs * 0.5} L${fs * 0.45},${fs * 0.3} L${-fs * 0.45},${fs * 0.3}Z"></path><text x="${fs * 0.7}" dy="${fs * 0.35}" style="font-size:${fs * 0.95}px">${esc(k.n)}${k.ele ? ` ${esc(String(k.ele).replace(/\..*/, ''))}m` : ''}</text></g>`).join('');
  const c = slopeSum(r);
  const nx = vb[0] + fs * 1.7, ny = vb[1] + fs * 2;
  const north = `<g class="rm-north" transform="translate(${nx.toFixed(1)},${ny.toFixed(1)})"><title>북쪽 방향${th ? ` — 공식 맵과 같은 방향으로 ${Math.round(Math.abs(th * 180 / Math.PI))}° 회전` : ''}</title><circle r="${fs * 1.25}"></circle><path transform="rotate(${(th * 180 / Math.PI).toFixed(1)})" d="M0,${-fs * 0.95} L${fs * 0.42},${fs * 0.2} L0,${-fs * 0.05} L${-fs * 0.42},${fs * 0.2}Z"></path><text text-anchor="middle" y="${fs * 0.95}" style="font-size:${fs * 0.62}px">N</text></g>`;
  return `<div class="rm-wrap"><svg class="rm" viewBox="${vb.join(' ')}" role="img" aria-label="${esc(r.name)} 슬로프 지도 — 개방 ${c.open}면 / 전체 ${c.total}면">
      ${th ? `<rect x="${vb[0] - 2 * vb[2]}" y="${vb[1] - 2 * vb[3]}" width="${5 * vb[2]}" height="${5 * vb[3]}" style="fill:var(--map-rot-bg)"></rect>` : ''}<g${gtf}><image href="maps/${esc(M.id)}.png" width="${M.w}" height="${M.h}" preserveAspectRatio="none"></image>
      ${halo}${lifts}${pist}</g>${peaks}${marks}${north}</svg><a class="rm-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" title="지도 © OpenStreetMap contributors · 지형 AWS Terrain Tiles · ${esc(M.made)} 기준">© OpenStreetMap</a></div>`;
}

/* ── 공식 슬로프맵 이미지·슬로프 제원 (static/slopeinfo.json — 각 리조트 사이트 표기, 2026-12-15 확인) ── */
let SLOPEINFO = null;
let OFFMARKS = null;
fetch('offmarks.json').then((x) => (x.ok ? x.json() : null)).then((j) => { OFFMARKS = j; }).catch(() => {});
fetch('slopeinfo.json').then((x) => (x.ok ? x.json() : null)).then((j) => {
  SLOPEINFO = j;
  if (j && state.data && String(state.view || '').startsWith('detail:')) route();
}).catch(() => {});
const specClean = (n) => String(n || '').replace(/\([^)]*\)/g, '');
function specFor(r, name) {
  const L = SLOPEINFO?.[r.id]?.specs; if (!L) return null;
  const k = slKey(specClean(name));
  return L.find((s) => slKey(specClean(s.name)) === k)
    || L.find((s) => slKey(specClean(s.name)) === slKey(specClean(name).replace(/(상단|하단|중단)$/, '')))
    || L.find((s) => slMatch(slKey(specClean(s.name)), k));
}
function specLine(r, name) {
  const s = specFor(r, name); if (!s) return '';
  const n = (v, d = 0) => (Number.isInteger(v) ? v : +v.toFixed(d)).toLocaleString('ko-KR');
  const parts = [];
  if (s.length_m) parts.push(`${n(s.length_m)}m`);
  if (s.vertical_m) parts.push(`표고차 ${n(s.vertical_m)}m`);
  if (s.width_m) parts.push(`폭 ${n(s.width_m)}m`);
  const g = s.avg_gradient_deg != null ? `${n(s.avg_gradient_deg, 1)}°` : s.avg_gradient_pct != null ? `${n(s.avg_gradient_pct, 1)}%` : null;
  const gm = s.max_gradient_deg != null ? `${n(s.max_gradient_deg, 1)}°` : s.max_gradient_pct != null ? `${n(s.max_gradient_pct, 1)}%` : null;
  if (g || gm) parts.push(`경사 ${g ? `평균 ${g}` : ''}${g && gm ? ' · ' : ''}${gm ? `최대 ${gm}` : ''}`);
  return parts.length ? `<div class="sl-spec">${parts.join(' · ')}</div>` : '';
}
/* 공식 맵 위 슬로프 위치: skicams 0.3.0 features(0~1 비율) 우선, 없으면 offmarks.json(직접 찍은 좌표) */
function featKeyMatch(off, fn) {
  const a = slKey(specClean(off)), b = slKey(specClean(fn));
  if (a === b) return true;
  if (slKey(specClean(off).replace(/\s*(상단|하단|중단)$/, '')) === b) return true;
  return slMatch(a, b);
}
function offPlaces(r, idx) {
  const S = r.slopes?.slopes; if (!S?.length) return null;
  const F = (SLOPEINFO?.[r.id]?.features || []).filter((f) => f.k === 'slope' && f.i === idx);
  const groups = new Map(); // feature → [slope index]
  const add = (f, k) => { if (!groups.has(f)) groups.set(f, []); groups.get(f).push(k); };
  if (F.length) {
    S.forEach((x, k) => {
      let f = F.find((t) => slKey(specClean(t.n)) === slKey(specClean(x.name))) || F.find((t) => featKeyMatch(x.name, t.n)); // 정확히 같은 이름 우선 (I ≠ I-1)
      if (!f && x.name.includes('/')) { // '드래곤/래빗' → 따로 있는 슬로프가 아닌 쪽 이름으로
        const parts = specClean(x.name).split('/').map((t) => t.trim()).filter(Boolean);
        const cnt = (t) => S.filter((y) => specClean(y.name).split('/').some((u) => slKey(u.trim()) === slKey(t))).length;
        const pick = [...parts].sort((a, b) => cnt(a) - cnt(b)); // 여러 슬로프에 겹치는 이름(호스)보다 고유한 이름(제브라)
        for (const t of pick) { f = F.find((u) => featKeyMatch(t, u.n)); if (f) break; }
      }
      if (f) add(f, k);
    });
    return { groups, W: 1, H: 1, manual: (f) => f.src === 'manual' };
  }
  const M = OFFMARKS?.[r.id];
  if (!M || M.img !== idx) return null;
  M.marks.forEach(([name, x, y]) => { const k = S.findIndex((t) => t.name === name); if (k >= 0) add({ x: x / M.W, y: y / M.H, src: 'pin' }, k); });
  return { groups, manual: () => false };
}
function offMarksSVG(r, idx, w = 1000, h = 600) {
  const P = offPlaces(r, idx); if (!P || !P.groups.size) return '';
  const S = r.slopes.slopes;
  const rr = w * 0.0125, fs = w * 0.0135;
  const lab = { open: 'OPEN', closed: 'CLOSE', unknown: '미확인' };
  const g = [...P.groups].map(([f, ks]) => {
    const sts = ks.map((k) => slState(S[k]));
    const st = sts.includes('open') ? 'open' : sts.every((x) => x === 'closed') ? 'closed' : 'unknown';
    const label = ks.length > 2 ? `${ks[0] + 1}…` : ks.map((k) => k + 1).join('·');
    const bw = Math.max(rr * 2, label.length * fs * 0.62 + fs * 0.7);
    const x = f.x * w, y = f.y * h - (P.manual(f) ? rr * 2.1 : 0); // 라벨 위치 기록이면 라벨 위로 살짝 올림
    return `<g class="om-m ${st}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><title>${ks.map((k) => `${k + 1}. ${esc(S[k].name)} · ${lab[slState(S[k])]}`).join('\n')}</title><rect x="${-bw / 2}" y="${-rr}" width="${bw}" height="${rr * 2}" rx="${rr}"></rect><text text-anchor="middle" dy="${fs * 0.36}" style="font-size:${fs}px">${label}</text></g>`;
  }).join('');
  return `<svg class="om-ov" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${g}</svg>`;
}
function officialMapHTML(r, idx = 0) {
  const I = SLOPEINFO?.[r.id]; if (!I) return '';
  const imgs = I.images || [];
  const link = `<a href="${hrefOf(I.page)}" target="_blank" rel="noopener">공식 슬로프맵 페이지 ↗</a>`;
  if (!imgs.length) return `<div class="empty-state">${link}</div>`;
  const im = imgs[Math.min(idx, imgs.length - 1)];
  const tabs = imgs.length > 1 ? `<div class="cam-list" style="margin:.2rem 0 .6rem">${imgs.map((x, i) => `<button type="button" class="cam-btn" data-offmap="${r.id}:${i}" aria-pressed="${i === idx}">${esc(x.label)}</button>`).join('')}</div>` : '';
  const src = im.local || im.url;
  const body = im.hotlink === false && !im.local
    ? `<div class="empty-state">리조트가 다른 사이트에서 이 지도 이미지를 띄우지 못하게 막아 두었습니다.<div class="ov-links"><a class="btn" href="${hrefOf(im.url)}" target="_blank" rel="noopener">공식 지도 이미지 열기 ↗</a></div></div>`
    : `<a class="om-img" href="${hrefOf(src)}" target="_blank" rel="noopener" title="크게 보기"><img src="${hrefOf(src)}" alt="${esc(r.name)} 공식 ${esc(im.label)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-omimg>${offMarksSVG(r, idx, 1000, Math.round(1000 * (im.height || 600) / (im.width || 1000)))}</a>`;
  const P = im.hotlink === false && !im.local ? null : offPlaces(r, idx);
  const marked = P && P.groups.size;
  const got = new Set(marked ? [...P.groups.values()].flat() : []);
  const unmarked = marked ? r.slopes.slopes.map((x, k) => ({ ...x, k: k + 1 })).filter((x) => !got.has(x.k - 1)) : [];
  const pdfs = (I.links || []).map((l) => ` · <a href="${hrefOf(l.url)}" target="_blank" rel="noopener">${esc(l.label)} (PDF) ↗</a>`).join('');
  return `${tabs}${body}<p class="note-line" style="margin-top:.35rem">출처 ${esc(r.name)} · ${link}${pdfs}</p>`;
}
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.matches && t.matches('img[data-omimg]')) {
    const box = document.createElement('div');
    box.className = 'empty-state';
    box.textContent = '이미지를 불러오지 못했습니다 — 리조트 사이트 개편으로 주소가 바뀌었을 수 있습니다';
    t.closest('.om-img').replaceWith(box);
  }
}, true);
function slopeMapBox(r) {
  const M = MAPS[r.id];
  if (M) return realMapSVG(r, M);
  if (M === undefined) {
    MAPS[r.id] = null; // 요청 중/없음
    fetch(`maps/${r.id}.json`).then((x) => (x.ok ? x.json() : Promise.reject())).then((m) => {
      MAPS[r.id] = m;
      const el = document.querySelector(`[data-slmap="${r.id}"]`);
      if (el) el.innerHTML = realMapSVG(r, m);
    }).catch(() => { MAPS[r.id] = false; });
  }
  return `${slopeMapSVG(r)}<p class="note-line" style="margin-top:.2rem">개략도는 난이도별로 배치한 도식이며 실제 슬로프 위치·지형과 다릅니다.</p>`;
}
function hoursHTML(r) {
  const H = r.hours; if (!H?.t?.length) return '';
  const items = H.t.map(([k, v, n]) => `<span class="op-h${k === '정설' ? ' groom' : ''}"><b>${esc(k)}</b> ${esc(v)}${n ? ` <small>${esc(n)}</small>` : ''}</span>`).join('');
  return `<div class="op-hours" aria-label="슬로프 운영시간">${items}${H.note ? `<span class="op-note">${esc(H.note)}</span>` : ''}<a class="op-src" href="${hrefOf(H.src)}" target="_blank" rel="noopener" title="${esc(H.checked)} 공식 홈페이지 기준 — 시즌 중 바뀔 수 있음">운영시간 출처 ↗</a></div>`;
}
function slopeCardHTML(r) {
  const c = slopeSum(r), S = r.slopes;
  const link = r.url || S?.url;
  if (!c) {
    return `${hoursHTML(r)}<div class="empty-state"><b>이 스키장은 슬로프 운영 현황을 자동으로 가져오지 못합니다.</b><br>${esc(r.slopes_unavailable || '공식 홈페이지 연동 전')} — 임의의 상태를 표시하지 않습니다.
      ${link ? `<div class="ov-links"><a class="btn" href="${hrefOf(link)}" target="_blank" rel="noopener">공식 홈페이지에서 확인 ↗</a></div>` : ''}</div>`;
  }
  const chip = (v) => (v === 'open' ? '<span class="sl-chip open">OPEN</span>' : v === 'closed' ? '<span class="sl-chip closed">CLOSE</span>' : '<span class="sl-chip unknown">—</span>');
  const hasNight = S.slopes.some((x) => x.night != null);
  const groups = {};
  S.slopes.forEach((x, k) => { (groups[x.level || '기타'] ||= []).push({ ...x, k: k + 1 }); });
  const order = Object.keys(groups).sort((a, b) => lvIdx(a) - lvIdx(b));
  const rows = order.map((lv) => groups[lv].map((x, i) => `<tr class="${slState(x)}">
      ${i === 0 ? `<th rowspan="${groups[lv].length}" scope="rowgroup"><span class="sl-mk">${SL_MARK[lv] || ''}</span>${esc(lv)}</th>` : ''}
      <td><span class="sl-no">${x.k}</span>${esc(x.name)}${x.note ? ` <span class="muted">· ${esc(x.note)}</span>` : ''}${specLine(r, x.name)}</td><td>${chip(x.day)}</td>${hasNight ? `<td>${chip(x.night)}</td>` : ''}</tr>`).join('')).join('');
  const basis = S.basis === 'schedule'
    ? '<span class="badge stale">운영 일정 기준</span> 홈페이지가 슬로프별 운영 기간만 공개 — 오늘이 기간 안이면 OPEN'
    : '홈페이지 운영현황';
  const warn = S.outdated ? `<div class="banner-inline">홈페이지 화면 기준일이 ${esc(S.board_date)} 입니다(이번 시즌 미갱신). 표시된 값 대신 미확인으로 처리했습니다.</div>`
    : S.stale ? `<div class="banner-inline">이번 수집 실패 — ${S.fetched_at.slice(11, 16)} 자료</div>` : '';
  return `${warn}${hoursHTML(r)}<div class="counters">
      <div><div class="k">전체</div><div class="v">${c.total}</div></div>
      <div><div class="k"><i class="st-dot open"></i>개방</div><div class="v" style="color:var(--st-open)">${c.open}</div></div>
      <div><div class="k"><i class="st-dot closed"></i>미개방</div><div class="v">${c.closed}</div></div>
      <div><div class="k"><i class="st-dot unknown"></i>미확인</div><div class="v">${c.unknown}</div></div>
    </div>
    ${slBar(r, 'slope-bar')}
    <div class="st-legend"><span><i class="st-dot open"></i>개방 (실선)</span><span><i class="st-dot closed"></i>미개방 (점선)</span><span><i class="st-dot unknown"></i>미확인</span><span>● 초급 ■ 중급 ◆ 상급 ◆◆ 최상급</span></div>
    <div class="sl-split"><div class="sl-col-map">
    ${SLOPEINFO?.[r.id] ? `<div class="seg map-tabs" role="tablist" aria-label="지도 종류"><button type="button" role="tab" data-maptab="${esc(r.id)}:terrain" aria-selected="true">지형 지도 (현황)</button><button type="button" role="tab" data-maptab="${esc(r.id)}:official" aria-selected="false">공식 슬로프맵</button></div>` : ''}
    <div class="sl-mapbox" data-slmap="${esc(r.id)}">${slopeMapBox(r)}</div>
    <div class="sl-offmap" data-offmapbox="${esc(r.id)}" hidden></div>
    </div><div class="sl-col-list">
    <div class="sl-scroll"><table class="sl-table"><thead><tr><th>난이도</th><th>슬로프</th><th>주간</th>${hasNight ? '<th>야간</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note-line">${basis} · ${S.fetched_at.slice(11, 16)} 수집${S.board_date ? ` · 홈페이지 기준일 ${esc(S.board_date)}` : ''}${S.notice ? ` · ${esc(S.notice)}` : ''}
      ${link ? ` · <a href="${hrefOf(S.url || link)}" target="_blank" rel="noopener">공식 홈페이지 ↗</a>` : ''}</p></div></div>`;
}

function dailyHTML(r, sel) {
  const days = (r.weekly || []).map((w) => w.date);
  const tabs = days.map((ymd) => { const d = dayRec(r, ymd); return `<button class="day-tab ${isWe(ymd) || HOLIDAYS[ymd] ? 'we' : ''} ${d.kind === 'none' ? 'none' : ''}" type="button" data-day="${ymd}" aria-pressed="${ymd === sel}"><b>${ymd === state.today ? '오늘' : DOW[dow(ymd)]}</b><span>${md(ymd)}</span></button>`; }).join('');
  const d = dayRec(r, sel);
  const sun = sunTimes(r.lat, r.lon, sel);
  const g = (k, v, u) => `<div><span class="k">${k}</span><span class="v ${v == null ? 'na' : ''}">${v == null ? '미제공' : `${v}<small>${u}</small>`}</span></div>`;
  const body = d.kind === 'none'
    ? '<div class="empty-state" style="margin-top:.7rem">이 날짜는 예보 제공 범위 밖입니다. (단기 ~5일 · 중기 ~10일, 중기예보 API 승인 대기 중이면 5일차 이후 비어 있습니다)</div>'
    : `<div class="dd-grid">
        ${g('최고 / 최저', isNum(d.tmx) || isNum(d.tmn) ? `${deg(d.tmx)} / ${deg(d.tmn)}` : null, '')}
        ${g('강수량', isNum(d.pcp) ? fmt(d.pcp) : null, 'mm')}
        ${g('신적설', isNum(d.snow) ? fmt(d.snow) : null, 'cm')}
        ${g('강수확률', isNum(d.pop) ? d.pop : null, '%')}
        ${g('최대풍속', isNum(d.wmax) ? fmt(d.wmax) : null, 'm/s')}
        ${g('일출 · 일몰', `${sun.rise} · ${sun.set}`, '')}
      </div>
      <div class="dd-halves"><div>${wxIcon(d.wf_am, '오전')}<span>오전 <b>${esc(d.wf_am || '—')}</b>${isNum(d.pop_am) ? ` · ${d.pop_am}%` : ''}</span></div><div>${wxIcon(d.wf_pm, '오후')}<span>오후 <b>${esc(d.wf_pm || '—')}</b>${isNum(d.pop_pm) ? ` · ${d.pop_pm}%` : ''}</span></div>
      <div>${kindBadge(d.kind)}</div></div>`;
  return `<div class="day-tabs" role="group" aria-label="날짜 선택">${tabs}</div>${body}`;
}

function weeklyHTML(r, sel) {
  const days = (r.weekly || []).map((w) => dayRec(r, w.date));
  const vals = days.flatMap((d) => [d.tmn, d.tmx]).filter(isNum);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pos = (v) => ((v - lo) / (hi - lo || 1)) * 100;
  return `<div class="wk-list">${days.map((d) => {
    if (d.kind === 'none') return `<div class="wk-row none"><div class="d ${isWe(d.date) ? 'we' : ''}">${dayLabel(d.date)}</div><div class="na-msg">예보 미제공 · 중기예보 승인 후 표시</div></div>`;
    const l = isNum(d.tmn) ? pos(d.tmn) : 0, h = isNum(d.tmx) ? pos(d.tmx) : 100;
    return `<div class="wk-row ${d.date === sel ? 'sel' : ''}" data-day="${d.date}" role="button" tabindex="0">
      <div class="d ${isWe(d.date) || HOLIDAYS[d.date] ? 'we' : ''}">${d.today ? '오늘' : dayLabel(d.date)}${HOLIDAYS[d.date] ? `<small>${HOLIDAYS[d.date]}</small>` : ''}</div>
      <div class="ic">${wxIcon(d.wf_am, '오전')}${wxIcon(d.wf_pm, '오후')}</div>
      <div class="m pop">${isNum(d.pop) ? `☂ ${d.pop}%` : '—'}</div>
      <div class="m ${isNum(d.snow) && d.snow > 0 ? 'snow' : isNum(d.snow) ? '' : 'na'}">${isNum(d.snow) ? `❄ ${fmt(d.snow)}cm` : '❄ 미제공'}</div>
      <div class="m wind ${isNum(d.wmax) ? '' : 'na'}">${isNum(d.wmax) ? `${fmt(d.wmax, 0)}m/s` : '바람 —'}</div>
      <div class="rbar"><span class="lo">${deg(d.tmn)}</span><span class="track"><span class="fill" style="left:${l}%;right:${100 - h}%;background:linear-gradient(90deg, ${tColor(d.tmn)}, ${tColor(d.tmx)})"></span></span><span class="hi">${deg(d.tmx)}</span></div>
    </div>`;
  }).join('')}</div>`;
}

function calendarHTML(r) {
  const first = addDays(state.today, -30), last = addDays(state.today, 9);
  const start = addDays(first, -((dow(first) + 6) % 7));
  const end = addDays(last, 6 - ((dow(last) + 6) % 7));
  let cells = '';
  for (let ymd = start; ymd <= end; ymd = addDays(ymd, 1)) {
    const out = ymd < first || ymd > last;
    const d = out ? { kind: 'none' } : dayRec(r, ymd);
    const hol = HOLIDAYS[ymd];
    const cls = ['cal-cell', out ? 'out' : d.kind, ymd === state.today ? 'today' : '', isWe(ymd) ? 'we' : '', hol ? 'hol' : ''].join(' ');
    let body = '';
    if (!out && d.kind !== 'none') {
      const ic = d.kind === 'obs' ? (d.wf_am ? wxIcon(d.wf_am) : '') : `${wxIcon(d.wf_am, '오전')}${wxIcon(d.wf_pm, '오후')}`;
      const x = [];
      if (isNum(d.snow) && d.snow > 0) x.push(`<span class="snow">❄${fmt(d.snow)}cm</span>`);
      if (d.kind === 'obs' && d.pcp > 0) x.push(`<span>${fmt(d.pcp)}mm</span>`);
      if (d.kind !== 'obs' && isNum(d.pop)) x.push(`<span>☂${d.pop}%</span>`);
      if (d.kind === 'obs' && isNum(d.sd)) x.push(`<span>적설${fmt(d.sd, 0)}</span>`);
      body = `<div class="ci">${ic}</div><div class="ct"><span class="lo">${deg(d.tmn)}</span><span class="sl">/</span><span class="hi">${deg(d.tmx)}</span></div><div class="cx">${x.join('')}</div>`;
    } else if (!out) body = `<div class="na">${ymd < state.today ? '기록 없음' : '예보 미제공'}</div>`;
    cells += `<div class="${cls}" ${!out && d.kind !== 'none' ? `data-cal="${ymd}"` : ''} style="--c:${out ? 'transparent' : tColor(d.tavg ?? (isNum(d.tmn) && isNum(d.tmx) ? (d.tmn + d.tmx) / 2 : null))}" title="${dayLabel(ymd)}${hol ? ` · ${hol}` : ''}${out ? '' : ` · ${KIND_LABEL[d.kind]}`}">
      <div class="cd"><span>${+ymd.slice(6) === 1 || ymd === start ? `${+ymd.slice(4, 6)}/` : ''}${+ymd.slice(6)}</span>${ymd === state.today ? '<b>오늘</b>' : hol ? `<span>${hol}</span>` : ''}</div>${body}</div>`;
  }
  return `<div class="cal">${['월', '화', '수', '목', '금', '토', '일'].map((w, i) => `<div class="cal-h ${i >= 5 ? 'we' : ''}">${w}</div>`).join('')}${cells}</div>
    <div class="mx-legend"><span class="kd"><i class="kind obs"></i>관측 (${esc(r.station.name)} 관측소)</span><span class="kd"><i class="kind none"></i>미제공</span>
      <span class="scale">${TBINS.map((b) => `<span><i style="background:${bgOf(b.c)}"></i>${b.l}</span>`).join('')}</span><span>칸 위 색 띠 = 일평균 기온(°C)</span></div>`;
}

function renderDetail(id, selDay) {
  const el = $('#view-detail');
  const r = state.data.resorts.find((x) => x.id === id);
  if (!r) { el.innerHTML = '<div class="state">스키장을 찾을 수 없습니다. <a href="#/">← 개요로</a></div>'; return; }
  const o = r.now, ob = r.obs, st = r.station;
  const sel = selDay && r._week[selDay] ? selDay : state.today;
  const fl = feels(o.tmp, o.wsd);
  const wf = nowWf(r);
  const hi = dayRec(r, state.today);
  const sun = sunTimes(r.lat, r.lon, state.today);
  el.innerHTML = `
    <a class="back" href="#/">← 전체 스키장</a>
    <div class="card ov-band">
      <section>
        <div class="eyebrow">${esc(r.region)} · 정상 ${r.top}m</div>
        <h1 class="ov-name">${esc(r.name)}</h1>
        <div class="chips">${chipsHTML(r) || '<span class="chip">— 특이 기상 없음</span>'}</div>
        <div class="ov-links">
          <button class="btn fav ${state.favs.has(r.id) ? 'on' : ''}" type="button" data-fav="${r.id}" aria-pressed="${state.favs.has(r.id)}">★ ${state.favs.has(r.id) ? '즐겨찾기됨' : '즐겨찾기'}</button>
          ${r.url ? `<a class="btn" href="${hrefOf(r.url)}" target="_blank" rel="noopener">공식 홈페이지 ↗</a>` : ''}
        </div>
      </section>
      <section>
        <div class="eyebrow">지금 · 초단기실황 ${hhmm(r.bases.ncst)} 기준${state.data.demo ? ' · <span class="badge demo">DEMO</span>' : ''}${r.stale_at ? ` · <span class="badge stale">이전 자료 ${r.stale_at.slice(11, 16)}</span>` : ''}</div>
        <div class="now-row" style="margin-top:.4rem">
          ${wxIcon(wf) || ''}
          <div class="now-temp">${signed(o.tmp)}<small>°C</small></div>
          <div class="now-side"><span>체감 <b>${signed(fl, 0)}°</b></span><span>${esc(wf || '—')}</span><span>오늘 ${deg(hi.tmn)} / ${deg(hi.tmx)}</span></div>
        </div>
        <div class="now-meta">
          <div><span class="k">바람</span><span class="v">${fmt(o.wsd)} m/s ${dirName(o.vec)}</span></div>
          <div><span class="k">습도</span><span class="v">${fmt(o.reh, 0)}%</span></div>
          <div><span class="k">일출·일몰</span><span class="v">${sun.rise}–${sun.set}</span></div>
        </div>
      </section>
      <section class="slope-sum">
        <div class="eyebrow">슬로프 개방${r.slopes?.basis === 'schedule' ? ' · 운영 일정 기준' : ''}</div>
        ${(() => { const c = slopeSum(r); return c && c.state !== 'unknown'
    ? `<div class="big" style="margin-top:.4rem">${c.open} <small>/ ${c.total}면 · ${SL_STATE_LABEL[c.state]}${c.night ? ` · 야간 ${c.night}면` : ''}</small></div>${slBar(r, 'slope-bar')}`
    : `<div class="big" style="margin-top:.4rem">— <small>${c ? (r.slopes.outdated ? '홈페이지 미갱신' : '미확인') : '미연동'}</small></div><div class="slope-bar">${'<i></i>'.repeat(12)}</div>`; })()}
        <div class="sd-line">
          <div class="eyebrow">적설 · ${esc(st.name)} 관측소 ${ob?.tm ? `${md(ob.tm.slice(0, 8))} ${hhmm(ob.tm)}` : ''}${ob?.stale ? ' · 이전 관측' : ''}</div>
          <div class="v">${isNum(ob?.sd_tot) ? `${fmt(ob.sd_tot)}<small> cm${isNum(ob?.sd_day) ? ` · 오늘 +${fmt(ob.sd_day)}` : ''}</small>` : `<small>${ob ? '적설 기록 없음' : '관측 미확인'}</small>`}</div>
          <div class="muted" style="font-size:.7rem">스키장에서 약 ${st.dist_km}km · 해발 ${st.elev}m · 슬로프 적설과 다름</div>
        </div>
      </section>
    </div>

    <div class="g12 sec" style="margin-top:1rem">
      <div class="card pad span-12"><div class="card-h"><h3>슬로프 운영 현황</h3><span class="right eyebrow">${r.slopes ? `${md(r.slopes.fetched_at.slice(0, 10).replace(/-/g, ''))} ${r.slopes.fetched_at.slice(11, 16)} 기준` : '미연동'}</span></div>${slopeCardHTML(r)}</div>
      <div class="card pad span-12"><div class="card-h"><h3>초단기 강수 예측</h3><span class="right eyebrow">향후 6시간</span></div>${nowcastHTML(r)}</div>
    </div>

    ${webcamHTML(r)}

    <div class="sec"><div class="sec-h"><h2>시간별</h2></div>
      <div class="card pad">${hourlyHTML(r)}</div></div>

    <div class="sec" id="daily"><div class="sec-h"><h2>일별 상세</h2></div>
      <div class="card pad">${dailyHTML(r, sel)}</div></div>

    <div class="sec"><div class="sec-h"><h2>주간</h2></div>
      <div class="card pad">${weeklyHTML(r, sel)}</div></div>

    <div class="sec"><div class="sec-h"><h2>월간</h2></div>
      <div class="card pad">${calendarHTML(r)}</div></div>`;
}


/* ───────────────────────── 실시간 웹캠 ─────────────────────────
   클릭할 때만 스트림을 불러온다(리조트 CDN 부담). Safari·iOS 등 기본 HLS 지원 브라우저는 <video> 로,
   그 외에는 hls.js 를 그때 한 번만 불러온다. HTTP 전용·전용 플레이어 카메라는 공식 페이지 링크만. */
const HLS_JS = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js';
const HLS_SRI = 'sha384-V5ruNBgmYcC3SJRUQeNykAAAgde5gOFq/Hu0CZj7bygDP0yRIhkvX8+w0u/7mRvr';
const CAM_MAX_MS = 5 * 60 * 1000;
let camState = { cams: [], page: '', hls: null, timer: 0, gen: 0, limited: false };
function webcamHTML(r) {
  const W = r.webcams;
  if (!W) return '';
  camState = { ...camState, cams: W.cams || [], page: W.page };
  const live = camState.cams.map((c, i) => ({ ...c, i })).filter((c) => c.mode !== 'page');
  const off = camState.cams.filter((c) => c.mode === 'page');
  const link = `<a href="${hrefOf(W.page)}" target="_blank" rel="noopener">공식 웹캠 페이지 ↗</a>`;
  const body = live.length
    ? `<div class="cam-stage" id="cam-stage"><div class="cam-ph">아래에서 카메라를 고르면 재생합니다<br><span class="muted">${live.some((c) => c.mode === 'token') ? `리조트 정책에 따라 한 번에 ${live.find((c) => c.mode === 'token').dur || 15}초씩 재생됩니다` : `누를 때만 영상을 불러오며 ${CAM_MAX_MS / 60000}분 뒤 자동으로 멈춥니다`}</span></div></div>
       <div class="cam-list" role="group" aria-label="${esc(r.name)} 웹캠 선택">${live.map((c) => `<button type="button" class="cam-btn" data-cam="${c.i}" aria-pressed="false">${c.mode === 'youtube' ? '▶ ' : ''}${esc(c.name)}</button>`).join('')}</div>`
    : `<div class="empty-state"><b>이 사이트 안에서는 재생할 수 없습니다.</b><br>${esc(W.note || '공식 페이지에서만 제공')}
       <div class="ov-links"><a class="btn" href="${hrefOf(W.page)}" target="_blank" rel="noopener">공식 웹캠 페이지에서 보기 ↗</a></div></div>`;
  const offLinks = off.some((c) => c.link);
  const offList = !off.length ? '' : offLinks
    ? `<div class="cam-list" style="margin-top:.8rem">${off.map((c) => (c.link ? `<a class="cam-btn" href="${hrefOf(c.link)}" target="_blank" rel="noopener">${esc(c.name)} ↗</a>` : `<span class="cam-btn off">${esc(c.name)}</span>`)).join('')}</div>`
    : `<p class="note-line">${live.length ? '공식 페이지에서만 볼 수 있는 카메라' : '카메라 위치'} ${off.length}대: ${off.map((c) => esc(c.name)).join(' · ')}</p>`;
  return `<div class="sec" id="webcam"><div class="sec-h"><h2>실시간 웹캠</h2></div>
    <div class="card pad">${body}${offList}
      <p class="note-line">영상 출처: 각 리조트 공식 웹캠 · ${live.length && W.note ? `${esc(W.note)} · ` : ''}재생이 안 되면 ${link}</p></div></div>`;
}
function stopCam() {
  clearTimeout(camState.timer);
  camState.limited = false;
  if (camState.hls) { camState.hls.destroy(); camState.hls = null; }
  const v = document.querySelector('#cam-stage video');
  if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
}
function loadHlsJs() {
  if (window.Hls) return Promise.resolve(window.Hls);
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = HLS_JS; s.async = true; s.crossOrigin = 'anonymous'; s.integrity = HLS_SRI; // CDN 변조 시 실행 안 됨
    s.onload = () => (window.Hls ? ok(window.Hls) : no(new Error('hls.js')));
    s.onerror = () => no(new Error('hls.js'));
    document.head.appendChild(s);
  });
}
function camFail(stage, c) {
  stopCam();
  stage.innerHTML = `<div class="cam-ph"><b>${esc(c.name)}</b> 영상을 불러오지 못했습니다<br><span class="muted">${c.mode === 'relay' || c.mode === 'token' ? '중계 서버가 잠시 꺼져 있거나 카메라가 꺼져 있습니다' : '카메라가 꺼져 있거나 주소가 바뀌었을 수 있습니다'} · <a href="${hrefOf(c.link || camState.page)}" target="_blank" rel="noopener">${c.link ? '공식 재생 창' : '공식 웹캠 페이지'} ↗</a></span></div>`;
}
async function playCam(i) {
  const c = camState.cams[i], stage = document.getElementById('cam-stage');
  if (!c || !stage) return;
  stopCam();
  $$('.cam-btn').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.cam === i)));
  const cap = `<div class="cam-cap"><b>${esc(c.name)}</b><span class="live">LIVE</span><button type="button" class="btn cam-stop" data-camstop>정지</button></div>`;
  if (c.mode === 'youtube') {
    if (!YT_EMBED.test(String(c.url))) { camFail(stage, c); return; }
    stage.innerHTML = `<iframe src="${esc(c.url)}?autoplay=1&mute=1" referrerpolicy="strict-origin-when-cross-origin" title="${esc(c.name)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>${cap}`;
    return;
  }
  const gen = ++camState.gen; // 카메라를 빨리 바꿀 때 늦게 온 응답 무시
  let src = c.url;
  if (c.mode === 'token') { // 엘리시안: 공식 플레이어와 같은 조건 — 누를 때마다 새 주소, 재생 시작 후 dur 초 뒤 정지
    stage.innerHTML = `<div class="cam-ph">${esc(c.name)} 영상 주소를 받는 중…</div>`;
    try {
      const r = await fetch(c.url, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      if (gen !== camState.gen) return;
      if (!/^https:\/\/webcam\d{1,3}\.elysian\.co\.kr\//.test(String(j.link))) throw new Error('link');
      src = j.link; c.dur = Number.isInteger(j.dur) && j.dur > 0 && j.dur <= 86400 ? j.dur : (c.dur || 15);
    } catch { if (gen === camState.gen) camFail(stage, c); return; }
  }
  stage.innerHTML = `<video muted playsinline controls autoplay aria-label="${esc(c.name)} 실시간 영상"></video>${cap}`;
  const v = stage.querySelector('video');
  v.addEventListener('error', () => camFail(stage, c), { once: true });
  const stopNote = (msg) => { stopCam(); stage.querySelector('.cam-cap .live')?.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: msg })); };
  if (c.mode === 'token') {
    v.addEventListener('playing', () => { if (gen === camState.gen) camState.timer = setTimeout(() => stopNote(`시청 시간(${c.dur}초) 종료 — 다시 누르면 재생`), c.dur * 1000); }, { once: true });
    camState.limited = true;
  } else {
    camState.timer = setTimeout(() => stopNote('자동 정지 — 다시 누르면 재생'), CAM_MAX_MS);
  }
  if (!/^https:\/\//i.test(String(src))) { camFail(stage, c); return; }
  if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = src; return; }
  try {
    const Hls = await loadHlsJs();
    if (!Hls.isSupported()) throw new Error('unsupported');
    if (document.getElementById('cam-stage') !== stage || !stage.contains(v)) return; // 그새 다른 화면으로 이동
    const h = new Hls({ maxBufferLength: 10, liveSyncDurationCount: 2 });
    camState.hls = h;
    h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) camFail(stage, c); });
    h.loadSource(src); h.attachMedia(v);
  } catch { camFail(stage, c); }
}

/* ───────────────────────── router ───────────────────────── */
function parseRoute() {
  const h = location.hash;
  let m;
  if ((m = h.match(/^#\/r\/([\w-]+)(?:\/(\d{8}))?/))) return { view: 'detail', id: m[1], day: m[2] };
  if ((m = h.match(/^#\/forecast(?:\/(week|month))?(?:\/(\w+))?/))) return { view: 'forecast', range: m[1], mode: m[2] };
  return { view: 'overview' };
}
function route() {
  if (!state.data) return;
  stopCam();
  const prevKey = state.view;
  if (prevKey) state.scroll[prevKey] = scrollY;
  const rt = parseRoute();
  const key = rt.view === 'detail' ? `detail:${rt.id}` : rt.view;
  const sameDetail = prevKey === key;
  ['overview', 'forecast', 'detail'].forEach((v) => { $(`#view-${v}`).hidden = v !== rt.view; });
  $$('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === rt.view));
  $$('#resort-bar a').forEach((a) => { const on = rt.view === 'detail' && a.dataset.rid === rt.id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const ra = $('#resort-bar a.on'), bar = $('#resort-bar'); // 가로 스크롤만 — scrollIntoView 는 페이지 세로 스크롤까지 움직임
  if (ra && (ra.offsetLeft < bar.scrollLeft || ra.offsetLeft + ra.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollLeft = ra.offsetLeft - (bar.clientWidth - ra.offsetWidth) / 2;
  closeDrawer(); hideTip();
  if (rt.view === 'overview') renderOverview();
  if (rt.view === 'forecast') {
    if (rt.range && rt.range !== state.mx.range) { state.mx.range = rt.range; state.mx.start = null; }
    if (rt.mode && METRICS[rt.mode]) state.mx.mode = rt.mode;
    renderForecast();
  }
  const keepY = sameDetail ? scrollY : null; // 같은 스키장 안에서 날짜만 바꾸면 스크롤 위치 유지
  if (rt.view === 'detail') renderDetail(rt.id, rt.day);
  const r = rt.view === 'detail' && state.data.resorts.find((x) => x.id === rt.id);
  document.title = r ? `${r.name} · Snow World` : rt.view === 'forecast' ? '날씨 비교 · Snow World' : 'Snow World · 스키장 기상';
  state.view = key;
  if (keepY != null) { scrollTo(0, keepY); return; }
  scrollTo(0, state.scroll[key] ?? 0);
}

/* ───────────────────────── load ───────────────────────── */
async function load() {
  const btn = $('#refresh'); btn.disabled = true;
  try {
    const res = await fetch(`data.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    state.data = data;
    state.today = data.generated_at.slice(0, 10).replace(/-/g, '');
    data.resorts.forEach(indexResort);
    // 오늘 09시 적설(어제 강설 추정용): 09시 이후 관측이면 현재 적설로 근사하지 않고, 이력에 오늘 09시가 있으면 사용
    data.resorts.forEach((r) => { r._todaySd09 = r.sd09_today ?? null; });

    const gen = new Date(data.generated_at);
    const ageMin = (Date.now() - gen.getTime()) / 60000;
    $('#updated').textContent = `갱신 ${data.generated_at.slice(11, 16)}`;
    const mode = $('#mode');
    if (ageMin > 90) { mode.textContent = `갱신 지연 ${Math.round(ageMin / 60)}h`; mode.className = 'badge stale'; }
    else { mode.textContent = data.demo ? 'DEMO' : 'LIVE'; mode.className = `badge ${data.demo ? 'demo' : 'live'}`; }
    const midMissing = (data.warnings || []).some((w) => w.startsWith('중기예보'));
    $('#banner').innerHTML = data.demo
      ? `<div class="banner"><b>예보는 DEMO(가상) 데이터입니다.</b> ${data.demo_reason ? `사유: <code>${esc(data.demo_reason)}</code>` : ''}${data.obs_live ? ' 관측소 실측(적설·과거 기록)은 실제 값입니다.' : ''}</div>`
      : ageMin > 90 ? `<div class="banner">데이터가 ${Math.round(ageMin)}분 전에 마지막으로 갱신되었습니다. 표시 값이 현재와 다를 수 있습니다.</div>`
      : midMissing ? '<div class="banner soft">중기예보(5일 이후) API 승인 대기 중 — 5일차 이후는 "미제공"으로 표시됩니다.</div>' : '';
    const warns = [...(data.errors || []).map((e) => `${e.name}: ${e.error}`), ...(data.warnings || [])];
    $('#errors').hidden = !warns.length;
    $('#errors-body').innerHTML = warns.map((w) => `⚠ ${esc(w)}`).join('<br>');

    const BAR_ORDER = ['yongpyong', 'welli', 'elysian', 'jisan', 'alpensia', 'high1', 'phoenix', 'vivaldi', 'konjiam', 'oakvalley', 'o2', 'muju'];
    const bi = (r) => { const i = BAR_ORDER.indexOf(r.id); return i < 0 ? 99 : i; };
    $('#resort-bar').innerHTML = [...data.resorts].sort((a, b) => bi(a) - bi(b)).map((r) => `<a href="#/r/${r.id}" data-rid="${r.id}" title="${esc(r.name)}">${esc(shortName(r.name))}</a>`).join('');
    route();
  } catch (e) {
    const target = state.data ? $('#banner') : $('#view-overview');
    target.innerHTML = `<div class="state err">데이터를 불러오지 못했습니다 (${esc(e.message)}). 잠시 후 새로고침해 주세요.</div>`;
  } finally {
    btn.disabled = false;
  }
}

/* ───────────────────────── events (위임) ───────────────────────── */
document.addEventListener('click', (e) => {
  const t = e.target;
  const mt = t.closest('[data-maptab]');
  if (mt) {
    const [rid, kind] = mt.dataset.maptab.split(':');
    const r = state.data.resorts.find((x) => x.id === rid);
    $$('[data-maptab]').forEach((b) => b.setAttribute('aria-selected', String(b === mt)));
    const box = $(`[data-offmapbox="${rid}"]`), terr = $(`[data-slmap="${rid}"]`);
    if (kind === 'official') { if (!box.innerHTML) box.innerHTML = officialMapHTML(r); box.hidden = false; terr.hidden = true; }
    else { box.hidden = true; terr.hidden = false; }
    return;
  }
  const om = t.closest('[data-offmap]');
  if (om) { const [rid, i] = om.dataset.offmap.split(':'); const r = state.data.resorts.find((x) => x.id === rid); $(`[data-offmapbox="${rid}"]`).innerHTML = officialMapHTML(r, +i); return; }
  const cam = t.closest('[data-cam]');
  if (cam) { playCam(+cam.dataset.cam); return; }
  if (t.closest('[data-camstop]')) { stopCam(); const st = $('#cam-stage'); if (st) st.innerHTML = '<div class="cam-ph">정지했습니다 — 카메라를 다시 고르면 재생합니다</div>'; $$('.cam-btn').forEach((b) => b.setAttribute('aria-pressed', 'false')); return; }
  const fav = t.closest('[data-fav]');
  if (fav) { e.preventDefault(); e.stopPropagation(); toggleFav(fav.dataset.fav); route(); return; }
  if (t.closest('[data-close]') || t.id === 'scrim') { closeDrawer(); return; }
  const reg = t.closest('[data-region]');
  if (reg) { state.filter.region = reg.dataset.region; refreshFilters(); return; }
  if (t.closest('[data-favonly]')) { state.filter.favOnly = !state.filter.favOnly; refreshFilters(); return; }
  if (t.closest('[data-clearfilter]')) { state.filter = { region: 'all', favOnly: false, q: '' }; const q = $('#ov-q'); if (q) q.value = ''; refreshFilters(); return; }
  if (t.closest('[data-ovmore]')) { state.ovMore = !state.ovMore; LS.set('sw:ovMore', state.ovMore); renderOvList(); return; }
  const wk = t.closest('[data-wkpick]');
  if (wk) { state.mx.range = 'week'; state.mx.start = null; state.mx.selDate = wk.dataset.wkpick; }
  // overview sort / row click
  const sth = t.closest('table.ov th[data-k]');
  if (sth) { const k = sth.dataset.k; const first = ['name', 'tmp', 'feels', 'tmin72', 'status'].includes(k) ? 1 : -1; state.sort = state.sort.k === k ? { k, dir: -state.sort.dir } : { k, dir: first }; renderOvList(); const f = $(`table.ov th[data-k="${k}"]`); if (f) f.focus(); return; }
  const tr = t.closest('table.ov tbody tr[data-id]');
  if (tr && !t.closest('a,button')) { location.hash = `#/r/${tr.dataset.id}`; return; }
  // matrix
  const rg = t.closest('[data-range]');
  if (rg) { state.mx.range = rg.dataset.range; state.mx.start = null; state.mx.scroll = [0, 0]; state.mx._scrolledToday = false; renderForecast(); return; }
  const sh = t.closest('[data-shift]');
  if (sh) { mxDates(); const n = state.mx.range === 'week' ? weekLen() : 35; state.mx.start = addDays(state.mx.start, n * +sh.dataset.shift); state.mx.scroll = [0, state.mx.scroll[1]]; renderForecast(); return; }
  if (t.closest('[data-gotoday]')) { state.mx.start = null; state.mx._scrolledToday = false; renderForecast(); return; }
  const ms = t.closest('[data-mshift]');
  if (ms) { const ym = state.mx.month; const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(4, 6) - 1 + +ms.dataset.mshift, 1)); state.mx.month = dateToYmd(d).slice(0, 6); renderForecast(); return; }
  if (t.closest('[data-mtoday]')) { state.mx.month = null; renderForecast(); return; }
  const cp = t.closest('[data-calpick]');
  if (cp) {
    const id = cp.dataset.calpick;
    if (id === '__default') state.calSel = [...CAL_DEFAULT];
    else state.calSel = state.calSel.includes(id) ? state.calSel.filter((x) => x !== id) : state.data.resorts.map((r) => r.id).filter((x) => x === id || state.calSel.includes(x));
    LS.set('sw:calSel', state.calSel); renderForecast(); return;
  }
  const mcc = t.closest('[data-calopen]');
  if (mcc) { hideTip(); openDrawer(mcc.dataset.r, mcc.dataset.d); return; }
  const mv = t.closest('[data-mview]');
  if (mv) { state.mx.mview = mv.dataset.mview; renderForecast(); return; }
  const sday = t.closest('[data-selday]');
  if (sday) { state.mx.selDate = sday.dataset.selday; renderForecast(); const f = $(`[data-selday="${sday.dataset.selday}"]`); if (f) { f.focus(); f.scrollIntoView({ block: 'nearest', inline: 'center' }); } return; }
  const mo = t.closest('[data-mode]');
  if (mo) { state.mx.mode = mo.dataset.mode; renderForecast(); return; }
  const sd = t.closest('[data-sortdate]');
  if (sd) { const d = sd.dataset.sortdate; if (state.mx.sortDate === d) state.mx.sortDir *= -1; else { state.mx.sortDate = d; state.mx.sortDir = -1; } state.mx.sortName = false; renderForecast(); return; }
  if (t.closest('[data-sortname]')) { state.mx.sortDate = null; state.mx.sortName = true; renderForecast(); return; }
  if (t.closest('[data-clearsort]')) { state.mx.sortDate = null; renderForecast(); return; }
  const cell = t.closest('table.mx td.c');
  if (cell && !cell.classList.contains('k-none')) { hideTip(); openDrawer(cell.dataset.r, cell.dataset.d); return; }
  // detail
  const dayBtn = t.closest('[data-day]');
  if (dayBtn) { const id = parseRoute().id; location.hash = `#/r/${id}/${dayBtn.dataset.day}`; return; }
  const cal = t.closest('[data-cal]');
  if (cal) { openDrawer(parseRoute().id, cal.dataset.cal); }
});
/* 필터 변경: 개요는 목록만 다시 그려 검색창 포커스 유지, 다른 화면은 전체 */
function refreshFilters() {
  if (state.view === 'overview') { $$('#view-overview [data-region]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.region === state.filter.region)); const fo = $('#view-overview [data-favonly]'); if (fo) fo.setAttribute('aria-pressed', state.filter.favOnly); renderOvList(); } else route();
}
document.addEventListener('input', (e) => { if (e.target.id === 'ov-q') { state.filter.q = e.target.value; renderOvList(); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDrawer();
  // div/td 로 만든 조작 요소도 키보드(Enter·Space)로 동작
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.wk-row[data-day], [data-calopen], table.mx td.c[tabindex], .dl-item, table.ov th[data-k]')) { e.preventDefault(); e.target.click(); }
});
const TIP_SEL = 'table.mx td.c, .cr[data-r]';
document.addEventListener('pointerover', (e) => {
  const c = e.target.closest(TIP_SEL);
  if (c) showTip(mxTip(c), e.clientX, e.clientY);
});
document.addEventListener('pointermove', (e) => {
  const c = e.target.closest(TIP_SEL);
  if (c) { const t = tip(); if (t.style.opacity === '1') showTip(t.innerHTML, e.clientX, e.clientY); } else hideTip();
});
$('#refresh').addEventListener('click', load);
window.addEventListener('hashchange', route);
setInterval(load, 10 * 60 * 1000);
load();

/* 테마 버튼: 자동(기기 설정) → 라이트 → 다크 */
(() => {
  const b = document.getElementById('theme'); if (!b || !window.swTheme) return;
  const NEXT = { auto: 'light', light: 'dark', dark: 'auto' };
  const LABEL = { auto: '자동 (기기 설정)', light: '라이트', dark: '다크' };
  const ICON = { auto: '◐', light: '☀', dark: '☾' };
  const sync = () => { const p = window.swTheme.get(); b.textContent = ICON[p]; b.title = `화면 테마: ${LABEL[p]} — 눌러서 바꾸기`; b.setAttribute('aria-label', `화면 테마 ${LABEL[p]}, 눌러서 바꾸기`); };
  b.addEventListener('click', () => { window.swTheme.set(NEXT[window.swTheme.get()]); sync(); });
  sync();
})();

document.addEventListener('visibilitychange', () => { // 시간 제한 카메라(엘리시안)는 탭을 숨기면 공식 플레이어처럼 정지
  if (document.hidden && camState.limited) {
    stopCam();
    document.querySelector('#cam-stage .cam-cap .live')?.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: '정지됨 — 다시 누르면 재생' }));
  }
});
