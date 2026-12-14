import { $, $$, api, clamp, esc, fmt, fmtDate, fmtSize, getJSON, LS, refreshThemeColors, shortPath, sleep, TC, toast, uid } from './core.js';
import { initI18n, LANG, t, trNode } from './i18n.js';
import { activeDockExports, bumpOvRev, CTX, pendingDelMap, RT, S } from './state.js';
import { applyTheme, closeAppSettings, initSettings, openAppSettings, saveSettings, settings } from './settings.js';
import { closeMenu, closeSettings, curPreset, initPresets, isAnimOut, isAudioOut, openSettings, outDims, presetSummary, refreshPreset } from './presets.js';
import { afterRenderClips, applyClipVisuals, initOverlays, refreshOverlaysBadge, renderAudioFxCard, renderClipColorCard, renderClipTransCard } from './overlays.js';
import { afterDrawRuler, initQueueTools, openSilenceModal } from './queue.js';
import { bootV2Extensions, initProjectControls, openProjectFile, renderWinShell } from './project.js';
import { getUpdateStatus, initUpdater, manualCheckUpdate, openUpdateModal } from './updater.js';

// ============================================================ media
function regMedia(m) {
  const ex = S.media[m.id];
  if (ex) return ex;
  m.thumbs = null; m.wave = null; m.proxy = false; m.poster = null;
  S.media[m.id] = m; S.byPath[m.path.toLowerCase()] = m.id;
  return m;
}
const probing = {};
async function ensureMedia(path, priority = false) {
  const id = S.byPath[path.toLowerCase()];
  if (id) return S.media[id];
  if (!probing[path]) probing[path] = api('/api/probe', {path, priority: !!priority}).then(regMedia).finally(() => delete probing[path]);
  return probing[path];
}
function loadFallbackThumbs(m) {
  const n = 4;
  m.thumbs = {n, imgs: new Array(n).fill(null)};
  for (let i = 0; i < n; i++) {
    const img = new Image();
    img.onload = () => { m.thumbs.imgs[i] = img; drawTL(); };
    img.src = `/api/thumb?id=${m.id}&i=${i}&n=${n}`;
  }
}
function loadMediaAssets(m) {
  if (m.assetsLoading || m.strip?.img || m.thumbs) return;
  m.assetsLoading = true;
  if (m.isAudio) { // sadece ses dosyası: küçük resim yok, dalga formu yeter
    m.thumbs = {n:1, imgs:[null]};
    const w = new Image(); w.onload = () => { m.wave = w; drawTL(); }; w.src = '/api/wave?id=' + m.id;
    return;
  }
  const n = clamp(Math.round(m.duration / 2.5), 8, 24);
  const tw = (m.width || 16) >= (m.height || 9) ? 160 : 90;
  const th = (m.width || 16) >= (m.height || 9) ? 90 : 160;
  m.strip = {n, img: null, tileW: tw, tileH: th};
  m.thumbs = {n: 1, imgs: [null]};
  const stripImg = new Image();
  stripImg.onload = () => {
    m.strip.img = stripImg;
    if (stripImg.naturalWidth >= n) m.strip.tileW = stripImg.naturalWidth / n;
    if (stripImg.naturalHeight > 0) m.strip.tileH = stripImg.naturalHeight;
    drawTL();
  };
  stripImg.onerror = () => loadFallbackThumbs(m);
  stripImg.src = `/api/strip?id=${m.id}&n=${n}`;
  if (m.hasAudio) {
    setTimeout(() => {
      if (!S.media[m.id]) return;
      const w = new Image(); w.onload = () => { m.wave = w; drawTL(); }; w.src = '/api/wave?id=' + m.id;
    }, 180);
  }
}
const mediaUrl = m => (m.proxy ? '/proxy/' : '/media/') + m.id;

// ============================================================ library
const thumbObserver = new IntersectionObserver(entries => {
  entries.forEach(e => { if (e.isIntersecting) { thumbObserver.unobserve(e.target); probeCard(e.target); } });
}, {root: $('#libGrid'), rootMargin: '200px'});
let probeActive = 0, probePauseUntil = 0, probeResumeT = null; const probeQueue = [];
function pauseLibProbes(ms = 1200) {
  probePauseUntil = Math.max(probePauseUntil, Date.now() + ms);
  clearTimeout(probeResumeT);
  probeResumeT = setTimeout(pumpProbe, ms + 30);
}
function probeCard(card) { probeQueue.push(card); pumpProbe(); }
function pumpProbe() {
  if (Date.now() < probePauseUntil) {
    clearTimeout(probeResumeT);
    probeResumeT = setTimeout(pumpProbe, Math.max(30, probePauseUntil - Date.now() + 20));
    return;
  }
  while (probeActive < 3 && probeQueue.length) {
    const card = probeQueue.shift(), f = card._f;
    probeActive++;
    ensureMedia(f.path).then(m => { f.m = m; fillCard(card); }).catch(e => { f.err = e.message; fillCard(card); })
      .finally(() => { probeActive--; pumpProbe(); });
  }
}
async function openFolder(path) {
  try {
    const r = await api('/api/folder', path ? {path} : {dir: S.lib.dir});
    if (r.cancelled) return;
    const extra = S.lib.files.filter(f => f.imported);
    if (r.dir !== S.lib.dir) $('#libGrid').scrollTop = 0;
    const rPaths = new Set(r.files.map(f => f.path.toLowerCase()));
    S.lib = {dir: r.dir, parent: r.parent, dirs: r.dirs || [], files: [...extra.filter(e => !rPaths.has(e.path.toLowerCase())), ...r.files]};
    LS.set('libdir', r.dir);
    renderLib();
  } catch (e) { if (path) { LS.set('libdir', null); renderLib(); } else alertModal('Klasör açılamadı', e.message); }
}
async function importFiles() {
  const r = await api('/api/pick_files', {dir: S.lib.dir}).catch(e => (alertModal('Hata', e.message), null));
  if (!r || !r.paths.length) return;
  addImported(r.paths.map(p => ({path:p, name:p.split(/[\\/]/).pop(), size:0, mtime:Date.now()/1000, imported:true})));
  toast(r.paths.length + ' video içe aktarıldı');
}
function addImported(list) {
  for (const f of list) if (!S.lib.files.some(x => x.path.toLowerCase() === f.path.toLowerCase())) S.lib.files.unshift(f);
  renderLib();
}
function renderLib() {
  const g = $('#libGrid');
  thumbObserver.disconnect();
  probeQueue.length = 0; // önceki çizimin kartları sırada beklemesin
  $('#libDir').style.display = S.lib.dir ? '' : 'none';
  $('#libDirText').textContent = S.lib.dir || '';
  $('#libDirText').title = S.lib.dir || '';
  const libCnt = $('#libCount');
  if (libCnt) {
    const n = S.lib.files.length;
    libCnt.textContent = n ? String(n) : '';
    libCnt.title = n ? `${n} ${t('medya dosyası')}` : '';
    libCnt.style.display = n ? '' : 'none';
  }
  $('#libUp').style.visibility = S.lib.parent ? 'visible' : 'hidden';
  const q = $('#libSearch').value.trim().toLocaleLowerCase('tr');
  const sort = $('#libSort').value;
  let files = S.lib.files.filter(f => !q || f.name.toLocaleLowerCase('tr').includes(q));
  const cmp = {new:(a,b)=>b.mtime-a.mtime, old:(a,b)=>a.mtime-b.mtime, name:(a,b)=>a.name.localeCompare(b.name,'tr',{numeric:true}), size:(a,b)=>b.size-a.size}[sort];
  files = [...files.filter(f => f.imported), ...files.filter(f => !f.imported).sort(cmp)];
  g.innerHTML = '';
  // klasörler: üst klasör + alt klasörler
  const dirs = (S.lib.dirs || []).filter(d => !q || d.name.toLocaleLowerCase('tr').includes(q));
  if (S.lib.dir && (S.lib.parent || dirs.length)) {
    const mk = (cls, icon, label, title, onopen, badge = '') => {
      const el = document.createElement('div');
      el.className = 'dcard ' + cls; el.title = title;
      el.innerHTML = `<span class="dico">${icon}</span><span class="dnm">${esc(label)}</span>${badge}`;
      el.onclick = onopen;
      return el;
    };
    const dirBadge = d => {
      if (typeof d.count !== 'number') return '';
      const n = d.count >= 9999 ? '9999+' : String(d.count);
      const tip = `${n} ${t('medya dosyası')}${d.subs ? ` · ${d.subs} ${t('alt klasör')}` : ''}`;
      return `<span class="dcnt${d.count ? '' : ' zero'}" title="${esc(tip)}">${n}</span>`;
    };
    const FOLDER = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M3 6a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
    const UP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    if (S.lib.parent) g.appendChild(mk('up', UP, 'Üst klasör', S.lib.parent, () => openFolder(S.lib.parent)));
    for (const d of dirs) {
      const el = mk('', FOLDER, d.name, d.path, () => openFolder(d.path), dirBadge(d));
      el.addEventListener('contextmenu', e => openDirCtx(e, d));
      g.appendChild(el);
    }
  }
  if (!S.lib.files.length && S.lib.dir && (S.lib.parent || dirs.length)) {
    g.insertAdjacentHTML('beforeend', '<div class="libempty" style="padding:20px 10px">Bu klasörde video ya da ses dosyası yok.</div>');
    return;
  }
  if (!S.lib.files.length) {
    g.innerHTML = `<div class="libempty"><div class="big"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>
      <b style="color:var(--text)">Klip klasörünü seç</b><p>OBS, ShadowPlay, Medal veya telefon<br>videolarının olduğu klasörü seç;<br>içindeki klipler burada listelenir.</p>
      <button class="btn primary" onclick="openFolder()">Klasör Seç</button></div>`;
    return;
  }
  if (!files.length) { g.insertAdjacentHTML('beforeend', '<div class="libempty">Sonuç yok</div>'); return; }
  const used = usedPaths();
  for (const f of files) {
    const lp = f.path.toLowerCase(), pdel = pendingDelMap.get(lp);
    const card = document.createElement('div');
    card.className = 'card' + (pdel ? ' pending-del' : ''); card.draggable = true; card._f = f;
    card.innerHTML = `<div class="th"><div class="spin"></div><span class="dur mono" style="display:none"></span>
      <button class="add" title="Timeline'a ekle"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M12 5v14M5 12h14"/></svg></button>
      ${used.has(lp) ? '<span class="used">✓</span>' : ''}
      ${pdel ? `<div class="pdelbadge"><span class="pdeltag"><i class="pdeldot"></i>${t('Silinecek')}</span><button type="button" data-cancel-pdel>${t('Vazgeç')}</button></div>` : ''}</div>
      <div class="nm" title="${esc(f.name)}">${esc(f.name)}</div><div class="meta">${f.mtime ? fmtDate(f.mtime) : ''}${f.size ? ' · ' + fmtSize(f.size) : ''}</div>`;
    if (pdel) card.querySelector('[data-cancel-pdel]').onclick = e => { e.stopPropagation(); cancelPendingDel(f.path); };
    card.querySelector('.add').onclick = e => { e.stopPropagation(); addToTimeline(f.path); };
    card.ondblclick = () => addToTimeline(f.path);
    card.onclick = e => selectLib(f, e);
    if (S.libMulti.has(f.path) || (S.libSel && S.libSel === f.path)) card.classList.add('sel');
    card.addEventListener('contextmenu', e => openCtx(e, f));
    card.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/x-klip', f.path);
      if (S.libMulti.has(f.path) && S.libMulti.size > 1) {
        e.dataTransfer.setData('text/x-klip-multi', JSON.stringify(selectedLibFiles().map(x => x.path)));
      }
      e.dataTransfer.effectAllowed = 'copy';
    });
    const th = card.querySelector('.th');
    th.insertAdjacentHTML('beforeend', '<span class="htime mono"></span><div class="hscrub"><i></i></div>');
    const hb = th.querySelector('.hscrub i'), ht = th.querySelector('.htime');
    th._gen = 0;
    th.addEventListener('mousemove', e => {
      if (!f.m || f.m.isAudio) return;
      const rect = th.getBoundingClientRect();
      const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const i = clamp(Math.floor(frac * 12), 0, 11);
      th._hover = true;
      th.classList.add('scrubbing');
      if (hb) hb.style.width = (frac * 100).toFixed(1) + '%';
      if (ht) ht.textContent = fmt(frac * f.m.duration, false);
      if (th._i !== i) {
        th._i = i;
        const u = `/api/thumb?id=${f.m.id}&i=${i}&n=12`;
        const cache = f.m._hthumbs || (f.m._hthumbs = {});
        if (cache[i] === true) {
          th.style.backgroundImage = `url(${u})`;
        } else {
          const gen = ++th._gen;
          if (!cache[i]) {
            const img = new Image();
            img.onload = () => {
              cache[i] = true;
              if (th._hover && th._gen === gen && th._i === i) th.style.backgroundImage = `url(${u})`;
            };
            img.onerror = () => { delete cache[i]; };
            cache[i] = img;
            img.src = u;
          } else if (cache[i] instanceof Image) {
            const prev = cache[i].onload;
            cache[i].onload = () => {
              prev && prev();
              if (th._hover && th._gen === gen && th._i === i) th.style.backgroundImage = `url(${u})`;
            };
          }
        }
      }
    });
    th.addEventListener('mouseleave', () => {
      th._hover = false;
      th._gen++;
      th.classList.remove('scrubbing');
      if (f.m && !f.m.isAudio) {
        th._i = -1;
        th.style.backgroundImage = `url(/api/thumb?id=${f.m.id}&i=0&n=1&hq=1)`;
      }
    });
    g.appendChild(card);
    if (f.m || f.err) fillCard(card); else thumbObserver.observe(card);
  }
  syncLibSelUI();
}
function fillCard(card) {
  const f = card._f, th = card.querySelector('.th');
  const sp = th.querySelector('.spin'); if (sp) sp.remove();
  if (f.err) { card.querySelector('.meta').textContent = 'Açılamadı'; card.querySelector('.meta').title = f.err; return; }
  const m = f.m;
  const d = th.querySelector('.dur'); d.style.display = ''; d.textContent = fmt(m.duration, false);
  if (m.isAudio) {
    th.classList.add('audio');
    th.style.backgroundImage = `url(/api/wave?id=${m.id})`;
    th.insertAdjacentHTML('afterbegin', '<span class="atag">♪ Ses</span>');
    card.querySelector('.meta').textContent = `${m.acodec || 'ses'} · ${fmtDate(f.mtime || m.mtime)}`;
    card.querySelector('.add').title = 'Ses şeridine ekle';
    return;
  }
  th.style.backgroundImage = `url(/api/thumb?id=${m.id}&i=0&n=1&hq=1)`;
  card.querySelector('.meta').textContent = `${m.height >= m.width ? m.width : m.height}p${Math.round(m.fps)} · ${fmtDate(f.mtime || m.mtime)}`;
  card.querySelector('.meta').title = `${m.width}×${m.height} · ${m.fps} fps · ${fmtSize(m.size)}${m.hasAudio ? '' : ' · sessiz'}`;
}
// Del tuşu son tıklanan yere uygulanır: kütüphanede seçili dosya → dosyayı sil, timeline → klibi sil
S.focus = 'tl'; S.libSel = null; S.libMulti = new Set();
const visibleLibCards = () => $$('#libGrid .card');
function selectedLibFiles() {
  const vis = visibleLibCards().map(c => c._f).filter(f => f && S.libMulti.has(f.path));
  return vis.length ? vis : S.lib.files.filter(f => S.libMulti.has(f.path));
}
function syncLibSelUI() {
  const valid = new Set(S.lib.files.map(f => f.path));
  for (const p of [...S.libMulti]) if (!valid.has(p)) S.libMulti.delete(p);
  if (S.libSel && !valid.has(S.libSel)) S.libSel = [...S.libMulti][0] || null;
  if (S.libSel && !S.libMulti.has(S.libSel)) S.libMulti.add(S.libSel);
  visibleLibCards().forEach(c => c.classList.toggle('sel', !!(c._f && S.libMulti.has(c._f.path))));
  const bar = $('#libSelBar');
  if (!bar) return;
  const selList = selectedLibFiles(), n = selList.length;
  if (n > 1) {
    bar.style.display = 'flex';
    bar.innerHTML = `<span class="cnt">${n} ${t('dosya seçili')}</span>
      <button class="btn sm primary" id="libSelAdd" title="${esc(t("Seçilenleri timeline'a ekle"))}">+ TL</button>
      <button class="btn sm danger" id="libSelDel">${t('Sil')}</button>
      <button class="btn sm" id="libSelClr" title="${esc(t('Seçimi temizle'))}">✕</button>`;
    $('#libSelAdd').onclick = addSelectedLibToTL;
    $('#libSelDel').onclick = () => trashFiles(selectedLibFiles());
    $('#libSelClr').onclick = clearLibSel;
  } else {
    bar.style.display = 'none';
    bar.innerHTML = '';
  }
}
function clearLibSel() { S.libMulti.clear(); S.libSel = null; syncLibSelUI(); }
function selectAllLib() {
  focusArea('lib');
  S.libMulti.clear();
  const cards = visibleLibCards();
  cards.forEach(c => { if (c._f) S.libMulti.add(c._f.path); });
  S.libSel = cards[0]?._f?.path || null;
  syncLibSelUI();
  if (S.libMulti.size) toast(S.libMulti.size + ' ' + t('dosya seçildi'));
}
async function addSelectedLibToTL() {
  const list = selectedLibFiles();
  if (!list.length) return;
  for (const f of list) await addToTimeline(f.path);
  if (list.length > 1) toast(list.length + ' ' + t("dosya timeline'a eklendi"));
}
function focusArea(a) {
  S.focus = a;
  if (a !== 'lib' && (S.libSel || S.libMulti.size)) clearLibSel();
}
function selectLib(f, ev = null) {
  focusArea('lib');
  if (ev && (ev.ctrlKey || ev.metaKey)) {
    if (S.libSel && !S.libMulti.has(S.libSel)) S.libMulti.add(S.libSel);
    if (S.libMulti.has(f.path)) {
      S.libMulti.delete(f.path);
      S.libSel = [...S.libMulti][0] || null;
    } else {
      S.libMulti.add(f.path);
      S.libSel = f.path;
    }
    syncLibSelUI();
    return;
  }
  if (ev && ev.shiftKey) {
    const cards = visibleLibCards();
    const idx = cards.findIndex(c => c._f === f);
    const anc = cards.findIndex(c => c._f && c._f.path === S.libSel);
    if (idx >= 0) {
      const i0 = anc >= 0 ? Math.min(anc, idx) : idx, i1 = anc >= 0 ? Math.max(anc, idx) : idx;
      for (let i = i0; i <= i1; i++) if (cards[i]._f) S.libMulti.add(cards[i]._f.path);
      S.libSel = f.path;
      syncLibSelUI();
      return;
    }
  }
  S.libMulti.clear();
  S.libMulti.add(f.path);
  S.libSel = f.path;
  syncLibSelUI();
}
{
  let libMq = null;
  const g = $('#libGrid');
  g.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.card, .dcard, .libempty')) return;
    focusArea('lib');
    const r = g.getBoundingClientRect();
    const x0 = e.clientX - r.left + g.scrollLeft, y0 = e.clientY - r.top + g.scrollTop;
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const base = additive ? new Set(S.libMulti) : new Set();
    if (!additive) { S.libMulti.clear(); S.libSel = null; syncLibSelUI(); }
    libMq = {x0, y0, base, moved: false, el: null};
    g.setPointerCapture(e.pointerId);
  });
  g.addEventListener('pointermove', e => {
    if (!libMq) return;
    const r = g.getBoundingClientRect();
    const x = clamp(e.clientX - r.left + g.scrollLeft, 0, g.scrollWidth);
    const y = clamp(e.clientY - r.top + g.scrollTop, 0, g.scrollHeight);
    if (!libMq.moved && Math.hypot(x - libMq.x0, y - libMq.y0) < 5) return;
    if (!libMq.moved) {
      libMq.moved = true;
      const box = document.createElement('div');
      box.id = 'libMarquee';
      g.appendChild(box);
      libMq.el = box;
    }
    const x1 = Math.min(libMq.x0, x), x2 = Math.max(libMq.x0, x);
    const y1 = Math.min(libMq.y0, y), y2 = Math.max(libMq.y0, y);
    libMq.el.style.display = 'block';
    libMq.el.style.left = x1 + 'px'; libMq.el.style.top = y1 + 'px';
    libMq.el.style.width = (x2 - x1) + 'px'; libMq.el.style.height = (y2 - y1) + 'px';
    const next = new Set(libMq.base);
    visibleLibCards().forEach(card => {
      const cr = card.getBoundingClientRect();
      const cx1 = cr.left - r.left + g.scrollLeft, cx2 = cx1 + cr.width;
      const cy1 = cr.top - r.top + g.scrollTop, cy2 = cy1 + cr.height;
      if (x2 >= cx1 && x1 <= cx2 && y2 >= cy1 && y1 <= cy2 && card._f) next.add(card._f.path);
    });
    S.libMulti = next;
    S.libSel = [...next][0] || null;
    syncLibSelUI();
  });
  const endLibMq = () => {
    if (!libMq) return;
    libMq.el?.remove();
    libMq = null;
  };
  g.addEventListener('pointerup', endLibMq);
  g.addEventListener('pointercancel', endLibMq);
}
$('#btnFolder').onclick = () => openFolder();
$('#btnFiles').onclick = importFiles;
$('#libSearch').oninput = renderLib;
$('#libSort').onchange = () => { LS.set('libsort', $('#libSort').value); renderLib(); };
$('#libRefresh').onclick = () => S.lib.dir && openFolder(S.lib.dir);
$('#libUp').onclick = () => S.lib.parent && openFolder(S.lib.parent);
$('#libGrid').addEventListener('mouseup', e => { if (e.button === 3 && S.lib.parent) openFolder(S.lib.parent); }); // fare "geri" tuşu
$('#libOpenDir').onclick = () => S.lib.dir && api('/api/reveal', {path:S.lib.dir});

// ============================================================ timeline model
const DEFK = () => ({z:1, cx:.5, cy:.5});
const cdur = c => (c.out - c.in) / c.speed;
function transOverlap(i) {
  const c = S.clips[i], p = S.clips[i - 1];
  if (!c || !p || !c.trans || !c.trans.type || c.trans.type === 'none') return 0;
  return Math.min(c.trans.dur || 0.5, cdur(p) * 0.45, cdur(c) * 0.45);
}
const total = () => S.clips.reduce((a, c, i) => a + cdur(c) - transOverlap(i), 0);
let dragState = null;
function starts() {
  const r = []; let t = 0;
  S.clips.forEach((c, i) => {
    if (i > 0) t -= transOverlap(i);
    if (dragState && dragState.type === 'trimL' && dragState.uid === c.uid) t += (c.in - dragState.origIn) / c.speed;
    r.push(t); t += cdur(c);
  });
  return r;
}
function clipAt(T) {
  const st = starts();
  for (let i = 0; i < S.clips.length; i++) {
    const end = st[i] + cdur(S.clips[i]) - (i + 1 < S.clips.length ? transOverlap(i + 1) : 0);
    if (T < end - 1e-6) return {i, c:S.clips[i], start:st[i], local:Math.max(0, T - st[i])};
  }
  const i = S.clips.length - 1;
  return i < 0 ? null : {i, c:S.clips[i], start:st[i], local:cdur(S.clips[i])};
}
const selClip = () => S.clips.find(c => c.uid === S.sel) || null;
const selIndex = () => S.clips.findIndex(c => c.uid === S.sel);
const isSel = uid => !!uid && (S.sel === uid || S.multi.has(uid));
const selectedVideos = () => S.clips.filter(c => isSel(c.uid));
const selectedAudios = () => S.aclips.filter(a => isSel(a.uid));
const selectedCount = () => selectedVideos().length + selectedAudios().length;
function setSingleSel(uid, part = 'v') { S.multi.clear(); if (uid) S.multi.add(uid); S.sel = uid || null; S.selPart = part; }
function clearSel() { S.multi.clear(); S.sel = null; }
function selectAllTL() {
  S.multi.clear();
  S.clips.forEach(c => S.multi.add(c.uid));
  S.aclips.forEach(a => S.multi.add(a.uid));
  S.sel = S.clips[0]?.uid || S.aclips[0]?.uid || null;
  S.selPart = 'v';
  renderClips(); renderInsp(); updateUI();
  if (S.multi.size) toast(S.multi.size + ' ' + t('klip seçildi'));
}
function canvasDims() {
  const c0 = S.clips[0], m = c0 ? S.media[c0.id] : null;
  const w = m ? m.width : 1920, h = m ? m.height : 1080;
  if (S.aspect === 'orig') return [w, h];
  const [rw, rh] = S.aspect.split(':').map(Number), short = Math.min(w, h);
  const ev = v => Math.round(v/2)*2;
  return rw >= rh ? [ev(short*rw/rh), ev(short)] : [ev(short), ev(short*rh/rw)];
}
function baseFps() { let f = 0; for (const c of S.clips) if (S.media[c.id]) f = Math.max(f, S.media[c.id].fps); return Math.round((f || 30)*1000)/1000; }

async function addToTimeline(path, index, opt = {}) {
  if (pendingDelMap.has(path.toLowerCase()) || trashingPaths.has(path.toLowerCase())) return toast('Bu dosya dışa aktarma bitince silinmek üzere zaten bekliyor');
  pauseLibProbes(1500);
  let m;
  try { m = await ensureMedia(path, true); } catch (e) { return alertModal('Dosya eklenemedi', e.message); }
  if (m.isAudio || opt.asAudio) {
    loadMediaAssets(m);
    return addAudioClip(m, opt.start ?? S.T, opt.lane);
  }
  pushUndo();
  const c = {uid:uid(), id:m.id, in:0, out:m.duration, speed:1, volume:1, mute:false, k0:DEFK(), k1:null, ease:true};
  if (index == null || index > S.clips.length) index = S.clips.length;
  S.clips.splice(index, 0, c);
  setSingleSel(c.uid, 'v');
  // birden fazla ses izi (ör. ShadowPlay: oyun + mikrofon): ek izler kendi katmanlarına, videoya bağlı gelir
  const nt = m.audioTracks || 1;
  if (nt > 1) {
    const st = starts()[index];
    for (let t = 1; t < nt; t++) {
      const a = {uid:uid(), id:m.id, in:c.in, out:c.out, speed:1, start:st, volume:1, mute:false, fadeIn:0, fadeOut:0,
        track:t, link:c.uid, lin:c.in, lout:c.out, shift:0, lane:0};
      a.lane = freeLane(a.start, adur(a));
      S.aclips.push(a);
    }
  }
  const wasEmpty = S.clips.length === 1;
  changed();
  if (wasEmpty) fitZoom();
  seekT(starts()[index]);
  // Önce önizleme videosu ilk karesini yüklesin, hemen ardından zaman çizelgesi şeridi ve dalga formu gelsin
  let startedAssets = false;
  const kickAssets = () => { if (!startedAssets) { startedAssets = true; loadMediaAssets(m); } };
  const v = vids[act];
  if (v && v.dataset.mid === m.id && v.readyState >= 2) kickAssets();
  else {
    if (v) {
      v.addEventListener('loadeddata', kickAssets, {once: true});
      v.addEventListener('error', kickAssets, {once: true});
    }
    setTimeout(kickAssets, 260);
  }
  toast(nt > 1 ? `Eklendi: ${m.name} — ${nt} ses izi ayrı katmanlarda` : 'Eklendi: ' + m.name);
}
function addAudioClip(m, start, lane) {
  if (!m.hasAudio) return toast('Bu dosyada ses yok');
  pushUndo();
  const a = {uid:uid(), id:m.id, in:0, out:m.duration, speed:1, start:Math.max(0, start), volume:1, mute:false, fadeIn:0, fadeOut:0, link:null, lane:0};
  a.lane = lane != null && laneFree(lane, a.start, adur(a)) ? lane : freeLane(a.start, adur(a));
  S.aclips.push(a); setSingleSel(a.uid, 'a');
  const wasEmpty = !S.clips.length && S.aclips.length === 1;
  changed(); if (wasEmpty) fitZoom();
  toast('Ses şeridine eklendi: ' + m.name);
}

// ============================================================ undo / persist
const snap = () => JSON.stringify({clips:S.clips, aclips:S.aclips, overlays:S.overlays, subtitle:S.subtitle, markers:S.markers, sel:S.sel, aspect:S.aspect, bg:S.bg});
function pushUndo() { S.undo.push(snap()); if (S.undo.length > 300) S.undo.shift(); S.redo = []; }
function restore(s) { const o = JSON.parse(s); S.clips = o.clips; S.aclips = o.aclips || []; S.overlays = o.overlays || []; S.subtitle = o.subtitle || null; S.markers = o.markers || []; setSingleSel(o.sel, 'v'); S.aspect = o.aspect; S.bg = o.bg; bumpOvRev(); refreshOverlaysBadge(); changed(); seekT(S.T); }
function undo() { if (!S.undo.length) return; S.redo.push(snap()); restore(S.undo.pop()); toast('Geri alındı'); }
function redo() { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); toast('Yinelendi'); }
let saveT;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => LS.set('project', {aspect:S.aspect, bg:S.bg,
    overlays:S.overlays, subtitle:S.subtitle ? {path:S.subtitle.path, name:S.subtitle.name, fontSize:S.subtitle.fontSize || 22} : null, markers:S.markers,
    clips:S.clips.filter(c => S.media[c.id]).map(c => ({...c, path:S.media[c.id].path})),
    aclips:S.aclips.filter(a => S.media[a.id]).map(a => ({...a, path:S.media[a.id].path}))}), 300);
}
// proje süresi: video varsa videonun süresi, yoksa ses şeritlerinin sonu
const projDur = () => S.clips.length ? total() : aTotal();
function changed() {
  syncLinked();
  S.T = clamp(S.T, 0, projDur());
  const valid = new Set([...S.clips.map(c => c.uid), ...S.aclips.map(a => a.uid)]);
  for (const u of [...S.multi]) if (!valid.has(u)) S.multi.delete(u);
  if (S.sel && !valid.has(S.sel)) S.sel = [...S.multi][0] || null;
  if (S.sel && !S.multi.has(S.sel)) S.multi.add(S.sel);
  layoutTL(); renderInsp(); updateUI(); layoutFrame(); persist(); refreshPreset();
  renderLibUsed();
}
const usedPaths = () => new Set([...S.clips, ...S.aclips].map(c => S.media[c.id]?.path.toLowerCase()));
function renderLibUsed() {
  const used = usedPaths();
  $$('#libGrid .card').forEach(card => {
    const has = used.has(card._f.path.toLowerCase()), u = card.querySelector('.used');
    if (has && !u) card.querySelector('.th').insertAdjacentHTML('beforeend', '<span class="used">✓</span>');
    if (!has && u) u.remove();
  });
}

// ============================================================ edit ops
const minLen = c => Math.max(0.05, 1 / (S.media[c.id]?.fps || 30));
function kAt(c, local) {
  if (!c.k1) return c.k0;
  let p = clamp(local / cdur(c), 0, 1);
  if (c.ease) p = p < .5 ? 2*p*p : 1 - Math.pow(-2*p + 2, 2)/2;
  return {z:c.k0.z + (c.k1.z - c.k0.z)*p, cx:c.k0.cx + (c.k1.cx - c.k0.cx)*p, cy:c.k0.cy + (c.k1.cy - c.k0.cy)*p};
}
// ---------- ayrılmış sesin videoyla senkronu
// Bağlı ses (a.link), video parçasının kaynak zamanına göre konumlanır:
//   başlangıç = videonun timeline başı + (a.in - c.in)/hız + a.shift (elle kaydırma)
// Videonun kenarıyla aynı yerden başlayan/biten ses, video o kenardan kırpılınca birlikte kırpılır.
function syncLinked(opts) {
  if (!S.aclips.some(a => a.link)) return;
  const dragging = !!(opts && opts.dragging);
  const st = starts();
  const dead = new Set();
  for (const a of S.aclips) {
    if (!a.link) continue;
    const i = S.clips.findIndex(c => c.uid === a.link);
    if (i < 0) { a.link = null; continue; }
    const c = S.clips[i];
    if (a.lin == null) { a.lin = c.in; a.lout = c.out; }
    const noShift = Math.abs(a.shift || 0) < 0.01;
    if (!dragging) {
      if (Math.abs(a.in - a.lin) < 0.025) a.in = c.in;
      if (Math.abs(a.out - a.lout) < 0.025) a.out = c.out;
    }
    if (noShift) {
      if (a.in < c.in) a.in = c.in;
      if (a.out > c.out) a.out = c.out;
    }
    if (a.out - a.in < 0.04) {
      if (!dragging && noShift) { dead.add(a.uid); continue; }
      a.in = Math.max(0, a.out - 0.04);
    }
    if (!dragging) { a.lin = c.in; a.lout = c.out; }
    a.speed = c.speed;
    a.start = st[i] + (a.in - c.in)/c.speed + (a.shift || 0);
    if (a.start < 0) { a.in = Math.min(a.in - a.start*a.speed, a.out - 0.04); a.start = 0; }
  }
  if (dead.size) S.aclips = S.aclips.filter(a => !dead.has(a.uid));
  // senkron kayması aynı şeritte çakışma yarattıysa sonrakini başka şeride al
  [...S.aclips].sort((x, y) => x.start - y.start).forEach(a => { if (!laneFree(a.lane, a.start, adur(a), a.uid)) a.lane = freeLane(a.start, adur(a), a.uid); });
  compactLanes();
}
function linkBase(a) { // elle kaydırma hariç senkron başlangıç
  const i = S.clips.findIndex(c => c.uid === a.link); if (i < 0) return null;
  const c = S.clips[i]; return starts()[i] + (a.in - c.in)/c.speed;
}
// seçili ses klibi imlecin altındaysa işlemler ona uygulanır
function audioAtPlayhead() { const a = selA(); return a && S.T > a.start + 0.05 && S.T < aend(a) - 0.05 ? a : null; }
function splitAudio(a) {
  const src = a.in + (S.T - a.start)*a.speed;
  pushUndo();
  const b = JSON.parse(JSON.stringify(a));
  b.uid = uid(); b.in = src; b.start = S.T; b.fadeIn = 0;
  a.out = src; a.fadeOut = 0;
  if (a.link) { b.lin = -1; a.lout = -1; } // sadece ortadaki kesim kenarı videoyu izlemez; dış kenarlar bağlı kalır
  S.aclips.push(b); setSingleSel(b.uid, 'a'); changed(); syncAudio(); toast('Ses bölündü');
}
function split() {
  const sa = audioAtPlayhead(); if (sa) return splitAudio(sa);
  if (selA()) return toast('İmleç seçili ses klibinin üzerinde değil');
  const a = clipAt(S.T); if (!a) return;
  const {i, c, local} = a, src = c.in + local*c.speed;
  if (src - c.in < minLen(c) || c.out - src < minLen(c)) return toast('Klibin kenarına çok yakın');
  pushUndo();
  const mid = {...kAt(c, local)};
  // Derin kopya: fx, k0, k1, trans gibi nesneler iki parça arasında paylaşılmaz
  const c1 = JSON.parse(JSON.stringify(c));
  c1.out = src;
  c1.k1 = c.k1 ? {...mid} : null;
  const c2 = JSON.parse(JSON.stringify(c));
  c2.uid = uid();
  c2.in = src;
  c2.k0 = c.k1 ? {...mid} : {...c.k0};
  c2.k1 = c.k1 ? {...c.k1} : null;
  c2.trans = {type: 'none', dur: 0.5};
  // bağlı ayrılmış / mikrofon sesleri de aynı noktadan bölünür; ikinci parça yeni video parçasına bağlanır
  for (const la of S.aclips.filter(x => x.link === c.uid)) {
    if (la.in < src - 0.01 && la.out > src + 0.01) {
      const b = JSON.parse(JSON.stringify(la));
      b.uid = uid(); b.in = src; b.fadeIn = 0; b.link = c2.uid; b.lin = src; b.lout = la.lout;
      b.start = la.start + (src - la.in)/la.speed;
      la.out = src; la.fadeOut = 0; la.lout = src;
      S.aclips.push(b);
    } else if (la.in >= src - 0.01) {
      la.link = c2.uid;
      la.lin = Math.abs(la.in - src) < 0.025 ? src : c2.in;
      la.lout = c2.out;
    } else {
      la.lout = Math.abs(la.out - (la.lout ?? c.out)) < 0.025 ? src : la.lout;
    }
  }
  S.clips.splice(i, 1, c1, c2); setSingleSel(c2.uid, 'v'); changed(); syncAudio(); toast('Bölündü');
}
function canMergeTwoVideos(a, b) {
  if (!a || !b) return false;
  if (a.id !== b.id) return false;
  if (Math.abs((a.speed || 1) - (b.speed || 1)) > 1e-4) return false;
  return b.in >= a.out - 0.08 && b.out > a.in + 0.05;
}
function canMergeTwoAudios(a, b) {
  if (!a || !b) return false;
  if (a.id !== b.id) return false;
  if ((a.track || 0) !== (b.track || 0)) return false;
  if (Math.abs((a.speed || 1) - (b.speed || 1)) > 1e-4) return false;
  if ((a.link || null) !== (b.link || null)) return false;
  return b.in >= a.out - 0.08 && Math.abs(b.start - aend(a)) <= 0.35;
}
function mergeVideoIndices(indices) {
  const idxs = [...new Set(indices)].sort((a, b) => a - b);
  if (idxs.length < 2) return false;
  for (let k = 1; k < idxs.length; k++) {
    if (idxs[k] !== idxs[k - 1] + 1) return false;
    if (!canMergeTwoVideos(S.clips[idxs[k - 1]], S.clips[idxs[k]])) return false;
  }
  const group = idxs.map(k => S.clips[k]);
  let hadGap = false;
  for (let k = 1; k < group.length; k++) if (group[k].in - group[k - 1].out > 0.08) hadGap = true;
  pushUndo();
  const first = group[0], last = group[group.length - 1];
  const merged = JSON.parse(JSON.stringify(first));
  merged.out = last.out;
  if (last.k1) merged.k1 = JSON.parse(JSON.stringify(last.k1));
  const uids = new Set(group.map(c => c.uid));
  // Bağlı ses parçalarını (mikrofon / ayrılmış ses) track bazında tek parçada birleştir
  const linkedByTrack = new Map();
  const linkedAll = S.aclips.filter(a => uids.has(a.link));
  for (const a of linkedAll) {
    const tk = a.track || 0;
    if (!linkedByTrack.has(tk)) linkedByTrack.set(tk, []);
    linkedByTrack.get(tk).push(a);
  }
  S.aclips = S.aclips.filter(a => !uids.has(a.link));
  for (const [, list] of linkedByTrack) {
    list.sort((x, y) => x.in - y.in);
    const a0 = JSON.parse(JSON.stringify(list[0]));
    const aLast = list[list.length - 1];
    a0.in = Math.min(...list.map(x => x.in));
    a0.out = Math.max(...list.map(x => x.out));
    a0.fadeOut = aLast.fadeOut || 0;
    a0.link = merged.uid;
    a0.lin = merged.in;
    a0.lout = merged.out;
    S.aclips.push(a0);
  }
  S.clips.splice(idxs[0], idxs.length, merged);
  setSingleSel(merged.uid, 'v');
  changed(); seekT(S.T);
  toast(hadGap ? 'Klipler birleştirildi (aradaki kesik kısım geri eklendi)' : 'Klipler birleştirildi');
  return true;
}
function mergeAudioList(list) {
  const arr = [...list].sort((x, y) => x.start - y.start || x.in - y.in);
  if (arr.length < 2) return false;
  for (let k = 1; k < arr.length; k++) if (!canMergeTwoAudios(arr[k - 1], arr[k])) return false;
  pushUndo();
  const first = arr[0], last = arr[arr.length - 1];
  const merged = JSON.parse(JSON.stringify(first));
  merged.out = last.out;
  merged.fadeOut = last.fadeOut || 0;
  merged.lout = last.lout;
  const uids = new Set(arr.map(a => a.uid));
  S.aclips = S.aclips.filter(a => !uids.has(a.uid));
  S.aclips.push(merged);
  setSingleSel(merged.uid, 'a');
  changed(); syncAudio();
  toast('Ses klipleri birleştirildi');
  return true;
}
function getMergeCandidate() {
  const vSel = selectedVideos(), aSel = selectedAudios();
  if (vSel.length >= 2) {
    const idxs = vSel.map(c => S.clips.indexOf(c)).filter(i => i >= 0).sort((a, b) => a - b);
    if (idxs.length >= 2 && idxs.every((v, k) => k === 0 || (v === idxs[k - 1] + 1 && canMergeTwoVideos(S.clips[idxs[k - 1]], S.clips[v])))) {
      return {kind: 'v', idxs};
    }
    return null;
  }
  if (aSel.length >= 2 && !vSel.length) {
    const arr = [...aSel].sort((x, y) => x.start - y.start || x.in - y.in);
    if (arr.every((a, k) => k === 0 || canMergeTwoAudios(arr[k - 1], a))) return {kind: 'a', list: arr};
    return null;
  }
  const idx = selIndex();
  if (idx >= 0 && !selA()) {
    if (idx + 1 < S.clips.length && canMergeTwoVideos(S.clips[idx], S.clips[idx + 1])) return {kind: 'v', idxs: [idx, idx + 1]};
    if (idx - 1 >= 0 && canMergeTwoVideos(S.clips[idx - 1], S.clips[idx])) return {kind: 'v', idxs: [idx - 1, idx]};
    return null;
  }
  const sa = selA();
  if (sa) {
    const next = S.aclips.find(o => o !== sa && canMergeTwoAudios(sa, o));
    if (next) return {kind: 'a', list: [sa, next]};
    const prev = S.aclips.find(o => o !== sa && canMergeTwoAudios(o, sa));
    if (prev) return {kind: 'a', list: [prev, sa]};
  }
  return null;
}
function mergeClips() {
  const cand = getMergeCandidate();
  if (!cand) return toast('Birleştirmek için aynı videonun ardışık kesilmiş parçalarını seçin');
  if (cand.kind === 'v') mergeVideoIndices(cand.idxs);
  else mergeAudioList(cand.list);
}
function trimLeft() {
  const sa = audioAtPlayhead();
  if (sa) { pushUndo(); sa.in += (S.T - sa.start)*sa.speed; sa.start = S.T; sa.fadeIn = 0; changed(); return toast('Ses solu kırpıldı'); }
  const a = clipAt(S.T); if (!a) return;
  const {c, local, start} = a, src = c.in + local*c.speed;
  if (c.out - src < minLen(c) || local < 1e-3) return toast('Burada kırpılamaz');
  pushUndo(); c.in = src; setSingleSel(c.uid, 'v'); changed(); seekT(start); toast('Sol kırpıldı');
}
function trimRight() {
  const sa = audioAtPlayhead();
  if (sa) { pushUndo(); sa.out = sa.in + (S.T - sa.start)*sa.speed; sa.fadeOut = 0; changed(); return toast('Ses sağı kırpıldı'); }
  const a = clipAt(S.T); if (!a) return;
  const {c, local} = a, src = c.in + local*c.speed;
  if (src - c.in < minLen(c)) return toast('Burada kırpılamaz');
  pushUndo(); c.out = src; setSingleSel(c.uid, 'v'); changed(); toast('Sağ kırpıldı');
}
function delClip() {
  if (selectedCount() > 1) {
    pushUndo();
    const vUids = new Set(selectedVideos().map(c => c.uid));
    const aUids = new Set(selectedAudios().map(a => a.uid));
    const n = vUids.size + aUids.size;
    S.clips = S.clips.filter(c => !vUids.has(c.uid));
    for (const a of S.aclips) {
      if (aUids.has(a.uid) && a.link && !a.track && !vUids.has(a.link)) {
        const lc = S.clips.find(c => c.uid === a.link);
        if (lc) lc.detached = true;
      }
    }
    S.aclips = S.aclips.filter(a => !aUids.has(a.uid) && !vUids.has(a.link));
    compactLanes(); clearSel(); changed(); seekT(Math.min(S.T, projDur()));
    return toast(n + ' ' + t('klip silindi'));
  }
  const vc = selClip();
  if (vc && S.selPart === 'a' && !selA()) { // video sesi seçiliyse: klibi değil, sesini kapat
    if (vc.mute || vc.detached) return toast('Video sesi zaten kapalı');
    pushUndo(); vc.mute = true; changed(); seekT(S.T); return toast('Video sesi kapatıldı (Ctrl+Z ile geri al)');
  }
  const sa = selA();
  if (sa) {
    pushUndo(); S.aclips = S.aclips.filter(a => a !== sa);
    // Yalnızca ayrılmış video sesi (track 0) silinince video sessiz kalır; mikrofon (track>=1) silinince oyun sesi etkilenmez
    const lc = sa.link && !sa.track && S.clips.find(c => c.uid === sa.link);
    if (lc) lc.detached = true;
    compactLanes(); clearSel(); changed(); return toast('Ses klibi silindi');
  }
  let i = selIndex(); if (i < 0) { const a = clipAt(S.T); if (!a) return; i = a.i; }
  pushUndo();
  const st = starts()[i];
  const [gone] = S.clips.splice(i, 1);
  const linked = S.aclips.filter(a => a.link === gone.uid);
  S.aclips = S.aclips.filter(a => a.link !== gone.uid); // ayrılmış sesi de birlikte gider
  compactLanes();
  setSingleSel(S.clips[Math.min(i, S.clips.length-1)]?.uid || null, 'v');
  changed(); seekT(Math.min(st, projDur())); toast(linked.length ? 'Klip ve ayrılmış sesi silindi' : 'Klip silindi');
}
function dupClip() {
  if (selectedCount() > 1) {
    pushUndo();
    const vSel = selectedVideos();
    const aSel = selectedAudios();
    const vUids = new Set(vSel.map(c => c.uid));
    const newUids = [];
    if (vSel.length) {
      const lastIdx = S.clips.reduce((mx, c, idx) => vUids.has(c.uid) ? idx : mx, -1);
      const clones = vSel.map(src => {
        const clone = JSON.parse(JSON.stringify(src));
        clone.uid = uid();
        newUids.push(clone.uid);
        for (const la of S.aclips.filter(a => a.link === src.uid)) {
          const na = {...la, uid: uid(), link: clone.uid};
          na.lane = freeLane(na.start, adur(na));
          S.aclips.push(na);
        }
        return clone;
      });
      S.clips.splice(lastIdx + 1, 0, ...clones);
    }
    for (const sa of aSel) {
      if (sa.link && vUids.has(sa.link)) continue;
      const b = {...sa, uid: uid(), start: aend(sa), link: null};
      b.lane = laneFree(sa.lane, b.start, adur(b)) ? sa.lane : freeLane(b.start, adur(b));
      S.aclips.push(b);
      newUids.push(b.uid);
    }
    S.multi = new Set(newUids); S.sel = newUids[0] || null; S.selPart = vSel.length ? 'v' : 'a';
    changed();
    return toast(newUids.length + ' ' + t('klip çoğaltıldı'));
  }
  const sa = selA();
  if (sa) {
    pushUndo();
    const b = {...sa, uid:uid(), start:aend(sa), link:null};
    b.lane = laneFree(sa.lane, b.start, adur(b)) ? sa.lane : freeLane(b.start, adur(b));
    S.aclips.push(b); setSingleSel(b.uid, 'a'); changed(); return toast('Ses klibi çoğaltıldı');
  }
  let i = selIndex(); if (i < 0) { const a = clipAt(S.T); if (!a) return; i = a.i; }
  pushUndo();
  const c = JSON.parse(JSON.stringify(S.clips[i])); c.uid = uid();
  for (const a of S.aclips.filter(a => a.link === S.clips[i].uid)) S.aclips.push({...a, uid:uid(), link:c.uid, lane:a.lane}); // ayrılmış sesi de çoğalt
  S.clips.splice(i+1, 0, c); setSingleSel(c.uid, 'v'); changed(); seekT(starts()[i+1]); toast('Çoğaltıldı');
}
function clearTL() {
  if (!S.clips.length && !S.aclips.length) return;
  pushUndo(); S.clips = []; S.aclips = []; clearSel(); S.T = 0; changed(); seekT(0); toast('Timeline temizlendi (Ctrl+Z ile geri al)');
}
function moveClip(from, to) {
  if (to > from) to--;
  if (to === from) return;
  pushUndo();
  const [c] = S.clips.splice(from, 1); S.clips.splice(to, 0, c); setSingleSel(c.uid, 'v');
  changed(); seekT(S.T); // zaman çubuğu yerinde kalır
}

// ============================================================ preview engine
const vids = [$('#vA'), $('#vB')];
let act = 0, curIdx = -1, prepFor = null;
const frame = $('#frame'), bgc = $('#bgc'), bgx = bgc.getContext('2d');
function setSrc(v, m) { const u = mediaUrl(m); if (v.dataset.u !== u) { v.dataset.u = u; v.dataset.mid = m.id; v.src = u; } }
let gainCtx = null, masterGain = null, monitorGain = null, vuSplitter = null, vuAnL = null, vuAnR = null;
let vuBufL = null, vuBufR = null;
let vuPeakL = 0, vuPeakR = 0, vuHoldL = 0, vuHoldR = 0, vuHoldTL = 0, vuHoldTR = 0, vuClipUntil = 0;
let vuLastDbTxt = '', vuLastClip = false;
let lastPreviewVol = S.previewVol > 0 ? S.previewVol : 1;
const gainNodes = new WeakMap();
function ensureGainCtx() {
  if (!gainCtx && (window.AudioContext || window.webkitAudioContext)) {
    try {
      gainCtx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = gainCtx.createGain();
      masterGain.channelCount = 2;
      masterGain.channelCountMode = 'explicit';
      masterGain.channelInterpretation = 'speakers';
      monitorGain = gainCtx.createGain();
      monitorGain.gain.value = S.previewMuted ? 0 : S.previewVol;
      masterGain.connect(monitorGain);
      monitorGain.connect(gainCtx.destination);
      vuSplitter = gainCtx.createChannelSplitter(2);
      vuAnL = gainCtx.createAnalyser(); vuAnL.fftSize = 1024; vuAnL.smoothingTimeConstant = 0;
      vuAnR = gainCtx.createAnalyser(); vuAnR.fftSize = 1024; vuAnR.smoothingTimeConstant = 0;
      vuBufL = new Float32Array(vuAnL.fftSize);
      vuBufR = new Float32Array(vuAnR.fftSize);
      masterGain.connect(vuSplitter);
      vuSplitter.connect(vuAnL, 0);
      vuSplitter.connect(vuAnR, 1);
    } catch {}
  }
  if (gainCtx && gainCtx.state === 'suspended') gainCtx.resume().catch(() => {});
  return gainCtx;
}
let audioWarmedUp = false;
function warmupAudioSession() {
  if (audioWarmedUp) return;
  const ctx = ensureGainCtx();
  if (!ctx) return;
  const fire = () => {
    if (audioWarmedUp || ctx.state !== 'running') return;
    audioWarmedUp = true;
    try {
      const buf = ctx.createBuffer(2, Math.max(1, Math.round(ctx.sampleRate * 0.05)), ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {}
  };
  if (ctx.state === 'running') fire();
  else ctx.resume().then(fire).catch(() => {});
}
const elemSources = new WeakMap();
const gateAnalyzers = new WeakMap();
function liveGateGain(el, obj) {
  if (!obj || !obj.gate || !S.playing) return 1;
  const ctx = gainCtx, src = elemSources.get(el);
  if (!ctx || !src) return 1;
  let st = gateAnalyzers.get(el);
  if (!st) {
    try {
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0;
      src.connect(an);
      st = {an, buf: new Float32Array(an.fftSize), env: 1};
      gateAnalyzers.set(el, st);
    } catch { return 1; }
  }
  st.an.getFloatTimeDomainData(st.buf);
  let peak = 0;
  for (let i = 0; i < st.buf.length; i++) { const v = Math.abs(st.buf[i]); if (v > peak) peak = v; }
  const thr = Math.pow(10, clamp(obj.gateDb ?? -38, -70, -10) / 20);
  const target = peak >= thr ? 1 : 0.002;
  st.env = target > st.env ? st.env + (target - st.env) * 0.65 : st.env * 0.86 + target * 0.14;
  return st.env < 0.01 ? 0 : st.env;
}
function setElemVol(el, vol) {
  const v = clamp(vol, 0, 2);
  const ctx = gainCtx || ensureGainCtx();
  if (!ctx || !masterGain) { el.volume = clamp(v * (S.previewMuted ? 0 : S.previewVol), 0, 1); return; }
  let g = gainNodes.get(el);
  if (!g) {
    try {
      const src = ctx.createMediaElementSource(el);
      g = ctx.createGain();
      src.connect(g);
      g.connect(masterGain);
      gainNodes.set(el, g);
      elemSources.set(el, src);
    } catch { el.volume = clamp(v * (S.previewMuted ? 0 : S.previewVol), 0, 1); return; }
  }
  el.volume = 1;
  g.gain.value = v;
}
function applyPreviewVolume() {
  const eff = S.previewMuted ? 0 : clamp(S.previewVol, 0, 1);
  if (monitorGain) monitorGain.gain.value = eff;
  const pct = Math.round(eff * 100);
  const sl = $('#pVol');
  if (sl) { sl.value = pct; fillRange(sl); }
  const valEl = $('#pVolVal');
  if (valEl) valEl.textContent = pct + '%';
  const ico = $('#icoVol');
  if (ico) {
    ico.innerHTML = eff <= 0.001
      ? '<path d="M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>'
      : eff < 0.5
        ? '<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7"/>'
        : '<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>';
  }
  const a = clipAt(S.T);
  if (a) applyAudio(vids[act], a.c);
}
$('#vuClip')?.addEventListener('click', () => {
  vuClipUntil = 0; vuHoldL = 0; vuHoldR = 0; vuLastClip = false; vuIdleDrawn = false;
  $('#vuClip')?.classList.remove('on');
});
let vuIdleDrawn = false;
function updateVuMeter() {
  if (!S.showVu) return;
  const cv = $('#vuCanvas');
  if (!cv) return;
  const now = performance.now();
  let pL = 0, pR = 0;
  if (S.playing && vuAnL && vuAnR && gainCtx && gainCtx.state === 'running') {
    vuIdleDrawn = false;
    vuAnL.getFloatTimeDomainData(vuBufL);
    vuAnR.getFloatTimeDomainData(vuBufR);
    for (let i = 0; i < vuBufL.length; i++) {
      const aL = Math.abs(vuBufL[i]), aR = Math.abs(vuBufR[i]);
      if (aL > pL) pL = aL;
      if (aR > pR) pR = aR;
    }
    vuPeakL = Math.max(pL, vuPeakL * 0.84);
    vuPeakR = Math.max(pR, vuPeakR * 0.84);
  } else {
    if (vuPeakL === 0 && vuPeakR === 0 && vuHoldL === 0 && vuHoldR === 0 && now >= vuClipUntil && vuIdleDrawn) return;
    vuPeakL = vuPeakL > 0.0005 ? vuPeakL * 0.78 : 0;
    vuPeakR = vuPeakR > 0.0005 ? vuPeakR * 0.78 : 0;
    if (vuPeakL === 0 && vuPeakR === 0 && vuHoldL <= 0.01 && vuHoldR <= 0.01 && now >= vuClipUntil) {
      vuHoldL = 0; vuHoldR = 0; vuIdleDrawn = true;
    }
  }
  const toDb = p => p > 1e-5 ? 20 * Math.log10(p) : -Infinity;
  const toNorm = db => db <= -60 ? 0 : clamp((db + 60) / 60, 0, 1);
  const dbL = toDb(vuPeakL), dbR = toDb(vuPeakR);
  const nL = toNorm(dbL), nR = toNorm(dbR);
  const rawDbMax = Math.max(toDb(pL), toDb(pR));
  if (rawDbMax >= -0.3) vuClipUntil = now + 1500;
  if (nL >= vuHoldL || now > vuHoldTL) { vuHoldL = Math.max(nL, vuHoldL * 0.96); if (nL >= vuHoldL) vuHoldTL = now + 1000; }
  if (nR >= vuHoldR || now > vuHoldTR) { vuHoldR = Math.max(nR, vuHoldR * 0.96); if (nR >= vuHoldR) vuHoldTR = now + 1000; }

  const isClip = now < vuClipUntil;
  if (isClip !== vuLastClip) {
    vuLastClip = isClip;
    $('#vuClip')?.classList.toggle('on', isClip);
  }
  const maxDb = Math.max(dbL, dbR);
  const dbTxt = maxDb <= -60 ? '-∞' : (maxDb > 0 ? '+' + maxDb.toFixed(1) : maxDb.toFixed(1));
  if (dbTxt !== vuLastDbTxt) {
    vuLastDbTxt = dbTxt;
    const dbEl = $('#vuDb');
    if (dbEl) dbEl.textContent = dbTxt;
  }

  const dpr = window.devicePixelRatio || 1;
  const cw = cv.clientWidth, ch = cv.clientHeight;
  if (!cw || !ch) return;
  const pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  const ctx2 = cv.getContext('2d');
  if (!ctx2) return;
  ctx2.fillStyle = TC.vuBg;
  ctx2.fillRect(0, 0, pw, ph);

  const padX = Math.round(3 * dpr), gap = Math.round(4 * dpr);
  const bw = Math.max(2, Math.floor((pw - padX * 2 - gap) / 2));
  const xs = [padX, padX + bw + gap];
  const vals = [nL, nR], holds = [vuHoldL, vuHoldR];
  const top = Math.round(2 * dpr), bot = ph - Math.round(2 * dpr);
  const availH = Math.max(10, bot - top);
  const step = Math.max(3, Math.round(4 * dpr)), segH = Math.max(2, step - Math.max(1, Math.round(1.2 * dpr)));

  // Reference scale ticks (-6, -12, -24, -48 dB)
  ctx2.fillStyle = 'rgba(255,255,255,.1)';
  for (const r of [0.9, 0.8, 0.6, 0.2]) {
    const ty = Math.round(bot - r * availH);
    ctx2.fillRect(0, ty, pw, Math.max(1, Math.round(dpr)));
  }

  for (let chIdx = 0; chIdx < 2; chIdx++) {
    const bx = xs[chIdx], val = vals[chIdx], hold = holds[chIdx];
    for (let y = bot - segH; y >= top; y -= step) {
      const frac = clamp((bot - (y + segH * 0.5)) / availH, 0, 1);
      const lit = frac <= val && val > 0.005;
      if (lit) {
        ctx2.fillStyle = frac >= 0.95 ? '#ef4444' : (frac >= 0.8 ? '#f59e0b' : '#22c55e');
      } else {
        ctx2.fillStyle = TC.vuOff;
      }
      ctx2.fillRect(bx, y, bw, segH);
    }
    if (hold > 0.01) {
      const hy = clamp(Math.round(bot - hold * availH), top, bot - segH);
      ctx2.fillStyle = hold >= 0.95 ? '#fca5a5' : '#e5e7eb';
      ctx2.fillRect(bx, hy, bw, Math.max(2, Math.round(2 * dpr)));
    }
  }
}
function applyAudio(v, c) {
  setElemVol(v, c.volume);
  const fallbackMuted = !gainNodes.has(v) && S.previewMuted;
  v.muted = c.mute || c.detached || c.volume === 0 || fallbackMuted;
  v.playbackRate = c.speed;
}
// ses şeridindeki klipler için ayrı <audio> öğeleri
const apool = new Map();
function fadeGain(a, T) {
  const l = T - a.start, d = adur(a);
  let g = 1;
  if (a.fadeIn > 0) g = Math.min(g, l / (a.fadeIn / a.speed));
  if (a.fadeOut > 0) g = Math.min(g, (d - l) / (a.fadeOut / a.speed));
  return clamp(g, 0, 1);
}
function syncAudio() {
  if (S.playing && gainCtx && gainCtx.state === 'suspended') gainCtx.resume().catch(() => {});
  const live = new Set();
  for (const a of S.aclips) {
    const m = S.media[a.id];
    if (!m) continue;
    live.add(a.uid);
    let el = apool.get(a.uid);
    const inRange = S.T >= a.start - 0.005 && S.T < Math.min(aend(a), projDur()) - 0.01;
    // imleç yakınındaki ses parçalarını önceden hazırla (bölme/kırpma sonrası gecikmesiz başlasın)
    const near = S.T >= a.start - 2.5 && S.T < aend(a) + 0.5;
    if (!el) {
      if (!near) continue;
      el = new Audio();
      el.preload = 'auto';
      el.addEventListener('loadedmetadata', () => {
        if (el._want != null && isFinite(el._want)) {
          try { el.currentTime = clamp(el._want, 0, Math.max(0, (el.duration || 1e6) - 0.01)); } catch {}
        }
        if (el._shouldPlay && S.playing && el.paused) el.play().catch(() => {});
      });
      apool.set(a.uid, el);
    }
    const u = a.track ? `/track/${m.id}/${a.track}` : mediaUrl(m); // ek izler ayrı dosyadan çalınır
    if (el.dataset.u !== u) { el.dataset.u = u; el.dataset.mid = m.id; el.src = u; }
    const want = clamp(a.in + Math.max(0, S.T - a.start)*a.speed, a.in, Math.max(a.in, a.out - 0.005));
    el._want = want;
    el._shouldPlay = !!(S.playing && inRange && !a.mute);
    if (el._shouldPlay) {
      const gMult = fadeGain(a, S.T) * liveGateGain(el, a);
      el.playbackRate = a.speed; setElemVol(el, a.volume * gMult);
      el.muted = !gainNodes.has(el) && S.previewMuted;
      if (el.readyState >= 1) {
        if (el.paused) {
          if (Math.abs(el.currentTime - want) > 0.04) el.currentTime = want;
          el.play().catch(() => {});
        } else if (!el.seeking && Math.abs(el.currentTime - want) > 0.15) {
          el.currentTime = want;
        }
      }
    } else if (!el.paused) el.pause();
  }
  for (const [k, el] of apool) if (!live.has(k)) { el._shouldPlay = false; el.pause(); el.removeAttribute('src'); apool.delete(k); }
}
function showVid(i) {
  act = i;
  vids.forEach((v, k) => {
    v.classList.toggle('act', k === i);
    if (k !== i) { v.pause(); v.muted = true; v.style.filter = ''; v.style.transform = ''; v.style.opacity = ''; }
  });
}
function seekT(T) {
  S.T = clamp(T, 0, projDur());
  if (!S.clips.length) { vids.forEach(v => v.classList.remove('act')); curIdx = -1; syncAudio(); updatePlayhead(); return; }
  const a = clipAt(S.T);
  if (!a) { vids.forEach(v => v.classList.remove('act')); curIdx = -1; syncAudio(); updatePlayhead(); return; }
  const m = S.media[a.c.id], v = vids[act];
  if (!m) { vids.forEach(x => x.classList.remove('act')); curIdx = -1; syncAudio(); updatePlayhead(); return; }
  setSrc(v, m);
  const st = clamp(a.c.in + a.local * a.c.speed, a.c.in, Math.max(a.c.in, a.c.out - 0.001));
  if (Math.abs(v.currentTime - st) > 0.0005) v.currentTime = st;
  applyAudio(v, a.c); showVid(act); curIdx = a.i; prepFor = null;
  if (S.playing) v.play().catch(() => {});
  syncAudio();
  placeVideo(); updatePlayhead();
}
function play() {
  if (!S.clips.length && !S.aclips.length) return;
  ensureGainCtx();
  if (S.T >= projDur() - 0.02) seekT(0);
  S.playing = true; lastTick = performance.now(); seekT(S.T);
  $('#icoPlay').innerHTML = '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>';
  if (typeof resetFsIdle === 'function') resetFsIdle();
}
function pause() {
  S.playing = false; vids.forEach(v => v.pause()); apool.forEach(el => el.pause());
  $('#icoPlay').innerHTML = '<path d="M8 5v14l11-7z"/>';
  $('.stage')?.classList.remove('idle');
}
const togglePlay = () => S.playing ? pause() : play();
let lastTick = performance.now();
function tick() {
  const now = performance.now(), dt = (now - lastTick) / 1000; lastTick = now;
  if (S.playing && !S.clips.length) { // sadece ses: zamanı saatle ilerlet
    S.T += Math.min(dt, 0.1);
    if (S.T >= projDur()) { if (S.loop) S.T = 0; else { S.T = projDur(); pause(); } }
    const x = tx(S.T) - wrap.scrollLeft;
    if (!dragState && (x > wrap.clientWidth - 30 || x < 0)) wrap.scrollLeft = tx(S.T) - 60;
    updatePlayhead();
  }
  if (S.playing && curIdx >= 0 && S.clips[curIdx]) {
    const c = S.clips[curIdx], v = vids[act], st = starts();
    const next = S.clips[curIdx + 1];
    S.T = st[curIdx] + clamp((v.currentTime - c.in) / c.speed, 0, cdur(c));
    if (!c.mute && !c.detached && (c.afi || c.afo || c.gate)) {
      const l = S.T - st[curIdx], d = cdur(c);
      let g = 1;
      if (c.afi) g = Math.min(g, l / (c.afi / c.speed));
      if (c.afo) g = Math.min(g, (d - l) / (c.afo / c.speed));
      if (c.gate) g *= liveGateGain(v, c);
      setElemVol(v, c.volume * clamp(g, 0, 1));
    }
    const cont = next && next.id === c.id && Math.abs(next.in - c.out) < 0.03;
    const remain = (c.out - v.currentTime) / c.speed;
    if (next && !cont && remain < 1.2 && prepFor !== next.uid) {
      const o = vids[1-act]; setSrc(o, S.media[next.id]); o.currentTime = next.in; o.pause(); prepFor = next.uid;
    }
    if (v.currentTime >= c.out - 0.012 || v.ended) {
      if (!next) {
        if (S.loop) { seekT(0); }
        else { pause(); S.T = total(); }
      } else if (cont) {
        curIdx++; applyAudio(v, next); S.T = st[curIdx];
      } else {
        const o = vids[1-act];
        if (prepFor !== next.uid) { setSrc(o, S.media[next.id]); o.currentTime = next.in; }
        applyAudio(o, next);
        o.play().catch(() => {});
        showVid(1-act); curIdx++; prepFor = null; S.T = st[curIdx];
      }
    }
    // imleci görünür tut
    const x = tx(S.T) - wrap.scrollLeft;
    if (!dragState && (x > wrap.clientWidth - 30 || x < 0)) wrap.scrollLeft = tx(S.T) - 60;
    updatePlayhead();
  }
  syncAudio();
  placeVideo();
  updateVuMeter();
  requestAnimationFrame(tick);
}
// klibin kadraj dikdörtgeni (frame pikselinde)
function rectFor(m, k, VW, VH) {
  const s0 = Math.min(VW/m.width, VH/m.height), dw = m.width*s0*k.z, dh = m.height*s0*k.z;
  const X = dw >= VW ? clamp(VW/2 - k.cx*dw, VW - dw, 0) : (VW - dw)/2;
  const Y = dh >= VH ? clamp(VH/2 - k.cy*dh, VH - dh, 0) : (VH - dh)/2;
  return {X, Y, dw, dh};
}
function normK(m, k) { // cx/cy'yi geçerli aralığa sıkıştır
  const [W, H] = canvasDims(), r = rectFor(m, k, W, H);
  k.cx = r.dw >= W ? (W/2 - r.X)/r.dw : .5;
  k.cy = r.dh >= H ? (H/2 - r.Y)/r.dh : .5;
  k.z = clamp(k.z, .25, 8);
  return k;
}
let lastBlur = 0;
function placeVideo() {
  const v = vids[act];
  if (curIdx < 0 || !S.clips[curIdx]) { bgc.style.display = 'none'; const zc = $('#zoomChip'); zc.style.display = 'none'; zc._t = ''; applyClipVisuals(null, null, 0, -1, []); return; }
  const c = S.clips[curIdx], m = S.media[c.id];
  if (!m) return;
  const VW = frame.clientWidth, VH = frame.clientHeight;
  const local = clamp((v.currentTime - c.in)/c.speed, 0, cdur(c));
  const k = editKOverride || kAt(c, local);
  const r = rectFor(m, k, VW, VH);
  const key = `${r.X.toFixed(1)},${r.Y.toFixed(1)},${r.dw.toFixed(1)},${r.dh.toFixed(1)}`;
  if (v._r !== key) { // yalnızca değişince yaz (her karede stil yazmak gereksiz yerleşim hesabı yaptırır)
    v._r = key;
    v.style.left = r.X + 'px'; v.style.top = r.Y + 'px'; v.style.width = r.dw + 'px'; v.style.height = r.dh + 'px';
  }
  const covers = r.dw >= VW - 1 && r.dh >= VH - 1;
  const showBlur = S.bg === 'blur' && !covers;
  const disp = showBlur ? 'block' : 'none';
  if (bgc.style.display !== disp) bgc.style.display = disp;
  // bulanık arka plan: oynarken ~30 fps, dururken yalnızca kare değişince çiz
  if (showBlur && v.readyState >= 2 && (S.playing ? performance.now() - lastBlur > 33 : v._bt !== v.currentTime)) {
    lastBlur = performance.now(); v._bt = v.currentTime;
    const cw = bgc.width, ch = Math.round(96 * VH / VW) || 96;
    if (bgc.height !== ch) bgc.height = ch;
    const s = Math.max(cw/m.width, ch/m.height);
    try { bgx.drawImage(v, (cw - m.width*s)/2, (ch - m.height*s)/2, m.width*s, m.height*s); } catch {}
  }
  const zc = $('#zoomChip');
  const ztxt = Math.abs(k.z - 1) > 0.005 || c.k1 ? Math.round(k.z*100) + '%' + (c.k1 ? ' · anim' : '') : '';
  if (zc._t !== ztxt) { zc._t = ztxt; zc.style.display = ztxt ? 'block' : 'none'; zc.textContent = ztxt; }
  applyClipVisuals(v, c, local, curIdx, starts());
}
let editKOverride = null;
const trashingPaths = new Set();
vids.forEach(v => v.addEventListener('error', async () => {
  if (!v.getAttribute('src') || !v.dataset.mid) return;
  const m = S.media[v.dataset.mid];
  if (!m || m.proxyBusy) return;
  const lp = m.path.toLowerCase();
  if (trashingPaths.has(lp) || pendingDelMap.has(lp) || !S.clips.some(c => c.id === m.id)) return;
  if (m.proxy) m.proxy = false; // önizleme kopyası silinmiş (önbellek temizlendi): yeniden üret
  m.proxyBusy = true;
  busy(true, `"${m.name}" tarayıcıda önizlenemiyor, önizleme kopyası hazırlanıyor…`, '');
  try {
    let j = await api('/api/proxy', {id:m.id});
    while (j.state === 'running') { await sleep(500); j = await getJSON('/api/job?id=' + j.id); $('#busyPct').textContent = Math.floor(j.percent || 0) + '%'; }
    if (j.state !== 'done') throw new Error(j.error || 'Önizleme oluşturulamadı');
    m.proxy = true; vids.forEach(x => { if (x.dataset.mid === m.id) x.dataset.u = ''; });
    seekT(S.T); toast('Önizleme hazır — dışa aktarma orijinal dosyadan yapılır');
  } catch (e) {
    if (S.media[m.id] && !trashingPaths.has(lp) && !pendingDelMap.has(lp) && S.clips.some(c => c.id === m.id)) {
      alertModal('Önizleme hatası', e.message);
    }
  }
  m.proxyBusy = false; busy(false);
}));
function busy(on, text, pct) {
  $('#busy').classList.toggle('on', !!on);
  if (text) $('#busyText').textContent = text;
  $('#busyPct').textContent = pct || '';
}
function layoutFrame() {
  const vw = $('#viewer'), [W, H] = canvasDims();
  const aw = vw.clientWidth, ah = vw.clientHeight, s = Math.min(aw/W, ah/H);
  frame.style.width = Math.floor(W*s) + 'px'; frame.style.height = Math.floor(H*s) + 'px';
  $('#placeholder').style.display = S.clips.length ? 'none' : '';
  frame.style.visibility = S.clips.length ? 'visible' : 'hidden';
  frame.classList.toggle('edit', S.clips.length > 0);
  $('#canvasInfo').textContent = S.clips.length ? `${W}×${H} · ${+baseFps().toFixed(2)} fps` : '';
  $$('#aspectSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === S.aspect));
  $$('#bgSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === S.bg));
  placeVideo();
}
new ResizeObserver(layoutFrame).observe($('#viewer'));
$('#aspectSeg').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.v === S.aspect) return; pushUndo(); S.aspect = b.dataset.v; S.clips.forEach(c => { normK(S.media[c.id], c.k0); if (c.k1) normK(S.media[c.id], c.k1); }); changed(); };
$('#bgSeg').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.v === S.bg) return; pushUndo(); S.bg = b.dataset.v; changed(); };

// ---------- önizlemede kadraj düzenleme (sürükle / tekerlek)
function editTarget() {
  const a = clipAt(S.T); if (!a) return null;
  const c = a.c;
  if (S.sel !== c.uid) { S.sel = c.uid; renderClips(); renderInsp(); }
  let key = 'k0';
  if (c.k1) { key = S.kf === 1 ? 'k1' : 'k0'; }
  return {c, m:S.media[c.id], key, local:a.local};
}
function syncKfPreview(t) { // animasyon düzenlenirken ilgili anahtar karede önizle
  if (!t.c.k1) return;
  const st = starts()[S.clips.indexOf(t.c)];
  const want = t.key === 'k0' ? st : st + cdur(t.c) - 0.001;
  if (Math.abs(S.T - want) > 1e-3) { pause(); seekT(want); }
}
let fdrag = null;
frame.addEventListener('pointerdown', e => {
  if (isFs() || e.button !== 0 || !S.clips.length) return;
  focusArea('tl');
  const t = editTarget(); if (!t) return;
  syncKfPreview(t);
  pushUndo();
  fdrag = {t, x:e.clientX, y:e.clientY};
  frame.setPointerCapture(e.pointerId); frame.classList.add('dragging');
});
frame.addEventListener('pointermove', e => {
  if (!fdrag) return;
  const {t} = fdrag, k = t.c[t.key], VW = frame.clientWidth, VH = frame.clientHeight;
  const r = rectFor(t.m, k, VW, VH);
  k.cx -= (e.clientX - fdrag.x) / r.dw; k.cy -= (e.clientY - fdrag.y) / r.dh;
  fdrag.x = e.clientX; fdrag.y = e.clientY;
  normK(t.m, k); placeVideo(); renderInspValues();
});
const endF = () => { if (fdrag) { fdrag = null; frame.classList.remove('dragging'); changed(); } };
frame.addEventListener('pointerup', endF); frame.addEventListener('pointercancel', endF);
let wheelUndoT = 0;
frame.addEventListener('wheel', e => {
  if (isFs() || !S.clips.length) return;
  e.preventDefault();
  const t = editTarget(); if (!t) return;
  syncKfPreview(t);
  if (performance.now() - wheelUndoT > 600) pushUndo();
  wheelUndoT = performance.now();
  const k = t.c[t.key], VW = frame.clientWidth, VH = frame.clientHeight, fr = frame.getBoundingClientRect();
  const mx = e.clientX - fr.left, my = e.clientY - fr.top;
  const r = rectFor(t.m, k, VW, VH), u = (mx - r.X)/r.dw, w = (my - r.Y)/r.dh;
  // her tekerlek adımı %10 (Shift ile %1); dokunmatik yüzeyde küçük hareketler biriktirilir
  frame._acc = (frame._acc || 0) + e.deltaY;
  if (Math.abs(e.deltaY) >= 50) frame._acc = e.deltaY;
  if (Math.abs(frame._acc) < 50) return;
  const stepZ = e.shiftKey ? .01 : .1, dir = frame._acc < 0 ? 1 : -1;
  frame._acc = 0;
  k.z = clamp(Math.round((k.z + dir*stepZ)/stepZ)*stepZ, .25, 8);
  const s0 = Math.min(VW/t.m.width, VH/t.m.height), dw = t.m.width*s0*k.z, dh = t.m.height*s0*k.z;
  k.cx = (VW/2 - mx)/dw + u; k.cy = (VH/2 - my)/dh + w;
  normK(t.m, k); placeVideo(); renderInspValues();
  clearTimeout(frame._wt); frame._wt = setTimeout(changed, 250);
}, {passive:false});
frame.addEventListener('dblclick', () => { if (isFs()) return; const t = editTarget(); if (!t) return; pushUndo(); t.c[t.key] = DEFK(); changed(); });

// ============================================================ timeline view
const wrap = $('#tlWrap'), inner = $('#tlInner'), cv = $('#tlCanvas'), ctx = cv.getContext('2d'), clipLayer = $('#clipLayer'), ph = $('#playhead');
const PAD = 26, TRK = 8, LGAP = 6; // TRK: şeritler alanının üst boşluğu (cetvel artık ayrı, üstte sabit)
const ruler = $('#tlRuler'), rctx = ruler.getContext('2d');
// şerit ölçüleri (timeline yüksekliğine ve kullanıcı ayarlarına göre sizeTrack() günceller)
let CH = 64, THH = 64, VAH = 44, AH = 44, VAY = 78, AY0 = 128, NL = 1;
let trackH = LS.get('tlTrackH', {}) || {};
let laneYs = [];
function laneH(l) { return clamp(+(trackH['a' + l] ?? 44), 28, 220); }
const tx = t => PAD + t*S.pps;
const xt = x => (x - PAD)/S.pps;
// zoom sabit aralıkta tutulur; düzenleme yapınca kendiliğinden değişmez
const ZMIN = 0.5, ZMAX = 800;
const fitNow = () => { const T = Math.max(total(), aTotal()); return T > 0 ? clamp((wrap.clientWidth - PAD*2 - 40) / T, ZMIN, ZMAX) : 50; };
function syncZoomSlider() { $('#zoom').value = Math.round(Math.log(S.pps/ZMIN)/Math.log(ZMAX/ZMIN)*1000); }
function fitZoom() { S.pps = fitNow(); wrap.scrollLeft = 0; syncZoomSlider(); layoutTL(); }
function setZoom(pps, anchorX) {
  if (!S.clips.length && !S.aclips.length) return;
  pps = clamp(pps, ZMIN, ZMAX);
  const ax = anchorX ?? (tx(S.T) - wrap.scrollLeft), t = xt(wrap.scrollLeft + ax);
  S.pps = pps; layoutTL();
  wrap.scrollLeft = tx(t) - ax;
  syncZoomSlider(); drawTL();
}
$('#zoom').oninput = e => setZoom(ZMIN * Math.pow(ZMAX/ZMIN, e.target.value/1000));

// ---------- ses klibi yardımcıları
const adur = a => (a.out - a.in) / a.speed;
const aend = a => a.start + adur(a);
const aTotal = () => S.aclips.reduce((m, a) => Math.max(m, aend(a)), 0);
function laneY(l) {
  if (l < laneYs.length) return laneYs[l];
  let y = AY0;
  for (let i = 0; i < l; i++) y += laneH(i) + LGAP;
  return y;
}
function laneAtY(y) {
  if (y < AY0) return 0;
  for (let l = 0; l < NL; l++) if (y < laneY(l) + laneH(l) + LGAP/2) return l;
  return NL;
}
const laneCount = () => S.aclips.reduce((m, a) => Math.max(m, a.lane + 1), 1);
const selA = () => S.aclips.find(a => a.uid === S.sel) || null;
const isMicClip = a => !!(a && a.track === 1);
function laneIsMic(l) { const inLane = S.aclips.filter(a => a.lane === l); return inLane.length > 0 && inLane.every(isMicClip); }
function laneFree(lane, s, d, exceptUid) {
  return S.aclips.every(o => o.uid === exceptUid || o.lane !== lane || s >= aend(o) - 1e-4 || s + d <= o.start + 1e-4);
}
function freeLane(s, d, exceptUid) { for (let l = 0; ; l++) if (laneFree(l, s, d, exceptUid)) return l; }
function compactLanes() { // boş kalan ses şeritlerini kaldır
  const used = [...new Set(S.aclips.map(a => a.lane))].sort((a, b) => a - b);
  S.aclips.forEach(a => a.lane = used.indexOf(a.lane));
}

// Şerit düzeni: Video (küçük resimler) → Video sesi (klibin kendi sesi, bağlı) → Ses katmanları (müzik, ayrılmış ses, mikrofon...)
// Kullanıcı her şeridin alt kenarından veya sol panel sağ kenarından boyutlandırabilir; yüksekliği localStorage'a kaydeder.
{
  const savedW = LS.get('tlHeadW', null);
  if (savedW) document.documentElement.style.setProperty('--tlHeadW', clamp(+savedW, 116, 260) + 'px');
}
function sizeTrack() {
  NL = laneCount();
  const areaH = wrap.clientHeight;
  CH = trackH.v != null ? clamp(+trackH.v, 44, 180) : clamp(Math.round(areaH*0.3), 54, 70);
  VAH = clamp(+(trackH.va ?? 44), 28, 220);
  AH = laneH(0);
  THH = CH;
  VAY = TRK + CH + LGAP;
  AY0 = VAY + VAH + LGAP;
  laneYs = [];
  let cy = AY0;
  for (let l = 0; l < NL; l++) { laneYs.push(cy); cy += laneH(l) + LGAP; }
  laneYs.push(cy);
  const contentH = laneY(NL) + 44;            // son şeridin altında "+ Ses ekle" ve yeni katman boşluğu
  inner.style.height = Math.max(areaH, contentH) + 'px';
  inner.style.setProperty('--ch', CH + 'px'); inner.style.setProperty('--trk', TRK + 'px');
  $('#tlHead').style.height = Math.max(areaH, contentH) + 'px';
  renderHead();
}
const IC_MUSIC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const IC_SPK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>';
function laneName(l) { // şeritteki kliplerin türüne göre ad: Mikrofon sesi / Ses izi / Ses n
  const inLane = S.aclips.filter(a => a.lane === l);
  if (inLane.length && inLane.every(a => a.track > 0)) {
    return inLane[0].track === 1 ? t('Mikrofon sesi') : (t('Ses izi') + ' ' + (inLane[0].track + 1));
  }
  return t('Ses') + ' ' + (l + 1);
}
function renderHead() {
  const hd = $('#tlHead');
  const tip = t('Sürükleyerek yüksekliği ayarla · çift tık: sıfırla');
  let html = `<div class="lanelbl v" style="top:${TRK}px;height:${CH}px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M2 15h20M7 4v5M17 4v5M7 15v5M17 15v5"/></svg><span>${t('Video')}</span><div class="lhres" data-trk="v" title="${esc(tip)}"></div></div>`;
  html += `<div class="lanelbl va" style="top:${VAY}px;height:${VAH}px">${IC_SPK}<span>${t('Video sesi')}</span><div class="lhres" data-trk="va" title="${esc(tip)}"></div></div>`;
  for (let l = 0; l < NL; l++) {
    const mic = laneIsMic(l);
    html += `<div class="lanelbl ${mic ? 'mic' : 'a'}" style="top:${laneY(l)}px;height:${laneH(l)}px">${mic ? ICO.mic : IC_MUSIC}<span>${esc(laneName(l))}</span><div class="lhres" data-trk="a${l}" title="${esc(tip)}"></div></div>`;
  }
  html += `<button class="laneadd" style="top:${laneY(NL) + 4}px" onclick="addAudioFromFile()" title="${esc(t('Müzik / ses dosyası ekle (imleç konumuna, yeni katmana)'))}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M12 5v14M5 12h14"/></svg>${t('Ses ekle')}</button>`;
  hd.innerHTML = html;
}
// Sol şerit başlık sütununda dikey şerit yüksekliği + sağ kenardan sütun genişliği ayarlama
{
  let hResize = null;
  const hd = $('#tlHead');
  hd.addEventListener('pointerdown', e => {
    const rs = e.target.closest('.lhres');
    if (!rs || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const key = rs.dataset.trk;
    const cur = key === 'v' ? CH : key === 'va' ? VAH : laneH(+key.slice(1));
    hResize = {key, y0: e.clientY, h0: cur};
    rs.classList.add('on');
    hd.setPointerCapture(e.pointerId);
  });
  hd.addEventListener('pointermove', e => {
    if (!hResize) return;
    const minH = hResize.key === 'v' ? 44 : 28, maxH = hResize.key === 'v' ? 180 : 220;
    trackH[hResize.key] = clamp(Math.round(hResize.h0 + (e.clientY - hResize.y0)), minH, maxH);
    renderClips(); drawTL();
  });
  const stopHRes = () => {
    if (!hResize) return;
    hResize = null;
    LS.set('tlTrackH', trackH);
    renderClips(); drawTL();
  };
  hd.addEventListener('pointerup', stopHRes);
  hd.addEventListener('pointercancel', stopHRes);
  hd.addEventListener('dblclick', e => {
    const rs = e.target.closest('.lhres'); if (!rs) return;
    delete trackH[rs.dataset.trk];
    LS.set('tlTrackH', trackH);
    renderClips(); drawTL();
  });

  const wRes = $('#tlHeadRes');
  if (wRes) {
    let wDrag = null;
    wRes.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      wDrag = {x0: e.clientX, w0: $('.tlhead').getBoundingClientRect().width};
      wRes.classList.add('on');
      wRes.setPointerCapture(e.pointerId);
    });
    wRes.addEventListener('pointermove', e => {
      if (!wDrag) return;
      const nw = clamp(Math.round(wDrag.w0 + (e.clientX - wDrag.x0)), 116, 260);
      document.documentElement.style.setProperty('--tlHeadW', nw + 'px');
      layoutTL();
    });
    const stopWDrag = () => {
      if (!wDrag) return;
      wDrag = null;
      wRes.classList.remove('on');
      LS.set('tlHeadW', Math.round($('.tlhead').getBoundingClientRect().width));
    };
    wRes.addEventListener('pointerup', stopWDrag);
    wRes.addEventListener('pointercancel', stopWDrag);
    wRes.addEventListener('dblclick', () => {
      document.documentElement.style.setProperty('--tlHeadW', '160px');
      LS.set('tlHeadW', 160);
      layoutTL();
    });
  }
  if ($('#tlHReset')) {
    $('#tlHReset').onclick = () => {
      trackH = {}; LS.set('tlTrackH', trackH);
      document.documentElement.style.setProperty('--tlHeadW', '160px');
      LS.set('tlHeadW', 160);
      layoutTL();
      toast('Şerit yükseklikleri sıfırlandı');
    };
  }
}
async function addAudioFromFile() {
  const r = await api('/api/pick_files', {dir:S.lib.dir}).catch(e => (alertModal('Hata', e.message), null));
  if (!r || !r.paths.length) return;
  for (const p of r.paths) await addToTimeline(p, null, {asAudio:true, start:S.T});
}
// tekerlek: yatay kaydır · Shift+tekerlek: şeritler arasında dikey kaydır · Ctrl+tekerlek: yakınlaştır
wrap.addEventListener('wheel', e => {
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(S.pps * (e.deltaY < 0 ? 1.2 : 1/1.2), e.clientX - wrap.getBoundingClientRect().left); }
  else if (e.shiftKey) { e.preventDefault(); wrap.scrollTop += e.deltaY; }
  else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); wrap.scrollLeft += e.deltaY; }
}, {passive:false});
// başlık sütunu üzerinde tekerlek: şeritleri dikey kaydır
$('#tlHeadView').addEventListener('wheel', e => { e.preventDefault(); wrap.scrollTop += e.deltaY; }, {passive:false});
wrap.addEventListener('scroll', drawTL);
new ResizeObserver(() => layoutTL()).observe($('#tlBox'));
// cetvel: tıkla / sürükle ile konuma git
ruler.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  focusArea('tl');
  const go = ev => { const x = ev.clientX - ruler.getBoundingClientRect().left; seekT(xt(x + wrap.scrollLeft)); };
  ruler.setPointerCapture(e.pointerId); go(e);
  ruler.onpointermove = ev => go(ev);
  ruler.onpointerup = ruler.onpointercancel = () => { ruler.onpointermove = null; };
});
function drawRuler() {
  const dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = 30;
  if (ruler.style.width !== W + 'px') ruler.style.width = W + 'px';
  if (ruler.width !== W*dpr || ruler.height !== H*dpr) { ruler.width = W*dpr; ruler.height = H*dpr; }
  const c = rctx; c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = TC.ruler; c.fillRect(0, 0, W, H);
  const sl = wrap.scrollLeft, step = niceStep(S.pps), sub = step/5;
  c.font = '600 12px "Cascadia Mono",Consolas,monospace'; c.textBaseline = 'middle';
  const tEnd = xt(sl + W);
  for (let t = Math.max(0, Math.floor(xt(sl)/sub)*sub); t <= tEnd; t += sub) {
    const x = Math.round(tx(t) - sl) + .5, major = Math.abs(t/step - Math.round(t/step)) < 1e-6;
    c.strokeStyle = major ? TC.tickMaj : TC.tick; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, major ? 16 : 22); c.lineTo(x, H); c.stroke();
    if (major) { c.fillStyle = TC.rulerTxt; c.fillText(step < 1 ? fmt(t) : fmt(t, false), x + 5, 10); }
  }
  // oynatma imleci başı
  if (S.clips.length || S.aclips.length) {
    const px = tx(S.T) - sl;
    if (px > -10 && px < W + 10) {
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(px - 7, 14); c.lineTo(px + 7, 14); c.lineTo(px + 7, 22); c.lineTo(px, 30); c.lineTo(px - 7, 22); c.closePath(); c.fill();
    }
  }
  afterDrawRuler(c, sl, W, H);
}

function layoutTL() {
  const T = Math.max(total(), aTotal());
  inner.style.width = Math.max(wrap.clientWidth, tx(T) + 200) + 'px';
  $('#tlEmpty').style.display = S.clips.length || S.aclips.length ? 'none' : '';
  renderClips(); updatePlayhead(); drawTL();
}
function renderClips() {
  sizeTrack();
  clipLayer.innerHTML = '';
  const st = starts();
  S.clips.forEach((c, i) => {
    const m = S.media[c.id], d = document.createElement('div');
    const cSel = isSel(c.uid);
    d.className = 'clip' + (cSel && !(c.uid === S.sel && S.selPart === 'a') ? ' sel' : '') + (cSel && c.uid === S.sel && S.selPart === 'a' ? ' linksel' : '') + (dragState?.type === 'move' && dragState.uid === c.uid && dragState.moved ? ' ghost' : '');
    d.style.left = tx(st[i]) + 'px'; d.style.width = Math.max(6, cdur(c)*S.pps) + 'px';
    d.dataset.uid = c.uid;
    const tags = [], wpx = cdur(c)*S.pps;
    if (wpx > 90) tags.push(`<span>${esc(m.name.replace(/\.[^.]+$/, ''))}</span>`);
    if (wpx > 40) tags.push(`<span class="mono">${fmt(cdur(c))}</span>`);
    if (c.speed !== 1) tags.push(`<span class="fx">${c.speed}×</span>`);
    if (c.k1) tags.push('<span class="fx">⤢ anim</span>'); else if (Math.abs(c.k0.z - 1) > .005) tags.push(`<span class="fx">⤢ ${Math.round(c.k0.z*100)}%</span>`);
    d.innerHTML = `<div class="lbl">${tags.join('')}</div><div class="h l" data-edge="0"></div><div class="h r" data-edge="1"></div>`;
    clipLayer.appendChild(d);
    // videonun kendi sesi: ayrı şeritte ama videoya bağlı (birlikte kırpılır/taşınır)
    if (m.hasAudio) {
      const va = document.createElement('div');
      va.className = 'vaclip' + (c.uid === S.sel && S.selPart === 'a' ? ' sel' : '') + (cSel && !(c.uid === S.sel && S.selPart === 'a') ? ' linksel' : '')
        + (c.detached ? ' off' : c.mute || c.volume === 0 ? ' muted' : '');
      va.style.left = d.style.left; va.style.width = d.style.width; va.style.top = VAY + 'px'; va.style.height = VAH + 'px';
      va.dataset.uid = c.uid;
      const at = [];
      if (c.detached) { if (wpx > 70) at.push('<span>⇣ alt katmana ayrıldı</span>'); }
      else {
        if (c.mute || c.volume === 0) at.push('<span>🔇 kapalı</span>');
        else if (c.volume !== 1 && wpx > 40) at.push(`<span>${Math.round(c.volume*100)}%</span>`);
        if ((m.audioTracks || 1) > 1 && wpx > 110) at.push(`<span>iz 1/${m.audioTracks}</span>`);
      }
      va.innerHTML = `<div class="lbl">${at.join('')}</div>${c.detached ? '' : `<div class="volline" data-vvol="${c.uid}" style="top:${volToPctY(c.mute ? 0 : c.volume).toFixed(1)}%" title="${esc(t('Sürükleyerek ses seviyesini ayarla · çift tık: %100'))}"><span>${c.mute ? '0%' : Math.round(c.volume*100) + '%'}</span></div><div class="h l" data-edge="0"></div><div class="h r" data-edge="1"></div>`}`;
      clipLayer.appendChild(va);
    }
  });
  for (const a of S.aclips) {
    const m = S.media[a.id], d = document.createElement('div'), mic = isMicClip(a);
    d.className = 'aclip' + (mic ? ' mic' : '') + (isSel(a.uid) ? ' sel' : '') + (a.mute ? ' muted' : '');
    d.style.left = tx(a.start) + 'px'; d.style.width = Math.max(6, adur(a)*S.pps) + 'px';
    d.style.top = laneY(a.lane) + 'px'; d.style.height = laneH(a.lane) + 'px';
    d.dataset.auid = a.uid;
    const wpx = adur(a)*S.pps, tags = [];
    if (wpx > 70) tags.push(`<span>${mic ? '🎙 ' + t('Mikrofon') + ' · ' : a.track ? '🎙 iz ' + (a.track + 1) + ' · ' : a.link ? '🔗 ' : '♪ '}${esc(m.name.replace(/\.[^.]+$/, ''))}</span>`);
    if (wpx > 140) tags.push(`<span class="mono">${fmt(adur(a))}</span>`);
    if (a.mute || a.volume === 0) tags.push('<span>🔇</span>'); else if (a.volume !== 1 && wpx > 40) tags.push(`<span>${Math.round(a.volume*100)}%</span>`);
    d.innerHTML = `<div class="lbl">${tags.join('')}</div><div class="volline" data-avol="${a.uid}" style="top:${volToPctY(a.mute ? 0 : a.volume).toFixed(1)}%" title="${esc(t('Sürükleyerek ses seviyesini ayarla · çift tık: %100'))}"><span>${a.mute ? '0%' : Math.round(a.volume*100) + '%'}</span></div><div class="h l" data-edge="0"></div><div class="h r" data-edge="1"></div>`;
    clipLayer.appendChild(d);
  }
  afterRenderClips(st);
}
function updatePlayhead() {
  ph.style.display = S.clips.length || S.aclips.length ? '' : 'none';
  ph.style.left = tx(S.T) + 'px';
  const d = projDur(), cur = fmt(S.T), dur = fmt(d), tc = $('#tCur'), td = $('#tDur');
  if (tc.textContent !== cur) tc.textContent = cur;
  if (td.textContent !== dur) td.textContent = dur;
  const fill = $('#fsFill');
  if (fill) fill.style.width = (d > 0 ? clamp(S.T / d, 0, 1) * 100 : 0) + '%';
  drawRuler();
}
function niceStep(pps) {
  for (const s of [1/30, .1, .2, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600]) if (s*pps >= 76) return s;
  return 3600;
}
// medyanın belirli bir ses izinin dalga formu (gerekirse yükler)
function waveOf(m, t = 0) {
  if (!t) return m.wave;
  m.waves ??= {};
  if (m.waves[t] === undefined) {
    m.waves[t] = null;
    const img = new Image(); img.onload = () => { m.waves[t] = img; drawTL(); };
    img.src = `/api/wave?id=${m.id}&t=${t}`;
  }
  return m.waves[t];
}
function volToPctY(vol) { return clamp(94 - clamp(vol, 0, 2) * 44, 6, 94); }
function pctYToVol(frac) {
  let v = clamp((0.94 - frac) / 0.44, 0, 2);
  if (Math.abs(v - 1) < 0.035) v = 1;
  return Math.round(v * 100) / 100;
}
function waveAmpScale(vol) {
  const v = clamp(vol, 0, 2);
  return v <= 0 ? 0 : (v <= 1 ? v * 0.78 : 0.78 + (v - 1) * 0.22);
}
function drawWave(img, m, srcIn, srcOut, x0, w, y, h, W, alpha, hue) {
  if (!img) return false;
  const ww = img.naturalWidth, sx0 = srcIn/m.duration*ww, sx1 = srcOut/m.duration*ww;
  const vx0 = Math.max(x0, -2), vx1 = Math.min(x0 + w, W + 2);
  const a0 = sx0 + (vx0 - x0)/w*(sx1 - sx0), a1 = sx0 + (vx1 - x0)/w*(sx1 - sx0);
  ctx.globalAlpha = alpha; if (hue) ctx.filter = hue === 165 ? 'hue-rotate(165deg) saturate(1.85) brightness(1.18)' : `hue-rotate(${hue}deg) saturate(1.3)`;
  if (a1 > a0) ctx.drawImage(img, a0, 0, a1 - a0, img.naturalHeight, vx0, y, vx1 - vx0, h);
  ctx.globalAlpha = 1; ctx.filter = 'none';
  return true;
}
function drawFades(x0, w, y, h, fiPx, foPx) {
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  if (fiPx > 0) { ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + fiPx, y); ctx.lineTo(x0, y + h); ctx.fill(); }
  if (foPx > 0) { ctx.beginPath(); ctx.moveTo(x0 + w, y); ctx.lineTo(x0 + w - foPx, y); ctx.lineTo(x0 + w, y + h); ctx.fill(); }
}
function drawTL() {
  const dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = cv.clientHeight;
  if (cv.width !== W*dpr || cv.height !== H*dpr) { cv.width = W*dpr; cv.height = H*dpr; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  drawRuler();
  const hy = `translateY(${-wrap.scrollTop}px)`, hd = $('#tlHead');
  if (hd.style.transform !== hy) hd.style.transform = hy; // başlık sütunu şeritlerle birlikte kayar
  ctx.translate(0, -wrap.scrollTop); // şeritler dikey kaydırmayla birlikte çizilir
  const sl = wrap.scrollLeft, T = total();
  ctx.font = '11px "Cascadia Mono",Consolas,monospace'; ctx.textBaseline = 'top';
  // şerit arka planları
  ctx.fillStyle = TC.laneV; ctx.fillRect(0, TRK - 2, W, CH + 4);
  ctx.fillStyle = TC.laneVA; ctx.fillRect(0, VAY, W, VAH);
  for (let l = 0; l < NL; l++) { ctx.fillStyle = laneIsMic(l) ? TC.laneMic : TC.laneA; ctx.fillRect(0, laneY(l), W, laneH(l)); }
  // video klipleri
  const st = starts();
  S.clips.forEach((c, i) => {
    const m = S.media[c.id], x0 = tx(st[i]) - sl, w = cdur(c)*S.pps;
    if (x0 > W || x0 + w < 0) return;
    ctx.save(); ctx.beginPath(); rr(x0 + 1, TRK + 1, w - 2, CH - 2, 8); ctx.clip();
    ctx.fillStyle = TC.clip; ctx.fillRect(x0, TRK, w, CH);
    const sp = m.strip, spImg = sp && sp.img;
    const th = m.thumbs, n = th ? th.n : 1;
    const any = spImg || (th && th.imgs.find(Boolean));
    const aspect = spImg ? (sp.tileW / sp.tileH) : (any ? any.naturalWidth/any.naturalHeight : (m.width/m.height || 16/9));
    const tw = Math.max(24, THH*aspect);
    const k0 = Math.max(0, Math.floor(-x0/tw));
    for (let k = k0; ; k++) {
      const x = x0 + k*tw; if (x > Math.min(W, x0 + w)) break;
      const off = ((k + .5)*tw/S.pps)*c.speed;
      const src = c.in + off;
      if (spImg) {
        const want = clamp(Math.floor(src / m.duration * sp.n), 0, sp.n - 1);
        ctx.drawImage(spImg, want * sp.tileW, 0, sp.tileW, sp.tileH, x, TRK, tw, THH);
      } else {
        const want = clamp(Math.floor(src/m.duration*n), 0, n - 1);
        let img = null;
        if (th) for (let d = 0; d < n && !img; d++) img = th.imgs[want - d] || th.imgs[want + d];
        if (img) ctx.drawImage(img, x, TRK, tw, THH); else { ctx.fillStyle = k % 2 ? TC.ph1 : TC.ph2; ctx.fillRect(x, TRK, tw, THH); }
      }
    }
    ctx.restore();
    // video sesi şeridi
    if (m.hasAudio) {
      ctx.save(); ctx.beginPath(); rr(x0 + 1, VAY + 1, w - 2, VAH - 2, 7); ctx.clip();
      const off = c.detached, silent = c.mute || c.volume === 0;
      ctx.fillStyle = off ? TC.vaOff : silent ? TC.vaMute : TC.vaOn; ctx.fillRect(x0, VAY, w, VAH);
      if (!off) {
        const effV = silent ? 0 : clamp(c.volume, 0, 2);
        const wh = (VAH - 4) * waveAmpScale(effV);
        if (wh >= 1) {
          drawWave(waveOf(m, 0), m, c.in, c.out, x0, w, VAY + (VAH - wh) / 2, wh, W, 0.96, -30);
        } else {
          ctx.fillStyle = 'rgba(147,168,255,.55)';
          ctx.fillRect(Math.max(x0, 0), VAY + VAH / 2 - 0.5, Math.min(x0 + w, W) - Math.max(x0, 0), 1);
        }
        drawFades(x0, w, VAY, VAH, (c.afi || 0)/c.speed*S.pps, (c.afo || 0)/c.speed*S.pps);
      }
      ctx.restore();
    }
  });
  // ses klipleri
  for (const a of S.aclips) {
    const m = S.media[a.id], x0 = tx(a.start) - sl, w = adur(a)*S.pps, y = laneY(a.lane), h = laneH(a.lane), mic = isMicClip(a);
    if (x0 > W || x0 + w < 0) continue;
    ctx.save(); ctx.beginPath(); rr(x0 + 1, y + 1, w - 2, h - 2, 7); ctx.clip();
    ctx.fillStyle = mic ? (a.mute ? '#1f1d15' : '#2a240e') : (a.mute ? '#1a1d22' : '#0f2a2a'); ctx.fillRect(x0, y, w, h);
    const effA = a.mute ? 0 : clamp(a.volume, 0, 2);
    const wh = (h - 4) * waveAmpScale(effA);
    if (wh >= 1) {
      drawWave(waveOf(m, a.track || 0), m, a.in, a.out, x0, w, y + (h - wh) / 2, wh, W, 0.96, mic ? 165 : a.track ? 150 : -95);
    } else {
      ctx.fillStyle = mic ? 'rgba(250,204,21,.6)' : 'rgba(63,212,191,.55)';
      ctx.fillRect(Math.max(x0, 0), y + h / 2 - 0.5, Math.min(x0 + w, W) - Math.max(x0, 0), 1);
    }
    drawFades(x0, w, y, h, (a.fadeIn || 0)/a.speed*S.pps, (a.fadeOut || 0)/a.speed*S.pps);
    ctx.restore();
  }
  // videonun bittiği yerden sonrası (dışa aktarılmaz)
  if (S.aclips.length && T > 0) {
    const ex = tx(T) - sl;
    if (ex < W) {
      ctx.fillStyle = 'rgba(10,10,14,.6)'; ctx.fillRect(Math.max(0, ex), AY0 - 2, W, laneY(NL) - AY0);
      ctx.strokeStyle = '#ff5d6c66'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(ex + .5, AY0 - 4); ctx.lineTo(ex + .5, laneY(NL) - LGAP + 2); ctx.stroke(); ctx.setLineDash([]);
    }
  }
}
function rr(x, y, w, h, r) { ctx.roundRect ? ctx.roundRect(x, y, w, Math.max(0, h), Math.min(r, Math.max(0, w)/2)) : ctx.rect(x, y, w, h); }

// ---------- timeline fare işlemleri
function snapTime(t, pxTol, extra = []) { // imleç, klip sınırları ve ses klibi kenarlarına yapış
  const cands = [dragState?.snapT ?? S.T, 0, ...starts(), total(), ...extra];
  let best = t, bd = pxTol;
  for (const c of cands) { const d = Math.abs(t - c)*S.pps; if (d < bd) { bd = d; best = c; } }
  return best;
}
inner.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const vl = e.target.closest('.volline');
  if (vl) {
    e.preventDefault(); e.stopPropagation();
    const isV = !!vl.dataset.vvol;
    const uid = vl.dataset.vvol || vl.dataset.avol;
    const target = isV ? S.clips.find(c => c.uid === uid) : S.aclips.find(a => a.uid === uid);
    if (!target) return;
    const box = vl.parentElement.getBoundingClientRect();
    pushUndo();
    focusArea('tl');
    setSingleSel(uid, 'a');
    vl.classList.add('dragging');
    dragState = {type:'vol', kind: isV ? 'v' : 'a', uid, boxTop: box.top, boxH: box.height, vl, moved: false};
    inner.setPointerCapture(e.pointerId);
    return;
  }
  const r = inner.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const h = e.target.closest('.h'), cel = e.target.closest('.clip, .vaclip'), ael = e.target.closest('.aclip');
  const part = cel && cel.classList.contains('vaclip') ? 'a' : 'v';
  const modCtrl = e.ctrlKey || e.metaKey;
  if (ael && !h && modCtrl) {
    if (S.sel && !S.multi.has(S.sel)) S.multi.add(S.sel);
    const uid = ael.dataset.auid;
    if (S.multi.has(uid)) { S.multi.delete(uid); S.sel = [...S.multi][0] || null; }
    else { S.multi.add(uid); S.sel = uid; S.selPart = 'a'; }
    focusArea('tl'); renderClips(); renderInsp(); updateUI(); return;
  }
  if (ael && !h && e.shiftKey) {
    const targetA = S.aclips.find(a => a.uid === ael.dataset.auid);
    const anchorA = selA() || targetA;
    if (targetA && anchorA) {
      const l0 = Math.min(anchorA.lane, targetA.lane), l1 = Math.max(anchorA.lane, targetA.lane);
      const t0 = Math.min(anchorA.start, targetA.start), t1 = Math.max(aend(anchorA), aend(targetA));
      if (!modCtrl && !S.multi.size && S.sel) S.multi.add(S.sel);
      S.aclips.forEach(a => { if (a.lane >= l0 && a.lane <= l1 && aend(a) >= t0 - 1e-3 && a.start <= t1 + 1e-3) S.multi.add(a.uid); });
      S.sel = targetA.uid; S.selPart = 'a';
    }
    focusArea('tl'); renderClips(); renderInsp(); updateUI(); return;
  }
  if (cel && !h && modCtrl) {
    if (S.sel && !S.multi.has(S.sel)) S.multi.add(S.sel);
    const uid = cel.dataset.uid;
    if (S.multi.has(uid)) { S.multi.delete(uid); S.sel = [...S.multi][0] || null; }
    else { S.multi.add(uid); S.sel = uid; S.selPart = part; }
    focusArea('tl'); renderClips(); renderInsp(); updateUI(); return;
  }
  if (cel && !h && e.shiftKey) {
    const idx = S.clips.findIndex(c => c.uid === cel.dataset.uid);
    const anc = selIndex();
    if (idx >= 0) {
      const i0 = anc >= 0 ? Math.min(anc, idx) : idx, i1 = anc >= 0 ? Math.max(anc, idx) : idx;
      if (!S.multi.size && S.sel) S.multi.add(S.sel);
      for (let k = i0; k <= i1; k++) S.multi.add(S.clips[k].uid);
      S.sel = S.clips[idx].uid; S.selPart = part;
    }
    focusArea('tl'); renderClips(); renderInsp(); updateUI(); return;
  }
  S.selPart = part;
  if (ael) {
    const a = S.aclips.find(a => a.uid === ael.dataset.auid);
    if (h) {
      setSingleSel(a.uid, 'a');
      pause(); dragState = {type: +h.dataset.edge === 0 ? 'atrimL' : 'atrimR', uid:a.uid, origIn:a.in, origOut:a.out, origStart:a.start, snapT:S.T, undo:false};
    } else {
      const aSel = selectedAudios();
      const keepMulti = isSel(a.uid) && aSel.length > 1;
      if (!keepMulti) setSingleSel(a.uid, 'a');
      else S.sel = a.uid;
      dragState = {type:'amove', uid:a.uid, x0:e.clientX, y0:e.clientY, origStart:a.start, origLane:a.lane, moved:false, snapT:S.T,
        group: keepMulti ? aSel.map(x => ({uid:x.uid, origStart:x.start, origLane:x.lane})) : null,
        collapseUid: keepMulti ? a.uid : null, collapsePart: 'a'};
    }
  } else if (h && cel) {
    const c = S.clips.find(c => c.uid === cel.dataset.uid);
    pushUndo(); pause(); setSingleSel(c.uid, part);
    const origLinked = S.aclips.filter(a => a.link === c.uid).map(a => ({
      a, origIn: a.in, origOut: a.out,
      followIn: Math.abs(a.in - c.in) < 0.025 && Math.abs(a.shift || 0) < 0.01,
      followOut: Math.abs(a.out - c.out) < 0.025 && Math.abs(a.shift || 0) < 0.01,
      noShift: Math.abs(a.shift || 0) < 0.01,
    }));
    dragState = {type: +h.dataset.edge === 0 ? 'trimL' : 'trimR', uid:c.uid, origIn:c.in, snapT:S.T, snapX:x, origLinked};
  } else if (cel) {
    const uid = cel.dataset.uid;
    const keepMulti = isSel(uid) && selectedCount() > 1;
    if (!keepMulti) setSingleSel(uid, part);
    else S.sel = uid;
    dragState = {type:'move', uid, x0:e.clientX, moved:false, collapseUid: keepMulti ? uid : null, collapsePart: keepMulti ? part : null};
  } else {
    const additive = e.shiftKey || modCtrl;
    const baseSel = additive ? new Set(S.multi) : new Set();
    if (!additive) clearSel();
    dragState = {type:'marquee', x0:x, y0:y, baseSel, moved:false};
  }
  focusArea('tl');
  if (dragState) inner.setPointerCapture(e.pointerId);
  renderClips(); renderInsp(); updateUI();
});
inner.addEventListener('pointermove', e => {
  if (!dragState) return;
  const r = inner.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const wx = e.clientX - wrap.getBoundingClientRect().left;
  if (wx < 30) wrap.scrollLeft -= 14; else if (wx > wrap.clientWidth - 30) wrap.scrollLeft += 14;
  if (dragState.type === 'seek') { seekT(xt(x)); return; }
  if (dragState.type === 'vol') {
    const d = dragState;
    const target = d.kind === 'v' ? S.clips.find(c => c.uid === d.uid) : S.aclips.find(a => a.uid === d.uid);
    if (!target) return;
    d.moved = true;
    const frac = clamp((e.clientY - d.boxTop) / Math.max(1, d.boxH), 0.06, 0.94);
    const nv = pctYToVol(frac);
    target.volume = nv;
    target.mute = nv === 0;
    const pct = Math.round(nv * 100);
    d.vl.style.top = volToPctY(nv).toFixed(1) + '%';
    const sp = d.vl.querySelector('span');
    if (sp) sp.textContent = pct + '%';
    if (d.kind === 'v' && S.clips[curIdx] === target) applyAudio(vids[act], target);
    const xVol = $('#xVol');
    if (xVol && S.sel === d.uid) { xVol.value = pct; fillRange(xVol); const xv = $('#xVolV'); if (xv) xv.textContent = pct + '%'; }
    drawTL();
    return;
  }
  if (dragState.type === 'marquee') {
    const x1 = Math.min(dragState.x0, x), x2 = Math.max(dragState.x0, x);
    const y1 = Math.min(dragState.y0, y), y2 = Math.max(dragState.y0, y);
    if (!dragState.moved && Math.hypot(x - dragState.x0, y - dragState.y0) < 5) return;
    dragState.moved = true;
    const mq = $('#tlMarquee');
    if (mq) { mq.style.display = 'block'; mq.style.left = x1 + 'px'; mq.style.top = y1 + 'px'; mq.style.width = (x2 - x1) + 'px'; mq.style.height = (y2 - y1) + 'px'; }
    const next = new Set(dragState.baseSel);
    const st = starts();
    S.clips.forEach((c, i) => {
      const cx1 = tx(st[i]), cx2 = cx1 + Math.max(6, cdur(c)*S.pps);
      const hitV = x2 >= cx1 && x1 <= cx2 && y2 >= TRK && y1 <= TRK + CH;
      const hitVA = S.media[c.id]?.hasAudio && x2 >= cx1 && x1 <= cx2 && y2 >= VAY && y1 <= VAY + VAH;
      if (hitV || hitVA) next.add(c.uid);
    });
    for (const a of S.aclips) {
      const ax1 = tx(a.start), ax2 = ax1 + Math.max(6, adur(a)*S.pps);
      const ay1 = laneY(a.lane), ay2 = ay1 + laneH(a.lane);
      if (x2 >= ax1 && x1 <= ax2 && y2 >= ay1 && y1 <= ay2) next.add(a.uid);
    }
    S.multi = next;
    S.sel = [...next][0] || null;
    S.selPart = 'v';
    $$('#clipLayer .clip').forEach(el => el.classList.toggle('sel', next.has(el.dataset.uid)));
    $$('#clipLayer .vaclip').forEach(el => el.classList.toggle('linksel', next.has(el.dataset.uid)));
    $$('#clipLayer .aclip').forEach(el => el.classList.toggle('sel', next.has(el.dataset.auid)));
    updateUI();
    return;
  }
  if (dragState.type[0] === 'a') return audioDrag(e, x, y);
  const i = S.clips.findIndex(c => c.uid === dragState.uid), c = S.clips[i], m = S.media[c.id];
  if (dragState.type === 'move') {
    if (!dragState.moved && Math.abs(e.clientX - dragState.x0) < 6) return;
    dragState.moved = true;
    const idx = insertIndexAt(x);
    dragState.to = idx; showDropMark(idx);
    renderClips();
    return;
  }
  const st = starts()[i];
  if (dragState.type === 'trimR') {
    let t = xt(x); if (Math.abs((t - dragState.snapT)*S.pps) < 8) t = dragState.snapT;
    c.out = clamp(c.in + (t - st)*c.speed, c.in + minLen(c), m.duration);
    previewSource(c, c.out - 0.001);
  } else {
    const origStart = st - (c.in - dragState.origIn)/c.speed;
    let t = xt(x); if (Math.abs((t - dragState.snapT)*S.pps) < 8) t = dragState.snapT;
    c.in = clamp(dragState.origIn + (t - origStart)*c.speed, 0, c.out - minLen(c));
    previewSource(c, c.in);
  }
  if (dragState.origLinked) {
    for (const o of dragState.origLinked) {
      let nin = o.followIn ? c.in : o.origIn;
      let nout = o.followOut ? c.out : o.origOut;
      if (o.noShift) {
        nin = Math.max(nin, c.in);
        nout = Math.min(nout, c.out);
      }
      o.a.in = nin;
      o.a.out = nout;
      o.a.lin = c.in;
      o.a.lout = c.out;
    }
  }
  syncLinked({dragging: true}); // ayrılmış / mikrofon sesi videoyla birlikte kırpılır / kayar
  renderClips(); drawTL(); updatePlayhead(); updateUI();
});
function audioDrag(e, x, y) {
  const d = dragState, a = S.aclips.find(a => a.uid === d.uid); if (!a) return;
  const m = S.media[a.id], len = adur(a), others = S.aclips.filter(o => o !== a);
  const edges = others.flatMap(o => [o.start, aend(o)]);
  if (d.type === 'amove') {
    if (!d.moved && Math.abs(e.clientX - d.x0) < 5 && Math.abs(e.clientY - d.y0) < 5) return;
    if (!d.moved) { pushUndo(); d.moved = true; }
    if (d.group && d.group.length > 1) {
      const guids = new Set(d.group.map(g => g.uid));
      const nonGroupEdges = S.aclips.filter(o => !guids.has(o.uid)).flatMap(o => [o.start, aend(o)]);
      let s = Math.max(0, d.origStart + (e.clientX - d.x0)/S.pps);
      const s1 = snapTime(s, 8, nonGroupEdges), s2 = snapTime(s + len, 8, nonGroupEdges) - len;
      s = Math.abs(s1 - s) <= Math.abs(s2 - s) ? s1 : Math.max(0, s2);
      let dt = s - d.origStart;
      const minOrig = d.group.reduce((mn, g) => Math.min(mn, g.origStart), Infinity);
      if (minOrig + dt < 0) dt = -minOrig;
      const canPlace = d.group.every(g => {
        const ga = S.aclips.find(o => o.uid === g.uid); if (!ga) return true;
        const ns = g.origStart + dt, nd = adur(ga);
        return S.aclips.every(o => guids.has(o.uid) || o.lane !== g.origLane || ns >= aend(o) - 1e-4 || ns + nd <= o.start + 1e-4);
      });
      if (canPlace) {
        d.group.forEach(g => {
          const ga = S.aclips.find(o => o.uid === g.uid);
          if (ga) ga.start = g.origStart + dt;
        });
      }
      renderClips(); drawTL();
      return;
    }
    let s = Math.max(0, d.origStart + (e.clientX - d.x0)/S.pps);
    const s1 = snapTime(s, 8, edges), s2 = snapTime(s + len, 8, edges) - len;
    s = Math.abs(s1 - s) <= Math.abs(s2 - s) ? s1 : Math.max(0, s2);
    const maxLane = others.reduce((mx, o) => Math.max(mx, o.lane + 1), 0);
    const lane = clamp(laneAtY(y), 0, maxLane);
    if (laneFree(lane, s, len, a.uid)) { a.start = s; a.lane = lane; }
    else if (laneFree(a.lane, s, len, a.uid)) a.start = s;
  } else {
    if (!d.undo) { pushUndo(); d.undo = true; }
    const sameLane = others.filter(o => o.lane === a.lane);
    if (d.type === 'atrimR') {
      const nextStart = sameLane.filter(o => o.start >= d.origStart + 1e-4).reduce((mn, o) => Math.min(mn, o.start), Infinity);
      let t = snapTime(xt(x), 8, edges);
      t = Math.min(t, nextStart);
      a.out = clamp(a.in + (t - a.start)*a.speed, a.in + 0.05, m.duration);
    } else {
      const prevEnd = sameLane.filter(o => aend(o) <= d.origStart + 1e-4).reduce((mx, o) => Math.max(mx, aend(o)), 0);
      let t = Math.max(prevEnd, snapTime(xt(x), 8, edges));
      let nin = clamp(d.origIn + (t - d.origStart)*a.speed, 0, a.out - 0.05);
      a.in = nin; a.start = d.origStart + (nin - d.origIn)/a.speed;
    }
  }
  renderClips(); drawTL();
}
function endTL() {
  if (!dragState) return;
  const d = dragState; dragState = null; $('#dropMark').style.display = 'none';
  if ($('#tlMarquee')) $('#tlMarquee').style.display = 'none';
  if (d.type === 'vol') {
    d.vl?.classList.remove('dragging');
    changed();
    return;
  }
  if (d.type === 'marquee') { renderClips(); renderInsp(); updateUI(); return; }
  if (d.collapseUid && !d.moved) { setSingleSel(d.collapseUid, d.collapsePart || 'v'); renderClips(); renderInsp(); updateUI(); return; }
  if (d.type === 'move' && d.moved) { const from = S.clips.findIndex(c => c.uid === d.uid); moveClip(from, d.to); renderClips(); return; }
  if (d.type === 'trimL' || d.type === 'trimR') {
    changed(); seekT(S.T); // kırparken gösterilen kare yerine imlecin bulunduğu kareye dön
    return;
  }
  if (d.type[0] === 'a') {
    const list = d.group ? d.group.map(g => S.aclips.find(x => x.uid === g.uid)).filter(Boolean) : [S.aclips.find(a => a.uid === d.uid)].filter(Boolean);
    for (const a of list) {
      if (a.link) { const b = linkBase(a); if (b != null) a.shift = a.start - b; } // elle kaydırmayı hatırla
    }
    compactLanes(); changed(); return;
  }
  renderClips();
}
inner.addEventListener('pointerup', endTL); inner.addEventListener('pointercancel', endTL);
inner.addEventListener('dblclick', e => {
  const vl = e.target.closest('.volline'); if (!vl) return;
  e.preventDefault(); e.stopPropagation();
  const isV = !!vl.dataset.vvol, uid = vl.dataset.vvol || vl.dataset.avol;
  const target = isV ? S.clips.find(c => c.uid === uid) : S.aclips.find(a => a.uid === uid);
  if (!target) return;
  pushUndo();
  target.volume = 1; target.mute = false;
  if (isV && S.clips[curIdx] === target) applyAudio(vids[act], target);
  changed();
  toast('Ses seviyesi %100');
});
function previewSource(c, srcT) { // kırparken kaynağın o karesini göster
  const v = vids[act]; setSrc(v, S.media[c.id]); v.currentTime = clamp(srcT, 0, S.media[c.id].duration); showVid(act);
  curIdx = S.clips.indexOf(c);
}
function insertIndexAt(x) {
  const st = starts(); const t = xt(x);
  for (let i = 0; i < S.clips.length; i++) if (t < st[i] + cdur(S.clips[i])/2) return i;
  return S.clips.length;
}
function showDropMark(idx, audioAt) {
  const dm = $('#dropMark'); dm.style.display = 'block';
  if (audioAt != null) { dm.style.left = tx(audioAt.t) + 'px'; dm.style.top = (laneY(audioAt.lane) - 3) + 'px'; dm.style.height = (laneH(audioAt.lane) + 6) + 'px'; dm.classList.add('a'); return; }
  const st = starts(), t = idx < S.clips.length ? st[idx] : total();
  dm.classList.remove('a'); dm.style.top = (TRK - 4) + 'px'; dm.style.height = (CH + 8) + 'px'; dm.style.left = tx(t) + 'px';
}
const isAudioDropY = y => (S.clips.length || S.aclips.length) && y >= VAY - 4; // video sesi şeridine bırakılan ses ilk katmana gider
// kütüphaneden sürükle-bırak
wrap.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('text/x-klip')) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  const r = inner.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (isAudioDropY(y)) showDropMark(0, {t:Math.max(0, xt(x)), lane:clamp(laneAtY(y), 0, NL - 1)});
  else if (S.clips.length) showDropMark(insertIndexAt(x)); else $('#tlEmpty').classList.add('drag');
});
wrap.addEventListener('dragleave', e => { if (!wrap.contains(e.relatedTarget)) { $('#dropMark').style.display = 'none'; $('#tlEmpty').classList.remove('drag'); } });
wrap.addEventListener('drop', async e => {
  const multiRaw = e.dataTransfer.getData('text/x-klip-multi');
  const p = e.dataTransfer.getData('text/x-klip');
  if (!multiRaw && !p) return;
  e.preventDefault(); e.stopPropagation();
  $('#dropMark').style.display = 'none'; $('#tlEmpty').classList.remove('drag');
  const r = inner.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let paths = [p];
  if (multiRaw) { try { const arr = JSON.parse(multiRaw); if (Array.isArray(arr) && arr.length) paths = arr; } catch {} }
  if (isAudioDropY(y)) {
    let t = Math.max(0, xt(x));
    const lane = clamp(laneAtY(y), 0, NL);
    for (const mp of paths) { await addToTimeline(mp, null, {asAudio:true, start:t, lane}); t = aTotal(); }
  } else {
    let idx = insertIndexAt(x);
    for (const mp of paths) { await addToTimeline(mp, idx); idx++; }
  }
});
$('#viewer').addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/x-klip')) e.preventDefault(); });
$('#viewer').addEventListener('drop', async e => {
  const multiRaw = e.dataTransfer.getData('text/x-klip-multi');
  const p = e.dataTransfer.getData('text/x-klip');
  if (!multiRaw && !p) return;
  e.preventDefault(); e.stopPropagation();
  let paths = [p];
  if (multiRaw) { try { const arr = JSON.parse(multiRaw); if (Array.isArray(arr) && arr.length) paths = arr; } catch {} }
  for (const mp of paths) await addToTimeline(mp);
});

// ---------- Gezgin'den dosya / klasör bırakma
let dragDepth = 0;
const isFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragenter', e => { if (isFiles(e)) { dragDepth++; $('#dropAll').classList.add('on'); } });
document.addEventListener('dragleave', e => { if (isFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('#dropAll').classList.remove('on'); } });
document.addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
const readDir = entry => new Promise(res => {
  const rd = entry.createReader(), out = [];
  const more = () => rd.readEntries(es => { if (!es.length || out.length > 400) return res(out); out.push(...es); more(); }, () => res(out));
  more();
});
const entryFile = en => new Promise(res => en.file(res, () => res(null)));
function uploadFile(f) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('PUT', '/api/upload?name=' + encodeURIComponent(f.name) + '&mtime=' + (f.lastModified || 0));
    x.setRequestHeader('X-Token', TOKEN);
    x.upload.onprogress = ev => { if (ev.lengthComputable) $('#busyPct').textContent = Math.floor(ev.loaded/ev.total*100) + '%'; };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status === 200 && !j.error ? res(j) : rej(new Error(j.error || x.statusText)); };
    x.onerror = () => rej(new Error('Yükleme başarısız'));
    x.send(f);
  });
}
const MEDIA_RE = /\.(mp4|mov|mkv|webm|avi|m4v|ts|mts|m2ts|flv|wmv|3gp|mp3|wav|m4a|aac|ogg|flac|opus)$/i;
// masaüstü uygulaması: bırakılan dosyaların gerçek yolları pencereden gelir (arama/kopyalama yok)
const DESKTOP = new URLSearchParams(location.search).has('desktop');
window.desktopDrop = async paths => {
  dragDepth = 0; $('#dropAll').classList.remove('on');
  let items = [];
  try { items = (await api('/api/classify', {paths})).items; } catch (e) { return alertModal('Bırakılanlar açılamadı', e.message); }
  const projItem = items.find(i => i.kind === 'project');
  if (projItem) { await openProjectFile(projItem.path); return; }
  const dir = items.find(i => i.kind === 'dir');
  if (dir) { await openFolder(dir.path); toast('Klasör açıldı'); }
  const files = items.filter(i => i.kind === 'file');
  if (items.some(i => i.kind === 'other')) toast('Desteklenmeyen dosyalar atlandı');
  for (const f of files) {
    try {
      const m = await ensureMedia(f.path);
      addImported([{path:m.path, name:m.name, size:m.size, mtime:m.mtime, imported:!dir, m}]);
      if (!dir) await addToTimeline(m.path);
    } catch (err) { alertModal(`"${f.path.split(/[\\/]/).pop()}" açılamadı`, err.message); }
  }
};
document.addEventListener('drop', async e => {
  if (!isFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $('#dropAll').classList.remove('on');
  if (DESKTOP) return; // yolları masaüstü penceresi gönderir (desktopDrop)
  const items = [...e.dataTransfer.items].map(it => ({entry: it.webkitGetAsEntry?.(), file: it.getAsFile?.()}));
  const hints = [S.lib.dir].filter(Boolean);
  // klasör bırakıldıysa: bilgisayarda bul ve kütüphanede aç
  const dirItem = items.find(it => it.entry && it.entry.isDirectory);
  if (dirItem) {
    busy(true, `"${dirItem.entry.name}" klasörü aranıyor…`, '');
    const kids = (await readDir(dirItem.entry)).filter(en => en.isFile && MEDIA_RE.test(en.name)).slice(0, 12);
    const children = [];
    for (const k of kids) { const f = await entryFile(k); if (f) children.push({name:f.name, size:f.size}); }
    let r = null;
    try { r = await api('/api/locate', {kind:'dir', name:dirItem.entry.name, children, hints}); } catch {}
    busy(false);
    if (r && r.path) { await openFolder(r.path); toast('Klasör açıldı: ' + dirItem.entry.name); }
    else {
      openModal(`<h2>Klasörün yeri bulunamadı</h2><p style="margin-top:6px">"${esc(dirItem.entry.name)}" klasörünü bilgisayarda otomatik bulamadım. Klasör seçme penceresinden bir kez seçersen kütüphaneye eklenir.</p>
        <div class="actions"><button class="btn" onclick="closeModal()">Vazgeç</button><button class="btn primary" id="lcPick">Klasörü seç</button></div>`);
      $('#lcPick').onclick = () => { closeModal(); openFolder(); };
    }
    return;
  }
  for (const it of items) {
    const f = it.file; if (!f) continue;
    if (!MEDIA_RE.test(f.name)) { toast(`"${f.name}" desteklenmiyor`); continue; }
    busy(true, `"${f.name}" açılıyor…`, '');
    try {
      let path = null;
      try { path = (await api('/api/locate', {kind:'file', name:f.name, size:f.size, mtime:f.lastModified/1000, hints})).path; } catch {}
      let m;
      if (path) m = await ensureMedia(path);
      else { $('#busyText').textContent = `"${f.name}" kopyalanıyor…`; m = regMedia(await uploadFile(f)); }
      addImported([{path:m.path, name:f.name, size:m.size, mtime:f.lastModified/1000, imported:true, m}]);
      busy(false);
      await addToTimeline(m.path);
    } catch (err) { busy(false); alertModal(`"${f.name}" açılamadı`, err.message); }
  }
});

// ============================================================ inspector
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
const SV = p => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICO = {
  split: SV('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>'),
  dup: SV('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'),
  del: SV('<path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/>'),
  detach: SV('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/><path d="M2 2l6 6"/>'),
  link: SV('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  unlink: SV('<path d="M18.8 13.4l1.7-1.7a5 5 0 0 0-7-7L11.8 6.4M5.2 10.6l-1.7 1.7a5 5 0 0 0 7 7l1.7-1.7M8 2v3M2 8h3M16 22v-3M22 16h-3"/>'),
  mute: SV('<path d="M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>'),
  vol: SV('<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>'),
  align: SV('<path d="M12 3v18M5 8l-3 4 3 4M19 8l3 4-3 4"/>'),
  music: SV('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  mic: SV('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/>'),
};
const actBar = items => `<div class="iact">${items.filter(Boolean).map(([id, ic, label, cls, tip]) =>
  `<button class="abtn ${cls || ''}" id="${id}"${tip ? ` title="${tip}"` : ''}>${ICO[ic]}<span>${label}</span></button>`).join('')}</div>`;
const rangeRow = (id, label, min, max, step, val, txt) =>
  `<div class="rrow"><div class="rtop"><span>${label}</span><b class="mono" id="${id}V">${txt}</b></div>
   <input type="range" class="rng" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
function fillRange(r) { r.style.setProperty('--p', ((r.value - r.min)/(r.max - r.min)*100) + '%'); }
// tek tek kaydırıcıları bağla: sürüklerken canlı güncelle, bırakınca kaydet (tek geri alma adımı)
function bindRange(id, onInput, fmtV) {
  const r = $('#' + id); if (!r) return;
  fillRange(r);
  r.oninput = () => { if (!r._u) { pushUndo(); r._u = 1; } fillRange(r); onInput(+r.value); if (fmtV) $('#' + id + 'V').textContent = fmtV(+r.value); };
  r.onchange = () => { r._u = 0; changed(); };
}
// ses seviyesi + aç/kapa + giriş/çıkış geçişi (video sesi ve ses klipleri ortak)
function audioCard(o, k, maxFade) {
  return `<div class="pcard">
    <div class="ptitle">${ICO.vol}<span>Ses seviyesi</span><label class="switch mini" title="Sesi kapat"><input type="checkbox" id="xMute" ${o[k.mute] ? '' : 'checked'}><i></i></label></div>
    <div class="audnote">${SV('<circle cx="12" cy="12" r="9"/><path d="M12 10v6M12 7h.01"/>')}<span>Klip sesi (dışa aktarmaya uygulanır)</span></div>
    ${rangeRow('xVol', o[k.mute] ? 'Kapalı' : 'Seviye', 0, 200, 5, Math.round(o[k.vol]*100), Math.round(o[k.vol]*100) + '%')}
    <div class="presets">${[0, 50, 100, 150, 200].map(v => `<button data-v="${v}" class="${Math.round(o[k.vol]*100) === v ? 'on' : ''}">${v}%</button>`).join('')}</div>
  </div>
  <div class="pcard">
    <div class="ptitle">${SV('<path d="M3 20L12 4l9 16"/>')}<span>Yumuşak giriş / çıkış</span></div>
    ${rangeRow('xFi', 'Giriş (fade in)', 0, maxFade, 0.1, o[k.fi] || 0, (o[k.fi] || 0).toFixed(1) + ' sn')}
    ${rangeRow('xFo', 'Çıkış (fade out)', 0, maxFade, 0.1, o[k.fo] || 0, (o[k.fo] || 0).toFixed(1) + ' sn')}
  </div>`;
}
function bindAudioCard(o, k, maxLen, onLive) {
  const vol = v => { o[k.vol] = v/100; onLive && onLive(); drawTL(); };
  bindRange('xVol', vol, v => v + '%');
  $$('.presets button[data-v]').forEach(b => b.onclick = () => { pushUndo(); o[k.vol] = +b.dataset.v/100; o[k.mute] = false; onLive && onLive(); changed(); });
  $('#xMute').onchange = e => { pushUndo(); o[k.mute] = !e.target.checked; onLive && onLive(); changed(); seekT(S.T); };
  bindRange('xFi', v => { o[k.fi] = Math.min(v, maxLen/2); drawTL(); }, v => Math.min(v, maxLen/2).toFixed(1) + ' sn');
  bindRange('xFo', v => { o[k.fo] = Math.min(v, maxLen/2); drawTL(); }, v => Math.min(v, maxLen/2).toFixed(1) + ' sn');
}
const ihead = (img, title, pills, badge, cls) => `<div class="ihead">${img}<div class="ihtxt"><div class="ihrow"><span class="badge ${cls}">${badge}</span></div><b title="${esc(title)}">${esc(title)}</b><div class="ipills">${pills}</div></div></div>`;

const DEF_ACC = { zoom: true, color: false, trans: false, speed: false, audio: false, aud_vol: true, aud_fx: false, m_aud: true, m_spd: true };
let inspAcc = Object.assign({}, DEF_ACC, LS.get('inspAcc', {}));
function accSection(key, iconSvg, title, bodyHtml, { dirty = false, val = '', valId = '', open } = {}) {
  const isOpen = open !== undefined ? open : !!inspAcc[key];
  return `<div class="iacc ${isOpen ? 'open' : ''}" data-acc="${key}">
    <button type="button" class="iacchd">
      <span class="iacc-ico">${iconSvg}</span>
      <span class="iacc-ttl">${esc(t(title))}</span>
      <span class="iacc-val mono"${valId ? ` id="${valId}"` : ''}>${esc(val)}</span>
      ${dirty ? '<i class="accdot"></i>' : ''}
      <svg class="iacc-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <div class="iaccbd">${bodyHtml}</div>
  </div>`;
}
function bindAccordions(root) {
  root.querySelectorAll('.iacc > .iacchd').forEach(btn => {
    btn.onclick = () => {
      const box = btn.closest('.iacc');
      const key = box.dataset.acc;
      const next = !box.classList.contains('open');
      box.classList.toggle('open', next);
      inspAcc[key] = next;
      LS.set('inspAcc', inspAcc);
    };
  });
}

function renderInsp() {
  const el = $('#insp');
  if (selectedCount() > 1) return renderInspMulti(el);
  const a = selA();
  if (a) return renderInspAudio(el, a);
  const c = selClip();
  if (!c) {
    const [W, H] = canvasDims();
    el.innerHTML = `<div class="inspempty">
      <div class="insphero">
        <div class="emptyico"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></div>
        <div><h3>Klip seçilmedi</h3><p>Timeline'da bir klibe ya da sesine tıkla; tüm ayarları burada açılır.</p></div>
      </div>
      <div class="statgrid">
        <div><small>Klip</small><b>${S.clips.length}</b></div>
        <div><small>Ses klibi</small><b>${S.aclips.length}</b></div>
        <div><small>Süre</small><b class="mono">${fmt(projDur())}</b></div>
        <div><small>Tuval</small><b class="mono">${S.clips.length ? W + '×' + H : '—'}</b></div>
      </div>
      <div class="kcard">
        <div class="ktitle">${t('Hızlı kısayollar')}</div>
        <div class="kgrid">
          <span>Böl</span><span class="kbd">S</span>
          <span>Kırp</span><span><span class="kbd">Q</span> <span class="kbd">W</span></span>
          <span>Oynat</span><span class="kbd">Boşluk</span>
          <span>Kare yakala</span><span class="kbd">Ctrl+Shift+S</span>
        </div>
      </div>
      <div class="tip">💡 Zoom atmak için: S ile böl, ikinci parçayı seç, önizlemede tekerlekle yakınlaştır (%10 adım).</div>
      <div class="tip">🎵 Müzik eklemek için: timeline'ın solundaki + Ses ekle'ye bas ya da kütüphaneden bir dosyayı ses katmanına sürükle.</div></div>`;
    return;
  }
  if (S.selPart === 'a' && S.media[c.id].hasAudio) return renderInspVA(el, c);
  const m = S.media[c.id], clipIdx = S.clips.indexOf(c);
  const fx = c.fx || {};
  const zoomDirty = Math.abs(c.k0.z - 1) > 0.005 || Math.abs(c.k0.cx - 0.5) > 0.005 || Math.abs(c.k0.cy - 0.5) > 0.005 || !!c.k1;
  const colorDirty = Math.abs(fx.brightness || 0) > 1e-3 || Math.abs((fx.contrast ?? 1) - 1) > 1e-3
    || Math.abs((fx.saturation ?? 1) - 1) > 1e-3 || Math.abs(fx.sharpen || 0) > 1e-3
    || !!(fx.rotate || fx.flipH || fx.flipV);
  const transDirty = !!(c.trans && c.trans.type && c.trans.type !== 'none');
  const spdDirty = Math.abs((c.speed || 1) - 1) > 1e-3;
  const audDirty = !!(c.mute || c.detached || Math.abs((c.volume ?? 1) - 1) > 1e-3 || c.afi > 0 || c.afo > 0 || c.denoise || c.compress || c.gate);

  const zoomBody = `<div class="pcard trimcard">
      <div class="iacc-subbar"><span>${t('Zaman aralığı')}</span><b class="mono">${fmt(cdur(c))}</b></div>
      <div class="trimgrid">
        <div><small>Başlangıç</small><b class="mono">${fmt(c.in)}</b></div>
        <div><small>Bitiş</small><b class="mono">${fmt(c.out)}</b></div>
        <div><small>Süre</small><b class="mono">${fmt(cdur(c))}</b></div>
      </div>
    </div>
    <div class="pcard">
      <div class="iacc-subbar"><span>Zoom</span><b class="mono" id="iZoomV"></b></div>
      <div class="zrow"><button class="ib sm" id="iZm">−</button><input type="range" class="rng" id="iZoom" min="25" max="400" step="5"><button class="ib sm" id="iZp">+</button></div>
      <div class="presets"><button id="iFit">Sığdır</button><button id="iFill">Doldur</button><button id="iCenter">Ortala</button></div>
      <div class="phint">Önizlemede tekerlek: %10 (Shift ile %1) · sürükle: kaydır · çift tık: sığdır</div>
      ${c.k1 ? `<div class="hint warn">Bu klipte eski bir zoom animasyonu var. <a href="#" id="iNoAnim" style="color:var(--acc2)">Kaldır</a></div>` : ''}
    </div>`;

  const spdBody = `<div class="pcard">
      <div class="iacc-subbar"><span>${t('Hız')}</span><b class="mono" id="spdDurV">${fmt(cdur(c))}</b></div>
      <div class="sgrid" id="iSpeed">${SPEEDS.map(s => `<button class="${Math.abs(c.speed - s) < 0.01 ? 'on' : ''}" data-v="${s}">${s}×</button>`).join('')}</div>
      <div style="margin-top:10px">${rangeRow('iSpeedRng', 'Özel hız', 25, 400, 5, Math.round(c.speed * 100), +c.speed.toFixed(2) + '×')}</div>
      ${c.speed < 1 && m.fps >= 90 ? `<div class="phint ok">✓ Kaynak ${Math.round(m.fps)} fps — ${c.speed}× ağır çekim akıcı görünür.</div>` : ''}
      ${c.speed < 1 && m.fps < 50 ? `<div class="phint warn">Kaynak ${Math.round(m.fps)} fps; ağır çekim biraz takılabilir.</div>` : ''}
      ${c.speed !== 1 ? '<div class="phint">Ses de aynı hızla oynar (perdesi korunur).</div>' : ''}
    </div>`;

  const audBody = !m.hasAudio ? `<div class="pcard"><div class="phint">Bu klipte ses yok.</div></div>`
    : c.detached ? `<div class="pcard"><div class="phint">Bu klibin sesi alt katmana ayrıldı ve videoyla senkron. Ayarlamak için ses klibini seç.</div>
        <div class="presets"><button id="iSelAudio">Ses klibini seç</button><button id="iRelink">Sesi geri bağla</button></div></div>`
    : audioCard(c, {vol:'volume', mute:'mute', fi:'afi', fo:'afo'}, Math.min(5, cdur(c)/2))
      + `<div id="accAudFxHost"></div>`
      + ((m.audioTracks || 1) > 1 ? `<div class="pcard"><div class="phint">Bu videoda ${m.audioTracks} ses izi var (ör. oyun + mikrofon). Diğer izler alt katmanlarda; her birinin seviyesini ayrı ayarlayabilirsin.</div></div>` : '');

  const zoomVal = Math.abs(c.k0.z - 1) > 0.005 ? Math.round(c.k0.z * 100) + '%' : '';
  const spdVal = Math.abs((c.speed || 1) - 1) > 0.005 ? (+c.speed.toFixed(2) + '×') : '';
  const audVal = !m.hasAudio ? t('Yok') : c.detached ? t('Ayrık') : c.mute ? '🔇' : Math.abs((c.volume ?? 1) - 1) > 0.005 ? Math.round(c.volume * 100) + '%' : '';
  const transVal = transDirty ? ((c.trans.dur || 0.5).toFixed(1) + 's') : '';

  const icons = {
    img: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-4-4 3-3-2-6 5"/></svg>',
    col: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 8l6-3M12 13l7-3"/></svg>',
    tr:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>',
    spd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 13l4-4M4 14a8 8 0 1 1 16 0"/></svg>',
    aud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7"/></svg>',
  };

  const pills = `<span class="ipill mono">${fmt(cdur(c))}</span><span class="ipill mono">${m.width}×${m.height}</span><span class="ipill mono">${+m.fps.toFixed(0)}fps</span>`;
  el.innerHTML = `<div class="itop">${ihead(`<img class="ithumb" src="/api/thumb?id=${m.id}&i=0&n=1&hq=1">`, m.name, pills, 'VİDEO', 'v')}`
    + actBar([['iSplit', 'split', 'Böl', '', 'İmleçten böl (S)'], ['iDup', 'dup', 'Çoğalt', '', 'Ctrl+D'],
        m.hasAudio ? (c.detached ? ['iRelink2', 'link', 'Sesi bağla', '', 'Ayrılmış sesi videoya geri bağla'] : ['iDetach', 'detach', 'Sesi ayır', '', 'Sesi alt katmana ayır (U)']) : null,
        ['iDel', 'del', 'Sil', 'danger', 'Del']])
    + `</div><div class="ibody iacc-list">`
    + accSection('zoom', icons.img, 'Görüntü ve Zoom', zoomBody, { dirty: zoomDirty, val: zoomVal, valId: 'accZoomVal' })
    + accSection('color', icons.col, 'Renk ve döndürme', '<div id="accColorHost"></div>', { dirty: colorDirty })
    + (clipIdx > 0 ? accSection('trans', icons.tr, 'Geçiş efekti', '<div id="accTransHost"></div>', { dirty: transDirty, val: transVal }) : '')
    + accSection('speed', icons.spd, 'Hız', spdBody, { dirty: spdDirty, val: spdVal, valId: 'accSpdVal' })
    + accSection('audio', icons.aud, 'Ses', audBody, { dirty: audDirty, val: audVal, valId: 'accAudVal' })
    + `</div>`;

  bindAccordions(el);
  $('#iSplit').onclick = split; $('#iDup').onclick = dupClip; $('#iDel').onclick = delClip;
  if ($('#iDetach')) $('#iDetach').onclick = () => detachAudio(c);
  const relink = () => { const a = S.aclips.find(a => a.link === c.uid && !a.track); relinkAudio(c, a); };
  if ($('#iRelink2')) $('#iRelink2').onclick = relink;
  if ($('#iRelink')) $('#iRelink').onclick = relink;
  if ($('#iSelAudio')) $('#iSelAudio').onclick = () => { const a = S.aclips.find(a => a.link === c.uid && !a.track); if (a) { S.sel = a.uid; renderClips(); renderInsp(); } else toast('Ayrılmış ses klibi silinmiş'); };

  const kOf = () => c.k0, zs = $('#iZoom');
  if (zs) {
    zs.oninput = () => { if (!zs._u) { pushUndo(); zs._u = 1; } const k = kOf(); k.z = +zs.value/100; normK(m, k); placeVideo(); renderInspValues(); };
    zs.onchange = () => { zs._u = 0; changed(); };
  }
  const setK = fn => { pushUndo(); fn(kOf()); normK(m, kOf()); changed(); };
  if ($('#iZm')) $('#iZm').onclick = () => setK(k => { k.z = Math.round((k.z - .1)*10)/10; });
  if ($('#iZp')) $('#iZp').onclick = () => setK(k => { k.z = Math.round((k.z + .1)*10)/10; });
  if ($('#iFit')) $('#iFit').onclick = () => setK(k => Object.assign(k, DEFK()));
  if ($('#iFill')) $('#iFill').onclick = () => setK(k => { const [W, H] = canvasDims(); k.z = Math.max(W/m.width, H/m.height)/Math.min(W/m.width, H/m.height); });
  if ($('#iCenter')) $('#iCenter').onclick = () => setK(k => { k.cx = .5; k.cy = .5; });
  if ($('#iNoAnim')) $('#iNoAnim').onclick = e => { e.preventDefault(); pushUndo(); c.k1 = null; changed(); };

  renderClipColorCard($('#accColorHost'), c, true);
  if (clipIdx > 0) renderClipTransCard($('#accTransHost'), c, clipIdx, true);

  if ($('#iSpeed')) $('#iSpeed').onclick = e => { const b = e.target.closest('button'); if (!b) return; pushUndo(); const i = S.clips.indexOf(c); c.speed = +b.dataset.v; changed(); seekT(starts()[i]); };
  if ($('#iSpeedRng')) {
    bindRange('iSpeedRng', v => {
      c.speed = Math.round(v) / 100;
      if ($('#spdDurV')) $('#spdDurV').textContent = fmt(cdur(c));
      if ($('#accSpdVal')) {
        $('#accSpdVal').textContent = Math.abs((c.speed || 1) - 1) > 0.005 ? (+c.speed.toFixed(2) + '×') : '';
      }
      $$('#iSpeed button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.v - c.speed) < 0.01));
      const curA = clipAt(S.T);
      if (curA && curA.c === c) applyAudio(vids[act], c);
      renderClips(); drawTL(); updateUI();
    }, v => +(v / 100).toFixed(2) + '×');
  }

  if (m.hasAudio && !c.detached) {
    bindAudioCard(c, {vol:'volume', mute:'mute', fi:'afi', fo:'afo'}, cdur(c), () => {
      if (S.clips[curIdx] === c) applyAudio(vids[act], c);
      if ($('#accAudVal')) $('#accAudVal').textContent = c.mute ? '🔇' : Math.abs((c.volume ?? 1) - 1) > 0.005 ? Math.round(c.volume * 100) + '%' : '';
    });
    renderAudioFxCard($('#accAudFxHost'), c, false, true);
  }
  renderInspValues();
}
// videonun kendi sesi (Video sesi şeridi) — ayırmadan düzenleme
function renderInspVA(el, c) {
  const m = S.media[c.id];
  const vaPills = `<span class="ipill mono">${fmt(cdur(c))}</span>${(m.audioTracks || 1) > 1 ? `<span class="ipill mono">iz 1/${m.audioTracks}</span>` : ''}`;
  const audVal = c.detached ? t('Ayrık') : c.mute ? '🔇' : Math.abs((c.volume ?? 1) - 1) > 0.005 ? Math.round(c.volume * 100) + '%' : '';
  const fxDirty = !!(c.denoise || c.compress || c.gate);
  const volBody = c.detached ? `<div class="pcard"><div class="phint">Bu ses alt katmana ayrıldı.</div></div>`
    : audioCard(c, {vol:'volume', mute:'mute', fi:'afi', fo:'afo'}, Math.min(5, cdur(c)/2))
      + `<div class="pcard"><div class="phint">🔗 Video sesi videoya bağlı: videoyu kırpınca, taşıyınca, bölünce ses de birlikte gider. Bağımsız düzenlemek için Sesi ayır.</div></div>`;
  el.innerHTML = `<div class="itop">${ihead(`<div class="iico va">${ICO.vol}</div>`, m.name, vaPills, 'VİDEO SESİ', 'va')}`
    + actBar([['iSplit', 'split', 'Böl', '', 'Video ile birlikte böler (S)'],
        c.detached ? ['iRelink2', 'link', 'Sesi bağla'] : ['iDetach', 'detach', 'Sesi ayır', '', 'Bağımsız ses klibi yap (U)'],
        ['iMuteBtn', c.mute ? 'vol' : 'mute', c.mute ? 'Sesi aç' : 'Sessize al'],
        ['iDel', 'del', 'Sesi sil', 'danger', 'Video sesini kapatır']])
    + `</div><div class="ibody iacc-list">`
    + accSection('aud_vol', ICO.vol, 'Ses seviyesi ve solma', volBody, { dirty: !!(c.mute || Math.abs((c.volume ?? 1) - 1) > 1e-3 || c.afi > 0 || c.afo > 0), val: audVal, valId: 'accAudVal' })
    + (!c.detached ? accSection('aud_fx', ICO.mic, 'Ses temizleme ve efektler', '<div id="accAudFxHost"></div>', { dirty: fxDirty }) : '')
    + `</div>`;
  bindAccordions(el);
  $('#iSplit').onclick = split;
  if ($('#iDetach')) $('#iDetach').onclick = () => detachAudio(c);
  if ($('#iRelink2')) $('#iRelink2').onclick = () => relinkAudio(c, S.aclips.find(a => a.link === c.uid && !a.track));
  $('#iMuteBtn').onclick = () => { pushUndo(); c.mute = !c.mute; changed(); seekT(S.T); };
  $('#iDel').onclick = () => { pushUndo(); c.mute = true; changed(); seekT(S.T); toast('Video sesi kapatıldı (Ctrl+Z ile geri al)'); };
  if (!c.detached) {
    bindAudioCard(c, {vol:'volume', mute:'mute', fi:'afi', fo:'afo'}, cdur(c), () => {
      if (S.clips[curIdx] === c) applyAudio(vids[act], c);
      if ($('#accAudVal')) $('#accAudVal').textContent = c.mute ? '🔇' : Math.abs((c.volume ?? 1) - 1) > 0.005 ? Math.round(c.volume * 100) + '%' : '';
    });
    renderAudioFxCard($('#accAudFxHost'), c, false, true);
  }
}
function renderInspMulti(el) {
  const vs = selectedVideos(), as = selectedAudios(), all = [...vs, ...as];
  const tot = all.length, allMuted = all.every(x => x.mute);
  const avgVol = Math.round(all.reduce((s, x) => s + (x.volume ?? 1), 0) / Math.max(1, tot) * 100);
  const mPills = `${vs.length ? `<span class="ipill mono">${vs.length} ${t('Video')}</span>` : ''}${as.length ? `<span class="ipill mono">${as.length} ${t('Ses')}</span>` : ''}`;
  const volBody = `<div class="pcard">
      <div class="iacc-subbar"><span>${t('Klip sesi (dışa aktarmaya uygulanır)')}</span><b class="mono" id="mVolV">${avgVol}%</b></div>
      ${rangeRow('mVol', 'Seviye', 0, 200, 5, avgVol, avgVol + '%')}
      <div class="presets">${[0, 50, 100, 150, 200].map(v => `<button data-mv="${v}" class="${avgVol === v ? 'on' : ''}">${v}%</button>`).join('')}</div>
    </div>`;
  const spdBody = `<div class="pcard">
      <div class="sgrid" id="mSpeed">${SPEEDS.map(s => `<button class="${vs.every(c => Math.abs(c.speed - s) < 0.01) ? 'on' : ''}" data-v="${s}">${s}×</button>`).join('')}</div>
    </div>`;
  const spdIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 13l4-4M4 14a8 8 0 1 1 16 0"/></svg>';
  el.innerHTML = `<div class="itop">${ihead(`<div class="iico va">${ICO.dup}</div>`, `${tot} ${t('seçili')}`, mPills, t('ÇOKLU SEÇİM'), 'va')}`
    + actBar([
        ['mDup', 'dup', 'Çoğalt', '', 'Ctrl+D'],
        ['mMute', allMuted ? 'vol' : 'mute', allMuted ? 'Sesi aç' : 'Sessize al'],
        ['mClear', 'unlink', 'Seçimi temizle'],
        ['mDel', 'del', 'Sil', 'danger', 'Del'],
      ])
    + `</div><div class="ibody iacc-list">`
    + accSection('m_aud', ICO.vol, 'Ses seviyesi', volBody, { val: avgVol + '%', valId: 'accMAudVal' })
    + (vs.length ? accSection('m_spd', spdIcon, 'Hız', spdBody, { val: vs.length + ' ' + t('Video') }) : '')
    + `</div>`;
  bindAccordions(el);
  $('#mDup').onclick = dupClip;
  $('#mDel').onclick = delClip;
  $('#mClear').onclick = () => { clearSel(); renderClips(); renderInsp(); updateUI(); };
  $('#mMute').onclick = () => { pushUndo(); all.forEach(x => x.mute = !allMuted); changed(); seekT(S.T); };
  bindRange('mVol', v => { all.forEach(x => { x.volume = v / 100; x.mute = false; }); $('#mVolV').textContent = v + '%'; if ($('#accMAudVal')) $('#accMAudVal').textContent = v + '%'; drawTL(); }, v => v + '%');
  $$('[data-mv]').forEach(b => b.onclick = () => { pushUndo(); const nv = +b.dataset.mv / 100; all.forEach(x => { x.volume = nv; x.mute = false; }); changed(); seekT(S.T); });
  if ($('#mSpeed')) $('#mSpeed').onclick = e => { const b = e.target.closest('button'); if (!b) return; pushUndo(); vs.forEach(c => c.speed = +b.dataset.v); changed(); seekT(S.T); };
}
function renderInspAudio(el, a) {
  const m = S.media[a.id], link = a.link && S.clips.find(c => c.uid === a.link), mic = isMicClip(a);
  const kind = mic ? t('MİKROFON SESİ') : a.track ? `SES İZİ ${a.track + 1}` : link ? 'AYRILMIŞ SES' : 'SES';
  const aPills = `<span class="ipill mono">${fmt(a.start)} → ${fmt(aend(a))}</span><span class="ipill mono">${fmt(adur(a))}</span>${a.speed !== 1 ? `<span class="ipill mono">${a.speed}×</span>` : ''}`;
  const audVal = a.mute ? '🔇' : Math.abs((a.volume ?? 1) - 1) > 0.005 ? Math.round(a.volume * 100) + '%' : '';
  const volDirty = !!(a.mute || Math.abs((a.volume ?? 1) - 1) > 1e-3 || a.fadeIn > 0 || a.fadeOut > 0);
  const fxDirty = !!(a.denoise || a.compress || a.duck || a.gate);
  const volBody = `${audioCard(a, {vol:'volume', mute:'mute', fi:'fadeIn', fo:'fadeOut'}, 5)}
      ${aend(a) > total() + .01 && total() > 0 ? `<div class="pcard"><div class="phint warn">Bu ses videonun bitişinden uzun; video bitince kesilir.</div></div>` : ''}
      ${link ? `<div class="pcard"><div class="phint">🔗 <b>Videoya bağlı</b> — video kırpılınca / taşınınca ses de senkron gelir.${Math.abs(a.shift || 0) > 0.005 ? ` Elle kaydırma: <b class="mono">${(a.shift > 0 ? '+' : '') + a.shift.toFixed(2)} sn</b>` : ''}</div>
        <div class="presets">${Math.abs(a.shift || 0) > 0.005 ? '<button id="aUnlink">Bağı kopar</button>' : ''}${link.detached && !a.track ? '<button id="aRelink">Videoya geri bağla</button>' : ''}</div></div>`
        : `<div class="pcard"><div class="phint">Sürükle: zamanda kaydır · kenarlar: kırp · yukarı/aşağı: başka katmana taşı</div></div>`}`;
  const fxOpen = LS.get('inspAcc', null)?.aud_fx !== undefined ? inspAcc.aud_fx : (mic || fxDirty);
  el.innerHTML = `<div class="itop">${ihead(`<div class="iico ${mic || a.track ? 'mic' : 'a'}">${mic || a.track ? ICO.mic : ICO.music}</div>`, m.name, aPills, kind, mic || a.track ? 'mic' : 'a')}`
    + actBar([['aSplit', 'split', 'Böl', '', 'İmleçten böl (S)'], ['aDup', 'dup', 'Çoğalt', '', 'Ctrl+D'],
        link && Math.abs(a.shift || 0) > 0.005 ? ['aAlign', 'align', 'Hizala', '', 'Videoyla senkrona hizala'] : (link ? ['aUnlink', 'unlink', 'Bağı kopar', '', 'Videodan bağımsız yap'] : null),
        ['aDel', 'del', 'Sil', 'danger', 'Del']])
    + `</div><div class="ibody iacc-list">`
    + accSection('aud_vol', ICO.vol, 'Ses seviyesi ve solma', volBody, { dirty: volDirty, val: audVal, valId: 'accAudVal' })
    + accSection('aud_fx', ICO.mic, 'Ses temizleme ve efektler', '<div id="accAudFxHost"></div>', { dirty: fxDirty, open: fxOpen })
    + `</div>`;
  bindAccordions(el);
  bindAudioCard(a, {vol:'volume', mute:'mute', fi:'fadeIn', fo:'fadeOut'}, adur(a), () => {
    if ($('#accAudVal')) $('#accAudVal').textContent = a.mute ? '🔇' : Math.abs((a.volume ?? 1) - 1) > 0.005 ? Math.round(a.volume * 100) + '%' : '';
  });
  renderAudioFxCard($('#accAudFxHost'), a, true, true);
  $('#aSplit').onclick = split; $('#aDup').onclick = dupClip; $('#aDel').onclick = delClip;
  if ($('#aRelink')) $('#aRelink').onclick = () => relinkAudio(link, a);
  if ($('#aAlign')) $('#aAlign').onclick = () => { pushUndo(); a.shift = 0; changed(); toast('Ses videoyla hizalandı'); };
  if ($('#aUnlink')) $('#aUnlink').onclick = () => { pushUndo(); a.link = null; changed(); toast('Bağ koparıldı — ses artık videodan bağımsız'); };
}
function renderInspValues() {
  const c = selClip(); if (!c || !$('#iZoom')) return;
  const k = c.k0, pct = Math.round(k.z * 100);
  $('#iZoom').value = pct; fillRange($('#iZoom'));
  $('#iZoomV').textContent = pct + '%';
  if ($('#accZoomVal')) $('#accZoomVal').textContent = Math.abs(k.z - 1) > 0.005 ? pct + '%' : '';
}

function playClip(c) { const i = S.clips.indexOf(c); seekT(starts()[i]); play(); }

// ---------- ses ayırma / geri bağlama
function detachAudio(c) {
  const m = S.media[c.id];
  if (!m.hasAudio) return toast('Bu klipte ses yok');
  if (c.detached) return toast('Ses zaten ayrılmış');
  pushUndo();
  const st = starts()[S.clips.indexOf(c)], d = cdur(c);
  const a = {uid:uid(), id:c.id, in:c.in, out:c.out, speed:c.speed, start:st, volume:c.volume, mute:c.mute, fadeIn:0, fadeOut:0,
    link:c.uid, lin:c.in, lout:c.out, shift:0, lane:freeLane(st, d)};
  c.detached = true;
  S.aclips.push(a); setSingleSel(a.uid, 'a');
  changed(); seekT(S.T);
  toast('Ses alt şeride ayrıldı — videoyla senkron kalır, ayrıca düzenleyebilirsin');
}
function relinkAudio(c, a) {
  if (!c) return toast('Bağlı video klibi bulunamadı');
  pushUndo();
  c.detached = false;
  if (a) S.aclips = S.aclips.filter(x => x !== a);
  compactLanes(); setSingleSel(c.uid, 'v'); changed(); seekT(S.T); toast('Ses videoya geri bağlandı');
}

// ============================================================ transport & keys
function stepFrame(d) { pause(); seekT(S.T + d); keepVisible(); }
function keepVisible() { const x = tx(S.T) - wrap.scrollLeft; if (x < 20 || x > wrap.clientWidth - 20) wrap.scrollLeft = tx(S.T) - wrap.clientWidth/2; }
function jumpClip(d) {
  const st = starts(); if (!st.length) return;
  const pts = [...st, total()];
  let t;
  if (d > 0) t = pts.find(p => p > S.T + 1e-3) ?? total(); else t = [...pts].reverse().find(p => p < S.T - 1e-3) ?? 0;
  pause(); seekT(t); keepVisible();
  const a = clipAt(S.T); if (a) { setSingleSel(a.c.uid, 'v'); renderClips(); renderInsp(); updateUI(); }
}
function updateUI() {
  const has = S.clips.length > 0, any = has || S.aclips.length > 0, selN = selectedCount();
  ['#bStart','#bPrev','#bPlay','#bNext','#bEnd','#bFs'].forEach(s => $(s).disabled = !any);
  if ($('#bSnap')) $('#bSnap').disabled = !has;
  if ($('#tSilence')) $('#tSilence').disabled = !any;
  if ($('#tMarker')) $('#tMarker').disabled = !any;
  ['#tSplit','#tTrimL','#tTrimR','#tDup','#tDel','#tClear','#tFit'].forEach(s => $(s).disabled = !any);
  if ($('#tMerge')) $('#tMerge').disabled = !getMergeCandidate();
  const c = selClip();
  $('#tDetach').disabled = !(c && S.media[c.id]?.hasAudio && !c.detached);
  $('#tUndo').disabled = !S.undo.length; $('#tRedo').disabled = !S.redo.length;
  $('#btnExport').disabled = !any;
  $('#tlInfo').textContent = any ? `${S.clips.length} klip${S.aclips.length ? ' · ' + S.aclips.length + ' ses' : ''} · ${fmt(projDur())}${selN > 1 ? ` · ${selN} ${t('seçili')}` : ''}` : '';
  $('#bLoop').style.color = S.loop ? 'var(--acc2)' : '';
  $('#icoVol').style.opacity = S.previewMuted ? .35 : 1;
}
$('#bPlay').onclick = togglePlay;
$('#bStart').onclick = () => { pause(); seekT(0); wrap.scrollLeft = 0; };
$('#bEnd').onclick = () => { pause(); seekT(projDur()); keepVisible(); };
$('#bPrev').onclick = () => stepFrame(-1/baseFps());
$('#bNext').onclick = () => stepFrame(1/baseFps());
$('#bLoop').onclick = () => { S.loop = !S.loop; updateUI(); toast(S.loop ? 'Döngü açık' : 'Döngü kapalı'); };
function applyVuVis() {
  $('.stage')?.classList.toggle('novum', !S.showVu);
  const b = $('#bVu');
  if (b) {
    b.style.color = S.showVu ? 'var(--acc2)' : '';
    b.style.opacity = S.showVu ? '1' : '.45';
    b.setAttribute('data-tip', t(S.showVu ? 'Canlı ses ölçeri gizle' : 'Canlı ses ölçeri göster'));
  }
  if (S.showVu) vuIdleDrawn = false;
  layoutFrame();
}
if ($('#bVu')) {
  $('#bVu').onclick = () => {
    S.showVu = !S.showVu;
    LS.set('showVu', S.showVu);
    applyVuVis();
    toast(S.showVu ? 'Canlı ses ölçer açıldı' : 'Canlı ses ölçer gizlendi');
  };
  applyVuVis();
}
$('#bMute').onclick = () => {
  S.previewMuted = !S.previewMuted;
  if (!S.previewMuted && S.previewVol <= 0.001) {
    S.previewVol = lastPreviewVol || 1;
    LS.set('previewVol', Math.round(S.previewVol * 100));
  }
  applyPreviewVolume();
  updateUI();
};
if ($('#pVol')) {
  $('#pVol').oninput = e => {
    const pct = clamp(+e.target.value, 0, 100);
    S.previewVol = pct / 100;
    S.previewMuted = pct === 0;
    if (S.previewVol > 0) { lastPreviewVol = S.previewVol; LS.set('previewVol', pct); }
    applyPreviewVolume();
    updateUI();
  };
  applyPreviewVolume();
}
const stage = $('.stage');
const isFs = () => stage.classList.contains('fs');
let fsIdleT = 0;
function resetFsIdle() {
  stage.classList.remove('idle');
  clearTimeout(fsIdleT);
  if (isFs() && S.playing && !$('.stage .transport:hover')) {
    fsIdleT = setTimeout(() => { if (isFs() && S.playing) stage.classList.add('idle'); }, 2400);
  }
}
function updateFsBtn() {
  const on = isFs();
  $('#icoFs').innerHTML = on
    ? '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'
    : '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  $('#bFs').setAttribute('data-tip', t(on ? 'Tam ekrandan çık (F)' : 'Tam ekran (F)'));
}
function enterFs() {
  if (!S.clips.length && !S.aclips.length) return;
  stage.classList.add('fs');
  stage.requestFullscreen?.().catch(() => {});
  updateFsBtn(); resetFsIdle(); layoutFrame();
}
function exitFs() {
  stage.classList.remove('fs', 'idle');
  clearTimeout(fsIdleT);
  if (document.fullscreenElement === stage) document.exitFullscreen?.().catch(() => {});
  updateFsBtn(); layoutFrame();
}
const toggleFs = () => isFs() ? exitFs() : enterFs();
$('#bFs').onclick = toggleFs;
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && isFs()) exitFs(); });
stage.addEventListener('mousemove', () => { if (isFs()) resetFsIdle(); });
stage.addEventListener('pointerdown', () => { if (isFs()) resetFsIdle(); });
$('#viewer').addEventListener('click', e => {
  if (!isFs() || e.target.closest('.transport, #busy')) return;
  togglePlay();
});
$('#viewer').addEventListener('dblclick', e => {
  if (!isFs() || e.target.closest('.transport, #busy')) return;
  exitFs();
});
let fsScrub = null;
const seekAtFs = e => {
  const r = $('#fsSeek').getBoundingClientRect();
  seekT(clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * projDur());
};
$('#fsSeek').addEventListener('pointerdown', e => {
  if (e.button !== 0 || !isFs()) return;
  e.preventDefault();
  fsScrub = S.playing;
  if (fsScrub) pause();
  $('#fsSeek').classList.add('drag');
  $('#fsSeek').setPointerCapture(e.pointerId);
  seekAtFs(e);
});
$('#fsSeek').addEventListener('pointermove', e => { if (fsScrub !== null) seekAtFs(e); });
const endFsScrub = () => {
  if (fsScrub === null) return;
  const was = fsScrub; fsScrub = null;
  $('#fsSeek').classList.remove('drag');
  if (was) play();
};
$('#fsSeek').addEventListener('pointerup', endFsScrub);
$('#fsSeek').addEventListener('pointercancel', endFsScrub);
$('#tSplit').onclick = split; if ($('#tMerge')) $('#tMerge').onclick = mergeClips; $('#tTrimL').onclick = trimLeft; $('#tTrimR').onclick = trimRight;
$('#tDup').onclick = dupClip; $('#tDel').onclick = delClip; $('#tClear').onclick = clearTL;
$('#tDetach').onclick = () => { const c = selClip(); if (c) detachAudio(c); };
$('#tUndo').onclick = undo; $('#tRedo').onclick = redo; $('#tFit').onclick = fitZoom;
const SHORTCUTS = [['Oynat / durdur','Boşluk tuşu'],['Tam ekran','F'],['Kare kare','← →'],['1 saniye','Shift + ← →'],['Önceki / sonraki klip','↑ ↓'],['İmleçten böl','S'],['Kesilmiş klipleri birleştir','J'],['Solunu / sağını kırp','Q  W'],
  ['Seçili klibi sil','Del'],['Çoğalt','Ctrl+D'],['Tümünü seç','Ctrl+A'],['Çoklu seçim','Sürükle / Ctrl+Tık / Shift+Tık'],
  ['Sesi alt şeride ayır','U'],['Geri al / yinele','Ctrl+Z  Ctrl+Y'],['Döngü','L'],['Önizleme sesi','M'],
  ['Timeline yakınlaştır','Ctrl+tekerlek, + −, 0'],['Şeritleri dikey kaydır','Shift+tekerlek'],['Kadraj zoom (%10 / Shift %1)','Önizlemede tekerlek'],
  ['Klasör aç / dosya ekle','Ctrl+O  Ctrl+I'],['Dışa aktar','Ctrl+E'],['Ayarlar','Ctrl+,'],
  ['Projeyi kaydet / aç','Ctrl+S  Ctrl+Shift+O'],['Kare yakala (PNG)','Ctrl+Shift+S'],['İşaretçi ekle','N']];
const shortcutsHtml = () => `<div class="sclist">${SHORTCUTS.map(([a,b]) => `<span>${a}</span><span>${b.split('  ').map(x => `<span class="kbd">${x}</span>`).join(' ')}</span>`).join('')}</div>`;
$('#tHelp').onclick = () => openModal(`<h2>Kısayollar</h2>${shortcutsHtml()}<div class="actions"><button class="btn" onclick="closeModal()">Tamam</button></div>`);
document.addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('input,select,textarea') && e.key !== 'Escape') return; // kaydırıcı/kutu odaktayken klip kısayolları çalışmasın
  if ($('#modal').classList.contains('on') || $('#smodal').classList.contains('on') || $('#amodal').classList.contains('on')) {
    if (e.key === 'Escape') { if ($('#amodal').classList.contains('on')) closeAppSettings(); else if ($('#smodal').classList.contains('on')) closeSettings(); else if (modalClosable) closeModal(); }
    return;
  }
  if ($('#presetMenu').classList.contains('on') && e.key === 'Escape') return closeMenu();
  const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey, fps = baseFps();
  if (c && k === ',') { e.preventDefault(); openAppSettings(); }
  else if (c && k === 'o' && !e.shiftKey) { e.preventDefault(); openFolder(); }
  else if (c && k === 'i') { e.preventDefault(); importFiles(); }
  else if (c && k === 'e') { e.preventDefault(); startExport(); }
  else if (c && k === 'd') { e.preventDefault(); dupClip(); }
  else if (c && k === 'a' && S.focus === 'tl') { e.preventDefault(); selectAllTL(); }
  else if (c && k === 'a' && S.focus === 'lib') { e.preventDefault(); selectAllLib(); }
  else if (c && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (c && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (c) return;
  else if (k === ' ' || k === 'k') { e.preventDefault(); togglePlay(); }
  else if (k === 'arrowleft') { e.preventDefault(); stepFrame(e.shiftKey ? -1 : -1/fps); }
  else if (k === 'arrowright') { e.preventDefault(); stepFrame(e.shiftKey ? 1 : 1/fps); }
  else if (k === 'arrowup') { e.preventDefault(); jumpClip(-1); }
  else if (k === 'arrowdown') { e.preventDefault(); jumpClip(1); }
  else if (k === 's' || k === 'b') split();
  else if (k === 'j') mergeClips();
  else if (k === 'q') trimLeft();
  else if (k === 'w') trimRight();
  else if (k === 'delete' || k === 'backspace') {
    e.preventDefault();
    if (S.focus === 'lib') { // kütüphanede seçili dosya varsa sil (tekli veya toplu)
      const sel = selectedLibFiles();
      if (sel.length > 1) trashFiles(sel);
      else {
        const f = sel[0] || (S.libSel && S.lib.files.find(x => x.path === S.libSel));
        if (f) trashFile(f);
      }
      return;
    }
    delClip();
  }
  else if (k === 'home') $('#bStart').click();
  else if (k === 'end') $('#bEnd').click();
  else if (k === 'l') $('#bLoop').click();
  else if (k === 'm') $('#bMute').click();
  else if (k === 'f') { e.preventDefault(); toggleFs(); }
  else if (k === 'u') $('#tDetach').click();
  else if (k === '+' || k === '=') setZoom(S.pps*1.3);
  else if (k === '-') setZoom(S.pps/1.3);
  else if (k === '0') fitZoom();
  else if (k === 'escape') { if (isFs()) exitFs(); else if (S.focus === 'lib') clearLibSel(); else { clearSel(); renderClips(); renderInsp(); updateUI(); } }
});


// ============================================================ export
let modalClosable = true, pollT = null, modalKeyHandler = null;
function openModal(html, closable = true) {
  if (modalKeyHandler) { document.removeEventListener('keydown', modalKeyHandler, true); modalKeyHandler = null; }
  $('#modalCard').innerHTML = html; $('#modal').classList.add('on'); modalClosable = closable;
}
function closeModal() {
  $('#modal').classList.remove('on'); clearTimeout(pollT);
  if (modalKeyHandler) { document.removeEventListener('keydown', modalKeyHandler, true); modalKeyHandler = null; }
}
$('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal' && modalClosable) closeModal(); });
function alertModal(title, msg) {
  openModal(`<h2>${esc(title)}</h2><div class="err">${esc(msg)}</div><div class="actions"><button class="btn" onclick="closeModal()">Tamam</button></div>`);
}
window.showCloseExportModal = function () {
  openModal(`<div class="cw-wrap">
    <div class="cw-top">
      <div class="cw-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
      <div class="cw-txt">
        <h2>${esc(t('Dışa aktarma devam ediyor'))}</h2>
        <p>${esc(t('Uygulamayı şimdi kapatırsan devam eden dışa aktarma iptal edilecek.'))}</p>
      </div>
    </div>
    <div class="cw-stat" id="cwStat">
      <div class="cw-stat-top">
        <i class="cw-dot"></i>
        <span class="cw-name" id="cwName">${esc(t('Dışa aktarılıyor…'))}</span>
        <span class="cw-pct mono" id="cwPct">0%</span>
      </div>
      <div class="cw-bar"><i id="cwBar"></i></div>
    </div>
    <div class="cw-acts">
      <button type="button" class="btn danger-fill" id="cwForce">${esc(t('Yine de kapat'))}</button>
      <button type="button" class="btn primary" id="cwStay">${esc(t('Bekle, kapatma'))}</button>
    </div>
  </div>`, true);
  const updateStat = () => {
    if (!$('#modal').classList.contains('on') || !$('#cwStat')) return;
    const running = activeDockExports.filter(d => d.running);
    if (!running.length) {
      $('#cwStat').classList.add('done');
      $('#cwName').textContent = '✓ ' + t('Dışa aktarma tamamlandı — güvenle kapatabilirsin');
      $('#cwPct').textContent = '100%';
      $('#cwBar').style.width = '100%';
      const fBtn = $('#cwForce');
      if (fBtn) { fBtn.className = 'btn'; fBtn.textContent = t('Kapat'); }
      return;
    }
    const first = running[0];
    const nameTxt = first.card?.querySelector('.etitle')?.textContent || t('Dışa aktarılıyor…');
    const pctTxt = first.card?.querySelector('[data-pct]')?.textContent || '0%';
    const barW = first.card?.querySelector('[data-bar]')?.style.width || '0%';
    $('#cwName').textContent = running.length > 1 ? `${running.length} ${t('dışa aktarma')} · ${nameTxt}` : nameTxt;
    $('#cwPct').textContent = pctTxt;
    $('#cwBar').style.width = barW;
    pollT = setTimeout(updateStat, 350);
  };
  updateStat();
  $('#cwStay').onclick = closeModal;
  $('#cwForce').onclick = () => {
    $('#cwForce').disabled = true;
    api('/api/force_close', {}).catch(() => {});
  };
  setTimeout(() => $('#cwStay')?.focus(), 20);
};
function askFileName(def, p) {
  return new Promise(res => {
    openModal(`<h2>Dosya adı</h2><p style="margin-top:4px">${esc(p.name)} · ${esc(presetSummary(p))}</p>
      <div style="display:flex;align-items:center;gap:6px;margin-top:14px"><input class="inp" id="fnIn" style="flex:1;height:36px;font-size:13.5px" value="${esc(def)}"><span style="color:var(--dim)">.${p.container}</span></div>
      <div style="margin-top:8px;color:var(--faint);font-size:11.5px">Kayıt yeri: ${esc(settings.outDir || '')}</div>
      <label class="switch" style="justify-content:flex-start;margin-top:12px;color:var(--dim)"><input type="checkbox" id="fnAsk" checked><i></i>Her dışa aktarmada sor</label>
      <div class="actions"><button class="btn" id="fnNo">Vazgeç</button><button class="btn primary" id="fnOk">Dışa Aktar</button></div>`);
    const inp = $('#fnIn'); inp.focus(); inp.select();
    const done = v => { if (!$('#fnAsk').checked) { settings.askName = false; saveSettings(); } closeModal(); res(v); };
    const ok = () => {
      const v = inp.value.trim().replace(/\.(mp4|mov|mkv)$/i, '');
      if (!v || /[<>:"/\\|?*]/.test(v)) { inp.style.borderColor = 'var(--bad)'; toast('Geçersiz ad: < > : " / \\ | ? * kullanılamaz'); return; }
      done(v);
    };
    $('#fnOk').onclick = ok; $('#fnNo').onclick = () => done(null);
    inp.onkeydown = ev => { if (ev.key === 'Enter') ok(); if (ev.key === 'Escape') done(null); };
  });
}
async function startExport() {
  if (!S.clips.length && !S.aclips.length) return;
  pause();
  let p = curPreset();
  // timeline'da video yoksa ya da ön ayar ses türündeyse: sadece ses
  const audioOnly = isAudioOut(p) || !S.clips.length;
  if (audioOnly && !isAudioOut(p)) { p = {...p, container:'mp3', abr:Math.max(+p.abr || 192, 128)}; toast('Timeline\'da video yok — sadece ses MP3 olarak aktarılıyor'); }
  if (audioOnly) return startAudioExport(p);
  if (p.codec === 'copy') {
    if (S.clips.some(c => c.speed !== 1 || c.volume !== 1 || c.mute || c.afi || c.afo || c.denoise || c.compress || c.gate || c.k1 || (c.fx && Object.keys(c.fx).some(k => (k === 'contrast' || k === 'saturation' ? c.fx[k] !== 1 : !!c.fx[k]))) || (c.trans && c.trans.type && c.trans.type !== 'none') || Math.abs(c.k0.z - 1) > .005 || Math.abs(c.k0.cx - .5) > .005 || Math.abs(c.k0.cy - .5) > .005))
      return alertModal('Anında kes kullanılamıyor', '⚡ Anında kes, zoom / hız / renk / geçiş / ses efekti olan klipleri dışa aktaramaz (yeniden kodlamadığı için). Başka bir ön ayar seç ya da efektleri kaldır.');
    if (S.aspect !== 'orig') return alertModal('Anında kes kullanılamıyor', '⚡ Anında kes modunda oran "Orijinal" olmalı.');
    if (S.aclips.length || S.clips.some(c => c.detached)) return alertModal('Anında kes kullanılamıyor', '⚡ Anında kes, ayrı ses şeridindeki klipleri birleştiremez. Başka bir ön ayar seç.');
    if ((S.overlays && S.overlays.length) || (S.subtitle && S.subtitle.path)) return alertModal('Anında kes kullanılamıyor', '⚡ Anında kes modunda metin, filigran veya altyazı gömülemez.');
  }
  const first = S.media[S.clips[0].id].name.replace(/\.[^.]+$/, '');
  const slug = t(p.name).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 24);
  let name = `${first}_${slug || 'klip'}.${p.container}`;
  if (settings.askName && !settings.ask) {
    const nb = await askFileName(name.replace(/\.[^.]+$/, ''), p);
    if (nb == null) return;
    name = `${nb}.${p.container}`;
  }
  const [W, H] = outDims(p);
  const body = {clips:S.clips, aclips:S.aclips.filter(a => a.start < total() - 0.02), W, H, fps:baseFps(), name, outDir:settings.outDir,
    opts:{codec:p.codec, container:p.container, fps:+p.fps || 0, fpsMode:p.fpsMode, quality:p.quality, targetMB:p.sizeMode === 't' ? +p.targetMB : 0,
      speed:p.speed, encoder:settings.encoder, audio:!!p.audio, abr:+p.abr, bg:S.bg, normalize:!!p.normalize,
      overlays:S.overlays || [], subtitle:S.subtitle && S.subtitle.path ? {path:S.subtitle.path, fontSize:S.subtitle.fontSize} : null}};
  if (settings.ask) {
    const r = await api('/api/save_dialog', {dir:settings.outDir, name, ext:'.' + p.container}).catch(e => (alertModal('Hata', e.message), null));
    if (!r || !r.path) return;
    body.out = r.path;
  }
  runExport(body, p);
}
async function startAudioExport(p) {
  const src = S.clips[0] || S.aclips[0];
  const first = S.media[src.id].name.replace(/\.[^.]+$/, '');
  let name = `${first}_ses.${p.container}`;
  if (settings.askName && !settings.ask) {
    const nb = await askFileName(name.replace(/\.[^.]+$/, ''), p);
    if (nb == null) return;
    name = `${nb}.${p.container}`;
  }
  const dur = projDur();
  const body = {audioOnly:true, clips:S.clips, aclips:S.aclips.filter(a => a.start < dur - 0.02), name, outDir:settings.outDir,
    opts:{container:p.container, abr:+p.abr || 192, audio:true, normalize:!!p.normalize}};
  if (settings.ask) {
    const r = await api('/api/save_dialog', {dir:settings.outDir, name, ext:'.' + p.container}).catch(e => (alertModal('Hata', e.message), null));
    if (!r || !r.path) return;
    body.out = r.path;
  }
  runExport(body, p);
}
function collectBodySourcePaths(body) {
  const s = new Set();
  for (const c of [...(body.clips || []), ...(body.aclips || [])]) {
    const p = S.media[c.id]?.path;
    if (p) s.add(p.toLowerCase());
  }
  for (const ov of (body.opts?.overlays || [])) if (ov.kind === 'image' && ov.path) s.add(ov.path.toLowerCase());
  if (body.opts?.subtitle?.path) s.add(body.opts.subtitle.path.toLowerCase());
  return s;
}
const isPathExporting = p => !!p && (RT.activeExportPathSet.has(p.toLowerCase()) || activeDockExports.some(d => d.running && d.sourcePaths.has(p.toLowerCase())));

const TRASH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
const X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
// Dışa aktarılan / yakalanan dosyayı onayla Geri Dönüşüm Kutusu'na taşır; silinince onDone çağrılır
function trashOutFile(path, onDone) {
  if (!path) return;
  const lp = path.toLowerCase();
  const f = (S.lib.files || []).find(x => x.path.toLowerCase() === lp) || {path, name: path.split(/[\\/]/).pop()};
  openModal(`<h2>${t('Dosya silinsin mi?')}</h2><p style="margin-top:6px"><b style="color:var(--text)">${esc(f.name)}</b> Geri Dönüşüm Kutusu'na taşınacak. Oradan geri alabilirsin.</p>
    <div class="actions"><button class="btn" onclick="closeModal()">Vazgeç</button><button class="btn primary" id="cDel" style="background:var(--bad);border-color:var(--bad)" title="Enter ile onayla">Sil</button></div>`);
  $('#cDel')?.focus();
  modalKeyHandler = e => {
    if (!$('#modal').classList.contains('on')) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); $('#cDel')?.click(); }
  };
  document.addEventListener('keydown', modalKeyHandler, true);
  $('#cDel').onclick = async () => {
    closeModal();
    try {
      const r = await execTrashOne(f);
      if (r === 'deferred') toast('Dışa aktarma bitince silinecek: ' + f.name);
      else { toast('Geri Dönüşüm Kutusu\'na taşındı'); onDone && onDone(); }
    } catch (er) { alertModal('Silinemedi', er.message); }
  };
}
let dockCollapsed = !!LS.get('dockCollapsed', false);
let dockPeekT = null, dockHovered = false;
function cancelDockPeek() {
  if (dockPeekT) { clearTimeout(dockPeekT); dockPeekT = null; }
}
function peekExpDock(ms = 3000) {
  cancelDockPeek();
  getExpDockList();
  dockCollapsed = false;
  const bar = $('#expDockBar');
  if (bar) bar._sig = '';
  syncDockBar();
  dockPeekT = setTimeout(() => {
    dockPeekT = null;
    if (dockHovered) return;
    dockCollapsed = true;
    LS.set('dockCollapsed', true);
    const b = $('#expDockBar');
    if (b) b._sig = '';
    syncDockBar();
  }, ms);
}
function getExpDockList() {
  let dock = $('#expDock');
  if (!dock) { dock = document.createElement('div'); dock.id = 'expDock'; document.body.appendChild(dock); }
  if (!dock._hoverBound) {
    dock._hoverBound = true;
    dock.addEventListener('pointerenter', () => { dockHovered = true; cancelDockPeek(); });
    dock.addEventListener('pointerleave', () => { dockHovered = false; });
  }
  let list = $('#expDockList');
  if (!list) {
    list = document.createElement('div');
    list.id = 'expDockList';
    dock.appendChild(list);
    new MutationObserver(() => syncDockBar()).observe(list, {childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style']});
  }
  let bar = $('#expDockBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'expDockBar';
    dock.appendChild(bar);
  }
  dock.classList.toggle('collapsed', dockCollapsed);
  return list;
}
function syncDockBar() {
  const dock = $('#expDock');
  if (!dock) return;
  const list = $('#expDockList'), bar = $('#expDockBar');
  if (!list || !bar) return;
  const realCards = [...list.querySelectorAll('.expcard, .pdelcard')].filter(el => {
    const p = el.parentElement;
    return !p || p.style.display !== 'none';
  });
  const count = realCards.length;
  dock.classList.toggle('collapsed', dockCollapsed && count > 0);
  if (!count) {
    bar.classList.remove('on', 'busy');
    bar.innerHTML = '';
    return;
  }
  const running = activeDockExports.filter(d => d.running);
  const doneCards = [...list.querySelectorAll('.expcard.done, .expcard.err')];
  let label = `${count} ${t('bildirim')}`;
  if (running.length) {
    const pctText = running[0].card?.querySelector('[data-pct]')?.textContent || '';
    label = running.length === 1
      ? `${t('Dışa aktarılıyor')} ${pctText}`
      : `${running.length} ${t('dışa aktarma')} · ${pctText}`;
    if (count > running.length) label += ` (+${count - running.length})`;
  }
  bar.classList.add('on');
  bar.classList.toggle('busy', running.length > 0);
  const sig = `${dockCollapsed ? 1 : 0}|${label}|${doneCards.length}`;
  if (bar._sig === sig) return;
  bar._sig = sig;
  const chev = dockCollapsed ? '<path d="M6 15l6-6 6 6"/>' : '<path d="M6 9l6 6 6-6"/>';
  bar.innerHTML = `
    <span class="dstat" data-dtog title="${t(dockCollapsed ? 'Bildirimleri göster' : 'Bildirimleri küçült')}"><i class="ddot"></i><span>${esc(label)}</span></span>
    ${doneCards.length ? `<button type="button" class="dtrash" data-dclr title="${t('Bildirimleri temizle')}" aria-label="${t('Bildirimleri temizle')}">${X_SVG}</button>` : ''}
    <button type="button" class="dchev" data-dtog title="${t(dockCollapsed ? 'Bildirimleri göster' : 'Bildirimleri küçült')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${chev}</svg></button>`;
  bar.querySelectorAll('[data-dtog]').forEach(el => el.onclick = () => {
    cancelDockPeek();
    dockCollapsed = !dockCollapsed;
    LS.set('dockCollapsed', dockCollapsed);
    bar._sig = '';
    syncDockBar();
  });
  const clr = bar.querySelector('[data-dclr]');
  if (clr) clr.onclick = () => {
    // yalnızca bitmiş / hatalı / kare yakalama kartları silinir; süren dışa aktarmalar kalır
    [...list.querySelectorAll('.expcard.done, .expcard.err')].forEach(c => c.remove());
    bar._sig = '';
    syncDockBar();
    toast(t('Bildirimler silindi'));
  };
}

let pdelSeq = 0;
function renderPendingDelDock() {
  const dock = getExpDockList();
  if (!dock) return;
  let wrap = $('#pdelDockWrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.id = 'pdelDockWrap'; wrap.style.display = 'none'; wrap.style.flexDirection = 'column'; wrap.style.gap = '6px'; dock.prepend(wrap); }
  const waiting = [...pendingDelMap.values()]
    .filter(it => it.state === 'waiting' || it.state === 'deleting')
    .sort((a, b) => a.path.localeCompare(b.path));
  const sig = waiting.map(it => it.path.toLowerCase() + '|' + it.state).join('\n');
  if (wrap._sig === sig) return;
  wrap._sig = sig;
  wrap.style.display = waiting.length ? 'flex' : 'none';
  const clockSvg = SV('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>');
  wrap.innerHTML = waiting.map(it => {
    const mid = S.byPath[it.path.toLowerCase()];
    const m = mid && S.media[mid];
    const thumb = (mid && m && !m.isAudio)
      ? `<img class="expthumb sm" src="/api/thumb?id=${mid}&i=0&n=1&hq=1" alt="">`
      : `<div class="expthumb sm pdelico">${clockSvg}</div>`;
    return `
    <div class="pdelcard">
      <div class="expbody">
        ${thumb}
        <div class="expinfo">
          <div class="etop">
            <span class="etitle" title="${esc(it.name)}">${esc(t('Dışa aktarma bitince silinecek'))}</span>
            ${it.state === 'waiting' ? `<button class="btn sm" data-pdel-cancel="${esc(it.path)}">${t('Vazgeç')}</button>` : ''}
          </div>
          <div class="esub" title="${esc(it.name)}">${esc(it.name)}</div>
        </div>
      </div>
    </div>`;
  }).join('');
  wrap.querySelectorAll('[data-pdel-cancel]').forEach(b => b.onclick = () => cancelPendingDel(b.dataset.pdelCancel));
  syncDockBar();
}

let pdelPollT = null;
async function syncPendingDeletes() {
  clearTimeout(pdelPollT);
  const seq = ++pdelSeq;
  try {
    const r = await getJSON('/api/pending_deletes');
    if (seq !== pdelSeq) return;
    RT.activeExportPathSet = new Set((r.activeExportPaths || []).map(x => x.toLowerCase()));
    let libDirty = false, clearServer = false;
    const seen = new Set();
    for (const it of (r.items || [])) {
      const lp = it.path.toLowerCase();
      seen.add(lp);
      if (it.state === 'waiting' || it.state === 'deleting') {
        if (!pendingDelMap.has(lp)) libDirty = true;
        pendingDelMap.set(lp, it);
      } else if (it.state === 'done') {
        if (pendingDelMap.has(lp)) libDirty = true;
        pendingDelMap.delete(lp);
        clearServer = true;
        const f = S.lib.files.find(x => x.path.toLowerCase() === lp);
        if (f) { dropFromLib(f); libDirty = false; }
        toast(t('Dışa aktarma bitti — dosya Geri Dönüşüm Kutusu\'na taşındı') + ': ' + it.name);
      } else if (it.state === 'error') {
        pendingDelMap.delete(lp);
        clearServer = true;
        libDirty = true;
        alertModal('Silinemedi', it.error || it.name);
      }
    }
    for (const k of [...pendingDelMap.keys()]) if (!seen.has(k)) { pendingDelMap.delete(k); libDirty = true; }
    if (clearServer) api('/api/pending_deletes/clear', {}).catch(() => {});
    if (libDirty) { const st = $('#libGrid').scrollTop; renderLib(); $('#libGrid').scrollTop = st; }
    renderPendingDelDock();
    if (pendingDelMap.size > 0 || RT.activeExportPathSet.size > 0) {
      pdelPollT = setTimeout(syncPendingDeletes, 700);
    }
  } catch {
    if (seq !== pdelSeq) return;
    if (pendingDelMap.size > 0) pdelPollT = setTimeout(syncPendingDeletes, 1200);
  }
}

async function cancelPendingDel(path) {
  try {
    pdelSeq++;
    await api('/api/pending_deletes/cancel', {path});
    pendingDelMap.delete(path.toLowerCase());
    const st = $('#libGrid').scrollTop; renderLib(); $('#libGrid').scrollTop = st;
    renderPendingDelDock();
    toast('Silme iptal edildi');
  } catch (e) { toast(e.message); }
}

let exportStarting = false;
async function runExport(body, p) {
  const dock = getExpDockList();
  const anyBusy = exportStarting || activeDockExports.some(d => d.running);
  const srcPaths = collectBodySourcePaths(body);

  let mode = 'direct', jobId = null, qId = null, outPath = body.out || '';
  if (!anyBusy) {
    exportStarting = true;
    try {
      const job = await api('/api/export', body);
      jobId = job.id;
      outPath = job.out;
    } catch (e) {
      // Kuyruktan veya başka bir akıştan devam eden export varsa hata vermek yerine otomatik sıraya al
      if (String(e.message || '').includes('Zaten devam eden')) {
        mode = 'queue';
      } else {
        exportStarting = false;
        return alertModal('Dışa aktarma başlatılamadı', e.message);
      }
    } finally {
      exportStarting = false;
    }
  } else {
    mode = 'queue';
  }
  if (mode === 'queue') {
    let r;
    try { r = await api('/api/queue/add', {items: [{...body, presetName: p.name}]}); } catch (e) { return alertModal('Dışa aktarma başlatılamadı', e.message); }
    qId = r.added[0].id;
    outPath = body.name || 'klip';
  }

  const fileName = (outPath || body.name || 'klip').split(/[\\/]/).pop();
  const thumbClip = (body.clips || []).find(c => S.media[c.id] && !S.media[c.id].isAudio);
  const thumbHtml = thumbClip
    ? `<img class="expthumb" src="/api/thumb?id=${thumbClip.id}&i=0&n=1&hq=1" alt="">`
    : `<div class="expthumb audico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>`;
  const card = document.createElement('div');
  card.className = 'expcard';
  card.innerHTML = `
    <div class="expbody">
      ${thumbHtml}
      <div class="expinfo">
        <div class="etop">
          <span class="etitle" title="${esc(fileName)}">${esc(fileName)}</span>
          <span class="mono expbadge" data-pct>${mode === 'queue' ? t('Sırada…') : '0%'}</span>
          <button class="x del" data-close style="display:none" title="${t('Kapat')}" aria-label="${t('Kapat')}">${X_SVG}</button>
        </div>
        <div class="esub"><span class="exppreset">${esc(p.name)}</span></div>
        <div class="ebar"><i data-bar></i></div>
        <div class="emeta"><span class="mono" data-info>${mode === 'queue' ? t('Bekliyor') : ''}</span><button class="btn sm" data-cancel>${t('İptal')}</button></div>
      </div>
    </div>
    <div class="eacts" data-acts style="display:none"></div>`;
  dock.appendChild(card);

  const entry = {running: true, mode, sourcePaths: srcPaths, card};
  activeDockExports.push(entry);
  srcPaths.forEach(sp => RT.activeExportPathSet.add(sp));
  peekExpDock(3000);

  const pctEl = card.querySelector('[data-pct]');
  const barEl = card.querySelector('[data-bar]');
  const infoEl = card.querySelector('[data-info]');
  const cancelBtn = card.querySelector('[data-cancel]');
  const closeBtn = card.querySelector('[data-close]');
  const actsEl = card.querySelector('[data-acts]');

  const removeEntry = () => {
    entry.running = false;
    const i = activeDockExports.indexOf(entry);
    if (i >= 0) activeDockExports.splice(i, 1);
  };
  closeBtn.onclick = () => { removeEntry(); card.remove(); };
  cancelBtn.onclick = () => {
    cancelBtn.disabled = true;
    if (mode === 'direct') api('/api/cancel', {id: jobId}).catch(() => {});
    else api('/api/queue/cancel', {id: qId}).catch(() => {});
  };

  const showDone = (outFile, outSize) => {
    removeEntry();
    const fn = (outFile || fileName).split(/[\\/]/).pop();
    card.classList.add('done');
    card.querySelector('.etitle').textContent = '✓ ' + fn;
    pctEl.textContent = fmtSize(outSize);
    pctEl.style.color = 'var(--ok)';
    barEl.style.width = '100%';
    cancelBtn.style.display = 'none';
    closeBtn.style.display = '';
    infoEl.textContent = settings.autoCopy ? t('Panoya kopyalanıyor…') : t('Hazır!');
    actsEl.style.display = 'flex';
    actsEl.innerHTML = `<button class="btn sm" data-open>${t('Oynat')}</button>
      <button class="btn sm" data-copy>${t('Panoya kopyala')}</button>
      <button class="btn sm primary" data-rev>${t('Klasörde göster')}</button>
      <button class="btn sm fdel" data-fdel title="${t('Dosyayı sil')}" aria-label="${t('Dosyayı sil')}">${TRASH_SVG}</button>`;
    actsEl.querySelector('[data-fdel]').onclick = () => trashOutFile(outFile, () => { card.remove(); syncDockBar(); });
    actsEl.querySelector('[data-open]').onclick = () => api('/api/openfile', {path: outFile});
    const copyNow = () => api('/api/copyfile', {path: outFile}).then(() => {
      infoEl.textContent = '✓ ' + t('Panoya kopyalandı — Ctrl+V ile yapıştır');
      toast('Panoya kopyalandı — Ctrl+V ile yapıştır');
    }).catch(e => { infoEl.textContent = e.message; });
    actsEl.querySelector('[data-copy]').onclick = copyNow;
    actsEl.querySelector('[data-rev]').onclick = () => api('/api/reveal', {path: outFile});
    if (settings.autoCopy) copyNow();
    if (settings.openAfter) api('/api/reveal', {path: outFile}).catch(() => {});
    syncPendingDeletes();
    const list = getExpDockList();
    if (!card.isConnected) list.appendChild(card);
    if (dockCollapsed || dockPeekT) peekExpDock(4000);
    else syncDockBar();
    card.scrollIntoView({block: 'nearest'});
  };

  const showEnd = (isErr, msg) => {
    removeEntry();
    cancelBtn.style.display = 'none';
    closeBtn.style.display = '';
    if (isErr) {
      card.classList.add('err');
      pctEl.textContent = t('Hata');
      pctEl.style.color = 'var(--bad)';
      infoEl.textContent = (msg || t('Dışa aktarma başarısız')).slice(0, 80);
      const list = getExpDockList();
      if (!card.isConnected) list.appendChild(card);
      if (dockCollapsed || dockPeekT) peekExpDock(4000);
      else syncDockBar();
      card.scrollIntoView({block: 'nearest'});
    } else {
      pctEl.textContent = t('İptal edildi');
      pctEl.style.color = 'var(--dim)';
      infoEl.textContent = '';
      setTimeout(() => card.remove(), 2200);
    }
    syncPendingDeletes();
  };

  const poll = async () => {
    try {
      let j = null;
      if (mode === 'direct') {
        j = await getJSON('/api/job?id=' + jobId);
      } else {
        const qr = await getJSON('/api/queue');
        j = (qr.items || []).find(x => x.id === qId);
      }
      if (!j) return showEnd(true, 'Görev bulunamadı');
      if (j.state === 'queued') {
        pctEl.textContent = t('Sırada…');
        infoEl.textContent = t('Bekliyor');
        setTimeout(poll, 500);
      } else if (j.state === 'running') {
        const pct = j.percent || 0;
        barEl.style.width = pct + '%';
        pctEl.textContent = Math.floor(pct) + '%';
        const bits = [];
        if (j.label) bits.push(t(j.label));
        if (j.speed) bits.push(t('hız ' + j.speed));
        if (j.eta != null) bits.push(t('kalan ~' + fmt(j.eta, false)));
        infoEl.textContent = bits.join(' · ');
        syncDockBar();
        setTimeout(poll, 400);
      } else if (j.state === 'done') {
        showDone(j.out, j.outSize);
      } else if (j.state === 'cancelled') {
        showEnd(false);
      } else {
        showEnd(true, j.error);
      }
    } catch {
      setTimeout(poll, 800);
    }
  };
  poll();
  toast('Arka planda dışa aktarma başlatıldı');
}
$('#btnExport').onclick = () => startExport().catch(e => alertModal('Dışa aktarma başlatılamadı', e?.message || String(e)));

// ============================================================ panel boyutlandırma
const LAYOUT_DEF = {libW:292, inspW:300, tlH:310};
const layoutSizes = Object.assign({}, LAYOUT_DEF, LS.get('layout', {}));
function limitSize(key, v) {
  const W = innerWidth, H = innerHeight, centerMin = 380;
  if (key === 'libW') return clamp(v, 190, Math.max(190, Math.min(640, W - layoutSizes.inspW - centerMin)));
  if (key === 'inspW') return clamp(v, 230, Math.max(230, Math.min(560, W - layoutSizes.libW - centerMin)));
  return clamp(v, 150, Math.max(150, H - 54 - 260));
}
function applyLayout() {
  for (const k of Object.keys(LAYOUT_DEF)) {
    layoutSizes[k] = limitSize(k, layoutSizes[k]);
    document.documentElement.style.setProperty('--' + k, layoutSizes[k] + 'px');
  }
}
$$('.gut').forEach(g => {
  const key = g.dataset.gut;
  g.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = {x:e.clientX, y:e.clientY, v:layoutSizes[key]};
    try { g.setPointerCapture(e.pointerId); } catch {}
    g.classList.add('on');
    document.body.classList.add('resizing'); if (key === 'tlH') document.body.classList.add('rows');
    const move = ev => {
      const d = key === 'libW' ? ev.clientX - start.x : key === 'inspW' ? start.x - ev.clientX : start.y - ev.clientY;
      layoutSizes[key] = limitSize(key, start.v + d); applyLayout();
    };
    const up = () => {
      g.removeEventListener('pointermove', move); g.classList.remove('on');
      document.body.classList.remove('resizing', 'rows'); LS.set('layout', layoutSizes);
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', up, {once:true}); g.addEventListener('pointercancel', up, {once:true});
  });
  g.addEventListener('dblclick', () => { layoutSizes[key] = LAYOUT_DEF[key]; applyLayout(); LS.set('layout', layoutSizes); });
});
addEventListener('resize', applyLayout);
applyLayout();

// ============================================================ kütüphane sağ tık menüsü
const ctxMenu = document.createElement('div');
ctxMenu.className = 'menu'; ctxMenu.id = 'ctxMenu'; ctxMenu.style.minWidth = '230px';
document.body.appendChild(ctxMenu);
function closeCtx() { ctxMenu.classList.remove('on'); }
document.addEventListener('pointerdown', e => { if (!e.target.closest('#ctxMenu')) closeCtx(); });
addEventListener('blur', closeCtx);
const ICON = {
  add:'<path d="M12 5v14M5 12h14"/>', play:'<path d="M8 5v14l11-7z"/>', folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  path:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  rename:'<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', trash:'<path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/>',
  split:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
  merge:'<path d="M3 12h6m0 0l-3-3m3 3l-3 3M21 12h-6m0 0l3-3m-3 3l3 3M12 5v14"/>',
  trimL:'<path d="M12 4v16M3 8l4 4-4 4M16 6h4v12h-4"/>', trimR:'<path d="M12 4v16M21 8l-4 4 4 4M8 6H4v12h4"/>',
  mute:'<path d="M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>', vol:'<path d="M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7"/>',
  detach:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/><path d="M2 2l6 6"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  unlink:'<path d="M18.8 13.4l1.7-1.7a5 5 0 0 0-7-7L11.8 6.4M5.2 10.6l-1.7 1.7a5 5 0 0 0 7 7l1.7-1.7"/>',
  align:'<path d="M12 3v18M5 8l-3 4 3 4M19 8l3 4-3 4"/>', marker:'<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  rev:'<polygon points="11 19 2 12 11 5 11 19"/><polygon points="22 19 13 12 22 5 22 19"/>',
  fit:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};
function showCtxMenu(e, title, items) {
  ctxMenu.innerHTML = (title ? `<div style="padding:6px 10px 8px;color:var(--faint);font-size:11px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(title)}</div>` : '') +
    items.map((it, i) => it === '-' ? '<div class="mdiv"></div>' :
      `<div class="mi" data-i="${i}" style="padding:7px 10px${it[3] ? ';color:var(--bad)' : ''}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${ICON[it[0]] || ICON.copy}</svg><span>${t(it[1])}</span></div>`).join('');
  ctxMenu.onclick = ev => { const m = ev.target.closest('.mi'); if (!m) return; closeCtx(); items[+m.dataset.i][2](); };
  ctxMenu.classList.add('on');
  const r = ctxMenu.getBoundingClientRect();
  ctxMenu.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + 'px';
  ctxMenu.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + 'px';
}
function openTlCtx(e) {
  e.preventDefault();
  focusArea('tl');
  const r = inner.getBoundingClientRect(), x = e.clientX - r.left;
  const clickT = Math.max(0, xt(x));
  const cel = e.target.closest('.clip, .vaclip'), ael = e.target.closest('.aclip');
  const part = cel && cel.classList.contains('vaclip') ? 'a' : 'v';

  if (cel && !isSel(cel.dataset.uid)) { setSingleSel(cel.dataset.uid, part); renderClips(); renderInsp(); updateUI(); }
  else if (ael && !isSel(ael.dataset.auid)) { setSingleSel(ael.dataset.auid, 'a'); renderClips(); renderInsp(); updateUI(); }

  const cnt = selectedCount();
  if (cnt > 1 && (cel || ael)) {
    const all = [...selectedVideos(), ...selectedAudios()];
    const allMuted = all.every(it => it.mute);
    const mc = getMergeCandidate();
    const items = [
      ...(mc ? [['merge', 'Seçilen klipleri birleştir (J)', mergeClips]] : []),
      [allMuted ? 'vol' : 'mute', allMuted ? 'Sesi aç' : 'Sessize al', () => { pushUndo(); all.forEach(it => it.mute = !allMuted); changed(); seekT(S.T); }],
      ['copy', 'Çoğalt (Ctrl+D)', dupClip],
      ['unlink', 'Seçimi temizle', () => { clearSel(); renderClips(); renderInsp(); updateUI(); }],
      '-',
      ['trash', `${t('Seçilenleri sil')} (${cnt}) (Del)`, delClip, true],
    ];
    return showCtxMenu(e, `${cnt} ${t('seçili')}`, items);
  }
  if (cel) {
    const c = S.clips.find(x => x.uid === cel.dataset.uid);
    if (!c) return;
    const m = S.media[c.id], ci = S.clips.indexOf(c);
    const canPrev = ci > 0 && canMergeTwoVideos(S.clips[ci - 1], c);
    const canNext = ci >= 0 && ci + 1 < S.clips.length && canMergeTwoVideos(c, S.clips[ci + 1]);
    const items = part === 'a'
      ? [
          [c.mute ? 'vol' : 'mute', c.mute ? 'Sesi aç' : 'Sessize al', () => { pushUndo(); c.mute = !c.mute; changed(); seekT(S.T); }],
          ...(c.detached ? [['link', 'Sesi bağla', () => relinkAudio(c, S.aclips.find(a => a.link === c.uid && !a.track))]]
            : [['detach', 'Sesi ayır — alt şeride (U)', () => detachAudio(c)]]),
          ['split', 'Böl (S)', () => { seekT(clickT); split(); }],
          '-',
          ['trash', 'Sesi sil (Del)', delClip, true],
        ]
      : [
          ['play', 'Buradan oynat', () => { seekT(clickT); play(); }],
          ['split', 'Böl (S)', () => { seekT(clickT); split(); }],
          ...(canPrev ? [['merge', 'Önceki kliple birleştir', () => mergeVideoIndices([ci - 1, ci])]] : []),
          ...(canNext ? [['merge', 'Sonraki kliple birleştir (J)', () => mergeVideoIndices([ci, ci + 1])]] : []),
          ['trimL', 'Solunu kırp (Q)', () => { seekT(clickT); trimLeft(); }],
          ['trimR', 'Sağını kırp (W)', () => { seekT(clickT); trimRight(); }],
          '-',
          ['copy', 'Çoğalt (Ctrl+D)', dupClip],
          ...(m.hasAudio ? [c.detached ? ['link', 'Sesi bağla', () => relinkAudio(c, S.aclips.find(a => a.link === c.uid && !a.track))]
            : ['detach', 'Sesi ayır — alt şeride (U)', () => detachAudio(c)]] : []),
          ...(m.hasAudio && !c.detached ? [[c.mute ? 'vol' : 'mute', c.mute ? 'Sesi aç' : 'Sessize al', () => { pushUndo(); c.mute = !c.mute; changed(); seekT(S.T); }]] : []),
          '-',
          ['trash', 'Sil (Del)', delClip, true],
        ];
    return showCtxMenu(e, m.name, items);
  }
  if (ael) {
    const a = S.aclips.find(x => x.uid === ael.dataset.auid);
    if (!a) return;
    const m = S.media[a.id], link = a.link && S.clips.find(c => c.uid === a.link);
    const aPrev = S.aclips.find(o => o !== a && canMergeTwoAudios(o, a));
    const aNext = S.aclips.find(o => o !== a && canMergeTwoAudios(a, o));
    const items = [
      ['play', 'Buradan oynat', () => { seekT(clickT); play(); }],
      ['split', 'Böl (S)', () => { seekT(clickT); split(); }],
      ...(aPrev ? [['merge', 'Önceki sesle birleştir', () => mergeAudioList([aPrev, a])]] : []),
      ...(aNext ? [['merge', 'Sonraki sesle birleştir (J)', () => mergeAudioList([a, aNext])]] : []),
      ['copy', 'Çoğalt (Ctrl+D)', dupClip],
      [a.mute ? 'vol' : 'mute', a.mute ? 'Sesi aç' : 'Sessize al', () => { pushUndo(); a.mute = !a.mute; changed(); seekT(S.T); }],
      ...(link && Math.abs(a.shift || 0) > 0.005 ? [['align', 'Hizala', () => { pushUndo(); a.shift = 0; changed(); toast('Ses videoyla hizalandı'); }]] : []),
      ...(link ? [['unlink', 'Bağı kopar', () => { pushUndo(); a.link = null; changed(); toast('Bağ koparıldı — ses artık videodan bağımsız'); }]] : []),
      ...(link && link.detached && !a.track ? [['link', 'Videoya geri bağla', () => relinkAudio(link, a)]] : []),
      '-',
      ['trash', 'Sil (Del)', delClip, true],
    ];
    return showCtxMenu(e, (isMicClip(a) ? t('Mikrofon sesi') + ' · ' : '') + m.name, items);
  }
  const items = [
    ['play', 'İmleci buraya taşı', () => seekT(clickT)],
    ...((S.clips.length || S.aclips.length) ? [
      ['marker', 'İşaretçi ekle (N)', () => { seekT(clickT); $('#tMarker')?.click(); }],
      ['copy', 'Tümünü seç (Ctrl+A)', selectAllTL],
      ['fit', 'Sığdır (0)', fitZoom],
    ] : []),
    ...(cnt > 0 ? ['-', ['trash', `${cnt > 1 ? t('Seçilenleri sil') + ` (${cnt})` : t('Sil')} (Del)`, delClip, true]] : []),
  ];
  showCtxMenu(e, 'Timeline', items);
}
inner.addEventListener('contextmenu', openTlCtx);
function openCtx(e, f) {
  e.preventDefault();
  if (S.libMulti.has(f.path) && S.libMulti.size > 1) {
    const list = selectedLibFiles();
    return showCtxMenu(e, `${list.length} ${t('dosya seçili')}`, [
      ['add', `${t("Seçilenleri timeline'a ekle")} (${list.length})`, addSelectedLibToTL],
      ['unlink', 'Seçimi temizle', clearLibSel],
      '-',
      ['trash', `${t('Seçilenleri sil')} (${list.length})`, () => trashFiles(list), true],
    ]);
  }
  selectLib(f);
  const items = [
    ['add', "Timeline'a ekle", () => addToTimeline(f.path)],
    ['play', 'Varsayılan oynatıcıda aç', () => api('/api/openfile', {path:f.path})],
    ['folder', 'Dosya konumunu aç', () => api('/api/reveal', {path:f.path})],
    '-',
    ['copy', 'Dosyayı panoya kopyala', () => api('/api/copyfile', {path:f.path}).then(() => toast('Dosya panoya kopyalandı — Ctrl+V ile yapıştır')).catch(er => alertModal('Kopyalanamadı', er.message))],
    ['path', 'Dosya yolunu kopyala', () => navigator.clipboard.writeText(f.path).then(() => toast('Yol kopyalandı'))],
    ['rename', 'Yeniden adlandır', () => renameFile(f)],
    '-',
    ['trash', 'Sil (Geri Dönüşüm Kutusu)', () => trashFile(f), true],
  ];
  showCtxMenu(e, f.name, items);
}
// ============================================================ klasör izleme (yeni klip bildirimi)
const watchPending = new Map(); // yeni dosya -> son görülen boyut (yazma bitene kadar beklenir)
let watchBusy = false;
async function watchTick() {
  if (watchBusy || !settings.watch || !S.lib.dir || document.hidden) return;
  watchBusy = true;
  try {
    const dir = S.lib.dir, r = await api('/api/folder', {path:dir});
    if (r.dir !== S.lib.dir) return;
    const known = new Set(S.lib.files.map(f => f.path.toLowerCase()));
    let changedLib = false;
    for (const f of r.files) {
      if (known.has(f.path.toLowerCase())) continue;
      // ShadowPlay/OBS dosyayı yazarken boyutu büyür; iki ölçümde aynı kalınca hazırdır
      if (watchPending.get(f.path) === f.size && f.size > 0) {
        watchPending.delete(f.path);
        S.lib.files.push(f); changedLib = true;
        notifyNewClip(f);
      } else watchPending.set(f.path, f.size);
    }
    // silinen dosyaları listeden çıkar
    const now = new Set(r.files.map(f => f.path.toLowerCase()));
    const before = S.lib.files.length;
    S.lib.files = S.lib.files.filter(f => f.imported || now.has(f.path.toLowerCase()));
    if (S.lib.files.length !== before) changedLib = true;
    if (JSON.stringify((S.lib.dirs || []).map(d => d.path)) !== JSON.stringify(r.dirs.map(d => d.path))) { S.lib.dirs = r.dirs; changedLib = true; }
    if (changedLib) { const st = $('#libGrid').scrollTop; renderLib(); $('#libGrid').scrollTop = st; }
  } catch {} finally { watchBusy = false; }
}
setInterval(watchTick, 4000);
let newClipT;
async function notifyNewClip(f) {
  $('#newClip')?.remove();
  const box = document.createElement('div');
  box.className = 'newclip'; box.id = 'newClip';
  box.innerHTML = `<button class="x" title="Kapat">✕</button><img alt=""><div class="nt"><b>🎬 Yeni klip</b><small title="${esc(f.name)}">${esc(f.name)}</small>
    <div class="nb"><button class="btn sm primary" data-a="add">Timeline'a ekle</button><button class="btn sm" data-a="share">Hızlı paylaş</button></div></div>`;
  document.body.appendChild(box);
  box.querySelector('.x').onclick = () => box.remove();
  box.querySelector('[data-a=add]').onclick = () => { box.remove(); addToTimeline(f.path); };
  box.querySelector('[data-a=share]').onclick = () => api('/api/copyfile', {path:f.path}).then(() => { toast('Klip panoya kopyalandı — Ctrl+V ile yapıştır'); box.remove(); }).catch(e => alertModal('Kopyalanamadı', e.message));
  clearTimeout(newClipT); newClipT = setTimeout(() => box.remove(), 20000);
  try { const m = await ensureMedia(f.path); f.m = m; const img = box.querySelector('img'); if (m.isAudio) img.remove(); else img.src = `/api/thumb?id=${m.id}&i=0&n=1&hq=1`; } catch {}
}

function openDirCtx(e, d) {
  e.preventDefault();
  const items = [
    ['folder', 'Aç', () => openFolder(d.path)],
    ['folder', "Gezgin'de aç", () => api('/api/reveal', {path:d.path})],
    ['path', 'Klasör yolunu kopyala', () => navigator.clipboard.writeText(d.path).then(() => toast('Yol kopyalandı'))],
  ];
  ctxMenu.innerHTML = `<div style="padding:6px 10px 8px;color:var(--faint);font-size:11px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.name)}</div>` +
    items.map((it, i) => `<div class="mi" data-i="${i}" style="padding:7px 10px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${ICON[it[0]]}</svg><span>${it[1]}</span></div>`).join('');
  ctxMenu.onclick = ev => { const m = ev.target.closest('.mi'); if (!m) return; closeCtx(); items[+m.dataset.i][2](); };
  ctxMenu.classList.add('on');
  const r = ctxMenu.getBoundingClientRect();
  ctxMenu.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + 'px';
  ctxMenu.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + 'px';
}
const usedInTimeline = f => [...S.clips, ...S.aclips].filter(c => S.media[c.id]?.path.toLowerCase() === f.path.toLowerCase());
async function execTrashOne(f) {
  const lp = f.path.toLowerCase(), mid = S.byPath[lp];
  const used = usedInTimeline(f);
  const prevClips = used.length ? [...S.clips] : null;
  const prevAclips = used.length ? [...S.aclips] : null;
  trashingPaths.add(lp);
  try {
    if (used.length) pause();
    // dataset.mid önce sıfırlanır: v.load() sırasında error olayı /api/proxy tetiklemesin
    vids.forEach(v => {
      if (S.media[v.dataset.mid]?.path.toLowerCase() === lp || (mid && v.dataset.mid === mid)) {
        v.pause(); v.dataset.mid = ''; v.dataset.u = ''; v.removeAttribute('src'); v.load();
      }
    });
    for (const [k, el] of apool) {
      if ((mid && el.dataset.mid === mid) || (el.dataset.u && mid && (el.dataset.u.endsWith('/' + mid) || el.dataset.u.includes('/track/' + mid + '/')))) {
        el._shouldPlay = false; el.pause(); el.dataset.mid = ''; el.dataset.u = ''; el.removeAttribute('src'); apool.delete(k);
      }
    }
    if (used.length) {
      S.clips = S.clips.filter(c => !used.includes(c));
      S.aclips = S.aclips.filter(a => !used.includes(a));
      compactLanes(); changed(); seekT(S.T);
    }
    let res;
    try {
      res = await api('/api/trash', {path:f.path});
    } catch (err) {
      if (prevClips) { S.clips = prevClips; S.aclips = prevAclips; compactLanes(); changed(); seekT(S.T); }
      throw err;
    }
    if (mid) {
      const dropId = s => { const o = JSON.parse(s); return !o.clips.some(c => c.id === mid) && !(o.aclips || []).some(a => a.id === mid); };
      S.undo = S.undo.filter(dropId);
      S.redo = S.redo.filter(dropId);
    }
    if (res.deferred) {
      pdelSeq++;
      pendingDelMap.set(lp, res.pending || {path:f.path, name:f.name, state:'waiting'});
      const st = $('#libGrid').scrollTop; renderLib(); $('#libGrid').scrollTop = st;
      renderPendingDelDock();
      syncPendingDeletes();
      return 'deferred';
    }
    dropFromLib(f);
    return 'deleted';
  } finally {
    trashingPaths.delete(lp);
  }
}
function trashFiles(files) {
  const list = files.filter(f => !pendingDelMap.has(f.path.toLowerCase()));
  if (!list.length) return toast('Bu dosya dışa aktarma bitince silinmek üzere zaten bekliyor');
  if (list.length === 1) return trashFile(list[0]);
  const usedCount = list.reduce((n, f) => n + usedInTimeline(f).length, 0);
  const expCount = list.filter(f => isPathExporting(f.path)).length;
  openModal(`<h2>${list.length} ${t('dosya silinsin mi?')}</h2><p style="margin-top:6px"><b style="color:var(--text)">${list.length}</b> dosya Geri Dönüşüm Kutusu'na taşınacak.</p>
    ${usedCount ? `<div class="hint warn">Seçilenlerden bazıları timeline'da (${usedCount} klip) kullanılıyor; oradan da kaldırılacak.</div>` : ''}
    ${expCount ? `<div class="hint warn">⏳ ${expCount} dosya şu an dışa aktarılıyor. Dışa aktarma bitince otomatik silinecek.</div>` : ''}
    <div class="actions"><button class="btn" onclick="closeModal()">Vazgeç</button><button class="btn primary" id="cDel" style="background:var(--bad);border-color:var(--bad)" title="Enter ile onayla">Sil (${list.length})</button></div>`);
  $('#cDel')?.focus();
  modalKeyHandler = e => {
    if (!$('#modal').classList.contains('on')) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); $('#cDel')?.click(); }
  };
  document.addEventListener('keydown', modalKeyHandler, true);
  $('#cDel').onclick = async () => {
    closeModal();
    let delN = 0, defN = 0;
    for (const f of list) {
      try {
        const r = await execTrashOne(f);
        if (r === 'deferred') defN++; else delN++;
      } catch (er) { alertModal('Silinemedi', er.message); seekT(S.T); break; }
    }
    clearLibSel();
    if (delN && defN) toast(`${delN} dosya silindi · ${defN} dosya dışa aktarma bitince silinecek`);
    else if (defN) toast(`${defN} dosya dışa aktarma bitince silinecek`);
    else if (delN) toast(`${delN} dosya Geri Dönüşüm Kutusu'na taşındı`);
  };
}
function trashFile(f) {
  const lp = f.path.toLowerCase();
  if (pendingDelMap.has(lp)) return toast('Bu dosya dışa aktarma bitince silinmek üzere zaten bekliyor');
  const used = usedInTimeline(f), exporting = isPathExporting(f.path);
  openModal(`<h2>Dosya silinsin mi?</h2><p style="margin-top:6px"><b style="color:var(--text)">${esc(f.name)}</b> Geri Dönüşüm Kutusu'na taşınacak. Oradan geri alabilirsin.</p>
    ${used.length ? `<div class="hint warn">Bu video timeline'da ${used.length} yerde kullanılıyor; oradan da kaldırılacak.</div>` : ''}
    ${exporting ? `<div class="hint warn">⏳ Bu dosya şu an dışa aktarılıyor. Onaylarsan dışa aktarma bitince otomatik olarak silinecek.</div>` : ''}
    <div class="actions"><button class="btn" onclick="closeModal()">Vazgeç</button><button class="btn primary" id="cDel" style="background:var(--bad);border-color:var(--bad)" title="Enter ile onayla">Sil</button></div>`);
  $('#cDel')?.focus();
  modalKeyHandler = e => {
    if (!$('#modal').classList.contains('on')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      $('#cDel')?.click();
    }
  };
  document.addEventListener('keydown', modalKeyHandler, true);
  $('#cDel').onclick = async () => {
    closeModal();
    try {
      const r = await execTrashOne(f);
      if (r === 'deferred') toast('Dışa aktarma bitince silinecek: ' + f.name);
      else toast('Geri Dönüşüm Kutusu\'na taşındı');
    } catch (er) { alertModal('Silinemedi', er.message); seekT(S.T); }
  };
}
function dropFromLib(f) {
  S.lib.files = S.lib.files.filter(x => x !== f);
  const lp = f.path.toLowerCase(), id = S.byPath[lp];
  if (id) {
    const stillUsed = S.clips.some(c => c.id === id) || S.aclips.some(a => a.id === id);
    if (stillUsed) {
      pause();
      vids.forEach(v => { if (v.dataset.mid === id) { v.pause(); v.dataset.mid = ''; v.dataset.u = ''; v.removeAttribute('src'); v.load(); } });
      for (const [k, el] of apool) { if (el.dataset.mid === id) { el._shouldPlay = false; el.pause(); el.dataset.mid = ''; el.dataset.u = ''; el.removeAttribute('src'); apool.delete(k); } }
      S.clips = S.clips.filter(c => c.id !== id);
      S.aclips = S.aclips.filter(a => a.id !== id);
      compactLanes(); changed(); seekT(S.T);
    }
    delete S.byPath[lp]; delete S.media[id];
  }
  S.libMulti.delete(f.path);
  if (S.libSel && S.libSel.toLowerCase() === lp) S.libSel = null;
  renderLib();
}
function renameFile(f) {
  if (usedInTimeline(f).length) return alertModal('Yeniden adlandırılamaz', "Bu video timeline'da kullanılıyor. Önce timeline'dan kaldır ya da dışa aktarmayı bitir.");
  const dot = f.name.lastIndexOf('.'), base = dot > 0 ? f.name.slice(0, dot) : f.name, ext = dot > 0 ? f.name.slice(dot) : '';
  openModal(`<h2>Yeniden adlandır</h2>
    <div style="display:flex;align-items:center;gap:6px;margin-top:14px"><input class="inp" id="rnIn" style="flex:1;height:34px;font-size:13px" value="${esc(base)}"><span style="color:var(--dim)">${esc(ext)}</span></div>
    <div class="actions"><button class="btn" onclick="closeModal()">Vazgeç</button><button class="btn primary" id="rnOk">Kaydet</button></div>`);
  const inp = $('#rnIn'); inp.focus(); inp.select();
  const go = async () => {
    const nb = inp.value.trim();
    if (!nb || nb === base) return closeModal();
    try {
      const oldPath = f.path, oldId = S.byPath[oldPath.toLowerCase()];
      const r = await api('/api/rename', {path:f.path, name:nb + ext});
      delete S.byPath[oldPath.toLowerCase()];
      if (oldId) delete S.media[oldId];
      if (S.libMulti.has(oldPath)) { S.libMulti.delete(oldPath); S.libMulti.add(r.path); }
      if (S.libSel && S.libSel.toLowerCase() === oldPath.toLowerCase()) S.libSel = r.path;
      Object.assign(f, {path:r.path, name:r.name, m:undefined, err:undefined});
      closeModal(); renderLib(); toast('Yeniden adlandırıldı');
    } catch (er) { alertModal('Yeniden adlandırılamadı', er.message); }
  };
  $('#rnOk').onclick = go;
  inp.onkeydown = ev => { if (ev.key === 'Enter') go(); if (ev.key === 'Escape') closeModal(); };
}

// ============================================================ boot
function saveProjectNow() { clearTimeout(saveT); LS.set('project', {aspect:S.aspect, bg:S.bg, overlays:S.overlays, subtitle:S.subtitle ? {path:S.subtitle.path, name:S.subtitle.name, fontSize:S.subtitle.fontSize || 22} : null, markers:S.markers, clips:S.clips.filter(c => S.media[c.id]).map(c => ({...c, path:S.media[c.id].path})), aclips:S.aclips.filter(a => S.media[a.id]).map(a => ({...a, path:S.media[a.id].path}))}); }
// ekran kartı kodlayıcısı varsa otomatik seç (kullanıcı elle seçtiyse ona dokunma)
function autoPickEncoder() {
  const gpu = RT.caps.gpu || [];
  const best = ['nvenc', 'qsv', 'amf'].find(g => gpu.includes(g));
  const names = {nvenc:'NVIDIA', qsv:'Intel', amf:'AMD'};
  if (settings.encoder !== 'cpu' && !gpu.includes(settings.encoder)) { // seçili GPU artık yok
    settings.encoder = best || 'cpu'; saveSettings();
  }
  if (best && settings.encoder === 'cpu' && !settings.encoderChosen) {
    settings.encoder = best; saveSettings();
    toast(`${names[best]} ekran kartı bulundu — dışa aktarma GPU ile hızlanacak`);
  }
}
Object.assign(CTX, {
  canvasDims, baseFps, projDur, total, starts, cdur, aend, transOverlap, normK,
  pushUndo, changed, placeVideo, seekT, drawTL, renderClips, renderInsp, renderLib,
  fitZoom, compactLanes, ensureMedia, loadMediaAssets, selClip, selA, clipAt, tx, xt,
  openModal, closeModal, alertModal, startExport, saveProjectNow, SV, ICO, rangeRow, bindRange,
  getExpDockList, syncDockBar, peekExpDock, trashOutFile, TRASH_SVG, X_SVG, SHORTCUTS,
  vids, frame, clipLayer, wrap, inspAcc, getActiveVideo: () => vids[act],
  openSettings, refreshPreset, renderWinShell, openSilenceModal,
  getUpdateStatus, manualCheckUpdate, openUpdateModal,
});
window.closeModal = closeModal;
window.openFolder = openFolder;
window.addAudioFromFile = addAudioFromFile;

export async function boot() {
  initI18n();
  initSettings();
  initPresets();
  initOverlays();
  initQueueTools();
  initProjectControls();
  $('#libSort').value = LS.get('libsort', 'new');
  updateUI(); renderInsp(); layoutTL(); layoutFrame(); refreshPreset(); renderLib();
  requestAnimationFrame(tick);
  const ping = () => fetch('/api/ping', {method:'POST', headers:{'X-Token':TOKEN}}).catch(() => {});
  ping(); setInterval(ping, 20000);
  addEventListener('pagehide', () => navigator.sendBeacon('/api/bye?token=' + encodeURIComponent(TOKEN)));

  const dir = LS.get('libdir', null);
  if (dir) openFolder(dir);
  // projeyi geri yükle
  const proj = LS.get('project', null);
  api('/api/lang', {lang:LANG}).catch(() => {});
  if (settings.restore !== false && proj && ((proj.clips && proj.clips.length) || (proj.aclips && proj.aclips.length))) {
    S.aspect = proj.aspect || 'orig'; S.bg = proj.bg || 'black';
    const load = async list => {
      const out = [];
      for (const c of list || []) {
        try { const m = await ensureMedia(c.path); loadMediaAssets(m); const {path, ...rest} = c; out.push({...rest, id:m.id}); } catch {}
      }
      return out;
    };
    S.clips = await load(proj.clips); S.aclips = await load(proj.aclips);
    S.overlays = proj.overlays || []; S.markers = proj.markers || []; S.subtitle = proj.subtitle || null;
    S.aclips.forEach(a => { a.lane ??= 0; a.fadeIn ??= 0; a.fadeOut ??= 0; });
    compactLanes(); changed(); fitZoom(); seekT(0);
    if (S.clips.length || S.aclips.length) toast(`Önceki proje geri yüklendi (${S.clips.length} klip${S.aclips.length ? ', ' + S.aclips.length + ' ses' : ''})`);
  }
  await bootV2Extensions();
  initUpdater();
  syncPendingDeletes();
  warmupAudioSession();
  document.addEventListener('pointerdown', warmupAudioSession, {once: true});
  document.addEventListener('keydown', warmupAudioSession, {once: true});
  for (let i = 0; i < 30; i++) {
    const c = await getJSON('/api/caps').catch(() => null);
    if (c && c.ready) {
      RT.caps = c;
      if (!settings.outDir) { settings.outDir = c.outDir; saveSettings(); }
      autoPickEncoder();
      break;
    }
    await sleep(1000);
  }
}
