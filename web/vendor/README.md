# web/vendor

구청 망에서 바깥 CDN 이 막혀도 화면이 돌도록, 화면이 부르던 라이브러리를 같은 판 그대로 사이트 안에 둔다.
파일은 고치지 않았다. 각 폴더에 라이선스 원문이 있다.

| 폴더 | 라이브러리 | 판 | 받은 곳 | 라이선스 | 쓰는 파일 |
|---|---|---|---|---|---|
| maplibre-gl-4.7.1 | MapLibre GL JS (maplibre-gl.js, maplibre-gl.css) | 4.7.1 | unpkg.com/maplibre-gl@4.7.1/dist | BSD 3조항 (LICENSE.txt) | web/app.js |
| jszip-3.10.1 | JSZip (jszip.min.js) | 3.10.1 | cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1 | MIT 또는 GPLv3 중 선택, MIT 로 씀 (LICENSE.markdown) | web/hwpx.js |
| supabase-js-2.45.4 | supabase-js UMD (supabase.min.js) | 2.45.4 | cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd | MIT (LICENSE) | web/cloud.js |

- supabase.min.js 는 web/cloud.js 의 SRI 값(sha384-GFr3yTh5…)과 같은 파일이다.
- web/namgu/namgu.js (옛 화면, 그대로 둠)는 아직 unpkg 의 maplibre-gl 을 부른다.
