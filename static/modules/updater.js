import { $, api, esc, fmtSize, getJSON, LS, sleep, toast } from './core.js';
import { t } from './i18n.js';
import { CTX } from './state.js';

let lastStatus = null;
let updPollT = null;
let shownDockFor = null;

export function getUpdateStatus() {
  return lastStatus;
}

function syncHeaderButton(st) {
  const btn = $('#btnUpdate');
  if (!btn) return;
  if (st && st.hasUpdate && st.latestVersion) {
    btn.style.display = '';
    const lbl = $('#btnUpdateTxt');
    if (lbl) lbl.textContent = `${t('Yeni sürüm')} v${st.latestVersion}`;
  } else {
    btn.style.display = 'none';
  }
}

function showUpdateDockCard(st) {
  if (!st || !st.hasUpdate || !st.latestVersion) return;
  if (shownDockFor === st.latestVersion) return;
  if (LS.get('dismissedUpdate', null) === st.latestVersion) return;
  shownDockFor = st.latestVersion;

  const dock = CTX.getExpDockList ? CTX.getExpDockList() : $('#expDock');
  if (!dock) return;
  const card = document.createElement('div');
  card.className = 'expcard updcard';
  card.innerHTML = `
    <div class="etop">
      <span class="etitle">✨ ${esc(t('Yeni sürüm mevcut'))}</span>
      <span class="expbadge mono">v${esc(st.latestVersion)}</span>
      <button class="x del" data-close title="${esc(t('Kapat'))}" aria-label="${esc(t('Kapat'))}">${CTX.X_SVG || '✕'}</button>
    </div>
    <div class="esub">v${esc(st.currentVersion)} → v${esc(st.latestVersion)}${st.assetSize ? ' · ' + fmtSize(st.assetSize) : ''}</div>
    <div class="eacts">
      <button class="btn sm primary" data-upd>${t('Güncelle')}</button>
      <button class="btn sm" data-later>${t('Daha sonra')}</button>
    </div>`;
  dock.appendChild(card);
  if (CTX.peekExpDock) CTX.peekExpDock(5000);

  const dismiss = remember => {
    if (remember) LS.set('dismissedUpdate', st.latestVersion);
    card.remove();
    CTX.syncDockBar && CTX.syncDockBar();
  };
  card.querySelector('[data-close]').onclick = () => dismiss(false);
  card.querySelector('[data-later]').onclick = () => dismiss(true);
  card.querySelector('[data-upd]').onclick = () => {
    dismiss(false);
    openUpdateModal(st);
  };
}

export function openUpdateModal(initialStatus = null) {
  clearTimeout(updPollT);
  let cur = initialStatus || lastStatus || { state: 'idle', currentVersion: '1.0.0' };
  let applyingStarted = false;

  CTX.openModal('<div id="updModal"></div>');

  const render = st => {
    cur = st;
    lastStatus = st;
    syncHeaderButton(st);
    const box = $('#updModal');
    if (!box || !$('#modal').classList.contains('on')) return;

    const downloading = st.state === 'downloading';
    const applying = st.state === 'applying';
    const ready = st.state === 'ready';
    const err = st.state === 'error' && st.error;
    const notesHtml = st.notes
      ? `<div class="upd-notes">${esc(st.notes).replace(/\n/g, '<br>')}</div>`
      : '';

    let statusBlock = '';
    if (downloading) {
      const pct = Math.min(100, Math.max(0, st.percent || 0));
      const sz = st.total ? `${fmtSize(st.downloaded)} / ${fmtSize(st.total)}` : fmtSize(st.downloaded);
      statusBlock = `
        <div style="margin-top:12px">
          <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--dim)">
            <span>${t('Güncelleme indiriliyor…')}</span>
            <span class="mono">${pct.toFixed(0)}%${sz ? ' · ' + sz : ''}</span>
          </div>
          <div class="qbar" style="margin-top:6px;height:7px"><i style="width:${pct}%"></i></div>
        </div>`;
    } else if (applying) {
      statusBlock = `<div class="phint ok" style="margin-top:12px">${t('Güncelleme uygulanıyor, Snipwave yeniden başlatılıyor…')}</div>`;
    } else if (ready) {
      statusBlock = `<div class="phint ok" style="margin-top:12px">${t('Güncelleme indirildi ve uygulamaya hazır.')}</div>`;
    } else if (err) {
      statusBlock = `<div class="err" style="margin-top:12px">${esc(st.error)}</div>`;
    }

    const canDownload = st.hasUpdate && st.assetName && !downloading && !applying && !ready;
    box.innerHTML = `
      <h2>${t('Yeni sürüm mevcut')}</h2>
      <div class="upd-ver mono">v${esc(st.currentVersion || '1.0.0')} → <b>v${esc(st.latestVersion || '—')}</b>${st.assetSize ? ` <span>(${fmtSize(st.assetSize)})</span>` : ''}</div>
      ${notesHtml}
      ${statusBlock}
      <div class="actions" style="margin-top:16px">
        <button class="btn" id="updOpenRel">${t("GitHub'da gör")}</button>
        <div class="spacer"></div>
        <button class="btn" id="updClose" ${applying ? 'disabled' : ''}>${t('Kapat')}</button>
        ${canDownload ? `<button class="btn primary" id="updGo">${t('Güncelle')}</button>` : ''}
        ${ready ? `<button class="btn primary" id="updApply">${t(st.canSelfUpdate ? 'Kur ve yeniden başlat' : 'Klasöre kaydet')}</button>` : ''}
      </div>`;

    $('#updOpenRel').onclick = () => api('/api/open_url', { url: st.releaseUrl }).catch(() => {});
    $('#updClose').onclick = () => { clearTimeout(updPollT); CTX.closeModal(); };

    const doApply = async () => {
      if (applyingStarted) return;
      applyingStarted = true;
      try {
        const res = await api('/api/update/apply', {});
        if (res.restarting) {
          render({ ...cur, state: 'applying' });
        } else if (res.savedTo) {
          toast('Yeni sürüm kaydedildi: ' + res.savedTo.split(/[\\/]/).pop());
          api('/api/reveal', { path: res.savedTo }).catch(() => {});
          CTX.closeModal();
        }
      } catch (e) {
        applyingStarted = false;
        render({ ...cur, state: 'error', error: e.message });
      }
    };

    if ($('#updGo')) $('#updGo').onclick = async () => {
      try {
        const next = await api('/api/update/download', {});
        render(next);
        pollProgress();
      } catch (e) {
        render({ ...cur, state: 'error', error: e.message });
      }
    };
    if ($('#updApply')) $('#updApply').onclick = doApply;

    if (ready && st.canSelfUpdate && !applyingStarted) {
      setTimeout(doApply, 350);
    }
  };

  const pollProgress = async () => {
    if (!$('#modal').classList.contains('on')) return;
    try {
      const st = await getJSON('/api/update/status');
      render(st);
      if (st.state === 'downloading') {
        updPollT = setTimeout(pollProgress, 350);
      }
    } catch {}
  };

  render(cur);
  if (cur.state === 'downloading') pollProgress();
}

export async function manualCheckUpdate() {
  toast('Güncellemeler denetleniyor…');
  try {
    const st = await api('/api/update/check', {});
    lastStatus = st;
    syncHeaderButton(st);
    if (st.hasUpdate) {
      openUpdateModal(st);
    } else if (st.state === 'error' && st.error) {
      toast(st.error);
    } else {
      toast(`Snipwave güncel (v${st.currentVersion})`);
    }
    return st;
  } catch (e) {
    toast(e.message);
    return null;
  }
}

export async function initUpdater() {
  const btn = $('#btnUpdate');
  if (btn) btn.onclick = () => openUpdateModal(lastStatus);

  // Sunucunun arka planda yaptığı sessiz güncelleme kontrolünü bekle
  for (let i = 0; i < 12; i++) {
    await sleep(i === 0 ? 1500 : 1000);
    const st = await getJSON('/api/update/status').catch(() => null);
    if (!st) continue;
    lastStatus = st;
    syncHeaderButton(st);
    if (st.state !== 'idle' && st.state !== 'checking') {
      if (st.hasUpdate) showUpdateDockCard(st);
      break;
    }
  }
}
