// Service worker：把測試頁需要的所有檔案存進瀏覽器的快取（Cache Storage），
// 之後就算斷網，瀏覽器也會從快取拿檔案，網頁照樣打得開。
//
// 運作方式（三個事件）：
//   install  ── 第一次註冊時觸發：把 PRECACHE_URLS 全部下載存起來
//   activate ── 安裝完成、開始生效時觸發：刪掉舊版本的快取
//   fetch    ── 頁面每次要抓檔案時觸發：先查快取，有就直接回傳，沒有才上網抓
//
// ⚠️ 改了任何檔案之後，一定要把 CACHE_VERSION 加一（例如 v1 → v2）。
// 因為策略是「先讀快取」，不改版本號的話，瀏覽器會一直用舊檔案。
// 瀏覽器只要發現 sw.js 內容有變，就會重新安裝，所以改這一行就夠了。

const CACHE_VERSION = 'offline-test-v1';

// 要存進快取的檔案，路徑是相對於 sw.js 的位置
const PRECACHE_URLS = [
  './',
  './index.html',
  './offline_test.js',
  '../../assets/mediapipe/vision_bundle.mjs',
  '../../assets/mediapipe/wasm/vision_wasm_internal.js',
  '../../assets/mediapipe/wasm/vision_wasm_internal.wasm',
  '../../assets/mediapipe/hand_landmarker.task',
];

// 把訊息傳給所有開著的測試頁（包含還沒被這個 service worker 接管的頁面），
// 讓頁面能把安裝結果顯示在檢查表上
async function tellPages(message) {
  const pages = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const page of pages) page.postMessage(message);
}

self.addEventListener('install', event => {
  // waitUntil：告訴瀏覽器「這個 Promise 完成前，安裝還沒結束」。
  // 只要有一個檔案下載失敗，addAll 就會整批失敗，這個 service worker 就不會生效。
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_VERSION);
      // cache: 'reload'：一定要向伺服器拿最新的檔案，不要用瀏覽器一般的網頁快取（HTTP 快取）。
      // GitHub Pages 會叫瀏覽器把檔案留 10 分鐘，不加這個的話，改版後存進新快取的可能還是舊檔案。
      await cache.addAll(PRECACHE_URLS.map(url => new Request(url, { cache: 'reload' })));
      await tellPages({ type: 'install-ok', version: CACHE_VERSION });
      // 不用等舊版本的頁面全部關掉，直接進入 activate
      await self.skipWaiting();
    } catch (e) {
      await tellPages({ type: 'install-error', version: CACHE_VERSION, message: String(e && e.message || e) });
      throw e; // 繼續丟出錯誤，讓瀏覽器知道安裝失敗
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // 刪掉名稱不是目前版本的快取（也就是舊版本）
    const names = await caches.keys();
    await Promise.all(names.filter(n => n !== CACHE_VERSION).map(n => caches.delete(n)));
    // 立刻接管已經開著的頁面，不用等使用者重新整理
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  // 只處理同一個網站的 GET 請求，其他的交給瀏覽器照常處理
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    // ignoreSearch：網址後面的 ?xxx 不影響比對
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    return fetch(req); // 快取裡沒有才上網抓（離線時這裡會失敗）
  })());
});
