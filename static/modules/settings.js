import { $, api, esc, fmtSize, LS, refreshThemeColors, toast } from './core.js';
import { LANG, LANG_PREF, SYS_LANG, t } from './i18n.js';
import { CTX, RT, S } from './state.js';

export const settings = Object.assign({
  outDir: null, ask: false, askName: false, encoder: 'cpu', autoCopy: true,
  watch: true, lang: 'auto', restore: true, openAfter: false, theme: 'purple',
}, LS.get('settings', {}));

if (!LS.get('grayDefaultApplied', false)) LS.set('grayDefaultApplied', true);
if (!LS.get('origDefaultApplied', false)) {
  settings.theme = 'purple';
  LS.set('settings', settings);
  LS.set('origDefaultApplied', true);
}

export const THEMES = [
  { id: 'purple',   name: 'Orijinal', desc: 'Varsayılan tema',  bg: '#08090c', panel: '#121318', panel2: '#191a21', acc: '#7c6cff' },
  { id: 'gray',     name: 'Gri',      desc: 'Yumuşak koyu gri', bg: '#111113', panel: '#1c1c1f', panel2: '#252529', acc: '#e4e4e7' },
  { id: 'mono',     name: 'Monokrom', desc: 'Sade nötr tonlar', bg: '#09090b', panel: '#121214', panel2: '#19191c', acc: '#e4e4e7' },
  { id: 'default',  name: 'Mavi',     desc: 'Snipwave mavisi',  bg: '#0b0d12', panel: '#13161d', panel2: '#1a1e27', acc: '#4c8dff' },
  { id: 'graphite', name: 'Grafit',   desc: 'Mat koyu gri',     bg: '#111215', panel: '#181a1f', panel2: '#20232a', acc: '#7d93b8' },
  { id: 'stone',    name: 'Taş',      desc: 'Sıcak koyu taş',   bg: '#100f0e', panel: '#181715', panel2: '#201e1b', acc: '#c8a97e' },
  { id: 'sage',     name: 'Adaçayı',  desc: 'Dingin mat yeşil', bg: '#0d100f', panel: '#141917', panel2: '#1b211e', acc: '#6ea88f' },
  { id: 'ocean',    name: 'Okyanus',  desc: 'Derin camgöbeği',  bg: '#070b0e', panel: '#0f161b', panel2: '#152027', acc: '#3cb6c4' },
  { id: 'carbon',   name: 'Karbon',   desc: 'Derin saf siyah',  bg: '#050506', panel: '#0c0c0e', panel2: '#131316', acc: '#7b8ea8' },
];

export const GPU_NAMES = {
  nvenc: 'NVIDIA GPU (NVENC) — çok hızlı',
  qsv: 'Intel GPU (Quick Sync) — hızlı',
  amf: 'AMD GPU (AMF) — hızlı',
};

export const encName = e => e === 'cpu' || !GPU_NAMES[e] ? 'İşlemci (CPU) — en iyi kalite' : GPU_NAMES[e];
export const saveSettings = () => LS.set('settings', settings);

export function applyTheme(id) {
  const valid = THEMES.some(x => x.id === id) ? id : 'purple';
  if (valid !== id) { settings.theme = valid; saveSettings(); }
  if (valid === 'default') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = valid;
  refreshThemeColors();
  try { if (CTX.drawTL && S.clips) CTX.drawTL(); } catch {}
}

let appSec = 'gen';
let keyFilter = '';

export function openAppSettings(sec) {
  if (sec) appSec = sec;
  $('#amodal').classList.add('on');
  renderAppSettings();
}

export function closeAppSettings() {
  $('#amodal').classList.remove('on');
}

const sw = (id, on, label, sub) =>
  `<label class="srow"><span><b>${t(label)}</b>${sub ? `<small>${t(sub)}</small>` : ''}</span><span class="switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></span></label>`;

function renderKeyRows(q = '') {
  const qq = q.trim().toLowerCase();
  const shortcuts = CTX.SHORTCUTS || [];
  const list = shortcuts.filter(([a, b]) => !qq || t(a).toLowerCase().includes(qq) || a.toLowerCase().includes(qq) || b.toLowerCase().includes(qq));
  if (!list.length) return `<div class="phint" style="padding:10px 0">${t('Eşleşen kısayol yok')}</div>`;
  return `<div class="sclist">${list.map(([a, b]) => `<div class="scrow"><span>${esc(t(a))}</span><span>${b.split('  ').map(x => `<span class="kbd">${esc(t(x))}</span>`).join(' ')}</span></div>`).join('')}</div>`;
}

export async function renderAppSettings() {
  const box = $('#appSetBox');
  const caps = RT.caps;
  const NAV = [
    ['gen', 'Genel', '<circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.2 4.2l2.8 2.8M17 17l2.8 2.8M1 12h4M19 12h4M4.2 19.8L7 17M17 7l2.8-2.8"/>'],
    ['exp', 'Dışa aktarma', '<path d="M12 3v12m0 0l-5-5m5 5l5-5M5 21h14"/>'],
    ['lib', 'Kütüphane', '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'],
    ['keys', 'Kısayollar', '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>'],
    ['about', 'Hakkında', '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'],
  ];
  const SUBS = {
    gen: 'Tema, dil ve başlangıç tercihleri',
    exp: 'Kayıt klasörü, donanım hızlandırma ve çıktı seçenekleri',
    lib: 'Klasör izleme, sıralama ve önbellek yönetimi',
    keys: 'Düzenlemeyi hızlandıran klavye kısayolları',
    about: 'Sürüm bilgileri ve sistem durumu',
  };
  const activeNav = NAV.find(([k]) => k === appSec) || NAV[0];
  let body = '';
  if (appSec === 'gen') body = `
    <div class="aset-sec">
      <div class="aset-lbl">${t('Görünüm')}</div>
      <div class="scard">
        <div class="srow col"><span><b>${t('Renk teması')}</b><small>${t('Arayüz renk temasını anında değiştirir')}</small></span>
          <div class="themegrid" id="sTheme">${THEMES.map(th => `<button type="button" class="themecard ${(settings.theme || 'default') === th.id ? 'on' : ''}" data-th="${th.id}"><span class="theme-prev" style="background:${th.bg}"><span class="theme-prev-side" style="background:${th.panel}"></span><span class="theme-prev-main" style="background:${th.panel2}"><span class="theme-prev-line"></span><span class="theme-prev-acc" style="background:${th.acc}"></span></span></span><span class="thememeta"><span class="themename">${esc(t(th.name))}</span><span class="themedesc">${esc(t(th.desc))}</span></span></button>`).join('')}</div></div>
      </div>
    </div>
    <div class="aset-sec">
      <div class="aset-lbl">${t('Tercihler')}</div>
      <div class="scard">
        <div class="srow"><span><b>${t('Dil')}</b><small>${LANG_PREF === 'auto' ? 'Windows: ' + (SYS_LANG === 'tr' ? 'Türkçe' : 'English') : ''}</small></span>
          <div class="seg2" id="sLang">${[['auto', 'Otomatik'], ['tr', 'Türkçe'], ['en', 'English']].map(([v, l]) => `<button data-v="${v}" class="${LANG_PREF === v ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div>
        ${sw('sRestore', settings.restore !== false, 'Son projeyi açılışta geri yükle')}
      </div>
    </div>
    <div id="v2WinShellCard"></div>`;
  else if (appSec === 'exp') body = `
    <div class="aset-sec">
      <div class="aset-lbl">${t('Konum ve kodlayıcı')}</div>
      <div class="scard">
        <div class="srow col"><span><b>${t('Kaydetme konumu')}</b></span>
          <div class="pathrow"><input class="inp" readonly value="${esc(settings.outDir || '')}" title="${esc(settings.outDir || '')}"><button class="btn sm" id="sDir">${t('Değiştir')}</button><button class="btn sm" id="sDirOpen">${t('Aç')}</button></div></div>
        <div class="srow col"><span><b>${t('Kodlayıcı')}</b><small>${(caps.gpu || []).length ? t('Ekran kartı bulunduğunda otomatik seçilir.') : t('Ekran kartı kodlayıcısı yok (NVIDIA için sürücü 610+ gerekir).')}</small></span>
          <select id="sEnc"><option value="cpu">${t('İşlemci (CPU) — en iyi kalite')}</option>${(caps.gpu || []).map(g => `<option value="${g}">${t(GPU_NAMES[g])}</option>`).join('')}</select></div>
      </div>
    </div>
    <div class="aset-sec">
      <div class="aset-lbl">${t('Dışa aktarma davranışı')}</div>
      <div class="scard">
        ${sw('sAutoCopy', settings.autoCopy, 'Bitince panoya kopyala', "Discord'a Ctrl+V ile yapıştır")}
        ${sw('sOpenAfter', settings.openAfter, 'Bitince klasörü aç')}
        ${sw('sAskName', settings.askName, 'Dosya adını sor')}
        ${sw('sAsk', settings.ask, 'Konumu her seferinde sor')}
      </div>
    </div>
    <div class="aset-acts"><button class="btn" id="sPresets">${t('Ön ayarları düzenle')}</button></div>`;
  else if (appSec === 'lib') body = `
    <div class="aset-sec">
      <div class="aset-lbl">${t('Klasör ve görünüm')}</div>
      <div class="scard">
        ${sw('sWatch', settings.watch, 'Klasörü izle', '(yeni klip bildirimi)')}
        <div class="srow"><span><b>${t('Varsayılan sıralama')}</b></span>
          <select id="sSort">${[['new', 'En yeni'], ['old', 'En eski'], ['name', 'Ada göre'], ['size', 'Boyuta göre']].map(([v, l]) => `<option value="${v}">${t(l)}</option>`).join('')}</select></div>
      </div>
    </div>
    <div class="aset-sec">
      <div class="aset-lbl">${t('Depolama')}</div>
      <div class="scard">
        <div class="srow"><span><b>${t('Önbellek')}</b><small class="mono" id="sCacheSize">…</small></span><button class="btn sm" id="sCacheClr">${t('Önbelleği temizle')}</button></div>
      </div>
    </div>`;
  else if (appSec === 'keys') body = `
    <input class="inp scsearch" id="sKeyFilter" placeholder="${esc(t('Kısayol ara…'))}" value="${esc(keyFilter)}">
    <div class="scard" id="sKeyList">${renderKeyRows(keyFilter)}</div>`;
  else body = `
    <div class="scard about">
      <img src="/assets/logo.svg" alt=""><div><b>Snip<span>wave</span></b><small class="mono">${esc(caps.version || '')}</small></div>
    </div>
    <div class="aset-sec">
      <div class="aset-lbl">${t('Sistem')}</div>
      <div class="scard">
        <div class="srow"><span><b>${t('Sürüm')}</b></span><span class="mono sv">${esc(caps.version || '—')}</span></div>
        <div class="srow"><span><b>FFmpeg</b></span><span class="mono sv">${esc(caps.ffmpegVersion || '—')}</span></div>
        <div class="srow"><span><b>${t('Ekran kartı')}</b></span><span class="sv">${(caps.gpu || []).length ? (caps.gpu || []).map(g => t(GPU_NAMES[g])).join(', ') : t('Bulunamadı')}</span></div>
        <div class="srow"><span><b>${t('Dil')}</b></span><span class="sv">${LANG === 'tr' ? 'Türkçe' : 'English'}</span></div>
        <div class="srow"><span><b>${t('Güncellemeler')}</b><small id="sUpdInfo">${t('GitHub Releases üzerinden otomatik denetlenir')}</small></span><button class="btn sm" id="sCheckUpd">${t('Güncellemeleri denetle')}</button></div>
      </div>
    </div>
    <div class="aset-acts"><button class="btn" id="sData">${t('Veri klasörünü aç')}</button><button class="btn" id="sOpenRel">GitHub Releases</button></div>`;

  box.innerHTML = `<div class="aset-side">
      <div class="aset-brand"><img src="/assets/logo.svg" alt=""><span>${t('Ayarlar')}</span></div>
      ${NAV.map(([k, l, ic]) => `<div class="snav ${appSec === k ? 'on' : ''}" data-s="${k}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${ic}</svg>${t(l)}</div>`).join('')}
      <div class="aset-ver"><span>Snipwave</span><span class="mono">${esc(caps.version || '1.0.0')}</span></div>
    </div>
    <div class="aset-head">
      <div><h2>${t(activeNav[1])}</h2><p class="aset-sub">${t(SUBS[appSec] || '')}</p></div>
      <button type="button" class="aset-x" id="sCloseTop" aria-label="${esc(t('Kapat'))}">×</button>
    </div>
    <div class="aset-body sbody">${body}</div>
    <div class="aset-foot"><span class="aset-hint">${t('Değişiklikler otomatik kaydedilir')}</span><button class="btn primary" id="sClose">${t('Tamam')}</button></div>`;

  box.querySelectorAll('.snav').forEach(n => n.onclick = () => { appSec = n.dataset.s; renderAppSettings(); });
  $('#sClose').onclick = closeAppSettings;
  if ($('#sCloseTop')) $('#sCloseTop').onclick = closeAppSettings;
  const tog = (id, key) => { const el = $('#' + id); if (el) el.onchange = e => { settings[key] = e.target.checked; saveSettings(); }; };
  if ($('#sTheme')) $('#sTheme').onclick = e => {
    const b = e.target.closest('.themecard'); if (!b) return;
    const id = b.dataset.th;
    settings.theme = id; saveSettings(); applyTheme(id);
    $('#sTheme').querySelectorAll('.themecard').forEach(x => x.classList.toggle('on', x.dataset.th === id));
    const th = THEMES.find(x => x.id === id);
    if (th) toast(t('Tema') + ': ' + t(th.name));
  };
  if ($('#sLang')) $('#sLang').onclick = e => {
    const b = e.target.closest('button'); if (!b || b.dataset.v === LANG_PREF) return;
    settings.lang = b.dataset.v; saveSettings(); CTX.saveProjectNow && CTX.saveProjectNow();
    const next = b.dataset.v === 'auto' ? SYS_LANG : b.dataset.v;
    if (next === LANG) { renderAppSettings(); return; }
    toast('Dil değişikliği için uygulama yeniden yükleniyor…');
    setTimeout(() => location.reload(), 350);
  };
  if ($('#sKeyFilter')) $('#sKeyFilter').oninput = e => {
    keyFilter = e.target.value;
    const listEl = $('#sKeyList');
    if (listEl) listEl.innerHTML = renderKeyRows(keyFilter);
  };
  tog('sRestore', 'restore'); tog('sAutoCopy', 'autoCopy'); tog('sOpenAfter', 'openAfter'); tog('sAskName', 'askName'); tog('sAsk', 'ask'); tog('sWatch', 'watch');
  if ($('#sDir')) $('#sDir').onclick = async () => {
    const r = await api('/api/pick_dir', { dir: settings.outDir }).catch(() => null);
    if (r && r.path) { settings.outDir = r.path; saveSettings(); renderAppSettings(); CTX.refreshPreset && CTX.refreshPreset(); }
  };
  if ($('#sDirOpen')) $('#sDirOpen').onclick = () => api('/api/reveal', { path: settings.outDir }).catch(() => {});
  if ($('#sEnc')) {
    $('#sEnc').value = settings.encoder;
    if ($('#sEnc').value !== settings.encoder) $('#sEnc').value = 'cpu';
    $('#sEnc').onchange = e => { settings.encoder = e.target.value; settings.encoderChosen = true; saveSettings(); };
  }
  if ($('#sPresets')) $('#sPresets').onclick = () => { closeAppSettings(); CTX.openSettings && CTX.openSettings(); };
  if ($('#sSort')) {
    $('#sSort').value = LS.get('libsort', 'new');
    $('#sSort').onchange = e => { LS.set('libsort', e.target.value); $('#libSort').value = e.target.value; CTX.renderLib && CTX.renderLib(); };
  }
  if ($('#sData')) $('#sData').onclick = () => api('/api/reveal', { path: caps.dataDir }).catch(() => {});
  if ($('#sCheckUpd')) {
    const uSt = CTX.getUpdateStatus && CTX.getUpdateStatus();
    if (uSt && uSt.hasUpdate && $('#sUpdInfo')) {
      $('#sUpdInfo').textContent = `${t('Yeni sürüm mevcut')}: v${uSt.latestVersion}`;
    }
    $('#sCheckUpd').onclick = async () => {
      const btn = $('#sCheckUpd');
      btn.disabled = true;
      const st = await (CTX.manualCheckUpdate ? CTX.manualCheckUpdate() : null);
      btn.disabled = false;
      if (st && $('#sUpdInfo')) {
        $('#sUpdInfo').textContent = st.hasUpdate
          ? `${t('Yeni sürüm mevcut')}: v${st.latestVersion}`
          : (st.error || `${t('Güncel')} (v${st.currentVersion})`);
      }
    };
  }
  if ($('#sOpenRel')) {
    $('#sOpenRel').onclick = () => {
      const uSt = CTX.getUpdateStatus && CTX.getUpdateStatus();
      const url = (uSt && uSt.releaseUrl) || 'https://github.com/Nitoeus/Snipwave/releases';
      api('/api/open_url', { url }).catch(() => {});
    };
  }
  if ($('#sCacheClr')) {
    $('#sCacheClr').onclick = async () => {
      const r = await api('/api/cache', { action: 'clear' }).catch(() => null);
      if (r) { $('#sCacheSize').textContent = fmtSize(r.size); toast('Önbellek temizlendi'); }
    };
    api('/api/cache', {}).then(r => { const el = $('#sCacheSize'); if (el) el.textContent = fmtSize(r.size); }).catch(() => {});
  }
  if (appSec === 'gen' && CTX.renderWinShell) CTX.renderWinShell();
}

export function initSettings() {
  applyTheme(settings.theme);
  $('#btnSettings').onclick = () => openAppSettings();
  $('#amodal').addEventListener('pointerdown', e => { if (e.target.id === 'amodal') closeAppSettings(); });
}
