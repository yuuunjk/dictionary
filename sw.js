/* 사전 — 오프라인 캐시 서비스 워커
   앱 화면·내장 데이터·글꼴·아이콘만 기기에 저장합니다.
   검색 기록과 단어장은 서비스 워커를 거치지 않고 브라우저 localStorage에만 남습니다. */
/* v17 — 🏠 2026-12-18 — 보던 탭·화면 기억(localStorage)을 sessionStorage 로 옮겨, 앱을 끝까지 닫았다 새로 열면 기본 홈 화면부터 연다 (같은 창 새로고침은 그대로). 화면 버전 그대로, 캐시만 올림 */
/* v18 — 📚 2026-12-21 — 1단계 실시간 사전 업그레이드: 영어 발음 오디오(en-US 기기 음성 대체)·유의어/반의어 칩·내장 단어 실시간 보강(발음·영영 뜻·예문), 국어 위키낱말사전 발음·품사별 뜻·예문·유의어/반의어 구조화 표시, 국어 발음 듣기 */
/* v19 — 🇰🇷 2026-12-21 — 2단계: 표준국어대사전 공식 Open API 연동 — 헤더 ⚙️ 설정에서 내 Apps Script 웹앱(/exec) 주소 저장·연결 테스트(ping), 국어 카드에 '표준국어대사전 풀이'(뜻·품사·예문·원어/한자) 표시, 위키낱말사전과 중복 정리 */
/* v20 — 🔗 2026-12-21 — 다른 기기 간편 연결 링크: ?stdict=<exec 주소> 로 한 번 열면 자동 저장·초록 점·안내 토스트 후 주소창 정리, ⚙️ 설정에 '다른 기기용 연결 링크 복사' 버튼 */
/* v21 — ✂️ 2026-12-21 — 설정 모달에서 '다른 기기용 연결 링크 복사' 버튼 아래 설명 문구 제거 */
/* v22 — 🎨 2026-12-21 — 사전 전면 리뉴얼: 이름 '사전'·파스텔 스터디 카드 3안·부산단디고딕·1안 테라코타 책 아이콘, 한 줄 통합 헤더(메뉴 옆 검색창·? 도움말 모달), 탭과 상관없는 언어 자동 검색, 한자 어원·상형 이야기(8급~5급 500자 + SVG 픽토그램) */
/* v23 — 📱 2026-12-21 — 폰(412px) 미세 잘림 2곳 수정(헤더 3줄 분리로 '★ 내 단어장' 끝 글자 잘림 해소, '오늘의 사자성어·속담' 카드의 '이럴 때 써요' 줄임 제거로 두 번째 줄 반 잘림 제거) · 앱 아이콘 재생성(풀블리드 배경 + 중앙 62% 안전영역) · 홈 화면 앱 이름·탭 제목 '글자상자'(헤더·아이콘 글자는 '사전' 유지) */
/* v24 — ✏️ 2026-12-21 — 한자 손글씨 패드(획 기반 오프라인 매칭, 1,817자) · 홈 날짜 배지 제거 · 훈음 붙여쓰기 검색 보강(뫼산→山) · 헤더 ? 버튼 검색창 안으로, ⚙️ 맨 오른쪽 우측 정렬 · 아이콘 새 파일명·중앙 54% 안전영역 */
/* v25 — 🔄 2026-12-21 — 검색창 안 버튼 순서 조정: 입력 → ×(지우기) → ✏️(손글씨) → 찾기 → ? */
/* v26 — 🦶 2026-12-21 — 한자 '前'(앞 전) 어원 그림을 발(止)이 배(舟) 위를 앞으로 나아가는 모습 + 칼(刀)로 직관적으로 수정 */
/* v27 — 🔝 2026-12-21 — 홈 화면 '최근 찾은 낱말' 블록을 '오늘의 추천 낱말' 위로 올려 최근 검색어가 맨 위에 보이도록 조정 */
/* v28 — ✍️ 2026-12-22 — 한자 글꼴을 3안 붓글씨 / 서예체(조선궁서체 ChosunGs)로 적용 — 1,817자 전체와 어원·사자성어 한자까지 서예체로 표시, 서예체에 없는 83자(1,817자 중 7자·부수 조각·사자성어 일부)는 Noto Serif CJK KR 부분집합으로 대체. 기존 500자 DictHanja 제거 */
/* v29 — 🇺🇸 2026-12-22 — 한국어 낱말을 찾으면 '🇺🇸 영어로' 카드 추가: 내장 영단어 역검색(정확 일치 → 부분 일치) + MyMemory 무료 번역 API(한→영) + Free Dictionary API/Datamuse로 발음기호·발음 듣기·품사·영영/한국어 뜻 표시, 클릭 시 영어 낱말 상세로 이동. 영어 탭에서 한글 검색 시에도 그 자리에서 한영 결과 표시, 오프라인·API 실패 시 내장 매칭만으로 조용히 동작 */
const CACHE = 'luka-dict-v29';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/hanja-pad.js',
  './js/data-hanja.js',
  './js/hanja-strokes.js',
  './js/data-en.js',
  './js/data-ko.js',
  './icons/icon-192-v24.png',
  './icons/icon-512-v24.png',
  './icons/icon-maskable-512-v24.png',
  './fonts/busanL.woff2',
  './fonts/busanM.woff2',
  './fonts/busanB.woff2',
  './fonts/ChosunGs.woff2',
  './fonts/DictHanjaFallback.woff2',
  './manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  // 캐시 버전을 올릴 때 브라우저 HTTP 캐시의 옛 파일을 쓰지 않도록
  // cache: 'reload'로 서버에서 새로 받아 저장합니다.
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(ASSETS.map((url) =>
        fetch(new Request(url, { cache: 'reload' })).then((res) => {
          if (res && res.status === 200) return cache.put(url, res);
        })
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  // 다른 곳의 사전 API는 그때그때 인터넷에서 받아옵니다.
  if (!sameOrigin) return;

  // 페이지 이동은 네트워크 우선, 끊기면 저장된 화면으로.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // 화면을 이루는 파일은 저장본 우선.
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
