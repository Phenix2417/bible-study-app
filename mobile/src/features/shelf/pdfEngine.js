// The PDF reader's page view, as the web app's previewPdf (public/app.js): a PDF's pages side by side like a book, one
// page to a screen; swipe, or tap near a side, to turn the page; double-tap (or Enlarge) to read the page enlarged, a
// part at a time; trim its blank edges; page numbers as printed (the PDF's page labels, or the number printed in the
// margin). Words on a page (from PDF.js's text) can be selected with a long press (handles to drag), highlighted and
// noted; highlights, notes' pencils and friends' notes (underlined, with their initial) are drawn over the words.
//
// Plain JavaScript that runs in a page: in the browser it's imported by PdfView.web.tsx; on phones the same code is put
// into the WebView's page (pdfEngineSource.ts is made from this file by scripts/gen-pdf-engine.mjs — run
// `npm run gen:pdf` after changing it). It talks to the app only through post(message) and the controls it returns.
//
// Messages posted: ready {pages, first, last} · page {n, pages, label, last} · select {n, a, b, quote, tokens, label}
// · unselect · note {id} (a tap on your highlight or its pencil) · friend {id} · chrome {show: true|false|null}
// · toast {text} · flow {n, v} · trim {on}.
export function createPdfEngine({ root, lib, doc, start = 1, post, opts = {} }) {
  const cleanups = [];
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== '') el.append(k);
    return el;
  };
  const ICONS = {
    pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    flowDown: '<path d="M6 4v16"/><path d="m3 17 3 3 3-3"/><path d="M18 4v16"/><path d="m15 17 3 3 3-3"/>',
    flowAcross: '<path d="M4 6h16"/><path d="m17 3 3 3-3 3"/><path d="M4 18h16"/><path d="m17 15 3 3-3 3"/>',
    enlarge: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
    shrink: '<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>',
  };
  const svg = (paths) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'line-icon'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = paths;
    return s;
  };
  const tr = opts.tr || ((s) => s);
  const toast = (text) => post({ type: 'toast', text });
  const firstChar = (s) => (Array.from(s || '')[0] || '?').toUpperCase();
  // Every tap that turns a page or moves to another part is in the same narrow strip along the edges (12% of the
  // width, at least 42px), as in the app's other readers.
  const edgeStrip = (r) => Math.max(42, r.width * 0.12);
  const sideOfTap = (el, x) => { const r = el.getBoundingClientRect(), zone = edgeStrip(r); return x < r.left + zone ? -1 : x > r.right - zone ? 1 : 0; };
  const endOfTap = (el, y) => { const r = el.getBoundingClientRect(), zone = edgeStrip(r); return y < r.top + zone ? -1 : y > r.bottom - zone ? 1 : 0; };
  // The app's bars over the page: shown (true), hidden (false) or switched (null); the floating buttons go with them.
  let chromeHidden = false;
  const viewBars = (show = null) => {
    const hide = show === null ? !chromeHidden : !show;
    if (hide === chromeHidden) return;
    chromeHidden = hide; root.classList.toggle('chrome-hidden', hide);
    post({ type: 'chrome', show: !hide });
  };

  const pages = h('div', { class: 'fp-pdf book' });
  // Page numbers as printed: the PDF's own page labels if it has them; else the number printed in the page's top or
  // bottom margin, found as pages are shown, and carried on to the pages around it (front matter shows its place).
  let labels = null;
  const printed = new Map();
  let offset = null;
  const printedOf = (n) => labels?.[n - 1] || (printed.get(n) != null ? String(printed.get(n)) : offset == null ? String(n) : n + offset > 0 ? String(n + offset) : null);
  const labelOf = (n) => printedOf(n) ?? String(n);
  const findPrinted = async (n) => {
    if (labels || printed.has(n)) return;
    printed.set(n, null);
    try {
      const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent();
      for (const it of tc.items) {
        const t = (it.str || '').trim();
        if (!/^\d{1,4}$/.test(t)) continue;
        const y = lib.Util.transform(vp.transform, it.transform)[5] / vp.height;
        if ((y < 0.1 || y > 0.9) && Math.abs(Number(t) - n) <= 100) { printed.set(n, Number(t)); offset = Number(t) - n; break; }
      }
    } catch { /* not readable: carried on from others */ }
    if (n === at) tellPage();
  };
  const firstLabel = () => { let first = 1; while (first < doc.numPages && printedOf(first) == null) first++; return labelOf(first); };
  const tellPage = () => post({ type: 'page', n: at, pages: doc.numPages, label: printedOf(at), last: labelOf(doc.numPages), first: firstLabel() });
  // A page by its printed number (or, failing that, its place in the file).
  const indexOfLabel = (text) => {
    const t = String(text).trim();
    if (labels) { const i = labels.indexOf(t); if (i >= 0) return i + 1; }
    const v = parseInt(t, 10);
    if (!(v >= 1)) return 0;
    return offset != null && !labels ? v - offset : v;
  };

  const sizeBtn = h('button', { class: 'fp-size-btn', type: 'button' });
  const flowBtn = h('button', { class: 'fp-size-btn fp-flow-btn', type: 'button' });
  const nextHint = h('div', { class: 'fp-next-hint', hidden: true, 'aria-hidden': 'true' });
  const zoomBadge = h('div', { class: 'fp-zoom-badge', role: 'status', hidden: true });
  let zoomBadgeTimer = null;
  const flashZoom = () => {
    zoomBadge.textContent = `${zoom > 1 ? (enlargeBy === 'wider' ? WIDER : 2) : 1}×`;
    zoomBadge.hidden = false;
    clearTimeout(zoomBadgeTimer); zoomBadgeTimer = setTimeout(() => { zoomBadge.hidden = true; }, 2500);
  };
  root.classList.add('fp-root');
  root.replaceChildren(pages, sizeBtn, flowBtn, nextHint, zoomBadge);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const sheets = [];
  let zoom = 1, at = Math.max(1, Math.min(start, doc.numPages));
  let trim = !!opts.trim;
  const cropOf = (sheet) => (trim && sheet.dataset.crop ? JSON.parse(sheet.dataset.crop) : [0, 0, 1, 1]); // left, top, right, bottom (0–1)
  const ratioOf = (sheet) => { const [l, t, r, b] = cropOf(sheet); return Number(sheet.dataset.ratio) * (r - l) / (b - t); };
  const placeCrop = (sheet) => {
    const [l, t, r, b] = cropOf(sheet), c = sheet.firstChild.querySelector('.fp-base');
    if (c) Object.assign(c.style, { width: `${100 / (r - l)}%`, height: `${100 / (b - t)}%`, left: `${(-l / (r - l)) * 100}%`, top: `${(-t / (b - t)) * 100}%` });
  };
  const findCrop = (canvas) => {
    const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const k = (y * W + x) * 4;
      if (d[k] < 235 || d[k + 1] < 235 || d[k + 2] < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return [0, 0, 1, 1];
    const pad = 0.012, c = [Math.max(0, x0 / W - pad), Math.max(0, y0 / H - pad), Math.min(1, x1 / W + pad), Math.min(1, y1 / H + pad)];
    return c[2] - c[0] > 0.97 && c[3] - c[1] > 0.97 ? [0, 0, 1, 1] : c;
  };
  // A page's zoom: the page being read has `zoom`; the pages either side of it are made ready enlarged too while
  // reading enlarged (dataset.pre: see readyNeighbours), so turning to one shows it as it will be read, with no jump.
  const zoomOf = (sheet) => (Number(sheet.dataset.n) === at ? zoom : Number(sheet.dataset.pre) || 1);
  const fit = (sheet) => {
    const pg = sheet.firstChild, ratio = ratioOf(sheet);
    const w = sheet.clientWidth - 16, hgt = sheet.clientHeight - 16;
    const fw = Math.min(w, hgt * ratio), z = zoomOf(sheet);
    pg.style.width = `${Math.round(fw * z)}px`; pg.style.height = `${Math.round((fw / ratio) * z)}px`;
  };
  const fitAll = () => sheets.forEach(fit);
  const drawn = new Map();
  let showingText = false;
  const outlineText = async (sheet) => {
    const pg = sheet.firstChild;
    pg.querySelectorAll('.pdf-word-box').forEach((el) => el.remove());
    if (!showingText) return;
    for (const wd of await wordsOf(Number(sheet.dataset.n))) pg.append(h('div', { class: 'pdf-word-box', style: boxStyle(sheet, wd) }));
  };
  const draw = async (sheet) => {
    const n = Number(sheet.dataset.n), pg = sheet.firstChild;
    const p = await doc.getPage(n), vp1 = p.getViewport({ scale: 1 });
    if (Math.abs(vp1.width / vp1.height - Number(sheet.dataset.ratio)) > 0.01) { sheet.dataset.ratio = String(vp1.width / vp1.height); fit(sheet); }
    const [cl, , cr] = cropOf(sheet);
    const want = Math.min(2400, Math.round((pg.clientWidth / (cr - cl) / zoomOf(sheet)) * dpr));
    if (drawn.get(n) >= want * 0.9) return; drawn.set(n, want);
    const vp = p.getViewport({ scale: want / vp1.width });
    const canvas = h('canvas', { class: 'fp-base', width: Math.floor(vp.width), height: Math.floor(vp.height) });
    await p.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    pg.querySelector('.fp-base')?.remove();
    pg.prepend(canvas);
    if (!sheet.dataset.crop) { sheet.dataset.crop = JSON.stringify(findCrop(canvas)); if (trim) fit(sheet); }
    paintMarks(sheet).catch(() => {});
    if (showingText) outlineText(sheet).catch(() => {});
    placeCrop(sheet);
  };
  let io = null;
  // Zoomed in: the part of the page on screen, drawn again sharp at the zoom (a whole page that big would blur).
  const tasks = new Map(); // sheet -> its drawing under way
  const dropDetail = (sheet) => { tasks.get(sheet)?.cancel?.(); tasks.delete(sheet); sheet?.firstChild?.querySelectorAll('.fp-detail').forEach((c) => c.remove()); };
  const sharpen = (sheet = sheets[at - 1]) => sharpenSheet(sheet);
  const sharpenSheet = async (sheet) => {
    const pg = sheet?.firstChild;
    if (!pg) return;
    tasks.get(sheet)?.cancel?.(); tasks.delete(sheet);
    if (zoomOf(sheet) <= 1) { dropDetail(sheet); return; }
    const pr = pg.getBoundingClientRect(), vr = sheet.getBoundingClientRect();
    const x0 = Math.max(0, vr.left - pr.left), y0 = Math.max(0, vr.top - pr.top);
    const x1 = Math.min(pr.width, vr.right - pr.left), y1 = Math.min(pr.height, vr.bottom - pr.top);
    if (x1 <= x0 || y1 <= y0) return;
    const p = await doc.getPage(Number(sheet.dataset.n)), vp1 = p.getViewport({ scale: 1 });
    const [cl, ct, cr, cb] = cropOf(sheet), fullW = pr.width / (cr - cl), fullH = pr.height / (cb - ct);
    const vp = p.getViewport({ scale: (fullW * dpr) / vp1.width, offsetX: -(x0 + cl * fullW) * dpr, offsetY: -(y0 + ct * fullH) * dpr });
    const c = h('canvas', { class: 'fp-detail', width: Math.ceil((x1 - x0) * dpr), height: Math.ceil((y1 - y0) * dpr), style: `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px` });
    const task = p.render({ canvasContext: c.getContext('2d'), viewport: vp });
    tasks.set(sheet, task);
    try { await task.promise; } catch { return; }
    if (tasks.get(sheet) !== task) return;
    tasks.delete(sheet);
    // (The new sharp part goes on before the old one comes off: never a blurred moment in between.)
    const old = [...pg.querySelectorAll('.fp-detail')];
    pg.append(c);
    old.forEach((x) => x.remove());
  };

  // Enlarged: the page about twice the screen's width (a little less, so its parts overlap by a strip), read a part at
  // a time; or 2.5 times.
  let enlarged = false, arriveAt = 'start';
  const ENLARGE = 1.82, OVERLAP = 0.15, WIDER = 2.5;
  let enlargeBy = 'double';
  let choosing = false, choosingTimer = null;
  const sizeNext = () => (zoom <= 1 ? 'double' : choosing && enlargeBy !== 'wider' ? 'wider' : 'shrink');
  // Reading order: across (left to right, then down), unless chosen otherwise for a page with its button.
  const flows = { ...(opts.flows || {}) };
  const downOf = (sheet) => flows[sheet?.dataset.n] === 'down';
  const enlargeTimes = () => (enlargeBy === 'wider' ? WIDER : ENLARGE);
  const enlargeZoom = (sheet) => { const ratio = ratioOf(sheet), fw = Math.min(sheet.clientWidth - 16, (sheet.clientHeight - 16) * ratio); return (enlargeTimes() * sheet.clientWidth) / fw; };
  const markSeen = (sheet, from, to) => {
    const pg = sheet.firstChild, w = sheet.clientWidth, hgt = sheet.clientHeight;
    const x0 = Math.max(from[0], to[0]), x1 = Math.min(from[0], to[0]) + w, y0 = Math.max(from[1], to[1]), y1 = Math.min(from[1], to[1]) + hgt;
    if (x1 <= x0 || y1 <= y0) return;
    const pad = parseFloat(getComputedStyle(sheet).paddingLeft) || 0;
    const m = h('div', { class: 'fp-seen', style: `left:${x0 - pad}px;top:${y0 - pad}px;width:${x1 - x0}px;height:${y1 - y0}px` });
    pg.querySelector('.fp-seen')?.remove();
    pg.append(m);
    setTimeout(() => m.classList.add('fade'), 900);
    setTimeout(() => m.remove(), 1900);
  };
  const showSize = () => {
    setTimeout(() => updateHint(), 60);
    const next = sizeNext();
    const now = zoom > 1 ? (enlargeBy === 'wider' ? WIDER : 2) : null;
    sizeBtn.replaceChildren(svg(next === 'shrink' ? ICONS.shrink : ICONS.enlarge), next === 'shrink' ? h('span', { class: 'fp-size-n', 'aria-hidden': 'true' }, String(now)) : '');
    const label = next === 'shrink' ? `${tr('Shrink')} (${now}×)` : `${tr('Enlarge')} ${next === 'wider' ? WIDER : 2}×`;
    sizeBtn.setAttribute('aria-label', label); sizeBtn.title = label;
    const down = downOf(sheets[at - 1]);
    flowBtn.replaceChildren(svg(down ? ICONS.flowDown : ICONS.flowAcross));
    const fl = tr(down ? 'Reading order: down the columns' : 'Reading order: across');
    flowBtn.setAttribute('aria-label', fl); flowBtn.title = fl;
  };
  const enlargeHere = (where = 'start') => {
    const sheet = sheets[at - 1];
    if (!sheet) return;
    const keep = Array.isArray(where) || (where === 'same' && sheet.classList.contains('zoomed'));
    let fx = (sheet.scrollLeft + sheet.clientWidth / 2) / sheet.scrollWidth, fy = (sheet.scrollTop + sheet.clientHeight / 2) / sheet.scrollHeight;
    zoom = enlargeZoom(sheet); delete sheet.dataset.pre; fit(sheet); sheet.classList.add('zoomed');
    dropDetail(sheet);
    requestAnimationFrame(() => {
      const { parts } = partsOf(sheet);
      let p = where === 'end' ? parts[parts.length - 1] : parts[0];
      if (keep) {
        if (Array.isArray(where)) {
          const pr = sheet.firstChild.getBoundingClientRect(), sr = sheet.getBoundingClientRect();
          const left = pr.left - sr.left - sheet.clientLeft + sheet.scrollLeft, top = pr.top - sr.top - sheet.clientTop + sheet.scrollTop;
          fx = (left + where[0] * pr.width) / sheet.scrollWidth; fy = (top + where[1] * pr.height) / sheet.scrollHeight;
        }
        const tx = fx * sheet.scrollWidth - sheet.clientWidth / 2, ty = fy * sheet.scrollHeight - sheet.clientHeight / 2;
        p = parts.reduce((b, q) => (Math.hypot(q[0] - tx, q[1] - ty) < Math.hypot(b[0] - tx, b[1] - ty) ? q : b), parts[0]);
      }
      sheet.scrollLeft = p[0]; sheet.scrollTop = p[1];
      showSize(); sharpen(); draw(sheet).catch(() => {});
      readyNeighbours();
    });
  };
  // While reading enlarged: the next page made ready at its first part, the one before at its last, both enlarged and
  // drawn sharp, so a turn slides in exactly what's read next. Any other page goes back to its normal size.
  const unready = (sheet) => {
    if (!sheet.dataset.pre) return;
    delete sheet.dataset.pre; sheet.classList.remove('zoomed'); fit(sheet); sheet.scrollLeft = sheet.scrollTop = 0; dropDetail(sheet);
  };
  const readyNeighbours = () => {
    sheets.forEach((sh, i) => { if (i !== at - 1 && (zoom <= 1 || Math.abs(i - (at - 1)) > 1)) unready(sh); });
    if (zoom <= 1) return;
    for (const d of [1, -1]) {
      const sheet = sheets[at - 1 + d];
      if (!sheet) continue;
      const z = enlargeZoom(sheet);
      if (Math.abs(Number(sheet.dataset.pre || 0) - z) > 0.001) { sheet.dataset.pre = String(z); sheet.classList.add('zoomed'); fit(sheet); }
      requestAnimationFrame(() => {
        if (!sheet.dataset.pre) return;
        const { parts } = partsOf(sheet), p = d > 0 ? parts[0] : parts[parts.length - 1];
        sheet.scrollLeft = p[0]; sheet.scrollTop = p[1];
        draw(sheet).catch(() => {}).then(() => sharpenSheet(sheet));
      });
    }
  };
  const shrinkHere = () => { const sheet = sheets[at - 1]; zoom = 1; enlarged = false; sheet?.classList.remove('zoomed'); if (sheet) { fit(sheet); sheet.scrollLeft = sheet.scrollTop = 0; dropDetail(sheet); } readyNeighbours(); showSize(); };
  sizeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = sizeNext();
    clearTimeout(choosingTimer); choosing = false;
    if (next === 'shrink') { shrinkHere(); flashZoom(); return; }
    enlargeBy = next; enlarged = true;
    if (next === 'double') { choosing = true; choosingTimer = setTimeout(() => { choosing = false; showSize(); }, 2500); }
    enlargeHere('same'); flashZoom();
  });
  flowBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const sheet = sheets[at - 1];
    if (!sheet) return;
    const v = downOf(sheet) ? 'across' : 'down';
    flows[sheet.dataset.n] = v; post({ type: 'flow', n: Number(sheet.dataset.n), v });
    toast(v === 'down' ? 'Reading order: down the columns' : 'Reading order: across');
    showSize();
  });
  for (const b of [sizeBtn, flowBtn]) { b.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true }); b.addEventListener('touchend', (e) => e.stopPropagation()); }
  const pageAt = () => Math.max(1, Math.min(doc.numPages, Math.round(Math.abs(pages.scrollLeft) / pages.clientWidth) + 1));
  // (A tap while the last turn is still sliding goes on from the page that one is going to, so no tap is lost.)
  let goal = null, goalTimer = null;
  const show = () => {
    const n = pageAt();
    goal = null; // (the sliding has ended)
    if (n === at) return;
    // (The page left stays enlarged, where it was left — ready to turn back to; the one arrived at may be ready already.)
    if (zoom > 1) { const prev = sheets[at - 1]; if (prev) prev.dataset.pre = String(zoom); }
    const next = sheets[n - 1], ready = enlarged && Number(next?.dataset.pre) > 1;
    zoom = 1;
    at = n; tellPage(); findPrinted(n);
    viewBars(false);
    if (ready) { zoom = Number(next.dataset.pre); delete next.dataset.pre; showSize(); sharpen(); readyNeighbours(); }
    else if (enlarged) enlargeHere(arriveAt);
    else { readyNeighbours(); showSize(); }
    arriveAt = 'start';
  };
  const partsOf = (sheet) => {
    const maxX = Math.max(0, sheet.scrollWidth - sheet.clientWidth), maxY = Math.max(0, sheet.scrollHeight - sheet.clientHeight);
    const band = Math.max(1, sheet.clientHeight * (1 - OVERLAP));
    const cols = downOf(sheet);
    const k = maxX > 4 ? Math.max(2, Math.ceil(enlargeTimes() - 0.01)) : 1;
    const xs = [];
    for (let i = 0; i < k; i++) { const x = k === 1 ? 0 : Math.round((maxX * i) / (k - 1)); if (!xs.length || x - xs[xs.length - 1] > 4) xs.push(x); }
    const nb = maxY > 4 ? Math.ceil(maxY / band - 0.01) : 0, ys = [];
    for (let i = 0; i <= nb; i++) ys.push(nb ? Math.round((maxY * i) / nb) : 0);
    const parts = cols ? xs.flatMap((x) => ys.map((y) => [x, y])) : ys.flatMap((y) => xs.map((x) => [x, y]));
    return { xs, ys, parts };
  };
  const nearest = (list, v) => list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0);
  const partTo = (sheet, dir) => {
    const { xs, ys, parts } = partsOf(sheet), down = downOf(sheet);
    const key = (p) => (down ? p : [p[1], p[0]]);
    const firsts = down ? xs : ys;
    const gap = firsts.length > 1 ? Math.min(...firsts.slice(1).map((v, i) => v - firsts[i])) : Infinity;
    const cur = key([sheet.scrollLeft, sheet.scrollTop]);
    const cmp = (k) => (Math.abs(k[0] - cur[0]) > Math.min(gap * 0.5, 1e9) ? k[0] - cur[0] : Math.abs(k[1] - cur[1]) > 4 ? k[1] - cur[1] : 0);
    let to = -1;
    if (dir > 0) { to = parts.findIndex((p) => cmp(key(p)) > 0); if (to < 0) to = parts.length; } else parts.forEach((p, j) => { if (cmp(key(p)) < 0) to = j; });
    return { parts, to, point: parts[to] || null };
  };
  const hideBarsToMove = () => viewBars(false);
  const step = (dir) => {
    hideBarsToMove();
    const sheet = sheets[at - 1];
    const { parts, to, point } = partTo(sheet, dir);
    if (to < 0 || to >= parts.length) { arriveAt = dir > 0 ? 'start' : 'end'; turn(dir); return; }
    markSeen(sheet, [sheet.scrollLeft, sheet.scrollTop], point);
    sheet.scrollTo({ left: point[0], top: point[1], behavior: 'smooth' });
  };
  const updateHint = () => {
    const sheet = sheets[at - 1];
    if (!sheet || zoom <= 1) { nextHint.hidden = true; return; }
    const x = sheet.scrollLeft, y = sheet.scrollTop;
    const { point: next } = partTo(sheet, 1);
    const angle = next ? (Math.atan2(next[1] - y, next[0] - x) * 180) / Math.PI : 0;
    nextHint.dataset.edge = 'right';
    if (!nextHint.firstChild) nextHint.append(svg(ICONS.chevronRight));
    nextHint.firstChild.style.transform = `rotate(${Math.round(angle)}deg)`;
    nextHint.hidden = !next && at >= doc.numPages;
  };

  /* ----- Words on a PDF page: select, highlight and note them, as in an EPUB ----- */
  // A page's words, in reading order, each with its box as shares (0–1) of the whole page. (A word's place in this
  // list is what a note on a PDF keeps: start.verse … end.verse.)
  const pageWords = new Map();
  const measureCtx = document.createElement('canvas').getContext('2d');
  const wordsOf = async (n) => {
    if (pageWords.has(n)) return pageWords.get(n);
    const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent();
    const out = [];
    for (const it of tc.items) {
      const str = it.str || '';
      if (!str.trim()) continue;
      const m = lib.Util.transform(vp.transform, it.transform), size = Math.max(Math.hypot(m[2], m[3]), (it.height || 0) * vp.scale) || 10;
      if (Math.abs(m[1]) > Math.abs(m[0])) continue; // (turned text)
      const re = /[\p{L}\p{M}\p{N}]/u.test(str) ? /[぀-ヿ㐀-鿿豈-﫿]|[\p{L}\p{M}\p{N}'’-]+/gu : /\S+/gu;
      measureCtx.font = `100px ${tc.styles[it.fontName]?.fontFamily || 'serif'}`;
      const total = measureCtx.measureText(str).width || str.length;
      const w = it.width > 0 ? it.width : (total * size) / 100;
      const along = (i) => (w * (measureCtx.measureText(str.slice(0, i)).width || i)) / total;
      let mm;
      while ((mm = re.exec(str))) {
        const x0 = along(mm.index), x1 = along(mm.index + mm[0].length);
        out.push({ text: mm[0], x: (m[4] + x0) / vp.width, y: (m[5] - size * 0.95) / vp.height, w: (x1 - x0) / vp.width, h: (size * 1.2) / vp.height });
      }
    }
    pageWords.set(n, out);
    return out;
  };
  // Words a…b as one box per line (the spaces between them filled in), for highlights and the selection.
  const lineBoxes = (words, a, b) => {
    const out = [];
    for (let i = a; i <= b && i < words.length; i++) {
      const wd = words[i], last = out[out.length - 1];
      if (last && Math.abs(last.y - wd.y) < wd.h * 0.5 && wd.x >= last.x && wd.x - (last.x + last.w) < wd.h * 1.5) last.w = Math.max(last.w, wd.x + wd.w - last.x);
      else out.push({ ...wd });
    }
    return out;
  };
  const unoverlap = (boxes) => {
    const bs = [...boxes].sort((p, q) => p.y - q.y);
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], b = bs[j];
      if (b.y - a.y < Math.min(a.h, b.h) * 0.5) continue;
      if (b.y >= a.y + a.h) continue;
      if (b.x >= a.x + a.w || a.x >= b.x + b.w) continue;
      const mid = (a.y + a.h + b.y) / 2;
      b.h -= mid - b.y; b.y = mid; a.h = mid - a.y;
    }
    return boxes;
  };
  const cjkChar = /[぀-ヿ㐀-鿿豈-﫿]/;
  const quoteOf = (words, a, b) => words.slice(a, b + 1).reduce((t, wd, i) => (i && !(cjkChar.test(wd.text) && cjkChar.test(t.slice(-1))) ? `${t} ${wd.text}` : t + wd.text), '');
  const boxStyle = (sheet, wd) => {
    const [cl, ct, cr, cb] = cropOf(sheet);
    return `left:${((wd.x - cl) / (cr - cl)) * 100}%;top:${((wd.y - ct) / (cb - ct)) * 100}%;width:${(wd.w / (cr - cl)) * 100}%;height:${(wd.h / (cb - ct)) * 100}%`;
  };
  const wordIndexAt = async (cx, cy, near = false) => {
    const sheet = sheets[at - 1], pg = sheet?.firstChild;
    if (!pg) return -1;
    const words = await wordsOf(at), pr = pg.getBoundingClientRect(), [cl, ct, cr, cb] = cropOf(sheet);
    const fx = cl + ((cx - pr.left) / pr.width) * (cr - cl), fy = ct + ((cy - pr.top) / pr.height) * (cb - ct);
    const pxX = pr.width / (cr - cl), pxY = pr.height / (cb - ct);
    let best = -1, bestD = Infinity;
    words.forEach((wd, i) => {
      const dx = fx < wd.x ? wd.x - fx : fx > wd.x + wd.w ? fx - wd.x - wd.w : 0, dy = fy < wd.y ? wd.y - fy : fy > wd.y + wd.h ? fy - wd.y - wd.h : 0;
      const d = Math.hypot(dx * pxX, dy * pxY * 1.5);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best >= 0 && (near || bestD < 24) ? best : -1;
  };
  // Highlights and notes saved on this page, and friends' (given by the app: setNotes).
  let myNotes = [], friendNotes = [];
  const notesHere = (n) => myNotes.filter((x) => x.chapter === n - 1);
  const friendsHere = (n) => friendNotes.filter((x) => x.chapter === n - 1);
  const paintMarks = async (sheet) => {
    const n = Number(sheet.dataset.n), pg = sheet.firstChild;
    const turnNo = (sheet.markTurn = (sheet.markTurn || 0) + 1);
    const notes = notesHere(n), friends = friendsHere(n);
    const words = notes.length || friends.length ? await wordsOf(n) : [];
    if (turnNo !== sheet.markTurn) return;
    pg.querySelectorAll('.pdf-mark, .pdf-note-mark, .pdf-friend, .pdf-friend-mark').forEach((el) => el.remove());
    const owner = new Map();
    for (const note of [...notes].sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0))) {
      for (let i = note.start.verse; i <= note.end.verse && i < words.length; i++) owner.set(i, note);
    }
    const idx = [...owner.keys()].sort((x, y) => x - y), boxes = [];
    for (let k = 0; k < idx.length;) {
      const note = owner.get(idx[k]); let e = k;
      while (e + 1 < idx.length && idx[e + 1] === idx[e] + 1 && owner.get(idx[e + 1]) === note) e++;
      for (const box of lineBoxes(words, idx[k], idx[e])) boxes.push({ ...box, note });
      k = e + 1;
    }
    for (const box of unoverlap(boxes)) pg.append(h('div', { class: 'pdf-mark', dataset: { c: box.note.color, note: box.note.id }, style: boxStyle(sheet, box) }));
    const [cl, ct, cr, cb] = cropOf(sheet);
    const markBtn = (cls, label, wd, kids, onTap) => {
      const size = (wd.h / (cb - ct)) * pg.clientHeight;
      const b = h('button', { class: cls, type: 'button', 'aria-label': label, title: label,
        style: `left:${((wd.x + wd.w - cl) / (cr - cl)) * 100}%;top:${((wd.y - ct) / (cb - ct)) * 100}%;font-size:${Math.max(9, size * 0.62)}px` }, kids);
      b.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
      b.addEventListener('touchend', (e) => { e.stopPropagation(); e.preventDefault(); onTap(); });
      b.addEventListener('click', (e) => { e.stopPropagation(); onTap(); });
      pg.append(b);
    };
    // A highlight with a note: the pencil, just after its last word.
    for (const note of new Set(owner.values())) {
      if (!note.body) continue;
      const wd = words[Math.max(...idx.filter((i) => owner.get(i) === note))];
      if (wd) markBtn('mark mine pdf-note-mark', tr('Your note'), wd, svg(ICONS.pencil), () => post({ type: 'note', id: note.id }));
    }
    // Friends' notes: underlined in their colour, their initial after the last word (a tap shows their note).
    for (const note of friends) {
      const last = Math.min(note.end.verse, words.length - 1);
      if (last < note.start.verse) continue;
      for (const box of lineBoxes(words, note.start.verse, last)) pg.append(h('div', { class: 'pdf-friend', dataset: { f: note.color }, style: boxStyle(sheet, box) }));
      const name = note.name || 'Someone';
      markBtn(`mark f-${note.color} pdf-friend-mark`, `${tr('Note from')} ${name}`, words[last], firstChar(name), () => post({ type: 'friend', id: note.id }));
    }
  };
  const noteAt = async (cx, cy) => {
    const i = await wordIndexAt(cx, cy);
    return i < 0 ? null : notesHere(at).filter((x) => i >= x.start.verse && i <= x.end.verse).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))[0] || null;
  };
  const repaintAll = () => sheets.forEach((sh) => { if (drawn.has(Number(sh.dataset.n))) paintMarks(sh).catch(() => {}); });

  // The selection: words a…b of the page shown, with handles to drag; the app shows what can be done with it.
  let sel = null; // { n, a, b }
  const clearSel = (tell = true) => {
    const had = !!sel;
    sel = null;
    pages.querySelectorAll('.pdf-sel, .pdf-handle').forEach((el) => el.remove());
    if (had && tell) post({ type: 'unselect' });
  };
  const KNOB = 22;
  const layoutHandle = (handle, role, left, top, height) => {
    handle.className = `handle ${role} pdf-handle`;
    handle.setAttribute('aria-label', role === 'start' ? 'Selection start' : 'Selection end');
    Object.assign(handle.style, { left, top: `${role === 'start' ? top - KNOB + 2 : top}px`, height: `${height + KNOB}px` });
    Object.assign(handle.firstChild.style, { top: `${role === 'start' ? KNOB - 2 : 0}px`, height: `${height}px` });
    handle.lastChild.style.top = role === 'start' ? '0px' : `${height - 2}px`;
  };
  const handles = { start: null, end: null };
  let grab = [0, 0], byHandle = false;
  const handleFor = (role) => {
    let el = handles[role];
    if (el) return el;
    el = handles[role] = h('div', { class: 'handle', role: 'slider', tabindex: 0 }, h('div', { class: 'bar' }), h('div', { class: 'knob' }));
    el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
      const bar = el.firstChild.getBoundingClientRect();
      grab = [e.clientX - (bar.left + bar.width / 2), e.clientY - (bar.top + bar.height / 2)];
      if (role === 'start') sel = { ...sel, a: Math.max(sel.a, sel.b), b: Math.min(sel.a, sel.b) };
      else sel = { ...sel, a: Math.min(sel.a, sel.b), b: Math.max(sel.a, sel.b) };
      dragging = 'end'; byHandle = true;
    });
    el.addEventListener('pointermove', (e) => { if (dragging && el.hasPointerCapture?.(e.pointerId)) dragTo(e.clientX - grab[0], e.clientY - grab[1]); });
    const done = () => { byHandle = false; if (!dragging) return; dragging = null; grab = [0, 0]; paintSel(); };
    el.addEventListener('pointerup', done); el.addEventListener('pointercancel', done);
    return el;
  };
  const paintRange = (sheet, words) => {
    const pg = sheet.firstChild;
    pg.querySelectorAll('.pdf-sel').forEach((el) => el.remove());
    const a = Math.min(sel.a, sel.b), b = Math.max(sel.a, sel.b);
    for (const box of unoverlap(lineBoxes(words, a, b))) pg.append(h('div', { class: 'pdf-sel', style: boxStyle(sheet, box) }));
    const [cl, ct, cr, cb] = cropOf(sheet);
    for (const [role, i] of [['start', a], ['end', b]]) {
      const box = lineBoxes(words, i, i)[0], el = handleFor(role);
      if (!box) continue;
      const hgt = (box.h / (cb - ct)) * pg.clientHeight, top = ((box.y - ct) / (cb - ct)) * pg.clientHeight;
      layoutHandle(el, role, `${(((role === 'end' ? box.x + box.w : box.x) - cl) / (cr - cl)) * 100}%`, top, hgt);
      if (el.parentNode !== pg) pg.append(el);
    }
    return [a, b];
  };
  let told = '';
  const paintSel = async () => {
    if (!sel) { clearSel(); return; }
    const words = await wordsOf(sel.n);
    if (!sel) return;
    const [a, b] = paintRange(sheets[sel.n - 1], words);
    if (dragging) return;
    const key = `${sel.n}:${a}:${b}`;
    if (key === told) return;
    told = key;
    post({ type: 'select', n: sel.n, a, b, quote: quoteOf(words, a, b).slice(0, 4000), tokens: words.slice(a, b + 1).map((wd) => wd.text), label: printedOf(sel.n) });
  };
  let dragging = null, dragAt = null, dragFrame = 0;
  const dragTo = (cx, cy) => {
    if (!sel || !dragging) return;
    dragAt = [cx, cy];
    if (dragFrame) return;
    dragFrame = requestAnimationFrame(async () => {
      dragFrame = 0;
      if (!sel || !dragging || !dragAt) return;
      const i = await wordIndexAt(dragAt[0], dragAt[1], true);
      if (i < 0 || !sel || i === sel.b) return;
      sel.b = i;
      paintRange(sheets[sel.n - 1], pageWords.get(sel.n) || await wordsOf(sel.n));
    });
  };
  const stopDrag = () => { if (!dragging || byHandle) return; dragging = null; paintSel(); };
  const onDragTouch = (e) => { if (dragging) { e.preventDefault(); if (!byHandle) dragTo(e.touches[0].clientX, e.touches[0].clientY); } };
  const onDragMouse = (e) => { if (dragging) dragTo(e.clientX, e.clientY); };
  const listen = (target, ev, fn, o) => { target.addEventListener(ev, fn, o); cleanups.push(() => target.removeEventListener(ev, fn, o)); };
  listen(document, 'touchend', stopDrag); listen(document, 'mouseup', stopDrag);
  listen(document, 'touchmove', onDragTouch, { passive: false }); listen(document, 'mousemove', onDragMouse);
  const selectAt = async (cx, cy) => {
    const i = await wordIndexAt(cx, cy);
    if (i < 0) return false;
    navigator.vibrate?.(10);
    told = '';
    sel = { n: at, a: i, b: i };
    paintSel();
    return true;
  };
  const doubleTap = (x, y) => { const side = sideOfTap(pages, x); if (side) { clearSel(); turn(side); } else zoomAt(x, y); };
  const zoomAt = (cx, cy) => {
    clearSel();
    clearTimeout(choosingTimer); choosing = false;
    const sheet = sheets[at - 1];
    if (!sheet) return;
    hideBarsToMove();
    if (zoom > 1 && enlargeBy === 'wider') { shrinkHere(); flashZoom(); return; }
    const pr = sheet.firstChild.getBoundingClientRect();
    const spot = [Math.min(1, Math.max(0, (cx - pr.left) / pr.width)), Math.min(1, Math.max(0, (cy - pr.top) / pr.height))];
    enlarged = true; enlargeBy = zoom > 1 ? 'wider' : 'double';
    enlargeHere(spot); flashZoom();
  };
  pages.addEventListener('scroll', () => { if (sel && pageAt() !== sel.n) clearSel(); }, { passive: true });
  const nudgeY = (dir) => {
    hideBarsToMove();
    const sheet = sheets[at - 1];
    const { ys } = partsOf(sheet);
    const x = sheet.scrollLeft, y = ys[Math.max(0, Math.min(ys.length - 1, nearest(ys, sheet.scrollTop) + dir))];
    if (Math.abs(y - sheet.scrollTop) < 2) return;
    markSeen(sheet, [x, sheet.scrollTop], [x, y]);
    sheet.scrollTo({ left: x, top: y, behavior: 'smooth' });
  };
  const tapAction = (x, y) => {
    const side = sideOfTap(pages, x), v = endOfTap(pages, y);
    if (zoom <= 1) return side ? () => turn(side) : null;
    if (side && v) return () => diagonal(side, v);
    if (side) return () => step(side);
    if (v) return () => nudgeY(v);
    return null;
  };
  const diagonal = (dx, dy) => {
    const sheet = sheets[at - 1];
    if (!sheet) return;
    const { xs, ys } = partsOf(sheet);
    const c = nearest(xs, sheet.scrollLeft) + dx, r = nearest(ys, sheet.scrollTop) + dy;
    if (c < 0 || c >= xs.length || r < 0 || r >= ys.length) { step(dx); return; }
    hideBarsToMove();
    markSeen(sheet, [sheet.scrollLeft, sheet.scrollTop], [xs[c], ys[r]]);
    sheet.scrollTo({ left: xs[c], top: ys[r], behavior: 'smooth' });
  };
  let settle = null;
  pages.addEventListener('scroll', () => { clearTimeout(settle); settle = setTimeout(show, 80); }, { passive: true });
  const turn = (dir) => {
    hideBarsToMove();
    const to = (goal ?? at) - 1 + dir;
    if (to < 0 || to >= doc.numPages) { toast(dir > 0 ? 'This is the end of the book.' : 'This is the beginning of the book.'); return; }
    goal = to + 1;
    clearTimeout(goalTimer); goalTimer = setTimeout(() => { goal = null; }, 900);
    pages.scrollTo({ left: to * pages.clientWidth, behavior: 'smooth' });
  };
  // Touch: a long press on a word selects it (slide on to select more); a double tap zooms (or, near a side, turns
  // straight to the next page); a single tap near a side turns the page, elsewhere shows or hides the bars.
  let pinch = null, lastTap = 0, lastTapAt = [0, 0], tapTimer = null, down = null, longTimer = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  pages.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { clearTimeout(tapTimer); clearTimeout(longTimer); down = null; pinch = { d: dist(e.touches), z: zoom, mid: mid(e.touches) }; e.preventDefault(); return; }
    const t = e.touches[0]; down = { x: t.clientX, y: t.clientY, time: Date.now(), hadSel: !!sel, page: goal ?? pageAt() };
    const sheet = sheets[at - 1];
    if (zoom > 1 && sheet) {
      const pg = sheet.firstChild, scale = pg.offsetWidth / (window.innerWidth * 0.875);
      down.pan = { sheet, scale, left: sheet.scrollLeft, top: sheet.scrollTop };
    }
    if (Date.now() - lastTap < 300 && Math.hypot(t.clientX - lastTapAt[0], t.clientY - lastTapAt[1]) < 30) { clearTimeout(tapTimer); e.preventDefault(); doubleTap(t.clientX, t.clientY); lastTap = 0; down = null; return; }
    clearTimeout(longTimer);
    const d = down;
    longTimer = setTimeout(async () => { if (down === d && await selectAt(d.x, d.y)) { d.long = true; } }, 500);
  }, { passive: false });
  pages.addEventListener('touchmove', (e) => {
    if (down && !pinch && e.touches.length === 1) {
      const t = e.touches[0];
      if (down.long) { e.preventDefault(); dragging = 'end'; dragTo(t.clientX, t.clientY); return; }
      if (Math.hypot(t.clientX - down.x, t.clientY - down.y) > 10) clearTimeout(longTimer);
      const p = down.pan;
      if (p && (down.panning || Math.hypot(t.clientX - down.x, t.clientY - down.y) > 10)) {
        e.preventDefault();
        if (!down.panning) { down.panning = true; clearTimeout(tapTimer); hideBarsToMove(); p.ox = down.x; p.oy = down.y; p.lock = undefined; }
        let dx = t.clientX - p.ox, dy = t.clientY - p.oy;
        if (p.lock === undefined) {
          if (Math.hypot(dx, dy) < 28) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
          else {
            const ang = Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI;
            p.lock = ang < 25 ? 'x' : ang > 65 ? 'y' : null;
            if (p.lock === null) { if (Math.abs(dx) >= Math.abs(dy)) { p.top = p.sheet.scrollTop; p.oy = t.clientY; dy = 0; } else { p.left = p.sheet.scrollLeft; p.ox = t.clientX; dx = 0; } }
          }
        }
        if (p.lock === 'x' && Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx) * 0.6) { p.top = p.sheet.scrollTop; p.oy = t.clientY; dy = 0; p.lock = null; }
        if (p.lock === 'y' && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 0.6) { p.left = p.sheet.scrollLeft; p.ox = t.clientX; dx = 0; p.lock = null; }
        if (p.lock === 'x') dy = 0;
        if (p.lock === 'y') dx = 0;
        p.sheet.scrollLeft = p.left - dx * p.scale;
        p.sheet.scrollTop = p.top - dy * p.scale;
        return;
      }
    }
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const [cx, cy] = mid(e.touches);
    const sheet = sheets[at - 1];
    if (sheet && zoom > 1) { sheet.scrollLeft -= cx - pinch.mid[0]; sheet.scrollTop -= cy - pinch.mid[1]; }
    pinch.mid = [cx, cy];
  }, { passive: false });
  pages.addEventListener('touchend', (e) => {
    clearTimeout(longTimer);
    if (pinch) { if (e.touches.length < 2) { pinch = null; if (zoom <= 1) enlarged = false; showSize(); sharpen(); } return; }
    if (down?.long) { down = null; stopDrag(); return; }
    const t = e.changedTouches[0];
    if (down?.panning) { down = null; return; }
    // (A slow swipe turns too, once it's gone as far as the books' — by itself the browser goes back unless it's over half
    // the screen or quick, and the page seemed stuck.)
    const sx = down ? t.clientX - down.x : 0, sy = down ? t.clientY - down.y : 0;
    if (zoom <= 1 && !down?.hadSel && Math.abs(sx) > 75 && Math.abs(sx) > Math.abs(sy) * 1.5) {
      const to = down.page - 1 + (sx < 0 ? 1 : -1);
      down = null;
      if (to >= 0 && to < doc.numPages) pages.scrollTo({ left: to * pages.clientWidth, behavior: 'smooth' });
      return;
    }
    if (!down || Date.now() - down.time > 350 || Math.hypot(t.clientX - down.x, t.clientY - down.y) > 10) { down = null; return; }
    const hadSel = down.hadSel;
    down = null; lastTap = Date.now(); lastTapAt = [t.clientX, t.clientY];
    if (e.cancelable) e.preventDefault(); // (no click after it: the tap is handled here)
    if (hadSel) { clearSel(); return; }
    tapNow(t.clientX, t.clientY);
  });
  // A finger's tap is answered at once: near an edge it turns, elsewhere the bars come or go (a second tap then hides
  // them and zooms). Only one on a note waits, so a double tap doesn't open the note first.
  async function tapNow(x, y) {
    clearTimeout(tapTimer);
    const go = tapAction(x, y);
    if (go) { go(); return; }
    const when = lastTap;
    if (await noteAt(x, y)) { if (lastTap === when) tapLater(x, y, 280); return; }
    if (lastTap === when) viewBars(null);
  }
  function tapLater(x, y, wait) {
    clearTimeout(tapTimer);
    tapTimer = setTimeout(async () => { const n = await noteAt(x, y); if (n) post({ type: 'note', id: n.id }); else (tapAction(x, y) || (() => viewBars(null)))(); }, wait);
  }
  // A mouse: click a side to turn; double-click zooms; press and drag across words to select them. Keys: ← → turn.
  const touchy = () => 'ontouchstart' in window && navigator.maxTouchPoints > 0;
  let mouseSelected = false;
  pages.addEventListener('click', (e) => {
    if (touchy() || e.detail !== 1) return;
    if (mouseSelected) { mouseSelected = false; return; }
    if (sel) { clearSel(); return; }
    tapLater(e.clientX, e.clientY, 250);
  });
  pages.addEventListener('dblclick', (e) => { if (!touchy()) { clearTimeout(tapTimer); doubleTap(e.clientX, e.clientY); } });
  pages.addEventListener('mousedown', async (e) => {
    if (e.button !== 0 || touchy()) return;
    const i = await wordIndexAt(e.clientX, e.clientY);
    if (i < 0) return;
    const sx = e.clientX, sy = e.clientY;
    let dragged = false;
    const move = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) { dragged = true; if (!sel) { told = ''; sel = { n: at, a: i, b: i }; } dragging = 'end'; document.removeEventListener('mousemove', move); dragTo(ev.clientX, ev.clientY); } };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', () => { document.removeEventListener('mousemove', move); mouseSelected = dragged; }, { once: true });
  });
  pages.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  listen(document, 'keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName || '') || e.target?.isContentEditable) return;
    const d = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
    const v = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (d) (zoom > 1 ? step(d) : turn(d)); else if (v && zoom > 1) { e.preventDefault(); nudgeY(v); }
  });
  pages.addEventListener('contextmenu', (e) => e.preventDefault());
  const onResize = () => { fitAll(); pages.scrollLeft = (at - 1) * pages.clientWidth; if (zoom > 1) { sheets.forEach((sh) => { if (sh.dataset.pre) sh.dataset.pre = '0'; }); readyNeighbours(); } };
  listen(window, 'resize', onResize);

  const ready = (async () => {
    try { const l = await doc.getPageLabels(); if (l?.some((x, i) => x && x !== String(i + 1))) labels = l; } catch { /* none */ }
    const base = (await doc.getPage(Math.min(at, doc.numPages))).getViewport({ scale: 1 });
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = h('div', { class: 'fp-page', dataset: { n: String(n) } });
      const sheet = h('div', { class: 'fp-sheet', dataset: { n: String(n), ratio: String(base.width / base.height) } }, pg);
      sheets.push(sheet); pages.append(sheet);
    }
    io = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) draw(e.target).catch(() => {}); }, { root: pages, rootMargin: '0px 100%' });
    sheets.forEach((sh) => io.observe(sh));
    // (The view's own size can change without the window's: the app's bars, a phone turned.)
    if (window.ResizeObserver) { let w = pages.clientWidth, hh = pages.clientHeight; const ro = new ResizeObserver(() => { if (pages.clientWidth !== w || pages.clientHeight !== hh) { w = pages.clientWidth; hh = pages.clientHeight; onResize(); } }); ro.observe(pages); cleanups.push(() => ro.disconnect()); }
    let selMove = null;
    sheets.forEach((sh) => sh.addEventListener('scroll', () => {
      if (sel) { clearTimeout(selMove); selMove = setTimeout(() => paintSel(), 150); }
      if (zoom > 1) { clearTimeout(pages.panTimer); pages.panTimer = setTimeout(() => { sharpen(); updateHint(); }, 150); }
    }, { passive: true }));
    await new Promise((r) => requestAnimationFrame(r));
    fitAll(); pages.scrollLeft = (at - 1) * pages.clientWidth; showSize();
    tellPage();
    post({ type: 'ready', pages: doc.numPages, first: firstLabel(), last: labelOf(doc.numPages) });
    findPrinted(doc.numPages).then(() => findPrinted(at)).then(tellPage);
  })();

  return {
    ready,
    pages: doc.numPages,
    setNotes(mine, friends) {
      const same = JSON.stringify([mine, friends]) === JSON.stringify([myNotes, friendNotes]);
      myNotes = mine || []; friendNotes = friends || [];
      if (!same) repaintAll();
    },
    clearSel: () => clearSel(false),
    get selecting() { return !!sel || !!dragging; },
    goTo(n) { const k = Math.max(1, Math.min(doc.numPages, n)); pages.scrollTo({ left: (k - 1) * pages.clientWidth }); },
    goToLabel(text) { const n = indexOfLabel(text); if (n >= 1 && n <= doc.numPages) this.goTo(n); else toast('There is no such page.'); },
    turn: (dir) => (zoom > 1 ? step(dir) : turn(dir)),
    labelOf: (n) => printedOf(n),
    get trim() { return trim; },
    setTrim(on) {
      trim = !!on; post({ type: 'trim', on: trim });
      if (zoom > 1) shrinkHere();
      sheets.forEach(dropDetail);
      sheets.forEach((sh) => { fit(sh); placeCrop(sh); if (drawn.has(Number(sh.dataset.n))) paintMarks(sh).catch(() => {}); });
      requestAnimationFrame(() => { pages.scrollLeft = (at - 1) * pages.clientWidth; });
    },
    get showText() { return showingText; },
    setShowText(on) { showingText = !!on; sheets.forEach((sh) => { if (drawn.has(Number(sh.dataset.n))) outlineText(sh); }); },
    showBars(on) { if (on !== !chromeHidden) { chromeHidden = !on; root.classList.toggle('chrome-hidden', chromeHidden); } },
    destroy() { io?.disconnect(); cleanups.forEach((f) => f()); clearTimeout(tapTimer); clearTimeout(longTimer); root.replaceChildren(); },
  };
}

// The page view's look (put once into the page). c: the app's colours.
export function pdfEngineCss(c) {
  return `
.fp-root{position:relative;flex:1;display:flex;flex-direction:column;min-height:0;height:100%;overflow:hidden;background:${c.surface};-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.fp-pdf.book{flex:1;min-height:0;display:flex;flex-direction:row;align-items:stretch;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:none;touch-action:pan-x pan-y}
.fp-pdf.book::-webkit-scrollbar{display:none}
.fp-sheet{flex:0 0 100%;width:100%;height:100%;box-sizing:border-box;scroll-snap-align:center;scroll-snap-stop:always;overflow:hidden;display:flex;align-items:center;justify-content:center;touch-action:pan-x pan-y}
.fp-sheet.zoomed{overflow:auto;display:block;padding:8px;touch-action:none}
.fp-page{position:relative;overflow:hidden;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.2);flex:none;margin:0 auto}
.fp-page .fp-base{position:absolute;left:0;top:0;width:100%;height:100%;display:block}
.fp-page .fp-detail{position:absolute;display:block;pointer-events:none}
.fp-size-btn{position:absolute;left:12px;bottom:64px;z-index:3;width:48px;height:48px;border-radius:24px;border:0;display:grid;place-items:center;padding:0;background:${c.primary};color:${c.onPrimary};box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer;transition:transform .22s ease,opacity .22s ease}
.fp-size-btn .line-icon{width:24px;height:24px}
.fp-size-btn.fp-flow-btn{left:70px}
.fp-size-n{position:absolute;right:6px;bottom:5px;font:700 12px/1 system-ui,sans-serif;letter-spacing:-.5px}
.chrome-hidden .fp-size-btn{transform:translateY(calc(100% + 80px));opacity:0;pointer-events:none}
.fp-zoom-badge{position:absolute;z-index:4;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;padding:10px 22px;border-radius:24px;background:rgba(0,0,0,.6);color:#fff;font:600 28px system-ui,sans-serif}
.fp-zoom-badge[hidden],.fp-next-hint[hidden]{display:none}
.fp-seen{position:absolute;z-index:1;pointer-events:none;background:rgba(255,196,0,.18);box-shadow:inset 0 0 0 2px rgba(255,170,0,.35);transition:opacity 1s}
.fp-seen.fade{opacity:0}
.fp-page .pdf-mark,.fp-page .pdf-sel{position:absolute;z-index:1;pointer-events:none;mix-blend-mode:multiply;border-radius:2px}
.fp-page .pdf-mark{opacity:.9;clip-path:polygon(.6% 0,99.4% 0,100% 30%,99.6% 100%,.3% 100%,0 60%)}
.fp-page .pdf-mark[data-c="yellow"]{background:#f6e08e}.fp-page .pdf-mark[data-c="green"]{background:#b9e4c6}.fp-page .pdf-mark[data-c="blue"]{background:#bdd6f5}
.fp-page .pdf-mark[data-c="pink"]{background:#f3c3d9}.fp-page .pdf-mark[data-c="purple"]{background:#dacbf5}
.fp-page .pdf-word-box{position:absolute;z-index:1;pointer-events:none;outline:1.5px solid rgba(220,30,120,.8);outline-offset:-1px}
.fp-page .pdf-sel{background:rgba(242,166,59,.32);mix-blend-mode:normal}
.fp-next-hint{position:absolute;z-index:3;display:flex;align-items:center;justify-content:center;width:44px;height:44px;box-sizing:border-box;border:2px solid currentColor;border-radius:50%;pointer-events:none;color:rgba(140,140,140,.55);right:0;top:50%;transform:translateY(-50%)}
.fp-next-hint .line-icon{width:26px;height:26px;stroke-width:2.5;transition:transform .25s}
.mark{display:inline-grid;place-items:center;width:1.05em;height:1.05em;border-radius:50%;font:600 1em/1 system-ui,sans-serif;border:0;padding:0;color:#fff}
.mark .line-icon{width:.7em;height:.7em}
.mark.mine{background:${c.card};color:${c.primary}}
.mark.f-yellow{background:#a8862a}.mark.f-green{background:#37844f}.mark.f-blue{background:#3f6aa6}.mark.f-pink{background:#a3466f}.mark.f-purple{background:#7356b0}
.fp-page .pdf-note-mark{position:absolute;z-index:2;margin:0;box-shadow:0 1px 3px rgba(0,0,0,.25);transform:translate(-55%,-40%);cursor:pointer}
.fp-page .pdf-friend{position:absolute;z-index:1;pointer-events:none;border-bottom:3px solid #d9b44a;box-sizing:border-box}
.fp-page .pdf-friend[data-f="green"]{border-color:#5fbf80}.fp-page .pdf-friend[data-f="blue"]{border-color:#6c9de0}.fp-page .pdf-friend[data-f="pink"]{border-color:#e27aa9}.fp-page .pdf-friend[data-f="purple"]{border-color:#a78be6}
.fp-page .pdf-friend-mark{position:absolute;z-index:2;margin:0;transform:translate(-20%,-40%);font-size:12px;cursor:pointer}
.handle{position:absolute;z-index:5;width:44px;margin-left:-22px;touch-action:none;cursor:grab}
.handle .bar{position:absolute;left:21px;width:2.5px;background:${c.handle};border-radius:1px}
.handle .knob{position:absolute;left:11px;width:22px;height:22px;border-radius:50%;background:${c.handle};box-shadow:0 2px 6px rgba(0,0,0,.35)}
`;
}

/* ----- PDF tools for a page without the app's own PDF code (the phone's WebView): details, pages as covers ----- */
export async function pdfInfoOf(doc) {
  let info = {}, xmp = null;
  try { ({ info = {}, metadata: xmp } = await doc.getMetadata()); } catch { /* none */ }
  const x = (k) => { try { const v = xmp?.get(k); return Array.isArray(v) ? v.join(', ') : v || ''; } catch { return ''; } };
  const pdfDate = (d) => { const m = /^D:(\d{4})(\d{2})?(\d{2})?/.exec(d || ''); return m ? [m[1], m[2], m[3]].filter(Boolean).join('-') : ''; };
  return { title: info.Title || x('dc:title'), authors: [info.Author || x('dc:creator')].filter(Boolean), publisher: x('dc:publisher'),
    date: (x('xmp:createdate') || '').slice(0, 10) || pdfDate(info.CreationDate), language: x('dc:language') || info.Language || '',
    subjects: [info.Subject, info.Keywords].filter(Boolean), description: x('dc:description'), rights: x('dc:rights'),
    made: [info.Creator, info.Producer].filter(Boolean).join(' · '), pages: doc.numPages };
}
/** One page as a cover-sized JPEG (a data: address). */
export async function pdfPageJpeg(doc, n = 1, width = 360) {
  const page = await doc.getPage(n), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / vp1.width });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.min(Math.round(vp.height), Math.round(width * 2));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return c.toDataURL('image/jpeg', 0.85);
}
/** The pictures in a PDF's first pages (photos and drawings, not its text), as JPEG data: addresses; tiny ones skipped. */
export async function pdfPicturesOf(lib, doc, pages = 12, max = 24) {
  const out = [], seen = new Set();
  for (let n = 1; n <= Math.min(doc.numPages, pages) && out.length < max; n++) {
    let page, ops;
    try { page = await doc.getPage(n); ops = await page.getOperatorList(); } catch { continue; }
    for (let i = 0; i < ops.fnArray.length && out.length < max; i++) {
      if (ops.fnArray[i] !== lib.OPS.paintImageXObject) continue;
      const name = ops.argsArray[i][0];
      if (seen.has(name)) continue; seen.add(name);
      const store = String(name).startsWith('g_') ? page.commonObjs : page.objs;
      const img = await new Promise((r) => { try { store.get(name, r); } catch { r(null); } setTimeout(() => r(null), 3000); });
      if (!img || img.width < 160 || img.height < 160) continue;
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      if (img.bitmap) g.drawImage(img.bitmap, 0, 0);
      else if (img.data && (img.kind === 2 || img.kind === 3)) {
        const px = g.createImageData(img.width, img.height), src = img.data, rgb = img.kind === 2;
        for (let p = 0, q = 0; q < px.data.length; q += 4) { px.data[q] = src[p++]; px.data[q + 1] = src[p++]; px.data[q + 2] = src[p++]; px.data[q + 3] = rgb ? 255 : src[p++]; }
        g.putImageData(px, 0, 0);
      } else continue;
      out.push({ page: n, uri: c.toDataURL('image/jpeg', 0.88) });
    }
  }
  return out;
}
/** A cover made from a page's words: its heading large, then its opening lines (as app.js pageCover). A data: address. */
export function wordsCover(heading, text) {
  const c = document.createElement('canvas'); c.width = 360; c.height = 540;
  const g = c.getContext('2d');
  g.fillStyle = '#f6efe0'; g.fillRect(0, 0, 360, 540);
  g.strokeStyle = '#8a6d3b'; g.lineWidth = 3; g.strokeRect(16, 16, 328, 508);
  const wrap = (str, font, color, x, y, maxW, lineH, maxLines) => {
    g.font = font; g.fillStyle = color;
    const cjk = /[㐀-鿿]/.test(str), tokens = cjk ? [...str] : str.split(' ');
    let line = '', n = 0;
    for (const t of tokens) {
      const next = line ? line + (cjk ? '' : ' ') + t : t;
      if (g.measureText(next).width > maxW && line) { g.fillText(line, x, y); y += lineH; line = t; if (++n >= maxLines - 1) break; }
      else line = next;
    }
    if (line) { g.fillText(n >= maxLines - 1 ? line + '…' : line, x, y); y += lineH; }
    return y;
  };
  const y = wrap(String(heading || '').slice(0, 80), '600 30px Georgia, "Noto Serif SC", serif', '#3b2f1e', 36, 90, 288, 38, 4);
  wrap(String(text || '').slice(0, 400), '17px Georgia, "Noto Serif SC", serif', '#5a4a33', 36, y + 24, 288, 26, 12);
  return c.toDataURL('image/jpeg', 0.85);
}
