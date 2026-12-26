/* Snow World 서비스 워커 — 오프라인일 때 마지막 자료를 보여 주고, 배포마다 바뀌는 ETag 때문에 같은 파일을 다시 받지 않게.
   같은 사이트의 GET 만 다룸 — 웹캠·camproxy·글꼴 CDN 등 다른 호스트, GET 이 아닌 요청, Range(영상) 요청은 건드리지 않음.
   - 화면(HTML)·data.json: 네트워크 우선. 실패하거나 사본이 있는데 5초 안에 응답이 없으면 마지막 사본
     (x-sw-fallback 헤더를 붙여 줌 → 화면은 '오프라인 · HH:MM 자료'로 표시, 실제 갱신 시각 그대로. 5초 초과는 'slow' → '수신 지연',
      data.json 은 이어서 받은 새 자료를 저장한 뒤 화면에 'sw-data' 로 알려 바로 반영)
   - 빌드 해시표(FILES)에 있는 파일(JS·CSS·그림·지도 등): 캐시 우선. 받을 때 내용 해시를 확인해 맞을 때만 저장,
     새 버전이 켜질 때 표에 없는(바뀌었거나 없어진) 파일은 지움
   V·FILES 는 build.py 가 채움(로컬 server.py 에선 등록 안 함). 비상시: self.registration.unregister() 만 하는 sw.js 를 배포 */
const V = 'ed5de85a48';
const FILES = {"app.js":"7c4f06bf5c9c","apple-touch-icon.png":"a8c406002982","carpool.js":"5b948d7350f3","favicon.ico":"cc355e30b99f","food/alpensia.json":"5fd93416d66b","food/elysian.json":"f20906650361","food/high1.json":"6533c41870de","food/jisan.json":"208699878d67","food/konjiam.json":"d55ef090593a","food/muju.json":"d4a26b73693c","food/o2.json":"d14719a364ac","food/oakvalley.json":"1c76ad4899e3","food/phoenix.json":"aa02a2126dd2","food/vivaldi.json":"6d6ff73939fb","food/welli.json":"d6c20b4bfc8d","food/yongpyong.json":"c59eafdb88b9","games.js":"43fdead55490","go.js":"c1e280a59572","icon-192.png":"177fcfcd8dd0","icon-512.png":"fe5943c50344","icon-maskable-512.png":"92537b8b30cd","manifest.webmanifest":"d2b966fcb56d","maps/alpensia.json":"98489c3cc8d9","maps/alpensia.png":"54c11619551a","maps/elysian.json":"7cf8ac1fb133","maps/elysian.png":"263318b77af4","maps/high1.json":"c23f20575957","maps/high1.png":"59a21b37d638","maps/jisan.json":"78a5596f4c87","maps/jisan.png":"23b0d69950b5","maps/konjiam.json":"5ab04bc0bb20","maps/konjiam.png":"1d55150fd141","maps/muju.json":"df690e2eb190","maps/muju.png":"bcc92b13bcab","maps/o2.json":"f6ea43a08208","maps/o2.png":"c9339e75b4e1","maps/oakvalley.json":"1510cc964c6f","maps/oakvalley.png":"b743617d15d0","maps/phoenix.json":"7f6652123e5f","maps/phoenix.png":"9f572c040d32","maps/vivaldi.json":"029c71aea8e3","maps/vivaldi.png":"0e73e0b3b2dd","maps/welli.json":"f2f93c719989","maps/welli.png":"4f34055c645c","maps/yongpyong.json":"b1dcc8f377e2","maps/yongpyong.png":"21c41e4b3140","near.js":"124afb7a8907","offmaps/alpensia-0.jpg":"3008a8235e5c","offmaps/elysian-0-1400.jpg":"90376054e42c","offmaps/elysian-0.jpg":"a3d13b54a446","offmaps/high1-0.jpg":"03d99d7f8d17","offmaps/jisan-0.jpg":"a2f68a3a699c","offmaps/konjiam-0-1400.jpg":"a7cc7622b9f1","offmaps/konjiam-0.jpg":"b84a95ee1193","offmaps/muju-0-1400.jpg":"f3c02f2d1f0c","offmaps/muju-0.jpg":"521ac48a9574","offmaps/o2-0.jpg":"01d114be9112","offmaps/oakvalley-0-1400.jpg":"091440f174f6","offmaps/oakvalley-0.jpg":"285df2e31c9a","offmaps/phoenix-0.jpg":"2cfe7899c05e","offmaps/vivaldi-0-1400.jpg":"fbfd764e4656","offmaps/vivaldi-0.jpg":"405616d1a8eb","offmaps/welli-0-1400.jpg":"c72187ccc96d","offmaps/welli-0.jpg":"7ae948b50775","offmaps/welli-1.jpg":"03de66b0fb3d","offmaps/yongpyong-0.jpg":"07a49a70bd35","offmaps/yongpyong-1.jpg":"0f2f4a181efa","offmaps/yongpyong-2.jpg":"42685af951b4","offmarks.json":"86444a04b60a","og.jpg":"6af31553ce34","places.json":"0d9bff5e5cd2","shuttle.json":"7b4fdf992d2a","slopeinfo.json":"b35d9e26a42b","style.css":"e533077e03e0","theme.js":"2daabc0728a8"};
const FILE_CACHE = 'sw-files-1';  // 파일 내용 해시별 — 버전이 바뀌어도 그대로인 파일은 유지
const PAGE_CACHE = 'sw-pages-1';  // 마지막으로 받은 화면·data.json
const WAIT = 5000;  // 사본이 있을 때 네트워크를 기다리는 시간
const SCOPE = new URL(self.registration.scope);
const fileKey = (p) => new URL(`${p}?h=${FILES[p]}`, SCOPE).href;
const flag = (r, why = '1') => { const h = new Headers(r.headers); h.set('x-sw-fallback', why); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); };

async function hash(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d.subarray(0, 6), (x) => x.toString(16).padStart(2, '0')).join('');
}

/* 해시표 파일: 캐시에 있으면 그대로, 없으면 받아서 내용이 표와 같을 때만 저장 (CDN 이 잠깐 옛 파일을 줘도 고정되지 않게) */
async function getFile(e, req, p) {
  const key = fileKey(p);
  const c = await caches.open(FILE_CACHE);
  const hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    e.waitUntil(copy.arrayBuffer().then(async (buf) => {
      if ((await hash(buf)) === FILES[p]) await c.put(key, new Response(buf, { status: copy.status, statusText: copy.statusText, headers: copy.headers }));
    }).catch(() => {}));
  }
  return res;
}

/* 네트워크 우선: 받으면 사본 갱신. 실패하거나 WAIT 안에 응답이 없으면 사본(표시 붙임). 사본이 없으면 네트워크 결과 그대로 */
async function netFirst(e, key, tell = false) {
  const c = await caches.open(PAGE_CACHE);
  let late = false;  // 기다리다 사본을 먼저 줌 → 늦게 받은 자료를 저장한 뒤 화면에 알림(tell: data.json)
  const net = fetch(e.request).then((res) => {
    if (res.ok && res.type === 'basic') {
      const put = c.put(key, res.clone()).catch(() => {});
      e.waitUntil(put);
      if (tell) e.waitUntil(put.then(async () => { if (late && e.clientId) (await self.clients.get(e.clientId))?.postMessage({ type: 'sw-data', url: key }); }).catch(() => {}));
    }
    return res;
  });
  e.waitUntil(net.catch(() => {}));  // 사본을 먼저 줘도 받던 것은 끝까지 받아 저장
  const old = await c.match(key);
  if (!old) return net;
  try {
    const res = await Promise.race([net, new Promise((r) => setTimeout(r, WAIT))]);
    if (res) return res;
    late = true;  // 연결은 살아 있는데 느림 — 오프라인 아님
  } catch { /* 연결 실패 → 사본 */ }
  return flag(old, late ? 'slow' : '1');
}

async function page(e, p) {
  try { return await netFirst(e, new URL(p, SCOPE).href); } catch { /* 네트워크도 사본도 없음 */ }
  const m = p.match(/^r\/([\w-]+)\/(?:index\.html)?$/);
  if (m) return Response.redirect(new URL(`#/r/${m[1]}`, SCOPE).href, 302);  // 공유 페이지 사본이 없으면 앱 화면으로
  const root = await (await caches.open(PAGE_CACHE)).match(SCOPE.href);
  return root ? flag(root) : Response.error();
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    // 첫 방문 화면은 서비스 워커 없이 받았으므로, 오프라인으로 다시 열 때 필요한 것만 미리 저장 (대부분 HTTP 캐시에서 옴)
    const shell = [`app.js?v=${V}`, `style.css?v=${V}`, `theme.js?v=${V}`, 'slopeinfo.json', 'offmarks.json', 'manifest.webmanifest', 'favicon.ico'];
    // 필수: 이 버전의 화면·앱 파일 — 하나라도 못 받으면 설치 실패(이전 워커와 사본 유지, 다음 방문 때 브라우저가 다시 시도)
    const files = await caches.open(FILE_CACHE);
    await Promise.all(['app.js', 'style.css', 'theme.js'].map(async (p) => {
      const key = fileKey(p);
      if (await files.match(key)) return;
      const r = await fetch(new URL(`${p}?v=${V}`, SCOPE), { cache: 'no-cache' });
      const buf = await r.arrayBuffer();
      if (!r.ok || (await hash(buf)) !== FILES[p]) throw new Error(`설치 실패: ${p}`);
      await files.put(key, new Response(buf, { status: r.status, statusText: r.statusText, headers: r.headers }));
    }));
    const html = await fetch(SCOPE.href, { cache: 'no-cache' });
    const page = html.ok ? await html.clone().text() : '';
    if (!page.includes(`app.js?v=${V}`)) throw new Error('설치 실패: 화면');
    await (await caches.open(PAGE_CACHE)).put(SCOPE.href, html);
    await Promise.all(shell.slice(3).map((p) => (FILES[p] ? getFile(e, new Request(new URL(p, SCOPE)), p).catch(() => {}) : null)));
    const pages = await caches.open(PAGE_CACHE);
    await Promise.all(['data.json'].map((u) => {
      const url = new URL(u, SCOPE).href;
      return fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? pages.put(url, r) : null)).catch(() => {});
    }));
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== FILE_CACHE && k !== PAGE_CACHE) await caches.delete(k);
    const want = new Set(Object.keys(FILES).map(fileKey));
    const c = await caches.open(FILE_CACHE);
    for (const r of await c.keys()) if (!want.has(r.url)) await c.delete(r);  // 바뀌었거나 없어진 파일
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;  // 다른 호스트는 그대로
  const p = url.pathname.slice(SCOPE.pathname.length);
  if (req.mode === 'navigate') {
    if (p === '' || p.endsWith('/') || p.endsWith('.html')) e.respondWith(page(e, p));  // 그림 등을 새 탭으로 연 경우는 그대로
    return;
  }
  if (p === 'data.json') { e.respondWith(netFirst(e, new URL(p, SCOPE).href, true)); return; }
  const v = url.searchParams.get('v');
  if (FILES[p] && (v === null || v === V)) e.respondWith(getFile(e, req, p));  // 다른 버전 화면이 부른 파일(?v= 다름)은 그대로 네트워크
});
