'use strict';
{
const $ = id => document.getElementById(id), sc = $('sc'), pagesEl = $('pages');
const el = (tag, cls, props) => Object.assign(document.createElement(tag), cls ? {className: cls} : {}, props);
const icon = d => `<svg class="i">${d}</svg>`;
const NS = 'http://www.w3.org/2000/svg';
pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';

// ---------- Einstellungen ----------
const TOOLS = {
  hand: ['Lesen', '<path d="M4 5.500c3-1.200 5.500-.8 7.500 1 2-1.800 4.500-2.200 7.500-1V18c-3-1.200-5.500-.8-7.500 1-2-1.800-4.500-2.200-7.500-1zM11.500 6.500V19"/>'],
  pen: ['Stift', '<path d="M4 20l1.200-4.800L16 4.400a2 2 0 013 0l.8.8a2 2 0 010 3L9 19z M14 6.500l3.800 3.800"/>'],
  hl: ['Marker', '<path d="M9 14l-3 3 .5 2.500H10l1.500-2M9 14l8-10 4 3.500-9.500 10zM3 22h9"/>'],
  erase: ['Radierer', '<path d="M8.500 20L3.500 15a1.500 1.500 0 010-2L13 3.500a1.500 1.500 0 012 0l5 5a1.500 1.500 0 010 2L10.500 20zM8 8.500l7 7M8.500 20H20"/>'],
  text: ['Text', '<path d="M5 7V4.500h13V7M11.500 4.500V19M8.500 19h6"/>'],
  note: ['Notiz', '<path d="M4 4.500h15.500v11H12l-4.500 4v-4H4zM8 8.500h7.500M8 11.500h5"/>']
};
const DARK = ['#17181a', '#1f3fd0', '#d0261f', '#12763a'], LIGHT = ['#ffe94d', '#a9f0a2', '#ffb8d6', '#abdcff'];
const OPT = {pen: [DARK, [1.2, 2.2, 4]], hl: [LIGHT, [9, 14, 22]], text: [DARK, [10, 13, 18]]};
const DOTS = [8, 13, 19];
let set = {tool: 'pen', finger: false, left: false, pen: ['#1f3fd0', 2.2], hl: ['#ffe94d', 14], text: ['#d0261f', 13]};
try { Object.assign(set, JSON.parse(localStorage.getItem('pdfnotiz') || '{}')); } catch {}
const keep = () => { try { localStorage.setItem('pdfnotiz', JSON.stringify(set)); } catch {} };

let toastT;
// act = [Beschriftung, Funktion] ergänzt eine Schaltfläche
const toast = (msg, ms = 3800, act) => { $('toast').textContent = msg; if (act) $('toast').append(el('button', '', {textContent: act[0], onclick: () => { $('toast').hidden = true; act[1](); }})); $('toast').hidden = false; clearTimeout(toastT); if (ms) toastT = setTimeout(() => $('toast').hidden = true, ms); };

// ---------- Speicher im Browser (IndexedDB) ----------
let dbP, storeOk = true;
const idb = () => dbP ||= new Promise((ok, no) => {
  const r = indexedDB.open('pdfnotiz', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('docs', {keyPath: 'id'}); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (store, mode, fn) => {
  const db = await idb();
  return new Promise((ok, no) => { const t = db.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
};

// ---------- Dokument ----------
let doc = null;          // {id, name, blob, pdf, pages:[{el,w,h}], notes:Map}
let zoom = 1, undo = [], redo = [], saveT, opening = 0;

const openBlob = async (blob, name, stored) => {
  const my = ++opening;
  await flush();
  toast('PDF wird geöffnet …', 0);
  let pdf;
  try {
    // Nur die gerade benötigten Teile der Datei lesen, damit große PDFs den Speicher nicht füllen
    const first = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
    const range = new pdfjsLib.PDFDataRangeTransport(blob.size, first);
    range.requestDataRange = (a, b) => blob.slice(a, b).arrayBuffer().then(x => range.onDataRange(a, new Uint8Array(x)), () => toast('Die Datei ist nicht mehr lesbar. Bitte neu öffnen.'));
    pdf = await pdfjsLib.getDocument({range, disableAutoFetch: true, disableStream: true, isEvalSupported: false, rangeChunkSize: 262144}).promise;
  } catch (e) {
    toast(e?.name === 'PasswordException' ? 'Dieses PDF ist mit einem Passwort geschützt. Bitte zuerst ohne Passwort speichern.' : 'Diese Datei lässt sich nicht als PDF öffnen.', 6000);
    return;
  }
  if (my !== opening) return pdf.destroy();
  const id = stored?.id || pdf.fingerprints[0] + '-' + blob.size;
  if (!stored) {
    stored = await tx('docs', 'readonly', s => s.get(id)).catch(() => null);
    if (!blob.demo) navigator.storage?.persist?.().catch(() => {});
    await tx('files', 'readwrite', s => s.put(blob, id)).catch(() => { storeOk = false; });
  }
  const old = doc;
  closePop(); pagesEl.textContent = ''; io.disconnect(); undo = []; redo = [];
  old?.pages.forEach(unmount); old?.pdf.destroy();
  doc = {id, name, blob, pdf, pages: [], notes: new Map((stored?.notes || []).map(a => [a.id, a]))};
  const v1 = (await pdf.getPage(1)).getViewport({scale: 1}), frag = document.createDocumentFragment();
  for (let i = 0; i < pdf.numPages; i++) {
    const p = {i, el: el('div', 'p'), w: v1.width, h: v1.height};
    p.el.dataset.i = i; sizeOf(p); p.el.append(el('div', 'num', {textContent: i + 1}));
    doc.pages.push(p); frag.append(p.el);
  }
  $('name').textContent = name; $('of').textContent = '/ ' + pdf.numPages; $('saved').textContent = '';
  pagesEl.append(frag);
  setZoom(stored?.zoom || fit(), true);
  goto(stored?.at || 0);
  doc.pages.forEach(p => io.observe(p.el));
  $('toast').hidden = true; bar(); drawList(); measure(doc);
  save();
};
const sizeOf = p => { p.el.style.setProperty('--w', p.w); p.el.style.setProperty('--h', p.h); };
// Seitengrößen im Hintergrund nachmessen; die sichtbare Seite bleibt dabei stehen
const measure = async d => {
  for (let i = 1; i < d.pages.length; i += 40) {
    const vs = await Promise.all(d.pages.slice(i, i + 40).map(p => d.pdf.getPage(p.i + 1).then(x => x.getViewport({scale: 1}), () => null)));
    if (d !== doc) return;
    const ch = vs.map((v, k) => [d.pages[i + k], v]).filter(([p, v]) => v && (Math.abs(v.width - p.w) > .5 || Math.abs(v.height - p.h) > .5));
    if (ch.length) { const a = anchor(); ch.forEach(([p, v]) => { p.w = v.width; p.h = v.height; sizeOf(p); if (p.on) { unmount(p); mount(p); } }); restore(a); }
  }
};
const fit = () => Math.min(2, Math.max(.3, (sc.clientWidth - 32) / doc.pages[0].w));
const current = () => { if (!doc?.pages.length) return 0; const y = sc.scrollTop + sc.clientHeight * .35, P = doc.pages; let a = 0, b = P.length - 1; while (a < b) { const m = (a + b + 1) >> 1; P[m].el.offsetTop <= y ? a = m : b = m - 1; } return a; };
const goto = (i, y = 0) => { const p = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, i))]; sc.scrollTop = p.el.offsetTop - 16 + Math.max(0, y * zoom - sc.clientHeight * .3); };
const anchor = (cx = sc.clientWidth / 2, cy = sc.clientHeight * .35) => {
  const p = doc.pages[current()], q = p.el; return {p, cx, cy, fx: (sc.scrollLeft + cx - q.offsetLeft) / q.offsetWidth, fy: (sc.scrollTop + cy - q.offsetTop) / q.offsetHeight};
};
const restore = a => { const q = a.p.el; sc.scrollLeft = q.offsetLeft + a.fx * q.offsetWidth - a.cx; sc.scrollTop = q.offsetTop + a.fy * q.offsetHeight - a.cy; };
const setZoom = (z, quiet, cx, cy) => {
  z = Math.max(.25, Math.min(5, z)); const a = quiet ? null : anchor(cx, cy);
  zoom = z; pagesEl.style.setProperty('--z', z); if (a) restore(a);
  doc.pages.forEach(p => p.on && render(p)); if (!quiet) saveSoon(); placePop();
};

// ---------- Seiten zeichnen: nur was in der Nähe des Bildschirms liegt ----------
const io = new IntersectionObserver(es => es.forEach(e => { const p = doc?.pages[e.target.dataset.i]; if (!p || p.el !== e.target) return; e.isIntersecting ? mount(p) : unmount(p); }), {root: sc, rootMargin: '60% 0px'});
const mount = p => {
  if (p.on) return; p.on = true;
  for (const k of ['hl', 'pen']) { const s = p[k] = document.createElementNS(NS, 'svg'); s.setAttribute('class', k); s.setAttribute('viewBox', `0 0 ${p.w} ${p.h}`); p.el.append(s); }
  p.nodes = new Map(); for (const a of doc.notes.values()) if (a.page === p.i) draw(a);
  render(p);
};
const unmount = p => {
  if (!p.on) return; p.on = false; p.task?.cancel(); p.task = null; p.job = 0;
  if (pop?.page === p.i) closePop();
  if (p.cv) p.cv.width = p.cv.height = 0; p.cv = null; p.pdfPage?.cleanup();
  [...p.el.children].forEach(c => c.className !== 'num' && c.remove()); p.nodes = null;
};
const render = async p => {
  const d = doc, job = p.job = (p.job || 0) + 1; p.task?.cancel();
  await new Promise(r => setTimeout(r, 40));
  if (!p.on || p.job !== job) return;
  try {
    const page = p.pdfPage = await d.pdf.getPage(p.i + 1);
    if (!p.on || p.job !== job) return;
    // Höchstens 9 Mio. Pixel je Seite, sonst wird Safari auf dem iPad der Speicher knapp
    const s = Math.min(zoom * Math.min(devicePixelRatio || 1, 3), Math.sqrt(9e6 / (p.w * p.h)));
    const cv = el('canvas'), vp = page.getViewport({scale: s}); cv.width = vp.width; cv.height = vp.height;
    p.task = page.render({canvasContext: cv.getContext('2d', {alpha: false}), viewport: vp});
    await p.task.promise;
    if (!p.on || p.job !== job) { cv.width = 0; return; }
    if (p.cv) { p.cv.replaceWith(cv); p.cv.width = 0; } else p.el.querySelector('.num').after(cv);
    p.cv = cv;
  } catch (e) { if (e?.name !== 'RenderingCancelledException') console.error(e); }
};

// ---------- Striche ----------
// Zerlegt einen Strich in Stücke gleicher Breite; Bildschirm und PDF nutzen dieselbe Form
const runs = a => {
  const P = a.pts, n = P.length, out = []; if (!n) return out;
  const wd = p => a.type === 'hl' ? a.size : Math.max(.25, Math.round(a.size * (.35 + 1.3 * p[2]) * 5) / 5);
  if (n === 1) return [{w: wd(P[0]), at: P[0], seg: [[P[0], P[0]]]}];
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; let cur = null, from = P[0];
  for (let i = 1; i < n; i++) {
    const to = i === n - 1 ? P[i] : mid(P[i], P[i + 1]), w = wd(P[i]);
    if (!cur || cur.w !== w) out.push(cur = {w, at: from, seg: []});
    cur.seg.push([P[i], to]); from = to;
  }
  return out;
};
const f = n => +n.toFixed(2);
const strokeSvg = (a, g) => {
  g ||= document.createElementNS(NS, 'g'); g.setAttribute('fill', 'none'); g.setAttribute('stroke', a.color); g.setAttribute('stroke-linecap', 'round'); g.setAttribute('stroke-linejoin', 'round');
  g.replaceChildren(...runs(a).map(r => { const e = document.createElementNS(NS, 'path'); e.setAttribute('stroke-width', r.w); e.setAttribute('d', `M${f(r.at[0])} ${f(r.at[1])}` + r.seg.map(([c, t]) => `Q${f(c[0])} ${f(c[1])} ${f(t[0])} ${f(t[1])}`).join('')); return e; }));
  return g;
};

// ---------- Anmerkungen anzeigen ----------
const draw = a => {
  const p = doc.pages[a.page]; if (!p?.on) return;
  let n = p.nodes.get(a.id);
  if (a.type === 'pen' || a.type === 'hl') { if (n) strokeSvg(a, n); else p[a.type].append(n = strokeSvg(a)); }
  else if (a.type === 'text') { n ||= p.el.appendChild(textNode(a.id)); const s = n.style; s.setProperty('--x', a.x); s.setProperty('--y', a.y); s.setProperty('--tw', a.w); s.setProperty('--s', a.size); s.setProperty('--c', a.color); n.classList.toggle('low', a.y * zoom < 60 && a.page === 0); const t = n.firstChild; if (t.value !== a.text) t.value = a.text; requestAnimationFrame(() => grow(t)); }
  else { n ||= p.el.appendChild(noteNode(a.id)); n.style.setProperty('--x', a.x); n.style.setProperty('--y', a.y); n.setAttribute('aria-label', 'Notiz: ' + a.text.slice(0, 80)); }
  p.nodes.set(a.id, n);
};
const erase = a => { const p = doc.pages[a.page]; p?.nodes?.get(a.id)?.remove(); p?.nodes?.delete(a.id); };
const grow = t => { t.style.height = '0'; t.style.height = t.scrollHeight + 'px'; };

// ---------- Ändern, Rückgängig, Speichern ----------
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const put = (id, a) => { const o = doc.notes.get(id); if (o && (!a || a.page !== o.page)) erase(o); if (a) { doc.notes.set(id, a); draw(a); } else doc.notes.delete(id); };
const log = ch => { ch = ch.filter(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b)); if (ch.length) { undo.push(ch); if (undo.length > 300) undo.shift(); redo = []; } changed(); };
const change = (id, next) => { const old = doc.notes.get(id) || null; put(id, next); log([[id, old, next]]); };
const step = (from, to, k) => { document.activeElement?.blur?.(); const ch = from.pop(); if (!ch) return; closePop(); ch.forEach(c => put(c[0], c[k])); to.push(ch); const a = ch[0][1] || ch[0][2]; if (!doc.pages[a.page].on) goto(a.page, a.y || a.pts?.[0][1] || 0); changed(); };
const changed = () => { bar(); drawList(); saveSoon(); };
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(save, 500); };
const save = async () => {
  clearTimeout(saveT); saveT = 0; if (!doc) return; const d = doc;
  try { await tx('docs', 'readwrite', s => s.put({id: d.id, name: d.name, pages: d.pages.length, notes: [...d.notes.values()], zoom, at: current(), used: Date.now()})); if (d === doc) $('saved').textContent = storeOk ? 'Gespeichert' : 'PDF nicht gespeichert'; }
  catch { $('saved').textContent = 'Nicht gespeichert'; if (storeOk) { storeOk = false; toast('Dieser Browser speichert hier nichts dauerhaft. Bitte vor dem Schließen exportieren.', 8000); } }
};
const flush = () => saveT ? save() : null;
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => document.hidden && flush());

// ---------- Textfelder ----------
let editing = null;
const textNode = id => {
  const n = el('div', 't'), t = el('textarea', '', {spellcheck: true, rows: 1}); t.setAttribute('aria-label', 'Textfeld');
  const tb = el('div', 'tb'); tb.innerHTML = `<button class="mv" aria-label="Verschieben">${icon('<path d="M11.500 3v17M3 11.500h17M9 5.500L11.500 3 14 5.500M9 17.500l2.500 2.500 2.500-2.500M5.500 9L3 11.500 5.500 14M17.500 9l2.500 2.500-2.500 2.500"/>')}</button><button class="rm" aria-label="Löschen">${icon('<path d="M4 6.500h15M9 6.500V4h5v2.500M6 6.500L7 20h9l1-13.500"/>')}</button>`;
  const rs = el('div', 'rs'); n.append(t, tb, rs);
  t.onfocus = () => { editing = {id, old: doc.notes.get(id)}; document.querySelectorAll('.t.on').forEach(x => x !== n && x.classList.remove('on')); n.classList.add('on'); bar(); };
  t.oninput = () => { const a = {...doc.notes.get(id), text: t.value}; doc.notes.set(id, a); grow(t); saveSoon(); };
  t.onblur = () => {
    const e = editing; editing = null; if (!e || e.id !== id) return; const a = doc.notes.get(id); if (!a) return;
    if (!a.text.trim()) { put(id, null); if (!e.old.fresh) log([[id, e.old, null]]); else changed(); return; }
    if (a.fresh) { delete a.fresh; log([[id, null, a]]); } else log([[id, e.old, a]]);
  };
  tb.querySelector('.rm').onpointerdown = e => e.preventDefault();
  tb.querySelector('.rm').onclick = () => { const a = doc.notes.get(id); editing = null; put(id, null); a.fresh ? changed() : log([[id, a, null]]); };
  drag(tb.querySelector('.mv'), id, (a, dx, dy, p) => ({...a, x: f(Math.max(0, Math.min(p.w - 20, a.x + dx))), y: f(Math.max(0, Math.min(p.h - 10, a.y + dy)))}));
  drag(rs, id, (a, dx, dy, p) => ({...a, w: f(Math.max(30, Math.min(p.w - a.x, a.w + dx)))}));
  return n;
};
const drag = (h, id, move, tap) => {
  h.addEventListener('pointerdown', e => {
    if (e.button) return; e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId);
    const old = doc.notes.get(id), p = doc.pages[old.page], X = e.clientX, Y = e.clientY; let moved = false;
    h.onpointermove = m => { if (m.pointerId !== e.pointerId) return; const dx = m.clientX - X, dy = m.clientY - Y; if (!moved && Math.hypot(dx, dy) < 6) return; moved = true; put(id, move(old, dx / zoom, dy / zoom, p)); };
    h.onpointerup = h.onpointercancel = u => { if (u.pointerId !== e.pointerId) return; h.onpointermove = h.onpointerup = h.onpointercancel = null; if (moved) { if (editing?.id === id) saveSoon(); else log([[id, old, doc.notes.get(id)]]); } else tap?.(); };
  });
};
const addText = (p, x, y) => {
  const a = {id: uid(), page: p.i, type: 'text', x: f(x), y: f(y - set.text[1] * .6), w: f(Math.max(60, Math.min(220, p.w - x - 8))), text: '', color: set.text[0], size: set.text[1], fresh: 1};
  put(a.id, a); p.nodes.get(a.id).firstChild.focus();
};

// ---------- Notizen ----------
let pop = null;
const noteNode = id => {
  const n = el('button', 'n'); n.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 4h18v12.500h-9L7 21v-4.500H3z"/><path d="M7 8.500h10M7 12h6"/></svg>';
  drag(n, id, (a, dx, dy, p) => { closePop(); return {...a, x: f(Math.max(0, Math.min(p.w, a.x + dx))), y: f(Math.max(0, Math.min(p.h, a.y + dy)))}; }, () => pop?.id === id ? closePop() : openPop(id));
  n.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPop(id); } };
  return n;
};
const openPop = id => {
  closePop(); const a = doc.notes.get(id), p = doc.pages[a.page], n = el('div'); n.id = 'pop';
  n.innerHTML = `<div><span></span><button class="rm" aria-label="Notiz löschen">${icon('<path d="M4 6.500h15M9 6.500V4h5v2.500M6 6.500L7 20h9l1-13.500"/>')}</button><button class="ok">Fertig</button></div><textarea aria-label="Notiz" placeholder="Notiz tippen …"></textarea>`;
  n.querySelector('span').textContent = new Date(a.time).toLocaleDateString('de-DE', {day: 'numeric', month: 'long'});
  const t = n.querySelector('textarea'); t.value = a.text; pop = {id, old: a, page: a.page, node: n};
  t.oninput = () => { const b = {...doc.notes.get(id), text: t.value}; doc.notes.set(id, b); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; saveSoon(); };
  n.querySelector('.ok').onclick = () => closePop();
  n.querySelector('.rm').onclick = () => { pop = null; n.remove(); put(id, null); a.fresh ? changed() : log([[id, a, null]]); };
  p.el.append(n); placePop(); t.style.height = t.scrollHeight + 'px'; t.focus({preventScroll: a.fresh !== 1});
};
const placePop = () => { if (!pop) return; const a = doc.notes.get(pop.id), p = doc.pages[a.page], w = pop.node.offsetWidth; const lo = Math.max(4, sc.scrollLeft - p.el.offsetLeft + 4), hi = Math.max(lo, Math.min(p.w * zoom, sc.scrollLeft + sc.clientWidth - p.el.offsetLeft) - w - 4); pop.node.style.left = Math.max(lo, Math.min(hi, a.x * zoom - 20)) + 'px'; pop.node.style.top = a.y * zoom + 24 + 'px'; };
const closePop = () => {
  if (!pop) return; const {id, old, node} = pop; pop = null; node.remove(); const a = doc.notes.get(id); if (!a) return;
  if (!a.text.trim()) { put(id, null); old.fresh ? changed() : log([[id, old, null]]); return; }
  if (a.fresh) { delete a.fresh; log([[id, null, a]]); } else if (a !== old) log([[id, old, a]]);
  draw(a);
};

// ---------- Eingabe: Stift schreibt, Finger blättert ----------
const at = e => { const n = e.target.closest?.('.p'); return n && doc?.pages[n.dataset.i]; };
const inking = () => set.tool === 'pen' || set.tool === 'hl' || set.tool === 'erase';
let live = null, penDown = false, hinted = false;
const pt = (e, p, r) => [f((e.clientX - r.left) / zoom), f((e.clientY - r.top) / zoom), 0.5];
sc.addEventListener('pointerdown', e => {
  if (!doc || e.target.closest('#pop,.n,.tb,.rs')) return;
  if (e.pointerType === 'pen') penDown = true;
  if (!inking()) return;
  if (live || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (e.pointerType === 'touch' && !set.finger) return;
  const p = at(e); if (!p?.on) return; e.preventDefault(); document.activeElement?.blur?.(); closePop();
  const tool = e.buttons & 32 ? 'erase' : set.tool, r = p.el.getBoundingClientRect();
  live = {pid: e.pointerId, kind: e.pointerType, p, r, tool, last: 0.5, gone: []};
  try { sc.setPointerCapture(e.pointerId); } catch {}
  if (tool === 'erase') return rub(e);
  live.a = {id: uid(), page: p.i, type: tool, color: set[tool][0], size: set[tool][1], pts: []}; add(e);
  live.g = strokeSvg(live.a); p[tool].append(live.g);
});
const add = e => {
  const evs = e.getCoalescedEvents?.() || []; for (const c of evs.length ? evs : [e]) {
    const q = pt(c, live.p, live.r), P = live.a.pts, l = P[P.length - 1];
    if (live.kind === 'pen' && c.pressure) live.last += (c.pressure - live.last) * (l ? .35 : 1);
    q[2] = f(live.last); if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) * zoom > 1.2) P.push(q);
  }
};
const rub = e => {
  const [x, y] = pt(e, live.p, live.r), R = 9 / zoom;
  for (const a of [...doc.notes.values()]) if (a.page === live.p.i && a.pts && near(a, x, y, R + a.size / 2)) { live.gone.push([a.id, a, null]); put(a.id, null); }
};
const near = (a, x, y, r) => a.pts.some((p, i) => { const q = a.pts[i - 1] || p, dx = p[0] - q[0], dy = p[1] - q[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - q[0]) * dx + (y - q[1]) * dy) / L)) : 0; return Math.hypot(x - q[0] - t * dx, y - q[1] - t * dy) < r; });
let frame = 0;
sc.addEventListener('pointermove', e => {
  if (!live || e.pointerId !== live.pid) return;
  if (live.tool === 'erase') return rub(e);
  add(e); frame ||= requestAnimationFrame(() => { frame = 0; if (live?.a) strokeSvg(live.a, live.g); });
});
const end = (e, drop) => {
  if (e.pointerType === 'pen') penDown = false;
  if (!live || e.pointerId !== live.pid) return; const l = live; live = null;
  if (l.tool === 'erase') { if (l.gone.length) log(l.gone); return; }
  l.g.remove(); if (!drop) change(l.a.id, l.a);
};
sc.addEventListener('pointerup', e => end(e)); sc.addEventListener('pointercancel', e => end(e, e.pointerType === 'touch'));
// Beim Stift das Scrollen unterbinden, beim Finger nicht. Das touchmove verhindert zugleich, dass Scribble auf dem iPad Striche verschluckt.
let pinch = null;
const hyp = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
const isPen = e => penDown || [...e.changedTouches].some(t => t.touchType === 'stylus');
const drawable = e => !e.target.closest?.('#pop,.n,.tb,.rs');
sc.addEventListener('touchstart', e => {
  if (!doc) return;
  if (e.touches.length === 2 && !penDown && !(live?.kind === 'pen')) {
    e.preventDefault(); if (live) { live.g?.remove(); live.gone.forEach(c => put(c[0], c[1])); live = null; }
    const b = sc.getBoundingClientRect(), cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - b.left, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - b.top;
    pinch = {d: hyp(e.touches), cx, cy, k: 1, z: zoom}; pagesEl.style.transformOrigin = `${sc.scrollLeft + cx}px ${sc.scrollTop + cy}px`; return;
  }
  if (inking() && drawable(e) && (isPen(e) || set.finger)) e.preventDefault();
}, {passive: false});
sc.addEventListener('touchmove', e => {
  if (pinch && e.touches.length === 2) { e.preventDefault(); pinch.k = Math.max(.25 / pinch.z, Math.min(5 / pinch.z, hyp(e.touches) / pinch.d)); pagesEl.style.transform = `scale(${pinch.k})`; return; }
  if (live && e.cancelable) e.preventDefault();
}, {passive: false});
const unpinch = e => { if (pinch && e.touches.length < 2) { const q = pinch; pinch = null; pagesEl.style.transform = ''; setZoom(q.z * q.k, false, q.cx, q.cy); } if (!e.touches.length && !live) penDown = false; };
sc.addEventListener('touchend', unpinch); sc.addEventListener('touchcancel', unpinch);
sc.addEventListener('wheel', e => { if (e.ctrlKey && doc) { e.preventDefault(); const b = sc.getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY / 200), false, e.clientX - b.left, e.clientY - b.top); } }, {passive: false});
let wasEditing = false; sc.addEventListener('pointerdown', () => { wasEditing = !!(editing || pop); }, true);
sc.addEventListener('click', e => {
  const p = at(e); if (e.target.closest('#pop,.n,.t')) return;
  document.querySelectorAll('.t.on').forEach(n => n.classList.remove('on')); if (pop) closePop(); document.activeElement?.blur?.();
  if (!p?.on) return;
  if (inking()) { if (e.pointerType === 'touch' && !set.finger && !hinted) { hinted = true; toast('Der Stift schreibt, der Finger blättert. Ohne Stift: im Menü „Mit dem Finger zeichnen“ einschalten.', 6000); } return; }
  if (wasEditing || set.tool === 'hand') return;
  const [x, y] = pt(e, p, p.el.getBoundingClientRect());
  if (set.tool === 'text') addText(p, x, y); else { const a = {id: uid(), page: p.i, type: 'note', x, y, text: '', time: Date.now(), fresh: 1}; put(a.id, a); openPop(a.id); }
});
let scT; sc.addEventListener('scroll', () => { if (scT) return; scT = setTimeout(() => { scT = 0; if (!doc) return; if (document.activeElement !== $('pg')) $('pg').value = current() + 1; clearTimeout(saveT); saveT = setTimeout(save, 1200); }, 120); }, {passive: true});

// ---------- Leisten ----------
$('nav').innerHTML = Object.entries(TOOLS).map(([k, [n, d]]) => `<button data-t="${k}" aria-label="${n}">${icon(d)}${n}</button>`).join('') + '<hr><div id="opts"></div>';
const bar = () => {
  for (const b of $('nav').querySelectorAll('[data-t]')) b.setAttribute('aria-pressed', b.dataset.t === set.tool);
  sc.className = inking() ? 'ink' : set.tool; document.body.classList.toggle('left', set.left);
  const cur = editing && doc.notes.get(editing.id), k = cur ? 'text' : set.tool, o = OPT[k], v = cur ? [cur.color, cur.size] : set[k];
  $('opts').innerHTML = o ? o[0].map(c => `<button class="col" data-c="${c}" aria-label="Farbe ${c}" aria-pressed="${c === v[0]}" style="--c:${c}"><i></i></button>`).join('') + '<hr>' + o[1].map((s, i) => `<button class="siz" data-s="${s}" aria-label="Größe ${i + 1}" aria-pressed="${s === v[1]}" style="--s:${DOTS[i]}px"><i></i></button>`).join('') : '';
  $('un').disabled = !undo.length; $('re').disabled = !redo.length;
};
$('nav').addEventListener('pointerdown', e => { if (e.target.closest('#opts')) e.preventDefault(); });
$('nav').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.t) { set.tool = b.dataset.t; document.querySelectorAll('.t.on').forEach(n => n.classList.remove('on')); closePop(); }
  else { const i = b.dataset.c ? 0 : 1, v = i ? +b.dataset.s : b.dataset.c, k = editing ? 'text' : set.tool; set[k][i] = v; if (editing) { const a = {...doc.notes.get(editing.id), [i ? 'size' : 'color']: v}; put(a.id, a); saveSoon(); } }
  keep(); bar();
};
$('un').onclick = () => step(undo, redo, 1); $('re').onclick = () => step(redo, undo, 2);
$('zi').onclick = () => doc && setZoom(zoom * 1.25); $('zo').onclick = () => doc && setZoom(zoom / 1.25);
$('pg').onfocus = e => e.target.select(); $('pg').onchange = e => { const n = parseInt(e.target.value); if (n && doc) goto(n - 1); e.target.value = current() + 1; e.target.blur(); };
$('pg').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
addEventListener('keydown', e => {
  const ty = /TEXTAREA|INPUT/.test(e.target.tagName);
  if (e.key === 'Escape') { document.activeElement?.blur(); closePop(); document.querySelectorAll('.t.on').forEach(n => n.classList.remove('on')); menu(false); }
  if (!ty && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo, 2) : step(undo, redo, 1); }
});
let tab = 'n', outline = null;
const drawList = async () => {
  $('tn').setAttribute('aria-pressed', tab === 'n'); $('tc').setAttribute('aria-pressed', tab === 'c');
  if ($('side').hidden || !doc) return; const d = doc, L = $('list');
  const row = (txt, pg, fn, pad = 0) => { const b = el('button'); b.style.paddingLeft = 10 + pad * 16 + 'px'; b.append(el('span', '', {textContent: txt}), el('small', '', {textContent: pg})); b.onclick = () => { fn(); if (innerWidth <= 900) side(false); }; return b; };
  if (tab === 'n') {
    const by = new Map(); for (const a of d.notes.values()) if (a.pts) by.set(a.page, (by.get(a.page) || 0) + 1);
    const it = [...d.notes.values()].filter(a => !a.pts && a.text.trim()).map(a => [a.page, a.y, a.text, a]).concat([...by].map(([p, n]) => [p, -1, n === 1 ? '1 Strich' : n + ' Striche', null])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    L.replaceChildren(...(it.length ? it.map(([p, y, t, a]) => row(t, 'S. ' + (p + 1), () => { goto(p, Math.max(0, y)); if (a?.type === 'note') setTimeout(() => d === doc && d.pages[p].on && openPop(a.id), 250); })) : [el('p', '', {textContent: 'Noch keine Notizen in diesem PDF.'})]));
  } else {
    if (outline?.d !== d) outline = {d, items: await d.pdf.getOutline().catch(() => null)};
    if (d !== doc || tab !== 'c') return; const out = [];
    const walk = (xs, k) => xs.forEach(o => { out.push(row(o.title, '', async () => { try { const t = typeof o.dest === 'string' ? await d.pdf.getDestination(o.dest) : o.dest; if (t) goto(typeof t[0] === 'number' ? t[0] : await d.pdf.getPageIndex(t[0])); } catch { toast('Dieses Ziel fehlt im PDF.'); } }, k)); walk(o.items || [], k + 1); });
    walk(outline.items || [], 0); L.replaceChildren(...(out.length ? out : [el('p', '', {textContent: 'Dieses PDF enthält kein Inhaltsverzeichnis.'})]));
  }
};
const side = on => { const a = doc && anchor(), was = doc && Math.abs(zoom - fit()) < .02; $('side').hidden = !on; $('sb').setAttribute('aria-expanded', on); if (a) { restore(a); if (was) setZoom(fit()); } drawList(); };
$('sb').onclick = () => side($('side').hidden); $('tn').onclick = () => { tab = 'n'; drawList(); }; $('tc').onclick = () => { tab = 'c'; drawList(); };

const menu = async on => {
  const M = $('menu'); $('mb').setAttribute('aria-expanded', on); M.hidden = !on; if (!on) return;
  const btn = (html, fn) => { const b = el('button'); b.innerHTML = html; b.onclick = fn; return b; };
  const sw = (txt, key) => { const b = btn(`<b>${txt}</b>`, () => { set[key] = !set[key]; b.setAttribute('aria-checked', set[key]); keep(); bar(); }); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', set[key]); return b; };
  M.replaceChildren(btn(icon('<path d="M3 19V5h6l2 2.500h9V19zM11.500 10.500v5.500M9 13h5"/>') + '<b>PDF öffnen</b>', () => { menu(false); $('file').click(); }), sw('Mit dem Finger zeichnen', 'finger'), sw('Werkzeuge rechts (Linkshänder)', 'left'), el('h2', '', {textContent: 'Zuletzt geöffnet'}));
  await flush(); const docs = (await tx('docs', 'readonly', s => s.getAll()).catch(() => [])).sort((a, b) => b.used - a.used);
  for (const d of docs) {
    const r = el('div', 'row'), b = btn('', async () => { menu(false); if (d.id === doc?.id) return; const x = await tx('files', 'readonly', s => s.get(d.id)).catch(() => null); x ? openBlob(x, d.name, d) : toast('Diese Datei bitte über „PDF öffnen“ neu wählen. Die Anmerkungen sind noch da.', 6000); });
    const w = el('span'); w.append(el('b', '', {textContent: d.name}), el('small', '', {textContent: `${d.pages} Seiten, ${d.notes.length} Anmerkungen`})); b.append(w); r.append(b);
    if (d.id !== doc?.id) { let sure = false; const x = btn(icon('<path d="M4 6.500h15M9 6.500V4h5v2.500M6 6.500L7 20h9l1-13.500"/>'), async () => { if (!sure) { sure = true; x.style.color = '#d0261f'; toast('Noch einmal tippen, um das PDF samt Anmerkungen hier zu entfernen.'); return; } await tx('files', 'readwrite', s => s.delete(d.id)); await tx('docs', 'readwrite', s => s.delete(d.id)); r.remove(); }); x.setAttribute('aria-label', 'Entfernen'); r.append(x); }
    M.append(r);
  }
};
$('mb').onclick = () => menu($('menu').hidden); addEventListener('pointerdown', e => { if (!$('menu').hidden && !e.target.closest('#menu,#mb')) menu(false); });
$('file').onchange = e => { const x = e.target.files[0]; e.target.value = ''; if (x) openBlob(x, x.name.replace(/\.pdf$/i, '')); };
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); const x = e.dataTransfer.files[0]; if (x) openBlob(x, x.name.replace(/\.pdf$/i, '')); });

// ---------- Export ----------
// Viele Betrachter (vor allem auf Android) zeigen PDF-Anmerkungen gar nicht oder nur als Symbol. Deshalb wird alles
// fest auf die Seite gezeichnet. Notizen bekommen eine Nummer, ihr Text steht zusätzlich in einer Liste am Ende.
const buildPdf = async d => {
  const {PDFDocument, PDFName, PDFHexString, PDFString, StandardFonts} = PDFLib;
  const out = await PDFDocument.load(await d.blob.arrayBuffer(), {updateMetadata: false}), ctx = out.context, N = PDFName.of;
  const font = await out.embedFont(StandardFonts.Helvetica), ok = new Set(font.getCharacterSet()); let lost = 0;
  const clean = s => [...s].map(c => c === '\n' || ok.has(c.codePointAt(0)) ? c : (lost++, '?')).join('');
  const rgb = c => [1, 3, 5].map(i => f(parseInt(c.slice(i, i + 2), 16) / 255)), pages = out.getPages(), vps = new Map();
  const wrap = (text, size, width) => {
    const lines = [], W = s => font.widthOfTextAtSize(s, size);
    for (const para of clean(text).split('\n')) { let l = ''; for (let w of para.split(/(?<= )/)) { if (l && W((l + w).trimEnd()) > width) { lines.push(l); l = ''; } while (W(w.trimEnd()) > width && w.length > 1) { let k = w.length; while (k > 1 && W(w.slice(0, k)) > width) k--; lines.push(w.slice(0, k)); w = w.slice(k); } l += w; } lines.push(l); }
    return lines;
  };
  const RANK = {hl: 0, pen: 1, text: 2, note: 3}, ops = new Map(), list = [];
  const all = [...d.notes.values()].filter(a => a.pts || a.text.trim()).sort((a, b) => a.page - b.page || RANK[a.type] - RANK[b.type] || (a.type === 'note' ? a.y - b.y || a.x - b.x : 0));
  for (const a of all) {
    if (!vps.has(a.page)) vps.set(a.page, (await d.pdf.getPage(a.page + 1)).getViewport({scale: 1}));
    const vp = vps.get(a.page), page = pages[a.page], node = page.node, P = (x, y) => vp.convertToPdfPoint(x, y).map(f);
    const ap = (body, dict) => ctx.register(ctx.flateStream(body, {Type: 'XObject', Subtype: 'Form', ...dict}));
    const stamp = (form, x = 0, y = 0) => { if (!ops.has(a.page)) ops.set(a.page, []); ops.get(a.page).push([form, f(x), f(y)]); };
    // Rechteck in Bildschirmlage (x, y, Breite, Höhe) aufrecht auf die auch gedrehte Seite setzen
    const th = vp.rotation * Math.PI / 180, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th));
    const place = (body, x, y, w, h, Resources = {}) => {
      const A = P(x, y), B = P(x + w, y + h), R = [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[0], B[0]), Math.max(A[1], B[1])];
      const form = ap(body, {BBox: [0, 0, w, h], Matrix: [c, s, -s, c, 0, 0], Resources});
      stamp(form, R[0] - Math.min(0, c * w) - Math.min(0, -s * h), R[1] - Math.min(0, s * w) - Math.min(0, c * h)); return {form, R};
    };
    if (a.pts) {
      const hl = a.type === 'hl', col = rgb(a.color), rs = runs(a), q = a.pts.map(p => P(p[0], p[1])), pad = a.size * 1.7 + 1;
      const xs = q.map(p => p[0]), ys = q.map(p => p[1]), min = (v) => v.reduce((m, n) => Math.min(m, n)), max = (v) => v.reduce((m, n) => Math.max(m, n));
      const R = [min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad].map(f);
      let s = `/G gs ${col.join(' ')} RG 1 J 1 j\n`;
      for (const r of rs) { let o = P(...r.at); s += `${r.w} w ${o.join(' ')} m\n`; for (const [c0, t0] of r.seg) { const c = P(c0[0], c0[1]), t = P(t0[0], t0[1]); s += [o[0] + 2 / 3 * (c[0] - o[0]), o[1] + 2 / 3 * (c[1] - o[1]), t[0] + 2 / 3 * (c[0] - t[0]), t[1] + 2 / 3 * (c[1] - t[1]), t[0], t[1]].map(f).join(' ') + ' c\n'; o = t; } s += 'S\n'; }
      stamp(ap(s, {BBox: R, Resources: {ExtGState: {G: {Type: 'ExtGState', BM: hl ? 'Multiply' : 'Normal', CA: 1}}}}));
    } else if (a.type === 'text') {
      const lh = a.size * 1.25, lines = wrap(a.text, a.size, a.w), h = f(lines.length * lh + a.size * .3);
      place(`BT /Helv ${a.size} Tf ${rgb(a.color).join(' ')} rg ${f(lh)} TL 0 ${f(h - a.size * .97)} Td\n` + lines.map(l => `${font.encodeText(l)} Tj T*`).join('\n') + '\nET', a.x, a.y, a.w, h, {Font: {Helv: font.ref}});
    } else {
      const n = String(list.length + 1), nw = f(font.widthOfTextAtSize(n, 11)), w = nw + 8, now = PDFString.fromDate(new Date(a.time || Date.now()));
      const {form, R} = place('1 .77 .24 rg .09 .09 .1 RG 1 w 2 18 m 18 18 l 18 7 l 10 7 l 6 3 l 6 7 l 2 7 l b 5.5 14 m 14.5 14 l 5.5 11 m 11 11 l S', a.x - 10, a.y - 10, 20, 20);
      // Die Nummer steht neben dem Symbol, damit sie frei bleibt, wenn ein Betrachter dort sein eigenes Symbol zeichnet
      const tag = place(`.09 .09 .1 rg 0 0 ${w} 15 re f BT /Helv 11 Tf 1 1 1 rg 4 3.6 Td ${font.encodeText(n)} Tj ET`, a.x + 11 + w > vp.width ? a.x - 11 - w : a.x + 11, a.y - 9, w, 15, {Font: {Helv: font.ref}});
      node.addAnnot(ctx.register(ctx.obj({Type: 'Annot', Subtype: 'Text', Name: 'Comment', F: 4, P: page.ref, NM: PDFString.of(a.id), M: now, CreationDate: now, T: PDFHexString.fromText('Anmerkung'), Rect: R, Contents: PDFHexString.fromText(a.text), C: [1, .77, .24], AP: {N: form}})));
      list.push({a, n, page, rect: tag.R});
    }
  }
  for (const [i, xs] of ops) {
    const node = pages[i].node; node.normalize();
    const body = xs.map(([form, x, y]) => `q 1 0 0 1 ${x} ${y} cm ${node.newXObject('Anm', form)} Do Q`).join('\n');
const old = node.Contents(), part = t => ctx.register(ctx.stream(t));
    // Neue Liste statt Ergänzen, weil sich Seiten eine Inhaltsliste teilen können
    node.set(N('Contents'), ctx.obj([part('q\n'), ...(old ? old.asArray() : []), part('\nQ\n' + body)]));
  }
  if (list.length) {
    const bold = await out.embedFont(PDFLib.StandardFonts.HelveticaBold), link = (from, rect, to) => from.node.addAnnot(ctx.register(ctx.obj({Type: 'Annot', Subtype: 'Link', F: 4, Border: [0, 0, 0], Rect: rect, Dest: [to.ref, 'Fit']})));
    let pg, y; const next = () => { pg = out.addPage([595, 842]); y = 780; }, line = (t, x, size, ft) => pg.drawText(t, {x, y, size, font: ft});
    next(); line('Notizen', 56, 20, bold); y -= 34;
    for (const {a, n, page, rect} of list) {
      if (y < 90) next();
      line(`${n}   Seite ${a.page + 1}`, 56, 11, bold); link(page, rect, pg); link(pg, [52, y - 5, 200, y + 13], page); y -= 17;
      for (const l of wrap(a.text, 11, 483)) { if (y < 56) next(); line(l, 56, 11, font); y -= 15; }
      y -= 12;
    }
  }
  const bytes = await out.save({useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false});
  return {blob: new Blob([bytes], {type: 'application/pdf'}), lost};
};
// Als App auf dem iPad gibt es keinen verlässlichen Download, dort führt der Weg über „Teilen“ (z. B. „In Dateien sichern“).
// Teilen verlangt ein frisches Antippen, deshalb die eigene Schaltfläche nach dem Erstellen.
const viaShare = file => navigator.standalone === true && !!navigator.canShare?.({files: [file]});
const share = file => navigator.share({files: [file]}).then(() => toast('Exportiert.'), e => e?.name === 'AbortError' ? toast('Export abgebrochen.') : toast('Das Teilen hat nicht geklappt.', 0, ['Nochmal', () => share(file)]));
$('ex').onclick = async () => {
  if (!doc) return; document.activeElement?.blur?.(); closePop(); $('ex').disabled = true; toast('PDF wird erstellt …', 0); await new Promise(r => setTimeout(r, 60));
  try {
    const {blob, lost} = await buildPdf(doc), filename = doc.name + ' annotiert.pdf';
    const file = new File([blob], filename.replace(/[\\/:]/g, '-'), {type: 'application/pdf'}), hint = lost ? ` ${lost} Sonderzeichen wurden durch ? ersetzt.` : '';
    if (viaShare(file)) return toast('Das PDF ist fertig.' + hint, 0, ['Sichern', () => share(file)]);
    const u = URL.createObjectURL(blob); el('a', '', {href: u, download: filename}).click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    toast('Exportiert.' + hint, 5000);
  } catch (e) {
    console.error(e); toast(/encrypt/i.test(e?.message) ? 'Dieses PDF ist verschlüsselt und lässt sich nicht exportieren.' : 'Der Export hat nicht geklappt. Deine Anmerkungen sind weiter gespeichert.', 7000);
  } finally { $('ex').disabled = false; }
};

// ---------- Beispiel ----------
const demo = async () => {
  const {PDFDocument, StandardFonts, rgb, PDFName, PDFHexString} = PDFLib, d = await PDFDocument.create({updateMetadata: false}), F = await d.embedFont(StandardFonts.TimesRoman), B = await d.embedFont(StandardFonts.HelveticaBold);
  const ch = ['So funktioniert die App', 'Schreiben und markieren', 'Textfelder', 'Notizen', 'Große Dokumente', 'Speichern und exportieren'];
  const para = [
    'Dies ist ein Beispieldokument mit 60 Seiten. Wähle links ein Werkzeug und probiere es auf dieser Seite aus. Über das Menü oben links öffnest du ein eigenes PDF.',
    'Der Stift schreibt, der Finger blättert, zwei Finger zoomen. Deshalb kannst du die Hand beim Schreiben ablegen. Drückst du fester auf, wird der Strich breiter.',
    'Der Marker legt sich unter die Schrift, damit der Text lesbar bleibt. Der Radierer entfernt immer einen ganzen Strich. Rückgängig holt ihn zurück.',
    'Für getippten Text wählst du Text und tippst an die gewünschte Stelle. Das Feld wächst mit. Am Griff rechts änderst du die Breite, mit dem Kreuz verschiebst du es.',
    'Eine Notiz ist ein kleines Symbol am Rand, das sich beim Antippen öffnet. Alle Notizen stehen mit Seitenzahl in der Leiste rechts und führen dich zur Stelle zurück.',
    'Es werden nur die Seiten gezeichnet, die gerade in der Nähe sind. Der Rest wartet, bis du hinblätterst. So bleibt auch ein langes Dokument flüssig.',
    'Alles wird laufend auf diesem Gerät gespeichert. Beim Export entsteht ein neues PDF, in dem alles fest eingezeichnet ist. Der Text der Notizen steht am Ende.'];
  const refs = [];
  for (let i = 0; i < 60; i++) {
    const p = d.addPage([595, 842]); let y = 742; const c = i % 10 === 0 ? ch[i / 10] : null;
    if (c) { refs.push([c, p.ref]); p.drawText(c, {x: 72, y, size: 24, font: B, color: rgb(.09, .09, .1)}); y -= 44; }
    for (let k = 0; k < 7 && y > 130; k++) { let l = ''; for (const w of (para[(i + k) % 7] + ' ¶').split(' ')) { if (w === '¶' || F.widthOfTextAtSize(l + w, 13) > 440) { p.drawText(l, {x: 72, y, size: 13, font: F}); y -= 20; l = ''; } if (w !== '¶') l += w + ' '; } y -= 13; }
    p.drawText(String(i + 1), {x: 290, y: 50, size: 11, font: F});
  }
  const x = d.context, root = x.nextRef(), ids = refs.map(() => x.nextRef());
  refs.forEach(([t, r], i) => x.assign(ids[i], x.obj({Title: PDFHexString.fromText(t), Parent: root, Dest: [r, 'Fit'], ...(i ? {Prev: ids[i - 1]} : {}), ...(ids[i + 1] ? {Next: ids[i + 1]} : {})})));
  x.assign(root, x.obj({Type: 'Outlines', First: ids[0], Last: ids[5], Count: 6})); d.catalog.set(PDFName.of('Outlines'), root);
  const b = new Blob([await d.save()], {type: 'application/pdf'}), wave = (x0, x1, y, amp) => Array.from({length: 40}, (_, i) => [f(x0 + (x1 - x0) * i / 39), f(y + Math.sin(i * .55) * amp), f(.45 + .25 * Math.sin(i / 5))]);
  const at = Date.now(), notes = [
    {id: 'd1', page: 0, type: 'hl', color: '#ffe94d', size: 14, pts: [[74, 214, .5], [250, 214, .5], [410, 214, .5]]},
    {id: 'd2', page: 0, type: 'pen', color: '#1f3fd0', size: 2.2, pts: wave(74, 340, 111, 1.6)},
    {id: 'd3', page: 0, type: 'text', x: 330, y: 48, w: 200, size: 13, color: '#d0261f', text: 'Textfeld: hier tippe ich mit der Tastatur'},
    {id: 'd4', page: 0, type: 'note', x: 548, y: 214, text: 'Notiz: antippen, lesen, ändern.', time: at}];
  await openBlob(b, 'Beispieldokument', {id: 'demo', notes});
  await tx('files', 'readwrite', s => s.put(b, 'demo')).catch(() => {});
};

// ---------- Offline-Betrieb und Updates ----------
const offline = () => {
  if (!('serviceWorker' in navigator)) return;
  let wanted = false;
  const offer = w => toast('Eine neue Version ist da.', 0, ['Neu laden', async () => { wanted = true; document.activeElement?.blur?.(); closePop(); await save(); w.postMessage('activate'); }]);
  navigator.serviceWorker.addEventListener('controllerchange', () => wanted && location.reload());
  navigator.serviceWorker.register('sw.js').then(reg => {
    const watch = w => w?.addEventListener('statechange', () => w.state === 'installed' && navigator.serviceWorker.controller && offer(w));
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
    // Eine App auf dem Home-Bildschirm bleibt oft tagelang offen, deshalb beim Zurückkehren nachsehen
    document.addEventListener('visibilitychange', () => document.hidden || reg.update().catch(() => {}));
  }).catch(e => console.error(e));
};

window.app = {get doc() { return doc; }, get zoom() { return zoom; }, buildPdf, openBlob, goto, set, bar};
(async () => {
  bar();
  const last = (await tx('docs', 'readonly', s => s.getAll()).catch(() => [])).sort((a, b) => b.used - a.used)[0];
  const blob = last && await tx('files', 'readonly', s => s.get(last.id)).catch(() => null);
  if (blob) await openBlob(blob, last.name, last);
  if (!doc) await demo();
  offline(); // erst jetzt, sonst verdeckt das Öffnen des PDFs den Update-Hinweis
})();
}
