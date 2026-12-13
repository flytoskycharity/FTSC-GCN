/*! FTS Update – tự cập nhật ứng dụng web/PWA của Hệ thống từ thiện Fly To Sky (không cần gỡ, cài lại).
 * Cách dùng: <script src="/fts-update.js?v=1" defer></script> đặt TRƯỚC script chính của trang.
 * Tùy chọn trên thẻ script: data-check-url="/admin/" (trang dùng để so phiên bản; mặc định trang hiện tại),
 *   data-bottom="84" (khoảng cách đáy trên điện thoại, tránh thanh menu dưới), data-color="#0b5fae".
 * Phát hiện bản mới bằng 3 cách: (1) đường dẫn/phiên bản tệp JS-CSS trong HTML mới khác bản đang chạy,
 *   (2) nội dung tệp JS-CSS đổi (ETag), (3) service worker mới được cài.
 * Có bản mới: hiện thanh "Cập nhật"; tự cập nhật khi mở lại ứng dụng hoặc chuyển trang nếu không có dữ liệu đang nhập dở.
 * window.ftsUpdate.check(true) – kiểm tra thủ công; phần tử có [data-fts-check-update] khi bấm cũng kiểm tra. */
(function () {
  'use strict';
  if (window.ftsUpdate || !window.fetch || !window.DOMParser) return;
  var me = document.currentScript || document.querySelector('script[src*="fts-update.js"]');
  var opt = (me && me.dataset) || {};
  var CHECK_EVERY = 5 * 60 * 1000, MIN_GAP = 60 * 1000, ORIGIN = location.origin;
  var pending = false, dirty = false, lastCheck = 0, hiddenAt = 0, bar = null, etags = null, busy = false;

  // ---- Dấu vân tay phiên bản ----------------------------------------------------------------------------
  var HASHED = /[.-][A-Za-z0-9_]{6,}(?=\.(?:m?js|css)$)/;
  function assetEls(doc) {
    return Array.prototype.slice.call(doc.querySelectorAll('script[src],link[rel~="stylesheet"][href],link[rel="modulepreload"][href]'))
      .filter(function (el) { return !el.hasAttribute('data-fts-ignore') && !/fts-update\.js/.test(el.getAttribute('src') || ''); });
  }
  function assetMap(doc, base) {
    var map = {};
    assetEls(doc).forEach(function (el) {
      var raw = el.getAttribute('src') || el.getAttribute('href'); if (!raw) return;
      var u; try { u = new URL(raw, base); } catch (e) { return; }
      if (u.origin !== ORIGIN) return;
      map[u.pathname.replace(HASHED, '')] = u.pathname + u.search;
    });
    return map;
  }
  function metaVersion(doc) { var m = doc.querySelector('meta[name="app-version"]'); return m ? m.getAttribute('content') : ''; }
  var BASE_MAP = assetMap(document, location.href), BASE_VER = metaVersion(document);

  function differs(map, ver) {
    if (BASE_VER && ver) return BASE_VER !== ver;
    for (var k in map) if (Object.prototype.hasOwnProperty.call(BASE_MAP, k) && BASE_MAP[k] !== map[k]) return true;
    return false;
  }

  async function headTags() {
    var urls = Object.keys(BASE_MAP).slice(0, 6).map(function (k) { return BASE_MAP[k]; }), out = {};
    await Promise.all(urls.map(async function (u) {
      try { var r = await fetch(u, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' }); if (r.ok) out[u] = r.headers.get('etag') || r.headers.get('last-modified') || ''; } catch (e) { /* mất mạng */ }
    }));
    return out;
  }

  // ---- Kiểm tra --------------------------------------------------------------------------------------------
  async function check(manual) {
    if (busy) return pending; busy = true; lastCheck = Date.now();
    try {
      if (!pending) {
        var url = opt.checkUrl || location.pathname;
        var r = await fetch(url, { cache: 'no-store', credentials: 'same-origin', headers: { 'X-FTS-Update-Check': '1' } });
        var type = r.headers.get('content-type') || '';
        if (r.ok && !r.redirected && type.indexOf('text/html') > -1) {
          var doc = new DOMParser().parseFromString(await r.text(), 'text/html');
          if (differs(assetMap(doc, new URL(url, location.href).href), metaVersion(doc))) pending = true;
        }
      }
      if (!pending) {
        var now = await headTags();
        if (etags) {
          for (var u in now) if (etags[u] && now[u] && etags[u] !== now[u]) {
            var again = await headTags();   // máy chủ trả ETag ngẫu nhiên mỗi lần thì bỏ qua tệp đó, tránh báo nhầm
            if (again[u] === now[u]) { pending = true; break; }
            delete etags[u]; delete now[u];
          }
          if (!pending) for (var k in now) if (k in etags) etags[k] = now[k];
        } else etags = now;
      }
      if (!pending && navigator.serviceWorker) {
        var reg = await navigator.serviceWorker.getRegistration();
        if (reg) { await reg.update().catch(function () {}); if (reg.waiting && navigator.serviceWorker.controller) pending = true; }
      }
    } catch (e) { if (manual === true) toast('Không kiểm tra được, vui lòng thử lại khi có mạng.'); busy = false; return false; }
    busy = false;
    if (pending) { if (manual === true) return apply(); showBar(); }
    else if (manual === true) toast('Bạn đang dùng phiên bản mới nhất.');
    return pending;
  }

  async function apply(href) {
    hideBar(); toast('Đang cập nhật…');
    try {
      var reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      if (reg) await reg.update().catch(function () {});
    } catch (e) { /* bỏ qua */ }
    try { if (window.caches) { var ks = await caches.keys(); await Promise.all(ks.map(function (k) { return caches.delete(k); })); } } catch (e) { /* bỏ qua */ }
    if (href) location.assign(href); else location.reload();
  }

  // ---- Giao diện -------------------------------------------------------------------------------------------
  var color = opt.color || '#0b5fae';
  var FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  // Gán kiểu bằng CSSOM (không chèn thẻ <style>) để chạy được cả với chính sách bảo mật CSP chặt.
  function place(el) {
    var mobile = window.matchMedia && matchMedia('(max-width:720px)').matches;
    var off = mobile ? (parseInt(opt.bottom, 10) || 84) : 20;
    el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(' + off + 'px + env(safe-area-inset-bottom,0px));z-index:2147483000;box-sizing:border-box;max-width:calc(100vw - 24px);font:500 14px/1.35 ' + FONT;
  }
  function btn(label, primary) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.style.cssText = 'border:0;border-radius:10px;cursor:pointer;white-space:nowrap;font:700 14px ' + FONT + ';' + (primary ? 'padding:9px 14px;background:' + color + ';color:#fff' : 'padding:6px 8px;background:transparent;color:#5b6475;font-size:18px;line-height:1');
    return b;
  }
  function showBar() {
    if (bar || !document.body) return;
    bar = document.createElement('div'); bar.setAttribute('role', 'status'); bar.className = 'fts-upd'; place(bar);
    bar.style.display = 'flex'; bar.style.alignItems = 'center'; bar.style.gap = '10px'; bar.style.width = 'min(520px, calc(100vw - 24px))';
    bar.style.padding = '10px 10px 10px 14px'; bar.style.background = '#fff'; bar.style.color = '#1d2433'; bar.style.border = '1px solid #d9e2ef';
    bar.style.borderRadius = '14px'; bar.style.boxShadow = '0 10px 30px rgba(15,30,60,.18)';
    var tx = document.createElement('span'); tx.style.flex = '1'; tx.style.minWidth = '0';
    var t1 = document.createElement('b'); t1.textContent = 'Đã có phiên bản mới'; t1.style.display = 'block';
    var t2 = document.createElement('small'); t2.textContent = 'Tự cập nhật khi chuyển trang. Đang nhập dở thì lưu trước.'; t2.style.color = '#5b6475'; t2.style.fontSize = '12.5px';
    tx.appendChild(t1); tx.appendChild(t2);
    var go = btn('Cập nhật', true), x = btn('×', false); x.setAttribute('aria-label', 'Để sau');
    go.onclick = function () { apply(); }; x.onclick = hideBar;
    bar.appendChild(tx); bar.appendChild(go); bar.appendChild(x);
    document.body.appendChild(bar);
  }
  function hideBar() { if (bar) { bar.remove(); bar = null; } }
  function toast(msg) {
    if (!document.body) return;
    var t = document.createElement('div'); t.className = 'fts-upd-toast'; place(t); t.textContent = msg;
    t.style.background = '#1d2433'; t.style.color = '#fff'; t.style.padding = '10px 16px'; t.style.borderRadius = '12px'; t.style.zIndex = '2147483001';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600);
  }

  // ---- Tự áp dụng khi an toàn ------------------------------------------------------------------------------
  document.addEventListener('input', function (e) { var t = e.target; if (t && (t.matches('input,textarea,select') || t.isContentEditable) && !t.matches('[type=search],[data-fts-ignore]')) dirty = true; }, true);
  document.addEventListener('submit', function () { dirty = false; }, true);
  ['pushState'].forEach(function (fn) {
    var orig = history[fn];
    history[fn] = function (st, title, url) {
      if (pending && url != null) { var to = new URL(url, location.href); if (to.origin === ORIGIN && to.pathname !== location.pathname) { apply(to.href); return; } }
      return orig.apply(this, arguments);
    };
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    var away = hiddenAt ? Date.now() - hiddenAt : 0;
    if (pending && !dirty && away > 30000) return apply();
    if (Date.now() - lastCheck > MIN_GAP) check().then(function (p) { if (p && !dirty && away > 30000) apply(); });
  });
  addEventListener('online', function () { check(); });
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-fts-check-update]'); if (b) { e.preventDefault(); check(true); } });
  if (navigator.serviceWorker) {
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) return;
      reg.addEventListener('updatefound', function () {
        var w = reg.installing; if (!w) return;
        w.addEventListener('statechange', function () { if ((w.state === 'installed' || w.state === 'activated') && navigator.serviceWorker.controller) { pending = true; showBar(); } });
      });
    }).catch(function () {});
  }
  setInterval(function () { if (document.visibilityState === 'visible') check(); }, CHECK_EVERY);
  setTimeout(check, 4000);
  window.ftsUpdate = { check: check, apply: apply, get pending() { return pending; } };
})();
