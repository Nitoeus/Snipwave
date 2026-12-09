import { $, api, esc, getJSON, shortPath, toast } from './core.js';
import { LANG, t } from './i18n.js';
import { bumpOvRev, CTX, S } from './state.js';
import { settings } from './settings.js';
import { parseSrt, refreshOverlaysBadge } from './overlays.js';
import { addMarker, refreshQueueBadge, takeSnapshot } from './queue.js';

// ---------------- Proje Kaydet / Aç (.snipwave) + Eksik Medya Yeniden Bağlama
export async function saveProjectFile(saveAs = false) {
  const data = {
    version: 2, aspect: S.aspect, bg: S.bg,
    overlays: S.overlays || [],
    subtitle: S.subtitle ? { path: S.subtitle.path, name: S.subtitle.name, fontSize: S.subtitle.fontSize || 22 } : null,
    markers: S.markers || [],
    clips: S.clips.filter(c => S.media[c.id]).map(c => ({ ...c, path: S.media[c.id].path })),
    aclips: S.aclips.filter(a => S.media[a.id]).map(a => ({ ...a, path: S.media[a.id].path })),
  };
  try {
    const r = await api('/api/project/save', {
      path: saveAs ? null : S.projectPath,
      saveAs,
      dir: S.lib.dir || settings.outDir,
      name: S.projectPath ? S.projectPath.split(/[\\/]/).pop() : 'proje.snipwave',
      project: data,
    });
    if (r.cancelled) return;
    S.projectPath = r.path;
    toast('Proje kaydedildi: ' + r.path.split(/[\\/]/).pop());
  } catch (e) { CTX.alertModal('Hata', e.message); }
}

function showMissingMediaModal(missingItems, projectDir) {
  return new Promise(resolve => {
    const relinked = new Map(); // oldPath -> newPath
    const kindLabels = { clip: 'Video klibi', aclip: 'Ses klibi', image: 'Filigran', sub: 'Altyazı' };

    const render = () => {
      const allFound = missingItems.every(it => relinked.has(it.path));
      CTX.openModal(`
        <h2>${t('Eksik dosyalar bulundu')} (${missingItems.length})</h2>
        <p style="margin-top:6px;color:var(--dim);font-size:12.5px">${t('Projedeki bazı medya dosyaları eski konumlarında bulunamadı. Yeniden bağlayabilir veya eksiklerle devam edebilirsin.')}</p>
        <div class="v2list" id="relinkList">${missingItems.map((it, idx) => {
          const np = relinked.get(it.path);
          return `<div class="relink-item ${np ? 'found' : ''}" data-ri="${idx}">
            <div class="rmeta">
              <b>${esc(it.name)} <span class="stbadge ${np ? 'done' : ''}">${t(np ? 'Bağlandı' : (kindLabels[it.kind] || 'Dosya'))}</span></b>
              <small title="${esc(np || it.path)}">${esc(shortPath(np || it.path))}</small>
            </div>
            <button class="btn sm" data-auto="${idx}">${t('Otomatik bul')}</button>
            <button class="btn sm" data-pick="${idx}">${t('Dosya seç')}</button>
          </div>`;
        }).join('')}</div>
        <div class="actions">
          <button class="btn" id="relinkCancel">${t('Vazgeç')}</button>
          <button class="btn primary" id="relinkContinue">${t(allFound ? 'Projeyi aç' : 'Eksiklerle devam et')}</button>
        </div>`, false);

      const list = $('#relinkList');
      list.querySelectorAll('[data-auto]').forEach(btn => btn.onclick = async () => {
        const it = missingItems[+btn.dataset.auto];
        btn.disabled = true;
        btn.textContent = t('Aranıyor…');
        try {
          const hints = [projectDir, S.lib.dir, settings.outDir].filter(Boolean);
          const r = await api('/api/locate', { kind: 'file', name: it.name, hints });
          if (r && r.path) {
            relinked.set(it.path, r.path);
            render();
            return;
          }
          toast('Bulunamadı — elle seçebilirsin');
        } catch {}
        btn.disabled = false;
        btn.textContent = t('Otomatik bul');
      });

      list.querySelectorAll('[data-pick]').forEach(btn => btn.onclick = async () => {
        const it = missingItems[+btn.dataset.pick];
        try {
          let chosen = null;
          const dir = projectDir || S.lib.dir || settings.outDir;
          if (it.kind === 'image') {
            const r = await api('/api/pick_image', { dir });
            if (r && !r.cancelled && r.path) chosen = r.path;
          } else if (it.kind === 'sub') {
            const r = await api('/api/pick_sub', { dir });
            if (r && !r.cancelled && r.path) chosen = r.path;
          } else {
            const r = await api('/api/pick_files', { dir });
            if (r && r.paths && r.paths.length) chosen = r.paths[0];
          }
          if (chosen) {
            relinked.set(it.path, chosen);
            render();
          }
        } catch (e) { toast(e.message); }
      });

      $('#relinkCancel').onclick = () => { CTX.closeModal(); resolve(null); };
      $('#relinkContinue').onclick = () => { CTX.closeModal(); resolve(relinked); };
    };
    render();
  });
}

export async function openProjectFile(path = null) {
  try {
    const r = await api('/api/project/load', { path, dir: S.lib.dir || settings.outDir });
    if (r.cancelled) return;
    const pr = r.project || {};
    const projectDir = r.path ? r.path.replace(/[\\/][^\\/]+$/, '') : null;

    // İlk geçişte tüm referansları çöz ve eksikleri topla
    const mediaCache = new Map();
    const missingMap = new Map(); // path -> {path, name, kind}
    const baseName = p => String(p || '').split(/[\\/]/).pop() || 'dosya';

    const probeOne = async (p, kind) => {
      if (!p) return null;
      if (mediaCache.has(p)) return mediaCache.get(p);
      try {
        const m = await CTX.ensureMedia(p);
        mediaCache.set(p, m);
        return m;
      } catch {
        mediaCache.set(p, null);
        if (!missingMap.has(p)) missingMap.set(p, { path: p, name: baseName(p), kind });
        return null;
      }
    };

    for (const c of (pr.clips || [])) await probeOne(c.path, 'clip');
    for (const a of (pr.aclips || [])) await probeOne(a.path, 'aclip');

    const imgExtraMap = new Map();
    for (const ov of (pr.overlays || [])) {
      if (ov.kind === 'image' && ov.path) {
        try {
          const ex = await api('/api/register_extra', { path: ov.path });
          imgExtraMap.set(ov.path, ex);
        } catch {
          if (!missingMap.has(ov.path)) missingMap.set(ov.path, { path: ov.path, name: ov.name || baseName(ov.path), kind: 'image' });
        }
      }
    }

    let subLoaded = null;
    if (pr.subtitle && pr.subtitle.path) {
      try {
        subLoaded = await api('/api/read_srt', { path: pr.subtitle.path });
      } catch {
        if (!missingMap.has(pr.subtitle.path)) {
          missingMap.set(pr.subtitle.path, { path: pr.subtitle.path, name: pr.subtitle.name || baseName(pr.subtitle.path), kind: 'sub' });
        }
      }
    }

    let relinkMap = new Map();
    if (missingMap.size > 0) {
      const res = await showMissingMediaModal([...missingMap.values()], projectDir);
      if (res === null) return; // kullanıcı vazgeçti
      relinkMap = res;
    }

    const resolvePath = p => (p && relinkMap.get(p)) || p;

    CTX.pushUndo();
    S.aspect = pr.aspect || 'orig';
    S.bg = pr.bg || 'black';

    const loadClips = async list => {
      const out = [];
      for (const c of (list || [])) {
        const targetPath = resolvePath(c.path);
        if (!targetPath) continue;
        try {
          const m = mediaCache.get(targetPath) || await CTX.ensureMedia(targetPath);
          mediaCache.set(targetPath, m);
          CTX.loadMediaAssets(m);
          const { path: _p, ...rest } = c;
          out.push({ ...rest, id: m.id });
        } catch {}
      }
      return out;
    };

    S.clips = await loadClips(pr.clips);
    S.aclips = await loadClips(pr.aclips);
    S.aclips.forEach(a => { a.lane ??= 0; a.fadeIn ??= 0; a.fadeOut ??= 0; });

    S.overlays = [];
    for (const ov of (pr.overlays || [])) {
      const copy = { ...ov };
      if (copy.kind === 'image' && copy.path) {
        const np = resolvePath(copy.path);
        let ex = imgExtraMap.get(np);
        if (!ex) {
          try { ex = await api('/api/register_extra', { path: np }); } catch { continue; }
        }
        copy.path = ex.path;
        copy.name = ex.name;
        copy.url = ex.url;
      }
      S.overlays.push(copy);
    }

    S.subtitle = null;
    if (pr.subtitle && pr.subtitle.path) {
      const sp = resolvePath(pr.subtitle.path);
      let sr = (sp === pr.subtitle.path) ? subLoaded : null;
      if (!sr) {
        try { sr = await api('/api/read_srt', { path: sp }); } catch {}
      }
      if (sr) S.subtitle = { ...sr, cues: parseSrt(sr.content), fontSize: pr.subtitle.fontSize || 22 };
    }

    S.markers = pr.markers || [];
    S.projectPath = r.path;
    bumpOvRev();
    refreshOverlaysBadge();
    CTX.compactLanes(); CTX.changed(); CTX.fitZoom(); CTX.seekT(0);
    toast('Proje yüklendi: ' + r.path.split(/[\\/]/).pop());
  } catch (e) { CTX.alertModal('Hata', e.message); }
}

// ---------------- Başlatma & Komut Satırı Dosyaları (POST + X-Token)
export async function checkPendingFiles() {
  try {
    const r = await api('/api/pending_files', {});
    if (r && r.paths && r.paths.length && window.desktopDrop) {
      await window.desktopDrop(r.paths);
    }
  } catch {}
}

export async function renderWinShell() {
  const host = $('#v2WinShellCard');
  if (!host) return;
  let r;
  try { r = await getJSON('/api/shell_integration'); } catch { return; }
  if (!r || !r.supported) return;
  const render = st => {
    host.innerHTML = `
      <div class="aset-sec">
        <div class="aset-lbl">${t('Sistem')}</div>
        <div class="scard">
          <div class="srow">
            <span>
              <b>${t('Sağ tık menüsü ve .snipwave ilişkisi')} <span class="stbadge ${st.installed ? 'done' : ''}">${t(st.installed ? 'Aktif' : 'Kapalı')}</span></b>
              <small>${t('"Snipwave ile Düzenle" kısayolunu ekler ve .snipwave dosyalarını çift tıkla açar')}</small>
              <small class="mono" style="opacity:.75;margin-top:2px" title="${esc(st.target || '')}">${esc(shortPath(st.target || ''))}</small>
            </span>
            <button class="btn sm ${st.installed ? 'danger' : 'primary'}" id="v2ShellBtn">${t(st.installed ? 'Kaldır' : 'Ekle')}</button>
          </div>
        </div>
      </div>`;
    $('#v2ShellBtn').onclick = async () => {
      const btn = $('#v2ShellBtn');
      btn.disabled = true;
      try {
        const next = await api('/api/shell_integration', { action: st.installed ? 'uninstall' : 'install', lang: LANG });
        render(next);
        toast(t(next.installed ? 'Windows sağ tık menüsü eklendi' : 'Windows sağ tık menüsü kaldırıldı'));
      } catch (e) {
        btn.disabled = false;
        CTX.alertModal('Hata', e.message);
      }
    };
  };
  render(r);
}

export function initProjectControls() {
  if ($('#btnProjSave')) $('#btnProjSave').onclick = e => saveProjectFile(e.shiftKey);
  if ($('#btnProjOpen')) $('#btnProjOpen').onclick = () => openProjectFile(null);

  document.addEventListener('keydown', e => {
    if (e.target.matches && e.target.matches('input,select,textarea') && e.key !== 'Escape') return;
    if ($('#modal').classList.contains('on') || $('#smodal').classList.contains('on') || $('#amodal').classList.contains('on')) return;
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
    if (c && k === 's' && !e.shiftKey) { e.preventDefault(); saveProjectFile(false); }
    else if (c && k === 's' && e.shiftKey) { e.preventDefault(); takeSnapshot(); }
    else if (c && k === 'o' && e.shiftKey) { e.preventDefault(); openProjectFile(null); }
    else if (!c && k === 'n') { e.preventDefault(); addMarker(); }
  });
}

export async function bootV2Extensions() {
  for (const ov of (S.overlays || [])) {
    if (ov.kind === 'image' && ov.path) {
      try { const ex = await api('/api/register_extra', { path: ov.path }); ov.url = ex.url; } catch {}
    }
  }
  if (S.subtitle && S.subtitle.path && !S.subtitle.cues) {
    try { const sr = await api('/api/read_srt', { path: S.subtitle.path }); S.subtitle = { ...sr, cues: parseSrt(sr.content), fontSize: S.subtitle.fontSize || 22 }; } catch {}
  }
  bumpOvRev();
  refreshOverlaysBadge();
  CTX.placeVideo();
  await checkPendingFiles();
  refreshQueueBadge();
  setInterval(refreshQueueBadge, 3000);
  setInterval(checkPendingFiles, 1500);
}
