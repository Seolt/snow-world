/* Snow World — 방문객용 스키장 기상 정보 서비스 (프레임워크 없음).
   data.json 하나만 읽는다: GitHub Pages 에선 30분마다 빌드된 정적 파일, 로컬에선 server.py 가 즉석 생성.

   화면
     #/               Overview      — 전체 스키장 비교 (요약 답변 + 비교 테이블)
     #/forecast       Weather Matrix — 스키장 × 날짜, 7가지 기상 요소, 주간/월간
     #/r/<id>[/<ymd>] Resort Detail — 현재 · 슬로프 · 초단기 · 시간별 · 주간(날짜를 누르면 하루 상세) · 월간 · 셔틀·맛집(near.js)
     #/carpool[/<일정 id>]  카풀 (carpool.js)      #/games/<roulette|ladder|team> 미니게임 (games.js) — 열 때만 불러옴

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
const HOLIDAYS = { '20261225': '성탄절', '20270101': '신정', '20270206': '설 연휴', '20270207': '설날', '20270208': '설 연휴', '20270209': '대체공휴일', '20270301': '삼일절' };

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
  const f = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };  // 분을 먼저 반올림 — '17:60' 이 나오지 않게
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
const inkOn = (hex) => (lum(hex) > 0.225 ? '#102A43' : '#FFFFFF');  // 남색·흰색 중 대비가 높은 쪽 (교차점 ≈0.225)
const bgOf = (c) => (c === ZERO ? 'var(--zero)' : c);  // 0 칸은 테마 따라 (다크에서 흰 칸 방지)
const inkOf = (c) => (c === ZERO ? 'var(--ink)' : inkOn(c));
const tColor = (t) => (isNum(t) ? binOf(TBINS, t).c : 'transparent');

/* 단기예보 연장기간(4~5일째, 3시간 간격)의 풍속·강수·눈은 양이 아니라 기상청 범주 코드 → 숫자 대신 범위로 */
const CODE_TXT = { wsd: { 1: '<4', 2: '4–9', 3: '≥9' }, pcp: { 1: '<3', 2: '3–15', 3: '≥15' }, sno: { 1: '<1', 2: '≥1' } };
const CODE_WORD = {
  wsd: { 1: '약한 바람(4m/s 미만)', 2: '약간 강한 바람(4~9m/s)', 3: '강한 바람(9m/s 이상)' },
  pcp: { 1: '약한 비(시간당 3mm 미만)', 2: '보통 비(시간당 3~15mm)', 3: '강한 비(시간당 15mm 이상)' },
  sno: { 1: '보통 눈(시간당 1cm 미만)', 2: '많은 눈(시간당 1cm 이상)' },
};
/* 합계: '1cm 미만'(lt) 시간은 양을 몰라 범위로 — 미만 n시간만이면 '<n', 확정값 v 가 있으면 'v–(v+n)'.
   '5cm 이상'·'30~50mm'(ge) 시간은 하한값만 더해져 있어 'v+'. (예전엔 미만 몇 시간이든 '<1' 로 보여 과소표시) */
const qty = (v, lt, ge) => (!isNum(v) ? null : ge ? `${amt(v)}+` : lt && v === 0 ? `<${lt}` : lt ? `${amt(v)}–${amt(v + lt)}` : amt(v));
const dq = (d, k) => qty(d[k], d[`${k}Lt`], d[`${k}Ge`]);  // 하루 기록(dayRec)의 snow / pcp
const ltNote = (lt, u, ge) => [lt ? `시간당 1${u} 미만 예보 ${lt}시간은 양을 몰라 범위로 표시` : '', ge ? `${u === 'cm' ? '적설' : '강수'} '이상'·구간 예보 ${ge}시간은 하한값(+)` : ''].filter(Boolean).join(' · ');
/* 한 시간 칸의 양: 정량값 / '미만' / '이상'(하한) / 범주 코드 */
const hourQty = (h, key) => (h[`${key}_c`] ? CODE_TXT[key][h[`${key}_c`]] : h[`${key}_lt`] ? '<1' : isNum(h[key]) ? (h[key] ? `${fmt(h[key])}${h[`${key}_ge`] ? '+' : ''}` : '0') : '—');
/* 3시간 간격 행의 범주값은 시간당 값 — 1시간 행과 섞이는 표에서 '/h' 를 붙임 */
const perH = (h, key) => (h[`${key}_c`] ? `<span title="${esc(CODE_WORD[key][h[`${key}_c`]])}">${hourQty(h, key)}<small>/h</small></span>` : hourQty(h, key));
const BASIS_LABEL = { schedule: '운영 일정 기준', plan: '운영 계획 기준' };
const basisTag = (S) => (S && BASIS_LABEL[S.basis] ? ` · ${BASIS_LABEL[S.basis]}` : '');

/* ───────────────────────── state ───────────────────────── */
const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
const state = {
  data: null, today: null, mapTab: {},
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
/* 지난 날의 기온·강수·바람을 잰 관측소 (예전 형식의 저장된 자료면 ASOS) */
const histStn = (r) => r.hist || r.station || {};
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
      // ASOS 일강수: 기록 없음(-9)은 무강수로 취급 (관측 행 자체가 있을 때만). 가까운 관측소(AWS)는 비가 없으면 0 이 오므로 빈 값은 결측
      const noRec = !isNum(h.rn) && histStn(r).id === r.station?.id, pcp = isNum(h.rn) ? h.rn : noRec ? 0 : null;
      const avg = h.tavg ?? (isNum(h.tmn) && isNum(h.tmx) ? (h.tmn + h.tmx) / 2 : isNum(h.tmx) && h.tmx <= 0.5 ? h.tmx : 9);
      const wet = (snow ?? 0) > 0 ? '눈' : pcp > 0 ? (avg <= 0.5 ? '눈' : '비') : null;  // 추운 날 눈은 우량계에 0.0 으로 남기도 해서 쌓인 눈을 먼저 봄
      d = { date: ymd, kind: 'obs', tmx: h.tmx, tmn: h.tmn, tavg: h.tavg, pcp, pcpNoRec: noRec, snow, pop: null, wmax: h.ws_max, gust: h.ws_ins, sd: h.sd, wf_am: wet, wf_pm: wet };
    }
  } else {
    const w = r._week[ymd];
    if (w && w.src) {
      d = { date: ymd, kind: w.src, tmx: w.tmx ?? null, tmn: w.tmn ?? null, pcp: w.src === 'short' ? w.pcp ?? null : null,
        snow: w.src === 'short' ? w.snow ?? null : null, pop: Math.max(w.pop_am ?? -1, w.pop_pm ?? -1), wmax: w.src === 'short' ? w.wmax ?? null : null,
        wf_am: w.wf_am, wf_pm: w.wf_pm, pop_am: w.pop_am, pop_pm: w.pop_pm, hours: w.hours,
        snowLt: w.snow_lt || 0, pcpLt: w.pcp_lt || 0, snowGe: w.snow_ge || 0, pcpGe: w.pcp_ge || 0, coarse: !!w.coarse, snoC: w.sno_c, pcpC: w.pcp_c, wsdC: w.wsd_c,
        fromH: w.from_h, tmBasis: w.tm_basis };
      if (d.pop < 0) d.pop = null;
    }
  }
  d.today = ymd === state.today;
  r._days[ymd] = d;
  return d;
}
const KIND_LABEL = { obs: '관측', short: '단기예보', mid: '중기예보', none: '미제공' };
const kindBadge = (k) => (k === 'short' || k === 'mid' ? '' : `<span class="kbadge ${k}">${KIND_LABEL[k]}</span>`);
/* 오전·오후 날씨: 오늘 이미 지난 반나절은 '—' 대신 '지난 시간' (서버가 남은 시간이 없으면 비워 둠) */
const halfWf = (d, h) => { const w = d[`wf_${h}`]; return w ? esc(w) : d.today && (h === 'am' || !d.wf_am) ? '<span class="muted">지난 시간</span>' : '—'; };

/* ───────────────────────── 상태 판단 ───────────────────────── */
// '지금'(실황 시각) 이후 칸만. DEMO 처럼 실황 시각이 숫자가 아니면 거르지 않음 ('2026…' > 'DEMO' 는 거짓이라 다 빠졌음)
const futureHours = (r) => { const k = /^\d{12}$/.test(r.bases.ncst || '') ? r.bases.ncst : ''; return r.hourly.filter((h) => h.t > k); };
function windMax24(r) { const w = futureHours(r).filter((x) => !x.coarse).slice(0, 24).map((x) => x.wsd).filter(isNum); return Math.max(r.now.wsd ?? 0, ...w, 0); }
/* ── 기상특보 (기상청 특보현황 · 스키장 특보구역) — 못 받은 상태(미연동·수신 실패·구역 미확인)는 '특보 없음'과 구분 ──
   서버는 원자료(명령·발효시각·예상 시간대)만 주고, 지금 상태는 보는 시각(KST)으로 여기서 계산 — 빌드가 늦거나 화면을 오래 열어 둬도 맞게 */
const KMA_WRN_URL = 'https://www.weather.go.kr/w/special-report/overall.do';
const WRN_RANK = { 중대경보: 0, 경보: 1, 주의보: 2, 예비: 3 };
const kstNow = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace(/\D/g, '');  // YYYYMMDDHHMM
const pwnEnd = (w) => `${w.d}${String(w.e ?? 24).padStart(2, '0')}00`;  // 예상 시간대 끝 ('…2400' 은 다음날 0시보다 앞에 정렬됨)
function wrnSt(it, now = kstNow()) {
  if (it.lvl === '예비') return it.win && now >= pwnEnd(it.win) ? 'past' : 'pre';
  if (it.off) return it.tm_ef && now >= it.tm_ef ? 'lifted' : 'lifting';
  if (it.tm_ef && now < it.tm_ef) return it.cmd === '변경' || it.cmd === '대치' ? 'changing' : 'pending';
  return 'active';
}
const wrnLive = (r) => (r.wrn?.items || []).filter((it) => wrnSt(it) !== 'lifted');
// 특보를 확인하지 못한 스키장 (DEMO 'off' 는 제외)
const wrnUnknown = (r) => { const W = state.data.wrn; return !!W && W.status !== 'off' && (!r.wrn || r.wrn.items == null); };
const wrnName = (it, st = wrnSt(it)) => (it.lvl === '예비' ? `${it.kind} 예비특보` : st === 'changing' ? `${it.kind}특보` : `${it.kind}${it.lvl}`);
const wrnCls = (it, st = wrnSt(it)) => (it.lvl === '예비' ? `pre${st === 'past' ? ' past' : ''}` : it.lvl === '경보' || it.lvl === '중대경보' ? 'crit' : 'warn');
const wrnIcon = (it) => (it.lvl === '예비' ? '◷' : '⚠');
const wrnWin = (w) => `${md(w.d)}(${DOW[dow(w.d)]})${w.name ? ` ${w.name}(${w.s}~${w.e}시)` : ''}`;
const mdhm = (t) => `${md(t)} ${hhmm(t)}`;
function wrnWhen(it, st = wrnSt(it)) {
  if (st === 'pre') return `${it.win ? `${wrnWin(it.win)} ` : ''}특보 발표 예상`;
  if (st === 'past') return `${it.win ? `${wrnWin(it.win)} ` : ''}예상 — 시간대 지남, 기상청 확인`;
  if (st === 'pending') return `${mdhm(it.tm_ef)} 발효 예정`;
  if (st === 'changing') return `발효 중 → ${mdhm(it.tm_ef)}부터 ${it.kind}${it.lvl}로 변경`;
  if (st === 'lifting') return `발효 중 · ${mdhm(it.tm_ef)} 해제 예정`;
  return '발효 중';
}
function wrnChip(it, st = wrnSt(it)) {
  if (st === 'pre') return `${it.kind} 예비특보${it.win ? ` ${md(it.win.d)}` : ''}`;
  if (st === 'past') return `${it.kind} 예비특보 (시간대 지남)`;
  if (st === 'pending') return `${wrnName(it, st)} ${hhmm(it.tm_ef)} 예정`;
  if (st === 'changing') return `${it.kind}특보 → ${it.lvl} ${hhmm(it.tm_ef)}`;
  if (st === 'lifting') return `${wrnName(it, st)} ~${hhmm(it.tm_ef)}`;
  return wrnName(it, st);
}
const wrnFc = (it) => `${mdhm(it.tm_fc)} 발표${it.ed ? ` · 해제 예고 ${it.ed}` : ''}`;
const wrnLink = (t = '기상청 특보 현황 ↗') => `<a href="${KMA_WRN_URL}" target="_blank" rel="noopener">${t}</a>`;
function wrnBoxHTML() {
  const W = state.data.wrn; if (!W || W.status === 'off') return '';
  const at = W.at ? W.at.slice(11, 16) : '';
  if (W.status === 'unauth') return `<div class="wrn-box na"><b>기상특보</b> 미연동 — 기상청 특보 API 승인 전이라 특보·예비특보를 표시하지 못합니다. ${wrnLink()}</div>`;
  if (W.status !== 'ok' && W.status !== 'stale') return `<div class="wrn-box na"><b>기상특보</b> 수신 실패 — 이번 갱신에서 특보 여부를 확인하지 못했습니다. ${wrnLink()}</div>`;
  const note = `<small>${W.status === 'stale' ? `이번 수신 실패 — ${at} 자료` : `${at} 기준`}</small>`;
  // 구역 목록(서버, RESORTS 전체 기준) — 예보 수집에 실패해 목록에서 빠진 스키장의 구역도 포함. 예전 자료엔 없으면 스키장별 정보로
  const zones = W.zones || state.data.resorts.map((r) => ({ zone: r.wrn?.zone, items: r.wrn ? r.wrn.items : null, rs: [[r.id, r.name]] }));
  const shown = new Set(state.data.resorts.map((r) => r.id));
  const rsHTML = (rs) => rs.map(([id, name]) => (shown.has(id) ? `<a href="#/r/${esc(id)}">${esc(shortName(name))}</a>` : esc(shortName(name)))).join('·');
  const groups = new Map(), unknown = [];
  const now = kstNow();
  for (const z of zones) {
    if (z.items == null) { unknown.push(z); continue; }
    for (const it of z.items) {
      const st = wrnSt(it, now); if (st === 'lifted') continue;
      const k = `${wrnName(it, st)}|${wrnWhen(it, st)}|${wrnCls(it, st)}`;
      if (!groups.has(k)) groups.set(k, { it, st, zs: [] });
      groups.get(k).zs.push(z);
    }
  }
  const unk = unknown.length ? `<div class="wrn-unk">확인 불가: ${unknown.map((z) => `${rsHTML(z.rs)}${z.zone ? ` <small>(${esc(z.zone)}${z.why ? ` — ${esc(z.why)}` : ''})</small>` : ` <small>(${esc(z.why || '특보구역 미지정')})</small>`}`).join(', ')}</div>` : '';
  if (!groups.size) return `<div class="wrn-box ${unknown.length ? 'na' : 'none'}"><b>기상특보</b> ${unknown.length ? '확인된 ' : ''}특보·예비특보 없음 ${note}${unk}</div>`;
  const ord = (g) => (g.st === 'past' ? 9 : WRN_RANK[g.it.lvl] ?? 3);
  const list = [...groups.values()].sort((a, b) => ord(a) - ord(b));
  const li = ({ it, st, zs }) => `<li class="${wrnCls(it, st)}"><span class="wrn-n"><span aria-hidden="true">${wrnIcon(it)}</span> ${esc(wrnName(it, st))}</span> <span class="wrn-w">${esc(wrnWhen(it, st))}</span> — ${zs.map((z) => `${rsHTML(z.rs)} <small>(${esc(z.zone)})</small>`).join(', ')}</li>`;
  return `<div class="wrn-box ${wrnCls(list[0].it, list[0].st).split(' ')[0]}"><div class="wrn-h"><b>기상특보</b> ${note} ${wrnLink()}</div><ul>${list.map(li).join('')}</ul>${unk}</div>`;
}
function wrnDetailHTML(r) {
  const W = state.data.wrn, z = r.wrn; if (!W || W.status === 'off') return '';
  if (!z || z.items == null) {
    const why = W.status === 'unauth' ? '미연동 (기상청 특보 API 승인 전)' : W.status === 'ok' || W.status === 'stale' ? `확인 불가 — ${z?.why || '특보구역 미확인'}` : '수신 실패 — 특보 여부 확인 불가';
    return `<div class="wrn-d na">기상특보 ${esc(why)} · ${wrnLink('기상청 ↗')}</div>`;
  }
  const at = W.at ? `${W.at.slice(11, 16)} 기준${W.status === 'stale' ? ' (이번 수신 실패 — 직전 자료)' : ''}` : '';
  const now = kstNow();
  const items = z.items.map((it) => ({ it, st: wrnSt(it, now) })).filter((x) => x.st !== 'lifted');
  if (!items.length) return `<div class="wrn-d none">${esc(z.zone)} 특보구역 · 특보·예비특보 없음 <small>${at}</small></div>`;
  return `<ul class="wrn-d">${items.map(({ it, st }) => `<li class="${wrnCls(it, st)}"><b><span aria-hidden="true">${wrnIcon(it)}</span> ${esc(wrnName(it, st))}</b> ${esc(wrnWhen(it, st))} <small>${esc(z.zone)} · ${esc(wrnFc(it))}</small></li>`).join('')}</ul>
    <div class="wrn-src">기상청 특보현황 ${at} · ${wrnLink('기상청 ↗')}</div>`;
}
function statuses(r, withWrn = true) {
  const out = [];
  if (withWrn) {
    const now = kstNow();
    for (const it of wrnLive(r)) {
      const st = wrnSt(it, now);
      out.push({ cls: `${wrnCls(it, st)} wrn`, icon: wrnIcon(it), label: wrnChip(it, st), rank: st === 'past' ? -1 : -5 + (WRN_RANK[it.lvl] ?? 3), title: `${r.wrn.zone} 특보구역 · ${wrnWhen(it, st)} · ${wrnFc(it)}` });
    }
    // 특보는 받았는데 이 스키장만 확인 못 함(구역 코드 폐지 등) → 표시 (전체 미연동·수신 실패는 상단 상자가 알림)
    const S = state.data.wrn?.status;
    if (wrnUnknown(r) && (S === 'ok' || S === 'stale')) out.push({ cls: 'na', icon: '?', label: '특보 미확인', rank: 8, title: r.wrn?.why || '특보구역 미확인' });
  }
  const w = windMax24(r);
  if (w >= 14) out.push({ cls: 'crit', icon: '⚠', label: '운휴 위험', rank: 0 });
  else if (w >= 10) out.push({ cls: 'warn', icon: '≋', label: '강풍 주의', rank: 1 });
  if (r.stats.snow24 >= 5) out.push({ cls: 'powder', icon: '❄', label: '파우더', rank: 2 });
  // 인공제설 기온은 방문 적합도가 아님 → 중립색 보조 칩 (개요는 '보조 항목 보기'에서만)
  if (isNum(r.now.tw) && r.now.tw <= -2) out.push({ cls: 'minor', icon: '', label: '인공제설 기온', rank: 3, minor: true, title: '습구온도 ≤ −2°C — 인공제설이 가능한 기온 (방문 적합도와는 무관)' });
  else if (isNum(r.now.tmp) && r.now.tmp > 2) out.push({ cls: 'warn', icon: '↑', label: '영상권', rank: 4 });
  return out;
}
const chipsHTML = (r, withWrn = true, withMinor = true) => statuses(r, withWrn).filter((s) => withMinor || !s.minor).map((s) => `<span class="chip ${s.cls}"${s.title ? ` title="${esc(s.title)}"` : ''}>${s.icon ? `<span aria-hidden="true">${s.icon}</span>` : ''}${esc(s.label)}</span>`).join('');
// '지금' 하늘: 자료 생성 시각(정시) 이후 가장 가까운 초단기예보 → 없으면 단기예보 칸. 지난 시각 칸은 안 씀
// (예전엔 hourly[0] — 발표 직후 빌드에선 1~2시간 전 칸이었음). 맞는 칸이 없으면 아이콘 없음
const nowHourKey = () => state.data.generated_at.slice(0, 13).replace(/[-T]/g, '') + '00';
const nowSky = (r) => { const k = nowHourKey(); const ok = (x) => x.t >= k && x.sky != null; return ((r.nowcast?.hours || []).find(ok) || (r.hourly || []).find(ok))?.sky ?? null; };
const nowWf = (r) => (r.now.pty ? PTY[r.now.pty] : SKY[nowSky(r)] || '');
// 실황을 못 받아 예보값으로 대신한 '지금' 기온 표시
const approxBadge = (r) => (r.now.approx ? ` <span class="badge stale" title="초단기실황 수신 실패 — 단기예보${r.now.approx_t ? ` ${esc(r.now.approx_t.slice(8, 10))}시` : ''} 값">예보값</span>` : '');
// 적설: 가장 가까운 적설관측소(snow). 예전 형식의 저장된 자료(오프라인)면 ASOS 값을 그 이름으로
const snowStn = (r) => r.snow || { ...r.station, obs: r.obs && { tm: r.obs.tm, sd: r.obs.sd_tot, stale: r.obs.stale } };
const sdTxt = (v) => (v === 0 ? '0' : fmt(v));
const sdOf = (r) => snowStn(r).obs?.sd ?? null;
/* ── 슬로프 (공식 홈페이지 운영현황) ──
   슬로프 1면 상태: 주간·야간 중 하나라도 OPEN → 개방 / 둘 다 CLOSE(또는 한쪽 CLOSE·한쪽 미제공) → 미개방 / 그 외 미확인 */
const SL_LV = ['초급', '초중급', '중급', '중상급', '상급', '최상급', '익스트림', '파크'];
const slState = (s) => (s.day === 'open' || s.night === 'open' ? 'open'
  : (s.day === 'closed' && s.night !== 'open') || (s.night === 'closed' && s.day == null) ? 'closed' : 'unknown');
const slFailed = (r) => !!r.slopes?.failed;
const slFailText = (r) => `공식 홈페이지 수집 실패${r.slopes.last_ok ? ` — 마지막 성공 ${md(r.slopes.last_ok.slice(0, 10).replace(/-/g, ''))} ${r.slopes.last_ok.slice(11, 16)}` : ''}`;
function slopeSum(r) {
  const S = r.slopes; if (!S || S.failed || !S.slopes?.length) return null;
  const c = { open: 0, closed: 0, unknown: 0, total: S.slopes.length, night: 0, nightKnown: 0 };
  S.slopes.forEach((x) => { c[slState(x)]++; if (x.night === 'open') c.night++; if (x.night != null) c.nightKnown++; });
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
  if (!c && slFailed(r)) return `<span class="slope-mini" title="${esc(slFailText(r))} — 임의의 값을 표시하지 않습니다"><span class="segbar">${'<i></i>'.repeat(6)}</span><span class="unk">수집 실패</span></span>`;
  if (!c) return `<span class="slope-mini" title="${esc(r.slopes_unavailable || '슬로프 정보 미연동')} — 임의의 값을 표시하지 않습니다"><span class="segbar">${'<i></i>'.repeat(6)}</span><span class="unk">미연동</span></span>`;
  if (c.state === 'unknown') return `<span class="slope-mini" title="${r.slopes.outdated ? `홈페이지 기준일 ${esc(r.slopes.board_date)} — 이번 시즌 미갱신` : '상태 미확인'}">${slBar(r)}<span class="unk">${r.slopes.outdated ? '미갱신' : '미확인'}</span></span>`;
  const ph = c.open ? null : opPhase(r);  // 0면일 때만 — 정설·운영시간 밖이라서인지 (평소엔 줄이 길어지지 않게)
  return `<span class="slope-mini" title="${SL_STATE_LABEL[c.state]}${basisTag(r.slopes)}">${slBar(r)}<span class="tnum"><b>${c.open}</b>/${c.total}</span>${c.nightKnown ? `<small class="sl-night" title="야간 개방 ${c.night}면${c.nightKnown < c.total ? ` (야간 정보 없는 슬로프 ${c.total - c.nightKnown}면)` : ''}">야간 ${c.night}</small>` : ''}</span>${ph ? `<span class="rsub sl-phase" title="${esc(ph.tip)}">${esc(ph.text)}</span>` : ''}`;
}

/* 방문 적합도 (예보 기반 단순 점수 — 근거를 같이 표시) */
/* 방문 적합도: 가점(pro)·감점(con)을 나눠 근거로 — 점수를 바꾼 요인은 모두 근거에 나옴 */
/* 주말 추천: 그날(스키 시간)에 걸리는 기상특보 → 감점·주의 이유.
   주의보·경보: 발효 시각부터 해제 시각(해제 명령 또는 '해제 예고' 문구)까지. 해제 시점이 없으면 오늘·내일만 (그 뒤는 알 수 없어 반영 안 함).
   해제가 09시 이전이면 그날은 뺌(스키 전에 해제). 예비특보: 예상 시간대의 날 (18시 이후 시간대면 다음날도).
   감점 [주의보, 경보] — 강풍(리프트 운휴)·호우는 크게, 대설(이동 위험, 눈 자체는 예보 점수에 이미 반영)·한파는 작게. 예비특보는 주의보의 절반 */
const WRN_PEN = { 강풍: [6, 10], 호우: [6, 10], 태풍: [10, 10], 대설: [2, 6], 한파: [2, 4], 황사: [1, 3] };
function edDay(ed, today) {  // '24일 오전(09시~12시)' → [YYYYMMDD, 끝 시]
  const m = /(\d{1,2})일[^(]*\((\d{1,2})시~(\d{1,2})시\)/.exec(ed || ''); if (!m) return null;
  let y = +today.slice(0, 4), mo = +today.slice(4, 6); const day = +m[1];
  if (day < +today.slice(6, 8) - 3) { mo += 1; if (mo > 12) { mo = 1; y += 1; } }  // 월말 → 다음 달 초
  return [`${y}${String(mo).padStart(2, '0')}${String(day).padStart(2, '0')}`, +m[3]];
}
function wrnSpan(it, st, today) {  // → [시작일, 끝일] (YYYYMMDD, 양 끝 포함) | null
  if (st === 'lifted') return null;
  if (it.lvl === '예비') return it.win ? [it.win.d, (it.win.s ?? 0) >= 18 ? addDays(it.win.d, 1) : it.win.d] : null;
  const from = st === 'pending' && it.tm_ef ? it.tm_ef.slice(0, 8) : today;
  let to = addDays(today, 1);
  if (st === 'lifting' && it.tm_ef) to = +it.tm_ef.slice(8, 10) <= 9 ? addDays(it.tm_ef.slice(0, 8), -1) : it.tm_ef.slice(0, 8);
  else { const e = edDay(it.ed, today); if (e) { const t = e[1] <= 9 ? addDays(e[0], -1) : e[0]; if (t >= today) to = t; } }
  if (to < from) return st === 'lifting' ? null : [from, from];
  return [from, to];
}
function wrnOnDay(r, ymd) {
  const now = kstNow(), today = now.slice(0, 8); let pen = 0; const con = [];
  for (const it of r.wrn?.items || []) {
    const sp = wrnSpan(it, wrnSt(it, now), today), p = WRN_PEN[it.kind];
    if (!sp || !p || ymd < sp[0] || ymd > sp[1]) continue;
    const pre = it.lvl === '예비';
    pen += pre ? Math.ceil(p[0] / 2) : it.lvl === '주의보' ? p[0] : p[1];
    con.push(pre ? `${it.kind} 예비특보` : `${it.kind}${it.lvl}`);
  }
  return { pen, con };
}
function dayScore(r, d) {
  if (d.kind !== 'short' && d.kind !== 'mid') return null;
  let s = 0; const pro = [], con = [];
  const k = [wxKind(d.wf_am), wxKind(d.wf_pm)];
  const wet = k.includes('rain') || k.includes('sleet');
  if (d.kind === 'short' && (d.snow ?? 0) > 0) { s += Math.min(10, d.snow * 2); pro.push(`신적설 ${dq(d, 'snow')}cm`); }
  else if (k.includes('snow')) { s += 3; pro.push(d.snoC === 2 ? '많은 눈 예보' : '눈 예보'); }
  if (wet) { s -= 6; con.push(k.includes('sleet') ? '비/눈' : '비 예보'); }
  if (isNum(d.wmax) && d.wmax >= 14) { s -= 6; con.push(`강풍 ${fmt(d.wmax, 0)}m/s`); }
  else if (isNum(d.wmax) && d.wmax >= 10) { s -= 3; con.push(`바람 ${fmt(d.wmax, 0)}m/s`); }
  else if (!isNum(d.wmax) && d.wsdC === 3) { s -= 3; con.push('강한 바람(9m/s 이상)'); }  // 연장기간: 범주만 있음
  if (isNum(d.tmx) && d.tmx > 5) { s -= 3; con.push(`낮 ${signed(d.tmx, 0)}°`); }
  if (isNum(d.tmn) && d.tmn < -15) { s -= 2; con.push(`혹한 ${signed(d.tmn, 0)}°`); }
  if (isNum(d.pop) && d.pop <= 20 && !k.includes('snow') && !wet) {
    s += 1;
    pro.push(k.every((x) => x === 'sun') ? '맑음' : k.every((x) => x === 'sun' || x === 'partly') ? '구름 조금' : `강수확률 ${d.pop}%`);
  }
  // 관측소 적설은 스키장 가까운 관측소(15km 이내)일 때만 — 먼 저지대 관측소 값으로 점수를 주지 않음
  const sd = sdOf(r);
  if (isNum(sd) && sd >= 20 && (snowStn(r).dist_km ?? 99) <= 15) { s += 2; pro.push(`${snowStn(r).name} 관측소 적설 ${fmt(sd, 0)}cm`); }
  const w = wrnOnDay(r, d.date);  // 기상특보 — 이유 맨 앞에
  if (w.pen) { s -= w.pen; con.unshift(...w.con); }
  return { s, pro, con, wp: w.pen };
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

/* 무주 날짜별 공식 운영 계획(slopes.plan) — 예측이 아니라 리조트가 공개한 예정 계획. 내일 이후 날짜만, 받은 날짜만 */
const PLAN_SLOT = ['새벽', '오전', '오후', '야간', '자정'];
function planOf(r, ymd) {
  const p = ymd > state.today ? r.slopes?.plan?.[ymd] : null;
  if (!p || !Array.isArray(p.open) || !isNum(p.n)) return null;
  const by = new Map();
  p.open.forEach(([nm, sl]) => { if (!by.has(sl)) by.set(sl, []); by.get(sl).push(nm); });
  const g = [...by].map(([sl, ns]) => `${ns.join('·')}(${[...String(sl)].map((c, i) => (c === '1' ? PLAN_SLOT[i] : '')).filter(Boolean).join('·')})`).join(', ');
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(p.at || '') ? `${md(p.at.slice(0, 10).replace(/-/g, ''))} ${p.at.slice(11, 16)} 확인` : '';
  return { n: p.open.length, total: p.n, at,
    text: `공식 운영 계획: ${p.open.length ? `${p.open.length}/${p.n}면 — ${g}` : `계획표에 운영 표시 없음 (${p.n}면)`}${at ? ` · ${at}` : ''}` };
}
/* 다시 그린 뒤 같은 조작 요소로 포커스 복귀 — 태그 + data-*·id·href 로 찾고, 같은 요소가 여럿이면 보이는 것 중 순서 */
const shown = (el) => el.getClientRects().length > 0;
function focusKey(el) {
  if (!el?.isConnected || !el.closest?.('main, header, #drawer')) return null;
  const part = (x) => x.tagName.toLowerCase() + [...x.attributes].filter((a) => a.name.startsWith('data-') || a.name === 'id' || (a.name === 'href' && x.tagName === 'A')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  let sel = part(el);
  if (sel === el.tagName.toLowerCase() && el.parentElement) sel = `${part(el.parentElement)} > ${sel}`;  // 표 칸 안 버튼 → 칸 기준
  return { sel, i: Math.max(0, $$(sel).filter(shown).indexOf(el)) };
}
function refocus(k, scroll = false) {
  if (!k) return false;
  const m = $$(k.sel).filter(shown), el = m[Math.min(k.i, m.length - 1)];
  if (!el) return false;
  if (/^H[1-6]$/.test(el.tagName) && !el.hasAttribute('tabindex')) el.tabIndex = -1;  // focusHead·섹션 이동으로 포커스했던 제목이 다시 그려짐
  el.focus({ preventScroll: !scroll });
  return document.activeElement === el;
}
/* 새 화면 제목으로 포커스 (스크린리더가 화면 이동을 알 수 있게) */
function focusHead(view, scroll = false) {
  const h = $(`#view-${view} h1`) || $('#main');
  if (h !== $('#main')) h.tabIndex = -1;
  h.focus({ preventScroll: !scroll });
}
/* 대화상자가 열린 동안 뒤쪽(헤더·본문·바닥글) 조작·낭독 막기 */
const setInert = (on, keep = []) => { for (const el of document.body.children) if (!['drawer', 'scrim', 'tip', ...keep].includes(el.id) && el.tagName !== 'SCRIPT') el.inert = on; };

function openDrawer(rid, ymd, opt = {}) {
  const r = state.data.resorts.find((x) => x.id === rid);
  if (!r) { closeDrawer(); return; }  // 새 자료에 없는 스키장
  const d = dayRec(r, ymd);
  const sun = sunTimes(r.lat, r.lon, ymd);
  const hs = r.hourly.filter((h) => h.t.startsWith(ymd));
  const kv = (k, v, u = '') => `<div><div class="k">${k}</div><div class="v ${isNum(v) || (typeof v === 'string' && v) ? '' : 'na'}">${isNum(v) || (typeof v === 'string' && v) ? `${v}<small>${u}</small>` : '미제공'}</div></div>`;
  let body = '';
  if (d.kind === 'none') {
    body = `<div class="empty-state"><b>이 날짜의 예보가 제공되지 않습니다.</b><br>단기예보는 약 5일, 중기예보는 10일까지 제공됩니다. ${ymd < state.today ? '이 날은 관측 기록이 없습니다.' : '장기 전망은 확정적인 일별 예보가 아니므로 표시하지 않습니다.'}</div>`;
  } else {
    const pf = todayFrom(d), pu = pf != null ? ` · ${pf}시~` : '';  // 오늘: 남은 시간 예보만 합친 값
    body = `<div class="kv">
      ${kv('최저', isNum(d.tmn) ? signed(d.tmn, d.kind === 'obs' ? 1 : 0) : null, '°C')}
      ${kv('최고', isNum(d.tmx) ? signed(d.tmx, d.kind === 'obs' ? 1 : 0) : null, '°C')}
      ${kv(d.kind === 'obs' ? '강수량' : '강수량(예상)', isNum(d.pcp) ? dq(d, 'pcp') : d.pcpC ? CODE_TXT.pcp[d.pcpC] : null, (!isNum(d.pcp) && d.pcpC ? 'mm/h' : 'mm') + pu)}
      ${kv(d.kind === 'obs' ? '적설 증가(추정)' : '신적설(예상)', isNum(d.snow) ? dq(d, 'snow') : d.snoC ? CODE_TXT.sno[d.snoC] : null, (!isNum(d.snow) && d.snoC ? 'cm/h' : 'cm') + pu)}
      ${d.kind === 'obs' ? kv('최대 / 순간풍속', isNum(d.wmax) || isNum(d.gust) ? `${fmt(d.wmax)} / ${fmt(d.gust)}` : null, 'm/s')
    : kv('최대풍속(예상)', isNum(d.wmax) ? fmt(d.wmax) : d.wsdC ? CODE_TXT.wsd[d.wsdC] : null, `m/s${pu}`)}
      ${kv(d.kind === 'obs' ? '09시 적설' : '강수확률', d.kind === 'obs' ? (isNum(d.sd) ? sdTxt(d.sd) : null) : (isNum(d.pop) ? fmt(d.pop, 0) : null), d.kind === 'obs' ? 'cm' : '%')}
    </div>`;
    if (d.kind !== 'obs') body += `<div class="dd-halves"><div>${wxIcon(d.wf_am, '오전')}<span>오전 ${halfWf(d, 'am')}${isNum(d.pop_am) ? ` · ${d.pop_am}%` : ''}</span></div><div>${wxIcon(d.wf_pm, '오후')}<span>오후 ${halfWf(d, 'pm')}${isNum(d.pop_pm) ? ` · ${d.pop_pm}%` : ''}</span></div></div>`;
    if (d.kind === 'obs') body += `<p class="note-line">${esc(histStn(r).name)} 관측소(약 ${histStn(r).dist_km}km) 실측${snowStn(r).id !== histStn(r).id ? ` · 적설은 ${esc(snowStn(r).name)} 관측소(약 ${snowStn(r).dist_km}km)` : ''}${d.pcpNoRec ? ' · 강수 기록 없음(0mm로 표시)' : ''}</p>`;
    if (hs.length) {
      body += `<table class="mini-hourly"><thead><tr><th>시각</th><th></th><th class="num">기온</th><th class="num">체감</th><th class="num">강수%</th><th class="num">강수mm</th><th class="num">눈cm</th><th class="num">풍속m/s</th></tr></thead><tbody>
        ${hs.map((h) => `<tr class="${h.coarse ? 'c3' : ''}"><td class="tnum">${hhmm(h.t)}</td><td>${wxIcon(hourWf(h))}</td><td class="num tnum">${signed(h.tmp, 0)}</td><td class="num tnum">${h.coarse ? '—' : signed(feels(h.tmp, h.wsd), 0)}</td><td class="num tnum">${h.pop ?? '—'}</td><td class="num tnum">${perH(h, 'pcp')}</td><td class="num tnum">${perH(h, 'sno')}</td><td class="num tnum">${h.wsd_c ? CODE_TXT.wsd[h.wsd_c] : fmt(h.wsd)}</td></tr>`).join('')}
      </tbody></table>`;
    }
  }
  const dr = $('#drawer'), top = dr.scrollTop;
  if (dr.hidden) { state.drawerRet = focusKey(opt.from || document.activeElement); setInert(true); }
  $('#drawer').innerHTML = `
    <div class="dr-h"><div><div class="eyebrow">${esc(r.region)}${kindBadge(d.kind) ? ` · ${kindBadge(d.kind)}` : ''}</div><h3 id="dr-title">${esc(r.name)}</h3><div class="muted" style="font-size:.8rem">${dayLabel(ymd)}${HOLIDAYS[ymd] ? ` · ${HOLIDAYS[ymd]}` : ''}${d.today ? ' · 오늘' : ''} · 일출 ${sun.rise} · 일몰 ${sun.set}</div></div>
      <button class="icon-btn close" type="button" aria-label="닫기" data-close>×</button></div>
    ${body}
    ${((t) => (t ? `<p class="note-line">${t}</p>` : ''))((() => { const c = slopeSum(r); if (ymd !== state.today) { const p = planOf(r, ymd); return p ? `슬로프 ${esc(p.text)}` : ''; } return c && c.state !== 'unknown' ? `오늘 슬로프: ${c.open}/${c.total}면 개방${basisTag(r.slopes)}` : slFailed(r) ? `오늘 슬로프: ${esc(slFailText(r))}` : '오늘 슬로프: 정보 미확인'; })())}
    <div class="ov-links"><a class="btn" href="#/r/${r.id}/${ymd}">스키장 상세 보기 →</a></div>`;
  $('#drawer').hidden = false; $('#scrim').hidden = false;
  state.drawer = { rid, ymd };
  if (opt.refresh) dr.scrollTop = top;  // 자동 갱신: 새 값으로 다시 그리고 읽던 위치·포커스 유지
  else $('#drawer').focus();
}
/* 닫기: 연 요소로 포커스 복귀(다시 그려졌으면 같은 열쇠로 찾음). 화면 이동 때는 restore=false → 열쇠만 돌려줌 */
function closeDrawer(restore = true) {
  if ($('#drawer').hidden) return null;
  $('#drawer').hidden = true; $('#scrim').hidden = true;
  setInert(false);
  const k = state.drawerRet; state.drawer = null; state.drawerRet = null;
  if (restore) refocus(k, true);
  return k;
}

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
const obsSdText = (r) => (isNum(sdOf(r)) ? { v: sdTxt(sdOf(r)), u: 'cm' } : { na: snowStn(r).obs ? '기록 없음' : '미확인', why: snowStn(r).obs ? `${snowStn(r).name} 관측소에 적설 기록이 없음` : '적설 관측 자료를 받지 못함' });
// 72시간 예상 적설. 낮(02~14시 발표)엔 72시간 끝부분이 3시간 간격 범주 예보라 그 구간 눈은 양 대신 범주(snow72_c)
function snow72Text(r) {
  const S = r.stats;
  const c = S.snow72_c, f = S.coarse72_from;
  const from = f ? `${+f.slice(4, 6)}/${+f.slice(6, 8)} ${f.slice(8, 10)}시부터` : '';
  if (!isNum(S.snow72)) return f ? { na: '확인 불가', why: `${from} 3시간 간격 예보에 알 수 없는 눈 값이 있음` } : { na: '예보 없음' };
  const why = [ltNote(S.snow72_lt, 'cm', S.snow72_ge), c ? `${c && (S.snow72 > 0 || S.snow72_lt) ? '+α = ' : ''}${from}는 3시간 간격 범주 예보: ${CODE_WORD.sno[c]}` : ''].filter(Boolean).join(' · ');
  // 1시간 칸 합계(또는 '미만' 범위)는 그대로 두고, 끝부분 범주 구간은 '+α' (범주가 1시간 칸 '미만' 시간 수를 가리지 않게)
  if (c) return S.snow72 > 0 || S.snow72_lt ? { v: qty(S.snow72, S.snow72_lt, S.snow72_ge), u: 'cm+α', why } : { v: CODE_TXT.sno[c], u: 'cm/h', why };
  return { v: qty(S.snow72, S.snow72_lt, S.snow72_ge), u: 'cm', zero: S.snow72 === 0 && !S.snow72_lt, why };
}
// 인공제설 기온 시간: 향후 72시간 중 1시간 간격 예보 칸에서 습구온도 ≤ −2°C 인 시간 수 / 그 칸 수 (3시간 간격 구간은 세지 않음)
const smText = (r) => { const S = r.stats || {}; return isNum(S.snowmaking_hours) && S.hours > 0
  ? { v: `${S.snowmaking_hours}`, u: `/${S.hours}시간`, why: `향후 72시간 중 1시간 간격 예보 ${S.hours}시간 가운데 인공제설 기온(습구온도 ≤ −2°C)인 시간 (기상청 기온·습도로 계산, 3시간 간격 구간 제외)` }
  : { na: '예보 없음', why: '시간별 예보가 없어 계산하지 못함' }; };
function slopeText(r) {
  const c = slopeSum(r);
  if (!c && slFailed(r)) return { na: '수집 실패', why: slFailText(r) };
  if (!c) return { na: '미연동', why: r.slopes_unavailable || '공식 홈페이지 미연동' };
  if (c.state === 'unknown') return { na: r.slopes.outdated ? '미갱신' : '미확인', why: r.slopes.outdated ? `홈페이지 기준일 ${r.slopes.board_date}` : '상태 미확인' };
  const ph = c.open ? null : opPhase(r);
  const sub = [c.nightKnown ? `야간 ${c.night}면` : '', ph?.text].filter(Boolean).join(' · ');  // 야간 값이 있는 곳만 (없는 걸 0 으로 보이지 않게)
  return { v: `${c.open}/${c.total}`, u: '면 개방', ...(sub ? { sub, subTip: ph?.tip } : {}) };
}

// 토·일 이유 합치기: '혹한 −16°'·'혹한 −17°'처럼 같은 종류는 더 심한 쪽 하나만 남김
function mergeCon(list) {
  const num = (w) => { const m = w.replace(/−/g, '-').match(/-?\d+(\.\d+)?/); return m ? Math.abs(+m[0]) : 0; };
  const by = new Map();
  for (const w of list) { const k = /특보|주의보|경보/.test(w) ? w : w.split(' ')[0]; if (!by.has(k) || num(w) > num(by.get(k))) by.set(k, w); }
  return [...by.values()];
}

/* 개요 '오늘' 카드: 새 점수 없이 이미 있는 값만 — 오늘 슬로프 개방 수(공식 홈페이지) 많은 순 + 그 스키장의 강풍·비·특보.
   슬로프를 확인 못 한 곳은 0 으로 세지 않고 따로 셈. '없음'은 바람·날씨 값을 실제로 받은 경우에만 */
function todayCardHTML(all) {
  const known = all.filter((r) => { const c = slopeSum(r); return c && c.state !== 'unknown'; });
  const unk = all.length - known.length;
  const open = known.filter((r) => slopeSum(r).open > 0)
    .sort((a, b) => { const x = slopeSum(a), y = slopeSum(b); return y.open - x.open || y.open / y.total - x.open / x.total; });
  const top = open.slice(0, 3);
  const now = kstNow();
  const wxFlags = (r) => {
    const f = [], w = windMax24(r);
    if (w >= 14) f.push('운휴 위험'); else if (w >= 10) f.push('강풍 주의');
    const d = dayRec(r, state.today), k = [wxKind(d.wf_am), wxKind(d.wf_pm)];
    if (k.includes('sleet')) f.push('비/눈 예보'); else if (k.includes('rain')) f.push('비 예보');
    // 특보: 오늘 걸리는 것만 (주말 추천과 같은 기간 규칙), 표시는 개요 칩과 같은 문구
    for (const it of wrnLive(r)) { const st = wrnSt(it, now), sp = wrnSpan(it, st, now.slice(0, 8)); if (sp && now.slice(0, 8) >= sp[0] && now.slice(0, 8) <= sp[1]) f.push(wrnChip(it, st)); }
    return f;
  };
  const windKnown = (r) => isNum(r.now.wsd) || futureHours(r).slice(0, 24).some((x) => !x.coarse && isNum(x.wsd));
  const wxKnown = (r) => { const d = dayRec(r, state.today); return d.kind === 'short' && !!(d.wf_am || d.wf_pm); };
  const nm = (r) => esc(shortName(r.name));
  const flagged = top.map((r) => ({ r, f: wxFlags(r) })).filter((x) => x.f.length);
  const quiet = top.length && !flagged.length && top.every((r) => windKnown(r) && wxKnown(r));
  // 자료 주의: 특보 미확인 · 이전 자료(수집 실패 대체) · 운영 일정/계획 기준
  const notes = top.flatMap((r) => [wrnUnknown(r) ? `${nm(r)} 특보 미확인` : '',
    r.slopes.stale && r.slopes.fetched_at ? `${nm(r)} 슬로프 ${esc(r.slopes.fetched_at.slice(11, 16))} 자료` : BASIS_LABEL[r.slopes.basis] ? `${nm(r)} ${BASIS_LABEL[r.slopes.basis]}` : '']).filter(Boolean);
  const base = known.length ? `슬로프 연 곳 ${open.length}/${known.length}곳${unk ? ` · 확인 못 한 ${unk}곳 제외` : ''}` : `${all.length}곳 모두 공식 홈페이지 슬로프 현황을 확인하지 못함`;
  const q = `<div class="q">오늘 슬로프 많이 연 곳 · ${md(state.today)}(${DOW[dow(state.today)]})</div>`;
  if (!top.length) {
    return `<div>${q}<div class="a">${known.length ? '오늘 슬로프 연 곳 없음' : '슬로프 현황 확인 불가'}</div><div class="why">${base}</div></div>`;
  }
  const why = [flagged.map((x) => `<span class="flag">${nm(x.r)} ${x.f.map(esc).join('·')}</span>`).join(' · ') || (quiet ? `${top.length > 1 ? `${top.length}곳 모두 ` : ''}강풍·비 예보 없음` : ''), ...notes, base].filter(Boolean).join(' · ');
  return `<a href="#/r/${top[0].id}">${q}<div class="a">${top.map((r) => { const c = slopeSum(r); return `${nm(r)} ${c.open}/${c.total}`; }).join(' · ')}</div>
    <div class="why all">${why}</div><div class="go">${nm(top[0])} 상세 →</div></a>`;  // all: 폰 3줄 자르기 없음 — 뒤쪽 자료 주의(이전 자료·특보 미확인·출처)가 가려지지 않게
}

function answersHTML() {
  const all = state.data.resorts;
  // 1) 주말 예보
  let sat = state.today; while (dow(sat) !== 6 && dow(sat) !== 0) sat = addDays(sat, 1);
  const wkDays = dow(sat) === 6 ? [sat, addDays(sat, 1)] : [sat];
  // 후보: 오늘 슬로프를 하나라도 연 곳 (미개장·휴장·상태 미확인 스키장은 날씨가 좋아도 추천하지 않음)
  const cands = all.filter((r) => (slopeSum(r)?.open ?? 0) > 0);
  const scored = [];
  let wrnHit = 0;
  for (const r of cands) {
    let tot = 0, n = 0; const pro = new Set(), con = new Set();
    for (const ymd of wkDays) { const sc = dayScore(r, dayRec(r, ymd)); if (sc) { tot += sc.s; n++; if (sc.wp) wrnHit++; sc.pro.forEach((w) => pro.add(w)); sc.con.forEach((w) => con.add(w)); } }
    if (n) scored.push({ r, v: tot / n, pro: [...pro], con: mergeCon([...con]) });
  }
  scored.sort((a, b) => b.v - a.v);
  const best = scored[0];
  const tied = best ? scored.filter((x) => Math.abs(x.v - best.v) < 1e-9) : [];
  const wkLabel = wkDays.map((d) => `${md(d)}(${DOW[dow(d)]})`).join('–');
  state.mx.selDate = state.mx.selDate || null;
  // 공동 추천이면 모두에게 해당하는 이유만 보여 줌 (1위 한 곳의 관측소 적설 등을 전체 이유처럼 보이지 않게)
  const common = (key) => tied[0][key].filter((w) => tied.every((x) => x[key].includes(w)));
  const whyOf = (b) => {
    const pro = tied.length > 1 ? common('pro') : b.pro, con = tied.length > 1 ? common('con') : b.con;
    return [pro.slice(0, 2).map(esc).join(' · '), con.length ? `주의 ${con.slice(0, 2).map(esc).join(' · ')}` : ''].filter(Boolean).join(' / ') || (tied.length > 1 ? `점수 같은 ${tied.length}곳` : '특이 기상 없음');
  };
  const names = tied.slice(0, 3).map((x) => esc(shortName(x.r.name))).join('·') + (tied.length > 3 ? ` 외 ${tied.length - 3}곳` : '');
  // 특보: 반영했으면 표시, 확인 못 한 후보가 있으면 '미확인' (반영 안 된 걸 '특보 없음'처럼 보이지 않게)
  const wrnUnk = cands.filter(wrnUnknown).length;
  const wrnNote = wrnUnk ? ` · 기상특보 ${wrnUnk === cands.length ? '' : `${wrnUnk}곳 `}미확인(반영 못 함)` : wrnHit ? ' · 기상특보 반영' : '';
  const ans = !cands.length ? '주말 추천 없음'
    : !best ? '주말 예보 범위 밖'
    : best.v <= 0 ? '뚜렷한 추천 없음'
    : tied.length > 1 ? `${names} 공동 추천` : `${esc(best.r.name)} 추천`;
  const why = !cands.length ? '오늘 슬로프를 연 스키장이 없습니다(공식 홈페이지 기준).'
    : !best ? '단기·중기 예보가 주말까지 닿지 않았습니다.'
    : `${whyOf(best)}${wrnNote}`;
  const a1 = `<a href="#/forecast/week/summary" data-wkpick="${wkDays[0]}"><div class="q">주말 예보 보기 · ${wkLabel}</div>
    <div class="a">${ans}</div>
    <div class="why"${cands.length ? ` title="오늘 슬로프 운영 중인 ${cands.length}곳 기준"` : ''}>${why}</div><div class="go">주말 날씨 비교 →</div></a>`;
  // 2) 72시간 눈 예보
  const s72 = (r) => { const t = snow72Text(r); return `${t.v}${t.u}`; };
  const snowy = all.filter((r) => isNum(r.stats.snow72) && (r.stats.snow72 > 0 || r.stats.snow72_lt || r.stats.snow72_c))
    .sort((a, b) => b.stats.snow72 - a.stats.snow72 || (b.stats.snow72_c || 0) - (a.stats.snow72_c || 0) || (b.stats.snow72_lt || 0) - (a.stats.snow72_lt || 0));
  const a2 = snowy.length
    ? `<a href="#/r/${snowy[0].id}"><div class="q">향후 72시간 눈 예보</div><div class="a">${snowy.length}곳 <small>최대 ${esc(shortName(snowy[0].name))} ${esc(s72(snowy[0]))}</small></div>
      <div class="why">${snowy.slice(0, 4).map((r) => `${esc(shortName(r.name))} ${esc(s72(r))}`).join(' · ')}${snowy.some((r) => r.stats.snow72_lt || r.stats.snow72_ge || r.stats.snow72_c) ? ' · 범위·+α·cm/h = 기상청 구간·범주 예보' : ''}</div><div class="go">${esc(shortName(snowy[0].name))} 상세 →</div></a>`
    : '';
  // 눈 예보가 없으면 카드 대신 한 줄 (값을 확인 못 한 스키장은 따로 셈)
  const snowUnk = all.filter((r) => !isNum(r.stats.snow72)).length;
  const snowLine = `<div class="answer-line">❄ ${snowUnk === all.length ? '향후 72시간 눈 예보 확인 불가' : `향후 72시간 신적설 예보 없음${snowUnk ? ` · ${snowUnk}곳 확인 불가` : ''}`}</div>`;
  return `<div class="card answers two${a2 ? ' three' : ''}"><div class="answer">${todayCardHTML(all)}</div><div class="answer">${a1}</div>${a2 ? `<div class="answer">${a2}</div>` : snowLine}</div>`;
}

const OV_SORT = {
  name: (r) => r.name, tmp: (r) => r.now.tmp, feels: (r) => feels(r.now.tmp, r.now.wsd), wsd: (r) => r.now.wsd,
  sd: (r) => sdOf(r), snow72: (r) => (isNum(r.stats.snow72) ? r.stats.snow72 * 1e4 + (r.stats.snow72_c || 0) * 100 + (r.stats.snow72_lt || 0) : null), tmin72: (r) => r.stats.tmin72,
  slope: (r) => { const c = slopeSum(r); return c && c.state !== 'unknown' ? c.open + (c.nightKnown ? c.night / 1000 : 0) : null; },  // 같은 개방 수면 야간 많은 순
  smh: (r) => (smText(r).na ? null : r.stats.snowmaking_hours),
  status: (r) => Math.min(9, ...statuses(r).filter((s) => state.ovMore || !s.minor).map((s) => s.rank)),
};
const valHTML = (x, big) => (x.na ? `<span class="unk" title="${esc(x.why || '')}">${x.na}</span>` : `<span class="${big ? 'big' : ''} ${x.u?.startsWith('cm') && !x.zero && x.v !== '0' ? 'snowv' : ''}"${x.why ? ` title="${esc(x.why)}"` : ''}>${esc(x.v)}</span>${x.u}`);
function cardHTML(r) {
  const fav = state.favs.has(r.id);
  const sd = obsSdText(r), s72 = snow72Text(r), sl = slopeText(r);
  // 값이 없으면 이유를 작은 줄로 화면에 (툴팁은 터치로 못 봄)
  const kv = (k, x, sub = '') => `<div><div class="k">${k}</div><div class="v ${x.na ? 'na' : ''}" ${x.why ? `title="${esc(x.why)}"` : ''}>${x.na ? x.na : `<span class="${x.u?.startsWith('cm') && !x.zero ? 'snowv' : ''}">${esc(x.v)}</span><small>${x.u}</small>`}</div>${x.sub ? `<div class="rc-sub" title="${esc(x.subTip || '')}">${esc(x.sub)}</div>` : ''}${sub || (x.na && x.why) ? `<div class="na-why">${sub || esc(x.why)}</div>` : ''}</div>`;
  const chips = chipsHTML(r, true, state.ovMore);
  return `<li class="rc ${fav ? 'fav' : ''}">
    <div class="rc-h"><a class="rname" href="#/r/${r.id}">${esc(r.name)}<small>${esc(r.region)}${r.stale_at ? ` · <span class="stale">이전 자료 ${r.stale_at.slice(11, 16)}</span>` : ''}</small></a>
      <button class="icon-btn fav ${fav ? 'on' : ''}" type="button" data-fav="${r.id}" aria-label="${esc(r.name)} 즐겨찾기${fav ? ' 해제' : ''}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button></div>
    <div class="rc-now">${wxIcon(nowWf(r)) || ''}<span class="t">${signed(r.now.tmp)}°</span>${approxBadge(r)}<span>${esc(nowWf(r) || '')}${isNum(r.now.wsd) ? ` · 바람 ${fmt(r.now.wsd)}m/s` : ''}</span></div>
    <div class="rc-grid">${kv('슬로프', sl)}${kv('관측소 적설', sd, `${esc(snowStn(r).name)} 관측소`)}${kv('72시간 예상 적설', s72)}</div>
    ${chips ? `<div class="chips">${chips}</div>` : ''}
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
      <td class="num"><span class="big">${signed(r.now.tmp)}°</span>${approxBadge(r)}</td>
      <td class="num tnum xcol">${signed(fl, 0)}°</td>
      <td class="num tnum">${fmt(r.now.wsd)}<span class="rsub">${dirName(r.now.vec)}</span></td>
      <td>${slopeMini(r)}</td>
      <td class="num tnum">${valHTML(obsSdText(r), true)}<span class="rsub">${esc(snowStn(r).name)} 관측소</span></td>
      <td class="num tnum">${valHTML(snow72Text(r), true)}</td>
      <td class="num tnum xcol">${isNum(r.stats.tmin72) ? `${signed(r.stats.tmin72)}°` : '<span class="unk">예보 없음</span>'}</td>
      <td class="num tnum xcol">${valHTML(smText(r))}</td>
      <td><div class="chips">${chipsHTML(r, true, more) || (wrnUnknown(r) ? '<span class="chip na">특보 미확인</span>' : '<span class="chip">특이사항 없음</span>')}</div></td>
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
        <thead><tr><th aria-label="즐겨찾기"></th>${th('name', '스키장')}<th>날씨</th>${th('tmp', '기온', 'num')}${th('feels', '체감', 'num xcol')}${th('wsd', '풍속 m/s', 'num')}${th('slope', '슬로프 개방')}${th('sd', '관측소 적설', 'num')}${th('snow72', '72시간 예상 적설', 'num')}${th('tmin72', '72시간 최저', 'num xcol')}${th('smh', '72시간 인공제설 기온', 'num xcol')}${th('status', '기상 특이사항')}<th class="xcol">관측 시각</th></tr></thead>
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
    ${wrnBoxHTML()}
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
/* 주간 히트맵·월간 달력 공통: 그날 지표 칸의 글자·색.
   정량값 → 색 칸 ('1 미만'·'이상' 은 범위 글자) / 연장기간 범주만 있으면 색 없이 범위 글자 / 없으면 null */
const MODE_KEY = { snow: 'sno', pcp: 'pcp', wind: 'wsd' };
function metricVal(d, mode) {
  const M = METRICS[mode], v = M.get(d);
  if (isNum(v)) {
    const k = mode === 'snow' || mode === 'pcp' ? mode : null;
    const lt = k ? d[`${k}Lt`] : 0, ge = k ? d[`${k}Ge`] : 0;
    return { txt: lt || ge ? qty(v, lt, ge) : M.fmt(v), c: binOf(M.bins, v === 0 && lt ? 0.5 : v).c, title: k ? ltNote(lt, M.unit, ge) : '' };
  }
  const k = MODE_KEY[mode], code = k ? d[`${k}C`] : null;
  return code ? { txt: CODE_TXT[k][code], perH: k !== 'wsd', title: `${CODE_WORD[k][code]} · 3시간 간격 범주` } : null;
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
    const sub = isNum(d.snow) && (d.snow > 0 || d.snowLt) ? `<div class="t3 snow">❄${dq(d, 'snow')}cm</div>` : d.snoC ? `<div class="t3 snow">❄${CODE_TXT.sno[d.snoC]}cm/h</div>` : !month && isNum(d.pop) ? `<div class="t3">${d.pop}%</div>` : !month && d.kind === 'obs' && d.pcp > 0 ? `<div class="t3">${fmt(d.pcp)}mm</div>` : '';
    inner = `<div class="ic">${ic}</div><div class="t2">${month ? `<b>${deg(d.tmx)}</b><br>${deg(d.tmn)}` : `${deg(d.tmn)} / <b>${deg(d.tmx)}</b>`}</div>${sub}`;
  } else {
    const m = metricVal(d, mode);
    if (m && m.c) {  // '1 미만'만 있는 날은 '<1' 칸 색
      style = `background:${bgOf(m.c)};color:${inkOf(m.c)}`;
      inner = `<span class="v"${m.title ? ` title="${esc(m.title)}"` : ''}>${esc(m.txt)}</span>`;
    } else if (m) {  // 연장기간: 범주만 (색 없이 범위 글자)
      cls.push('nov');
      inner = `<span class="na" title="${esc(m.title)}">${esc(m.txt)}${m.perH ? '/h' : ''}</span>`;
    } else {
      cls.push('nov');
      inner = `<span class="na">${d.kind === 'obs' && mode === 'pop' ? '관측일' : '미제공'}</span>`;
    }
  }
  // 칸은 표 칸 그대로(행·열 머리글 낭독), 안의 버튼 이름 = 그날 값. Tab 정지는 표 전체에 하나(화살표로 이동 — rove)
  return `<td class="${cls.join(' ')}" data-r="${r.id}" data-d="${ymd}" style="${style}">${d.kind !== 'none' ? `<button type="button" class="cell-btn" tabindex="-1" aria-label="${esc(`${shortName(r.name)} ${dayLabel(ymd)}: ${dayText(r, d, mode)}, 상세 보기`)}">${inner}</button>` : inner}</td>`;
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
    const snow = isNum(d.snow) ? `❄ <b class="${d.snow > 0 || d.snowLt ? 'snowv' : ''}">${dq(d, 'snow')}cm</b>` : d.snoC ? `❄ <b class="snowv">${esc(CODE_WORD.sno[d.snoC])}</b>` : `<span class="na">❄ 적설 예보 없음</span>`;
    const rain = isNum(d.pcp) ? `☂ ${dq(d, 'pcp')}mm${isNum(d.pop) ? ` · ${d.pop}%` : ''}`
      : d.pcpC ? `☂ <span title="${esc(CODE_WORD.pcp[d.pcpC])} · 3시간 간격 범주">${CODE_TXT.pcp[d.pcpC]}mm/h</span>${isNum(d.pop) ? ` · ${d.pop}%` : ''}`
      : isNum(d.pop) ? `☂ 강수확률 ${d.pop}%` : '<span class="na">☂ 예보 없음</span>';
    const wind = isNum(d.wmax) ? (d.wmax >= 14 ? `<span class="wind-warn">⚠ 운휴 위험 ${fmt(d.wmax, 0)}m/s</span>` : d.wmax >= 10 ? `<span class="wind-warn">≋ 강풍 주의 ${fmt(d.wmax, 0)}m/s</span>` : `바람 ${fmt(d.wmax, 0)}m/s`)
      : d.wsdC ? (d.wsdC === 3 ? `<span class="wind-warn">≋ ${esc(CODE_WORD.wsd[3])}</span>` : `바람 ${CODE_TXT.wsd[d.wsdC]}m/s`) : '<span class="na">풍속 예보 없음</span>';
    return `<div class="dl-item" role="button" tabindex="0" data-calopen data-r="${r.id}" data-d="${sel}"><span class="sr-only">${dayLabel(sel)} 상세 보기: </span>
      <div class="nm">${esc(r.name)}</div>
      <div class="tt"><span class="lo">${isNum(d.tmn) ? `${signed(d.tmn, 0)}°` : '–'}</span> / <span class="hi">${isNum(d.tmx) ? `${signed(d.tmx, 0)}°` : '–'}</span></div>
      <div class="row2">${wxIcon(d.wf_am, '오전')}${wxIcon(d.wf_pm, '오후')}<span>${esc(d.wf_pm || d.wf_am || '')}</span>${d.kind === 'mid' ? '' : snow}<span>${rain}</span>${d.kind === 'mid' ? '' : wind}</div></div>`;
  };
  return `<div class="day-list">
    <div class="date-pick" role="group" aria-label="날짜 선택">${pick}</div>
    <div class="dl-head">${dayLabel(sel)}${HOLIDAYS[sel] ? ` · ${HOLIDAYS[sel]}` : ''} · 스키장 ${rs.length}곳 · 최저 / 최고 기온${(() => { const pf = rs.map((r) => todayFrom(dayRec(r, sel))).find((v) => v != null); return pf != null ? ` · 강수·눈·바람은 ${pf}시 이후 예보` : ''; })()}</div>
    ${rs.length ? rs.map(item).join('') : emptyFilterHTML()}
    </div>`;
}
/* 표·달력 아래 줄 — 색으로 값을 읽는 화면의 색 눈금과, 중기예보가 직전 발표분일 때만 그 사실. 둘 다 없으면 아무것도 안 넣음
   (자료 종류·추정 여부는 칸 툴팁과 날짜 상세에 있음) */
function mxLegend(rs, M, mode) {
  const cached = rs.filter((r) => r.mid_fc?.cached).length;  // 이 화면에 보이는 스키장만 세기
  const h = (mode === 'summary' ? '' : `<span class="scale" aria-label="${M.label} 색 눈금">${M.bins.map((b) => `<span><i style="background:${bgOf(b.c)}"></i>${b.l}</span>`).join('')}</span><span>${M.label} (${M.unit})</span>`)
    + (cached ? `<span>중기예보 ${rs.length > 1 ? `${cached}곳 ` : ''}이전 발표</span>` : '');
  return h ? `<div class="mx-legend">${h}</div>` : '';
}
function renderForecast() {
  const el = $('#view-forecast');
  const fk = el.contains(document.activeElement) ? focusKey(document.activeElement) : null;  // 다시 그린 뒤 누른 버튼으로 포커스
  const want = `#/forecast/${state.mx.range}/${state.mx.mode}`;
  if (location.hash !== want) history.replaceState(null, '', want);
  el.classList.toggle('fc-list', state.mx.range === 'week' && state.mx.mview === 'list');
  if (state.mx.range === 'month') { renderMonthCal(el); initRove(el); refocus(fk); fadeAll(); return; }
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
  const rangeLbl = `${md(dates[0])} – ${md(dates[dates.length - 1])}`;
  el.innerHTML = `
    <div class="page-head"><h1>날짜별 스키장 날씨 비교</h1></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="조회 기간">${['week', 'month'].map((v) => `<button type="button" data-range="${v}" aria-pressed="${state.mx.range === v}">${v === 'week' ? '주간' : '월간'}</button>`).join('')}</div>
      <div class="mv-switch seg" role="group" aria-label="보기 방식"><button type="button" data-mview="list" aria-pressed="${state.mx.mview === 'list'}">날짜별 목록</button><button type="button" data-mview="table" aria-pressed="${state.mx.mview === 'table'}">표로 보기</button></div>
      <div class="group tbl-only"><button class="btn" type="button" data-shift="-1" aria-label="이전 기간">‹</button><span class="range-label">${rangeLbl}</span><button class="btn" type="button" data-shift="1" aria-label="다음 기간">›</button><button class="btn" type="button" data-gotoday>오늘</button></div>
      <div class="seg seg-metric tbl-only" role="group" aria-label="표시 요소">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-mode="${k}" aria-pressed="${mode === k}">${m.label}</button>`).join('')}</div>
    </div>
    <div class="toolbar">${filterBar()}${state.mx.sortDate ? `<button class="btn push" type="button" data-clearsort>${dayLabel(state.mx.sortDate)} 정렬 해제 ×</button>` : ''}</div>
    <div class="fc-wrap mv-${state.mx.mview}">
    ${dayListHTML()}
    <div class="mx-table">
    <div class="card mx-${state.mx.range}">
      <div class="mx-scroll"><table class="mx"><thead><tr><th class="rh" data-sortname title="이름순 정렬">스키장</th>${head}</tr></thead><tbody>${body || `<tr><td colspan="${dates.length + 1}"><div class="state">조건에 맞는 스키장이 없습니다.</div></td></tr>`}</tbody></table></div>
    </div>
    ${mxLegend(rs, M, mode)}
    </div></div>`;
  const sc = $('.mx-scroll', el);
  sc.scrollLeft = state.mx.scroll[0]; sc.scrollTop = state.mx.scroll[1];
  if (!state.mx._scrolledToday && state.mx.range === 'month') { const t = $('.dh.today', el); if (t) sc.scrollLeft = Math.max(0, t.offsetLeft - sc.clientWidth + 260); state.mx._scrolledToday = true; }
  initRove(el); refocus(fk); fadeAll();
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
    const pf = todayFrom(d), pt = pf != null ? ` · ${pf}시 이후 예보만` : '';
    const pcp = isNum(d.pcp) ? `<span class="cr-p ${d.pcp > 0 || d.pcpLt ? 'on' : ''}" title="강수량${pt}${d.pcpNoRec ? ' (기록 없음 → 0)' : ''}${d.pcpLt || d.pcpGe ? ` · ${esc(ltNote(d.pcpLt, 'mm', d.pcpGe))}` : ''}">☂ ${dq(d, 'pcp')}<small>mm</small></span>`
      : d.pcpC ? `<span class="cr-p on" title="${esc(CODE_WORD.pcp[d.pcpC])} · 3시간 간격 범주">☂ ${CODE_TXT.pcp[d.pcpC]}<small>mm/h</small></span>`
      : isNum(d.pop) ? `<span class="cr-p ${d.pop >= 60 ? 'on' : ''}" title="강수확률 (중기예보는 양 미제공)">☂ ${d.pop}<small>%</small></span>` : '<span class="cr-p na">☂ –</span>';
    const sn = isNum(d.snow) ? `<span class="cr-s ${d.snow > 0 || d.snowLt ? 'on' : ''}" title="${d.kind === 'obs' ? '적설 증가(관측소 09시 기준 추정)' : '신적설'}${pt}${d.snowLt || d.snowGe ? ` · ${esc(ltNote(d.snowLt, 'cm', d.snowGe))}` : ''}">❄ ${dq(d, 'snow')}<small>cm</small></span>`
      : d.snoC ? `<span class="cr-s on" title="${esc(CODE_WORD.sno[d.snoC])} · 3시간 간격 범주">❄ ${CODE_TXT.sno[d.snoC]}<small>cm/h</small></span>`
      : '<span class="cr-s na" title="적설 정보 미제공">❄ –</span>';
    return `<div class="cr two k-${d.kind}" data-r="${r.id}" data-d="${d.date}" data-calopen tabindex="-1" role="button" aria-label="${esc(`${r.name} ${dayLabel(d.date)}: ${dayText(r, d, mode)}, 상세 보기`)}">
      <div class="cr-l1">${nm}<span class="cr-ic">${ic}</span><span class="cr-t">${isNum(d.tmn) ? signed(d.tmn, 0) : '–'}° / <b>${isNum(d.tmx) ? signed(d.tmx, 0) : '–'}°</b></span></div>
      <div class="cr-l2">${pcp}${sn}</div></div>`;
  }
  const m = metricVal(d, mode);
  const body = m && m.c ? `<span class="cr-v" style="background:${bgOf(m.c)};color:${inkOf(m.c)}"${m.title ? ` title="${esc(m.title)}"` : ''}>${esc(m.txt)}<small>${M.unit}</small></span>`
    : m ? `<span class="cr-v cr-code" title="${esc(m.title)}">${esc(m.txt)}<small>${M.unit}${m.perH ? '/h' : ''}</small></span>`
    : '<span class="cr-na">미제공</span>';
  return `<div class="cr k-${d.kind}" data-r="${r.id}" data-d="${d.date}" data-calopen tabindex="-1" role="button" aria-label="${esc(`${r.name} ${dayLabel(d.date)}: ${dayText(r, d, mode)}, 상세 보기`)}">${nm}${body}</div>`;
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
  // 모바일(한 줄에 하루)은 이번 달이면 그제 이전을 접어 오늘 근처부터 (CSS ≤720px 에서만 숨김)
  const yest = addDays(state.today, -1), curMonth = ym === state.today.slice(0, 6);
  let nPast = 0;
  for (let ymd = B.start; ymd <= B.end; ymd = addDays(ymd, 1)) {
    const out = ymd < B.first || ymd > B.last;
    const hol = HOLIDAYS[ymd];
    const recs = vis.map((r) => dayRec(r, ymd));
    const kinds = new Set(recs.map((d) => d.kind));
    const allNone = kinds.size === 1 && kinds.has('none');
    const kind = ['short', 'obs', 'mid'].find((k) => kinds.has(k)) || 'none';
    const past = curMonth && !out && ymd < yest; if (past) nPast++;
    const cls = ['mc-cell', out ? 'out' : '', `k-${allNone ? 'none' : kind}`, ymd === state.today ? 'today' : '', isWe(ymd) ? 'we' : '', hol ? 'hol' : '', past ? 'past' : ''].join(' ');
    const tag = ymd === state.today ? '<b>오늘</b>' : hol ? `<em>${hol}</em>` : !allNone && !out ? (kind === 'obs' ? '<span class="kind-tag obs">관측</span>' : '') : '';
    const body = out ? '' : allNone || !vis.length ? `<div class="na">${ymd < state.today ? '기록 없음' : '예보 미제공'}</div>` : `<div class="cr-list">${vis.map((r, k) => calRow(r, recs[k])).join('')}</div>`;
    cells += `<div class="${cls}"><div class="mc-d"><span>${+ymd.slice(6)}<i class="dwm">${DOW[dow(ymd)]}</i></span>${tag}</div>${body}</div>`;
  }
  const monthName = `${ym.slice(0, 4)}년 ${+ym.slice(4, 6)}월`;
  el.innerHTML = `
    <div class="page-head"><h1>월간 날씨 캘린더</h1></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="조회 기간">${['week', 'month'].map((v) => `<button type="button" data-range="${v}" aria-pressed="${state.mx.range === v}">${v === 'week' ? '주간' : '월간'}</button>`).join('')}</div>
      <div class="group"><button class="btn" type="button" data-mshift="-1" aria-label="이전 달">‹</button><span class="range-label">${monthName}</span><button class="btn" type="button" data-mshift="1" aria-label="다음 달">›</button><button class="btn" type="button" data-mtoday>이번 달</button></div>
      <div class="seg seg-metric" role="group" aria-label="표시 요소">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-mode="${k}" aria-pressed="${mode === k}">${m.label}</button>`).join('')}</div>
    </div>
    <div class="toolbar">${calPicker()}</div>
    <div class="card pad">
      ${nPast ? `<button class="btn past-toggle" type="button" data-showpast aria-pressed="${!!state.mx.showPast}">${state.mx.showPast ? '지난 기록 접기' : `지난 기록 보기 (${md(B.first)}–${md(addDays(yest, -1))}, ${nPast}일)`}</button>` : ''}
      <div class="mcal ${mode === 'summary' ? 'sum' : ''}${state.mx.showPast ? ' show-past' : ''}">${['월', '화', '수', '목', '금', '토', '일'].map((w, i) => `<div class="mcal-h ${i >= 5 ? 'we' : ''}">${w}</div>`).join('')}${cells}</div>
    </div>
    ${mxLegend(vis, M, mode)}`;
}

function mxTip(cell) {
  const r = state.data.resorts.find((x) => x.id === cell.dataset.r);
  const d = dayRec(r, cell.dataset.d);
  const row = (k, v) => `<div class="row"><span>${k}</span><b${/^(미제공|관측일)$/.test(v) ? ' class="na"' : ''}>${v}</b></div>`;
  let rows = '';
  if (d.kind === 'none') rows = `<div>${cell.dataset.d < state.today ? '관측 기록 없음' : '예보 제공 범위 밖 (장기 전망은 일별 예보 아님)'}</div>`;
  else {
    const pf = todayFrom(d), pt = pf != null ? ` (${pf}시~)` : '';  // 오늘: 남은 시간 예보만 합친 값
    rows += row('최저/최고', `${deg(d.tmn)} / ${deg(d.tmx)}`);
    if (d.kind !== 'obs') rows += row('오전/오후', `${halfWf(d, 'am')} / ${halfWf(d, 'pm')}`);
    rows += row('강수확률', isNum(d.pop) ? `${d.pop}%` : d.kind === 'obs' ? '관측일' : '미제공');
    rows += row(`강수량${pt}`, isNum(d.pcp) ? `${dq(d, 'pcp')}mm` : d.pcpC ? esc(CODE_WORD.pcp[d.pcpC]) : '미제공');
    const sn = d.kind === 'obs' && snowStn(r).id !== histStn(r).id ? `(${esc(snowStn(r).name)})` : '';  // 적설만 다른 관측소면 그 이름
    rows += row(d.kind === 'obs' ? `적설 증가${sn}` : `신적설${pt}`, isNum(d.snow) ? `${dq(d, 'snow')}cm` : d.snoC ? esc(CODE_WORD.sno[d.snoC]) : '미제공');
    rows += row(`최대풍속${pt}`, isNum(d.wmax) ? `${fmt(d.wmax)}m/s` : d.wsdC ? esc(CODE_WORD.wsd[d.wsdC]) : '미제공');
    if (d.kind === 'obs') rows += row('최대순간풍속', isNum(d.gust) ? `${fmt(d.gust)}m/s` : '미제공');
    if (d.kind === 'obs' && isNum(d.sd)) rows += row(`09시 적설${sn}`, `${sdTxt(d.sd)}cm`);
  }
  return `<div class="tt">${esc(r.name)} · ${dayLabel(d.date)}${HOLIDAYS[d.date] ? ` · ${HOLIDAYS[d.date]}` : ''}${d.kind === 'obs' ? ` · 관측${histStn(r).name ? `(${esc(histStn(r).name)})` : ''}` : ''}</div>${rows}`;
}
/* 스크린리더용 그날 값 (mxTip 과 같은 규칙 — 미제공·관측일을 0 으로 읽지 않음). 지표 화면이면 그 지표를 앞에 */
function dayText(r, d, mode = 'summary') {
  if (d.kind === 'none') return d.date < state.today ? '관측 기록 없음' : '예보 제공 범위 밖';
  const pf = todayFrom(d), pt = pf != null ? ` (${pf}시 이후)` : '';  // 오늘: 남은 시간 예보만 합친 값 (mxTip 과 같게)
  const t = (v) => (isNum(v) ? `${signed(v, 0)}°` : '미제공');
  const half = (h) => d[`wf_${h}`] || (d.today && (h === 'am' || !d.wf_am) ? '지난 시간' : '미제공');  // halfWf 와 같은 규칙
  const f = [['tmn', `최저 ${t(d.tmn)}`], ['tmx', `최고 ${t(d.tmx)}`]];
  if (d.kind !== 'obs') f.push(['wf', `오전 ${half('am')}, 오후 ${half('pm')}`]);
  if (d.kind !== 'obs') f.push(['pop', `강수확률 ${isNum(d.pop) ? `${d.pop}%` : '미제공'}`]);
  f.push(['pcp', `강수량${pt} ${isNum(d.pcp) ? `${dq(d, 'pcp')}mm` : d.pcpC ? CODE_WORD.pcp[d.pcpC] : '미제공'}`]);
  f.push(['snow', `${d.kind === 'obs' ? '적설 증가' : `신적설${pt}`} ${isNum(d.snow) ? `${dq(d, 'snow')}cm` : d.snoC ? CODE_WORD.sno[d.snoC] : '미제공'}`]);
  f.push(['wind', `최대풍속${pt} ${isNum(d.wmax) ? `${fmt(d.wmax)}m/s` : d.wsdC ? CODE_WORD.wsd[d.wsdC] : '미제공'}`]);
  if (d.kind === 'obs') f.push(['gust', `최대순간풍속 ${isNum(d.gust) ? `${fmt(d.gust)}m/s` : '미제공'}`]);
  if (d.kind === 'obs' && isNum(d.sd)) f.push(['sd', `09시 적설 ${sdTxt(d.sd)}cm`]);
  f.sort((a, b) => (b[0] === mode) - (a[0] === mode));
  return `${d.kind === 'obs' ? '관측, ' : ''}${f.map((x) => x[1]).join(', ')}`;
}

/* 오늘 최저·최고가 어디서 왔는지 (오후 발표엔 오늘 값이 없어 그날 앞선 발표 값, 그것도 없으면 남은 시간 기준) */
function todayTmNote(d) {
  const b = d.tmBasis; if (!b) return { short: '', tip: '' };
  const src = (v) => (v === 'daily' ? '이번 단기예보' : v?.startsWith('kept:') ? `기상청 ${v.slice(13, 15)}시 발표` : `${d.fromH ?? ''}시 이후 남은 예보`);
  const hours = b.tmn === 'hours' || b.tmx === 'hours';
  return { short: hours && isNum(d.fromH) ? `${d.fromH}시 이후` : '', tip: b.tmn === b.tmx ? `최저·최고: ${src(b.tmn)}` : `최저: ${src(b.tmn)} · 최고: ${src(b.tmx)}` };
}
/* 오늘 강수량·신적설·최대풍속은 이번 단기예보의 남은 칸(from_h 시~)만 합친 값 — 지난 시간은 빠짐 (0 이나 관측값으로 채우지 않음).
   하루 전체를 덮으면(0시부터) null */
const todayFrom = (d) => (d.today && d.kind === 'short' && isNum(d.fromH) && d.fromH > 0 ? d.fromH : null);
const partNote = (h) => `오늘 강수량·신적설·최대풍속은 ${h}시 이후 예보만 합친 값입니다 (지난 시간 제외)`;

/* ───────────────────────── Resort Detail ───────────────────────── */
const COLW = 50;
function hourlyHTML(r) {
  const hs = futureHours(r).slice(0, 72);  // '지금'(실황) 다음 시각부터 — 예전엔 지난 시각 칸이 '지금' 뒤에 나왔음
  const o = r.now;
  const cols = [{ now: true, t: r.bases.ncst || '', tmp: o.tmp, wsd: o.wsd, pty: o.pty, sky: nowSky(r), reh: o.reh, tw: o.tw, pop: null, pcp: o.rn1 ?? null, sno: null }, ...hs];
  const n = cols.length;
  const fl = (c) => (c.coarse ? null : feels(c.tmp, c.wsd));  // 연장기간은 풍속을 모름 → 체감 계산 안 함
  const temps = cols.flatMap((c) => [c.tmp, fl(c)]).filter(isNum);
  const lo = Math.floor(Math.min(...temps) - 1), hi = Math.ceil(Math.max(...temps) + 1);
  const H = 96, pad = 8;
  const y = (v) => pad + (1 - (v - lo) / (hi - lo || 1)) * (H - pad * 2);
  const x = (i) => i * COLW + COLW / 2;
  const line = (f) => { let p = ''; cols.forEach((c, i) => { const v = f(c); if (isNum(v)) p += `${p ? 'L' : 'M'}${x(i)},${y(v).toFixed(1)}`; }); return p; };
  const zero = lo < 0 && hi > 0 ? `<line class="zero-line" x1="0" x2="${n * COLW}" y1="${y(0)}" y2="${y(0)}"/>` : '';
  const dayLines = cols.map((c, i) => (i > 1 && c.t.slice(8, 10) === '00' ? `<line x1="${i * COLW}" x2="${i * COLW}" y1="0" y2="${H}" stroke="var(--border-strong)"/>` : '')).join('');
  const svg = `<svg width="${n * COLW}" height="${H}" viewBox="0 0 ${n * COLW} ${H}" role="img" aria-label="시간별 기온·체감온도">${zero}${dayLines}
    <path d="${line(fl)}" fill="none" stroke="var(--ink-3)" stroke-width="1.5" stroke-dasharray="4 3"/>
    <path d="${line((c) => c.tmp)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    ${cols.map((c, i) => (isNum(c.tmp) ? `<circle cx="${x(i)}" cy="${y(c.tmp)}" r="${c.now ? 4 : 2}" fill="${c.now ? 'var(--accent)' : 'var(--bg-elev)'}" stroke="var(--accent)" stroke-width="1.5"/>` : '')).join('')}</svg>`;
  const maxS = Math.max(5, ...cols.map((c) => c.sno || 0)), maxP = Math.max(10, ...cols.map((c) => c.pcp || 0)); // 고정 기준(강수 10mm·적설 5cm = 막대 최대) — 적은 양이 꽉 차 보이지 않게
  const cell = (c, i, html, extra = '') => `<div class="hr-c ${c.now ? 'now' : ''} ${c.coarse ? 'c3' : ''} ${i > 1 && c.t.slice(8, 10) === '00' ? 'd0' : ''} ${extra}">${html}</div>`;
  const row = (label, f, extra = '') => `<div class="hr-lab">${label}</div>${cols.map((c, i) => cell(c, i, f(c, i), typeof extra === 'function' ? extra(c) : extra)).join('')}`;
  const grid = `<div class="hr-grid" style="grid-template-columns: 92px repeat(${n}, ${COLW}px)">
    ${row('시각', (c) => `<span class="day">${c.now ? '' : c.t.slice(8, 10) === '00' ? md(c.t.slice(0, 8)) : ''}</span><b>${c.now ? '지금' : c.t.slice(8, 10)}</b>`, 'time')}
    ${row('날씨', (c) => wxIcon(hourWf(c)) || '—')}
    <div class="hr-lab">기온 · 체감</div><div class="hr-chart">${svg}</div>
    ${row('기온 °C', (c) => `<span style="color:var(--ink)">${signed(c.tmp, 0)}</span>`)}
    ${row('체감 °C', (c) => (c.coarse ? '<span class="z">—</span>' : signed(feels(c.tmp, c.wsd), 0)))}
    ${row('습구 °C', (c) => (isNum(c.tw) ? signed(c.tw) : '—'), (c) => (isNum(c.tw) && c.tw <= -2 ? 'sm' : ''))}
    ${row('강수확률 %', (c) => (c.now ? '<span class="muted">실황</span>' : isNum(c.pop) ? c.pop : '—'), (c) => (isNum(c.pop) && c.pop < 30 ? 'z' : ''))}
    ${row('강수량 mm', (c) => (c.pcp_c ? `<i class="rain" style="height:${c.pcp_c * 8}px"></i><span title="${esc(CODE_WORD.pcp[c.pcp_c])}">${CODE_TXT.pcp[c.pcp_c]}</span>`
      : c.pcp_lt ? '<i class="rain" style="height:2px"></i><span title="1mm 미만">&lt;1</span>'
      : isNum(c.pcp) && c.pcp > 0 ? `<i class="rain" style="height:${Math.max(2, Math.round((c.pcp / maxP) * 34))}px"></i><span>${fmt(c.pcp)}${c.pcp_ge ? '+' : ''}</span>` : `<span class="${isNum(c.pcp) ? 'z' : ''}">${isNum(c.pcp) ? '0' : '—'}</span>`), 'bars')}
    ${row('신적설 cm', (c) => (c.sno_c ? `<i style="height:${c.sno_c * 10}px"></i><span title="${esc(CODE_WORD.sno[c.sno_c])}">${CODE_TXT.sno[c.sno_c]}</span>`
      : c.sno_lt ? '<i style="height:2px"></i><span title="1cm 미만">&lt;1</span>'
      : isNum(c.sno) && c.sno > 0 ? `<i style="height:${Math.max(2, Math.round((c.sno / maxS) * 34))}px"></i><span>${fmt(c.sno)}${c.sno_ge ? '+' : ''}</span>` : `<span class="${isNum(c.sno) ? 'z' : ''}">${c.now ? '—' : '0'}</span>`), 'bars')}
    ${row('풍속 m/s', (c) => (c.wsd_c ? `<span title="${esc(CODE_WORD.wsd[c.wsd_c])}" style="${c.wsd_c === 3 ? 'color:var(--warn)' : ''}">${CODE_TXT.wsd[c.wsd_c]}</span>` : `<span style="${isNum(c.wsd) && c.wsd >= 10 ? 'color:var(--warn)' : ''}">${fmt(c.wsd, 0)}</span>`))}
  </div>`;
  return `<div class="hr-scroll">${grid}</div>
    <div class="hr-legend"><span><i style="border-color:var(--accent)"></i>기온</span><span><i class="dash" style="border-color:var(--ink-3)"></i>체감온도</span><span><i class="box" style="background:#6f8fb8"></i>강수량(mm)</span><span><i class="box" style="background:var(--snow)"></i>신적설(cm)</span><span title="습구온도 −2°C 이하"><i class="box sm"></i>인공제설 기온</span></div>`;
}

function nowcastHTML(r) {
  const nc = r.nowcast;
  if (!nc || !nc.hours?.length) return '<div class="empty-state">초단기예보 자료를 받지 못했습니다. 다음 갱신 때 다시 시도합니다.</div>';
  const nowKey = state.data.generated_at.slice(0, 13).replace(/[-T]/g, '') + '00';
  const hs = nc.hours.filter((h) => h.t >= nowKey).slice(0, 6);
  if (!hs.length) return '<div class="empty-state">초단기예보 시간대가 지났습니다. 다음 갱신 때 새 예보로 바뀝니다.</div>';
  const gcols = `style="grid-template-columns:repeat(${hs.length}, minmax(0, 1fr))"`;
  const wet = hs.map((h) => h.pty > 0 || (h.rn1 ?? 0) > 0 || !!h.rn1_lt);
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
  if (si < 0) return `<div class="nc-head">${head}</div>`;  // 빈 막대 6개를 그리지 않음
  const max = Math.max(1, ...hs.map((h) => h.rn1 || 0));
  return `<div class="nc-head">${head}</div>
    <div class="nc-sub">1시간 강수량(mm)</div>
    <div class="nc-bars" ${gcols}>${hs.map((h) => `<div class="b">${(h.rn1 ?? 0) > 0 ? `<span>${fmt(h.rn1)}${h.rn1_ge ? '+' : ''}</span>` : h.rn1_lt ? '<span title="1mm 미만">&lt;1</span>' : ''}<i class="${kindOfH(h)}" style="height:${(h.rn1 ?? 0) > 0 ? Math.max(6, (h.rn1 / max) * 70) : h.rn1_lt ? 4 : 2}px"></i></div>`).join('')}</div>
    <div class="nc-axis" ${gcols}>${hs.map((h) => `<div>${h.t.slice(8, 10)}시<span class="p">${h.pty ? PTY[h.pty] : (h.rn1 ?? 0) > 0 ? '강수' : '—'}</span><span class="p muted">${signed(h.t1h, 0)}°</span></div>`).join('')}</div>`;
}

const SL_MARK = { 초급: '●', 초중급: '●■', 중급: '■', 중상급: '■◆', 상급: '◆', 최상급: '◆◆', 익스트림: '◆◆', 파크: '▲' };
const lvIdx = (lv) => { const k = SL_LV.indexOf(lv); return k < 0 ? 3 : k; };
/* 난이도 색 갈래(style.css 의 .lv-1 ~ .lv-7) — 지도에서 열린 슬로프는 난이도 색, 닫힌 곳은 회색 점선 */
const LV_CLS = { 초급: 'lv-1', 초중급: 'lv-2', 중급: 'lv-3', 중상급: 'lv-4', 상급: 'lv-5', 최상급: 'lv-6', 익스트림: 'lv-6', 파크: 'lv-7' };
const lvCls = (lv) => LV_CLS[lv] || 'lv-0';
/* 선·번호 하나에 슬로프가 여럿이면 열린 것 중 가장 어려운 난이도로 (쉬운 색으로 보고 들어가지 않게) */
const lvOpen = (L) => lvCls(L.filter((x) => slState(x) === 'open').map((x) => x.level).sort((a, b) => (a === '파크') - (b === '파크') || lvIdx(b) - lvIdx(a))[0]);
/* 난이도가 다른 슬로프가 같이 쓰는 구간은 지도 자료에 적어 둔 그 구간의 난이도(p.d) — 하이원 제우스 하단은 헤라(상급)가 열려도 초급길 */
const lvLine = (p) => (p.st === 'open' && p.hit.some((x) => x.level !== p.hit[0].level) && p.hit.some((x) => x.level === p.d) ? lvCls(p.d) : lvOpen(p.hit));
const stOf = (L) => { const s = L.map(slState); return !L.length ? 'none' : s.includes('open') ? 'open' : s.every((x) => x === 'closed') ? 'closed' : 'unknown'; };
const lvKey = (r) => `<div class="lv-key">${SL_LV.filter((lv, i, A) => r.slopes.slopes.some((x) => x.level === lv) && !(lv === '익스트림' && r.slopes.slopes.some((x) => x.level === '최상급'))).map((lv) => `<span class="${lvCls(lv)}"><i></i>${esc(lv)}</span>`).join('')}<span class="off"><i></i>닫힘</span></div>`;
/* 표·지도에 찍는 번호. 보통은 표 순번이지만, 슬로프 이름이 이미 번호·기호인 곳(지산 5·6·7, 웰리힐리 A1, 오크밸리 G)은 그 이름 그대로
   — 순번을 찍으면 지산 6번 슬로프에 '7' 이 적혀 공식 맵과 어긋나 보임 */
const SL_CODE = /^(?:[A-Z]{1,2}\d?\+?|\d(?:-\d)?)$/;
const slCoded = (r) => { const L = r.slopes.slopes; return L.filter((x) => SL_CODE.test(specClean(x.name).trim())).length >= L.length * 0.7; };
const slNo = (r, k) => (slCoded(r) ? specClean(r.slopes.slopes[k - 1].name).trim() : String(k));  // k = 표 순번(1부터)
const slTag = (r, k) => (slCoded(r) ? r.slopes.slopes[k - 1].name : `${k}. ${r.slopes.slopes[k - 1].name}`);
const emOf = (t) => [...t].reduce((n, c) => n + (c > '\u1100' ? 1 : 0.62), 0);  // 글자 폭 어림(한글 1, 숫자·영문 0.62)
/* 슬로프 개략도: 공식 슬로프 맵을 베끼지 않고 직접 그린 도식 (실제 위치·지형 아님).
   선 = 슬로프 1면, 위쪽 시작 높이 = 난이도, 색 = 난이도(열린 곳만), 선 모양 = 상태(실선 개방 / 점선 미개방 / 점 미확인) */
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
    paths += `<path class="sl-p ${st} ${lvCls(x.level)}" d="M${xt.toFixed(1)},${yt.toFixed(1)} Q${cx.toFixed(1)},${((yt + base) / 2).toFixed(1)} ${xb.toFixed(1)},${base}" ${dash} data-sl="${x.k}"><title>${esc(x.name)} · ${esc(x.level || '')} · 주간 ${x.day ? (x.day === 'open' ? 'OPEN' : 'CLOSE') : '미확인'} · 야간 ${x.night ? (x.night === 'open' ? 'OPEN' : 'CLOSE') : '미확인'}</title></path>`;
    const lw = Math.max(16, emOf(slNo(r, x.k)) * 8.5 + 6);  // '뉴 오렌지' 처럼 긴 이름
    marks += `<g class="sl-m ${st} ${lvCls(x.level)}" transform="translate(${xt.toFixed(1)},${(yt - 9).toFixed(1)})"><rect x="${-lw / 2}" y="-8" width="${lw}" height="16" rx="8"></rect><text text-anchor="middle" dy="3">${esc(slNo(r, x.k))}</text></g>`;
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
  const off = r.slopes.slopes.map((x, k) => ({ ...x, k: k + 1, keys: x.name.replace(/\([^)]*\)/g, '').split('/').flatMap((n) => [...new Set([slKey(n), slKey(n.replace(/(상단|하단|중단)$/, ''))])]) })); // 'X상단' 은 OSM 'X 상단'(같은 이름 우선)에도, 'X' 에도
  const used = new Set();
  const P = M.pistes.map((p) => {
    const keys = [p.n, p.en].filter(Boolean).flatMap((n) => n.split('/')).flatMap((n) => [slKey(n), ...(n.match(/\b[A-Z]\d+\b|\b[A-Z]\+/g) || []).map((c) => c.toLowerCase())]); // 웰리힐리 '알파 A2 (초급)' → a2
    const exact = off.filter((o) => o.keys.some((a) => keys.includes(a))); // 같은 이름 우선 — 지산 '1' ≠ '1-1'
    const hit = exact.length ? exact : off.filter((o) => o.keys.some((a) => keys.some((b) => slMatch(a, b))));
    hit.forEach((o) => used.add(o.k));
    return { ...p, hit, st: stOf(hit) };
  });
  return { P, missing: off.filter((o) => !used.has(o.k)) };
}
/* 지형 지도 방향을 공식 맵과 맞춤 — 양쪽에 다 있는 슬로프 위치 쌍으로 회전각을 최소제곱 추정 (2D Procrustes) */
const ORIENT = {};
// 공식 맵이 실제 배치와 많이 달라 자동 추정이 어긋나는 곳 — 지형·공식 맵을 눈으로 비교한 값 (곤지암: 정상 남서, 베이스 북동. 자동은 떨어져 있는 그램 때문에 105°)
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
        const a = acc.get(o.k); if (!a || (pt[2] || 0) > (a[2] || 0)) acc.set(o.k, pt); // 여러 조각으로 나뉜 슬로프는 가장 높은 조각의 꼭대기 — 평균을 내면 나눈 수에 따라 방향이 틀어짐(알펜시아 30°)
      });
    });
    const pairs = [...acc].map(([k, a]) => [[a[0], a[1]], fp.get(k)]);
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
  if (ORIENT_FIX[r.id] != null) out = { deg: ORIENT_FIX[r.id], label: I?.images?.[0]?.label, manual: true };
  ORIENT[r.id] = out;
  return out;
}
function scaleMap(M, k) {
  const n = (v) => +(v * k).toFixed(1), line = (d) => ptsOf(d).map((q) => q.map(n).join(',')).join(' '), each = (L) => (L || []).map((p) => ({ ...p, p: p.p.map(line), ...(p.t ? { t: [n(p.t[0]), n(p.t[1]), p.t[2]] } : {}) }));
  return { ...M, w: n(M.w), h: n(M.h), m: M.m / k, pistes: each(M.pistes), lifts: each(M.lifts), peaks: M.peaks.map((q) => ({ ...q, x: n(q.x), y: n(q.y) })), b: (M.b || []).map((b) => ({ ...b, p: line(b.p) })), f: (M.f || []).map((q) => ({ ...q, x: n(q.x), y: n(q.y) })) };
}
function realMapSVG(r, M, o = {}) {  // o.pxW = 그려질 폭(px), o.big = 크게 보기 창
  const { P, missing } = mapSlopes(r, M);
  const O = mapOrient(r, M, P);
  const th = O && Math.abs(O.deg) >= 4 ? O.deg * Math.PI / 180 : 0;
  const cs = Math.cos(th), sn = Math.sin(th), cx = M.w / 2, cy = M.h / 2;
  const R = (x, y) => [cs * (x - cx) - sn * (y - cy), sn * (x - cx) + cs * (y - cy)];
  let vb = [0, 0, M.w, M.h], gtf = '';
  if (th) {
    const xs = [], ys = [];
    [...M.pistes, ...M.lifts].forEach((o) => o.p.forEach((d) => ptsOf(d).forEach(([x, y]) => { const [u, v] = R(x, y); xs.push(u); ys.push(v); })));
    const fm = 60 / (M.m || 5); // 이름을 적는 시설은 건물째(사방 60m) 화면에 들게
    (M.f || []).forEach((q) => { const [u, v] = R(q.x, q.y); xs.push(u - fm, u + fm); ys.push(v - fm, v + fm); });
    const corners = [[0, 0], [M.w, 0], [0, M.h], [M.w, M.h]].map(([x, y]) => R(x, y));
    const ix0 = Math.min(...corners.map((t) => t[0])), ix1 = Math.max(...corners.map((t) => t[0]));
    const iy0 = Math.min(...corners.map((t) => t[1])), iy1 = Math.max(...corners.map((t) => t[1]));
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
    x0 = Math.max(ix0, x0 - pad); x1 = Math.min(ix1, x1 + pad); y0 = Math.max(iy0, y0 - pad); y1 = Math.min(iy1, y1 + pad);
    if ((M.f || []).length) y1 += (x1 - x0) * 0.04; // 맨 아래 스키하우스 이름이 출처 표시에 안 가리게
    vb = [x0, y0, x1 - x0, y1 - y0].map((v) => +v.toFixed(1));
    gtf = ` transform="rotate(${(th * 180 / Math.PI).toFixed(2)}) translate(${-cx},${-cy})"`;
  }
  // 좁은 스키장(지산 등)은 지도 좌표 폭이 200 남짓이라 선·글자가 세 배로 굵게 나옴 → 모든 스키장을 같은 폭으로 늘려 그림
  // 세로로 긴 지도(알펜시아)는 높이 상한(.rm 640px)에 걸려 작게 나오므로 그 배율까지 셈: vw = 화면 폭이 지도 좌표로 얼마인지
  const cw = document.documentElement.clientWidth, pxW = o.pxW || Math.max(240, innerWidth > 900 ? (Math.min(cw, 1320) - 100) * 0.574 : cw - (innerWidth > 720 ? 84 : 70));  // 900 초과 = .sl-split 두 단, 720 이하 = 좁은 여백
  const vw = Math.max(vb[2], o.big ? 0 : vb[3] * pxW / 640);
  if (vw < 660 && !o.k) return realMapSVG(r, scaleMap(M, 760 / vw), { ...o, k: 1 });
  const u = vw / pxW, vx = vb[0] + vb[2] / 2, vis = [vx - vw / 2, vb[1], vx + vw / 2, vb[1] + vb[3]];  // u = 화면 1px, vis = 실제로 보이는 범위(높이에 걸리면 좌우가 더 보임)
  const at = (x, y) => (th ? R(x, y).map((v) => v.toFixed(1)) : [x, y]);
  const order = { none: 0, closed: 1, unknown: 2, open: 3 };
  const line = (p, cls) => p.p.map((d) => (p.a ? `<polygon class="${cls}" points="${d}"></polygon>` : `<polyline class="${cls}" points="${d}"></polyline>`)).join('');
  const stLab = { open: 'OPEN', closed: 'CLOSE', unknown: '미확인' };
  const tip = (p) => {
    const one = (o) => `${o.name}${o.level ? ` (${o.level})` : ''}`, same = p.hit.every((o) => slState(o) === slState(p.hit[0]));
    return `<title>${esc(!p.hit.length ? `${p.n || '이름 없는 슬로프'} · 공식 현황과 연결 안 됨` : same ? `${p.hit.map(one).join(', ')} · ${stLab[p.st]}` : p.hit.map((o) => `${one(o)} · ${stLab[slState(o)]}`).join(', '))}</title>`;
  };
  const sorted = [...P].sort((a, b) => order[a.st] - order[b.st]);
  const halo = sorted.map((p) => line(p, `rm-halo${p.a ? ' a' : ''}`)).join('');
  const pist = sorted.map((p) => `<g class="rm-p ${p.st} ${lvLine(p)}${p.a ? ' a' : ''}">${tip(p)}${line(p, '')}</g>`).join('');
  const lifts = M.lifts.map((l) => `<g class="rm-lift"><title>${esc(l.n || '리프트')}</title>${l.p.map((d) => `<polyline points="${d}"></polyline>`).join('')}</g>`).join('');
  const blds = (M.b || []).map((b) => `<polygon points="${b.p}">${b.n ? `<title>${esc(b.n)}</title>` : ''}</polygon>`).join('');
  // 번호 크기: 그려지는 폭 기준 최소 11px (휴대폰 폭 320px 에선 약 6px 이었음) — 겹침이 늘지 않게 화면 폭의 1/32 까지만
  const fs = Math.max(vw / 58, Math.min(vw * 11 / pxW, vw / 32));
  const seen = new Set();
  // 번호 위치: 꼭대기(p.t)는 리프트 하차장에 여러 슬로프가 모여 번호가 겹치므로, 선을 따라 몇 군데 후보 중 다른 번호와 가장 덜 겹치는 곳
  const placed = [];
  const lenOf = (q) => q.slice(1).reduce((s, b, i) => s + Math.hypot(b[0] - q[i][0], b[1] - q[i][1]), 0);
  const along = (q, f) => {
    let want = lenOf(q) * f;
    for (let i = 1; i < q.length; i++) {
      const L = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
      if (want <= L && L) { const u = want / L; return [q[i - 1][0] + (q[i][0] - q[i - 1][0]) * u, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * u]; }
      want -= L;
    }
    return q[q.length - 1];
  };
  const spot = (p) => {
    const q = ptsOf(p.p.reduce((a, b) => (ptsOf(b).length > ptsOf(a).length ? b : a)));
    const F = [0.4, 0.55, 0.25, 0.7, 0.15, 0.85];
    let C;
    if (p.a) { // 면: 꼭대기 → 면 중심 방향 선 위 + 마주 보는 꼭짓점 중점, 그중 면 안에 드는 점만 (U자·굽은 면은 중심이 면 밖)
      const c = [q.reduce((s, v) => s + v[0], 0) / q.length, q.reduce((s, v) => s + v[1], 0) / q.length];
      const inside = ([x, y]) => q.reduce((o, a, i) => { const b = q[(i + 1) % q.length]; return ((a[1] > y) !== (b[1] > y)) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] ? !o : o; }, false);
      const raw = F.map((f) => [p.t[0] + (c[0] - p.t[0]) * f * 1.4, p.t[1] + (c[1] - p.t[1]) * f * 1.4]);
      const h = q.length >> 1;
      for (let i = 0; i < h; i += Math.max(1, h >> 3)) raw.push([(q[i][0] + q[i + h][0]) / 2, (q[i][1] + q[i + h][1]) / 2]);
      const inn = raw.filter(inside);
      C = (inn.length ? inn : raw.slice(0, F.length)).map((v) => at(...v).map(Number));
    } else C = F.map((f) => at(...along(q, f)).map(Number));
    const gap = (c) => Math.min(Infinity, ...placed.map((o) => Math.hypot(o[0] - c[0], (o[1] - c[1]) * 1.6)));
    return C.find((c) => gap(c) >= fs * 2.6) || C.reduce((a, b) => (gap(b) > gap(a) ? b : a));
  };
  // 번호 주인: 슬로프 하나에만 속한 선 > 여러 슬로프 공용 선(엘리시안 호스, 용평 레인보우 정상부), 선 > 면, 같으면 긴 선(본 코스 — 우회로·연결로 말고)
  const plen = (p) => lenOf(ptsOf(p.p.reduce((a, b) => (ptsOf(b).length > ptsOf(a).length ? b : a))));
  const cand = P.filter((p) => p.hit.length && p.t);
  const owner = new Map();
  [...cand].sort((a, b) => a.hit.length - b.hit.length || (a.a ? 1 : 0) - (b.a ? 1 : 0) || plen(b) - plen(a))
    .forEach((p) => p.hit.forEach((o) => { if (!owner.has(o.k)) owner.set(o.k, p); }));
  // 놓는 순서: 짧은 선부터 (후보 자리가 좁으니 먼저 고르게)
  const ML = cand.filter((p) => p.hit.some((o) => owner.get(o.k) === p)).sort((a, b) => plen(a) - plen(b)).map((p) => {
    const ks = p.hit.map((o) => o.k).filter((k) => owner.get(k) === p && !seen.has(k)); if (!ks.length) return null;
    ks.forEach((k) => seen.add(k));
    const label = ks.length > 2 ? `${slNo(r, ks[0])}…` : ks.map((k) => slNo(r, k)).join('·');
    const rw = Math.max(fs * 1.5, emOf(label) * fs + fs * 0.6);
    const xy = spot(p); placed.push(xy);
    return { p, label, rw, xy, o: [...xy], own: p.hit.filter((o) => ks.includes(o.k)) };  // own = 이 번호가 가리키는 슬로프만 — 같이 쓰는 선이 열려 있어도 닫힌 슬로프의 번호는 닫힘
  }).filter(Boolean);
  // 그래도 겹친 번호(무주 상단처럼 짧은 슬로프가 한곳에 모인 곳)는 서로 밀어냄 — 덜 겹친 축으로 반씩, 원래 자리에서 번호 높이 정도까지만, 지도 밖으로는 안 나가게
  const gapM = fs * 0.15, lim = fs * 1.8;
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < ML.length; i++) for (let j = i + 1; j < ML.length; j++) {
      const a = ML[i].xy, b = ML[j].xy;
      const ox = (ML[i].rw + ML[j].rw) / 2 + gapM - Math.abs(a[0] - b[0]), oy = fs * 1.56 + gapM - Math.abs(a[1] - b[1]);
      if (ox <= 0.01 || oy <= 0.01) continue;
      moved = true;
      const k = ox < oy ? 0 : 1, d = (a[k] < b[k] || (a[k] === b[k] && i < j) ? -1 : 1) * Math.min(ox, oy) / 2;
      a[k] += d; b[k] -= d;
    }
    ML.forEach((m) => {
      [0, 1].forEach((k) => { m.xy[k] = Math.min(m.o[k] + lim, Math.max(m.o[k] - lim, m.xy[k])); });
      m.xy[0] = Math.min(vb[0] + vb[2] - m.rw / 2, Math.max(vb[0] + m.rw / 2, m.xy[0]));
      m.xy[1] = Math.min(vb[1] + vb[3] - fs * 0.8, Math.max(vb[1] + fs * 0.8, m.xy[1]));
    });
    if (!moved) break;
  }
  const marks = ML.map(({ own, label, rw, xy }) => `<g class="rm-m ${stOf(own)} ${lvOpen(own)}" transform="translate(${xy.map((v) => v.toFixed(1)).join(',')})"><title>${esc(own.map((o) => `${slTag(r, o.k)}${o.level ? ` (${o.level})` : ''} · ${stLab[slState(o)]}`).join(', '))}</title><rect x="${-rw / 2}" y="${-fs * 0.78}" width="${rw}" height="${fs * 1.56}" rx="${fs * 0.78}"></rect><text text-anchor="middle" dy="${fs * 0.36}" style="font-size:${fs}px">${esc(label)}</text></g>`).join('');
  const mbox = ML.map((m) => [m.xy[0] - m.rw / 2, m.xy[1] - fs * 0.78, m.xy[0] + m.rw / 2, m.xy[1] + fs * 0.78]);
  const cross = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1], within = (b) => b[0] >= vis[0] && b[2] <= vis[2] && b[1] >= vis[1] && b[3] <= vis[3];
  const pks = M.peaks.map((k) => {  // 이름은 오른쪽, 모자라거나 번호와 겹치면 왼쪽. 둘 다 지도 밖이면 뺌
    const [x, y] = at(k.x, k.y).map(Number), t = `${k.n}${k.ele ? ` ${String(k.ele).replace(/\..*/, '')}m` : ''}`, w = fs * (0.9 + emOf(t) * 0.95), y0 = y - fs * 0.6, y1 = y + fs * 0.6;
    const C = [{ end: false, box: [x - fs * 0.5, y0, x + w, y1] }, { end: true, box: [x - w, y0, x + fs * 0.5, y1] }].filter((c) => within(c.box));
    const c = C.find((q) => !mbox.some((b) => cross(q.box, b))) || C[0];
    return c && { x, y, t, ...c };
  }).filter(Boolean);
  const peaks = pks.map((k) => `<g class="rm-peak" transform="translate(${k.x.toFixed(1)},${k.y.toFixed(1)})"><path d="M0,${-fs * 0.5} L${fs * 0.45},${fs * 0.3} L${-fs * 0.45},${fs * 0.3}Z"></path><text x="${fs * (k.end ? -0.7 : 0.7)}"${k.end ? ' text-anchor="end"' : ''} dy="${fs * 0.35}" style="font-size:${fs * 0.95}px">${esc(k.t)}</text></g>`).join('');
  // 시설 이름(스키하우스·콘도…): 건물 둘레 여덟 자리 중 번호·봉우리·다른 시설과 안 겹치는 곳. 자리가 없으면 집 그림만 두고 이름은 툴팁
  const nx = vb[0] + fs * 1.7, ny = vb[1] + fs * 2;  // 나침반 — 화면을 돌려도 안 잘리게 보이는 범위(vis)가 아니라 지도 틀 기준
  const busy = mbox.concat([[vb[0], vb[1], nx + fs * 1.5, ny + fs * 1.5], [vis[2] - (M.sat ? 178 : 112) * u, vis[3] - 19 * u, vis[2], vis[3]]], pks.map((k) => k.box),  // 둘째 = 출처 표시(.rm-attr)
      (M.f || []).map((q) => { const [x, y] = at(q.x, q.y).map(Number), g = fs * 0.45; return [x - g, y - g, x + g, y + g]; }));
  const facs = (M.f || []).map((q) => {
    const [x, y] = at(q.x, q.y).map(Number), z = Math.max(fs * 0.82, 9 * u), w = emOf(q.n) * z + z * 0.5, h = z * 1.35, g = fs * 0.55;
    if (x < vis[0] || y < vis[1] || x > vis[2] || y > vis[3]) return '';
    const S = [[x - w / 2, y + g], [x - w / 2, y - g - h], [x + g, y - h / 2], [x - g - w, y - h / 2], [x + g * 0.6, y + g], [x - g * 0.6 - w, y + g], [x + g * 0.6, y - g - h], [x - g * 0.6 - w, y - g - h]].map(([a, b]) => [Math.min(vis[2] - w - 2, Math.max(vis[0] + 2, a)), b]);
    const hit = ([a, b]) => b < vis[1] + 2 || b + h > vis[3] - 2 || busy.some((t) => cross([a, b, a + w, b + h], t));
    const s = S.find((v) => !hit(v));
    if (s) busy.push([s[0], s[1], s[0] + w, s[1] + h]);
    return `<g class="rm-f"><title>${esc(q.n)}</title><path transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${(fs / 20).toFixed(3)})" d="M0,-9 L9,-1 H6.5 V8 H-6.5 V-1 H-9Z"></path>${s ? `<text x="${(s[0] + w / 2).toFixed(1)}" y="${(s[1] + h * 0.76).toFixed(1)}" text-anchor="middle" style="font-size:${z.toFixed(1)}px">${esc(q.n)}</text>` : ''}</g>`;
  }).join('');
  const c = slopeSum(r);
  const north = `<g class="rm-north" transform="translate(${nx.toFixed(1)},${ny.toFixed(1)})"><title>북쪽 방향${th ? ` — 공식 맵과 같은 방향으로 ${Math.round(Math.abs(th * 180 / Math.PI))}° 회전` : ''}</title><circle r="${fs * 1.25}"></circle><path transform="rotate(${(th * 180 / Math.PI).toFixed(1)})" d="M0,${-fs * 0.95} L${fs * 0.42},${fs * 0.2} L0,${-fs * 0.05} L${-fs * 0.42},${fs * 0.2}Z"></path><text text-anchor="middle" y="${fs * 0.95}" style="font-size:${fs * 0.62}px">N</text></g>`;
  return `<div class="rm-wrap"><svg class="rm" viewBox="${vb.join(' ')}" role="img" aria-label="${esc(r.name)} 슬로프 지도 — 개방 ${c.open}면 / 전체 ${c.total}면">
      ${th ? `<rect x="${vb[0] - 2 * vb[2]}" y="${vb[1] - 2 * vb[3]}" width="${5 * vb[2]}" height="${5 * vb[3]}" style="fill:var(--map-rot-bg)"></rect>` : ''}<g${gtf}><image href="maps/${esc(M.id)}.png" width="${M.w}" height="${M.h}" preserveAspectRatio="none"></image>
      ${blds ? `<g class="rm-b">${blds}</g>` : ''}${halo}${lifts}${pist}</g>${peaks}${facs}${marks}${north}</svg><a class="rm-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" title="지도 © OpenStreetMap contributors · 지형 AWS Terrain Tiles · ${esc(M.made)} 기준${M.sat ? ' · 일부 슬로프·건물은 2025–26 겨울 위성사진(Copernicus Sentinel-2)으로 직접 그림' : ''}">© OpenStreetMap${M.sat ? ' · Copernicus' : ''}</a></div>${o.big ? '' : `<div class="rm-tools">${lvKey(r)}<button type="button" class="rm-zoom" data-mapzoom="${esc(r.id)}" aria-label="${esc(r.name)} 지형 지도 크게 보기">⤢ 크게 보기</button></div>`}${o.big ? '' : missNote(r, missing)}`;
}
/* 지도에 번호를 못 놓은 슬로프 중 열린 곳만 — '열린 슬로프 없음'으로 읽히지 않게 (닫힌 곳은 슬로프 표에 있음) */
function missNote(r, miss) {
  const L = (miss || []).filter((x) => slState(x) === 'open').sort((a, b) => a.k - b.k);
  return L.length ? `<p class="note-line rm-miss">지도에 없는 개방 슬로프: ${L.map((x) => esc(slCoded(r) ? x.name : `${x.k} ${x.name}`)).join(' · ')}</p>` : '';
}

/* ── 공식 슬로프맵 이미지·슬로프 제원 (static/slopeinfo.json — 각 리조트 사이트 표기, 2026-12-15 확인) ── */
let SLOPEINFO = null;
let OFFMARKS = null;
const offReady = fetch('offmarks.json').then((x) => (x.ok ? x.json() : null)).then((j) => { OFFMARKS = j; }).catch(() => {});
fetch('slopeinfo.json').then((x) => (x.ok ? x.json() : null)).then(async (j) => {
  await offReady;  // 지도 방향(mapOrient)은 두 파일이 다 있어야 맞음 — 먼저 그리면 '회전 없음'이 그 방문 내내 남음
  SLOPEINFO = j;
  if (j && state.data && String(state.view || '').startsWith('detail:')) route();
}).catch(() => {});
const specClean = (n) => String(n || '').replace(/\([^)]*\)/g, '');
function specFor(r, name) {
  const L = SLOPEINFO?.[r.id]?.specs; if (!L) return null;
  const k = slKey(specClean(name)), ws = (t) => String(t || '').replace(/\s+/g, '');
  return L.find((s) => ws(s.name) === ws(name))  // 괄호까지 같은 이름 먼저 (휘닉스 '익스트림 파크(킥커 존)' ≠ '(파크 존)')
    || L.find((s) => slKey(specClean(s.name)) === k)
    || L.find((s) => slKey(specClean(s.name)) === slKey(specClean(name).replace(/(상단|하단|중단)$/, '')))
    || L.find((s) => slMatch(slKey(specClean(s.name)), k));
}
function specLine(r, x) {
  const s = specFor(r, x.name);
  const n = (v, d = 0) => (Number.isInteger(v) ? v : +v.toFixed(d)).toLocaleString('ko-KR');
  const sp = (t) => String(t || '').replace(/\s+/g, '');
  // 이 행만의 제원이 아님: 같은 제원을 여러 행이 나눠 쓰고(무주 '이스턴 상단·하단' → '이스턴') 이름도 다름 → 구간 값처럼 보이지 않게.
  // 공식 구간 길이가 있으면 그것만(제원표 '이스턴' 374m 는 상단 360m·하단 396m 와 안 맞음), 없으면 '○○ 제원' 으로 출처 이름을 붙여서
  const part = !!s && sp(s.name) !== sp(x.name) && r.slopes.slopes.filter((y) => specFor(r, y.name) === s).length > 1;
  const parts = [];
  if (x.length_m) parts.push(`${n(x.length_m)}m`);  // 공식 홈페이지 구간 길이 (무주, 오늘 응답)
  else if (s?.length_m && !part) parts.push(`${n(s.length_m)}m`);
  if (s && !part) {
    if (s.vertical_m) parts.push(`표고차 ${n(s.vertical_m)}m`);
    if (s.width_m) parts.push(`폭 ${n(s.width_m)}m`);
    const g = s.avg_gradient_deg != null ? `${n(s.avg_gradient_deg, 1)}°` : s.avg_gradient_pct != null ? `${n(s.avg_gradient_pct, 1)}%` : null;
    const gm = s.max_gradient_deg != null ? `${n(s.max_gradient_deg, 1)}°` : s.max_gradient_pct != null ? `${n(s.max_gradient_pct, 1)}%` : null;
    if (g || gm) parts.push(`경사 ${g ? `평균 ${g}` : ''}${g && gm ? ' · ' : ''}${gm ? `최대 ${gm}` : ''}`);
  }
  const whole = part && !x.length_m ? [s.length_m ? `${n(s.length_m)}m` : '', s.vertical_m ? `표고차 ${n(s.vertical_m)}m` : ''].filter(Boolean).join(' · ') : '';
  const all = whole ? `<span class="sl-spec-all" title="구간 구분 없는 제원 — 이 구간만의 값이 아닙니다">${esc(s.name)} 제원 ${whole}</span>` : '';
  return parts.length || all ? `<div class="sl-spec">${parts.join(' · ')}${parts.length && all ? ' · ' : ''}${all}</div>` : '';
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
    const label = ks.length > 2 ? `${slNo(r, ks[0] + 1)}…` : ks.map((k) => slNo(r, k + 1)).join('·');
    const bw = Math.max(rr * 2, emOf(label) * fs + fs * 0.7);
    const x = f.x * w, y = f.y * h - (P.manual(f) ? rr * 2.1 : 0); // 라벨 위치 기록이면 라벨 위로 살짝 올림
    return `<g class="om-m ${st}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><title>${ks.map((k) => `${esc(slTag(r, k + 1))}${S[k].level ? ` (${esc(S[k].level)})` : ''} · ${lab[slState(S[k])]}`).join('\n')}</title><rect x="${-bw / 2}" y="${-rr}" width="${bw}" height="${rr * 2}" rx="${rr}"></rect><text text-anchor="middle" dy="${fs * 0.36}" style="font-size:${fs}px">${esc(label)}</text></g>`;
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
  // 화면용 사본(tools/offmaps.py, 폭 1400) — 화면 폭·밀도에 맞춰 고르게 하고, '크게 보기'는 원본
  const sm = im.local && im.local_sm && im.sm_width > 0 && im.width > im.sm_width
    ? `src="${hrefOf(im.local_sm)}" srcset="${hrefOf(im.local_sm)} ${Math.round(im.sm_width)}w, ${hrefOf(src)} ${Math.round(im.width)}w" sizes="(max-width: 900px) 100vw, 700px"` : '';
  const body = im.hotlink === false && !im.local
    ? `<div class="empty-state">리조트가 다른 사이트에서 이 지도 이미지를 띄우지 못하게 막아 두었습니다.<div class="ov-links"><a class="btn" href="${hrefOf(im.url)}" target="_blank" rel="noopener">공식 지도 이미지 열기 ↗</a></div></div>`
    : `<a class="om-img" href="${hrefOf(src)}" target="_blank" rel="noopener" title="크게 보기"><img ${sm || `src="${hrefOf(src)}"`} alt="${esc(r.name)} 공식 ${esc(im.label)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-omimg>${offMarksSVG(r, idx, 1000, Math.round(1000 * (im.height || 600) / (im.width || 1000)))}</a>`;
  const P = im.hotlink === false && !im.local ? null : offPlaces(r, idx);
  const marked = P && P.groups.size;
  const got = new Set(marked ? [...P.groups.values()].flat() : []);
  const unmarked = marked ? r.slopes.slopes.map((x, k) => ({ ...x, k: k + 1 })).filter((x) => !got.has(x.k - 1)) : [];
  const pdfs = (I.links || []).map((l) => ` · <a href="${hrefOf(l.url)}" target="_blank" rel="noopener">${esc(l.label)} (PDF) ↗</a>`).join('');
  // overlay_note: 바탕 그림 + 공식 경로 이미지 합성본이라는 설명(툴팁), line_key: 선 색의 뜻(지형 지도의 초록=개방과 헷갈리지 않게 화면에 표시)
  const ovn = im.line_key ? ` · ${esc(im.line_key)}` : '';
  return `${tabs}${body}${missNote(r, unmarked)}<p class="note-line" style="margin-top:.35rem"${im.overlay_note ? ` title="${esc(im.overlay_note)}"` : ''}>출처 ${esc(r.name)} · ${link}${pdfs}${ovn}</p>`;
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
  return `${slopeMapSVG(r)}${lvKey(r)}<p class="note-line" style="margin-top:.2rem">개략도 — 실제 위치와 다름</p>`;
}
/* 오늘 시간대별 운영 — 홈페이지가 직접 밝힌 값(비발디 시간대별 운영 여부, 휘닉스 운영 슬로프 시각). 오늘 받은 자료일 때만 */
const todaySessions = (r) => { const S = r.slopes; return S && !S.failed && S.sessions?.length && S.fetched_at?.slice(0, 10).replace(/-/g, '') === state.today ? S.sessions : null; };
/* ── 지도 크게 보기: 화면 전체 창에 같은 지도(번호·개방 표시 포함)를 넓게 — 스크롤로 이동, ＋/－ 로 확대 (외부 라이브러리 없음) ── */
let mapZoom = null;  // { el, ret, w, fit, max }
function openMapZoom(title, body, from, key = '') {
  closeMapZoom(false);
  const z = document.createElement('div');
  z.className = 'map-zoom'; z.id = 'map-zoom';
  z.setAttribute('role', 'dialog'); z.setAttribute('aria-modal', 'true'); z.setAttribute('aria-label', `${title} 크게 보기`);
  z.innerHTML = `<div class="mz-bar"><b>${esc(title)}</b><button type="button" class="btn" data-mzoom="-1" aria-label="축소">－</button><button type="button" class="btn" data-mzoom="1" aria-label="확대">＋</button><button type="button" class="btn" data-mzclose>닫기 ×</button></div>${key}<div class="mz-scroll"><div class="mz-fig"></div></div>`;
  const fig = $('.mz-fig', z);
  if (typeof body === 'string') fig.innerHTML = body; else fig.appendChild(body);
  mapZoom = { el: z, ret: focusKey(from) };
  document.body.appendChild(z);
  setInert(true, ['map-zoom']);
  const sc = $('.mz-scroll', z), im = $('img', fig);
  const vb = ($('svg', fig)?.getAttribute('viewBox') || `0 0 ${im?.naturalWidth || 4} ${im?.naturalHeight || 3}`).split(/\s+/).map(Number);
  const fit = Math.max(200, Math.min(sc.clientWidth, (sc.clientHeight * vb[2]) / (vb[3] || 1)));  // 창에 다 들어가는 폭
  Object.assign(mapZoom, { fit, w: Math.max(fit, Math.min(1000, sc.clientWidth * 3)), max: Math.max(fit, 1000) * 4 });
  fig.style.width = `${Math.round(mapZoom.w)}px`;
  sc.scrollLeft = (sc.scrollWidth - sc.clientWidth) / 2; sc.scrollTop = (sc.scrollHeight - sc.clientHeight) / 2;
  $('[data-mzclose]', z).focus();
}
function zoomMap(f) {
  const sc = $('.mz-scroll', mapZoom.el), fig = $('.mz-fig', mapZoom.el);
  const cx = (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth, cy = (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight;  // 보던 가운데 유지
  mapZoom.w = clamp(mapZoom.w * f, mapZoom.fit, mapZoom.max);
  fig.style.width = `${Math.round(mapZoom.w)}px`;
  sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2; sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2;
}
function closeMapZoom(restore = true) {
  if (!mapZoom) return false;
  const { el, ret } = mapZoom; mapZoom = null;
  el.remove(); setInert(false);
  if (restore) refocus(ret);
  return true;
}
function mapZoomClick(e) {
  const t = e.target;
  if (t.closest('[data-mzclose]')) { closeMapZoom(); return true; }
  const zb = t.closest('[data-mzoom]');
  if (zb) { zoomMap(+zb.dataset.mzoom > 0 ? 1.5 : 1 / 1.5); return true; }
  if (mapZoom) return false;
  // 지형 지도: 크게 보기 버튼 또는 지도 누르기
  const b = t.closest('[data-mapzoom]') || (t.closest('svg.rm') && $('[data-mapzoom]', t.closest('.rm-wrap').parentNode));
  if (b) {
    const r = state.data.resorts.find((x) => x.id === b.dataset.mapzoom), M = MAPS[b.dataset.mapzoom];
    if (r && M) openMapZoom(`${r.name} 지형 지도`, realMapSVG(r, M, { big: true, pxW: 1000 }), b, lvKey(r));
    return true;
  }
  // 공식 슬로프맵: 원본 이미지 대신 개방 표시가 있는 그대로 크게 (수정키 클릭은 원래대로 새 탭)
  const a = t.closest('a.om-img');
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
    e.preventDefault();
    const r = state.data.resorts.find((x) => x.id === a.closest('[data-offmapbox]')?.dataset.offmapbox);
    const fig = document.createElement('div'); fig.className = 'om-img';
    [...a.children].forEach((c) => fig.appendChild(c.cloneNode(true)));
    // 화면용 사본(1400px, srcset) 대신 원본(a.href) — 원본을 다 받은 뒤 바꿔 끼움 (느린 연결·오프라인에선 보던 사본 그대로)
    $$('img[srcset]', fig).forEach((im) => { im.src = $('img', a)?.currentSrc || im.src; im.removeAttribute('srcset'); im.removeAttribute('sizes'); const big = new Image(); big.onload = () => { im.src = big.src; }; big.src = a.href; });
    openMapZoom(`${r ? r.name : ''} 공식 슬로프맵`, fig, a);
    return true;
  }
  return false;
}
function hoursHTML(r) {
  const H = r.hours, ses = todaySessions(r);
  if (!H?.t?.length && !ses) return '';
  let today = '';
  if (ses) {
    const by = new Map();
    ses.forEach((x) => { if (!by.has(x.name)) by.set(x.name, []); by.get(x.name).push(x); });
    const tm = (x) => (x.from && x.to ? `${x.from_next ? '익일 ' : ''}${x.from}–${x.next ? '익일 ' : ''}${x.to}` : '운영');
    const chips = [...by].map(([k, L]) => { const on = L.filter((x) => x.open); return on.length
      ? `<span class="op-h on"><b>${esc(k)}</b> ${esc(on.map(tm).join(' · '))}${on.length > 1 ? ' <small>슬로프별</small>' : ''}</span>`
      : `<span class="op-h off"><b>${esc(k)}</b> 운영 안 함</span>`; }).join('');
    today = `<div class="op-hours op-today" aria-label="오늘 운영 시간대"><span class="op-lab">오늘 · 공식 현황 ${esc(r.slopes.fetched_at.slice(11, 16))}</span>${chips}</div>`;
  }
  if (!H?.t?.length) return today;
  const items = H.t.map(([k, v, n]) => `<span class="op-h${k === '정설' ? ' groom' : ''}"><b>${esc(k)}</b> ${esc(v)}${n ? ` <small>${esc(n)}</small>` : ''}</span>`).join('');
  const chk = /^\d{4}-\d{2}-\d{2}$/.test(H.checked || '') ? ` <small>${md(H.checked.replace(/-/g, ''))} 확인</small>` : '';
  return `${today}<div class="op-hours" aria-label="슬로프 운영시간"><span class="op-lab">${ses ? '기본 운영시간' : '운영시간표'}${chk}</span>${items}${H.note ? `<span class="op-note">${esc(H.note)}</span>` : ''}<a class="op-src" href="${hrefOf(H.src)}" target="_blank" rel="noopener" title="${esc(H.checked)} 공식 홈페이지 기준 — 시즌 중 바뀔 수 있음">운영시간 출처 ↗</a></div>`;
}
/* 슬로프 개수를 읽은 시각(fetched_at)이 운영시간표(OP_HOURS — 공식 홈페이지 표기, 수동 확인)의 어느 칸인지.
   '0/25면'이 정설·운영시간 밖이라서인지 알 수 있게. 표에 적힌 칸만 쓰고 '운영 중'이라고 단정하지 않음('운영표상').
   운영시간 외는 모든 칸을 읽었고 정설 말고 운영 칸이 있을 때만(하이원은 정설만 공개), '연장 시 23:00' 같은 연장 구간은 판단 안 함.
   개요·상세 모두 0면일 때만 표시 */
function opPhase(r) {
  const H = r.hours, at = r.slopes?.fetched_at;
  if (!H?.t?.length || !at || r.slopes.failed || !/T\d{2}:\d{2}/.test(at)) return null;
  const T = +at.slice(11, 13) * 60 + +at.slice(14, 16), hm = at.slice(11, 16);
  const toM = (h, m) => +h * 60 + +m;
  const slots = []; let all = true;
  H.t.forEach(([k, v, n]) => { const m = /^(\d{1,2}):(\d{2})–(\d{1,2}):(\d{2})$/.exec(v || ''); if (m) slots.push({ k, v, n, a: toM(m[1], m[2]), b: toM(m[3], m[4]) }); else all = false; });
  const inside = (a, b) => (a <= b ? T >= a && T < b : T >= a || T < b);  // 끝이 시작보다 이르면 자정 넘김 (24:00 = 1440)
  const src = `${hm} 수집 · 운영시간표(${H.checked || '확인일 미상'} 공식 홈페이지 확인)`;
  const hit = slots.find((x) => inside(x.a, x.b));
  if (hit) return { text: `운영표상 ${hit.k} 시간${hit.n ? ` (${hit.n})` : ''}`, tip: `${src} ${hit.k} ${hit.v}${hit.n ? ` · ${hit.n}` : ''}` };
  if (!all || !slots.some((x) => x.k !== '정설')) return null;
  if (slots.some((x) => { const e = /(\d{1,2}):(\d{2})/.exec(x.n || ''); return e && inside(x.b, toM(e[1], e[2])); })) return null;
  const next = [...slots].sort((x, y) => ((x.a - T + 1440) % 1440) - ((y.a - T + 1440) % 1440))[0];
  return { text: `운영표상 운영시간 외 · ${next.k} ${next.v.split('–')[0]}부터`, tip: `${src} — 어느 시간대에도 들지 않음` };
}
function slopeCardHTML(r) {
  const c = slopeSum(r), S = r.slopes;
  const link = r.url || S?.url;
  if (!c && slFailed(r)) {
    return `${hoursHTML(r)}<div class="empty-state"><b>${esc(slFailText(r))}</b><br>홈페이지 개편이나 장애로 6시간 넘게 읽지 못했습니다 — 임의의 상태를 표시하지 않습니다.
      ${link ? `<div class="ov-links"><a class="btn" href="${hrefOf(S.url || link)}" target="_blank" rel="noopener">공식 홈페이지에서 확인 ↗</a></div>` : ''}</div>`;
  }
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
      ${i === 0 ? `<th rowspan="${groups[lv].length}" scope="rowgroup"><span class="sl-mk ${lvCls(lv)}">${SL_MARK[lv] || ''}</span>${esc(lv)}</th>` : ''}
      <td>${slCoded(r) ? '' : `<span class="sl-no">${x.k}</span>`}${esc(x.name)}${x.note ? ` <span class="muted">· ${esc(x.note)}</span>` : ''}${specLine(r, x)}</td><td>${chip(x.day)}</td>${hasNight ? `<td>${chip(x.night)}</td>` : ''}</tr>`).join('')).join('');
  // 표 아래 한 줄: 실시간 현황이 아닌 곳의 기준, 홈페이지 기준일이 오늘이 아닐 때 그 날짜, 리조트 공지, 링크 (수집 시각은 카드 머리에)
  const foot = [
    S.basis === 'schedule' ? '<span class="badge stale" title="홈페이지가 슬로프별 운영 기간만 공개 — 오늘이 기간 안이면 OPEN">운영 일정 기준</span>'
      : S.basis === 'plan' ? '<span class="badge stale" title="홈페이지의 오늘 슬로프 운영 계획 — 리조트 사정으로 바뀔 수 있음">운영 계획 기준</span>' : '',
    S.board_date && !S.outdated && S.board_date.replace(/-/g, '') !== state.today ? `홈페이지 기준일 ${esc(S.board_date)}` : '',
    S.notice ? (S.notice_dated ? `<span class="dated" title="문구 속 날짜가 모두 지났습니다 — 리조트가 고치지 않은 예전 안내">리조트 문구(작성 당시): ${esc(S.notice)}</span>` : esc(S.notice)) : '',
    link ? `<a href="${hrefOf(S.url || link)}" target="_blank" rel="noopener">공식 홈페이지 ↗</a>` : '',
  ].filter(Boolean).join(' · ');
  const warn = S.outdated ? `<div class="banner-inline">홈페이지 화면 기준일이 ${esc(S.board_date)} 입니다(이번 시즌 미갱신). 표시된 값 대신 미확인으로 처리했습니다.</div>`
    : S.stale ? `<div class="banner-inline">이번 수집 실패 — ${S.fetched_at.slice(11, 16)} 자료</div>` : '';
  return `${warn}${hoursHTML(r)}<div class="counters">
      <div><div class="k">전체</div><div class="v">${c.total}</div></div>
      <div><div class="k"><i class="st-dot open"></i>개방</div><div class="v" style="color:var(--st-open)">${c.open}</div></div>
      <div><div class="k"><i class="st-dot closed"></i>미개방</div><div class="v">${c.closed}</div></div>
      <div><div class="k"><i class="st-dot unknown"></i>미확인</div><div class="v">${c.unknown}</div></div>
    </div>
    ${slBar(r, 'slope-bar')}
    <div class="sl-split"><div class="sl-col-map">
    ${(() => { const off = !!SLOPEINFO?.[r.id] && state.mapTab[r.id] === 'official'; return `${SLOPEINFO?.[r.id] ? `<div class="seg map-tabs" role="group" aria-label="지도 종류"><button type="button" data-maptab="${esc(r.id)}:terrain" aria-pressed="${!off}">지형 지도 (현황)</button><button type="button" data-maptab="${esc(r.id)}:official" aria-pressed="${off}">공식 슬로프맵</button></div>` : ''}
    <div class="sl-mapbox" data-slmap="${esc(r.id)}" ${off ? 'hidden' : ''}>${slopeMapBox(r)}</div>
    <div class="sl-offmap" data-offmapbox="${esc(r.id)}" ${off ? '' : 'hidden'}>${off ? officialMapHTML(r, state.mapTab[`${r.id}:i`] || 0) : ''}</div>`; })()}
    </div><div class="sl-col-list">
    <div class="sl-scroll"><table class="sl-table"><thead><tr><th>난이도</th><th>슬로프</th><th>주간</th>${hasNight ? '<th>야간</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>
    ${foot ? `<p class="note-line">${foot}</p>` : ''}${liftHTML(S, chip)}</div></div>`;
}
/* 리프트 운행 현황 — 슬로프와 같은 응답에서 읽은 공식 값(용평·곤지암·지산·웰리힐리, 무주는 운영 계획). 슬로프가 열려도 리프트가 서 있으면 못 감.
   lifts 없음 = 연동 안 된 곳(표시 안 함) / null = 읽기 실패(따로 알림) */
function liftHTML(S, chip) {
  const L = S.lifts;
  if (L === null) return '<p class="note-line">리프트 운행 현황을 읽지 못했습니다 — 공식 홈페이지에서 확인하세요.</p>';
  if (!Array.isArray(L) || !L.length) return '';
  const night = L.some((x) => x.night != null), plan = S.basis === 'plan';
  const on = L.filter((x) => x.day === 'open' || x.night === 'open').length;
  const known = L.some((x) => x.day != null || x.night != null);
  const sum = known ? `리프트 ${on}/${L.length}기 ${plan ? '운행 계획' : '운행'}` : `리프트 ${L.length}기 · 상태 미확인`;
  return `<details class="lift-list"><summary>${sum}</summary>
    <table class="sl-table lift-table"><thead><tr><th>리프트</th><th>${night ? '주간' : '운행'}</th>${night ? '<th>야간</th>' : ''}</tr></thead><tbody>
    ${L.map((x) => `<tr class="${slState(x)}"><td>${esc(x.name)}${x.note ? ` <span class="muted">· ${esc(x.note)}</span>` : ''}</td><td>${chip(x.day)}</td>${night ? `<td>${chip(x.night)}</td>` : ''}</tr>`).join('')}</tbody></table></details>`;
}

/* 하루 상세 — 주간 목록에서 누른 날짜 줄 아래에 펼쳐짐 */
function dailyHTML(r, sel) {
  const d = dayRec(r, sel);
  const sun = sunTimes(r.lat, r.lon, sel);
  const g = (k, v, u) => `<div><span class="k">${k}</span><span class="v ${v == null ? 'na' : ''}">${v == null ? '미제공' : `${v}<small>${u}</small>`}</span></div>`;
  const tn = d.today ? todayTmNote(d) : { short: '', tip: '' };
  const pf = todayFrom(d), pu = pf != null ? ` · ${pf}시 이후` : '';  // 오늘: 남은 시간 예보만 합친 값
  const body = `<div class="dd-grid">
        ${g('최저 / 최고', isNum(d.tmx) || isNum(d.tmn) ? `<span title="${esc(tn.tip)}">${deg(d.tmn)} / ${deg(d.tmx)}</span>${tn.short ? ` <small class="muted">${tn.short}</small>` : ''}` : null, '')}
        ${g('강수량', isNum(d.pcp) ? dq(d, 'pcp') : d.pcpC ? CODE_TXT.pcp[d.pcpC] : null, (!isNum(d.pcp) && d.pcpC ? 'mm/h' : 'mm') + pu)}
        ${g('신적설', isNum(d.snow) ? dq(d, 'snow') : d.snoC ? CODE_TXT.sno[d.snoC] : null, (!isNum(d.snow) && d.snoC ? 'cm/h' : 'cm') + pu)}
        ${g('강수확률', isNum(d.pop) ? d.pop : null, '%')}
        ${g('최대풍속', isNum(d.wmax) ? fmt(d.wmax) : d.wsdC ? CODE_TXT.wsd[d.wsdC] : null, `m/s${pu}`)}
        ${g('일출 · 일몰', `${sun.rise} · ${sun.set}`, '')}
      </div>
      <div class="dd-halves"><div>${wxIcon(d.wf_am, '오전')}<span>오전 <b>${halfWf(d, 'am')}</b>${isNum(d.pop_am) ? ` · ${d.pop_am}%` : ''}</span></div><div>${wxIcon(d.wf_pm, '오후')}<span>오후 <b>${halfWf(d, 'pm')}</b>${isNum(d.pop_pm) ? ` · ${d.pop_pm}%` : ''}</span></div>
      <div>${kindBadge(d.kind)}</div></div>`;
  const plan = planOf(r, sel);
  return `${body}${plan ? `<p class="note-line">슬로프 ${esc(plan.text)}</p>` : ''}`;
}

/* 이번 갱신에서 중기예보를 못 받아 직전 발표(48시간 이내)를 쓴 경우에만 알림 */
function midFcHTML(r) {
  const M = r.mid_fc; if (!M?.cached || !/^\d{12}$/.test(M.tmfc || '')) return '';
  return `<span class="mid-fc"><span class="badge stale" title="이번 갱신에서 중기예보를 받지 못해 직전 발표(48시간 이내)를 표시">중기예보 이전 발표분 (${mdhm(M.tmfc)})</span></span>`;
}
/* 펼친 날짜 — 날짜마다 따로 열고 닫음. 같은 스키장을 다시 그릴 때는 그대로 두고, 새로 열면 주소(#/r/<id>/<ymd>)의 날짜만 */
let wkOpen = { id: '', days: new Set() };
function toggleDay(row) {
  const { id } = parseRoute(), ymd = row.dataset.day, r = state.data.resorts.find((x) => x.id === id), box = row.nextElementSibling;
  if (!r || !box) return;
  const on = !wkOpen.days.has(ymd);
  if (on) { wkOpen.days.add(ymd); box.innerHTML = dailyHTML(r, ymd); } else wkOpen.days.delete(ymd);
  row.setAttribute('aria-expanded', String(on));
  box.hidden = !on;
  // 주소에는 마지막으로 펼친 날짜 (다시 그리지 않음 — 재생 중인 웹캠·스크롤 유지, 뒤로 가기에 날짜마다 쌓이지 않게 replaceState)
  const last = [...wkOpen.days].pop();
  history.replaceState(history.state, '', `#/r/${id}${last ? `/${last}` : ''}`);
}
function weeklyHTML(r) {
  const days = (r.weekly || []).map((w) => dayRec(r, w.date));
  const vals = days.flatMap((d) => [d.tmn, d.tmx]).filter(isNum);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pos = (v) => ((v - lo) / (hi - lo || 1)) * 100;
  return `<div class="wk-list">${days.map((d) => {
    if (d.kind === 'none') return `<div class="wk-row none"><div class="d ${isWe(d.date) ? 'we' : ''}">${d.today ? '오늘' : dayLabel(d.date)}</div><div class="na-msg">${d.today ? '오늘 남은 예보 없음 · 다음 갱신 때 표시' : r.mid_fc ? '예보 미제공 · 다음 중기예보 발표 후 표시' : '예보 미제공 · 이번 갱신에서 중기예보를 받지 못함'}</div></div>`;
    const l = isNum(d.tmn) ? pos(d.tmn) : 0, h = isNum(d.tmx) ? pos(d.tmx) : 100;
    // 바람: 강풍 주의(≥10)·운휴 위험(≥14)은 경고색 + 기호 (개요 칩·날짜별 목록과 같은 기준)
    const wv = isNum(d.wmax) ? d.wmax : null, wWarn = (wv ?? 0) >= 10 || (wv == null && d.wsdC === 3);
    const wTxt = isNum(wv) ? `${wv >= 14 ? '⚠ ' : wv >= 10 ? '≋ ' : ''}${fmt(wv, 0)}m/s` : d.wsdC ? `${d.wsdC === 3 ? '≋ ' : ''}${CODE_TXT.wsd[d.wsdC]}m/s` : '바람 —';
    const wTitle = d.wsdC ? `${CODE_WORD.wsd[d.wsdC]} · 3시간 간격 범주` : wv >= 14 ? '운휴 위험 — 최대풍속 14m/s 이상' : wv >= 10 ? '강풍 주의 — 최대풍속 10m/s 이상' : '';
    // 중기예보 날은 적설·풍속을 원래 주지 않음 → 칸을 비우고 이유는 줄 툴팁에 (0 으로 보이지 않게)
    const cells = d.kind === 'mid' ? '<div class="m"></div><div class="m wind"></div>'
      : `<div class="m ${(isNum(d.snow) && (d.snow > 0 || d.snowLt)) || d.snoC ? 'snow' : isNum(d.snow) ? '' : 'na'}" ${d.snoC ? `title="${esc(CODE_WORD.sno[d.snoC])} · 3시간 간격 범주"` : d.snowLt || d.snowGe ? `title="${esc(ltNote(d.snowLt, 'cm', d.snowGe))}"` : ''}>${isNum(d.snow) ? `❄ ${dq(d, 'snow')}cm` : d.snoC ? `❄ ${CODE_TXT.sno[d.snoC]}cm/h` : '❄ —'}</div>
      <div class="m wind ${isNum(wv) || d.wsdC ? '' : 'na'}${wWarn ? ' wind-warn' : ''}"${wTitle ? ` title="${esc(wTitle)}"` : ''}>${wTxt}</div>`;
    const pf = todayFrom(d);  // 오늘: 남은 시간 예보만 합친 값
    const on = wkOpen.days.has(d.date);
    return `<div class="wk-row" data-day="${d.date}" role="button" tabindex="0" aria-expanded="${on}" aria-controls="wkd-${d.date}"${pf != null ? ` title="${esc(partNote(pf))}"` : d.kind === 'mid' ? ' title="중기예보 — 적설·풍속은 제공되지 않음"' : ''}>
      <div class="d ${isWe(d.date) || HOLIDAYS[d.date] ? 'we' : ''}">${d.today ? '오늘' : dayLabel(d.date)}${HOLIDAYS[d.date] ? `<small>${HOLIDAYS[d.date]}</small>` : ''}${pf != null ? `<small>${pf}시 이후 합계</small>` : ''}${(() => { const p = planOf(r, d.date); return p ? `<small class="plan" title="${esc(p.text)}">슬로프 계획 ${p.n}면</small>` : ''; })()}</div>
      <div class="ic">${wxIcon(d.wf_am, '오전')}${wxIcon(d.wf_pm, '오후')}</div>
      <div class="m pop ${isNum(d.pop) ? '' : 'na'}">${isNum(d.pop) ? `☂ ${d.pop}%` : '☂ —'}</div>
      ${cells}
      <div class="rbar"><span class="lo">${deg(d.tmn)}</span><span class="track"><span class="fill" style="left:${l}%;right:${100 - h}%;background:linear-gradient(90deg, ${tColor(d.tmn)}, ${tColor(d.tmx)})"></span></span><span class="hi">${deg(d.tmx)}</span></div>
    </div><div class="wk-det" id="wkd-${d.date}"${on ? '' : ' hidden'}>${on ? dailyHTML(r, d.date) : ''}</div>`;
  }).join('')}</div>`;
}

function calendarHTML(r) {
  const lastW = (r.weekly || []).filter((w) => w.src).map((w) => w.date).sort().pop();  // 18시 발표 뒤엔 10일차까지 — 주간 목록과 같은 날까지
  const first = addDays(state.today, -30), last = lastW && lastW > addDays(state.today, 9) ? lastW : addDays(state.today, 9);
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
      if (isNum(d.snow) && (d.snow > 0 || d.snowLt)) x.push(`<span class="snow">❄${dq(d, 'snow')}cm</span>`);
      else if (d.snoC) x.push(`<span class="snow" title="${esc(CODE_WORD.sno[d.snoC])}">❄${CODE_TXT.sno[d.snoC]}cm/h</span>`);
      if (d.kind === 'obs' && d.pcp > 0) x.push(`<span>${fmt(d.pcp)}mm</span>`);
      if (d.kind !== 'obs' && isNum(d.pop)) x.push(`<span>☂${d.pop}%</span>`);
      if (d.kind === 'obs' && isNum(d.sd)) x.push(`<span>적설 ${fmt(d.sd, 0)}cm</span>`);
      body = `<div class="ci">${ic}</div><div class="ct"><span class="lo">${deg(d.tmn)}</span><span class="sl">/</span><span class="hi">${deg(d.tmx)}</span></div><div class="cx">${x.join('')}</div>`;
    } else if (!out) body = `<div class="na">${ymd < state.today ? '기록 없음' : '예보 미제공'}</div>`;
    cells += `<div class="${cls}" ${!out && d.kind !== 'none' ? `data-cal="${ymd}" tabindex="-1" role="button" aria-label="${esc(`${dayLabel(ymd)}${hol ? ` ${hol}` : ''}${ymd === state.today ? ' 오늘' : ''}: ${dayText(r, d)}, 상세 보기`)}"` : ''} style="--c:${out ? 'transparent' : tColor(d.tavg ?? (isNum(d.tmn) && isNum(d.tmx) ? (d.tmn + d.tmx) / 2 : null))}" title="${dayLabel(ymd)}${hol ? ` · ${hol}` : ''}${out ? '' : ` · ${KIND_LABEL[d.kind]}`}${!out && todayFrom(d) != null ? ` · 강수·적설은 ${todayFrom(d)}시 이후 예보만` : ''}">
      <div class="cd"><span>${+ymd.slice(6) === 1 || ymd === start ? `${+ymd.slice(4, 6)}/` : ''}${+ymd.slice(6)}</span>${ymd === state.today ? '<b>오늘</b>' : hol ? `<span>${hol}</span>` : ''}</div>${body}</div>`;
  }
  return `<div class="cal">${['월', '화', '수', '목', '금', '토', '일'].map((w, i) => `<div class="cal-h ${i >= 5 ? 'we' : ''}">${w}</div>`).join('')}${cells}</div>
    <div class="mx-legend"><span class="scale">${TBINS.map((b) => `<span><i style="background:${bgOf(b.c)}"></i>${b.l}</span>`).join('')}</span><span>일평균 기온(°C)</span></div>`;
}

/* 예보 지점 표기 — '지금'·시간별 값은 베이스 부근 좌표의 5km 격자 값 (정상 값 아님, 기온감률로 환산하지 않음) */
function gridNote(r) {
  const el = isNum(r.coord_elev) ? `(해발 약 ${Math.round(r.coord_elev / 10) * 10}m)` : '';  // 좌표 지점 고도 — 예전 자료엔 없음
  const same = state.data.resorts.filter((x) => x.id !== r.id && x.nx === r.nx && x.ny === r.ny).map((x) => esc(shortName(x.name)));
  return `예보 지점: 스키장 베이스 부근 좌표${el}의 기상청 5km 격자 — ${isNum(r.top) ? `정상(해발 ${r.top}m)과` : '정상부와'} 기온·바람이 다를 수 있음${same.length ? ` · 같은 격자: ${same.join('·')}` : ''}`;
}
// 중기예보(4일째~)는 격자가 아니라 예보구역 — 기온 예보 지점 이름 (server.py RESORTS mid 주석과 같은 코드표)
const MID_REG = { '11D20201': '대관령', '11D10502': '정선', '11D20301': '태백', '11D10302': '홍천', '11D10301': '춘천', '11D10401': '원주', '11B20701': '이천', '11B20601': '수원', '11F10201': '전주', '11D10503': '평창', '11D10402': '횡성', '11B20702': '경기 광주', '11F10302': '무주' };
const fcSrcNote = (r) => `단기예보 5km 격자${r.mid_reg ? ` · 중기예보 ${MID_REG[r.mid_reg] ? `${MID_REG[r.mid_reg]} 예보구역` : '지역 예보구역'}` : ''}`;
/* 관측소 실측 — 스키장 값이 아님: 관측소 이름·거리·고도를 붙여 따로. 없는 값은 '—'·'기록 없음' (0 으로 안 채움).
   가까운 관측소(near, 매분자료)가 있으면 그것, 못 받았으면 ASOS(station) 값을 그 이름으로.
   풍향 0 = 정온(북풍은 360) → 방위 안 붙임 */
function stnObsHTML(r) {
  const nr = r.near?.obs ? r.near : null, st = nr || r.station, ob = nr ? nr.obs : r.obs;
  if (!st) return '';
  const day = ob?.tm && ob.tm.slice(0, 8) !== state.today ? `${md(ob.tm.slice(0, 8))} ` : '';
  const head = `${esc(st.name)} 관측소 실측${ob?.tm ? ` ${day}${esc(hhmm(ob.tm))}` : ''}${ob?.stale ? ' · 이전 관측' : ''} <small>약 ${st.dist_km}km · 해발 ${st.elev}m</small>`;
  if (!ob) return `<div class="stn-obs"><div class="h">${head}</div><div class="vals"><span class="na">관측 미확인 — 이번 갱신에서 관측 자료를 받지 못함</span></div></div>`;
  const na = (t, why) => `<b class="na" title="${esc(why)}">${t}</b>`;
  const gust = isNum(ob.gst_ws) ? `<b>${fmt(ob.gst_ws)}</b>m/s${ob.gst_tm ? ` (${esc(ob.gst_tm.slice(0, 2))}:${esc(ob.gst_tm.slice(2, 4))})` : ''}`
    : ob.gst_ws === null ? na('기록 없음', '이 시각 관측에 돌풍(순간풍속) 기록이 없음') : na('—', '돌풍 자료 없음 (이전 형식 관측 자료)');
  const last = nr ? `<span title="최근 10분 동안의 최대 순간풍속">순간풍속</span> ${isNum(ob.ws_ins) ? `<b>${fmt(ob.ws_ins)}</b>m/s` : na('—', '순간풍속 결측')}` : `돌풍 ${gust}`;
  return `<div class="stn-obs"><div class="h">${head}</div><div class="vals">
    <span>기온 ${isNum(ob.ta) ? `<b>${signed(ob.ta)}°</b>` : na('—', '기온 결측')}</span>
    <span>바람 ${isNum(ob.ws) ? `<b>${fmt(ob.ws)}</b>m/s${ob.ws > 0 && ob.wd > 0 ? ` ${dirName(ob.wd)}` : ''}` : na('—', '풍속 결측')}</span>
    <span>습도 ${isNum(ob.hm) ? `<b>${fmt(ob.hm, 0)}</b>%` : na('—', '습도 결측')}</span>
    <span>${last}</span></div></div>`;
}

function renderDetail(id, selDay, keep = false) {
  const el = $('#view-detail');
  const r = state.data.resorts.find((x) => x.id === id);
  if (!r) { el.innerHTML = '<div class="state">스키장을 찾을 수 없습니다. <a href="#/">← 개요로</a></div>'; return; }
  const o = r.now, st = snowStn(r), ob = st.obs;  // st·ob: 적설 칸
  if (!keep || wkOpen.id !== id) wkOpen = { id, days: new Set() };
  if (selDay && r._week[selDay]) wkOpen.days.add(selDay);
  const fl = feels(o.tmp, o.wsd);
  const wf = nowWf(r);
  const hi = dayRec(r, state.today);
  const tn = todayTmNote(hi);
  const sun = sunTimes(r.lat, r.lon, state.today);
  const sm = smText(r);
  el.innerHTML = `
    <a class="back" href="#/">← 전체 스키장</a>
    <div class="card ov-band">
      <section>
        <div class="eyebrow">${esc(r.region)}</div>
        <h1 class="ov-name">${esc(r.name)}</h1>
        <div class="chips">${chipsHTML(r, false) || (wrnLive(r).length || wrnUnknown(r) ? '' : '<span class="chip">— 특이 기상 없음</span>')}</div>
        ${wrnDetailHTML(r)}
        <div class="ov-links">
          <button class="btn fav ${state.favs.has(r.id) ? 'on' : ''}" type="button" data-fav="${r.id}" aria-pressed="${state.favs.has(r.id)}">★ ${state.favs.has(r.id) ? '즐겨찾기됨' : '즐겨찾기'}</button>
          <button class="btn" type="button" data-share="${esc(r.id)}" title="이 스키장 주소 공유·복사">공유</button>
          ${r.url ? `<a class="btn" href="${hrefOf(r.url)}" target="_blank" rel="noopener">공식 홈페이지 ↗</a>` : ''}
        </div>
      </section>
      <section>
        <div class="eyebrow" title="${gridNote(r)}">${o.approx ? `지금 · <span class="badge stale" title="초단기실황을 받지 못해 지금 시각 이후 가장 가까운 단기예보 값을 표시">실황 수신 실패 — 예보값${o.approx_t ? ` ${esc(o.approx_t.slice(8, 10))}시` : ''}</span>` : `지금 · 기상청 격자 실황 ${hhmm(r.bases.ncst)}`}${state.data.demo ? ' · <span class="badge demo">DEMO</span>' : ''}${r.stale_at ? ` · <span class="badge stale">이전 자료 ${r.stale_at.slice(11, 16)}</span>` : ''}</div>
        <div class="now-row" style="margin-top:.4rem">
          ${wxIcon(wf) || ''}
          <div class="now-temp">${signed(o.tmp)}<small>°C</small></div>
          <div class="now-side"><span>체감 <b>${signed(fl, 0)}°</b></span><span>${esc(wf || '—')}</span><span title="${esc(tn.tip)}">오늘 ${deg(hi.tmn)} / ${deg(hi.tmx)}${tn.short ? ` <small class="muted">(${tn.short})</small>` : ''}</span></div>
        </div>
        <div class="now-meta">
          <div><span class="k">바람</span><span class="v">${fmt(o.wsd)} m/s ${dirName(o.vec)}</span></div>
          <div><span class="k">습도</span><span class="v">${fmt(o.reh, 0)}%</span></div>
          <div><span class="k" style="word-break:keep-all">인공제설 기온 · 72시간 중</span><span class="v ${sm.na ? 'na' : ''}" title="${esc(sm.why)}">${sm.na ? sm.na : `${sm.v}<small>${sm.u}</small>`}</span></div>
          <div><span class="k">일출·일몰</span><span class="v">${sun.rise}–${sun.set}</span></div>
        </div>
        ${stnObsHTML(r)}
      </section>
      <section class="slope-sum">
        <div class="eyebrow">슬로프 개방${basisTag(r.slopes)}${r.slopes?.stale && r.slopes.fetched_at ? ` <span class="badge stale" title="이번 수집 실패 — 앞서 받은 자료">${esc(r.slopes.fetched_at.slice(11, 16))} 자료</span>` : ''}</div>
        ${(() => { const c = slopeSum(r); return c && c.state !== 'unknown'
    ? `<div class="big" style="margin-top:.4rem">${c.open} <small>/ ${c.total}면 · ${SL_STATE_LABEL[c.state]}${c.night ? ` · 야간 ${c.night}면` : ''}</small></div>${slBar(r, 'slope-bar')}${(() => { const ph = c.open ? null : opPhase(r); return ph ? `<div class="sl-phase-d" title="${esc(ph.tip)}">${esc(ph.text)}</div>` : ''; })()}`
    : `<div class="big" style="margin-top:.4rem">— <small>${c ? (r.slopes.outdated ? '홈페이지 미갱신' : '미확인') : slFailed(r) ? '수집 실패' : '미연동'}</small></div><div class="slope-bar">${'<i></i>'.repeat(12)}</div>`; })()}
        <div class="sd-line">
          <div class="eyebrow">적설 · ${esc(st.name)} 관측소 ${ob?.tm ? `${md(ob.tm.slice(0, 8))} ${hhmm(ob.tm)}` : ''}${ob?.stale ? ' · 이전 관측' : ''}</div>
          <div class="v">${isNum(ob?.sd) ? `${sdTxt(ob.sd)}<small> cm${ob.day > 0 ? ` · 오늘 +${fmt(ob.day)}` : ''}</small>` : `<small>${ob ? '적설 기록 없음' : '관측 미확인'}</small>`}</div>
          <div class="muted" style="font-size:.7rem">약 ${st.dist_km}km · 해발 ${st.elev}m</div>
        </div>
      </section>
    </div>

    <div class="g12 sec" style="margin-top:1rem">
      <div class="card pad span-12"><div class="card-h"><h3>슬로프 운영 현황</h3><span class="right eyebrow">${r.slopes?.fetched_at ? `${md(r.slopes.fetched_at.slice(0, 10).replace(/-/g, ''))} ${r.slopes.fetched_at.slice(11, 16)} 기준` : slFailed(r) ? '수집 실패' : '미연동'}</span></div>${slopeCardHTML(r)}</div>
      <div class="card pad span-12"><div class="card-h"><h3>초단기 강수 예측</h3><span class="right eyebrow">향후 6시간</span></div>${nowcastHTML(r)}</div>
    </div>

    ${webcamHTML(r)}

    <div class="sec"><div class="sec-h"><h2>시간별</h2></div>
      <div class="card pad">${hourlyHTML(r)}</div></div>

    <div class="sec"><div class="sec-h"><h2 title="${esc(fcSrcNote(r))}">주간</h2>${midFcHTML(r)}</div>
      <div class="card pad">${weeklyHTML(r)}</div></div>

    <div class="sec"><div class="sec-h"><h2>월간</h2></div>
      <div class="card pad">${calendarHTML(r)}</div></div>

    <div class="sec"><div class="sec-h"><h2>셔틀버스</h2></div>
      <div class="card pad"><div data-near="shuttle"></div></div></div>

    <div class="sec"><div class="sec-h"><h2>맛집</h2></div>
      <div class="card pad"><div data-near="food"></div></div></div>`;
  initRove(el); secNav(el); nearMount(r);
}
/* ───────────────────────── 나눠 둔 화면 (카풀 · 게임 · 셔틀·맛집) ─────────────────────────
   날씨만 보는 사람은 받지 않게 따로 둔 파일. 버전은 app.js 와 같이 붙임(?v=) */
const parts = {};
const part = (f, name) => (parts[f] ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = `${f}.js${APP_V ? `?v=${APP_V}` : ''}`; s.async = true;
  const fail = () => { delete parts[f]; s.remove(); no(new Error(f)); };
  s.onload = () => (window[name] ? ok(window[name]) : fail());
  s.onerror = fail;
  document.head.appendChild(s);
}));
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* 아래 방법으로 */ }
  const a = Object.assign(document.createElement('textarea'), { value: t }), f = document.activeElement;
  a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* 못 함 */ }
  a.remove(); f?.focus?.({ preventScroll: true });
  return ok;
}
const kstMin = () => { const t = kstNow(); return +t.slice(8, 10) * 60 + +t.slice(10, 12); };
function nearMount(r) {
  const v = $('#view-detail');
  const go = (N) => {
    if (!$('[data-near]', v) || parseRoute().id !== r.id) return;
    N.mount(v, r, { now: () => ({ ymd: kstNow().slice(0, 8), min: kstMin() }), isHol: (d) => !!HOLIDAYS[d], mapId: state.data.maps_id, short: shortName(r.name) });
  };
  if (window.SWNear) { go(window.SWNear); return; }  // 이미 받아 뒀으면 바로 끼움 — 늦게 끼우면 페이지가 잠깐 짧아져 스크롤·포커스가 밀림
  const boxes = $$('[data-near]', v);
  boxes.forEach((b) => { b.innerHTML = '<div class="muted">불러오는 중…</div>'; });
  part('near', 'SWNear').then(go).catch(() => boxes.forEach((b) => {
    b.innerHTML = '<div class="empty-state">자료를 불러오지 못했습니다. <button type="button" class="btn">다시 시도</button></div>';
    $('button', b).addEventListener('click', () => nearMount(r), { once: true });
  }));
}
let places = null;
async function renderPart(view, prev) {
  const el = $(`#view-${view}`), gone = () => parseRoute().view !== view, fk = focusKey(document.activeElement);
  // 이 화면은 나중에 채워짐 → 그새 포커스를 잃었으면 누른 요소(게임 탭 등)나 제목으로
  const back = () => { const a = document.activeElement; if (prev && (!a || a === document.body || a.id === 'main' || !a.isConnected)) { if (!fk || !refocus(fk)) focusHead(view); } };
  if (!el.firstChild) el.innerHTML = '<div class="state">불러오는 중…</div>';
  try {
    if (view === 'games') { const G = await part('games', 'SWGames'); if (gone()) return; G.mount(el, { copy: copyText, carpool: () => part('carpool', 'SWCarpool'), resorts: state.data.resorts.map((r) => ({ id: r.id, name: r.name })) }, parseRoute().sub); back(); return; }
    const [C, list] = await Promise.all([part('carpool', 'SWCarpool'), places || fetch('places.json').then((x) => { if (!x.ok) throw new Error(`HTTP ${x.status}`); return x.json(); })]);
    places = list;
    if (gone()) return;
    C.mount(el, { places, tid: parseRoute().sub, today: state.today, copy: copyText, resorts: state.data.resorts.map((r) => ({ id: r.id, name: r.name, alias: [shortName(r.name), ...(RESORT_ALIAS[r.id] || [])], lat: r.lat, lon: r.lon })) });
    back();
  } catch { if (!gone()) el.innerHTML = '<div class="state err">화면을 불러오지 못했습니다. <button class="btn" type="button" data-reload>새로고침</button></div>'; }
}
const RESORT_ALIAS = { yongpyong: ['모나파크'], phoenix: ['휘팍', '휘닉스파크'], welli: ['웰팍', '성우'], vivaldi: ['대명', '비발'], elysian: ['엘리시안', '강촌'], muju: ['덕유산'], o2: ['오투리조트', 'O2'], jisan: ['지산포레스트'] };
/* 모바일 상세: 긴 화면의 섹션 바로가기 (섹션 순서·구성은 그대로 — 제목에서 자동으로 만듦).
   href="#…" 는 해시 라우터가 화면 이동으로 읽으므로 버튼 + 스크롤. 지금 보는 섹션은 aria-current */
const SEC_HEADS = '.card-h h3, .sec-h h2';
const SEC_SHORT = { '슬로프 운영 현황': '슬로프', '초단기 강수 예측': '강수', '실시간 웹캠': '웹캠' };
function secNav(el) {
  const hs = $$(SEC_HEADS, el), band = $('.ov-band', el);
  if (hs.length < 3 || !band) return;
  band.insertAdjacentHTML('afterend', `<nav class="sec-nav" aria-label="이 페이지 섹션 바로가기">${hs.map((h, i) => `<button type="button" data-jump="${i}">${esc(SEC_SHORT[h.textContent.trim()] || h.textContent.trim())}</button>`).join('')}</nav>`);
  secSpy();
}
function jumpTo(i) {
  const v = $('#view-detail'), h = $$(SEC_HEADS, v)[+i]; if (!h) return;
  const hdr = $('header'), nav = $('.sec-nav', v);
  const off = (getComputedStyle(hdr).position === 'sticky' ? hdr.offsetHeight : 0) + (nav?.offsetHeight || 0) + 8;
  scrollTo({ top: (h.closest('.card, .sec') || h).getBoundingClientRect().top + scrollY - off, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  h.tabIndex = -1; h.focus({ preventScroll: true });
}
function secSpy() {
  const v = $('#view-detail'), nav = $('.sec-nav', v);
  if (!nav || v.hidden || !nav.offsetParent) return;
  const lim = nav.getBoundingClientRect().bottom + 24;
  let cur = -1;
  $$(SEC_HEADS, v).forEach((h, i) => { if ((h.closest('.card, .sec') || h).getBoundingClientRect().top <= lim) cur = i; });
  $$('button', nav).forEach((b) => { if (+b.dataset.jump === cur) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  const b = $('button[aria-current]', nav);
  if (b && (b.offsetLeft < nav.scrollLeft || b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth)) nav.scrollLeft = b.offsetLeft - 12;
}
let spyRaf = 0;
addEventListener('scroll', () => { if (!spyRaf) spyRaf = requestAnimationFrame(() => { spyRaf = 0; secSpy(); }); }, { passive: true });
/* 실제 헤더 높이(화면 폭에 따라 1~3줄) → 섹션 바로가기가 헤더 바로 아래에 붙도록 */
if (window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--hdr-h', `${$('header').offsetHeight}px`)).observe($('header'));


/* ───────────────────────── 실시간 웹캠 ─────────────────────────
   클릭할 때만 스트림을 불러온다(리조트 CDN 부담). Safari·iOS 등 기본 HLS 지원 브라우저는 <video> 로,
   그 외에는 hls.js 를 그때 한 번만 불러온다. HTTP 전용·전용 플레이어 카메라는 공식 페이지 링크만. */
const HLS_JS = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js';
const HLS_SRI = 'sha384-V5ruNBgmYcC3SJRUQeNykAAAgde5gOFq/Hu0CZj7bygDP0yRIhkvX8+w0u/7mRvr';
const CAM_MAX_MS = 5 * 60 * 1000;
let camState = { cams: [], page: '', hls: null, timer: 0, gen: 0, limited: false, wait: false };  // wait = 재생을 준비하는 중(hls.js·영상 주소를 받는 동안)
function webcamHTML(r) {
  const W = r.webcams;
  if (!W) return '';
  camState = { ...camState, cams: W.cams || [], page: W.page };
  const live = camState.cams.map((c, i) => ({ ...c, i })).filter((c) => c.mode !== 'page');
  const off = camState.cams.filter((c) => c.mode === 'page');
  const link = `<a href="${hrefOf(W.page)}" target="_blank" rel="noopener">공식 웹캠 페이지 ↗</a>`;
  const body = live.length
    ? `<div class="cam-stage" id="cam-stage" hidden></div>
       <div class="cam-list" role="group" aria-label="${esc(r.name)} 웹캠 선택">${live.map((c) => `<button type="button" class="cam-btn" data-cam="${c.i}" aria-pressed="false">${c.mode === 'youtube' ? '▶ ' : ''}${esc(c.name)}</button>`).join('')}</div>`
    : `<div class="empty-state"><b>이 사이트 안에서는 재생할 수 없습니다.</b><br>${esc(W.note || '공식 페이지에서만 제공')}
       <div class="ov-links"><a class="btn" href="${hrefOf(W.page)}" target="_blank" rel="noopener">공식 웹캠 페이지에서 보기 ↗</a></div></div>`;
  const offLinks = off.some((c) => c.link);
  const offList = !off.length ? '' : offLinks
    ? `<div class="cam-list" style="margin-top:.8rem">${off.map((c) => (c.link ? `<a class="cam-btn" href="${hrefOf(c.link)}" target="_blank" rel="noopener">${esc(c.name)} ↗</a>` : `<span class="cam-btn off">${esc(c.name)}</span>`)).join('')}</div>`
    : `<p class="note-line">${live.length ? '공식 페이지에서만 볼 수 있는 카메라' : '카메라 위치'} ${off.length}대: ${off.map((c) => esc(c.name)).join(' · ')}</p>`;
  return `<div class="sec" id="webcam"><div class="sec-h"><h2>실시간 웹캠</h2></div>
    <div class="card pad">${body}${offList}
      ${live.length ? `<p class="note-line">${link}</p>` : ''}</div></div>`;
}
function stopCam() {
  camState.gen++;  // 아직 불러오는 중이던 재생도 취소 — 화면을 떠난 뒤 뒤늦게 시작해 계속 받지 않게
  clearTimeout(camState.timer);
  camState.limited = camState.wait = false;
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
  if (stage.hidden) { stage.hidden = false; stage.scrollIntoView({ block: 'nearest' }); }  // 처음 누를 때 영상 판을 펼침
  $$('.cam-btn').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.cam === i)));
  const cap = `<div class="cam-cap"><b>${esc(c.name)}</b><span class="live">LIVE</span><button type="button" class="btn cam-stop" data-camstop>정지</button></div>`;
  if (c.mode === 'youtube') {
    if (!YT_EMBED.test(String(c.url))) { camFail(stage, c); return; }
    stage.innerHTML = `<iframe src="${esc(c.url)}?autoplay=1&mute=1" referrerpolicy="strict-origin-when-cross-origin" title="${esc(c.name)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>${cap}`;
    return;
  }
  const gen = ++camState.gen; // 카메라를 빨리 바꿀 때 늦게 온 응답 무시
  camState.wait = true;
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
  /* 크롬·엣지에 새로 들어간 내장 HLS 재생기는 용평·지산·오투 영상에서 재생 목록을 쉬지 않고(초당 20~30번 이상) 다시 불러 리조트 서버를 때림(2026-12-30 확인) → hls.js 로. 내장 재생은 사파리·아이폰만 */
  const own = !!v.canPlayType('application/vnd.apple.mpegurl');
  if (own && !(/Chrom(e|ium)\//.test(navigator.userAgent) && 'MediaSource' in window)) { v.src = src; camState.wait = false; return; }
  try {
    const Hls = await loadHlsJs();
    if (!Hls.isSupported()) throw new Error('unsupported');
    if (gen !== camState.gen || document.getElementById('cam-stage') !== stage || !stage.contains(v)) return; // 그새 다른 화면·다른 카메라로 이동
    const h = new Hls({ maxBufferLength: 10, liveSyncDurationCount: 2 });
    camState.hls = h; camState.wait = false;
    h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) camFail(stage, c); });
    h.loadSource(src); h.attachMedia(v);
  } catch { if (gen === camState.gen) camFail(stage, c); }
}

/* ───────────────────────── router ───────────────────────── */
/* 자동 갱신으로 다시 그릴 때 안쪽 스크롤 상자(시간별·슬로프 표·날짜 줄 등) 위치 기억 → 되돌리는 함수 */
const SCROLLERS = ['.hr-scroll', '.sl-scroll', '.date-pick', '.tbl-wrap', '.seg', '.sec-nav', '.fd-side'];
function keepScroll() {
  const v = $('main .view:not([hidden])'); if (!v) return null;
  const got = SCROLLERS.flatMap((s) => $$(s, v).map((el, i) => [s, i, el.scrollLeft, el.scrollTop]).filter((x) => x[2] || x[3]));
  return () => got.forEach(([s, i, x, y]) => { const el = $$(s, v)[i]; if (el) { el.scrollLeft = x; el.scrollTop = y; } });
}
function parseRoute() {
  const h = location.hash;
  let m;
  if ((m = h.match(/^#\/r\/([\w-]+)(?:\/(\d{8}))?/))) return { view: 'detail', id: m[1], day: m[2] };
  if ((m = h.match(/^#\/forecast(?:\/(week|month))?(?:\/(\w+))?/))) return { view: 'forecast', range: m[1], mode: m[2] };
  if ((m = h.match(/^#\/carpool(?:\/([0-9a-f]{10}))?/))) return { view: 'carpool', sub: m[1] };
  if ((m = h.match(/^#\/games(?:\/(\w+))?/))) return { view: 'games', sub: m[1] };
  return { view: 'overview' };
}
const TITLES = { forecast: '날씨 비교 · Snow World', carpool: '카풀 · Snow World', games: '미니게임 · Snow World' };
function route(opt = {}) {
  if (!state.data) return;
  const refresh = !!opt.refresh;  // 10분 자동 갱신: 화면만 새 자료로 — 열린 드로어·지도 탭·스크롤 유지
  if (!refresh && state.pending) { const p = state.pending; state.pending = null; applyData(p, false, true); return; }  // 웹캠 보는 동안 미뤄 둔 새 자료
  if (!refresh) { stopCam(); closeMapZoom(false); }
  const fk = focusKey(document.activeElement), keepSc = refresh ? keepScroll() : null;  // 다시 그린 뒤 포커스·안쪽 스크롤 복원용
  const prevKey = state.view;
  if (prevKey) state.scroll[prevKey] = scrollY;
  const rt = parseRoute();
  const key = rt.view === 'detail' ? `detail:${rt.id}` : rt.view;
  const sameDetail = prevKey === key;
  if (prevKey === 'games' && key !== 'games') window.SWGames?.leave();
  if (prevKey === 'carpool' && key !== 'carpool') window.SWCarpool?.leave();
  ['overview', 'forecast', 'detail', 'carpool', 'games'].forEach((v) => { $(`#view-${v}`).hidden = v !== rt.view; });
  $$('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === rt.view));
  $$('#resort-bar a').forEach((a) => { const on = rt.view === 'detail' && a.dataset.rid === rt.id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const ra = $('#resort-bar a.on'), bar = $('#resort-bar'); // 가로 스크롤만 — scrollIntoView 는 페이지 세로 스크롤까지 움직임
  if (ra && (ra.offsetLeft < bar.scrollLeft || ra.offsetLeft + ra.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollLeft = ra.offsetLeft - (bar.clientWidth - ra.offsetWidth) / 2;
  const ret = refresh ? null : closeDrawer(false);  // 화면 이동: 드로어를 연 요소 열쇠 (같은 화면이면 그리로 포커스)
  hideTip();
  if (rt.view === 'overview') renderOverview();
  if (rt.view === 'forecast') {
    if (rt.range && rt.range !== state.mx.range) { state.mx.range = rt.range; state.mx.start = null; }
    if (rt.mode && Object.prototype.hasOwnProperty.call(METRICS, rt.mode)) state.mx.mode = rt.mode;
    renderForecast();
  }
  if (!refresh && (rt.view === 'carpool' || rt.view === 'games')) renderPart(rt.view, prevKey);  // 자동 갱신 때는 그대로 둠 (입력·게임 진행 유지)
  const keepY = sameDetail || refresh ? scrollY : null; // 같은 스키장 안에서 날짜만 바꾸거나 자동 갱신이면 스크롤 위치 유지
  if (rt.view === 'detail') renderDetail(rt.id, rt.day, sameDetail || refresh);
  const r = rt.view === 'detail' && state.data.resorts.find((x) => x.id === rt.id);
  document.title = r ? `${r.name} · Snow World` : TITLES[rt.view] || 'Snow World · 스키장 기상';
  state.view = key;
  fadeAll();
  if (refresh && state.drawer) openDrawer(state.drawer.rid, state.drawer.ymd, { refresh: true });  // 열린 드로어도 새 값으로
  scrollTo(0, keepY ?? state.scroll[key] ?? 0);
  if (keepSc) keepSc();
  // 다른 화면으로 이동 → 새 제목에 포커스(첫 화면 제외) / 같은 화면 → 같은 조작 요소, 없어졌으면 제목
  if (!refresh && prevKey && prevKey !== key) focusHead(rt.view);
  else if ((ret || fk) && !refocus(ret || fk) && document.activeElement === document.body) focusHead(rt.view);
}

/* ───────────────────────── load ───────────────────────── */
// 열어 둔 탭이 예전 app.js 인지: build.py 가 index.html 의 ?v= 와 data.json 의 app 에 같은 버전을 찍음 (로컬 server.py 는 없음 → 검사 안 함)
const APP_V = (document.currentScript?.src.match(/[?&]v=(\w+)/) || [])[1] || null;
// 수신 상태 — 마지막 성공·실패·시도 시각. 배지('오프라인 · HH:MM')·안내·자동 재시도에 씀
const net = { ok: 0, fail: 0, try: 0, busy: false, off: false, slow: false, err: '', newVer: null, drawErr: '' };
const FETCH_TIMEOUT = 15000;  // 신호가 약할 때 '불러오는 중…'에서 끝없이 기다리지 않게
async function load(pre) {
  if (net.busy) return;
  net.busy = true; net.try = Date.now();
  const btn = $('#refresh'); btn.setAttribute('aria-disabled', 'true');  // disabled 는 누른 버튼의 포커스를 body 로 빼앗음 — 다시 누르기는 net.busy 가 막음
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT);
  let data = null, swCopy = false, slow = false;
  try {
    // no-cache: 매번 서버에 확인하되 그대로면 304(본문 없음). 예전 ?t= 는 CDN 이 무시해 신선도는 같은데 매번 전체를 받았음
    // pre = 서비스 워커가 사본을 먼저 준 뒤 늦게 받아 저장한 자료(sw-data 알림) — 다시 받지 않고 그대로 씀
    const res = pre instanceof Response ? pre : await fetch('data.json', { cache: 'no-cache', signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    if (data.error) throw new Error(data.error);
    const fb = res.headers.get('x-sw-fallback');
    swCopy = !!fb;  // 서비스 워커가 네트워크 대신 저장해 둔 사본을 줌
    slow = fb === 'slow';  // 연결은 있는데 5초 안에 응답이 없었음 (오프라인 아님 — 다 받으면 sw-data 알림으로 반영)
  } catch (e) {
    data = null;
    net.off = e.name === 'AbortError' || e instanceof TypeError;  // 연결 끊김·시간 초과 (HTTP·형식 오류와 구분)
    net.err = e.name === 'AbortError' ? '응답 시간 초과' : e instanceof TypeError ? '네트워크 연결 없음' : e.message;
  } finally {
    clearTimeout(timer);
    net.busy = false;
    btn.removeAttribute('aria-disabled');
  }
  net.slow = slow;
  if (!data || swCopy) {
    net.fail = Date.now();
    if (swCopy) { net.off = !slow; net.err = slow ? '응답 지연' : '응답 없음'; }
  } else { net.ok = Date.now(); net.off = false; net.err = ''; }
  if (!data) {
    if (state.data) paintStatus(state.data);
    else { paintBadge(null); $('#view-overview').innerHTML = `<div class="state err">데이터를 불러오지 못했습니다 (${esc(net.err)}). 연결되면 자동으로 다시 시도합니다.</div>`; }
    return;
  }
  if (APP_V && data.app && !swCopy) net.newVer = data.app !== APP_V ? data.app : null;  // 버전은 네트워크 자료로만 판단 (서비스 워커의 배포 전 사본은 무시)
  const first = !state.data;
  // 보이는 것보다 새 자료가 아님 → 배지·안내만 고침. 서비스 워커 사본이라도 더 새것이면 반영 (느린 연결에서 늦게 받아 저장된 자료)
  if (!first && (data.generated_at === state.data.generated_at || Date.parse(data.generated_at) < Date.parse(state.data.generated_at))) { paintStatus(state.data); reloadIfNewVersion(); return; }
  if (!first && state.view?.startsWith('detail:') && camPlaying()) { state.pending = data; paintStatus(state.data); return; }  // 웹캠 시청 중엔 끝난 뒤 반영 — 그동안 갱신 시각도 화면에 보이는 자료의 것
  paintStatus(data);
  try { applyData(data, first); net.drawErr = ''; } catch (e) { net.drawErr = e.message || String(e); }  // 새 형식 data.json 을 옛 app.js 가 못 그리는 경우 등
  paintStatus(state.data || data);
  reloadIfNewVersion();
}
const camPlaying = () => !!(camState.wait || camState.hls || document.querySelector('#cam-stage video[src], #cam-stage iframe'));
let bannerHTML = null;
// 갱신 시각: 오늘(KST) 자료면 'HH:MM', 아니면 'M/D HH:MM' (오프라인으로 연 지난날 자료가 오늘 것처럼 보이지 않게)
const genHM = (g) => { const d = g.slice(0, 10).replace(/-/g, ''); return `${d === kstNow().slice(0, 8) ? '' : `${md(d)} `}${g.slice(11, 16)}`; };
function paintStatus(data) {
  const gen = new Date(data.generated_at);
  const ageMin = (Date.now() - gen.getTime()) / 60000;
  const hm = esc(genHM(data.generated_at));
  $('#updated').textContent = `갱신 ${genHM(data.generated_at)}`;
  paintBadge(data);
  // 중기예보 경고는 직전 자료로도 못 메운 경우에만 남음
  const midMissing = (data.warnings || []).filter((w) => w.startsWith('중기예보')).length;
  const html = (net.newVer || net.drawErr ? `<div class="banner${net.drawErr ? '' : ' soft'}">${net.drawErr ? (net.newVer ? '새 버전이 나와 이 화면이 자료를 그리지 못했습니다.' : `화면을 그리지 못했습니다 (${esc(net.drawErr)}).`) : '새 버전이 나왔습니다.'} <button class="btn" type="button" data-reload>새로고침</button></div>` : '')
    + (net.fail > net.ok ? `<div class="banner">새 자료를 받지 못했습니다 (${esc(net.err)}) — ${hm}에 갱신된 자료를 표시하고 있습니다. 연결되면 자동으로 다시 받습니다.</div>` : '')
    + (data.demo
      ? `<div class="banner"><b>예보는 DEMO(가상) 데이터입니다.</b> ${data.demo_reason ? `사유: <code>${esc(data.demo_reason)}</code>` : ''}${data.obs_live ? ' 관측소 실측(적설·과거 기록)은 실제 값입니다.' : ''}</div>`
      : ageMin > 90 ? `<div class="banner">데이터가 ${ageMin >= 120 ? `약 ${Math.round(ageMin / 60)}시간` : `${Math.round(ageMin)}분`} 전에 마지막으로 갱신되었습니다. 표시 값이 현재와 다를 수 있습니다.</div>`
      : midMissing ? `<div class="banner soft">중기예보를 받지 못한 스키장 ${midMissing}곳 — 5일차 이후가 "미제공"으로 표시됩니다. 다음 갱신 때 다시 받습니다.</div>` : '');
  if (html !== bannerHTML) { $('#banner').innerHTML = html; bannerHTML = html; }  // 1분마다 다시 계산 — 바뀔 때만 (누르려던 버튼이 사라지지 않게)
}
/* 상태 배지: 오프라인·수신 실패 > DEMO > 갱신 지연(90분↑) > 'N분 전'(40분↑) > LIVE. 휴대폰은 갱신 시각도 배지에 (옆의 '갱신 HH:MM' 이 숨겨짐) */
function paintBadge(data) {
  const mode = $('#mode');
  const hm = data ? genHM(data.generated_at) : '';
  const ageMin = data ? (Date.now() - new Date(data.generated_at).getTime()) / 60000 : 0;
  const offline = navigator.onLine === false;
  let txt, cls, tip;
  if (offline || net.fail > net.ok) {
    txt = offline || net.off ? '오프라인' : net.slow ? '수신 지연' : '수신 실패'; cls = 'stale off';
    tip = `새 자료를 받지 못함${net.err ? ` (${net.err})` : ''}${hm ? ` — ${hm}에 갱신된 자료 표시 중` : ''}`;
  } else if (!data) { txt = '…'; cls = ''; tip = ''; }
  else if (data.demo) { txt = 'DEMO'; cls = 'demo'; tip = '가상(DEMO) 예보'; }
  else if (ageMin > 90) { txt = `갱신 지연 ${Math.round(ageMin / 60)}h`; cls = 'stale'; tip = `${hm} 이후 새 자료 없음`; }
  else if (ageMin > 40) { txt = `${Math.round(ageMin)}분 전`; cls = 'age'; tip = `${hm}에 갱신 — 다음 갱신이 늦어지고 있음`; }
  else { txt = 'LIVE'; cls = 'live'; tip = `${hm}에 갱신 (30분마다)`; }
  mode.className = `badge ${cls}`;
  mode.innerHTML = `${esc(txt)}${hm ? `<span class="bt"> · ${esc(hm)}</span>` : ''}`;
  mode.title = tip;
}
function applyData(data, first, nav = false) {
  state.data = data;
  state.pending = null;
  paintStatus(data);
  state.today = data.generated_at.slice(0, 10).replace(/-/g, '');
  data.resorts.forEach(indexResort);
  // 오늘 09시 적설(어제 강설 추정용): 09시 이후 관측이면 현재 적설로 근사하지 않고, 이력에 오늘 09시가 있으면 사용
  data.resorts.forEach((r) => { r._todaySd09 = r.sd09_today ?? null; });

  const warns = [...(data.errors || []).map((e) => `${e.name}: ${e.error}`), ...(data.warnings || [])];
  $('#errors').hidden = !warns.length;
  $('#errors-body').innerHTML = warns.map((w) => `⚠ ${esc(w)}`).join('<br>');

  renderBar();
  route({ refresh: !first && !nav });
}
/* 스키장 바로가기: 즐겨찾기 먼저(★), 나머지는 고정 순서 */
const BAR_ORDER = ['yongpyong', 'welli', 'elysian', 'jisan', 'alpensia', 'high1', 'phoenix', 'vivaldi', 'konjiam', 'oakvalley', 'o2', 'muju'];
function renderBar() {
  const bi = (r) => { const i = BAR_ORDER.indexOf(r.id); return (i < 0 ? 99 : i) - (state.favs.has(r.id) ? 100 : 0); };
  const rt = parseRoute();
  const html = [...state.data.resorts].sort((a, b) => bi(a) - bi(b)).map((r) => {
    const fav = state.favs.has(r.id);
    return `<a href="#/r/${r.id}" data-rid="${r.id}" title="${esc(r.name)}${fav ? ' · 즐겨찾기' : ''}">${fav ? '<span class="rs-fav" aria-hidden="true">★</span>' : ''}${esc(shortName(r.name))}</a>`;
  }).join('');
  if (html !== state.barHTML) { $('#resort-bar').innerHTML = html; state.barHTML = html; }  // 같으면 그대로 (포커스·가로 스크롤 유지)
  // 지금 화면 표시는 비교할 HTML 밖에서 (route() 가 DOM 만 바꿔 저장본과 어긋나면 자동 갱신 때마다 다시 그려 포커스를 잃었음)
  $$('#resort-bar a').forEach((a) => { const on = rt.view === 'detail' && a.dataset.rid === rt.id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  fadeAll();
}
/* 가로 스크롤 줄(스키장 바로가기·날짜 선택·지표·캘린더 스키장): 더 있는 쪽 끝을 흐리게 — 끝까지 밀면 사라짐 */
const FADE_SEL = '.rs-bar, .date-pick, .seg-metric, .cal-pick';
function fadeEdges(el) { const l = el.scrollLeft > 2, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2; el.dataset.fade = `${l ? 'l' : ''}${r ? 'r' : ''}`; }
const fadeAll = () => $$(FADE_SEL).forEach(fadeEdges);
document.addEventListener('scroll', (e) => { if (e.target instanceof Element && e.target.matches(FADE_SEL)) fadeEdges(e.target); }, true);
window.addEventListener('resize', fadeAll);
// 지형 지도의 글자 크기·이름 자리는 그릴 때의 폭으로 정하므로, 폭이 바뀌면(휴대폰 돌리기) 다시 그림
let mapW = innerWidth, mapT = 0;
window.addEventListener('resize', () => {
  if (innerWidth === mapW) return;  // 주소창이 접히는 세로 변화는 무시
  clearTimeout(mapT);
  mapT = setTimeout(() => {
    mapW = innerWidth;
    $$('[data-slmap]').forEach((el) => { const r = state.data?.resorts.find((x) => x.id === el.dataset.slmap); if (r && MAPS[r.id] && el.querySelector('.rm')) el.innerHTML = realMapSVG(r, MAPS[r.id]); });
  }, 200);
});

/* ── 표·캘린더 키보드: Tab 정지는 상자마다 하나(roving tabindex), 화살표로 칸 이동, Enter 로 상세 ──
   주간·월간 표 = 같은 행(←→)·같은 열(↑↓) / 월간 캘린더 = 같은 스키장 하루 전후(←→)·위아래 줄(↑↓) / 상세 월간 = 하루(←→)·한 주(↑↓) */
const cellId = (el) => { const c = el.closest('[data-cal], [data-d]'); return c ? c.dataset.cal || `${c.dataset.r}:${c.dataset.d}` : ''; };
function roveStep(R, box, el, key, ctrl) {
  const items = $$(R.item, box).filter(shown), i = items.indexOf(el);  // 보이는 칸만 (모바일 월간: 접힌 지난 날 칸 제외)
  if (key === 'Home' && (ctrl || R.box !== 'table.mx')) return items[0];
  if (key === 'End' && (ctrl || R.box !== 'table.mx')) return items[items.length - 1];
  const seek = (f) => { for (let k = 1; k <= 42; k++) { const x = f(k); if (x === undefined) return null; if (x) return x; } return null; };
  if (R.box === 'table.mx') {
    const td = el.parentElement, tr = td.parentElement, col = td.cellIndex;
    const btn = (c) => c?.querySelector(':scope > .cell-btn') || null;
    const row = [...tr.cells].map(btn).filter(Boolean);
    if (key === 'Home') return row[0];
    if (key === 'End') return row[row.length - 1];
    if (key === 'ArrowLeft' || key === 'ArrowRight') { const s = key === 'ArrowLeft' ? -1 : 1; return seek((k) => (tr.cells[col + s * k] ? btn(tr.cells[col + s * k]) : undefined)); }
    const rows = [...tr.parentElement.rows], ri = rows.indexOf(tr), s = key === 'ArrowUp' ? -1 : 1;
    return seek((k) => (rows[ri + s * k] ? btn(rows[ri + s * k].cells[col]) : undefined));
  }
  if (R.box === '.mcal') {
    if (key === 'ArrowUp' || key === 'ArrowDown') return items[i + (key === 'ArrowUp' ? -1 : 1)] || null;
    const s = key === 'ArrowLeft' ? -1 : 1, [rid, d] = cellId(el).split(':');
    return seek((k) => { const x = $(`.cr[data-calopen][data-r="${CSS.escape(rid)}"][data-d="${addDays(d, s * k)}"]`, box); return x && shown(x) ? x : null; });
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') return items[i + (key === 'ArrowLeft' ? -1 : 1)] || null;
  const s = key === 'ArrowUp' ? -7 : 7;  // .cal: 한 주 위·아래 (그날이 비었으면 그 다음 주)
  return seek((k) => (k > 6 ? undefined : $(`.cal-cell[data-cal="${addDays(el.dataset.cal, s * k)}"]`, box)));
}
const ROVE = [
  { box: 'table.mx', item: 'td.c > .cell-btn', today: 'td.c.today > .cell-btn' },
  { box: '.mcal', item: '.cr[data-calopen]', today: '.mc-cell.today .cr[data-calopen]' },
  { box: '.cal', item: '.cal-cell[data-cal]', today: '.cal-cell.today[data-cal]' },
];
const roveSet = (R, box, el) => $$(R.item, box).forEach((x) => { x.tabIndex = x === el ? 0 : -1; });
/* 다시 그린 뒤: 마지막으로 머문 칸 → 오늘 → 첫 칸 하나만 Tab 으로 들어오게 */
function initRove(root) {
  ROVE.forEach((R) => $$(R.box, root).forEach((box) => {
    const all = $$(R.item, box); if (!all.length) return;
    const vis = all.filter(shown), items = vis.length ? vis : all;  // 숨긴 칸(접힌 지난 날)에 Tab 정지를 두지 않음 — 상자째 숨었으면 전체 기준
    const last = state.rove?.[R.box];
    roveSet(R, box, (last && items.find((x) => cellId(x) === last)) || items.find((x) => x.matches(R.today)) || items[0]);
  }));
}
document.addEventListener('focusin', (e) => {
  const R = ROVE.find((x) => e.target.matches?.(x.item)); if (!R) return;
  roveSet(R, e.target.closest(R.box), e.target);
  (state.rove ||= {})[R.box] = cellId(e.target);
});
function rove(e) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) || e.altKey || e.metaKey || e.shiftKey) return false;
  const R = ROVE.find((x) => e.target.matches?.(x.item)); if (!R) return false;
  e.preventDefault();
  const box = e.target.closest(R.box), next = roveStep(R, box, e.target, e.key, e.ctrlKey);
  if (next) { roveSet(R, box, next); next.focus(); }
  return true;
}

/* ───────────────────────── events (위임) ───────────────────────── */
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('[data-skip]')) { focusHead(parseRoute().view, true); return; }  // 본문 바로가기 (href="#…" 는 화면 이동으로 읽혀 버튼으로)
  const jp = t.closest('[data-jump]');
  if (jp) { jumpTo(jp.dataset.jump); return; }
  if (mapZoomClick(e)) return;
  const mt = t.closest('[data-maptab]');
  if (mt) {
    const [rid, kind] = mt.dataset.maptab.split(':');
    const r = state.data.resorts.find((x) => x.id === rid);
    $$('[data-maptab]').forEach((b) => b.setAttribute('aria-pressed', String(b === mt)));
    const box = $(`[data-offmapbox="${rid}"]`), terr = $(`[data-slmap="${rid}"]`);
    if (kind === 'official') { if (!box.innerHTML) box.innerHTML = officialMapHTML(r, state.mapTab[`${rid}:i`] || 0); box.hidden = false; terr.hidden = true; }
    else { box.hidden = true; terr.hidden = false; }
    state.mapTab[rid] = kind;
    return;
  }
  const om = t.closest('[data-offmap]');
  if (om) { const [rid, i] = om.dataset.offmap.split(':'); const r = state.data.resorts.find((x) => x.id === rid); state.mapTab[`${rid}:i`] = +i; $(`[data-offmapbox="${rid}"]`).innerHTML = officialMapHTML(r, +i); return; }
  const cam = t.closest('[data-cam]');
  if (cam) { playCam(+cam.dataset.cam); return; }
  if (t.closest('[data-camstop]')) { stopCam(); const st = $('#cam-stage'); if (st) st.innerHTML = '<div class="cam-ph">정지했습니다 — 카메라를 다시 고르면 재생합니다</div>'; $$('.cam-btn').forEach((b) => b.setAttribute('aria-pressed', 'false')); if (state.pending) applyData(state.pending, false); return; }
  const fav = t.closest('[data-fav]');
  if (fav) { e.preventDefault(); e.stopPropagation(); toggleFav(fav.dataset.fav); syncFav(fav.dataset.fav); return; }
  const shr = t.closest('[data-share]');
  if (shr) { shareResort(shr.dataset.share, shr); return; }
  if (t.closest('[data-reload]')) { location.reload(); return; }
  if (t.closest('[data-close]') || t.id === 'scrim') { closeDrawer(); return; }
  const reg = t.closest('[data-region]');
  if (reg) { state.filter.region = reg.dataset.region; refreshFilters(); return; }
  if (t.closest('[data-favonly]')) { state.filter.favOnly = !state.filter.favOnly; refreshFilters(); return; }
  if (t.closest('[data-clearfilter]')) { state.filter = { region: 'all', favOnly: false, q: '' }; const q = $('#ov-q'); if (q) q.value = ''; refreshFilters(); return; }
  if (t.closest('[data-ovmore]')) { state.ovMore = !state.ovMore; LS.set('sw:ovMore', state.ovMore); const k = focusKey(document.activeElement); renderOvList(); refocus(k); return; }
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
  if (t.closest('[data-showpast]')) { state.mx.showPast = !state.mx.showPast; renderForecast(); return; }
  const cp = t.closest('[data-calpick]');
  if (cp) {
    const id = cp.dataset.calpick;
    if (id === '__default') state.calSel = [...CAL_DEFAULT];
    else state.calSel = state.calSel.includes(id) ? state.calSel.filter((x) => x !== id) : state.data.resorts.map((r) => r.id).filter((x) => x === id || state.calSel.includes(x));
    LS.set('sw:calSel', state.calSel); renderForecast(); return;
  }
  const mcc = t.closest('[data-calopen]');
  if (mcc) { hideTip(); openDrawer(mcc.dataset.r, mcc.dataset.d, { from: mcc }); return; }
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
  if (cell && !cell.classList.contains('k-none')) { hideTip(); openDrawer(cell.dataset.r, cell.dataset.d, { from: $('.cell-btn', cell) }); return; }
  // 드로어의 '스키장 상세 보기'가 지금 주소와 같으면 화면 이동이 없으므로 드로어만 닫음
  const same = t.closest('#drawer a[href]');
  if (same && same.getAttribute('href') === location.hash) { e.preventDefault(); closeDrawer(); return; }
  // detail
  const dayBtn = t.closest('[data-day]');
  if (dayBtn) { toggleDay(dayBtn); return; }
  const cal = t.closest('[data-cal]');
  if (cal) { openDrawer(parseRoute().id, cal.dataset.cal, { from: cal }); }
});
/* 즐겨찾기: 화면 전체를 다시 그리지 않음(재생 중인 웹캠·열린 지도 유지) — 순서가 바뀌는 목록만 다시 */
function syncFav(id) {
  renderBar();
  if (state.view === 'overview') { const k = focusKey(document.activeElement); renderOvList(); refocus(k); return; }
  if (state.view === 'forecast') { renderForecast(); return; }
  const on = state.favs.has(id);
  $$(`[data-fav="${id}"]`).forEach((b) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); if (b.classList.contains('btn')) b.textContent = `★ ${on ? '즐겨찾기됨' : '즐겨찾기'}`; });
}
/* 필터 변경: 개요는 목록만 다시 그려 검색창 포커스 유지, 다른 화면은 전체 */
function refreshFilters() {
  if (state.view === 'overview') { $$('#view-overview [data-region]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.region === state.filter.region)); const fo = $('#view-overview [data-favonly]'); if (fo) fo.setAttribute('aria-pressed', state.filter.favOnly); renderOvList(); } else route();
}
document.addEventListener('input', (e) => { if (e.target.id === 'ov-q') { state.filter.q = e.target.value; renderOvList(); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!closeMapZoom()) closeDrawer(); return; }  // 열린 대화상자만 닫음
  if (rove(e)) return;
  // div 로 만든 조작 요소도 키보드(Enter·Space)로 동작
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.wk-row[data-day], [data-calopen], [data-cal], .dl-item, table.ov th[data-k]')) { e.preventDefault(); e.target.click(); }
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
setInterval(() => { if (!document.hidden) load(); }, 10 * 60 * 1000);  // 숨긴 탭은 쉬고, 다시 보일 때 받음(refreshIfOld)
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

/* 휴대폰을 다시 켜거나 탭으로 돌아왔을 때·연결이 돌아왔을 때 바로 갱신 (10분 타이머를 기다리지 않음) */
const REFETCH_AFTER = 5 * 60 * 1000;
function refreshIfOld() {
  if (state.data) paintStatus(state.data);
  if (net.fail > net.ok || Date.now() - net.try > REFETCH_AFTER) load();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) reloadIfNewVersion(); else refreshIfOld(); });
window.addEventListener('pageshow', (e) => { if (e.persisted) refreshIfOld(); });  // 뒤로 가기 캐시에서 복원
window.addEventListener('online', () => load());
window.addEventListener('offline', () => { if (state.data) paintStatus(state.data); else paintBadge(null); });
setInterval(() => {  // 1분마다 경과 시간 배지·'갱신 지연' 안내를 다시 계산, 받기 실패 중이면 다시 시도
  if (state.data) paintStatus(state.data);
  if (!document.hidden && net.fail > net.ok && Date.now() - net.try > 45e3) load();
}, 60e3);
/* 새 버전 배포: 보는 중엔 안내 막대만, 탭이 숨겨질 때 조용히 새로고침. 같은 버전으로는 한 번만(CDN 이 아직 옛 파일을 주면 반복하지 않게) */
function reloadIfNewVersion() {
  if (!net.newVer || !document.hidden || camPlaying() || (state.view === 'games' && window.SWGames?.busy()) || (state.view === 'carpool' && window.SWCarpool?.busy()) || window.SWNear?.busy()) return;  // 뽑아 둔 사다리·팀 결과나 적던 카풀 정보가 사라지지 않게
  try { if (sessionStorage.getItem('sw:reloaded') === net.newVer) return; sessionStorage.setItem('sw:reloaded', net.newVer); } catch { return; }
  location.reload();
}

/* 공유: 배포본은 스키장별 공유 페이지(r/<id>/ — 카카오톡 등 미리보기에 스키장 이름이 나옴), 로컬은 해시 주소.
   휴대폰은 공유 창, 없으면 주소 복사, 그것도 안 되면 주소 칸을 보여 줌 */
async function shareResort(id, btn) {
  const r = state.data?.resorts.find((x) => x.id === id);
  const url = APP_V ? new URL(`r/${encodeURIComponent(id)}/`, location.href).href : `${location.href.split('#')[0]}#/r/${encodeURIComponent(id)}`;
  if (navigator.share) {
    try { await navigator.share({ title: `${r ? r.name : id} 스키장 날씨 · Snow World`, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }  // 사용자가 닫음
  }
  try { await navigator.clipboard.writeText(url); }
  catch {
    let inp = btn.parentElement.querySelector('.share-url');
    if (!inp) { inp = Object.assign(document.createElement('input'), { className: 'share-url', readOnly: true, value: url }); inp.setAttribute('aria-label', '공유 주소'); btn.parentElement.append(inp); }
    inp.focus(); inp.select();
    return;
  }
  btn.textContent = '주소 복사됨 ✓';
  setTimeout(() => { btn.textContent = '공유'; }, 2000);
}

/* 서비스 워커(sw.js): 오프라인일 때 마지막 자료, 바뀌지 않은 파일은 다시 받지 않음 — build.py 가 버전을 찍은 배포본에서만 (로컬 server.py 개발 중엔 안 씀) */
if (APP_V && 'serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
// 느린 연결: 서비스 워커가 5초 뒤 사본을 먼저 주고, 이어서 받은 새 자료를 저장한 뒤 알려 줌 → 다시 받지 않고 저장본을 바로 반영
if ('serviceWorker' in navigator && 'caches' in window) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'sw-data' && typeof e.data.url === 'string') caches.match(e.data.url).then((r) => { if (r) load(r); }).catch(() => {}); });
