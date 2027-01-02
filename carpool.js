/* Snow World — 카풀 게시판 (#/carpool 글 목록 · #/carpool/<글 id>). app.js 가 이 화면을 열 때만 불러옴.
   글마다 숫자 6자리 비밀번호로 들어가서 각자 출발지·장비·시간을 적으면 누가 어느 차를 탈지 묶어 줌.
   남이 적은 줄과 글·설정은 작성자 비밀번호를 넣은 사람만 고침. 카풀 거절은 타는 사람·작성자.
   마지막 날의 다다음날 0시부터 완료 — 보기와 글 지우기만 됨(서버도 같은 기준으로 막음).
   명단은 맥미니의 carpool_api.py 에 저장(비밀번호를 아는 사람만) — 이 브라우저에는 들어가는 열쇠(토큰)만 남김.
   남이 적은 글이 화면에 나오므로 이름·출발지 등은 모두 esc() 를 거칠 것.
   E = 화면과 무관한 순수 계산(표 읽기 · 시간·출발지 해석 · 배정) — 테스트에서도 그대로 씀 */
(() => {
'use strict';
const E = {};

/* ───────────── 표 읽기: 구글 시트 CSV · 복사해 붙여넣은 TSV ───────────── */
E.parseTable = (text) => {
  const t = String(text ?? '').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\r\n?/g, '\n');  // 안 보이는 글자가 이름에 끼면 같은 사람을 못 알아봄
  const sep = t.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;  // 칸 안 줄바꿈이 있으면 시트가 따옴표로 감쌈
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.slice(0, 500).split('\n').map((y) => y.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'))).filter((r) => r.some(Boolean));
};
/* 머리글 → 항목. 순서 중요: '출발지'·'귀가(스키장 출발 기준)' 를 '출발 시간' 보다 먼저 */
const COLS = [['memo', /(?:비고|메모)$/], ['rental', /장비\s*(?:렌탈|대여)/], ['cap', /적재|(탑승|동승)\s*가능|정원|인승|태울/], ['from', /출발지|출발\s*장소|탑승\s*(지|장소|위치|역|희망)|거주/], ['ret', /귀가|복귀|오는\s*시간|돌아/], ['dep', /출발\s*(희망)?\s*시|도착\s*시|가는\s*시간/],
  ['ev', /전기\s*(자동)?차/], ['car', /차량|운전|자차/], ['want', /카풀(?!비)/], ['gear', /장비/], ['stay', /숙박|숙소/], ['lift', /리프트/], ['rental', /렌탈|대여/], ['level', /슬로프|실력|레벨|수준/], ['join', /(참여|참석|참가)(?!자|비)/], ['name', /이름|성함|성명|닉네임|(참여|참석|참가)자/], ['memo', /비고|메모|기타|특이|참고|코멘트|전달/]];
const colOf = (x) => { const h = x.replace(/\s+/g, ' ').replace(/(?<![가-힣])([가-힣]) (?=[가-힣](?![가-힣]))/g, '$1'), s = h.replace(/\([^)]*\)/g, ' ').trim() || h; return (COLS.find(([, re]) => re.test(s)) || COLS.find(([, re]) => re.test(h)) || [])[0]; };
const STD = ['no', 'join', 'name', 'dep', 'ret', 'from', 'car', 'cap', 'want', 'gear', 'stay', 'lift', 'rental', 'level', 'memo'];  // 머리글 없이 붙여넣은 경우: 조사 시트의 칸 순서
const headOf = (r) => { const m = {}; r.forEach((h, j) => { const k = h && colOf(h); if (k && (!(k in m) || (k === 'memo' && /비고|메모/.test(h) && !/비고|메모/.test(r[m.memo])))) m[k] = j; }); return 'name' in m && Object.keys(m).filter((k) => k !== 'memo').length >= 3 ? m : null; };
E.findCols = (rows) => {
  for (let i = 0; i < Math.min(rows.length, 20); i++) { const m = headOf(rows[i]); if (m) return { at: i, m }; }
  const n = rows.filter((r) => r.length >= 9 && /^\d*$/.test(r[0]) && r[2]).length;
  return n && n >= rows.length / 2 ? { at: -1, m: Object.fromEntries(STD.map((k, j) => [k, j])) } : null;
};
/* 한 탭에 모임이 여러 개 이어져 있으면(제목 줄 + 머리글이 또 나오면) 나눔 → [{ m, title:[줄], body:[줄] }] */
E.blocks = (rows, resorts = []) => {
  const c = E.findCols(rows);
  if (!c) return [];
  const hs = [{ at: c.at, top: 0, m: c.m }];
  for (let i = c.at + 2; i < rows.length; i++) {
    const m = headOf(rows[i]), who = rows[i][hs[hs.length - 1].m.name];
    if (!m || (who && !colOf(who) && !/^(no\.?|#|번호|순번|연번|성별|나이|연령|생년|연락처|전화|핸드폰|소속|팀|조|직급|입금|회비|금액|비용)/i.test(who))) continue;  // 이름 칸에 이름이 있으면 머리글이 아니라 사람('카풀 희망'·'스키 장비'·'명단에 이름 추가해 주세요')
    // 이름만 적힌 줄(No. 칸이 없는 표)은 다음 모임 제목이 아님 — 날짜나 스키장 이름이 있어야 제목으로 봄
    const nm = hs[hs.length - 1].m.name, dated = (t) => /\d\s*[/.월-]\s*\d|\d\s*월|\([월화수목금토일]\)/.test(t) || resorts.some((r) => [r.name, ...(r.alias || [])].some((n) => n && t.replace(/\s/g, '').includes(n.replace(/\s/g, ''))));
    const isTitle = (r) => { const x = r.filter(Boolean); return x.length && x.length <= 2 && !/^\d+$/.test(x[0]) && (!r[nm] || dated(x.join(' '))); };
    let top = i;
    while (top - 1 > hs[hs.length - 1].at && i - top < 3 && isTitle(rows[top - 1])) top--;
    hs.push({ at: i, top, m, cont: top === i });  // 제목 없이 머리글만 되풀이되면 같은 모임
  }
  const out = [];
  hs.forEach((h, k) => {
    const body = rows.slice(h.at + 1, hs[k + 1] ? hs[k + 1].top : undefined);
    if (h.cont && out.length) out[out.length - 1].body.push(...body); else out.push({ m: h.m, title: rows.slice(h.top, Math.max(0, h.at)), body });
  });
  return out;
};

/* ───────────── 칸 해석 ───────────── */
/* 예/아니오: 아는 표현만. 모르는 글자는 null(확인 필요). 부정을 먼저 봄 — '운행 안해요'·'참여 못해요' */
const NEG = /불가|불참|없|않|못|아니|어려|힘들|힘듦|싫|패스|취소|[미비](운행|희망|참여|참석|동승)|안\s*(해|합|할|함|하|갑|가요|갈|감|돼|되|됩|됨|탑|타|탈|몰|끌|가)/;
const ynOne = (t) => {
  if (!t) return null;
  if (/문제\s*없|이상\s*없/.test(t)) return true;
  if (/상관|무관|아무거나|둘\s*다|미정|모름|모르|고민|글쎄|협의|아직|여부|반반|아마|불확실|불투명|확실치|확실하지|봐서|봐야|수도\s*있|\?/.test(t)) return null;
  if (/^(✕|✖|×|❌|-+$|불|노$|노노|ㄴ+$|0$)/.test(t) || /^(x|n|no|false)(?![a-z0-9])/i.test(t) || /(운행|운전|차량|자차|카풀|참여|참석|희망|동승|[\s가-힣])\s*[x✕×](?![a-z0-9])/i.test(t)) return false;
  const neg = t.match(NEG);
  if (neg) return /참여|참석|참가|가능|희망|원해|원합|부탁/.test(t.slice(neg.index + neg[0].length)) ? null : false;  // '숙박은 안하고 참여' 는 불참이 아님 → 확인
  if (/듯|것\s*같|편도/.test(t)) return null;
  if (/^(ㅇ|○|◯|⭕|✓|✔|✅|네|예|넵|넹|있|유$|응)/.test(t) || /^(o|v|y|yes|true|ok)(?![a-z0-9])/i.test(t) || /(운행|운전|참여|참석|희망|차량)\s*[o○◯](?![a-z0-9])/i.test(t) || /가능|운행|운전|희망|필요|참여|참석|할게|합니다|해요|원해|원합|부탁|탈게|타고/.test(t)) return true;
  return null;
};
E.yn = (s) => {
  const t = String(s ?? '').trim();
  if (!t) return null;
  for (const c of t.replace(/\([^)]*\)/g, ' ').split(/[,./;\n]+/).map((x) => x.trim())) { const v = ynOne(c); if (v != null) return v; if (c && /미정|모름|모르|고민|협의|여부|불확실|불투명|확실/.test(c)) return null; }
  return ynOne(t);
};
const BYBUS = /버스|셔틀|(?<!전)기차|KTX|SRT|ITX|대중교통|지하철|전철|택시/i;
/* 전기차라고 적었는지 ('전기차 아님'·'전기차 X'·'비전기차' 는 아님) */
E.ev = (s) => /전기\s*(?:자동)?차|(?<![a-z])EV ?\d?(?![a-z])/i.test(s) && !/비\s*전기|(?:전기\s*(?:자동)?차|(?<![a-z])EV)(?:\s*여부)?\s*(?:는|가)?\s*[(:=-]?\s*(?:아[니닌닙님녜녀]|안|없|해당\s*없|미해당|말고|no?(?![a-z])|노(?![가-힣])|[x✕✖×❌](?![a-z0-9]))/i.test(s);
/* 차량운행 칸: 운전한다는 말만 '예'. '카풀 희망'·'버스 타고 가요' 같은 말은 운전이 아님, 뜻이 갈리면 null(확인) */
E.car = (s) => {
  const t = String(s ?? '').replace(/(운행|운전)\s*희망/g, '$1 가능').replace(/[ \t]+/g, ' ').trim();
  if (!t) return null;
  if (/(?<!전기 ?(?:자동 ?)?)(차|차량|면허)\s*(가|는|은|도)?\s*(없|미보유|아[님니닌]|[x✕×❌](?![a-z]))|장롱|뚜벅/i.test(t)) return false;
  const y = E.yn(t), drive = /운행|운전|자차|자가용|(제|내|본인)\s*차|태워\s*(드|줄)|태울/.test(t);
  if (BYBUS.test(t) || /필요|희망|얻어|태워\s*(주|줘|달)|구함|구해|구합|부탁|타고/.test(t)) return drive ? (y === false ? false : null) : /^희망\S*$/.test(t) ? null : false;
  if (/동승|합승|탑승|카풀/.test(t) && !drive) return /^(동승|합승|탑승)/.test(t) && !/가능|\d/.test(t) && y !== false ? false : null;
  if (y == null && /자차|자가용|(제|내|본인)\s*차|차량?\s*(이|가)?\s*있|태워\s*드/.test(t) && !/미정|모름|모르|고민|협의|여부|\?/.test(t)) return true;
  return y;
};
/* 카풀희망 칸: 다른 방법으로 간다는 말은 '아니오' */
E.want = (s) => {
  const t = String(s ?? '').trim();
  if (/상관|무관|아무|둘\s*다/.test(t)) return true;
  const y = E.yn(t);
  if (/면\s.*(카풀|동승)/.test(t)) return null;  // '버스 안되면 카풀'
  if (y !== false && (BYBUS.test(t) || /따로|혼자|개별|각자/.test(t))) return /카풀|동승|희망|원해|원합|필요|부탁|태워/.test(t) ? null : false;
  return y == null && /태워\s*(주|줘|달)|같이\s*(가|타)|^카풀$/.test(t) ? true : y;
};
/* 한 방향만: '갈 때만'·'오는 편만'·'갈 때 O, 올 때 X' → { only: 'dep' | 'ret' | null, txt: 그 방향에 적은 말, man: '만'으로 적음 } */
E.oneWay = (s) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim(), D = { dep: null, ret: null };
  let man = null;
  t.split(/(?=갈 ?때|(?<!귀)가는|올 ?때|오는|돌아올|귀가|복귀|출발 ?만|도착 ?만)/).forEach((x) => {
    const m = x.match(/^(?:(갈 ?때|가는 ?(?:편|길|때|날|것|거)?|출발|도착)|(올 ?때|오는 ?(?:편|길|때|날|것|거)?|돌아올 ?때|귀가|복귀)) ?(만|에는|에|은|는|엔)?/);
    if (!m) return;
    const k = m[1] ? 'dep' : 'ret', txt = x.slice(m[0].length).replace(/^[\s:=·]+|[\s,/·;]+$/g, ''), no = /(^|\s)[x✕✖×](?![a-z0-9])|^(n|no)$/i.test(txt) || NEG.test(txt) || BYBUS.test(txt) || /따로|개별|각자/.test(txt);
    D[k] = { txt, no };
    if (m[3] === '만') man = man ? 'both' : k;
  });
  const other = { dep: 'ret', ret: 'dep' };
  if (man && man !== 'both') return { only: D[man].no ? other[man] : man, txt: D[man].no ? '' : D[man].txt, man: true };
  for (const k of ['dep', 'ret']) if (D[k]?.no && !D[other[k]]?.no) return { only: other[k], txt: D[other[k]]?.txt || '', man: false };
  return { only: null, txt: t, man: false };
};
E.only = (s) => E.oneWay(s).only;
/* → { people: 태울 사람 수, skis, net: 운전자를 뺀 수가 확실한지, odd: 적힌 것을 다 못 읽음, len: 장비 길이 제한('데크 180 이하'), seat: '5인승' 처럼 차만 적음 } */
const GEARW = /스키(?!장)|보드|장비|데크|플레이트/;
/* 태울 자리가 없다는 말 */
const FULL = /만석|꽉|자리\s*(?:가|는|도)?\s*(?:없|[x×✕](?![a-z]))|마감|못\s*태|태[워우]\S*\s*(?:못|안|어려|어렵|힘|불가|[x×✕](?![a-z]))|다\s*찼/i;
const NOT = '(?:없|불가|못|안 ?[되됨돼실들]|[x✕×❌](?![a-z]))';
E.cap = (s) => {
  const KO = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 하나: 1, 둘: 2, 셋: 3 }, G = '스키|보드|장비|데크|플레이트';
  let t = String(s ?? '').replace(/\s+/g, ' ').trim().replace(/(한|두|세|네|다섯|여섯) ?(명|사람|대(?!여)|개(?!인)|장(?!비))/g, (m, n, u) => `${KO[n]}${u === '사람' ? '명' : u}`).replace(/((?:스키|보드|장비|데크|플레이트)(?:은|는|를|을|도)? ?)(하나|둘|셋)(?! ?다|도)/g, (m, a, n) => `${a}${KO[n]}개`);
  const o = { people: null, skis: null, net: false, odd: false, len: '', seat: false };
  if (!t) return o;
  /* '한 사람에 하나씩' */
  const PER = /(?:1 ?|한 ?)?(?:인|명|사람)당|각자|(?<![가-힣])각(?![가-힣])/g, per = PER.test(t) || /\d ?(?:대|개|세트|셋트|장)?씩/.test(t);
  t = t.replace(PER, ' ').replace(/씩/g, ' ').replace(/\s+/g, ' ').trim();
  /* 세 자리 수와 '1.6m' 는 대수가 아니라 길이 */
  const LEN = /(?<![\d.])(?:(?:1\d\d|2[0-5]\d)(?!\d) ?(?:cm|㎝|센치(?:미터)?|센티(?:미터)?)?|[12](?:\.\d{1,2})? ?(?:m|미터)(?![a-z]))(?: ?(?:이하|까지|미만|이내|정도))?/gi, tidy = (x) => x.replace(/^[\s/,·~()+-]+|[\s/,·~(+-]+$/g, '').replace(/^([^(]*)\)$/, '$1');
  o.len = t.split(/[,/·]/).filter((x) => x.match(LEN)).map((x) => tidy(x.replace(/(?:사람|인원)? ?(?<![\d.])\d{1,2} ?(?:명|인승?)(?: ?(?:가능|까지|정도))?/g, ' ').replace(/(?:스키|보드|장비|데크)? ?(?<![\d.])\d{1,2} ?(?:대|세트|셋트|개|장(?!비))/g, ' ').replace(/\s+/g, ' '))).filter(Boolean).join(', ');
  const mark = t.replace(LEN, '§');  // 길이가 있던 자리를 남긴 글 — '데크 180 이하, 스키 불가' 의 데크는 되는 것
  t = tidy(t.replace(LEN, ' ').replace(/\s+/g, ' '));
  t = t.replace(/(?:자?차량?) ?\d+ ?대/g, ' ');  // '차 1대' 는 스키 대수가 아님
  const num = (re) => { const m = t.match(re); return m ? +m[1] : null; }, cnt = (w) => num(new RegExp(`(?:${w})[ :=은는이]{0,3}(\\d+)(?!\\d| ?(?:명|인|분))`));
  const cond = /(?<!포함하|포함해|합치|합하)면(?![가-힣])|[있없]을 ?[시때]|경우|싣게/.test(t);  // '장비 없으면 4명' 은 장비를 못 싣는다는 말이 아님
  /* 못 싣는다고 적은 것: 모두인지, 스키·보드 가운데 하나인지 */
  const pair = mark.replace(/(?:스키|플레이트) ?[/,·&+]? ?(?:와|랑|이랑|하고|및)? ?(?:보드|데크)|(?:보드|데크) ?[/,·&+]? ?(?:와|랑|이랑|하고|및)? ?(?:스키(?!장)|플레이트)/g, '장비'), ban = (w) => !cond && new RegExp(`(?:${w})(?:은|는|를|도|가|이)? ?(?:적재|캐리어|거치대?|실을 ?(?:자리|공간|데|곳|수)|싣기|넣을 ?(?:자리|공간|데|곳))?(?:이|가|는|은)? ?${NOT}`, 'i').test(pair);
  const S = /스키(?!장)|플레이트/, B = /보드|데크/, no = [ban('장비'), ban('스키|플레이트'), ban('보드|데크')], part = !no[0] && no[1] !== no[2] && (no[1] ? B : S).test(pair);
  if ((no[0] || no[1] || no[2]) && !part) o.skis = 0;
  o.people = num(/(?<![A-Za-z0-9])(\d+) ?[~-] ?\d+ ?(?:명|인(?!승))/) ?? num(/(?:사람|인원|동승|성인)[ :=은는이]{0,3}(\d+)(?! ?인승)/) ?? num(/(?<![A-Za-z0-9])(\d+) ?(?:명|인(?!승))/) ?? num(/(?<!(?:스키|보드|장비|데크|플레이트|짐)[^/,·]{0,6})포함(?:해서|하여)? ?(\d+)(?! ?[대인])/);
  const seat = num(/(?<![A-Za-z0-9])(\d+) ?인승/), incl = /(?<!(?:스키|보드|장비|데크|플레이트|짐)[^/,·]{0,6})포함/.test(t);  // '장비 포함' 은 운전자를 센 것이 아님
  if (o.people == null && seat != null) { o.people = Math.max(0, seat - 1); o.net = o.seat = true; }  // 몇 명 태울지 따로 적었으면 그 수가 먼저
  else if (o.people != null && /제외|빼고|외에?\s*\d/.test(t)) o.net = true;
  else if (o.people != null && incl) { o.people = Math.max(0, o.people - 1); o.net = true; }
  const a = cnt('장비'), sk = cnt('스키|플레이트'), bd = cnt('보드|데크'), both = sk != null && bd != null ? sk + bd : null;
  o.skis = o.skis ?? a ?? both ?? sk ?? bd ?? num(/(?<![A-Za-z0-9])(\d+) ?(?:대|세트|셋트|개|장(?!비))/);
  if (o.people == null && o.skis == null) { const m = tidy(o.len ? t.replace(/(?:스키|보드|장비|데크|플레이트)$/, '') : t).match(/^(?:최대|총)? ?(\d+)(?: ?[/,· ] ?(\d+))?$/); if (m) { o.people = +m[1]; o.skis = m[2] != null ? +m[2] : null; } }
  const full = FULL.test(t), none = /^(?:없\S*|불가\S*|[x✕×❌]|안 ?\S+)$/i.test(t);
  if (o.people == null && (full || none)) o.people = 0;
  if (per && o.skis) { if (o.people && !(S.test(pair) && B.test(pair)) && !/스키.{0,3}보드|보드.{0,3}스키/.test(mark)) o.skis *= o.people; else o.odd = true; }  // '스키·보드 각 2대' 는 사람마다인지 갈림
  /* 다 읽었는지 — 스키 얘기가 있는데 몇 대인지 못 읽음('스키·보드 가능' 이나 길이만 적은 것은 대수 제한이 없는 것), 사람 수가 둘, 조건이 붙음 */
  const i = t.search(GEARW), g = i < 0 ? '' : t.slice(i), heads = new Set([...t.replace(/\d+ ?[~-] ?(?=\d+ ?(?:명|인))/g, '').matchAll(/(\d+) ?(?:명|인(?!승))/g)].map((m) => m[1]));
  const rest = g.replace(/(?:사람|인원|최대|총)? ?\d+ ?(?:명|인승?)/g, '').replace(new RegExp(`가능\\S{0,3}|무관\\S{0,2}|(?:상관|제한) ?없\\S{0,3}|있(?:음|어요|습니다)|실을 ?수|실어|싣기|괜찮\\S{0,3}|넉넉\\S{0,2}|충분\\S{0,2}|얼마든지|많이|모두|전부|둘 ?다|캐리어|루프\\S{0,2}|적재|탑재|포함|길이|사이즈|ok|o(?![a-z])|${G}|까지|정도|이하${o.len ? '|만' : ''}|[로은는이가을를도다]|[\\s,/·&+()~.:-]`, 'gi'), '');
  const yes = /가능|무관|상관 ?없|제한 ?없|실을 ?수 ?있|괜찮|넉넉|충분|얼마든지|많이|ok|(?<![a-z])o(?![a-z])/i.test(g), doubt = /불가|못|미정|모르|모름|모를|여부|협의|확인|[한할] ?지|할까|\?|애매|안 ?[되돼됨들]/.test(g);
  o.odd = o.odd || o.people == null || none || heads.size > 1 || (full && o.people > 0) || (cond && (!!g || /짐/.test(t))) || part || (a != null && both != null && a !== both) || (o.skis == null && !!g && (doubt || !!rest || !(o.len || yes))) || (o.skis > 0 && /미정|모르|모름|모를|여부|협의|확인|[한할] ?지|할까|\?|애매|또는|혹은|(?<![a-z])or(?![a-z])/i.test(g));
  return o;
};
/* 실을 장비가 있는지: 스키·보드만 자리를 차지 (의류·부츠·고글, 빌리는 것은 제외). 항목마다 따로 봄 */
E.gear = (s) => String(s ?? '').split(/[,/·+&\n]| 및 /).map((x) => x.trim()).some((t) => t && !/없|안\s|안함|대여|렌탈|렌트|빌/.test(t) && !/^(x|n|no|-+|무)$/i.test(t) && !/[\s가-힣]x$/i.test(t)
  && (/데크|플레이트|스틱|폴(?!대|라)|풀\s*(장비|세트|셋)|전부|전체|모두|다\s*있|장비\s*(있|보유|o)|(개인|본인|자가|자기|내|제)\s*(장비|스키|보드)|스키(?!\s*(복|바지|장갑|고글|양말|화|부츠|장(?!비)))|보드(?!\s*(복|바지|장갑|고글|양말|게임|화)|부츠)/i.test(t) || /^(장비|개인|풀|o|ㅇ|○|◯|⭕|✓|✔|✅|v|y|yes|true|예|네|넵|보유.*|있.*|유)$/i.test(t))) ? 1 : 0;
/* 스키·보드 개수: '스키 2, 보드' → { ski: 2, board: 1 }. 무엇인지 안 적었으면('풀장비') 스키 하나로 두고 odd */
E.gears = (s) => {
  const o = { ski: 0, board: 0, odd: false };
  if (!E.gear(s)) return o;
  String(s).split(/[,/·+&\n]| 및 /).forEach((t) => {
    if (!E.gear(t)) return;
    const k = /보드|데크/.test(t) ? 'board' : /스키|플레이트|스틱|폴/.test(t) ? 'ski' : null, m = t.match(/(\d)\s*(대|개|세트|셋트|벌)?\s*$/);
    if (/스키.*보드|보드.*스키/.test(t)) { o.ski = o.ski || 1; o.board = o.board || 1; } else if (k) o[k] = m ? Math.min(9, o[k] + +m[1]) : o[k] || 1;
  });
  if (!o.ski && !o.board) { o.ski = 1; o.odd = true; }
  return o;
};
/* 장비 칸에 적힌 말을 못 알아들음 → 확인 */
E.gearOdd = (s) => { const t = String(s ?? '').trim(); return !!t && !E.gear(t) && !/없|안\s|안함|대여|렌탈|렌트|빌|부츠|복|바지|장갑|고글|양말|화|헬멧|의류|옷|보호대|이너|자켓|재킷|^(x|n|no|false|-+|무|ㄴ+|아니\S*|✕|✖|×|❌|0)$/i.test(t); };
const PART = { am: '오전', pm: '오후', night: '야간' };
const okMD = (a, b) => a >= 1 && a <= 12 && b >= 1 && b <= 31;
const partOf = (m) => (m < 720 ? 'am' : m < 1080 ? 'pm' : 'night');
const DAYS = '일월화수목금토';
const HOUR = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
/* 여러 가지로 적은 날짜·시각을 한 꼴로: 2026-12-27 → 12/27, 10:00 PM → 오후 10:00, 일욜 → 일요일, 아홉시 → 9시 */
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/(?<!\d)20\d\d ?[-./년] ?(\d{1,2}) ?[-./월] ?(\d{1,2})(?!\d)( ?일)?\.?/g, ' $1/$2 ').replace(/([월화수목금토일])욜/g, '$1요일')
  .replace(/(\d{1,2}(?::\d{2}){1,2}) ?([ap])\.?m\b\.?/gi, (m, t, a) => `${/a/i.test(a) ? '오전' : '오후'} ${t}`).replace(/(?<![\d:])(\d{1,2}) ?([ap])\.?m\b\.?/gi, (m, h, a) => `${/a/i.test(a) ? '오전' : '오후'} ${h}시`).replace(/\b([ap])\.?m\b\.? ?(?=\d)/gi, (m, a) => (/a/i.test(a) ? '오전 ' : '오후 '))
  .replace(/(?<![가-힣])(열두|열한|열|아홉|여덟|일곱|여섯|다섯|네|세|두|한) ?시(?!간)/g, (m, h) => `${HOUR[h]}시`).replace(/(?<![\d/.:])(\d{1,2}) ?[~-] ?(\d{1,2}) ?시(?!간)/g, '$1시~$2시').trim();
const dateIn = (t) => norm(t).match(/(\d{1,2})\s*[/.월]\s*(\d{1,2})/);
/* 요일: '토요일'·'토 오전'·'(토)'. '갈 수 있어요'·'일 끝나고' 의 수·일은 요일이 아님 */
const DOW = /([월화수목금토일])요일|(?<=^|[\s(,/~·])([월화수목금토일])(?=[\s),/~·]|$|오전|오후|새벽|아침|점심|낮|저녁|밤|야간|심야)(?! ?(?:있|없|끝|마치|마감|때문|보고|하고|정도))/g;
const dowIn = (t) => { const m = [...norm(t).matchAll(DOW)][0]; return m ? DAYS.indexOf(m[1] || m[2]) : null; };
const PARTS = /오전|아침|새벽|오후|점심|정오|낮|주간|저녁|야간|밤|심야/g;
/* '1일차 오전 도착' · '2일차 오후 종료 후' · '12/27 15시' · '일요일 오후' → {d: 며칠째, part, t: 분, ask: 확인 필요}
   아는 말(날·때·시각)을 자리와 함께 모두 찾아, 서로 다른 것이 둘 이상이면 하나를 고르되 ask 를 켬 — 조용히 틀리지 않게.
   ctx: { md: [월,일], dow: 0~6 } = 첫날. k: 'dep'(스키장 도착) | 'ret'(스키장 출발) */
E.slot = (s, ctx = {}, k = 'dep') => {
  const raw = String(s ?? '').replace(/\s+/g, ' ').trim();
  const o = { d: null, part: null, t: null, any: false, raw };
  if (!raw) return o;
  let t = norm(raw).replace(/자정/g, '밤 12시');
  const anyW = /상관 ?없|무관|아무 ?때|언제든|언제나|(다|모두|전부) ?가능|맞출|맞춰/.test(t);
  if (/또는|혹은|아니면|\bor\b|미정|모름|모르|글쎄|고민|\?|빼고|말고|제외|불가|못|안 ?[되돼됨]/i.test(t)) o.ask = true;
  /* '금 밤 출발 토 새벽 도착' 처럼 둘 다 적었으면 이 칸이 묻는 쪽(가는 편 = 도착, 오는 편 = 출발) 앞 구절을 봄 */
  const key = k === 'dep' ? '도착' : '출발', p = t.lastIndexOf(key);
  let a = 0, b = t.length;
  if (p > 0) { b = p; for (const m of t.slice(0, p).matchAll(k === 'dep' ? /출발\S*/g : /(타고|하고|놀고|먹고|끝나고|도착\S*|(?<!오)후에?)(?= )/g)) a = m.index + m[0].length; }
  const take = (re, f) => { const L = []; for (const m of [...t.matchAll(re)]) { const v = f(m); if (v === undefined) continue; L.push({ v, i: m.index }); t = t.slice(0, m.index) + ' '.repeat(m[0].length) + t.slice(m.index + m[0].length); } return L; };
  const near = (L) => { const q = L.filter((x) => x.i >= a && x.i < b); return q.length ? q : L; }, uniq = (L) => new Set(L.map((x) => x.v)).size;
  /* 날 */
  const nth = (mo, dd) => { if (!ctx.md) return null; let n = Math.round((Date.UTC(2026, mo - 1, dd) - Date.UTC(2026, ctx.md[0] - 1, ctx.md[1])) / 864e5); if (n < -180) n += 365; return n >= -2 && n <= 9 ? Math.max(0, n + 1) : null; };  // 12/31 → 1/1
  const day = [...take(/(\d) ?일 ?차/g, (m) => +m[1]), ...take(/전날|전일|전야/g, () => 0), ...take(/당일|첫째? ?날/g, () => 1), ...take(/둘째 ?날|다음 ?날|이튿날|익일/g, () => 2), ...take(/셋째 ?날/g, () => 3),
    ...take(/(\d{1,2}) ?[/.월] ?(\d{1,2})( ?일(?!요))?/g, (m) => (okMD(+m[1], +m[2]) ? nth(+m[1], +m[2]) : undefined)),
    ...take(/(?<!\d)(\d{1,2}) ?일(?!요)/g, (m) => { if (!ctx.md) return null; const n = nth(ctx.md[0], +m[1]); if (n != null) return n; const q = nth(ctx.md[0] % 12 + 1, +m[1]); return q != null && q <= 4 ? q : null; })];
  const dw = take(DOW, (m) => (ctx.dow == null ? null : (DAYS.indexOf(m[1] || m[2]) - ctx.dow + 8) % 7));  // 첫날 전날(0) ~ 6일차
  const ds = near([...day, ...dw].sort((x, y) => x.i - y.i));
  if (ds.length) { o.d = (ds.find((x) => x.v != null) || ds[0]).v; if (uniq(ds) > 1 || o.d == null) o.ask = true; }
  /* 때 · 시각: 시각은 바로 앞에 적힌 때(오전·오후)를 따름 */
  const pv = (w) => (/오전|아침|새벽/.test(w) ? 'am' : /저녁|야간|밤|심야/.test(w) ? 'night' : w === '주간' && k === 'dep' ? undefined : 'pm');
  const parts = [...t.matchAll(PARTS)].map((m) => ({ v: pv(m[0]), i: m.index })).filter((x) => x.v);
  const times = near([...t.matchAll(/(\d{1,2}) ?(?:: ?(\d{2})(?::\d{2})?|시(?!간) ?(?:(\d{1,2})(?: ?분|(?![\d ]*[:시일/]))|(반))?)/g)].map((m) => {
    const before = parts.filter((x) => x.i < m.index).pop(), pt = (before || (parts.length === 1 && parts[0]) || {}).v || null, mi = m[4] ? 30 : +(m[2] || m[3] || 0), h24 = m[2] && /^0/.test(m[1]);
    let h = +m[1], q = false;
    if (pt === 'night') { if (h < 5 || h === 12) h += h === 12 ? 12 : 24; else if (h < 12) h += 12; }  // 밤 12시 = 24:00, 밤 1시 = 다음 날 01:00
    else if (pt === 'pm') { if (h >= 1 && h < 12) h += 12; }
    else if (pt === 'am') { if (h >= 12) q = true; }
    else if (h === 0 || (h <= 11 && !h24)) { if (k === 'ret' && h >= 1 && h <= 6) h += 12; else if (k === 'ret' || h <= 6) q = true; }  // 오전·오후를 안 적음
    return { i: m.index, v: q || h > 28 || mi > 59 ? null : h * 60 + mi, pt };
  }));
  if (times.length) {
    const x = times.find((y) => y.v != null), vs = times.map((y) => y.v);
    if (vs.includes(null) || Math.max(...vs) - Math.min(...vs) > 60) o.ask = true;
    if (x && !anyW) { o.t = x.v; o.part = x.pt && x.pt !== 'pm' ? x.pt : partOf(x.v); } else o.part = (x || times[0]).pt || (x ? partOf(x.v) : null);
    if (!new RegExp(key).test(raw) && new RegExp(k === 'dep' ? '출발' : '도착').test(raw)) o.ask = true;  // 집에서 떠나는 시각을 적은 듯
  } else {
    const ps = near(parts);
    if (ps.length) { o.part = ps[0].v; if (uniq(ps) > 1) { if (anyW) o.part = null; else o.ask = true; } }
  }
  if (anyW && o.d == null && !o.part && !o.ask) o.any = true;
  if (o.d != null && !o.part && !anyW) o.ask = true;  // 날만 적음
  return o;
};
E.slotLabel = (s) => (s.any ? '상관없음' : s.d == null && !s.part ? (s.raw || '미입력')
  : [s.d === 0 ? '전날' : s.d != null ? `${s.d}일차` : '', PART[s.part] || '', s.t != null ? `${String(Math.floor(s.t / 60) % (s.t < 1500 ? 25 : 24)).padStart(2, '0')}:${String(s.t % 60).padStart(2, '0')}` : ''].filter(Boolean).join(' '));
const known = (s) => !s.any && (s.d != null || !!s.part);
const full = (s) => !s.any && s.d != null && !!s.part;
/* 같은 차로 갈 수 있는 시간인지. 한쪽이라도 '상관없음'·미입력이면 가능(미입력은 화면에 '시간 확인') */
const TOL = 60;  // 시각이 둘 다 있으면 1시간 차이까지
E.compat = (a, b) => {
  if (a.any || b.any || !known(a) || !known(b)) return true;
  if (a.d != null && b.d != null && a.d !== b.d) return false;
  if ((a.min && b.d != null && b.d < a.min) || (b.min && a.d != null && a.d < b.min)) return false;  // 묵는 사람은 첫날 돌아가는 차에 안 태움
  if (a.t != null && b.t != null) return Math.abs(a.t - b.t) <= TOL;
  return !a.part || !b.part || a.part === b.part;
};
/* 숙박 여부 → 박 수 | 'Y'(묵지만 며칠인지 모름) | null */
const nights = (s) => { const t = String(s ?? '').trim(), m = t.match(/(\d)\s*박/), y = E.yn(t); return m ? +m[1] : /당일|무박|비숙박/.test(t) || y === false ? 0 : /^일박/.test(t) ? 1 : /^이박/.test(t) ? 2 : y || /숙박|콘도|묵|잡니다|자고|잘게/.test(t) ? 'Y' : null; };

/* 제목 줄 '12/26(토) 하이원' · '2026.12.26 하이원 1박2일' → 날짜·스키장·박 수. 날짜가 여럿이면 마감·입금 날짜는 빼고 스키장 이름이 있는 줄 먼저 */
E.title = (rows, resorts, today) => {
  const lines = rows.map((r) => r.join(' ').replace(/\s+/g, ' ').replace(/\d{2,4} ?[/~-] ?\d{2,4} ?(시즌|동계)/g, ' ').replace(/(?<![\d/.-])(?:20\d\d|[23]\d) ?([./-]) ?(\d{1,2}) ?\1 ?(\d{1,2})(?!\d)/g, (m, c, a, b) => (okMD(+a, +b) ? ` ${a}/${b}` : m)).replace(/(?:20)?\d\d ?년 ?(\d{1,2}) ?월 ?(\d{1,2})/g, ' $1/$2'));
  const txt = lines.join(' '), flat = (t) => t.replace(/\s/g, ''), named = (r, t) => [r.name, ...(r.alias || [])].some((n) => n && flat(t).includes(flat(n)));
  const r = resorts.find((x) => named(x, txt));
  const hits = lines.flatMap((l) => [...l.matchAll(/(?<!\d)(\d{1,2}) ?[/.월-] ?(\d{1,2})(?!\d)일?/g)].filter((m) => okMD(+m[1], +m[2])).map((m) => {
    const rest = l.slice(m.index + m[0].length), other = /(마감|신청|입금|접수|모집|작성|수정일?|업데이트|회신)\S*\s*:?\s*$/.test(l.slice(0, m.index)) || /^\s*(\([^)]*\))?\s*(까지|마감)/.test(rest);
    return { md: [+m[1], +m[2]], rest, score: (other ? 2 : 0) + (r && !named(r, l) ? 1 : 0) };
  }));
  const hit = hits.reduce((a, b) => (a && a.score <= b.score ? a : b), null), md = hit ? hit.md : null;
  const w = hit ? hit.rest.match(/^\s*[([]?\s*([월화수목금토일])(?=요일|\s*[)\],~·/]|\s|$)/) : txt.match(/\(\s*([월화수목금토일])(?:요일)?\s*[),~]/) || txt.match(/([월화수목금토일])요일/);
  const bak = txt.match(/(\d)\s*박/), rg = hit && hit.rest.match(/^\s*(?:\([^)]*\))?\s*[~-]\s*(?:(\d{1,2})\s*[/.월]\s*)?(\d{1,2})(?!\s*[:시\d])/);
  let n = bak ? +bak[1] : null;
  if (n == null && rg) { let x = Math.round((Date.UTC(2026, +(rg[1] || md[0]) - 1, +rg[2]) - Date.UTC(2026, md[0] - 1, md[1])) / 864e5); if (x < -300) x += 365; if (x >= 1 && x <= 6) n = x; }
  // 연도가 없으니 오늘에서 가장 가까운 그 날짜로 요일을 정함
  const now = Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6, 8));
  const at = md ? [-1, 0, 1].map((k) => Date.UTC(+today.slice(0, 4) + k, md[0] - 1, md[1])).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] : null;
  const dow = w ? DAYS.indexOf(w[1]) : md ? new Date(at).getUTCDay() : null;
  return { md, dow, n, ahead: at == null ? null : Math.round((at - now) / 864e5), rid: r ? r.id : null, text: rows.map((x) => x.filter(Boolean).join(' ')).filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 60) };
};

/* ───────────── 출발지 → 좌표 ───────────── */
const kmOf = (a, b) => {
  const R = Math.PI / 180, p = a[0] * R, q = b[0] * R;
  const h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[1] - a[1]) * R / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
E.km = kmOf;
const ROAD = 1.3;  // 직선거리 → 도로거리 어림값
const SEOUL = [37.5665, 126.978];
const at = (p) => [p.lat, p.lon];
/* 넓은 지역: [중심, 반경 km] — 지역을 같이 적었을 때 그 안의 역을 고르고, 안 맞으면 확인을 요청 */
const METRO = { 서울: [SEOUL, 17], 부산: [[35.1796, 129.0756], 20], 대구: [[35.8714, 128.6014], 20], 인천: [[37.4563, 126.7052], 18], 광주광역시: [[35.1595, 126.8526], 15], 대전: [[36.3504, 127.3845], 15], 울산: [[35.5384, 129.3114], 20] };
const PROV = [[/^경기(도|권)?$/, [[37.45, 127.1], 75]], [/^강원(도|특별자치도)?$/, [[37.8, 128.3], 105]], [/^충(청)?북(도|)$/, [[36.8, 127.8], 80]], [/^충(청)?남(도|)$/, [[36.5, 126.9], 80]], [/^전(라)?북(도|특별자치도|)$/, [[35.7, 127.1], 80]], [/^전(라)?남(도|)$/, [[34.9, 126.9], 105]], [/^경(상)?북(도|)$/, [[36.4, 128.8], 120]], [/^경(상)?남(도|)$/, [[35.3, 128.3], 95]], [/^제주(도|특별자치도)$/, [[33.4, 126.5], 70]], [/^(충청|전라|경상|수도권)(도)?$/, null]];
/* 장소가 아닌 말 — '이동'(이동읍)·'자차' 등 */
const NOPLACE = /^(자차|자가용?|각자|직접|개별|대중교통|이동|미정|모름|본인|차|차량|카풀|회사|집|우리집|집앞|근무지|직장|학교|기차|버스|택시|지하철|앞|옆|뒤|편의점|현지|숙소|스키장|역|근방|정류장|주차장|환승|상관없음|없음|아무데나|아무|협의|가능|입구|[남북동서중]부|\d+분?|\d+번)$/;
/* 같은 이름이 수도권·대도시에 있을 때 후보에서 빼는 작은 역 */
const MINOR = { 판교: '서천군', 연산: '계룡시', 상동: '밀양시', 남포: '보령시', 신기: '삼척시' };
E.places = (list) => {
  const idx = new Map();
  const add = (k, p, al) => { if (!k) return; if (!idx.has(k)) idx.set(k, []); if (!idx.get(k).some((x) => x.p === p)) idx.get(k).push({ p, al }); };
  const all = list.map(([name, lat, lon, area, kind, alias]) => ({ name, lat, lon, area, kind, alias: alias || [] })).filter((p) => MINOR[p.name] !== p.area || p.kind !== 's');
  all.forEach((p) => {
    add(p.name, p); p.alias.forEach((a) => add(a, p, true));
    if (p.kind === 'p') { const b = p.name.replace(/(특별자치시|특별시|광역시|시|군|구|읍)$/, ''); if (b.length >= 2) add(b, p); }
  });
  const clean = (s) => s.replace(/남부\s*(?:시외)?\s*(?:버스)?\s*터미널/g, '남부터미널').replace(/지하철|전철|수도권|\d+\s*호선|KTX|SRT|ITX|GTX(-?[A-Z])?|\d+번?\s*출구|근처|부근|인근|쪽|주변|에서|출발|(?<!남부)(?:버스?\s*)?터미널/gi, ' ');
  /* 줄임말·버스터미널 → 역 이름 */
  const NICK = { 구디: '구로디지털단지', 가디: '가산디지털단지', DMC: '디지털미디어시티', 디엠씨: '디지털미디어시티', 고터: '고속터미널', 강남고속터미널: '고속터미널', 센트럴시티: '고속터미널', 동서울: '강변', 동서울터미널: '강변', 위례: '남위례', 이수: '총신대입구', 이수역: '총신대입구' };
  const get = (k) => { const f = idx.get(k); if (!f) return null; const d = f.filter((x) => !x.al); return (d.length ? d : f).map((x) => x.p); };  // 부역명(새절=신사)보다 진짜 이름 먼저
  const find = (w) => {
    const nk = NICK[w.toUpperCase()] || NICK[w.toUpperCase().replace(/역$/, '')]; if (nk) w = nk;
    const st = /역$/.test(w) && w.length > 1;
    for (const k of [w, w.replace(/역$/, ''), w.replace(/(특별자치시|특별시|광역시|시|군|구|읍|면|동)$/, ''), w.replace(/\d*동$/, ''), w.replace(/\d+$/, '')]) {
      const f = k && k.length >= (k === w ? 1 : 2) && get(k);
      if (f) { const s = st && k !== w ? f.filter((p) => p.kind === 's') : [], g = s.length ? s : f; return /동$/.test(w) && k !== w ? Object.assign([...g], { dong: true }) : g; }
    }
    return null;
  };
  /* '홍대' → 홍대입구, '가산' → 가산디지털단지: 이름이 그 말로 시작하는 역 */
  const starts = (w) => { w = w.replace(/(역|동)$/, ''); const h = w.length >= 2 ? all.filter((p) => p.kind === 's' && p.name.startsWith(w)) : []; return h.length && h.length <= 6 ? h : null; };
  /* 이름의 앞부분만 맞은 역에서, 뒤에 붙은 말이 흔한 것(입구·시장…)이 아니면 다른 곳일 수 있음 ('보라' → 보라매) */
  const TAIL = /^(대?입구|대학교?|시장|역|사거리|삼거리|공원|산성|온천|국제|디지털|중앙|터미널|[시구도]?청|\d*가)/;
  const rank = (p) => (p.kind === 's' ? 0 : 0.5) + (kmOf(at(p), SEOUL) < 70 ? 0 : 1);
  const metroOf = (w) => { const b = w.replace(/(특별시|광역시|시)$/, ''); return /^(서울|부산|대구|인천|대전|울산)$/.test(b) ? METRO[b] && { name: b, c: METRO[b] } : w === '광주광역시' || w === '전남광주' ? { name: '광주광역시', c: METRO.광주광역시 } : null; };
  /* 낱말 하나 → { w, got, size: 0 역 · 1 구·읍 · 2 시·군 · 3 광역시, st: 접두어로 찾음 } */
  const word = (w) => {
    const pv = PROV.find(([re]) => re.test(w)); if (pv) return { w, prov: pv[1] };
    if (NOPLACE.test(w)) return { w, skip: true };
    const mt = /역$/.test(w) ? null : metroOf(w);
    let got = find(w), st = false, ask = false;
    let far = false;
    if (!got) { got = starts(w); st = !!got; if (st) { const b = w.replace(/(역|동)$/, ''); far = got.some((p) => !TAIL.test(p.name.slice(b.length)) && !(b.length > 2 && p.name === `${b}앞`)); } }  // '효창공원' = 효창공원앞, '한대' 는 한양대일 수도
    else if (!mt && got.every((p) => p.kind === 'p' && /읍$/.test(p.name)) && !/읍$/.test(w)) { const h = starts(w); if (h) { got = [...h, ...got]; ask = true; } }  // '온양' = 온양온천(아산) / 온양읍(울주)
    /* '구미동' → 구미시, '명륜동' → 부산 명륜역: 동을 떼고 찾은 곳이 시·군이거나 수도권 밖이면 확인 */
    const dong = far || !!got?.dong && (/동동$/.test(w) || got.every((p) => rank(p) >= 1 || (p.kind === 'p' && /(시|군|읍)$/.test(p.name))));
    const ss = got ? got.filter((p) => p.kind === 's') : [], ps = got ? got.filter((p) => p.kind === 'p' && (!ss.length || !/읍$/.test(p.name) || ss.some((x) => kmOf(at(x), at(p)) < 15))) : [];
    const size = mt ? 3 : /역$/.test(w) || st || !ps.length ? 0 : ps.some((p) => /(시|군|주)$/.test(p.name)) ? 2 : 1;
    return { w, got, size, st, ask, mt, dong };
  };
  const inside = (p, h) => (h.prov ? kmOf(at(p), h.prov[0]) <= h.prov[1] : h.mt ? p.area === h.mt.name || kmOf(at(p), h.mt.c[0]) <= h.mt.c[1]
    : h.got.some((g) => g.kind === 'p' && (/(구|읍)$/.test(g.name) ? kmOf(at(p), at(g)) <= 9 : p.area === g.area || kmOf(at(p), at(g)) <= 12)));
  /* 시·군 이름과 같은 역('청주' = 청주시·청주역), 같은 이름의 가까운 역은 한 곳으로 */
  const merge = (got, st) => {
    const u = [], base = (p) => p.name.replace(/(특별자치시|특별시|광역시|시|군|구|읍)$/, '');
    [...got].sort((a, b) => rank(a) - rank(b)).forEach((p) => { if (!u.some((q) => q === p || (kmOf(at(q), at(p)) < 15 && (base(q) === base(p) || (q.kind !== p.kind && q.area === p.area) || (st && kmOf(at(q), at(p)) < 6))))) u.push(p); });
    return u;
  };
  /* → { q, p: 고른 곳|null, cands: 후보, sure } */
  return (q) => {
    const raw = String(q ?? '').trim();
    const out = { q: raw, p: null, cands: [], sure: false };
    if (!raw) return out;
    const inner = [...raw.matchAll(/[([](.*?)[)\]]/g)].map((m) => clean(m[1])).join(' ').split(/[\s,/·~>→-]+/).filter(Boolean);
    const segs = raw.replace(/\(.*?\)|\[.*?\]/g, ' ').split(/[,/·~>→&+]|->|\s-\s|\s(?:or|또는|혹은|아니면)\s/i).map((x) => x.trim()).filter(Boolean);
    let W = [];
    segs.forEach((s, i) => {
      const jr = s.replace(/\s+/g, ''), j = clean(s).replace(/\s+/g, '');
      const nk = NICK[jr.toUpperCase()], one = nk || (/\s/.test(s) && [jr, j, jr.replace(/역$/, ''), j.replace(/역$/, '')].find((k) => k && !NOPLACE.test(k) && get(k)));  // '가산 디지털단지'·'경기 광주'
      (one ? [one] : clean(s).split(/[\s-]+/).filter(Boolean).length ? clean(s).split(/[\s-]+/).filter(Boolean) : [s]).forEach((w) => W.push({ ...word(w), seg: i }));
    });
    inner.forEach((w) => { const x = word(w); if (x.prov || (x.got && !x.st)) W.push({ ...x, inner: true, seg: 0 }); });
    W = W.filter((x) => !x.skip && !(x.prov === null));
    const has = W.filter((x) => x.got || x.mt);
    if (!has.length) return out;
    const T = has.reduce((a, b) => (b.size < a.size || (b.size === a.size && !b.inner && (b.seg === a.seg || a.inner)) ? b : a));  // 가장 좁은 곳, 같으면 뒤에 적은 것 — '신길역 / 신풍역' 처럼 나눠 적은 곳끼리는 먼저 적은 것
    let got = T.got || [], ask = T.ask, more = [], dong = T.dong;
    if (!got.length) return out;
    if (T.size === 3 && /^(서울|인천)/.test(T.w)) ask = true;  // '서울' 만으로는 어디인지 모름
    if (T.size && W.some((x) => !x.got && !x.mt && !x.prov)) ask = true;  // '수원 ○○동' 처럼 더 좁은 곳을 못 찾음
    W.forEach((h) => {
      if (h === T || !(h.prov || h.mt || h.got)) return;
      const region = h.prov || h.mt || (h.size >= 1 && !(h.seg !== T.seg && h.size === 1 && h.got.some((p) => p.kind === 's')));
      if (region) {
        const ok = got.filter((p) => inside(p, h));
        if (ok.length) { got = ok; dong = false; return; }  // '부산 사직동' 처럼 지역이 맞으면 확실
        ask = true;
        if (h.got) { const c = h.got.find((p) => p.kind === 'p') || h.got[0], far = Math.min(...got.map((p) => kmOf(at(p), at(c)))); if (far <= 25) more.push(c); else { more.push(...got); got = [c]; } }
      } else {
        const d = (p) => Math.min(...h.got.map((x) => kmOf(at(x), at(p)))), lim = h.seg === T.seg && !/역$/.test(h.w) ? 8 : 3, ok = got.filter((p) => d(p) <= lim);  // '일산 백석'
        if (ok.length) got = ok; else { ask = true; more.push(...h.got); }
      }
    });
    const u = merge(got, T.st);
    merge(more, false).forEach((p) => { if (!u.includes(p)) u.push(p); });
    if (more.length) u.sort((a, b) => Math.floor(rank(a)) - Math.floor(rank(b)));
    out.cands = u; out.p = u[0]; out.sure = u.length === 1 && !ask && !dong;
    return out;
  };
};
E.placeLabel = (p) => (p.kind === 's' ? `${p.name}역 (${p.area})` : /(시|군|구)$/.test(p.name) || p.name === p.area ? (p.area && p.area !== p.name && !p.area.endsWith(` ${p.name}`) ? `${p.name} (${p.area})` : p.name) : `${p.name} (${p.area} 근처)`);

/* ───────────── 명단 만들기 ───────────── */
const mode = (L) => { const m = new Map(); L.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };
/* 한 칸에 여러 명: '나래 외 1명'·'나래+1' → 일행까지, '다온, 라온' → 두 사람 */
const names = (s) => {
  const m = s.match(/^(.+?)\s*(?:외|\+)\s*([1-6])\s*(?:명|인)?$/), L = s.split(/\s*[,&+·]\s*/);
  return m ? [m[1], ...Array.from({ length: +m[2] }, (_, i) => `${m[1]} 일행${+m[2] > 1 ? i + 1 : ''}`)] : L.length > 1 && L.length <= 6 && L.every((x) => /^[가-힣]{2,4}$/.test(x)) ? L : [s];
};
/* 카풀희망 칸에 '안 한다' 는 말만 있는지 (자차·운전 얘기는 덧붙어도 됨) */
const BARE = (s) => /^(?:[x✕✖×❌ㄴn0]+|no|노+|아니[오요]|안\s*(?:함|해요?|합니다|할게요)|미희망|불필요\S*|필요\s*(?:없\S*|x)|희망\s*(?:안\s*\S+|x|하지\s*않\S*|없\S*)|카풀\s*(?:안\s*(?:함|해요?|합니다)|x|불필요\S*|필요\s*없\S*|희망\s*(?:안\s*\S+|x|하지\s*않\S*)))$/i.test(s.replace(/자차|자가용|직접\s*운전|(?:본인|제가?|내가?)\s*(?:차량?|운전)(?:로)?|운전(?:자|함|해요|합니다|할게요|가능)?|차량?\s*(?:있\S*|소유|운행)|[(),./·\s]+/g, ' ').trim());
const NORIDE = new RegExp(`${FULL.source}|카[풀플]\\s*(?:은|는)?\\s*(?:불가|안|못|x)|혼자|따로|개별|가족|부모|남편|와이프|아내|(?:여자|남자)\\s*친구|여친|남친|친구(?:랑|와|들|하고)`, 'i');
const roster = (blk, find, resorts, today, def) => {
  const head = E.title(blk.title, resorts, today), c = blk.m;
  const cell = (r, k) => (k in c ? r[c[k]] || '' : ''), dash = (x) => /^[-–—~.·\s]+$/.test(x), v = (r, k) => cell(r, k).replace(/\s+/g, ' '), tx = (r, k) => (dash(v(r, k)) ? '' : v(r, k));  // '-' 만 적은 칸은 빈 칸
  const rows = blk.body.filter((r) => {
    const name = v(r, 'name'), some = v(r, 'from') || v(r, 'dep') || v(r, 'ret');
    if (/^(합계|총계|총원|계|이름|예시|ex\)?)$/i.test(name) || /^※/.test(name) || /예시|^ex|합계|총계|^계$/i.test(r[0] || '')) return false;
    return name && !/^\d+$/.test(name) ? true : !!some;  // 이름이 비었거나 숫자뿐이어도 출발지·시간을 적었으면 빠뜨리지 않음
  });
  if (def && !head.md) Object.assign(head, { md: def.md, dow: def.dow, n: head.n ?? def.n });  // 제목 없이 붙여넣은 표: 이 일정의 날짜로
  // 제목에 날짜가 없으면 가는 시간 칸에 가장 많이 적힌 날짜·요일을 첫날로
  if (!head.md) { const d = mode(rows.map((r) => dateIn(v(r, 'dep'))).filter((m) => m && okMD(+m[1], +m[2])).map((m) => `${+m[1]}/${+m[2]}`)); if (d) head.md = d.split('/').map(Number); }
  if (head.dow == null) { const w = mode(rows.map((r) => dowIn(v(r, 'dep'))).filter((x) => x != null)); if (w != null) head.dow = w; }
  const out = rows.flatMap((r) => {
    const carRaw = cell(r, 'car'), wantRaw = cell(r, 'want'), carWay = E.oneWay(carRaw), wantWay = E.oneWay(wantRaw), join = E.yn(cell(r, 'join')), cap = E.cap(cell(r, 'cap'));
    const car = !carWay.only || carWay.man ? E.car(carRaw) : E.car(carWay.txt), na = /^([-–—]+|해당\s*(사항)?\s*없음|n\/?a|없음)$/i.test(wantRaw);
    const want = wantWay.only ? true : (car && na) || dash(wantRaw) ? null : E.want(wantRaw);  // 운전자가 카풀희망 칸에 '-' 를 적은 것은 '따로 이동'이 아님
    // 태울 수를 적은 운전자의 '카풀희망 X' 는 얻어 탈 필요가 없다는 뜻. 태울 수 없이 X 면 따로 가되 태울 수 있는지 확인
    const plain = !BYBUS.test(wantRaw) && !/따로|혼자|개별|각자/.test(wantRaw), at = find(tx(r, 'from')), fr = tx(r, 'from');
    const taken = FULL.test(cell(r, 'cap')) || /이미|가족|일행|지인|친구|탑승(?! ?(?:가능|인원))|확정|찼/.test(cell(r, 'cap')), offer = car && cap.people > 0 && !cap.seat && !taken;  // 이미 탄 사람 수나 '5인승' 은 태워 준다는 말이 아님
    const bare = BARE(wantRaw) && !NORIDE.test(v(r, 'memo'));  // X 만 적었을 때만. 'X (동승자 있음)'·비고의 '자리 없어요' 는 물음
    const early = want !== true && !offer && !at.p && /선발대|(미리|먼저|따로|개별|각자)\s*\S*\s*(출발|이동|도착|감|가요|갑니다|갈)/.test(fr) && !/연락|협의|공지|픽업|문의/.test(fr);  // 출발지 칸에 '25일에 미리 출발'
    const role = want === false ? (offer && bare ? 'driver' : 'solo') : early ? 'solo' : car ? 'driver' : 'rider', ask = role === 'solo' && want === false && plain && (car ? cap.people !== 0 : car == null && cap.people > 0);
    const has = new Set(Object.keys(c).filter((k) => tx(r, k))), ride = { car, want, cap, taken, bare, early, noev: /^(?:아[님닌니]|휘발유|가솔린|디젤|경유|lpg)/i.test(cell(r, 'ev')) || E.yn(cell(r, 'ev')) === false, round: /왕복/.test(`${carRaw} ${wantRaw}`) };
    const no = v(r, 'name') || `이름 없음${/^\d+$/.test(r[0]) ? ` (${r[0]}번)` : ''}`;
    return names(no).map((name, i) => {
      const n = nights(v(r, 'stay')), dep = E.slot(v(r, 'dep'), head, 'dep'), ret = E.slot(v(r, 'ret'), head, 'ret');
      if (dep.part && dep.d == null && !dep.ask) dep.d = 1;
      const p = {
        name: name.slice(0, 40), out: join === false, joinBlank: 'join' in c && join == null, only: carWay.only || wantWay.only,
        role, has, ride, ask, carUnclear: car == null && (!!carRaw || cap.people != null || cap.skis != null), wantBlank: early ? want == null : 'want' in c && want == null && !(offer && (!wantRaw || na)),
        from: at, seats: cap.people, skis: cap.skis, net: cap.net, capOdd: (cap.people ?? 0) > 11 || (!!tx(r, 'cap') && cap.odd) || (cap.people > 0 && (FULL.test(v(r, 'memo')) || FULL.test(wantRaw))), gear: E.gear(cell(r, 'gear')), gearOdd: E.gearOdd(cell(r, 'gear')), dep, ret, n, level: cut(tx(r, 'level'), 20),
        ev: E.ev(carRaw) || E.ev(cell(r, 'cap')) || E.ev(cell(r, 'ev')) || E.yn(cell(r, 'ev')) === true, x: { gear: cell(r, 'gear'), stay: n, lift: tx(r, 'lift'), rental: v(r, 'rental'), memo: tx(r, 'memo'), len: cap.len },
      };
      return i ? { ...p, mate: true, role: p.role === 'solo' ? 'solo' : 'rider', carUnclear: false, seats: null, skis: null, net: false, capOdd: false, ask: false, ev: false, has: new Set([...has].filter((k) => !['car', 'cap', 'ev', 'memo'].includes(k))), x: { ...p.x, memo: '', len: '' } } : p;
    });
  }).map((p, i) => ({ id: `p${i}`, ...p }));
  /* 며칠째 돌아가는지 안 적은 사람: 숙박 칸 → 모임 전체가 며칠짜리인지 → 그래도 모르면 확인 요청 */
  const days = new Set();
  out.forEach((p) => { if (p.out) return; if (p.ret.d >= 2) days.add(p.ret.d); if (p.n > 0) days.add((p.dep.d ?? 1) + p.n); });
  if (head.n) days.add(head.n + 1);
  out.forEach((p) => {
    const r = p.ret;
    if (r.part && r.d == null && !r.ask) {
      if (typeof p.n === 'number') { r.d = (p.dep.d ?? 1) + p.n; if (p.dep.d === 0 && head.n && r.d !== head.n + 1) r.ask = true; }  // 전날부터 묵는 사람은 박 수가 전날부터인지 확인
      else if (p.n === 'Y') { if (days.size <= 1) r.d = [...days][0] || 2; else { r.min = 2; r.ask = true; } }
      else if (!days.size) r.d = 1;
      else r.ask = true;
    }
    delete p.n;
    const seq = { am: 0, pm: 1, night: 2 }, a = p.dep;
    if (r.d != null && a.d != null && (r.d < a.d || (r.d === a.d && r.part && a.part && seq[r.part] < seq[a.part]))) r.ask = true;  // 도착보다 먼저 돌아감
  });
  return { head, people: out, cols: Object.keys(c) };
};
/* 모임이 여러 개면 groups 에 모두, 기본은 오늘 이후 가장 가까운 것 */
E.people = (rows, find, resorts = [], today = '20261224', def = null) => {
  while (rows.length && rows.every((r) => !r[0]) && rows.some((r) => /^\d+$/.test(r[1] || ''))) rows = rows.map((r) => r.slice(1));  // 맨 앞 빈 열
  const gs = E.blocks(rows, resorts).map((b) => roster(b, find, resorts, today, def)).filter((g) => g.people.length);
  if (!gs.length) return null;
  const key = (g, i) => { const a = g.head.ahead; return a == null ? 1e5 - i : a >= 0 ? a : 1e4 - a; };
  const gi = gs.map((g, i) => [key(g, i), i]).sort((a, b) => a[0] - b[0])[0][1];
  return { ...gs[gi], gi, groups: gs.length > 1 ? gs : null };
};
E.nameKey = (s) => s.replace(/ 일행1$/, ' 일행');  // '외 1명' 이 '외 2명' 이 되어도 첫 일행은 같은 사람
/* 붙여넣은 표 → 이 일정에 넣을 기록. 모임이 여러 개면 날짜가 같은 것. 이미 있는 이름은 뺌 → { L, dup, other: 다른 날짜 } | null */
E.fromTable = (text, trip, find, resorts, today, have = new Set()) => {
  const md = [+trip.date.slice(5, 7), +trip.date.slice(8, 10)], dow = new Date(`${trip.date}T00:00:00Z`).getUTCDay();
  const got = E.people(E.parseTable(text), find, resorts, today, { md, dow, n: trip.n });
  if (!got) return null;
  const g = got.groups?.find((x) => x.head.md && x.head.md.join() === md.join()) || got;
  if (g.head.md && g.head.md.join() !== md.join()) return { L: [], dup: 0, other: g.head.md.join('/') };  // 다른 날 모임의 명단을 이 글에 넣지 않게
  const all = g.people.map((p) => ({ r: E.toRec(p), p })), keys = new Set([...have].map(E.nameKey)), old = all.filter(({ r }) => keys.has(E.nameKey(r.name)));
  return { L: all.filter((x) => !old.includes(x)).map((x) => x.r), dup: old.length, old };
};
/* 이미 있는 줄 a 를 표에서 읽은 사람 p 로 바꿀 때 달라지는 칸(없으면 null). 표의 빈 칸('-' 도)은 아무 말도 안 한 것 — 지금 적힌 것을 그대로 둠 */
E.renew = (a, p) => {
  const r = E.toRec(p), q = p.ride, h = (k) => p.has.has(k), d = {}, chk = new Set(a.chk || []), was = a.role;
  const put = (f, v) => { if (JSON.stringify(a[f] ?? null) !== JSON.stringify(v ?? null) && !(v === '' && a[f] == null) && !(f === 'ev' && !v && !a.ev)) d[f] = v; }, mark = (k, y = r.chk.includes(k)) => (y ? chk.add(k) : chk.delete(k));
  if (h('join')) { if (!p.joinBlank) put('join', r.join); mark('join'); }
  if (h('from')) put('from', r.from);
  ['dep', 'ret'].forEach((k) => { if (h(k) && (r[k] || !a[k])) { put(k, r[k]); mark(k); } });  // 못 읽는 시간은 이미 적어 둔 시간을 지우지 않음
  if (h('gear')) { put('ski', r.ski); put('board', r.board); mark('gear'); }
  ['stay', 'rental'].forEach((k) => { if (h(k) && r[k] != null) put(k, r[k]); });
  ['lift', 'level', 'memo'].forEach((k) => { if (h(k)) put(k, r[k]); });
  /* 이동: 차량운행·적재량·카풀희망 가운데 적힌 것만으로 정하고, 나머지는 지금 역할에서 */
  let role = was;
  if (p.mate) {  // 일행은 그 줄의 카풀희망만 따름
    if (h('want') && was !== 'driver') { if (q.want != null) role = q.want ? (was === 'solo' ? 'rider' : was) : 'solo'; mark('want'); }
    put('role', role); if (p.only) put('only', p.only); else if (q.round) put('only', null);
  } else if (h('car') || h('want') || h('cap') || q.early) {
    const C = q.cap, load = C.people == null && (C.skis != null || !!C.len);  // 적재량에 장비만 적음 → 자리는 지금 것
    const car = h('car') ? q.car : was === 'driver' ? true : null, seats = h('cap') && !load ? C.people : was === 'driver' ? a.seats : null, offer = car && seats > 0 && !C.seat && !q.taken;
    if (h('want') && q.want === false) role = q.bare && (offer || (was === 'driver' && !h('car') && !h('cap'))) ? 'driver' : 'solo';
    else if (h('want') && q.want) role = car ? 'driver' : car === false || was === 'solo' ? 'rider' : was;
    else if (q.early && (was !== 'driver' || car === false)) role = 'solo';
    else if (car) role = was === 'solo' && !offer ? 'solo' : 'driver';
    else if (car === false && was === 'driver') role = 'rider';
    put('role', role);
    if (p.only) put('only', p.only); else if (q.round) put('only', null);
    if (h('car') || (h('cap') && was !== 'driver')) mark('car');
    if (h('want')) mark('want'); else if (role === 'driver' && offer && h('cap')) mark('want', false); else if (role !== was) mark('want', p.wantBlank);
    if (h('car') && h('want')) mark('solo', p.ask); else if (role === 'solo' && h('cap') && C.people > 0) mark('solo', true);  // 태울 수를 새로 적었는데 따로 이동
    if (role === 'driver') {
      if (h('cap')) {
        if (C.people != null) { put('seats', lim(C.people)); put('skis', lim(C.skis)); } else { if (was !== 'driver') { put('seats', null); put('len', ''); } if (C.skis != null || was !== 'driver') put('skis', lim(C.skis)); }
        if (C.people != null || C.len) put('len', cut(p.x.len, 30));
        mark('cap', p.capOdd && !(load && a.seats != null && was === 'driver'));
      } else if (was !== 'driver') { put('seats', null); put('skis', null); put('len', ''); }
    } else if (was === 'driver') { put('seats', null); put('skis', null); put('len', ''); put('ev', false); }
  }
  if (role === 'driver') { if (p.ev) put('ev', true); else if (h('ev') && q.noev) put('ev', false); }
  if (role !== 'driver') chk.delete('cap'); if (role === 'solo') chk.delete('car'); else chk.delete('solo');
  const L = [...chk].sort();
  if (JSON.stringify(L) !== JSON.stringify([...(a.chk || [])].sort())) d.chk = L;
  return Object.keys(d).length ? d : null;
};

/* ───────────── 배정 ─────────────
   1) 태운 사람 수 최대 → 2) 드는 수고 합 최소. 제약: 시간대(운전자와도, 함께 탄 사람끼리도) · 좌석 · 스키 자리 · 차마다 우회 한도.
   만나는 곳: 운전자가 태우러 가는 것이 기본. '가까움' = 차로 meet 분(시속 30km 어림) 안, meet = 0 이면 모두 ①
     ① 타는 사람 출발지 — 운전자와 가까우면 늘 이것(타는 사람은 안 움직임)
     ② 멀면 만나는 곳 — 타는 사람에게서 meet 분 안인 편한 역·다른 사람 출발 역, 또는 운전자가 meet 분 안에 들를 수 있는 편한 역(운전자 근처나 가는 길 옆. 타는 사람은 LONG 까지, 운전자 출발지보다 가까운 역만)
     가까운 사람도 ①만으로 우회 한도를 넘어 못 태울 때는 ②를 씀. 운전자 출발지로 오라고는 하지 않음. 출발지를 '강남구'처럼 적은 곳은 남이 찾아갈 곳이 못 되므로 만나는 곳으로 안 씀
   수고(km 로 환산) = 차가 돌아가는 거리 + 타는 사람이 가는 거리(meet 를 넘는 만큼은 1.5배) + 차가 서는 곳 수 × STOP → 차가 덜 도는 거리가 사람이 가는 거리보다 클 때만 만나는 곳을 씀.
     가까운 운전자가 있는 사람을 움직이게 하면 + NEARBY (다른 차에 붙여 멀리 오게 하지 않게)
   차 한 대의 경로 = 운전자 → 만나는 곳들 → 스키장. 오는 편은 그 반대(거리는 같음) */
const STOP = 2, NEARBY = 10, PER_MIN = .5, LONG = 20, EXACT = 3e4;  // km · 차로 1분 = 0.5km · LONG = 차로 40분
const D = (a, b) => kmOf(a, b) * ROAD;
/* 한 차가 idx 사람들을 태우는 가장 나은 길. nodes 사이 거리표 dd, 운전자→곳 from[v], 곳→스키장 to[v], opts[i] = [{v: 곳(-1 = 운전자 출발지), w: 타는 사람이 가는 km, c: 그 수고}]
   → { stops: [{v, idx}](태우는 순서), km, detour, cost }. cap: 이 계산량까지는 11명도 정확히 */
const tour = (from, dd, to, base, opts, idx, walk, stop, cap = 0) => {
  if (!idx.length) return { stops: [], km: base, detour: 0, cost: 0, work: 1 };
  const n = idx.length, L = [-1, ...new Set(idx.flatMap((i) => opts[i].map((o) => o.v)).filter((v) => v >= 0))], K = L.length, at = new Map(L.map((v, k) => [v, k]));
  const leg = (a, b) => (a === b ? 0 : (a < 0 ? from[b] : b < 0 ? from[a] : dd[a][b]) + (b < 0 ? 0 : stop)), O = idx.map((i) => opts[i].map((o) => ({ k: at.get(o.v), v: o.v, c: o.c * walk })));
  const size = O.reduce((a, o) => a + o.length, 0);
  let stops = [], work = (1 << n) * K * size + 300;
  if ((n <= 7 && work <= EXACT) || (n <= 11 && work <= cap)) {
    const F = 1 << n, best = new Float64Array(F * K).fill(Infinity), prev = new Int32Array(F * K).fill(-1), who = new Int8Array(F * K), T = O.map((o) => o.map((q) => L.map((u) => leg(u, q.v) + q.c)));
    best[0] = 0;
    for (let m = 0; m < F - 1; m++) for (let u = 0; u < K; u++) {
      const b = best[m * K + u];
      if (b === Infinity) continue;
      for (let j = 0; j < n; j++) if (!(m & (1 << j))) { const r = (m | (1 << j)) * K; for (let q = 0; q < O[j].length; q++) { const t = r + O[j][q].k, c = b + T[j][q][u]; if (c < best[t] - 1e-9) { best[t] = c; prev[t] = m * K + u; who[t] = j; } } }
    }
    let e = 0, km = Infinity;
    for (let u = 0; u < K; u++) { const c = best[(F - 1) * K + u] + (u ? to[L[u]] : base); if (c < km - 1e-9) { km = c; e = u; } }
    for (let t = (F - 1) * K + e; t > 0 && prev[t] >= 0; t = prev[t]) { const v = L[t % K], i = idx[who[t]]; if (stops[0]?.v === v) stops[0].idx.unshift(i); else stops.unshift({ v, idx: [i] }); }
  } else {
    // 사람이 많은 차(승합·버스): 한 명씩 가장 싼 곳에 넣고, 빼서 다시 넣기·순서 뒤집기로 다듬음
    work = 300;
    const home = { v: -1, idx: [] }, d = (x, y) => (y ? leg(x ? x.v : -1, y.v) : x ? to[x.v] : base);
    const add = (j) => {
      work += O[j].length * (stops.length + 1) * 40;
      let bd = Infinity, go = null;
      for (const q of O[j]) {
        if (q.v < 0) { if (q.c < bd - 1e-9) { bd = q.c; go = () => home.idx.push(idx[j]); } continue; }
        const s0 = stops.find((x) => x.v === q.v);
        if (s0) { if (q.c < bd - 1e-9) { bd = q.c; go = () => s0.idx.push(idx[j]); } continue; }
        const y = { v: q.v };
        for (let i = 0; i <= stops.length; i++) { const c = d(stops[i - 1], y) + d(y, stops[i]) - d(stops[i - 1], stops[i]) + q.c; if (c < bd - 1e-9) { bd = c; go = () => stops.splice(i, 0, { v: q.v, idx: [idx[j]] }); } }
      }
      go();
    };
    const sum = () => { let c = 0; for (let i = 0; i <= stops.length; i++) c += d(stops[i - 1], stops[i]); [home, ...stops].forEach((x) => x.idx.forEach((i) => { c += opts[i].find((o) => o.v === x.v).c * walk; })); return c; };
    const flip = () => { for (let go = true, it = 0; go && it < 30; it++) { go = false; work += stops.length * stops.length * 6; for (let i = 0; i < stops.length - 1; i++) for (let j = i + 1; j < stops.length; j++) { const p = stops[i - 1], q = stops[j + 1]; if (d(p, stops[j]) + d(stops[i], q) < d(p, stops[i]) + d(stops[j], q) - 1e-9) { stops.splice(i, j - i + 1, ...stops.slice(i, j + 1).reverse()); go = true; } } } };
    idx.forEach((_, j) => add(j)); flip();
    for (let it = 0, was = sum(); it < (n > 12 ? 2 : 6); it++) {
      idx.forEach((i, j) => { const x = home.idx.includes(i) ? home : stops.find((y) => y.idx.includes(i)); x.idx = x.idx.filter((y) => y !== i); stops = stops.filter((y) => y.idx.length); add(j); });
      flip(); const c = sum(); if (c > was - 1e-6) break; was = c;
    }
    if (home.idx.length) stops.unshift(home);
  }
  let km = 0, u = -1, cost = 0;
  stops.forEach((x) => { km += x.v === u ? 0 : x.v < 0 ? from[u] : u < 0 ? from[x.v] : dd[u][x.v]; if (x.v >= 0) cost += stop; x.idx.forEach((i) => { cost += opts[i].find((o) => o.v === x.v).c * walk; }); u = x.v; });
  km += u < 0 ? base : to[u];
  const detour = Math.max(0, km - base);
  return { stops, km, detour, cost: cost + detour, work };
};
E.route = (car, ps, dest) => { const r = tour(ps.map((p) => D(car, p)), ps.map((a) => ps.map((b) => D(a, b))), ps.map((p) => D(p, dest)), D(car, dest), ps.map((_, i) => [{ v: i, w: 0, c: 0 }]), ps.map((_, i) => i), 0, 0); return { order: r.stops.flatMap((x) => x.idx), km: r.km, detour: r.detour }; };
/* 태우기 편한 역: 스키장 셔틀이 실제로 서는 역 + 큰 환승역·터미널 옆 역. '이름@지역' 은 같은 이름이 여러 곳일 때 */
E.HUBS = `강남 강변 건대입구 고속터미널 공덕 구리 구파발 노원 논현 대화 덕계 동대문 동대문역사문화공원 디지털미디어시티 마두 마석 명동 목동 미아사거리 발산 범계 별내 부천시청 부평 사당 산본 삼송 상록수 상봉 서울 서현 송내 신내 신도림 신림 신촌 야탑 여의도
  연신내 영등포 영통 운정 의정부 인천시청 잠실 천호 청담 청량리 태릉입구 평내호평 합정 홍대입구 회기 회룡 만종 서원주 원주 춘천 둔내 진부 유성온천 군산 익산 쌍촌 대구은행 두류 만촌 반월당 범물 상인 신매 율하 임당 정평 청라언덕 동래 부산 서면
  종합운동장@서울 교대@서울 화정@고양시 죽전@용인시 송정@서울 고촌@김포시 시청@서울 양재 복정 모란 판교@성남시 인덕원 안양 수원 기흥 동탄 하남검단산 미사 암사 가산디지털단지 구로디지털단지 김포공항 계산 수유 창동 왕십리 석촌 문정 수서 오산 평택
  천안 천안아산 대전 오송 청주 동대구 광주송정 전주`.split(/\s+/);
E.hubs = (list) => E.HUBS.flatMap((h) => { const [n, a] = h.split('@'), p = list.find((x) => x[4] === 's' && x[0] === n && (!a || x[3] === a)); return p ? [{ name: `${n}역`, pos: [p[1], p[2]] }] : []; });
/* cars: [{id, pos:[lat,lon], seats, skis|null, slot}], riders: [{id, pos, gear, slot, lock?: 차 id | 'none', no?: [거절한 차 id…], prev?: 다른 편에서 탄 차 id, spot?: false = 남이 찾아갈 만한 곳이 아님}]
   meet: '가까움'의 기준(차로 몇 분), hubs: [{name, pos}], work: 차·사람이 아주 많을 때 다듬기를 멈추는 계산량(시간으로 자르면 기기마다 다른 결과가 나옴)
   → { by: {차 id: {ids(타는 순서), stops: [{home, name, own: 그곳이 출발지인 사람 id, ids}], walk: {id: 가는 km}, km, detour, over}}, left: [{id, why}] } */
const MISS = 1e6, SWITCH = 10;  // 못 태운 벌점 · 갈 때와 다른 차를 타는 벌점(km 로 환산)
E.solve = (cars, riders, dest, { max = Infinity, work = 5e7, meet = 0, hubs = [] } = {}) => {
  const C = cars.length, N = riders.length, late = () => work < 0;
  const to = riders.map((r) => D(r.pos, dest)), from = cars.map((c) => riders.map((r) => D(c.pos, r.pos))), base = cars.map((c) => D(c.pos, dest));
  /* 만날 수 있는 곳: 사람들의 출발지 + 누군가 갈 수 있는 편한 역 (같은 곳은 하나로) */
  const far = meet * PER_MIN, nodes = [], key = new Map(), stop = meet ? STOP : 0;
  const node = (pos, name) => { const k = `${pos[0].toFixed(3)},${pos[1].toFixed(3)}`; if (!key.has(k)) { key.set(k, nodes.length); nodes.push({ pos, name }); } return key.get(k); };
  const pass = (a, b, k) => a <= far || a + b - base[k] <= far;  // 운전자가 meet 분 안에 들를 수 있는 곳
  const mine = riders.map((r) => node(r.pos, null));
  if (meet) hubs.forEach((h) => { if (riders.some((r) => D(r.pos, h.pos) <= far) || (cars.some((c, k) => pass(D(c.pos, h.pos), D(h.pos, dest), k)) && riders.some((r) => D(r.pos, h.pos) <= LONG))) { const v = node(h.pos, h.name); nodes[v].name = h.name; } });
  const dd = nodes.map((a) => nodes.map((b) => D(a.pos, b.pos))), nto = nodes.map((v) => D(v.pos, dest)), nfrom = cars.map((c) => nodes.map((v) => D(c.pos, v.pos)));
  /* 차마다 그 사람이 탈 만한 곳: 제 출발지 + 혼자 탈 때 수고가 적은 다섯 곳(전체에서, 어느 한쪽에서 가까운 곳 중에서), 차가 가장 덜 도는 곳. 운전자와 같은 역이면 그 자리(-1) */
  const locked = riders.map((r) => { if (!r.lock) return null; if (r.lock === 'none') return -1; const i = cars.findIndex((c) => c.id === r.lock); return i < 0 ? null : i; });  // 고른 차가 없어졌으면 자동
  const nope = (r, c) => !!r.no?.includes(c.id);  // 카풀을 거절한 사이
  const close = riders.map((r, i) => cars.some((c, k) => (locked[i] == null || locked[i] === k) && !nope(r, c) && c.seats > 0 && (c.skis == null || r.gear <= c.skis) && nfrom[k][mine[i]] <= far && E.compat(r.slot, c.slot)));
  const open = nodes.map((x, v) => !!x.name || riders.some((r, i) => mine[i] === v && r.spot !== false));
  const wide = cars.map((_, c) => riders.map((_, i) => {
    const v0 = mine[i], w0 = nfrom[c][v0], own = w0 < 1e-9 ? { v: -1, w: 0, c: 0 } : { v: v0, w: 0, c: 0 };
    if (!meet || own.v < 0) return [own];
    const L = [];
    nodes.forEach((x, v) => {
      const w = dd[v0][v], z = nfrom[c][v];
      if (v === v0 || !open[v] || z < 1e-9 || !(w <= far || (x.name && w <= LONG && w < w0 && pass(z, nto[v], c)))) return;
      L.push({ v, w, c: w + Math.max(0, w - far) / 2 + (close[i] ? NEARBY : 0), z: z + nto[v] - base[c], by: w <= far || z <= far });
    });
    const top = (M) => M.sort((a, b) => a.z + a.c - b.z - b.c || a.v - b.v).slice(0, 5);
    return [own, ...new Set([...top([...L]), ...top(L.filter((o) => o.by)), ...[...L].sort((a, b) => a.z - b.z || a.v - b.v).slice(0, 1)])];
  }));
  const where = wide.map((R, c) => R.map((o, i) => (nfrom[c][mine[i]] <= far ? [o[0]] : o)));  // 가까우면 운전자가 감
  const okP = riders.map((a) => riders.map((b) => E.compat(a.slot, b.slot)));
  const memo = cars.map(() => new Map()), optOf = (c, r, i) => { const v = r.stops.find((x) => x.idx.includes(i)).v; return wide[c][i].find((o) => o.v === v); };
  const calc = (c, s, cap) => {
    const go = (O, w) => { const x = tour(nfrom[c], dd, nto, base[c], O, s, w, w * stop, cap); work -= x.work; x.cost = x.detour + s.reduce((a, i) => a + optOf(c, x, i).c, 0) + x.stops.filter((y) => y.v >= 0).length * stop; return x; };
    const v = go(where[c], 1);
    if (!meet || v.detour <= max + 1e-6) return v;
    /* 한도를 넘으면 가까운 사람도 움직일 수 있게. 사람이 가는 수고를 낮춰 잡을수록 차가 덜 돎 → 한도에 드는 길 중 수고가 가장 적은 것 */
    let best = null;
    const good = (O, w) => { const x = go(O, w); if (x.detour > max + 1e-6) return false; if (!best || x.cost < best.cost - 1e-9) best = x; return true; };
    const O = [...wide[c]];
    if (!good(O, 0)) return v;
    if (!good(O, 1)) {
      let lo = good(O, .3) ? .3 : 0, hi = lo ? 1 : .3;
      for (let k = 0; k < 4; k++) { const m = (lo + hi) / 2; if (good(O, m)) lo = m; else hi = m; }
    }
    for (const i of s.filter((i) => optOf(c, best, i).c > 0).sort((a, b) => optOf(c, best, b).c - optOf(c, best, a).c || a - b)) {  // 꼭 안 움직여도 되는 사람은 덜 움직이게
      const was = best, all = O[i], now = optOf(c, best, i).c;
      if (now <= 0) continue;
      O[i] = all.filter((o) => o.c < now - 1e-9);
      if (!good(O, 1) && !good(O, .3)) good(O, 0);
      if (best === was) O[i] = all;
    }
    return best;
  };
  const route = (c, set) => {
    const s = [...set].sort((a, b) => a - b), k = s.join();
    let v = memo[c].get(k);
    if (!v) memo[c].set(k, v = calc(c, s, 0));
    return v;
  };
  const last = (c, set) => { const a = route(c, set), b = calc(c, [...set].sort((x, y) => x - y), 6e6); return b.detour <= max + 1e-6 ? (a.detour > max + 1e-6 || b.cost < a.cost - 1e-6 ? b : a) : a.detour > b.detour + 1e-6 && a.detour > max + 1e-6 ? b : a; };  // 다 정해진 차는 더 꼼꼼히
  const fits = (c, set) => set.length <= cars[c].seats && (cars[c].skis == null || set.reduce((a, i) => a + riders[i].gear, 0) <= cars[c].skis);
  const mix = (set) => { for (let x = 0; x < set.length; x++) for (let y = x + 1; y < set.length; y++) if (!okP[set[x]][set[y]] && (locked[set[x]] == null || locked[set[y]] == null)) return false; return true; };
  /* 어디서 만나도 한도를 넘는 두 사람 — 이 둘이 함께 든 조합은 길을 안 따져 봐도 안 됨 */
  const duo = cars.map(() => new Map());
  const apart = (c, i, j) => {
    const k = i < j ? i * N + j : j * N + i; let v = duo[c].get(k);
    if (v == null) { let m = Infinity; for (const { v: a } of wide[c][i]) for (const { v: b } of wide[c][j]) m = Math.min(m, a < 0 ? (b < 0 ? base[c] : nfrom[c][b] + nto[b]) : b < 0 ? nfrom[c][a] + nto[a] : dd[a][b] + Math.min(nfrom[c][a] + nto[b], nfrom[c][b] + nto[a])); duo[c].set(k, v = m - base[c] > max + 1e-6); }
    return v;
  };
  const dead = (c, set) => { for (let x = 0; x < set.length; x++) for (let y = x; y < set.length; y++) if (apart(c, set[x], set[y])) return true; return false; };
  const feas = (c, set) => fits(c, set) && mix(set) && !dead(c, set) && route(c, set).detour <= max + 1e-6;
  const pen = (i, c) => (riders[i].prev && riders[i].prev !== cars[c].id && cars.some((x) => x.id === riders[i].prev) ? SWITCH : 0);
  const cost = (c, set) => route(c, set).cost + set.reduce((a, i) => a + pen(i, c), 0);
  const without = (set, i) => set.filter((x) => x !== i);
  const run = (order, okT, seed) => {
    const S = cars.map(() => []), at = riders.map(() => -1);
    const put = (i, c) => { S[c].push(i); at[i] = c; };
    locked.forEach((c, i) => { if (c != null && c >= 0) put(i, c); });  // 직접 고른 사람은 자리가 모자라도 그대로 (화면에 초과 표시)
    const free = order.filter((i) => locked[i] == null);
    const bestIn = (i) => { let b = -1, bd = Infinity; for (let c = 0; c < C; c++) if (okT[i][c] && feas(c, [...S[c], i])) { const d = cost(c, [...S[c], i]) - cost(c, S[c]); if (d < bd - 1e-9) { bd = d; b = c; } } return b; };
    if (seed) free.forEach((i) => { const c = seed[i]; if (c >= 0 && okT[i][c] && feas(c, [...S[c], i])) put(i, c); });
    free.forEach((i) => { if (at[i] >= 0) return; const c = bestIn(i); if (c >= 0) put(i, c); });
    /* 자리가 찬 차의 사람을 다른 차로 옮겨서라도 태우기 (연쇄 이동) */
    const push = (i, seen, depth) => {
      const c0 = bestIn(i);
      if (c0 >= 0) { put(i, c0); return true; }
      if (depth > 5 || late()) return false;
      for (let c = 0; c < C; c++) {
        if (!okT[i][c] || seen.has(c)) continue;
        seen.add(c);
        for (const p of [...S[c]]) {
          if (locked[p] != null || !feas(c, [...without(S[c], p), i])) continue;
          S[c] = without(S[c], p); at[p] = -1; put(i, c);
          if (push(p, seen, depth + 1)) return true;
          S[c] = without(S[c], i); at[i] = -1; put(p, c);
        }
      }
      return false;
    };
    for (let go = true, it = 0; go && it < 200 && !late(); it++) {
      go = false;
      for (const i of free) if (at[i] < 0 && push(i, new Set(), 0)) go = true;
      for (const i of free) {  // 다른 차로 옮기기
        const a = at[i];
        if (a < 0) continue;
        const save = cost(a, S[a]) - cost(a, without(S[a], i));
        let b = -1, bd = save - 1e-6;
        for (let c = 0; c < C; c++) if (c !== a && okT[i][c] && feas(c, [...S[c], i])) { const d = cost(c, [...S[c], i]) - cost(c, S[c]); if (d < bd) { bd = d; b = c; } }
        if (b >= 0 && (feas(a, without(S[a], i)) || !feas(a, S[a]))) { S[a] = without(S[a], i); put(i, b); go = true; }  // 여덟 명부터는 어림이라 한 명 빼고 더 길어질 수도 있음
      }
      for (let x = 0; x < free.length && !late(); x++) for (let y = x + 1; y < free.length; y++) {  // 두 사람 맞바꾸기 (못 탄 사람과도)
        const i = free[x], j = free[y], a = at[i], b = at[j];
        if (a === b || (b >= 0 && !okT[i][b]) || (a >= 0 && !okT[j][a])) continue;
        const na = a >= 0 ? [...without(S[a], i), j] : null, nb = b >= 0 ? [...without(S[b], j), i] : null;
        if ((na && !feas(a, na)) || (nb && !feas(b, nb))) continue;
        const now = (a >= 0 ? cost(a, S[a]) : 0) + (b >= 0 ? cost(b, S[b]) : 0), nxt = (na ? cost(a, na) : 0) + (nb ? cost(b, nb) : 0);
        if (nxt < now - 1e-6) { if (na) S[a] = na; if (nb) S[b] = nb; at[i] = b; at[j] = a; go = true; }
      }
    }
    return { S, at, okT, total: S.reduce((t, s, c) => t + cost(c, s), 0) + MISS * free.filter((i) => at[i] < 0).length };
  };
  const table = (slots) => riders.map((r) => slots.map((s, k) => !nope(r, cars[k]) && E.compat(r.slot, s) && E.compat(r.slot, cars[k].slot)));
  const own = table(cars.map((c) => c.slot));
  const ids = riders.map((_, i) => i), few = (i) => own[i].filter(Boolean).length;
  const near = (i) => Math.min(Infinity, ...cars.map((c, k) => (own[i][k] ? from[k][i] : Infinity)));
  const orders = [ids, [...ids].reverse(), [...ids].sort((a, b) => to[b] - to[a] || a - b), [...ids].sort((a, b) => few(a) - few(b) || near(a) - near(b) || a - b), [...ids].sort((a, b) => near(a) - near(b) || a - b), [...ids].sort((a, b) => near(b) - near(a) || a - b)];
  let best = null;
  const keep = (r) => { if (!best || r.total < best.total - 1e-6) { best = r; return true; } return false; };
  const all = (okT, os) => os.forEach((o, i) => { if (!best || i === 0 || !late()) keep(run(o, okT)); });
  all(own, orders);
  if (meet) { const z = E.solve(cars, riders, dest, { max, work: 1e7 }), on = new Map(cars.flatMap((c, k) => z.by[c.id].ids.map((id) => [id, k]))); keep(run(ids, own, riders.map((r) => on.get(r.id) ?? -1))); }  // 각자 역에서 태우는 배정에서도 시작 → 그보다 덜 태우는 일이 없게
  /* 시간을 안 적었거나 '상관없음'인 차는 어느 시간대에 쓸지도 골라 봄 */
  const opts = cars.map((c) => { if (full(c.slot)) return null; const m = new Map(); riders.forEach((r) => { if (full(r.slot) && E.compat(r.slot, c.slot)) m.set(E.slotLabel(r.slot), r.slot); }); return m.size > 1 ? [...m.values()].slice(0, 8) : null; });
  const wild = opts.map((o, k) => (o ? k : -1)).filter((k) => k >= 0);
  if (wild.length) {
    const size = wild.reduce((a, k) => a * (opts[k].length + 1), 1), two = [orders[3], orders[2]];
    if (size <= 81) {
      for (let x = 1; x < size && !late(); x++) { const s = cars.map((c) => c.slot); let y = x; wild.forEach((k) => { const b = opts[k].length + 1, v = y % b; y = Math.floor(y / b); if (v) s[k] = opts[k][v - 1]; }); all(table(s), two); }
    } else {
      const s = cars.map((c) => c.slot);
      for (let go = true, it = 0; go && it < 3 && !late(); it++) { go = false; for (const k of wild) for (const o of opts[k]) { const was = s[k]; if (was === o || late()) continue; s[k] = o; if (keep(run(orders[3], table(s)))) go = true; else s[k] = was; } }
    }
  }
  const by = {};
  cars.forEach((c, k) => { const s = best.S[k], r = last(k, s); by[c.id] = { ids: r.stops.flatMap((x) => x.idx.map((i) => riders[i].id)), stops: r.stops.map((x) => ({ home: x.v < 0, name: x.v < 0 ? null : nodes[x.v].name, own: riders.find((_, i) => x.v >= 0 && mine[i] === x.v)?.id ?? null, ids: x.idx.map((i) => riders[i].id) })), walk: Object.fromEntries(s.map((i) => [riders[i].id, optOf(k, r, i).w])), km: r.km, detour: r.detour, over: !fits(k, s) }; });
  const left = [];
  for (let i = 0; i < N; i++) if (best.at[i] < 0) {
    const t = cars.map((_, k) => k).filter((k) => own[i][k] && mix([...best.S[k], i]));
    const seat = t.filter((k) => best.S[k].length < cars[k].seats), ski = seat.filter((k) => fits(k, [...best.S[k], i]));
    const no = !t.length && cars.some((c, k) => nope(riders[i], c) && E.compat(riders[i].slot, c.slot) && mix([...best.S[k], i]));
    left.push({ id: riders[i].id, why: riders[i].lock === 'none' ? '직접 뺌' : !C ? '차 없음' : no ? '거절하고 남은 차 없음' : !t.length ? '같은 시간대 차 없음' : !seat.length ? '자리 부족' : !ski.length ? '스키 실을 자리 부족' : '우회 한도 초과' });
  }
  return { by, left };
};

/* ───────────── 카풀비 ─────────────
   타는 사람 1명이 운전자에게 주는 편도 금액(원): [1명, 2명, 3명 이상 탔을 때]. 사용자 모임의 2026-11-06 공지(서울 기준, 톨비 포함) — 공지에 없는 스키장은 글 작성자가 정함 */
E.FEES = { jisan: [9000, 7000, 5000], elysian: [12000, 10000, 8000], welli: [17000, 12000, 10000], alpensia: [19000, 14000, 11000], yongpyong: [19000, 14000, 11000], high1: [20000, 15000, 12000] };
E.EVDC = 20;  // 전기차 할인 %
E.fee = (rates, n, ev) => (rates && n > 0 ? Math.round(rates[Math.min(n, 3) - 1] * (ev ? 100 - E.EVDC : 100) / 100) : null);

/* ═════════════ 화면 ═════════════ */
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? `${location.origin}/carpool` : 'https://macmini.tailc307bb.ts.net:10000/carpool';
const POLL = 15000, MAX_PEOPLE = 80;  // MAX_PEOPLE 은 서버(carpool_api.py)와 같은 값
let ctx = null, root = null, find = null, hubs = [], S = null, recs = [], trips = null, tid = null, step = '', ver = 0, res = null, msg = '', busy = false, turn = 0, undo = null, was = null, off = '';  // off: 자동 새로고침이 서버에 못 닿는 중
/* 이 기기에서 들어간 일정: { 일정 id: { tok: 토큰, adm: 작성자 토큰, key: 기기 열쇠(누가 적은 줄인지 서버가 가림), me: 내 줄 id } } — 이름·명단은 저장하지 않음 */
const KEY = 'sw:carpool', hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');
const keep = {
  all() { if (this.mem) return this.mem; try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } },
  get(id) { return this.all()[id] || {}; },
  put(id, o) { const a = this.all(); if (o) a[id] = { ...a[id], ...o }; else delete a[id]; try { localStorage.setItem(KEY, JSON.stringify(a)); this.mem = null; } catch { this.mem = a; /* 저장이 막힌 브라우저: 이 화면에서만 기억 */ } },
  open(id) { const o = this.get(id); return !!(o.tok || o.adm); },
  key(id) { const k = this.get(id).key; if (k) return k; const n = hex(16); this.put(id, { key: n }); return n; },
  /* 내 줄 id — 그 줄이 지금 명단에 있을 때만 (지웠다 되돌리면 다시 나) */
  me() { const m = this.get(tid).me; return recs.some((r) => r.id === m) ? m : null; },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const on = (p) => p && !p.out;
/* 그 방향에 함께 가는지 ('갈 때만' 이면 오는 편에서 뺌) */
const goes = (p, k) => on(p) && p.role !== 'solo' && (!p.only || p.only === k);
const DIRS = { dep: '가는 편', ret: '오는 편' };
const STAY = ['당일', '1박 2일', '2박 3일', '3박 4일', '4박 5일', '5박 6일', '6박 7일'];
const LEVELS = ['초급', '초중급', '중급', '중상급', '상급'];
const resorts = () => ctx.resorts;
const resortName = (id) => resorts().find((r) => r.id === id)?.name || '';
const dest = () => { const r = resorts().find((x) => x.id === S.rid); return r ? [r.lat, r.lon] : null; };
const person = (id) => S.people.find((p) => p.id === id);
/* 고쳐도 되는 줄: 이 기기에서 적은 것, 글 작성자는 모두. 완료된 글은 아무도 (서버도 같은 기준으로 막음) */
const mine = (id) => !!recs.find((r) => r.id === id)?.mine, chief = () => S.author && !S.done, may = (id) => chief() || (!S.done && mine(id));

/* ── 날짜 ── */
const utc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const dayTxt = (d, add = 0) => { const x = new Date(utc(d) + add * 864e5); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${DAYS[x.getUTCDay()]})`; };
const isoToday = () => `${ctx.today.slice(0, 4)}-${ctx.today.slice(4, 6)}-${ctx.today.slice(6, 8)}`;
const whenOf = (t) => `${dayTxt(t.date)} ${resortName(t.rid)}`;
const titleOf = (t) => t.title || whenOf(t);  // 제목을 안 적었으면 날짜·스키장

/* ── 서버 ── */
const ERR = { pin_form: '숫자 6자리로 적어 주세요.', date: '날짜를 확인해 주세요.', name: '이름을 적어 주세요.', full: '더 넣을 수 없습니다.', gone: '지워졌거나 없는 글입니다.', noone: '그새 다른 사람이 지웠습니다.', many: '오늘은 글을 더 쓸 수 없습니다.', net: '카풀 서버에 연결하지 못했습니다.', lna: '브라우저가 카풀 서버 연결을 막았습니다. 주소창 왼쪽의 사이트 설정에서 로컬 네트워크를 허용해 주세요.', auth: '비밀번호를 다시 넣어 주세요.', author: '글 작성자만 바꿀 수 있습니다.', mine: '적은 사람과 글 작성자만 고칠 수 있습니다.', no: '거절한 차입니다. 거절부터 취소해 주세요.', done: '날짜가 지나 완료된 글이라 고칠 수 없습니다.', pin_same: '참가자 비밀번호와 작성자 비밀번호를 다르게 정해 주세요.' };
const say = (e, who = '') => (e.err === 'pin' ? `${who}비밀번호가 다릅니다.${e.left ? ` ${e.left}번 더 틀리면 잠시 막힙니다.` : ''}` : e.err === 'wait' ? `여러 번 틀려 잠시 막혔습니다. ${e.wait > 5400 ? `${Math.ceil(e.wait / 3600)}시간` : `${Math.ceil(e.wait / 60)}분`} 뒤에 다시 해 주세요.` : ERR[e.err] || '저장하지 못했습니다. 잠시 뒤 다시 해 주세요.');
/* Tailscale 에 연결된 기기에서는 서버 주소가 내부망으로 풀려 크롬이 '로컬 네트워크' 허용을 물음 — 거부한 상태인지 */
const blocked = async () => { for (const name of ['local-network', 'local-network-access']) { try { if ((await navigator.permissions.query({ name })).state === 'denied') return true; } catch { /* 없는 브라우저 */ } } return false; };
async function call(method, path, body, id = tid) {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000), { tok, adm } = id ? keep.get(id) : {};
  let r, j;
  try {
    r = await fetch(API + path, { method, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', signal: ac.signal, headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(adm ? { 'X-Carpool-Author': adm } : {}), ...(id ? { 'X-Carpool-Key': keep.key(id) } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    j = await r.json();
  } catch { throw Object.assign(new Error('net'), { err: await blocked() ? 'lna' : 'net' }); } finally { clearTimeout(tm); }
  if (!r.ok) throw Object.assign(new Error('api'), { code: r.status }, j);
  return j;
}

/* ── 기록 한 줄(서버) → 배정에 쓰는 사람 ── */
const slotOf = (key) => { if (key === 'any') return { d: null, part: null, t: null, any: true, raw: '' }; const [d, part, t] = `${key || ''}||`.split('|'); return { d: d ? +d : null, part: part || null, t: t ? +t : null, any: false, raw: '' }; };
const slotKey = (s) => (s.any ? 'any' : known(s) ? [s.d ?? '', s.part ?? '', s.t ?? ''].join('|') : '');
const atOf = (p) => `${p.lat},${p.lon}`;
const spot = (from, at) => {
  const f = find(from);
  if (!at) return f;
  const [lat, lon] = at.split(',').map(Number), near = (p) => Math.abs(p.lat - lat) < .004 && Math.abs(p.lon - lon) < .004;
  let p = f.cands.find(near);
  if (!p) { const x = ctx.places.find((q) => near({ lat: q[1], lon: q[2] })); p = x && { name: x[0], lat: x[1], lon: x[2], area: x[3], kind: x[4], alias: [] }; }
  return p ? { ...f, p, sure: true } : f;
};
const toPerson = (r) => {
  const c = new Set(r.chk || []), s = (k) => ({ ...slotOf(r[k]), ...(c.has(k) ? { ask: true } : {}) });
  return { id: r.id, name: r.name, out: r.join === false, joinBlank: r.join == null || c.has('join'), only: r.only, role: r.role, carUnclear: c.has('car'), wantBlank: c.has('want'), from: spot(r.from, r.at),
    seats: r.seats, skis: r.skis, ev: !!r.ev, capOdd: c.has('cap'), ski: r.ski, board: r.board, gear: r.ski + r.board, gearOdd: c.has('gear'), ask: c.has('solo'), len: r.len || '', dep: s('dep'), ret: s('ret'), level: r.level };
};
/* 붙여넣은 표에서 읽은 사람 → 기록. 뜻이 갈린 칸은 chk 에 남겨 '확인' 으로 보임 */
const cut = (s, n) => s.slice(0, n).replace(/[\ud800-\udbff]$/, '').trim();
const lim = (n) => (n == null ? null : Math.min(45, n));
E.toRec = (p) => {
  const g = E.gears(p.x.gear), chk = [];
  if (p.joinBlank) chk.push('join'); if (p.carUnclear && p.role !== 'solo') chk.push('car'); if (p.wantBlank) chk.push('want'); if (p.capOdd && p.role === 'driver') chk.push('cap'); if (p.ask) chk.push('solo'); if (p.gearOdd || g.odd) chk.push('gear');
  ['dep', 'ret'].forEach((k) => { if (p[k].ask) chk.push(k); });
  const key = (k) => { const s = p[k], d = s.d > 7 || s.d < 0 ? null : s.d, t = s.t > 1740 ? null : s.t; if (!s.any && (d !== s.d || t !== s.t) && !chk.includes(k)) chk.push(k); return slotKey({ ...s, d, t }); };
  const rent = E.yn(p.x.rental);
  return { name: cut(p.name, 20), join: !p.out, role: p.role, only: p.only || null, from: cut(p.from.q, 40), at: null, dep: key('dep'), ret: key('ret'), seats: p.role === 'driver' ? lim(p.seats) : null, skis: p.role === 'driver' ? lim(p.skis) : null, ev: p.role === 'driver' && !!p.ev,
    ski: g.ski, board: g.board, stay: typeof p.x.stay === 'number' ? Math.min(6, p.x.stay) : null, lift: cut(p.x.lift, 30), rental: /렌탈|대여|풀/.test(p.x.rental) && rent == null ? true : rent, level: p.level, memo: cut(p.x.memo, 100), len: p.role === 'driver' ? cut(p.x.len, 30) : '', chk };
};

/* 직접 고른 것 중 지금도 뜻이 있는 것 (지운 사람·운전을 그만둔 차는 무시 — 되돌리면 다시 살아남) */
const lockOf = (q, k) => { const l = S.lock[k][q.id]; return l === 'none' || (driversOf(k).some((c) => c.id === l) && !refused(q.id, l, k)) ? l : null; };
/* 카풀 거절: { 타는 사람 id: { 차 id: 누가(a 작성자 · p 타는 사람) } } */
const refused = (pid, car, k) => S.no[k][pid]?.[car] || '';
const seatsOf = (p) => p.seats ?? 3;
const skisOf = (p) => p.skis;
function compute() {
  res = null;
  const to = dest();
  if (!to) return;
  const ps = S.people.filter(on), pos = (p) => [p.from.p.lat, p.from.p.lon];
  const side = (k, prev) => {
    const cars = ps.filter((p) => goes(p, k) && p.role === 'driver' && p.from.p).map((p) => ({ id: p.id, pos: pos(p), seats: seatsOf(p), skis: skisOf(p), slot: p[k] }));
    const riders = ps.filter((p) => goes(p, k) && p.role === 'rider' && p.from.p).map((p) => ({ id: p.id, pos: pos(p), gear: p.gear, slot: p[k], spot: p.from.p.kind === 's' && p.from.sure, lock: lockOf(p, k), no: Object.keys(S.no[k][p.id] || {}), prev: prev && prev[p.id] }));
    return E.solve(cars, riders, to, { max: S.max || Infinity, meet: S.meet, hubs });
  };
  const dep = side('dep'), rode = {};
  Object.entries(dep.by).forEach(([c, x]) => x.ids.forEach((i) => { rode[i] = c; }));
  res = { dep, ret: side('ret', rode) };
}
function adopt(d) {
  if (d.token || d.adm) keep.put(tid, { ...(d.token ? { tok: d.token } : {}), ...(d.adm ? { adm: d.adm } : {}) });
  else if (!d.author && keep.get(tid).adm) keep.put(tid, { adm: null });  // 다른 곳에서 작성자 비밀번호를 바꿈
  ver = d.v; recs = d.people;
  const t = d.trip;
  S = { trip: t, rid: t.rid, max: t.max, meet: t.meet ?? 15, fee: t.fee ?? null, lock: t.lock, no: t.no, author: d.author, done: !!t.done, dir: S?.dir || 'dep', all: !!S?.all, head: { n: t.n, text: t.title ? `${t.title} · ${whenOf(t)}` : whenOf(t) }, people: recs.map(toPerson) };
  step = 'trip'; if (S.done) undo = null;
  compute();
}

/* 확인이 필요한 점 — 명단에서 먼저 보여 줌 */
const flags = (p) => {
  if (!on(p)) return [];
  if (p.role === 'solo') return [p.ask && '태울 수 있는지 확인', p.wantBlank && '카풀 희망 확인'].filter(Boolean);
  const f = [], t = (k) => (!p.only || p.only === k) && (p[k].ask || p[k].d > S.trip.n + 1 || (!known(p[k]) && !p[k].any));
  if (!p.from.p) f.push(p.from.q ? '출발지를 찾지 못함' : '출발지 미입력');
  else if (!p.from.sure) f.push('출발지 확인');
  if (p.role === 'driver' && p.seats == null) f.push(`태울 자리 ${p.capOdd ? '확인' : '미입력'} · 3명으로 계산`);
  else if (p.role === 'driver' && p.capOdd) f.push('태울 자리 확인');
  if (p.carUnclear) f.push('차량 운행 여부 확인');
  if (t('dep')) f.push('가는 시간 확인');
  if (t('ret')) f.push('오는 시간 확인');
  if (p.joinBlank) f.push('참여 여부 확인');
  if (p.wantBlank) f.push('카풀 희망 확인');
  if (p.gearOdd) f.push('장비 확인');
  return f;
};

const seg = (act, cur, opts, label) => `<span class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" data-cp="${act}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join('')}</span>`;
const place = (p) => (p.from.p ? (p.from.p.kind === 's' ? `${p.from.p.name}역` : p.from.p.name) + (p.from.sure ? '' : '?') : p.from.q || '—');  // ? = 아직 확인 안 한 곳
const gearTxt = (p) => [p.ski && `스키 ${p.ski}`, p.board && `보드 ${p.board}`].filter(Boolean).join(' · ');
const kmTxt = (v) => (v < 1 ? '1km 미만' : `약 ${Math.round(v)}km`);
const seatTxt = (p, n) => `${n}/${seatsOf(p)}명${p.seats == null ? '(추정)' : ''}`;
/* 카풀비: 작성자가 정한 것([] = 안 받음) → 없으면 스키장별 기본 금액 → 그것도 없으면 null */
const won = (v) => `${v.toLocaleString('ko-KR')}원`;
const rates = () => (S.fee ? (S.fee.length ? S.fee : null) : E.FEES[S.rid] || null);
const feeOf = (c, k) => E.fee(rates(), res?.[k].by[c.id]?.ids.length, c.ev);
/* 타는 사람이 낼 돈 → [{ k: 방향, c: 그 차 운전자, won }] */
const dues = (p) => Object.keys(DIRS).flatMap((k) => {
  if (!res || p.role !== 'rider' || !goes(p, k)) return [];
  const c = driversOf(k).find((x) => res[k].by[x.id].ids.includes(p.id)), f = c ? feeOf(c, k) : null;
  return f == null ? [] : [{ k, c, won: f }];
});
const feeHTML = () => { const r = rates(), b = chief() ? `<button type="button" class="btn" data-cp="fee">${r ? '고치기' : '카풀비 정하기'}</button>` : ''; return r ? `<p class="cp-fee" title="${S.fee ? '' : '서울 출발 기준 · '}자세한 금액은 운전자와 타는 사람이 조율"><span><b>카풀비</b> 1명당 편도</span><span>1명 타면 ${won(r[0])}</span><span>2명 ${won(r[1])}</span><span>3명 이상 ${won(r[2])}</span><span>전기차 ${E.EVDC}% 할인</span>${b}</p>` : b && `<p class="cp-fee">${b}</p>`; };
const driversOf = (k) => S.people.filter((p) => goes(p, k) && p.role === 'driver' && p.from.p);
/* 그 차가 실제로 가게 되는 시간: 운전자가 안 정했으면 함께 탄 사람 시간 */
const carSlot = (p, k, ids) => { if (full(p[k])) return p[k]; const q = ids.map((i) => person(i)[k]).filter((s) => known(s) && E.compat(s, p[k])); return q.find(full) || (known(p[k]) ? p[k] : q[0] || p[k]); };
/* 만나는 곳 이름: 편한 역 · 그 사람 출발지 */
const stopName = (x) => x.name || place(person(x.own)).replace(/\?$/, '');
const goMin = (x, i) => Math.max(1, Math.round(x.walk[i] / .5));  // 차로 몇 분 (시속 30km 어림)
/* 그 차가 서는 곳들 (오는 편은 거꾸로) → [{home, name, ids, moved: 누군가 다른 곳에서 와서 탐}] */
const stopsOf = (x, k) => { const L = x.stops.map((s) => ({ home: s.home, name: s.home ? '' : stopName(s), ids: k === 'dep' ? s.ids : [...s.ids].reverse(), moved: s.ids.some((i) => x.walk[i] > .05) })); return k === 'dep' ? L : L.reverse(); };
function carHTML(p, k) {
  const x = res[k].by[p.id], n = x.ids.length, skis = skisOf(p), sk = x.ids.reduce((a, i) => a + person(i).gear, 0);
  const L = stopsOf(x, k), ids = L.flatMap((s) => s.ids), slot = carSlot(p, k, ids), word = k === 'dep' ? '가는' : '오는', ask = (q) => !S.done && flags(q).some((f) => f.startsWith(word)), dep = k === 'dep';
  const who = (i) => { const q = person(i), odd = !E.compat(q[k], slot), go = x.walk[i] > .05; return `<div class="cp-w"><span class="cp-who"><b>${esc(q.name)}</b> <span class="muted">${esc(place(q))}${go ? `${dep ? '에서' : '까지'} 차로 약 ${goMin(x, i)}분` : ''}${q.gear ? ` · ${gearTxt(q)}` : ''}${ask(q) ? ' · 시간 확인' : ''}</span>${odd ? ` <span class="cp-odd">${esc(E.slotLabel(q[k]))}</span>` : ''}</span>${may(q.id) ? `<span class="cp-acts">${moveHTML(q, k, p.id)}<button type="button" class="btn cp-no" data-cp="no" data-v="${q.id}|${p.id}" aria-label="${esc(q.name)} 님과 ${esc(p.name)} 님 차 카풀 거절" title="${DIRS[k]}에서 이 차에 태우지 않고 다시 배정합니다">거절</button></span>` : ''}</div>`; };
  const li = (s) => `<li${s.moved || s.ids.length > 1 ? ' class="meet"' : ''}>${s.moved || s.ids.length > 1 ? `<div class="cp-at">${esc(s.name)}<span>${dep ? '에서 만남' : '에서 내림'}</span></div>` : ''}${s.ids.map(who).join('')}</li>`;
  const h = L.find((s) => s.home), me = `<li class="end${h ? ' meet' : ''}"><div class="cp-at">${esc(place(p))}${h ? `<span>${dep ? '에서 만남' : '에서 내림'}</span>` : ''}</div>${h ? h.ids.map(who).join('') : ''}</li>`, to = `<li class="end"><span class="cp-who">${esc(resortName(S.rid))}</span></li>`, mid = L.filter((s) => !s.home).map(li).join('');
  const fee = feeOf(p, k);
  return `<div class="card cp-car${x.over ? ' over' : ''}">
    <div class="cp-h"><b>${esc(p.name)}</b><span class="muted">${esc(E.slotLabel(slot))}${ask(p) ? ' · 시간 확인' : ''}</span><span class="cp-n${x.over ? ' bad' : ''}" title="태운 사람 / 태울 수 있는 사람">${seatTxt(p, n)}${skis != null ? ` · 장비 ${sk}/${skis}` : ''}${p.len ? ` · ${esc(p.len)}` : ''}</span></div>
    <ol class="cp-route">${dep ? me + mid + to : to + mid + me}</ol>
    <div class="cp-f" title="직선거리에 1.3을 곱한 어림값">${kmTxt(x.km)}${n ? ` · 우회 ${kmTxt(x.detour)}` : ''}</div>${fee == null ? '' : `<div class="cp-pay">카풀비 <b>1명당 ${won(fee)}</b>${n > 1 ? ` · 모두 ${won(fee * n)}` : ''}${p.ev ? ' · 전기차 할인' : ''}</div>`}</div>`;
}
function moveHTML(q, k, cur) {
  const cars = driversOf(k), lock = lockOf(q, k);
  return `<select class="cp-move${lock ? ' on' : ''}" data-cpmove="${q.id}" aria-label="${esc(q.name)} 탈 차">
    <option value=""${lock ? '' : ' selected'}>${lock ? '자동으로' : cur ? '자동' : '차 고르기'}</option>
    ${cars.map((c) => { const no = refused(q.id, c.id, k); return `<option value="${c.id}"${lock === c.id ? ' selected' : ''}${no ? ' disabled' : ''}>${esc(c.name)} 차 · ${no ? '거절함' : `${esc(place(c))} · ${esc(E.slotLabel(c[k]))}`}</option>`; }).join('')}
    <option value="none"${lock === 'none' ? ' selected' : ''}>빼기</option></select>`;
}
function resultHTML() {
  if (!S.people.some(on)) return `${feeHTML()}<div class="card pad cp-ask">${S.done ? '' : '아직 '}적은 사람이 없습니다.</div>`;
  if (!res) return '';
  const way = seg('dir', S.all ? 'all' : S.dir, [...Object.entries(DIRS), ['all', '전체 명단']], '보기');
  if (S.all) return `<div class="toolbar">${way}</div>`;  // 명단만 — 아래 표가 화면을 다 씀
  const k = S.dir, ps = S.people.filter(on), cars = driversOf(k), R = res[k];
  const nowhere = ps.filter((p) => goes(p, k) && !p.from.p), solo = ps.filter((p) => !goes(p, k));
  const seated = cars.reduce((a, c) => a + R.by[c.id].ids.length, 0), riders = ps.filter((p) => goes(p, k) && p.role === 'rider').length;
  const locks = ps.filter((p) => p.role === 'rider' && lockOf(p, k)).length;
  const sorted = [...cars].sort((a, b) => R.by[b.id].ids.length - R.by[a.id].ids.length);
  const li = (p, why, mv) => `<li><span class="cp-who"><b>${esc(p.name)}</b> <span class="muted">${esc(place(p))} · ${esc(E.slotLabel(p[k]))}</span></span><span class="cp-why">${esc(why)}</span>${mv && may(p.id) ? moveHTML(p, k, '') : ''}</li>`;
  const nos = Object.entries(S.no[k]).flatMap(([pid, m]) => Object.entries(m).map(([car, by]) => [person(pid), cars.find((c) => c.id === car), by])).filter(([p, c, by]) => p && c && goes(p, k) && p.role === 'rider' && (chief() || (may(p.id) && by.includes('p'))));
  const opt = (name, label, list, tip = '', tag = chief() ? 'label' : 'span') => `<${tag} class="cp-max"${tip ? ` title="${tip}"` : ''}>${label} ${chief() ? `<select data-cpopt="${name}">${list.map(([v, t]) => `<option value="${v}"${+S[name] === v ? ' selected' : ''}>${t}</option>`).join('')}</select>` : `<b>${list.find(([v]) => v === +S[name])?.[1] ?? `${S[name]}${name === 'max' ? 'km까지' : '분'}`}</b>`}</${tag}>`;
  return `<div class="toolbar">${way}
      <b class="cp-sum">동승 ${seated}/${riders}명 · 차 ${cars.length}대</b>
      <span class="push group">${opt('meet', '만나는 곳', [[0, '각자 역에서'], [10, '한쪽에서 차로 10분'], [15, '한쪽에서 차로 15분'], [20, '한쪽에서 차로 20분'], [30, '한쪽에서 차로 30분']], '운전자가 이만큼 안에 있는 사람은 그 사람 역에서 태우고, 더 멀면 타는 사람이나 운전자 한쪽에서 이만큼 안인 역에서 만남 · 시속 30km로 어림')}${opt('max', '차마다 우회', [[10, '10km까지'], [20, '20km까지'], [40, '40km까지'], [80, '80km까지'], [0, '제한 없음']])}${locks && chief() ? '<button type="button" class="btn" data-cp="unlock">직접 고른 것 풀기</button>' : ''}<button type="button" class="btn" data-cp="copy">결과 복사</button></span></div>${feeHTML()}
    ${R.left.length || nowhere.length ? `<div class="card pad cp-left"><h3>${S.done ? '' : '아직 '}못 태운 사람 ${R.left.length + nowhere.length}명</h3><ul>${R.left.map((x) => li(person(x.id), x.why, true)).join('')}${nowhere.map((p) => li(p, flags(p)[0], false)).join('')}</ul></div>` : ''}
    <div class="cp-cars">${sorted.map((p) => carHTML(p, k)).join('') || '<div class="card pad cp-ask">운전하는 사람이 없습니다.</div>'}</div>
    ${solo.length ? `<p class="cp-solo"><b>따로 이동 ${solo.length}명</b> ${solo.map((p) => esc(p.name)).join(' · ')}</p>` : ''}
    ${nos.length ? `<ul class="cp-solo cp-nos"><li><b>거절 ${nos.length}건</b></li>${nos.map(([p, c]) => `<li>${esc(p.name)} – ${esc(c.name)} 차 <button type="button" class="btn" data-cp="yes" data-v="${p.id}|${c.id}" aria-label="${esc(p.name)} 님과 ${esc(c.name)} 님 차 거절 취소">거절 취소</button></li>`).join('')}</ul>` : ''}`;
}
const roleTxt = (p) => (p.out ? '불참' : { driver: '운전', rider: '동승', solo: '따로' }[p.role]);
/* 명단에서 '누구 차': 타는 사람은 운전자 이름, 운전자는 태운 수 */
const carOf = (p, k) => {
  if (!goes(p, k)) return p.role === 'solo' ? '' : '–';  // 한쪽만 타는 사람
  if (!res) return '';
  if (p.role === 'driver') return res[k].by[p.id] ? `${res[k].by[p.id].ids.length}/${seatsOf(p)}명${p.seats == null ? '?' : ''}` : '';
  const c = Object.keys(res[k].by).find((id) => res[k].by[id].ids.includes(p.id));
  return c ? person(c).name : null;  // null = 아직 못 태움
};
/* 명단 차례: 차마다 운전자 → 갈 때 그 차에 타는 사람 → 올 때만 그 차에 타는 사람, 그다음 못 태운 사람 · 따로 이동 · 불참 */
function rowOrder() {
  const at = new Map(), add = (id) => { if (!at.has(id)) at.set(id, at.size); };
  if (res) {
    const ids = (c, k) => (res[k].by[c] ? stopsOf(res[k].by[c], k).flatMap((x) => x.ids) : []), going = new Set(Object.values(res.dep.by).flatMap((x) => x.ids));
    Object.keys(DIRS).forEach((k) => [...driversOf(k)].sort((a, b) => res[k].by[b.id].ids.length - res[k].by[a.id].ids.length).forEach((c) => { if (at.has(c.id)) return; add(c.id); ids(c.id, 'dep').forEach(add); ids(c.id, 'ret').filter((i) => !going.has(i)).forEach(add); }));
  }
  const last = (p) => (p.out ? 3e3 : p.role === 'solo' ? 2e3 : 1e3), of = (p) => at.get(p.id) ?? last(p);
  return [...S.people].sort((a, b) => of(a) - of(b));
}
function listHTML() {
  const me = keep.me(), ps = S.people.filter(on), bad = S.done ? 0 : ps.filter((p) => flags(p).length).length;
  if (!S.people.length) return '';
  const memo = recs.some((r) => r.memo), money = !!rates(), pay = (p) => { const L = dues(p); return `<td${L.length ? ` title="${L.map((x) => `${DIRS[x.k]} ${esc(x.c.name)} ${won(x.won)}`).join(' · ')}"` : ''}>${L.length ? won(L.reduce((a, x) => a + x.won, 0)) : ''}</td>`; };
  const row = (p) => {
    const r = recs.find((x) => x.id === p.id), f = S.done ? [] : flags(p), go = goes(p, 'dep') || p.role === 'solo', back = goes(p, 'ret') || p.role === 'solo', t = (k) => (p.out ? '' : known(p[k]) || p[k].any ? E.slotLabel(p[k]) : '');
    const td = (v, c = '') => `<td${c ? ` class="${c}"` : ''}>${v == null || v === '' ? '' : esc(v)}</td>`, ck = (w, v) => (f.some((x) => w.test(x)) ? td(v || '?', 'cp-yet') : td(v)), car = (k) => { const c = p.out ? '' : carOf(p, k); return c == null ? (S.done ? td('못 탐') : td('아직', 'cp-yet')) : p.role === 'driver' ? td(c, c.endsWith('?') && !S.done ? 'cp-yet' : 'cp-cnt') : c.length > 5 ? `<td><span class="cp-nm" title="${esc(c)}">${esc(c)}</span></td>` : td(c); };
    return `<tr data-pid="${p.id}" class="${p.out ? 'out ' : ''}${may(p.id) ? 'can ' : ''}${!p.out && p.role === 'driver' ? 'drv' : ''}"><th scope="row">${may(p.id) ? `<button type="button" class="cp-ed" data-cp="edit" data-v="${p.id}" aria-label="${esc(p.name)} 고치기">${esc(p.name)}</button>` : `<span class="cp-ed"${S.done ? '' : ' title="적은 사람과 글 작성자만 고칠 수 있습니다"'}>${esc(p.name)}</span>`}${p.id === me ? '<small class="cp-me">나</small>' : ''}${f.length ? `<span class="cp-flag"><span>${f.map(esc).join(' · ')}</span></span>` : ''}</th>
      ${ck(/^(차량|참여|카풀)/, roleTxt(p)).replace('</td>', on(p) && p.only && p.role !== 'solo' ? `<span class="cp-only"> · ${DIRS[p.only]}만</span></td>` : '</td>').replace('</td>', f.length ? `<span class="cp-ask2">${Object.entries({ 차량: '차량', 참여: '참여', 카풀: '희망' }).filter(([w]) => f.some((x) => x.startsWith(w))).map(([, t]) => ` · ${t}?`).join('')}</span></td>` : '</td>')}${ck(/^출발지/, p.out ? '' : p.from.p && /\S\s*[/,]\s*\S/.test(p.from.q) ? p.from.q : p.from.q ? place(p) : '')}${car('dep')}${car('ret')}${money ? pay(p) : ''}${ck(/^장비/, p.out ? '' : gearTxt(p) || '없음')}${ck(/^가는/, go ? t('dep') : '')}${ck(/^오는/, back ? t('ret') : '')}${ck(/^태울/, p.role === 'driver' && !p.out ? [`${p.seats ?? '?'}명`, p.skis != null && `장비 ${p.skis}`, p.len, p.ev && '전기차'].filter(Boolean).join(' · ') : '')}
      ${td(p.out || r.stay == null ? '' : STAY[r.stay])}${td(p.out ? '' : r.lift)}${td(p.out || r.rental == null ? '' : r.rental ? '필요' : '필요 없음')}${td(p.out ? '' : r.level)}${memo ? td(r.memo, 'cp-memo') : ''}</tr>`;
  };
  const cnt = (f) => ps.filter(f).length, sum = (f) => ps.reduce((a, p) => a + (p[f] || 0), 0), rent = new Set(recs.filter((x) => x.rental).map((x) => x.id));
  const tot = [['운전', cnt((p) => p.role === 'driver')], ['동승', cnt((p) => p.role === 'rider')], ['따로', cnt((p) => p.role === 'solo')], ['불참', S.people.length - ps.length], ['스키', sum('ski')], ['보드', sum('board')], ['렌탈', cnt((p) => rent.has(p.id))]].filter(([, n]) => n);
  return `<div class="card cp-list"><div class="cp-lh"><b>명단 ${ps.length}명</b><span class="cp-tot">${tot.map(([l, n]) => `${l} ${n}`).join(' · ')}</span>${bad ? `<span class="cp-flag">확인할 사람 ${bad}명</span>` : ''}</div>
    <div class="cp-tw"><table class="cp-tbl"><thead><tr>${['이름', '이동', '출발지', '가는 차', '오는 차', ...(money ? ['카풀비 합계'] : []), '장비', '가는 편', '오는 편', '태울 자리', '숙박', '리프트권', '렌탈', '슬로프', ...(memo ? ['비고'] : [])].map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rowOrder().map(row).join('')}</tbody></table></div></div>`;
}

/* ── 화면 그리기 ── */
const LOCK = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v6.5h-9z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const resortOpts = (cur) => `${cur ? '' : '<option value="">고르기</option>'}${resorts().map((r) => `<option value="${r.id}"${r.id === cur ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}`;
const stayOpts = (cur) => STAY.map((t, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${t}</option>`).join('');
const back = '<a class="cp-back" href="#/carpool">‹ 카풀 목록</a>';
const alertHTML = () => (msg ? `<p class="cp-msg" role="alert">${esc(msg)}</p>` : '');
const retry = () => `<div class="state err">${esc(msg)} <button type="button" class="btn" data-cp="retry">다시 시도</button></div>`;
const view = () => root.querySelector('#cp-view');
const PIN = (id, name = 'pin', req = true) => `<input id="${id}" name="${name}" class="cp-pin" type="text" inputmode="numeric" pattern="[0-9]{6}" title="숫자 6자리" autocomplete="off"${req ? ' required' : ''}>`;
function paint() {
  if (!root) return;
  const v = view(), a = document.activeElement, fk = v.contains(a) && (a.id ? `#${a.id}` : focusSel(a));
  dirty = false;
  if (step === 'list') { v.innerHTML = `<div class="page-head"><h1>카풀</h1><span class="cp-act"><button type="button" class="btn primary" data-cp="new">글쓰기</button></span></div>${!trips ? (msg ? retry() : '<div class="state">불러오는 중…</div>') : '<div id="cp-trips"></div>'}`; if (trips) put('#cp-trips', tripsHTML()); }
  else if (step === 'pin') { const t = trips?.find((x) => x.id === tid); v.innerHTML = `${back}<div class="page-head"><h1>${t ? esc(titleOf(t)) : '카풀'}</h1>${t?.title ? `<span class="sub">${esc(whenOf(t))}</span>` : ''}</div><form class="card pad cp-enter" data-cpform="pin"><label for="cp-pin">비밀번호 6자리</label><span class="cp-form">${PIN('cp-pin')}<button class="btn primary"${busy ? ' aria-disabled="true"' : ''}>들어가기</button></span>${alertHTML()}</form>`; }
  else if (step === 'trip') {
    v.innerHTML = `${back}<div id="cp-head"></div><div id="cp-tools" class="toolbar"></div><div id="cp-note" aria-live="polite"></div><div id="cp-res"></div><div id="cp-list"></div>`;
    paintTrip();
  } else v.innerHTML = `${back}<div class="page-head"><h1>카풀</h1></div>${msg ? retry() : '<div class="state">불러오는 중…</div>'}`;
  if (fk) v.querySelector(fk)?.focus({ preventScroll: true });
}
const DONE = '<span class="chip minor cp-done">완료</span>';
const headHTML = () => `<div class="page-head"><h1>${esc(titleOf(S.trip))}${S.done ? ` ${DONE}` : ''}</h1><span class="sub">${S.trip.title ? `${esc(whenOf(S.trip))} · ` : ''}${STAY[S.trip.n]}</span><span class="cp-act"><button type="button" class="btn" data-cp="link">주소 복사</button>${S.author ? (S.done ? '<button type="button" class="btn" data-cp="wipe">글 지우기</button>' : '<button type="button" class="btn" data-cp="trip">글 고치기</button>') : ''}${S.done && !S.trip.apin ? '' : !S.trip.apin ? '<button type="button" class="btn primary" data-cp="author" title="정하면 글과 남이 적은 정보는 작성자만 고칠 수 있습니다">작성자 비밀번호 정하기</button>' : S.author ? '' : `<button type="button" class="btn" data-cp="author" title="작성자 비밀번호를 넣으면 ${S.done ? '글을 지울' : '글과 남이 적은 정보를 고칠'} 수 있습니다">작성자 확인</button>`}<button type="button" class="btn" data-cp="out" title="이 기기에서 비밀번호를 다시 묻게 합니다">나가기</button></span></div>
  ${S.trip.body ? `<div class="card pad cp-body">${esc(S.trip.body)}</div>` : ''}`;
const toolsHTML = () => (S.done ? '' : `${keep.me() && !may(keep.me()) ? '' : `<button type="button" class="btn primary" data-cp="me">${keep.me() ? '내 정보 고치기' : '내 정보 적기'}</button>`}<button type="button" class="btn" data-cp="add">다른 사람 추가</button><button type="button" class="btn" data-cp="paste">표 붙여넣기</button>`);
/* 바뀐 것만 새로 그림 (그대로면 포커스·스크롤이 남게) */
const put = (sel, h) => { const e = root.querySelector(sel); if (e && e.cpHTML !== h) { e.innerHTML = h; e.cpHTML = h; } };
const focusSel = (a) => (a.dataset.cpmove ? `[data-cpmove="${a.dataset.cpmove}"]` : a.dataset.cpopt ? `[data-cpopt="${a.dataset.cpopt}"]` : a.dataset.cp ? `[data-cp="${a.dataset.cp}"]${a.dataset.v ? `[data-v="${a.dataset.v}"]` : ''}` : a.matches('a[href]') ? `a[href="${a.getAttribute('href')}"]` : '');
const noteHTML = () => `${msg || off ? `<p class="cp-msg" role="alert">${esc(msg || ERR[off])}</p>` : ''}${undo ? `<p class="cp-undo">${esc(undo.text)}${undo.pid || undo.no ? ' <button type="button" class="btn" data-cp="undo">되돌리기</button>' : ''}</p>` : ''}`;
const note = () => put('#cp-note', noteHTML());
/* 글 목록: 다가오는 것부터, 완료된 것은 그 뒤에 최근 것부터. wrap 은 한 줄을 링크나 버튼으로 감쌈. ask: 들어가 있는 글도 비밀번호를 물음 */
function boardHTML(list, wrap, ask) {
  const L = list.filter((t) => resortName(t.rid)).sort((a, b) => !!a.done - !!b.done || (a.done ? -1 : 1) * (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return L.length ? `<ul class="cp-board">${L.map((t) => `<li${t.done ? ' class="past"' : ''}>${wrap(t, `<span class="cp-bt"><b>${esc(titleOf(t))}</b>${t.done ? ` ${DONE}` : ''}</span><span class="cp-bw">${esc(t.title ? whenOf(t) : resortName(t.rid))} · ${STAY[t.n]}</span><span class="cp-bn">${t.cnt}명</span><span class="cp-lock">${!ask && keep.open(t.id) ? '열림' : `${LOCK}<span class="sr-only">비밀번호 필요</span>`}</span>`)}</li>`).join('')}</ul>` : '';
}
function tripsHTML() {
  const h = boardHTML(trips, (t, x) => `<a href="#/carpool/${t.id}">${x}</a>`);
  return h ? `<div class="card">${h}</div>` : '<div class="card pad cp-ask">아직 글이 없습니다.</div>';
}
/* 명단을 고칠 때는 결과만 다시 그림. 누르는 중이거나 결과 안의 목록 상자를 고르는 중이면 끝난 뒤에 */
let dirty = false, down = false, opener = '';
const paintTrip = () => {
  if (step !== 'trip' || !root) return;
  dirty = false;
  const a = document.activeElement, s = view().contains(a) && focusSel(a), sc = (({ scrollLeft: x, scrollTop: y } = {}) => [x, y])(root.querySelector('.cp-tw') || {});
  put('#cp-head', headHTML()); put('#cp-tools', toolsHTML()); put('#cp-res', resultHTML()); put('#cp-list', listHTML()); note();
  const tw = root.querySelector('.cp-tw'); if (tw) [tw.scrollLeft, tw.scrollTop] = [sc[0] || 0, sc[1] || 0];
  if (s && !a.isConnected) view().querySelector(s)?.focus({ preventScroll: true });
};
const flush = () => { if (!dirty || down || !root) return; const a = document.activeElement; if (!S?.done && a?.tagName === 'SELECT' && root.querySelector('#cp-res')?.contains(a)) return; paintTrip(); };

/* ── 입력 창 ── */
const dlg = () => root.querySelector('#cp-dlg');
let form = null;  // { kind, r: 고치는 기록, at, sel }
const field = (label, inner, cls = '') => `<div class="cp-fd ${cls}"><span class="cp-fl">${label}</span>${inner}</div>`;
const lab = (label, inner, cls = '', tip = '') => `<label class="cp-fd ${cls}"${tip ? ` title="${tip}"` : ''}><span class="cp-fl">${label}</span>${inner}</label>`;
const radios = (name, label, opts, cur, req) => `<fieldset class="cp-fd"><legend class="cp-fl">${label}</legend><span class="cp-rd">${opts.map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}"${cur === v ? ' checked' : ''}${req ? ' required' : ''}><span>${t}</span></label>`).join('')}</span></fieldset>`;
const stepper = (name, label, v) => `<span class="cp-st"><span>${label}</span><button type="button" class="btn" data-cpstep="-1" data-for="${name}" aria-label="${label} 하나 빼기">−</button><input name="${name}" type="number" inputmode="numeric" min="0" max="9" value="${v}" aria-label="${label} 수"><button type="button" class="btn" data-cpstep="1" data-for="${name}" aria-label="${label} 하나 더하기">+</button></span>`;
/* 고를 수 있는 시간: 첫날 전날 ~ 마지막 날 × 오전·오후·야간 + 명단에 이미 있는 시각 + 지금 적힌 것 */
function slotOpts(k, cur) {
  const m = new Map(), days = S.trip.n + 1;
  for (let d = k === 'dep' ? 0 : 1; d <= days; d++) for (const part of Object.keys(PART)) { if (d === 0 && part === 'am') continue; const s = { d, part, t: null }; m.set(slotKey(s), s); }
  [cur, ...recs.map((r) => r[k])].forEach((v) => { const s = slotOf(v); if (known(s) && (v === cur || !(s.d > days))) m.set(v, s); });
  const o = (s) => (s.d ?? 9) * 1e4 + (s.t ?? { am: 0, pm: 720, night: 1080 }[s.part] ?? 0) + (s.t == null ? 0 : 1);
  return `<option value=""${cur ? '' : ' selected'}>고르기</option>${[...m].sort((a, b) => o(a[1]) - o(b[1])).map(([v, s]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(E.slotLabel(s))}${s.d != null ? ` · ${dayTxt(S.trip.date, s.d - 1)}` : ''}</option>`).join('')}<option value="any"${cur === 'any' ? ' selected' : ''}>상관없음</option>`;
}
function openPerson(r, mine) {
  const x = r || { name: '', join: true, role: '', only: null, from: '', at: null, dep: '', ret: '', seats: null, skis: null, ev: false, ski: 0, board: 0, stay: null, lift: '', rental: null, level: '', memo: '', len: '', chk: [] };
  form = { kind: 'person', r, mine, at: x.at, ok: new Set() };
  const ck = (...K) => K.filter((k) => (x.chk || []).includes(k)).map((k) => `<span class="cp-ck" data-ck="${k}"><span class="cp-flag">${{ car: '차량 운행 여부 확인', want: '카풀 희망 확인', solo: '따로 이동이 맞나요?' }[k] || '확인'}</span><button type="button" class="btn" data-cpok="${k}">맞음</button></span>`).join('');
  const lv = LEVELS.includes(x.level) || !x.level ? LEVELS : [...LEVELS, x.level];
  open(r ? esc(r.name) : mine ? '내 정보' : '사람 추가', `
    ${lab('이름', `<input name="name" maxlength="20" required autocomplete="off" value="${esc(x.name)}">`)}
    ${radios('join', '참여', [['1', '참여'], ['0', '불참']], x.join === false ? '0' : '1')}${ck('join')}
    <div class="cp-sub" data-if="join">
    ${radios('role', '이동', [['rider', '태워 주세요'], ['driver', '운전합니다'], ['solo', '따로 이동']], x.role, true)}${ck('car', 'want', 'solo')}
    <div data-if="cap">${radios('ev', `전기차${rates() ? ` (카풀비 ${E.EVDC}% 할인)` : ''}`, [['0', '아니요'], ['1', '예']], x.ev ? '1' : '0')}</div>
    <div data-if="ride">${radios('only', '타는 편', [['', '왕복'], ['dep', '가는 편만'], ['ret', '오는 편만']], x.only || '')}</div>
    <div class="cp-fd"><label class="cp-fl" for="cp-from">출발지 (지하철역)</label><input id="cp-from" name="from" maxlength="40" autocomplete="off" value="${esc(x.from)}"><div class="cp-cand" id="cp-cand" aria-live="polite"></div></div>
    <div class="cp-2" data-if="cap">${lab('태울 수 있는 사람 (본인 빼고)', `<input name="seats" type="number" inputmode="numeric" min="0" max="45" value="${x.seats ?? ''}">`)}${lab('실을 수 있는 장비 (본인 것 빼고)', `<input name="skis" type="number" inputmode="numeric" min="0" max="45" value="${x.skis ?? ''}">`)}${ck('cap')}</div>
    <div data-if="cap">${lab('실을 수 있는 장비 길이 (제한이 있으면)', `<input name="len" maxlength="30" autocomplete="off" placeholder="예: 데크 180 이하" value="${esc(x.len)}">`)}</div>
    <div class="cp-2 cp-when"><div data-if="dep">${lab('스키장 도착', `<select name="dep">${slotOpts('dep', x.dep)}</select>`)}${ck('dep')}</div><div data-if="ret">${lab('스키장 출발 (귀가)', `<select name="ret">${slotOpts('ret', x.ret)}</select>`)}${ck('ret')}</div></div>
    ${field('가져가는 장비', `<span class="cp-sts">${stepper('ski', '스키', x.ski)}${stepper('board', '보드', x.board)}</span>${ck('gear')}`)}
    <div class="cp-2">${lab('숙박', `<select name="stay"><option value="">고르기</option>${stayOpts(x.stay)}</select>`)}${lab('리프트권', `<input name="lift" maxlength="30" autocomplete="off" value="${esc(x.lift)}">`)}</div>
    <div class="cp-2">${radios('rental', '렌탈', [['1', '필요'], ['0', '필요 없음']], x.rental == null ? '' : x.rental ? '1' : '0')}${lab('슬로프', `<select name="level"><option value="">고르기</option>${lv.map((t) => `<option${t === x.level ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`)}</div>
    ${lab('비고', `<input name="memo" maxlength="100" autocomplete="off" value="${esc(x.memo)}">`)}
    </div>`, r ? '<button type="button" class="btn cp-del" data-cp="del">지우기</button>' : '');
  sync(); cand();
}
function openTrip(t) {
  form = { kind: t ? 'trip' : 'new', r: t };
  open(t ? '글 고치기' : '카풀 글쓰기', `
    ${lab('제목 (목록에 보임)', `<input name="title" maxlength="40" autocomplete="off" value="${esc(t?.title || '')}" placeholder="비우면 날짜와 스키장으로 표시">`)}
    <div class="cp-2">${lab('첫날', `<input name="date" type="date" required value="${t ? t.date : ''}"${t ? '' : ` min="${isoToday()}"`}>`)}${lab('숙박', `<select name="n">${stayOpts(t ? t.n : 0)}</select>`)}</div>
    ${lab('스키장', `<select name="rid" required>${resortOpts(t?.rid)}</select>`)}
    ${lab('내용 (비밀번호를 아는 사람만 보임)', `<textarea name="body" rows="4" maxlength="1000">${esc(t?.body || '')}</textarea>`)}
    <div class="cp-2">${t ? `${lab('새 참가자 비밀번호 (바꿀 때만)', PIN('cp-npin', 'pin', false))}${lab(t.apin ? '새 작성자 비밀번호 (바꿀 때만)' : '작성자 비밀번호 (정할 때만)', PIN('cp-napin', 'apin', false))}</div><div data-if="old">${lab(t.apin ? '지금 작성자 비밀번호' : '지금 참가자 비밀번호', PIN('cp-opin', 'old'))}` : `${lab('참가자 비밀번호 (숫자 6자리)', PIN('cp-npin'), '', '이 번호를 아는 사람만 들어와서 볼 수 있습니다')}${lab('작성자 비밀번호 (숫자 6자리)', PIN('cp-napin', 'apin'), '', '글과 남이 적은 정보를 고칠 때 씁니다')}`}</div>`, t ? '<button type="button" class="btn cp-del" data-cp="wipe">글 지우기</button>' : '');
  if (t) sync();
}
function openWipe() {
  form = { kind: 'wipe' };
  open('글 지우기', `<p class="cp-warn">명단까지 모두 지워지고 되돌릴 수 없습니다.</p>${lab(S.trip.apin ? '작성자 비밀번호 6자리' : '참가자 비밀번호 6자리', PIN('cp-wpin'))}`, '', '지우기');
}
/* 작성자 비밀번호: 넣어서 작성자로 확인 · 예전 글은 새로 정하기 */
function openAuthor() {
  form = { kind: S.trip.apin ? 'author' : 'apin' };
  if (S.trip.apin) open('작성자 확인', lab('작성자 비밀번호 6자리', PIN('cp-apin')), '', '확인');
  else open('작성자 비밀번호 정하기', `${lab('참가자 비밀번호 (이 글에 들어올 때 넣은 번호)', PIN('cp-opin', 'old'))}${lab('새로 정할 작성자 비밀번호 (숫자 6자리)', PIN('cp-napin', 'apin'))}`, '', '정하기');
}
/* 카풀비: 세 칸 모두 비우면 안 받음 */
const FEEF = ['f1', 'f2', 'f3'];
function openFee() {
  const r = rates() || [];
  form = { kind: 'fee', rid: S.rid, was: r.length ? r : [null, null, null] };
  open('카풀비 (1명당 편도, 원)', `<div class="cp-3">${['1명 탈 때', '2명 탈 때', '3명 이상'].map((t, i) => lab(t, `<input name="${FEEF[i]}" type="number" inputmode="numeric" min="0" max="200000" step="100" value="${r[i] ?? ''}">`)).join('')}</div>`, E.FEES[S.rid] ? '<button type="button" class="btn" data-cp="feestd">기본 금액으로</button>' : '');
  dlg().querySelector('[name="f1"]').select();
}
function openPaste() {
  form = { kind: 'paste' };
  open('표 붙여넣기', lab('시트에서 머리글 줄부터 복사한 표', '<textarea name="text" rows="8" spellcheck="false" required></textarea>') + `<label class="cp-over" title="표의 빈 칸은 바꾸지 않습니다"${recs.length ? '' : ' hidden'}><input type="checkbox" name="over"> 이미 있는 이름은 이 표대로 바꾸기</label>`, '', '넣기');
}
function open(title, inner, extra = '', ok = '저장') {
  const d = dlg();
  d.innerHTML = `<form data-cpform="dlg"><div class="cp-dh"><h2 id="cp-dt">${title}</h2><button type="button" class="btn" data-cp="close" aria-label="닫기">✕</button></div><div class="cp-db">${inner}</div><div class="cp-df"><p class="cp-msg" role="alert" hidden></p>${extra}<span class="push"></span><button type="button" class="btn" data-cp="close">취소</button><button class="btn primary">${ok}</button></div></form>`;
  form.req = hex(8);  // 응답을 못 받아 다시 눌러도 두 번 들어가지 않게
  if (busy) d.querySelector('.cp-df .primary').setAttribute('aria-disabled', 'true');
  if (!d.open) d.showModal();
  if (!matchMedia('(pointer: coarse)').matches || form.kind !== 'person' || !form.r) d.querySelector('.cp-db input:not([type=radio]), .cp-db textarea')?.focus();
}
const fail = (t) => { const e = dlg().querySelector('.cp-df .cp-msg'); if (e) { e.hidden = !t; e.textContent = t || ''; } };
const val = (n) => { const e = dlg().querySelector('form').elements[n]; return e ? e.value : ''; };
/* 고른 것에 따라 필요 없는 칸은 감춤 */
function sync() {
  const d = dlg();
  if (form.kind === 'trip') { d.querySelector('[data-if=old]').hidden = !val('pin') && !val('apin'); }
  else {
    const j = val('join') !== '0', role = val('role'), only = val('only'), ride = role !== 'solo', show = { join: j, ride, cap: role === 'driver', dep: !ride || only !== 'ret', ret: !ride || only !== 'dep' };
    d.querySelectorAll('[data-if]').forEach((e) => { e.hidden = !show[e.dataset.if]; });
  }
  d.querySelectorAll('.cp-db input, .cp-db select').forEach((e) => { e.disabled = !!e.closest('[data-if][hidden]'); });  // 감춘 칸의 잘못된 값이 저장을 막지 않게
}
/* 출발지: 하나로 정해지면 어느 역인지 보여 주고, 여럿이면 고르게 함 */
function cand() {
  const q = val('from').trim(), box = dlg().querySelector('#cp-cand');
  if (!box) return;
  const f = q ? spot(q, form.at) : null;
  const btn = (p, on, nm) => `<button type="button" class="fchip" data-cpat="${atOf(p)}"${nm ? ` data-nm="${esc(p.name)}"` : ''} aria-pressed="${on}">${esc(E.placeLabel(p))}</button>`;
  if (!q) box.innerHTML = '';
  else if (f.p) {
    const L = f.cands.some((c) => atOf(c) === atOf(f.p)) ? f.cands : [f.p, ...f.cands];
    box.innerHTML = f.sure && L.length === 1 ? `<span class="muted">${esc(E.placeLabel(f.p))}</span>` : `${f.sure ? '' : '<span class="cp-flag">어디인가요?</span>'}${L.slice(0, 8).map((c) => btn(c, f.sure && atOf(c) === atOf(f.p))).join('')}`;
  } else {
    const k = q.replace(/\s|역$/g, ''), L = k ? ctx.places.filter((p) => p[0].includes(k)).sort((a, b) => b[0].startsWith(k) - a[0].startsWith(k) || a[0].length - b[0].length).slice(0, 6) : [];
    box.innerHTML = L.length ? L.map((p) => btn({ name: p[0], lat: p[1], lon: p[2], area: p[3], kind: p[4] }, false, true)).join('') : '<span class="cp-flag">찾지 못했습니다. 가까운 역 이름으로 적어 주세요.</span>';
  }
}
/* '확인' 표시(chk) → 그 뜻이 담긴 칸 */
const CHKF = { join: ['join'], car: ['role'], want: ['role'], cap: ['seats', 'skis'], solo: ['role'], gear: ['ski', 'board'], dep: ['dep'], ret: ['ret'] };
const intOf = (v, hi) => (v === '' ? null : Math.max(0, Math.min(hi, Math.floor(+v) || 0)));
function readPerson() {
  const join = val('join') !== '0', o = { name: val('name').trim(), join };
  if (!join) return o;
  const role = val('role'), only = role === 'solo' ? null : val('only') || null;
  Object.assign(o, { role, only, from: val('from').trim(), at: form.at || null, dep: val('dep'), ret: val('ret'), ski: intOf(val('ski'), 9) || 0, board: intOf(val('board'), 9) || 0, stay: intOf(val('stay'), 6), lift: val('lift').trim(), rental: val('rental') === '' ? null : val('rental') === '1', level: val('level'), memo: val('memo').trim() });
  if (!form.r) o.chk = [];
  if (role === 'driver') { o.seats = intOf(val('seats'), 45); o.skis = intOf(val('skis'), 45); o.len = val('len').trim(); if (!form.r || (val('ev') === '1') !== !!form.r.ev) o.ev = val('ev') === '1'; }
  else if (form.r && form.r.role === 'driver') Object.assign(o, { seats: null, skis: null, len: '', ev: false });  // 운전을 그만두면 그때 적은 자리도 지움
  return o;
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
async function submitDlg() {
  if (busy) { fail('앞에 누른 것을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요.'); return; }
  const f = form, k = f.kind, at = turn, id = tid, P = `/trips/${id}`;  // 기다리는 동안 창·글이 바뀔 수 있어 지금 것을 잡아 둠
  let job = null;
  fail('');
  if (k === 'person') {
    const o = readPerson();
    if (!o.name) { fail(ERR.name); return; }
    if (!f.r && !f.sent && f.dup !== o.name && recs.some((r) => r.name === o.name)) { f.dup = o.name; fail('이미 명단에 있는 이름입니다. 다른 사람이면 한 번 더 눌러 주세요.'); return; }
    if (f.r) {
      const d = Object.fromEntries(Object.entries(o).filter(([x, v]) => !same(v, f.r[x])));
      if (o.join) { const left = (f.r.chk || []).filter((c) => !f.ok.has(c) && !CHKF[c].some((x) => x in d) && !(c === 'cap' && o.role !== 'driver')); if (left.length !== (f.r.chk || []).length) d.chk = left; }  // 확인할 것은 고치거나 '맞음' 을 누른 칸만 지움
      if ('from' in d || 'at' in d) Object.assign(d, { from: o.from, at: o.at });  // 글자와 고른 곳은 한 묶음
      if (!Object.keys(d).length) { shut(); return; }
      job = () => call('PATCH', `${P}/people/${f.r.id}`, d, id);
    } else job = () => call('POST', `${P}/people`, { req: f.req, people: [o] }, id).then((r) => { if (f.mine) keep.put(id, { me: r.ids[0] }); return r; });
  } else if (k === 'paste') {
    const got = E.fromTable(val('text'), S.trip, find, resorts(), ctx.today, new Set(recs.map((r) => r.name)));
    if (!got) { fail('이름·출발지 칸을 찾지 못했습니다. 머리글 줄까지 함께 복사했는지 확인해 주세요.'); return; }
    if (got.other) { fail(`표의 날짜(${got.other})가 이 글의 날짜(${dayTxt(S.trip.date)})와 다릅니다.`); return; }
    if (recs.length + got.L.length > MAX_PEOPLE) { fail(`한 글에 ${MAX_PEOPLE}명까지 됩니다. 지금 ${recs.length}명, 표에서 새로 넣을 사람 ${got.L.length}명입니다.`); return; }
    const over = !!dlg().querySelector('[name=over]')?.checked, set = [];
    let no = 0, twin = 0;  // 남이 적은 줄 · 같은 이름이 둘이라 누구인지 모르는 줄
    if (over) got.old.forEach(({ r, p }) => { const key = E.nameKey(r.name), a = recs.filter((x) => E.nameKey(x.name) === key); if (a.length > 1 || got.old.filter((x) => E.nameKey(x.r.name) === key).length > 1) twin++; else if (!may(a[0].id)) no++; else { const d = E.renew(a[0], p); if (d) set.push({ id: a[0].id, ...d }); } });
    const rest = [no && `남이 적은 ${no}명은 그대로 두었습니다.`, twin && `이름이 같은 ${twin}명은 그대로 두었습니다.`].filter(Boolean);
    if (got.dup) dlg().querySelector('.cp-over').hidden = false;  // 창을 연 뒤에 명단이 생겼을 때
    if (!got.L.length && !set.length) { fail(!got.dup ? '넣을 사람이 없습니다.' : over ? ['바꿀 것이 없습니다.', ...rest].join(' ') : '모두 이미 명단에 있는 이름입니다. 바꾸려면 ‘이 표대로 바꾸기’를 켜 주세요.'); return; }
    const done = [got.L.length && `${got.L.length}명을 넣었습니다.`, set.length && `${set.length}명을 표대로 바꿨습니다.`, !over && got.dup && `이미 있는 이름 ${got.dup}명은 뺐습니다.`, ...rest].filter(Boolean).join(' ');
    const sig = got.L.map((r) => r.name).join('\n'); if (f.sig != null && f.sig !== sig) f.req = hex(8); f.sig = sig;  // 답을 못 받은 뒤 표를 고쳐 다시 누르면 다른 요청
    job = () => call('POST', `${P}/people`, { req: f.req, people: got.L, ...(set.length ? { set } : {}) }, id).then((r) => { if (at === turn) undo = { text: done }; return r; });
  } else if (k === 'author') { const pin = val('pin'); job = () => call('POST', `${P}/enter`, { pin, as: 'author' }, id); }
  else if (k === 'apin') { const d = { apin: val('apin'), old: val('old') }; if (d.apin === d.old) { fail(ERR.pin_same); return; } job = () => call('PATCH', P, d, id); }
  else if (k === 'fee') {
    const L = FEEF.map((n) => intOf(val(n), 200000)), std = E.FEES[S.rid], none = L.every((v) => !v);  // 0원도 안 받는 것
    if (same(L, f.was)) { shut(); return; }  // 손대지 않았으면 그새 다른 사람이 바꾼 금액을 덮지 않음
    if (f.rid !== S.rid) { openFee(); fail('그새 스키장이 바뀌었습니다. 금액을 다시 확인해 주세요.'); return; }
    if (!none && L.includes(null)) { fail('세 칸을 모두 적어 주세요. 카풀비를 안 받으면 모두 비워 주세요.'); return; }
    const fee = none ? (std ? [] : null) : same(L, std) ? null : L;
    if (same(fee, S.fee)) { shut(); return; }
    job = () => call('PATCH', P, { fee }, id);
  } else if (k === 'wipe') { const pin = val('pin'); job = () => call('DELETE', P, { pin }, id); }
  else {
    const o = { title: val('title').trim(), body: val('body').trim(), date: val('date'), n: +val('n'), rid: val('rid'), ...(val('pin') ? { pin: val('pin') } : {}), ...(val('apin') ? { apin: val('apin') } : {}) };
    if (k === 'new') job = () => call('POST', '/trips', { ...o, req: f.req }, null);
    else { const d = Object.fromEntries(Object.entries(o).filter(([x, v]) => !same(v, f.r[x]))); if (!Object.keys(d).length) { shut(); return; } if (d.pin || d.apin) d.old = val('old'); job = () => call('PATCH', P, d, id); }
  }
  const re = val('repin'), who = re || !S || k === 'author' ? '' : S.trip.apin ? '작성자 ' : '참가자 ';  // 번호 칸이 여럿이라 어느 번호가 틀렸는지
  busy = true; dlg().querySelector('.cp-df .primary').setAttribute('aria-disabled', 'true');
  const free = () => { if (at === turn) busy = false; if (form) dlg().querySelector('.cp-df .primary')?.removeAttribute('aria-disabled'); };
  try {
    if (re) { const e = await call('POST', `${P}/enter`, { pin: re }, id); keep.put(id, { tok: e.token, ...(e.adm ? { adm: e.adm } : {}) }); if (form === f) askPin(false); }
    f.sent = true;  // 응답만 못 받은 경우 다시 누르면 이름이 이미 있어도 같은 요청으로 이어감
    const r = await job();
    if (r.trip && (r.token || r.adm)) keep.put(r.trip.id, { ...(r.token ? { tok: r.token } : {}), ...(r.adm ? { adm: r.adm } : {}) });  // 다른 화면으로 갔어도 열쇠는 챙김
    if (k === 'new' || k === 'trip' || k === 'wipe') trips = null;
    free();
    if (at !== turn) return;  // 그새 다른 화면으로 감
    msg = ''; off = '';
    if (form === f) shut();  // 그새 닫고 다른 창을 열었으면 그 창은 그대로
    if (k === 'new') { was = r; location.hash = `#/carpool/${r.trip.id}`; }
    else if (k === 'wipe') { keep.put(id, null); forget(); location.hash = '#/carpool'; }
    else { adopt(r); paintTrip(); refocus(); }
  } catch (e) {
    free();
    if (at !== turn) return;
    if (e.err === 'gone') { lost(e); return; }
    if (e.err === 'done') loadTrip(true);
    if (form !== f) { if (e.err === 'auth') lost(e); else { msg = `${k === 'person' ? `${val0(f)} ` : ''}저장하지 못했습니다. ${say(e)}`; note(); } return; }
    if (e.err === 'auth') askPin(true); else fail(say(e, who));
  }
}
const val0 = (f) => (f.r?.name ? `${f.r.name} 님 정보를` : '적은 정보를');
/* 창을 연 동안 비밀번호가 바뀜: 적은 것은 두고 새 번호만 물음 */
function askPin(show) {
  dlg().querySelector('.cp-re')?.remove();
  if (!show) return;
  dlg().querySelector('.cp-df').insertAdjacentHTML('afterbegin', `<label class="cp-re">새 비밀번호 ${PIN('cp-rpin', 'repin')}</label>`);
  fail('그새 비밀번호가 바뀌었습니다. 새 번호를 넣고 다시 저장해 주세요.');
  dlg().querySelector('#cp-rpin').focus();
}
const shut = () => { const d = dlg(); if (d?.open) d.close(); form = null; refocus(); };
/* 창을 연 단추로 — 그새 새로 그려져 브라우저가 못 돌려준 때 */
const refocus = () => { if (opener && !dlg()?.open && document.activeElement === document.body) view().querySelector(opener)?.focus({ preventScroll: true }); };
const forget = () => { S = null; recs = []; ver = 0; res = null; undo = null; };
/* 토큰이 안 통함(비밀번호가 바뀜) → 다시 묻기, 일정이 지워짐 → 알림 */
function lost(e) {
  const had = keep.open(tid);
  if (e.err === 'gone') { keep.put(tid, null); step = 'gone'; } else { keep.put(tid, { tok: null, adm: null }); step = 'pin'; }
  forget(); shut(); msg = e.err === 'gone' ? ERR.gone : had ? ERR.auth : ''; paint();
  if (step === 'pin') root.querySelector('#cp-pin')?.focus();
}

/* 2026-12-28 전에 이 기기에서 적은 내 줄: 서버가 적은 기기를 모르므로 한 번 넘겨받음 */
let claimed = '';
async function claim() {
  const m = keep.get(tid).me, at = turn;
  if (step !== 'trip' || S.done || claimed === m || !recs.find((r) => r.id === m)?.free) return;
  claimed = m;
  try { const d = await call('PATCH', `/trips/${tid}/people/${m}`, { own: true }); if (at !== turn) return; if (busy || d.v < ver) { ver = 0; return; } adopt(d); dirty = true; flush(); }
  catch (e) { if (at !== turn) return; if (e.err === 'mine' || e.err === 'noone') { keep.put(tid, { me: null }); dirty = true; flush(); } else claimed = ''; /* 연결이 안 됨 → 다음에 다시 */ }
}

/* ── 동작 ── */
async function loadTrips(quiet) {
  const at = turn;
  try { const r = await call('GET', '/trips', null, null); if (at !== turn) return; trips = r.trips; if (step === 'list') msg = ''; } catch (e) { if (at !== turn) return; if (quiet && trips) return; if (step === 'list') msg = say(e); }
  if (step === 'list' && quiet && trips && root.querySelector('.cp-board')) { const a = document.activeElement, fs = view().contains(a) && focusSel(a); put('#cp-trips', tripsHTML()); if (fs && !a.isConnected) view().querySelector(fs)?.focus({ preventScroll: true }); return; }
  if (step === 'list' || step === 'pin') { const p = root.querySelector('#cp-pin')?.value; paint(); if (p) root.querySelector('#cp-pin').value = p; }
}
async function loadTrip(quiet) {
  const at = turn, id = tid;
  try {
    const r = await call('GET', `/trips/${id}${quiet && S ? `?v=${ver}` : ''}`);
    if (at !== turn || busy) return;
    off = '';
    if (r.same) { if (r.done && !S.done) { S.done = true; undo = null; dirty = true; flush(); } note(); claim(); return; }
    if (quiet && r.v < ver) { note(); return; }
    adopt(r);
    if (quiet && root.querySelector('#cp-res')) { dirty = true; flush(); } else paint();
    claim();
  } catch (e) {
    if (at !== turn) return;
    if (e.err === 'auth' && dlg().open) return;  // 적던 것을 닫지 않음 — 저장할 때 새 번호를 물음
    if (e.err === 'auth' || e.err === 'gone') { if (!trips && e.err === 'auth') loadTrips(true); lost(e); } else if (!S) { msg = say(e); paint(); } else if (e.err === 'net' || e.err === 'lna') { off = e.err; note(); }
  }
}
async function enter() {
  const el = root.querySelector('#cp-pin'), pin = el.value.trim();
  if (busy) return;
  if (!/^\d{6}$/.test(pin)) { msg = ERR.pin_form; paint(); root.querySelector('#cp-pin').value = pin; root.querySelector('#cp-pin').focus(); return; }
  const at = turn; busy = true; msg = ''; paint(); root.querySelector('#cp-pin').value = pin;
  try { const r = await call('POST', `/trips/${tid}/enter`, { pin }); if (at !== turn) return; busy = false; adopt(r); paint(); root.querySelector('h1').tabIndex = -1; root.querySelector('h1').focus({ preventScroll: true }); claim(); }
  catch (e) { if (at !== turn) return; busy = false; if (e.err === 'gone') { lost(e); return; } msg = say(e); paint(); root.querySelector('#cp-pin').focus(); }
}
/* 결과에서 바로 고치는 것(탈 차·우회 한도): 먼저 화면에 반영하고 서버에 보냄, 안 되면 서버 것으로 되돌림 */
async function push(body, local) {
  const at = turn, before = JSON.stringify([S.lock, S.max, S.meet, S.no]), undo0 = undo, sel = focusSel(document.activeElement);
  const redraw = () => { dirty = true; if (focusSel(document.activeElement) === sel) paintTrip(); else flush(); };  // 고르기는 끝났으니 바로, 그새 다른 상자를 열었으면 닫힌 뒤에
  local(); compute(); paintTrip();
  try { const r = await call('PATCH', `/trips/${tid}`, body); if (at !== turn) return; msg = ''; off = ''; if (r.v > ver) { adopt(r); redraw(); } else note(); }
  catch (e) {
    if (at !== turn) return;
    if (e.err === 'auth' || e.err === 'gone') { lost(e); return; }
    if (!S) return;  // 그새 비밀번호가 바뀌어 들어가기 화면으로 감
    [S.lock, S.max, S.meet, S.no] = JSON.parse(before); if (undo === undo0 && body.no?.on) undo = null; compute(); msg = `${ERR[e.err] || ''} 바꾼 것이 저장되지 않았습니다.`.trim(); redraw(); note(); ver = 0; loadTrip(true);
  }
}
async function dropPerson() {
  const f = form, r = f.r, at = turn;
  if (busy) return;
  busy = true;
  try { const d = await call('DELETE', `/trips/${tid}/people/${r.id}`, {}); if (at !== turn) return; busy = false; if (form === f) shut(); undo = { text: `${r.name} 님을 지웠습니다.`, pid: r.id }; msg = ''; adopt(d); paintTrip(); if (!dlg().open) root.querySelector('[data-cp="undo"]')?.focus({ preventScroll: true }); }
  catch (e) { if (at !== turn) return; busy = false; if (e.err === 'auth' || e.err === 'gone') lost(e); else if (form === f) fail(say(e)); else { msg = say(e); note(); } if (e.err === 'done') loadTrip(true); }
}
/* 카풀 거절: 그 편에서 그 차에 태우지 않고 다시 배정 */
function refuse(pid, car) {
  const dir = S.dir;
  const u = undo = { text: `${DIRS[dir]}에서 ${person(pid).name} 님을 ${person(car).name} 님 차에서 뺐습니다.`, no: { dir, pid, car } }; msg = '';
  push({ no: { dir, pid, car, on: true } }, () => { const by = mine(pid) ? 'p' : ''; (S.no[dir][pid] ||= {})[car] = S.author && (S.trip.apin || !by) ? 'a' : by; });
  root.querySelector('[data-cp="undo"]')?.focus({ preventScroll: true });
  setTimeout(() => { if (undo === u) { undo = null; note(); } }, 1e4);  // 그 뒤엔 결과 아래 '거절 취소' 로
}
function accept(dir, pid, car) {
  undo = null;
  push({ no: { dir, pid, car, on: false } }, () => { delete S.no[dir][pid]?.[car]; });  // 그 차로 골라 뒀던 것은 lockOf 가 무시하던 것이라 저절로 되살아남
}
async function restore() {
  const u = undo, at = turn;
  if (!u || busy) return;
  if (u.no) { accept(u.no.dir, u.no.pid, u.no.car); return; }
  busy = true;
  try { const d = await call('PATCH', `/trips/${tid}/people/${u.pid}`, { del: false }); if (at !== turn) return; busy = false; undo = null; msg = ''; adopt(d); paintTrip(); }
  catch (e) { if (at !== turn) return; busy = false; if (e.err === 'auth' || e.err === 'gone') lost(e); else { msg = say(e); note(); if (e.err === 'done') loadTrip(true); } }
}
/* 누가 누구에게 얼마 — 가는 차와 오는 차가 다르면 나눠서 */
const feeText = (S0) => {
  const L = S0.people.map((p) => { const m = new Map(); dues(p).forEach((x) => m.set(x.c, (m.get(x.c) || 0) + x.won)); return m.size && `· ${p.name} → ${[...m].map(([c, v]) => `${c.name} ${won(v)}`).join(', ')}`; }).filter(Boolean);
  return L.length ? ['■ 카풀비 (가는 편 + 오는 편)', ...L].join('\n') : '';
};
E.report = (S0, R, name, get) => Object.entries(DIRS).map(([k, t]) => {
  const L = [`■ ${t}`];
  driversOf(k).forEach((c) => {
    const x = R[k].by[c.id], T = stopsOf(x, k), ids = T.flatMap((s) => s.ids), dep = k === 'dep', nm = (i) => `${get(i).name}(${place(get(i))})`;
    L.push(`· ${c.name} 차 (${place(c)}, ${E.slotLabel(carSlot(c, k, ids))}) ${seatTxt(c, ids.length)}${ids.length ? ` — ${T.map((s) => (s.home || s.moved || s.ids.length > 1 ? `[${s.home ? place(c) : s.name}${dep ? '에서 만남' : '에서 내림'}] ${s.ids.map(nm).join(', ')}` : nm(s.ids[0]))).join(' → ')}` : ''}`);
  });
  const left = [...R[k].left.map((x) => `${get(x.id).name}(${x.why})`), ...S0.people.filter((p) => goes(p, k) && !p.from.p).map((p) => `${p.name}(${flags(p)[0]})`)];
  if (left.length) L.push(`· 못 태운 사람: ${left.join(', ')}`);
  const solo = S0.people.filter((p) => on(p) && !goes(p, k));
  if (solo.length) L.push(`· 따로 이동: ${solo.map((p) => p.name).join(', ')}`);
  return L.join('\n');
}).concat(feeText(S0) || []).join('\n\n').replace(/^/, () => `[카풀] ${S0.head?.text || name}\n\n`);
async function copyTo(btn, text) {
  const ok = await ctx.copy(text), t = btn.dataset.t || (btn.dataset.t = btn.textContent);
  btn.textContent = ok ? '복사됨' : '복사하지 못했습니다';
  setTimeout(() => { if (btn.isConnected) btn.textContent = t; }, 1600);
}

const onClick = (e) => {
  const st = e.target.closest('[data-cpstep]');
  if (st) { const i = dlg().querySelector(`[name="${st.dataset.for}"]`); i.value = Math.max(0, Math.min(9, (Math.floor(+i.value) || 0) + +st.dataset.cpstep)); return; }
  const okb = e.target.closest('[data-cpok]');
  if (okb) { form.ok.add(okb.dataset.cpok); okb.parentElement.remove(); return; }
  const pa = e.target.closest('[data-cpat]');
  if (pa) { clearTimeout(typing); const nm = pa.dataset.nm; if (nm) dlg().querySelector('[name="from"]').value = nm; form.at = pa.dataset.cpat; cand(); dlg().querySelector(`[data-cpat="${form.at}"]`)?.focus({ preventScroll: true }); return; }
  const tr = !e.target.closest('button, a, select, input') && e.target.closest('tr[data-pid]');
  const b = tr ? tr.querySelector('[data-cp]') : e.target.closest('[data-cp]');
  if (!b || b.getAttribute('aria-disabled') === 'true') return;
  if (view().contains(b)) opener = focusSel(b);
  const { cp, v } = b.dataset;
  if (cp === 'dir') { S.all = v === 'all'; if (!S.all) S.dir = v; paintTrip(); if (S.all && root.querySelector('#cp-list').getBoundingClientRect().bottom > innerHeight) root.querySelector('#cp-res').scrollIntoView(); }  // 한 화면에 최대한 많이
  else if (cp === 'new') openTrip(null);
  else if (cp === 'trip') openTrip(S.trip);
  else if (cp === 'me') { const r = recs.find((x) => x.id === keep.me()); openPerson(r || null, true); }
  else if (cp === 'add') openPerson(null, false);
  else if (cp === 'edit') { const r = recs.find((x) => x.id === v); if (r) openPerson(r, false); }
  else if (cp === 'paste') openPaste();
  else if (cp === 'fee') openFee();
  else if (cp === 'feestd') FEEF.forEach((n, i) => { dlg().querySelector(`[name="${n}"]`).value = E.FEES[form.rid][i]; });
  else if (cp === 'author') openAuthor();
  else if (cp === 'no') refuse(...v.split('|'));
  else if (cp === 'yes') accept(S.dir, ...v.split('|'));
  else if (cp === 'wipe') openWipe();
  else if (cp === 'close') shut();
  else if (cp === 'del') dropPerson();
  else if (cp === 'undo') restore();
  else if (cp === 'unlock') push({ unlock: S.dir }, () => { S.lock[S.dir] = {}; });
  else if (cp === 'copy') copyTo(b, E.report(S, res, resortName(S.rid), person));
  else if (cp === 'link') copyTo(b, `${location.origin}${location.pathname}#/carpool/${tid}`);
  else if (cp === 'out') { keep.put(tid, { tok: null, adm: null }); forget(); location.hash = '#/carpool'; }
  else if (cp === 'retry') { msg = ''; if (step === 'gone') { location.hash = '#/carpool'; return; } paint(); if (step === 'list') loadTrips(); else start(); }
};
const onSubmit = (e) => { e.preventDefault(); if (e.target.dataset.cpform === 'pin') enter(); else if (e.target.dataset.cpform === 'dlg') submitDlg(); };
let typing = 0;
const six = (t) => { const v = t.value.normalize('NFKC').replace(/\D/g, '').slice(0, 6); if (v !== t.value) t.value = v; return v; };  // 비밀번호 칸: 숫자 6자리까지만
const onInput = (e) => {
  const t = e.target;
  if (t.classList.contains('cp-pin')) { const v = six(t); if (t.id === 'cp-pin' && v.length === 6 && !busy) enter(); if ((t.name === 'pin' || t.name === 'apin') && form?.kind === 'trip') sync(); }
  else if (t.name === 'from') { form.at = null; clearTimeout(typing); typing = setTimeout(() => { if (form?.kind === 'person') cand(); }, 200); }
};
const onChange = (e) => {
  const t = e.target;
  if (t.dataset.cpopt === 'max') { const v = +t.value; push({ max: v }, () => { S.max = v; }); }
  else if (t.dataset.cpopt === 'meet') { const v = +t.value; push({ meet: v }, () => { S.meet = v; }); }
  else if (t.dataset.cpmove) { const pid = t.dataset.cpmove, car = t.value, dir = S.dir; push({ lock: { dir, pid, car } }, () => { if (car) S.lock[dir][pid] = car; else delete S.lock[dir][pid]; }); }
  else if (['join', 'role', 'only'].includes(t.name)) sync();
};
const live = () => { if (!root || root.hidden || document.hidden || busy) return; if (step === 'trip') loadTrip(true); else if (step === 'list') loadTrips(true); };
/* 주소의 일정으로 시작: 목록 · 비밀번호 · 명단 */
function start() {
  turn++; busy = false; msg = ''; off = ''; undo = null; opener = ''; shut();
  if (!tid) { forget(); step = 'list'; paint(); loadTrips(true); return; }
  if (was && was.trip.id === tid) { const r = was; was = null; S = null; adopt(r); paint(); return; }  // 방금 만든 일정
  was = null; forget();
  if (keep.open(tid)) { step = 'load'; paint(); loadTrip(); return; }
  step = 'pin'; paint(); if (!trips) loadTrips(true);
  if (!matchMedia('(pointer: coarse)').matches) root.querySelector('#cp-pin')?.focus();
}

/* ── 게임에서 명단 고르기: 글 목록 → 비밀번호(들어가 있는 글이라도 매번) → 그 글의 [{ name, level, gear }], 닫으면 null ──
   카풀 화면을 열지 않아도 됨. 창은 host 안에 띄워서 host 를 새로 그리면 함께 사라짐(그때는 답하지 않음). c: { resorts } */
function pick(host, c) {
  ctx ||= c;
  const d = host.appendChild(document.createElement('dialog'));
  let L = null, t = null, m = '', wait = false, out = null;  // L 글 목록 · t 비밀번호를 묻는 글
  const why = (e) => (ERR[e.err] || e.err === 'pin' || e.err === 'wait' ? say(e) : '불러오지 못했습니다. 잠시 뒤 다시 해 주세요.');
  const draw = (sel) => {
    if (!d.isConnected) return;
    const err = m ? `<p class="cp-msg" role="alert">${esc(m)}</p>` : '';
    d.innerHTML = `<form><div class="cp-dh"><h2 id="cp-pt" tabindex="-1">${t ? esc(titleOf(t)) : '카풀 고르기'}</h2><button type="button" class="btn" data-pk="close" aria-label="닫기">✕</button></div>${t
      ? `<div class="cp-db"><div class="cp-enter"><label for="cp-ppin">비밀번호 6자리</label><span class="cp-form">${PIN('cp-ppin')}<button class="btn primary">가져오기</button></span>${err}</div></div><div class="cp-df"><button type="button" class="btn" data-pk="back">‹ 다른 카풀</button></div>`
      : `${err}<div class="cp-db">${L ? boardHTML(L, (x, h) => `<button type="button" data-pk="go" data-v="${x.id}">${h}</button>`, true) || '<div class="cp-ask">아직 글이 없습니다.</div>' : m ? '<div><button type="button" class="btn" data-pk="load">다시 시도</button></div>' : '<div class="state">불러오는 중…</div>'}</div>`}</form>`;
    (d.querySelector(sel) || d.querySelector('[data-pk="load"]') || d.querySelector('#cp-pt')).focus();
  };
  const at = (id) => `[data-pk="go"][data-v="${id}"]`;
  const load = async () => { m = ''; L = null; draw(); try { L = (await call('GET', '/trips', null, null)).trips; } catch (e) { m = why(e); } draw(); };
  const enter = async () => {
    const x = t, pin = six(d.querySelector('#cp-ppin'));
    if (wait) return;
    let wrong = false;
    wait = true; m = ''; d.setAttribute('aria-busy', 'true'); d.querySelector('.cp-msg')?.remove(); d.querySelector('.primary').setAttribute('aria-disabled', 'true');
    try {
      if (pin.length !== 6) throw { err: 'pin_form' };
      const r = await call('POST', `/trips/${x.id}/enter`, { pin }, null);  // null: 이 기기의 열쇠를 보내지도 챙기지도 않음 — 명단만 받음
      if (!d.isConnected) return;  // 기다리는 동안 다른 화면으로 감
      out = r.people.filter((p) => p.join !== false).map((p) => ({ name: p.name, level: p.level, gear: p.chk?.includes('gear') ? '' : p.ski > 0 && !p.board ? 'ski' : p.board > 0 && !p.ski ? 'board' : '' }));  // 둘 다 있거나, 없거나(렌탈), '풀장비' 처럼 확인할 것이면 게임에서 고르게
      if (out.length) { d.close(); return; }
      t = out = null; m = '아직 적은 사람이 없습니다.';
    } catch (e) {
      m = why(e); wrong = e.err === 'pin';
      if (e.err === 'gone') { keep.put(x.id, null); L = L.filter((y) => y !== x); t = null; }
    }
    if (!d.isConnected) return;
    const typed = d.querySelector('#cp-ppin').value;
    wait = false; d.removeAttribute('aria-busy'); draw(t ? '#cp-ppin' : at(x.id));
    if (t && !wrong) d.querySelector('#cp-ppin').value = typed;  // 서버에 못 닿은 것이면 다시 적지 않게
  };
  d.className = 'cp-dlg cp-pick'; d.setAttribute('aria-labelledby', 'cp-pt');
  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pk]'), k = b?.dataset.pk;
    if (k === 'close') d.close();
    else if (k === 'load') load();
    else if (wait) return;
    else if (k === 'back') { const id = t.id; t = null; m = ''; draw(at(id)); }
    else if (k === 'go') {
      const x = L.find((y) => y.id === b.dataset.v); m = '';
      if (!x.cnt) { m = '아직 적은 사람이 없습니다.'; draw(at(x.id)); }
      else { t = x; draw('#cp-ppin'); }
    }
  });
  d.addEventListener('submit', (e) => { e.preventDefault(); if (t) enter(); });
  d.addEventListener('input', (e) => { if (e.target.id === 'cp-ppin' && six(e.target).length === 6) enter(); });
  d.showModal(); load();
  return new Promise((ok) => { d.addEventListener('close', () => { d.remove(); ok(out); }); });
}

window.SWCarpool = {
  E,
  /* c: { resorts:[{id,name,alias,lat,lon}], today:'YYYYMMDD', copy(text)→bool, places:[…], tid: 주소의 일정 id } */
  mount(el, c) {
    ctx = c;
    if (!find) { find = E.places(c.places); hubs = E.hubs(c.places); }
    const again = root === el && tid === (c.tid || null) && step === 'trip' && S;
    tid = c.tid || null;
    if (root !== el) {
      root = el;
      el.innerHTML = '<div id="cp-view"></div><dialog id="cp-dlg" class="cp-dlg" aria-labelledby="cp-dt"></dialog>';
      el.addEventListener('click', onClick); el.addEventListener('submit', onSubmit); el.addEventListener('change', onChange); el.addEventListener('input', onInput);
      el.addEventListener('pointerdown', () => { down = true; }, true); el.addEventListener('focusout', () => setTimeout(flush, 0));
      ['pointerup', 'pointercancel'].forEach((n) => addEventListener(n, () => { if (down) setTimeout(() => { down = false; flush(); }, 0); }, true));
      setInterval(live, POLL); document.addEventListener('visibilitychange', live);
    }
    if (again) { compute(); paint(); loadTrip(true); } else start();
  },
  leave() { if (root) { turn++; busy = false; shut(); } },  // 늦게 온 응답이 다른 화면에서 끌고 오지 않게
  busy: () => !!root && !root.hidden && (!!dlg()?.open || !!root.querySelector('#cp-pin')?.value),
  pick,
  names: () => [],  // 2026-12-28 전 games.js 를 연 채로 있는 탭이 부름 — 없으면 그 탭의 게임 화면이 통째로 안 뜸
};
})();
