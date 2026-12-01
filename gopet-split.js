// GoPet – ghép file game bị chia nhỏ (GitHub Pages giới hạn 100 MB/file; file dữ liệu Unity ~150 MB).
// deploy-web.ps1 chia file lớn thành <tên>.part00, .part01… và khai báo window.GOPET_PARTS trước file này.
// Ghi đè window.fetch CHỈ cho đúng các file đã chia: trả về 1 Response dạng stream nối các phần lại (không nhân đôi RAM),
// có ETag/Last-Modified cố định để bộ nhớ đệm IndexedDB của Unity dùng lại ở lần vào sau (trả 304 khi Unity hỏi lại).
(function () {
  var parts = window.GOPET_PARTS || {};
  if (!window.fetch || !window.ReadableStream) return;
  var origFetch = window.fetch.bind(window);
  var basePath = new URL(".", location.href).pathname;

  function findKey(input) {
    var url = typeof input === "string" ? input : (input && input.url);
    if (!url) return null;
    try {
      var u = new URL(url, location.href);
      if (u.origin !== location.origin || u.pathname.indexOf(basePath) !== 0) return null;
      var rel = decodeURIComponent(u.pathname.substring(basePath.length));
      return Object.prototype.hasOwnProperty.call(parts, rel) ? rel : null;
    } catch (e) { return null; }
  }

  function header(init, name) {
    var h = init && init.headers;
    if (!h) return null;
    if (typeof h.get === "function") return h.get(name);
    for (var k in h) if (k.toLowerCase() === name.toLowerCase()) return h[k];
    return null;
  }

  window.fetch = function (input, init) {
    var key = findKey(input);
    if (!key) return origFetch(input, init);
    var info = parts[key];
    var meta = {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(info.size),
      "ETag": info.etag,
      "Last-Modified": info.lastModified
    };
    var method = ((init && init.method) || "GET").toUpperCase();
    if (method === "HEAD") return Promise.resolve(new Response(null, { status: 200, headers: meta }));
    // File có tên theo phiên bản (vd 1.0.9_b3.data.unityweb) → không đổi nội dung: khớp ETag/Last-Modified là còn mới.
    if (header(init, "If-None-Match") === info.etag || header(init, "If-Modified-Since") === info.lastModified)
      return Promise.resolve(new Response(null, { status: 304, headers: { "ETag": info.etag, "Last-Modified": info.lastModified } }));

    var index = 0, reader = null;
    var stream = new ReadableStream({
      pull: function (ctrl) {
        function step() {
          if (!reader) {
            if (index >= info.parts.length) { ctrl.close(); return; }
            var partUrl = new URL(info.parts[index++], location.origin + basePath).href;
            return origFetch(partUrl).then(function (r) {
              if (!r.ok) throw new Error("Tải " + partUrl + " lỗi HTTP " + r.status);
              reader = r.body.getReader();
              return step();
            });
          }
          return reader.read().then(function (res) {
            if (res.done) { reader = null; return step(); }
            ctrl.enqueue(res.value);
          });
        }
        return step();
      },
      cancel: function () { if (reader) reader.cancel(); }
    });
    return Promise.resolve(new Response(stream, { status: 200, headers: meta }));
  };
})();
