import { $, api, clamp, esc, fmt, fmtSize, getJSON, toast, uid } from './core.js';
import { t } from './i18n.js';
import { CTX, S } from './state.js';
import { settings } from './settings.js';
import { curPreset, isAudioOut, outDims } from './presets.js';

// ---------------- Otomatik Sessizlik Tespiti ve Kesme
export async function openSilenceModal(target, isTrack) {
  let c = !isTrack ? (target || CTX.selClip()) : null;
  let a = isTrack ? (target || CTX.selA()) : null;
  if (!c && !a) {
    const at = CTX.clipAt(S.T);
    if (at) c = at.c;
  }
  const obj = a || c;
  if (!obj) return toast('Önce bir klip seçin');
  const m = S.media[obj.id];
  if (!m || !m.hasAudio) return toast('Bu dosyada ses yok');

  let segs = [];
  CTX.openModal(`
    <h2>Sessizlikleri tespit et</h2>
    <p style="margin-top:4px">${esc(m.name)}</p>
    <div class="v2grid2">
      <div class="field"><label>Eşik (dB)</label><input class="inp mono" id="silDb" type="number" min="-70" max="-10" value="-35"></div>
      <div class="field"><label>En az süre (sn)</label><input class="inp mono" id="silMin" type="number" min="0.2" max="10" step="0.1" value="0.6"></div>
    </div>
    <div id="silResult" class="v2list"><div class="phint">Analiz için "Tara"ya bas.</div></div>
    <div class="actions">
      <button class="btn" onclick="closeModal()">Kapat</button>
      <button class="btn" id="silScan">Tara</button>
      <button class="btn primary" id="silCut" disabled>Sessizlikleri kes</button>
    </div>`);

  const scan = async () => {
    $('#silResult').innerHTML = '<div class="phint">Ses analiz ediliyor…</div>';
    $('#silCut').disabled = true;
    try {
      const r = await api('/api/silence', {
        id: m.id,
        noiseDb: +$('#silDb').value || -35,
        minDur: +$('#silMin').value || 0.6,
        track: a ? (a.track || 0) : 0,
      });
      const inRange = (r.segments || []).filter(s => s.end > obj.in + 0.05 && s.start < obj.out - 0.05)
        .map(s => ({ start: Math.max(obj.in, s.start), end: Math.min(obj.out, s.end) }))
        .filter(s => s.end - s.start > 0.05);
      segs = inRange;
      if (!segs.length) {
        $('#silResult').innerHTML = '<div class="phint">Seçili aralıkta sessizlik bulunamadı.</div>';
        return;
      }
      const sumDur = segs.reduce((acc, s) => acc + (s.end - s.start), 0);
      $('#silResult').innerHTML = `<div class="phint ok">${segs.length} sessiz aralık bulundu (toplam ${sumDur.toFixed(2)} sn)</div>` +
        segs.slice(0, 20).map(s => `<div class="v2row"><span class="mono grow">${fmt(s.start)} → ${fmt(s.end)}</span><span class="mono" style="color:var(--dim)">${(s.end - s.start).toFixed(2)}s</span></div>`).join('');
      $('#silCut').disabled = false;
    } catch (e) {
      $('#silResult').innerHTML = `<div class="err">${esc(e.message)}</div>`;
    }
  };

  $('#silScan').onclick = scan;
  $('#silCut').onclick = () => {
    if (!segs.length) return;
    const keep = [];
    let cur = obj.in;
    for (const s of segs) {
      if (s.start - cur > 0.08) keep.push([cur, s.start]);
      cur = Math.max(cur, s.end);
    }
    if (obj.out - cur > 0.08) keep.push([cur, obj.out]);
    if (!keep.length) return toast('Tüm klip sessiz — kesilemedi');

    CTX.pushUndo();
    if (c) {
      const idx = S.clips.indexOf(c);
      const linked = S.aclips.filter(x => x.link === c.uid);
      const newClips = keep.map(([a0, a1], k) => {
        const clone = JSON.parse(JSON.stringify(c));
        clone.uid = k === 0 ? c.uid : uid();
        clone.in = a0; clone.out = a1;
        if (k > 0) clone.trans = { type: 'none', dur: 0.5 };
        for (const la of linked) {
          const na = JSON.parse(JSON.stringify(la));
          na.uid = uid(); na.link = clone.uid;
          na.in = a0; na.out = a1; na.lin = a0; na.lout = a1;
          S.aclips.push(na);
        }
        return clone;
      });
      S.aclips = S.aclips.filter(x => !linked.includes(x));
      S.clips.splice(idx, 1, ...newClips);
      S.sel = newClips[0].uid;
    } else if (a) {
      const idx = S.aclips.indexOf(a);
      let tPos = a.start;
      const newAud = keep.map(([a0, a1], k) => {
        const clone = JSON.parse(JSON.stringify(a));
        clone.uid = k === 0 ? a.uid : uid();
        clone.in = a0; clone.out = a1; clone.link = null;
        clone.start = tPos;
        tPos += (a1 - a0) / clone.speed;
        return clone;
      });
      S.aclips.splice(idx, 1, ...newAud);
      S.sel = newAud[0].uid;
    }
    CTX.closeModal(); CTX.changed(); CTX.seekT(S.T);
    toast(`${segs.length} sessizlik kesildi`);
  };
  scan();
}

// ---------------- Kare Yakalama (Screenshot PNG)
export function showSnapshotCard(res, thumbDataUrl) {
  let dock = CTX.getExpDockList ? CTX.getExpDockList() : $('#expDock');
  if (!dock) {
    dock = document.createElement('div');
    dock.id = 'expDock';
    document.body.appendChild(dock);
  }
  const outPath = String(res.out || '');
  const fileName = outPath.split(/[\\/]/).pop() || 'kare.png';
  const card = document.createElement('div');
  card.className = 'expcard snapcard done';
  card.innerHTML = `
    <div class="etop">
      <span class="etitle" title="${esc(fileName)}">📸 ${esc(t('Kare yakalandı'))}</span>
      ${res.size ? `<span class="mono" style="font-size:11px;font-weight:700;color:var(--ok)">${fmtSize(res.size)}</span>` : ''}
      <button class="x del" data-close title="${t('Kapat')}" aria-label="${t('Kapat')}">${CTX.X_SVG || '✕'}</button>
    </div>
    <div class="snapbody">
      ${thumbDataUrl
        ? `<img class="snapthumb" src="${thumbDataUrl}" alt="">`
        : `<div class="snapthumb snapico">${CTX.SV('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/>')}</div>`}
      <div class="snapmeta">
        <b title="${esc(fileName)}">${esc(fileName)}</b>
        <div class="esub" title="${esc(outPath)}">${esc(t('Şuraya kaydedildi'))}: ${esc(outPath)}</div>
        ${settings.autoCopy ? `<div class="snapcp">✓ ${esc(t('Panoya kopyalandı — Ctrl+V ile yapıştır'))}</div>` : ''}
      </div>
    </div>
    <div class="eacts">
      <button class="btn sm primary" data-open>${t('Dosyayı aç')}</button>
      <button class="btn sm" data-rev>${t('Klasörde göster')}</button>
      <button class="btn sm" data-copy>${t('Kopyala')}</button>
      <button class="btn sm fdel" data-fdel title="${t('Dosyayı sil')}" aria-label="${t('Dosyayı sil')}">${CTX.TRASH_SVG || '🗑'}</button>
    </div>`;
  dock.appendChild(card);
  if (CTX.peekExpDock) CTX.peekExpDock(3000);

  card.querySelector('[data-close]').onclick = () => { card.remove(); CTX.syncDockBar && CTX.syncDockBar(); };
  card.querySelector('[data-fdel]').onclick = () => CTX.trashOutFile && CTX.trashOutFile(outPath, () => { card.remove(); CTX.syncDockBar && CTX.syncDockBar(); });
  card.querySelector('[data-open]').onclick = () => api('/api/openfile', { path: outPath }).catch(() => {});
  card.querySelector('[data-rev]').onclick = () => api('/api/reveal', { path: outPath }).catch(() => {});
  card.querySelector('[data-copy]').onclick = () => {
    api('/api/copyfile', { path: outPath })
      .then(() => toast('Panoya kopyalandı — Ctrl+V ile yapıştır'))
      .catch(() => toast('Kopyalanamadı'));
  };
}

export async function takeSnapshot() {
  const at = CTX.clipAt(S.T);
  if (!at) return toast("Önce timeline'a bir video ekleyin");
  const c = at.c, m = S.media[c.id];
  if (!m || m.isAudio) return;
  const srcT = clamp(c.in + at.local * c.speed, c.in, c.out);
  let thumbUrl = '';
  try {
    const v = CTX.getActiveVideo ? CTX.getActiveVideo() : null;
    if (v && v.readyState >= 2 && v.videoWidth > 0) {
      const cv = document.createElement('canvas');
      cv.width = 72; cv.height = 42;
      cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
      thumbUrl = cv.toDataURL('image/jpeg', 0.82);
    }
  } catch {}
  try {
    const r = await api('/api/snapshot', {
      id: m.id, t: srcT, fx: c.fx || null, outDir: settings.outDir, ask: !!settings.ask,
    });
    if (r.cancelled) return;
    if (settings.autoCopy) api('/api/copyfile', { path: r.out }).catch(() => {});
    showSnapshotCard(r, thumbUrl);
  } catch (e) {
    CTX.alertModal('Hata', e.message);
  }
}

// ---------------- İşaretçiler (Markers) ve Toplu Kuyruk
export function addMarker() {
  if (!S.clips.length && !S.aclips.length) return;
  CTX.pushUndo();
  S.markers ??= [];
  S.markers.push({ id: uid(), t: Math.round(S.T * 1000) / 1000, label: 'M' + (S.markers.length + 1) });
  S.markers.sort((a, b) => a.t - b.t);
  CTX.changed();
  toast('İşaretçi eklendi (' + fmt(S.T) + ')');
}

export function afterDrawRuler(c, sl, W, H) {
  for (const mk of (S.markers || [])) {
    const x = CTX.tx(mk.t) - sl;
    if (x < -10 || x > W + 10) continue;
    c.fillStyle = '#facc15';
    c.strokeStyle = '#fef08a';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, 2); c.lineTo(x + 10, 6.5); c.lineTo(x, 12); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = '#facc15aa'; c.beginPath(); c.moveTo(x + .5, 12); c.lineTo(x + .5, H); c.stroke();
  }
}

function buildBodyForRange(t0, t1, suffix) {
  const p = curPreset();
  const st = CTX.starts();
  const subClips = [];
  S.clips.forEach((c, i) => {
    const c0 = st[i], c1 = c0 + CTX.cdur(c);
    const ov0 = Math.max(t0, c0), ov1 = Math.min(t1, c1);
    if (ov1 - ov0 > 0.05) {
      const clone = JSON.parse(JSON.stringify(c));
      clone.in = c.in + (ov0 - c0) * c.speed;
      clone.out = c.in + (ov1 - c0) * c.speed;
      if (!subClips.length) clone.trans = { type: 'none', dur: 0.5 };
      subClips.push(clone);
    }
  });
  if (!subClips.length) return null;
  const subA = S.aclips.map(a => {
    const ov0 = Math.max(t0, a.start), ov1 = Math.min(t1, CTX.aend(a));
    if (ov1 - ov0 <= 0.05) return null;
    const clone = JSON.parse(JSON.stringify(a));
    clone.in = a.in + (ov0 - a.start) * a.speed;
    clone.out = a.in + (ov1 - a.start) * a.speed;
    clone.start = ov0 - t0;
    return clone;
  }).filter(Boolean);
  const first = (S.media[subClips[0].id]?.name || 'klip').replace(/\.[^.]+$/, '');
  const segDur = Math.max(0.05, t1 - t0);
  const subOverlays = (S.overlays || []).map(ov => {
    const clone = JSON.parse(JSON.stringify(ov));
    if (clone.start != null && clone.end != null && clone.end > clone.start) {
      const s0 = Math.max(t0, clone.start), s1 = Math.min(t1, clone.end);
      if (s1 - s0 <= 0.02) return null;
      clone.start = +(s0 - t0).toFixed(3);
      clone.end = +(Math.min(segDur, s1 - t0)).toFixed(3);
    }
    return clone;
  }).filter(Boolean);
  const [W, H] = outDims(p);
  return {
    clips: subClips, aclips: subA, W, H, fps: CTX.baseFps(),
    name: `${first}${suffix}.${p.container}`,
    presetName: p.name, outDir: settings.outDir,
    audioOnly: isAudioOut(p),
    opts: {
      codec: p.codec, container: p.container, fps: +p.fps || 0, fpsMode: p.fpsMode,
      quality: p.quality, targetMB: p.sizeMode === 't' ? +p.targetMB : 0,
      speed: p.speed, encoder: settings.encoder, audio: !!p.audio, abr: +p.abr,
      bg: S.bg, normalize: !!p.normalize,
      overlays: subOverlays,
      subtitle: S.subtitle && S.subtitle.path ? { path: S.subtitle.path, fontSize: S.subtitle.fontSize } : null,
    },
  };
}

let qPollT = null;
export async function refreshQueueBadge() {
  try {
    const r = await getJSON('/api/queue');
    const active = (r.items || []).filter(x => x.state === 'queued' || x.state === 'running').length;
    const el = $('#qCount');
    if (el) { el.style.display = active ? '' : 'none'; el.textContent = String(active); }
    return r.items || [];
  } catch { return []; }
}

export async function openQueueModal() {
  CTX.openModal('<div id="qModal"></div>');
  const render = async () => {
    const box = $('#qModal');
    if (!box || !$('#modal').classList.contains('on')) return;
    const items = await refreshQueueBadge();
    const mkCount = (S.markers || []).length;
    box.innerHTML = `
      <h2>Kuyruk (${items.length})</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn primary sm" id="qAddCur" ${!S.clips.length ? 'disabled' : ''}>Kuyruğa ekle</button>
        <button class="btn sm" id="qAddMk" ${!S.clips.length || !mkCount ? 'disabled' : ''}>İşaretçilere göre toplu ekle (${mkCount ? mkCount + 1 : 0})</button>
        <button class="btn sm" id="qClear">Temizle</button>
        <button class="btn sm danger" id="qCancelAll">Tümünü iptal et</button>
      </div>
      <div class="v2list">${items.map(it => `
        <div class="v2row" style="flex-direction:column;align-items:stretch;gap:4px">
          <div style="display:flex;align-items:center;gap:8px">
            <span class="grow"><b>${esc(it.name)}</b> <small style="color:var(--dim)">${esc(it.presetName || '')}</small></span>
            <span class="stbadge ${it.state}">${it.state === 'running' ? Math.floor(it.percent || 0) + '%' : t({ queued: 'Bekliyor', done: 'Tamamlandı', error: 'Hata', cancelled: 'İptal edildi' }[it.state] || it.state)}</span>
            ${it.state === 'done' && it.out ? `<button class="btn sm" data-qrev="${esc(it.out)}">Aç</button>` : ''}
          </div>
          ${it.state === 'running' ? `<div class="qbar"><i style="width:${it.percent || 0}%"></i></div>` : ''}
          ${it.error ? `<small style="color:var(--bad)">${esc(it.error)}</small>` : ''}
        </div>`).join('') || '<div class="phint">Kuyruk boş. Mevcut kurguyu veya işaretçiler arası bölümleri ekleyebilirsin.</div>'}
      </div>
      <div class="actions"><button class="btn" onclick="closeModal()">Kapat</button></div>`;

    box.querySelectorAll('[data-qrev]').forEach(b => b.onclick = () => api('/api/reveal', { path: b.dataset.qrev }));
    if ($('#qAddCur')) $('#qAddCur').onclick = async () => {
      const body = buildBodyForRange(0, CTX.projDur(), '_q' + (items.length + 1));
      if (!body) return;
      try { await api('/api/queue/add', { items: [body] }); render(); } catch (e) { toast(e.message); }
    };
    if ($('#qAddMk')) $('#qAddMk').onclick = async () => {
      const dur = CTX.projDur();
      const pts = [0, ...S.markers.map(m => m.t).filter(x => x > 0.05 && x < dur - 0.05), dur];
      const batch = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const b = buildBodyForRange(pts[i], pts[i + 1], `_bolum${i + 1}`);
        if (b) batch.push(b);
      }
      if (!batch.length) return;
      try { await api('/api/queue/add', { items: batch }); toast(`${batch.length} bölüm kuyruğa eklendi`); render(); } catch (e) { toast(e.message); }
    };
    $('#qClear').onclick = async () => { await api('/api/queue/clear', {}); render(); };
    $('#qCancelAll').onclick = async () => { await api('/api/queue/cancel', { id: 'all' }); render(); };
    if (items.some(x => x.state === 'queued' || x.state === 'running')) {
      clearTimeout(qPollT);
      qPollT = setTimeout(render, 700);
    }
  };
  render();
}

export function initQueueTools() {
  if ($('#tSilence')) $('#tSilence').onclick = () => openSilenceModal(null, false);
  if ($('#bSnap')) $('#bSnap').onclick = takeSnapshot;
  if ($('#tMarker')) $('#tMarker').onclick = addMarker;
  if ($('#btnQueue')) $('#btnQueue').onclick = openQueueModal;
  if ($('#tlRuler')) {
    $('#tlRuler').addEventListener('contextmenu', e => {
      const x = e.clientX - $('#tlRuler').getBoundingClientRect().left + CTX.wrap.scrollLeft;
      const tClick = CTX.xt(x);
      const tol = 10 / Math.max(1, S.pps);
      const hit = (S.markers || []).find(mk => Math.abs(mk.t - tClick) <= tol);
      if (hit) {
        e.preventDefault();
        CTX.pushUndo();
        S.markers = S.markers.filter(m => m.id !== hit.id);
        CTX.changed();
        toast('İşaretçi silindi');
      }
    });
  }
}
