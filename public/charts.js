/* Pie charts for TattooLab finance.
   The finance code writes <div class="tl-pie-host" data-slices="[...]"> where
   data-slices is JSON: [{name, value}]. This file only draws it, so the
   finance logic stays in one place. Removing the <script src="charts.js">
   tag turns every pie off without touching the finance code. */
(function () {
  var COLORS = ['#6f8f3a', '#d5ee80', '#46652e', '#b4cf6a', '#9b742c', '#c9a24a', '#8a9a7b', '#5e6e49', '#e0b84f', '#7a826f'];
  var C = 2 * Math.PI * 50;

  function ensureStyle(doc) {
    if (doc.getElementById('tl-pie-style')) return;
    var s = doc.createElement('style');
    s.id = 'tl-pie-style';
    s.textContent = '.tl-pie{display:flex;gap:18px;align-items:center;flex-wrap:wrap;margin:10px 0 4px}' +
      '.tl-pie svg{width:150px;height:150px;flex-shrink:0}' +
      '.tl-pie ul{list-style:none;margin:0;padding:0;font-size:12px;flex:1;min-width:160px}' +
      '.tl-pie li{display:flex;align-items:center;gap:8px;padding:4px 0}' +
      '.tl-pie i{width:11px;height:11px;border-radius:3px;display:inline-block;flex-shrink:0}' +
      '.tl-pie-note{font-size:11px;color:#7a826f;margin:0}';
    doc.head.appendChild(s);
  }

  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function draw(host) {
    var slices;
    try { slices = JSON.parse(host.getAttribute('data-slices') || '[]'); } catch (e) { return; }
    slices = slices.filter(function (d) { return d && d.value > 0; });
    var total = slices.reduce(function (n, d) { return n + d.value; }, 0);
    if (!total) {
      host.innerHTML = '<p class="tl-pie-note">Sin egresos registrados este mes.</p>';
      return;
    }
    var offset = 0;
    var paths = slices.map(function (d, i) {
      var len = (d.value / total) * C;
      var out = '<circle r="50" cx="75" cy="75" fill="none" stroke="' + COLORS[i % COLORS.length] + '" stroke-width="36"' +
        ' stroke-dasharray="' + len + ' ' + (C - len) + '" stroke-dashoffset="' + (-offset) + '"' +
        ' transform="rotate(-90 75 75)"><title>' + esc(d.name) + '</title></circle>';
      offset += len;
      return out;
    }).join('');
    var legend = slices.map(function (d, i) {
      var pct = Math.round((d.value / total) * 1000) / 10;
      return '<li><i style="background:' + COLORS[i % COLORS.length] + '"></i>' + esc(d.name) + ' · ' + pct + '%</li>';
    }).join('');
    host.innerHTML = '<div class="tl-pie"><svg viewBox="0 0 150 150" role="img" aria-label="Gráfico circular">' +
      paths + '</svg><ul>' + legend + '</ul></div>';
  }

  function drawAll(doc) {
    try {
      ensureStyle(doc);
      doc.querySelectorAll('.tl-pie-host[data-slices]').forEach(function (host) {
        var data = host.getAttribute('data-slices');
        if (host.getAttribute('data-drawn') === data) return;
        draw(host);
        host.setAttribute('data-drawn', data);
      });
    } catch (e) { /* never break the page */ }
  }

  function injectInto(frame) {
    try {
      var d = frame.contentDocument;
      if (!d || !d.body || d.getElementById('tl-pie-loader')) return;
      var s = d.createElement('script');
      s.id = 'tl-pie-loader';
      s.src = '/charts.js';
      d.body.appendChild(s);
    } catch (e) { /* cross-origin or not ready */ }
  }

  function hookFrames() {
    document.querySelectorAll('iframe').forEach(function (f) {
      if (!f.dataset.tlHooked) {
        f.dataset.tlHooked = '1';
        f.addEventListener('load', function () { injectInto(f); });
      }
      injectInto(f);
    });
  }

  function scan() {
    hookFrames();
    drawAll(document);
  }

  var main = document.getElementById('main');
  if (main) {
    new MutationObserver(function () { drawAll(document); })
      .observe(main, { childList: true, subtree: true });
  }
  scan();
})();
