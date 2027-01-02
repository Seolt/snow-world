/* 화면 테마 — 첫 화면 그리기 전에 적용(깜빡임 방지). 'auto' = 기기 설정 따름. CSP 때문에 인라인 대신 별도 파일. */
(function () {
  /* 다른 사이트가 이 화면을 투명하게 겹쳐 놓고 누르게 하지 못하게(클릭재킹) — GitHub Pages 는 막는 응답 머리글을 보낼 수 없음 */
  if (window.top !== window.self) {
    document.documentElement.style.display = 'none';
    document.addEventListener('DOMContentLoaded', function () {
      document.body.innerHTML = '<p style="padding:2rem"><a href="https://snow.s3colt.xyz/" target="_blank" rel="noopener">Snow World 열기 ↗</a></p>';
      document.documentElement.style.display = '';
    });
  }
  var KEY = 'sw:theme';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function pref() { try { var v = JSON.parse(localStorage.getItem(KEY)); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } }
  function apply() {
    var p = pref();
    var t = p === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : p;
    var el = document.documentElement;
    el.dataset.theme = t;
    el.dataset.themePref = p;
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0B1622' : '#F0F7FF');
  }
  window.swTheme = {
    get: pref,
    set: function (p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ } apply(); },
    apply: apply,
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (pref() === 'auto') apply(); });
  apply();
})();
