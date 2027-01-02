/* 스키장별 공유 페이지(r/<id>/, build.py 가 만듦) → 앱 화면(#/r/<id>)으로 이동.
   카카오톡 등 미리보기는 스크립트를 실행하지 않고 그 페이지의 og 태그를 읽음. CSP 때문에 인라인 대신 별도 파일. */
(function () {
  var m = location.pathname.match(/\/r\/([\w-]+)\/(?:index\.html)?$/);
  if (m) location.replace('../../#/r/' + m[1]);  // 상대 주소 — 앞부분을 그대로 쓰면 '//다른주소/r/…' 링크가 다른 사이트로 보내짐
})();
