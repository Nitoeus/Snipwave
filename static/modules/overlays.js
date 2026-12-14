import { $, api, clamp, esc, LS, toast, uid } from './core.js';
import { t } from './i18n.js';
import { bumpOvRev, CTX, RT, S } from './state.js';

const TRANS_OPTS = [
  ['none', 'Yok'], ['fade', 'Yumuşak (Fade)'], ['fadeblack', 'Siyaha geç'],
  ['slideleft', 'Kaydır ←'], ['slideright', 'Kaydır →'],
  ['wipeleft', 'Sil ←'], ['dissolve', 'Çözül'], ['circleopen', 'Daire aç'],
];

const LOOK_PRESETS = [
  { key: 'natural', label: 'Doğal', brightness: 0, contrast: 1, saturation: 1, sharpen: 0 },
  { key: 'vivid', label: 'Canlı', brightness: 0.04, contrast: 1.12, saturation: 1.3, sharpen: 0.3 },
  { key: 'cine', label: 'Sinematik', brightness: -0.04, contrast: 1.18, saturation: 0.85, sharpen: 0.2 },
  { key: 'bw', label: 'Siyah-Beyaz', brightness: 0, contrast: 1.15, saturation: 0, sharpen: 0.2 },
  { key: 'warm', label: 'Sıcak', brightness: 0.05, contrast: 1.06, saturation: 1.2, sharpen: 0 },
];

export function defFx() {
  return { brightness: 0, contrast: 1, saturation: 1, sharpen: 0, rotate: 0, flipH: false, flipV: false };
}
export function ensureFx(c) { c.fx ??= defFx(); return c.fx; }
export function ensureTrans(c) { c.trans ??= { type: 'none', dur: 0.5 }; return c.trans; }

export function parseSrtTime(s) {
  const m = String(s || '').trim().match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/);
  if (!m) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) + (+m[4].padEnd(3, '0')) / 1000;
}

export function parseSrt(raw) {
  const blocks = String(raw || '').replace(/\r/g, '').split(/\n\n+/);
  const cues = [];
  for (const b of blocks) {
    const lines = b.split('\n').map(x => x.trim()).filter(Boolean);
    const tl = lines.find(l => l.includes('-->'));
    if (!tl) continue;
    const [a, e] = tl.split('-->');
    const ti = lines.indexOf(tl);
    const text = lines.slice(ti + 1).join('\n').replace(/<[^>]+>/g, '');
    if (text) cues.push({ start: parseSrtTime(a), end: parseSrtTime(e), text });
  }
  return cues;
}

export function refreshOverlaysBadge() {
  const el = $('#ovCount');
  if (!el) return;
  const n = (S.overlays || []).length + (S.subtitle && S.subtitle.path ? 1 : 0);
  el.style.display = n ? '' : 'none';
  el.textContent = String(n);
}

// ---------------- canlı görsel efekt (FFmpeg eq + unsharp uyumlu SVG filtre) + katman önizleme
let lastSvgFxKey = '';
let lastOvSig = '';

function syncSvgVideoFilter(br, ct, sat, sh) {
  const key = `${br.toFixed(3)}|${ct.toFixed(3)}|${sat.toFixed(3)}|${sh.toFixed(2)}`;
  if (key === lastSvgFxKey) return;
  lastSvgFxKey = key;
  const intercept = (0.5 * (1 - ct) + br).toFixed(4);
  const slope = ct.toFixed(4);
  for (const id of ['swFxR', 'swFxG', 'swFxB']) {
    const fn = $('#' + id);
    if (fn) {
      fn.setAttribute('slope', slope);
      fn.setAttribute('intercept', intercept);
    }
  }
  const satEl = $('#swFxSat');
  if (satEl) satEl.setAttribute('values', sat.toFixed(3));
  const sharpEl = $('#swFxSharp');
  if (sharpEl) {
    if (sh > 0.01) {
      const k = +(sh * 0.45).toFixed(3);
      const center = +(1 + 4 * k).toFixed(3);
      sharpEl.setAttribute('kernelMatrix', `0 ${-k} 0 ${-k} ${center} ${-k} 0 ${-k} 0`);
    } else {
      sharpEl.setAttribute('kernelMatrix', '0 0 0 0 1 0 0 0 0');
    }
  }
}

export function applyClipVisuals(v, c, local, idx) {
  const vids = CTX.vids || [];
  const frame = CTX.frame;
  vids.forEach(el => {
    if (el !== v) {
      el.style.filter = '';
      el.style.transform = '';
      el.style.opacity = '';
    }
  });
  if (v && c) {
    const fx = c.fx || {};
    const br = fx.brightness || 0;
    const ct = fx.contrast ?? 1;
    const sat = fx.saturation ?? 1;
    const sh = fx.sharpen || 0;
    const hasColorOrSharp = Math.abs(br) > 1e-3 || Math.abs(ct - 1) > 1e-3 || Math.abs(sat - 1) > 1e-3 || sh > 0.01;
    if (hasColorOrSharp) {
      syncSvgVideoFilter(br, ct, sat, sh);
      if (v.style.filter !== 'url(#swVideoFx)') v.style.filter = 'url(#swVideoFx)';
    } else if (v.style.filter) {
      v.style.filter = '';
    }

    const rot = fx.rotate || 0;
    let rotFit = 1;
    if (Math.abs(rot) % 180 === 90 && frame && frame.clientWidth && frame.clientHeight) {
      const m = S.media && S.media[c.id];
      if (m && m.width && m.height) {
        const VW = frame.clientWidth, VH = frame.clientHeight;
        const s0 = Math.min(VW / m.width, VH / m.height);
        const sRot = Math.min(VW / m.height, VH / m.width);
        if (s0 > 0) rotFit = sRot / s0;
      }
    }
    const sx = (fx.flipH ? -1 : 1) * rotFit, sy = (fx.flipV ? -1 : 1) * rotFit;
    const tStr = (rot || Math.abs(rotFit - 1) > 1e-4 || fx.flipH || fx.flipV)
      ? `rotate(${rot}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})` : '';
    if (v.style.transform !== tStr) v.style.transform = tStr;

    let op = 1;
    if (idx > 0 && c.trans && c.trans.type && c.trans.type !== 'none' && CTX.transOverlap) {
      const td = CTX.transOverlap(idx);
      if (td > 0 && local < td) op = clamp(local / td, 0.05, 1);
    }
    const opStr = op >= 0.999 ? '' : op.toFixed(2);
    if (v.style.opacity !== opStr) v.style.opacity = opStr;
  }

  const ovLayer = $('#ovLayer');
  if (!ovLayer) return;
  const T = S.T || 0;
  const ovs = S.overlays || [];
  let activeMask = '';
  const activeOv = [];
  for (let i = 0; i < ovs.length; i++) {
    const ov = ovs[i];
    const on = (ov.start != null && ov.end != null && ov.end > ov.start) ? (T >= ov.start && T <= ov.end) : true;
    if (on) {
      activeOv.push(ov);
      activeMask += (activeMask ? ',' : '') + i;
    }
  }
  let subIdx = -1;
  let subTxt = '';
  if (S.subtitle && S.subtitle.cues) {
    const cues = S.subtitle.cues;
    for (let i = 0; i < cues.length; i++) {
      const q = cues[i];
      if (T >= q.start && T <= q.end) { subIdx = i; subTxt = q.text; break; }
    }
  }
  const FW = ovLayer.clientWidth || 640, FH = ovLayer.clientHeight || 360;
  const [CW] = CTX.canvasDims ? CTX.canvasDims() : [1920];
  // JSON.stringify olmadan hafif revizyon + indeks imzası
  const ovSig = `${RT.ovRev}|${activeMask}|${subIdx}|${FW}x${FH}|${CW}`;
  if (ovSig === lastOvSig) return;
  lastOvSig = ovSig;

  ovLayer.innerHTML = '';
  const scaleRatio = FW / Math.max(1, CW);
  for (const ov of activeOv) {
    if (ov.kind === 'text' && (ov.text || '').trim()) {
      const d = document.createElement('div');
      d.className = 'ovtxt' + (ov.bg !== false ? ' bg' : '');
      d.textContent = ov.text;
      d.style.left = ((ov.x ?? 0.5) * 100) + '%';
      d.style.top = ((ov.y ?? 0.85) * 100) + '%';
      d.style.color = ov.color || '#ffffff';
      d.style.fontSize = Math.max(10, Math.round((ov.size || 42) * scaleRatio)) + 'px';
      ovLayer.appendChild(d);
    } else if (ov.kind === 'image' && ov.url) {
      const im = document.createElement('img');
      im.className = 'ovimg';
      im.src = ov.url;
      im.style.left = ((ov.x ?? 0.9) * 100) + '%';
      im.style.top = ((ov.y ?? 0.1) * 100) + '%';
      im.style.width = ((ov.scale ?? 0.18) * 100) + '%';
      im.style.opacity = String(ov.opacity ?? 0.85);
      ovLayer.appendChild(im);
    }
  }
  if (subTxt) {
    const s = document.createElement('div');
    s.className = 'ovsub';
    if (S.subtitle && S.subtitle.fontSize) {
      s.style.fontSize = Math.max(11, Math.round(S.subtitle.fontSize * (FH / 288) * 0.72)) + 'px';
    }
    s.textContent = subTxt;
    ovLayer.appendChild(s);
  }
}

// ---------------- Renk & Döndürme (Inspector)
export function renderClipColorCard(ibody, c, inAcc = false) {
  if (!ibody) return;
  const fx = ensureFx(c);
  const activeLook = LOOK_PRESETS.find(p =>
    Math.abs((fx.brightness || 0) - p.brightness) < 0.015 &&
    Math.abs((fx.contrast ?? 1) - p.contrast) < 0.02 &&
    Math.abs((fx.saturation ?? 1) - p.saturation) < 0.02 &&
    Math.abs((fx.sharpen || 0) - p.sharpen) < 0.05
  )?.key || '';
  const wrap = document.createElement('div');
  wrap.className = 'pcard';
  wrap.innerHTML = `
    ${inAcc
      ? `<div class="iacc-subbar"><span>${t('Hızlı görünümler')}</span><button class="btn sm" id="fxReset" style="height:22px;padding:0 8px">${t('Sıfırla')}</button></div>`
      : `<div class="ptitle">${CTX.SV('<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 8l6-3M12 13l7-3"/>')}<span>Renk ve döndürme</span>
          <button class="btn sm" id="fxReset" style="margin-left:auto;height:22px;padding:0 8px">Sıfırla</button></div>
        <div class="rtop" style="margin-top:2px"><span>Hızlı görünümler</span></div>`}
    <div class="lookgrid">${LOOK_PRESETS.map(p => `<button type="button" data-look="${p.key}" class="${activeLook === p.key ? 'on' : ''}">${t(p.label)}</button>`).join('')}</div>
    ${CTX.rangeRow('fxBr', 'Parlaklık', -50, 50, 1, Math.round((fx.brightness || 0) * 100), Math.round((fx.brightness || 0) * 100))}
    ${CTX.rangeRow('fxCt', 'Kontrast', 50, 200, 5, Math.round((fx.contrast ?? 1) * 100), Math.round((fx.contrast ?? 1) * 100) + '%')}
    ${CTX.rangeRow('fxSat', 'Doygunluk', 0, 200, 5, Math.round((fx.saturation ?? 1) * 100), Math.round((fx.saturation ?? 1) * 100) + '%')}
    ${CTX.rangeRow('fxSh', 'Keskinlik', 0, 20, 1, Math.round((fx.sharpen || 0) * 10), (fx.sharpen || 0).toFixed(1))}
    <div class="tgrid">
      <button id="fxRot" class="${fx.rotate ? 'on' : ''}">↻ 90° (${fx.rotate || 0}°)</button>
      <button id="fxFH" class="${fx.flipH ? 'on' : ''}">⇄ Yatay çevir</button>
      <button id="fxFV" class="${fx.flipV ? 'on' : ''}">⇅ Dikey çevir</button>
    </div>`;
  ibody.appendChild(wrap);
  wrap.querySelectorAll('[data-look]').forEach(btn => btn.onclick = () => {
    const pr = LOOK_PRESETS.find(x => x.key === btn.dataset.look);
    if (!pr) return;
    CTX.pushUndo();
    fx.brightness = pr.brightness; fx.contrast = pr.contrast; fx.saturation = pr.saturation; fx.sharpen = pr.sharpen;
    CTX.changed();
    CTX.placeVideo();
  });
  CTX.bindRange('fxBr', v => { fx.brightness = v / 100; CTX.placeVideo(); }, v => String(v));
  CTX.bindRange('fxCt', v => { fx.contrast = v / 100; CTX.placeVideo(); }, v => v + '%');
  CTX.bindRange('fxSat', v => { fx.saturation = v / 100; CTX.placeVideo(); }, v => v + '%');
  CTX.bindRange('fxSh', v => { fx.sharpen = v / 10; CTX.placeVideo(); }, v => (v / 10).toFixed(1));
  $('#fxRot').onclick = () => { CTX.pushUndo(); fx.rotate = ((fx.rotate || 0) + 90) % 360; CTX.changed(); };
  $('#fxFH').onclick = () => { CTX.pushUndo(); fx.flipH = !fx.flipH; CTX.changed(); };
  $('#fxFV').onclick = () => { CTX.pushUndo(); fx.flipV = !fx.flipV; CTX.changed(); };
  $('#fxReset').onclick = () => { CTX.pushUndo(); c.fx = defFx(); CTX.changed(); };
}

// ---------------- Geçiş efektleri (Timeline + Inspector)
export function renderClipTransCard(ibody, c, idx, inAcc = false) {
  if (!ibody || idx <= 0) return;
  const tr = ensureTrans(c);
  const wrap = document.createElement('div');
  wrap.className = 'pcard';
  wrap.innerHTML = `
    ${inAcc ? '' : `<div class="ptitle">${CTX.SV('<path d="M5 12h14M12 5l7 7-7 7"/>')}<span>Geçiş efekti (önceki klipten)</span></div>`}
    <div class="rrow"><div class="rtop"><span>${inAcc ? t('Geçiş efekti (önceki klipten)') : t('Tür')}</span></div>
      <select id="trType" style="width:100%">${TRANS_OPTS.map(([v, l]) => `<option value="${v}" ${tr.type === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select></div>
    ${CTX.rangeRow('trDur', 'Geçiş süresi', 2, 20, 1, Math.round((tr.dur || 0.5) * 10), (tr.dur || 0.5).toFixed(1) + ' sn')}`;
  ibody.appendChild(wrap);
  $('#trType').onchange = e => { CTX.pushUndo(); tr.type = e.target.value; CTX.changed(); };
  CTX.bindRange('trDur', v => { tr.dur = v / 10; }, v => (v / 10).toFixed(1) + ' sn');
}

export function afterRenderClips(st) {
  if (!S.clips || S.clips.length < 2) return;
  for (let i = 1; i < S.clips.length; i++) {
    const c = S.clips[i], tr = c.trans || { type: 'none', dur: 0.5 };
    const x = CTX.tx(st[i]);
    const b = document.createElement('button');
    b.className = 'trpill' + (tr.type && tr.type !== 'none' ? ' on' : '');
    b.style.left = x + 'px';
    b.title = t('Geçiş efekti (önceki klipten)');
    b.textContent = tr.type && tr.type !== 'none' ? `⇄ ${tr.dur}s` : '+';
    b.onclick = e => {
      e.stopPropagation();
      S.sel = c.uid; S.selPart = 'v';
      const acc = LS.get('inspAcc', {}); acc.trans = true; LS.set('inspAcc', acc);
      if (CTX.inspAcc) CTX.inspAcc.trans = true;
      CTX.renderClips(); CTX.renderInsp();
      setTimeout(() => $('#trType')?.focus(), 20);
    };
    CTX.clipLayer.appendChild(b);
  }
}

// ---------------- Ses Temizleme, Noise Gate, Auto-Duck
export function renderAudioFxCard(ibody, target, isTrack, inAcc = false) {
  if (!ibody) return;
  const gateDb = target.gateDb ?? -38;
  const wrap = document.createElement('div');
  wrap.className = 'pcard';
  wrap.innerHTML = `
    ${inAcc ? `<div class="iacc-subbar"><span>${t('Ses temizleme ve efektler')}</span></div>` : `<div class="ptitle">${CTX.ICO.mic}<span>Ses temizleme ve efektler</span></div>`}
    <label class="srow" style="padding:6px 0"><span><b>Gürültü kapısı (Noise Gate)</b><small>Konuşulmadığında klavye/fan sesini keser</small></span><span class="switch mini"><input type="checkbox" id="fxGate" ${target.gate ? 'checked' : ''}><i></i></span></label>
    <div id="fxGateBox" style="display:${target.gate ? 'block' : 'none'};margin:2px 0 8px">
      ${CTX.rangeRow('fxGateDb', 'Kapı eşiği', -60, -15, 1, Math.round(gateDb), Math.round(gateDb) + ' dB')}
      <div class="presets" id="fxGatePresets">${[[-48, 'Hafif'], [-38, 'Orta'], [-28, 'Güçlü']].map(([db, lb]) => `<button type="button" data-gdb="${db}" class="${Math.abs(gateDb - db) <= 2 ? 'on' : ''}">${t(lb)} (${db} dB)</button>`).join('')}</div>
    </div>
    <label class="srow" style="padding:6px 0"><span><b>Gürültü azalt (FFmpeg)</b></span><span class="switch mini"><input type="checkbox" id="fxDenoise" ${target.denoise ? 'checked' : ''}><i></i></span></label>
    <label class="srow" style="padding:6px 0"><span><b>Ses kompresörü</b></span><span class="switch mini"><input type="checkbox" id="fxComp" ${target.compress ? 'checked' : ''}><i></i></span></label>
    ${isTrack ? `<label class="srow" style="padding:6px 0"><span><b>Otomatik kısma (Auto-Duck)</b><small>Konuşurken video sesini kısar</small></span><span class="switch mini"><input type="checkbox" id="fxDuck" ${target.duck ? 'checked' : ''}><i></i></span></label>` : ''}
    <button class="btn sm" id="fxSilenceBtn" style="width:100%;justify-content:center;margin-top:6px">Sessizlikleri tespit et</button>`;
  ibody.appendChild(wrap);
  $('#fxGate').onchange = e => {
    CTX.pushUndo();
    target.gate = e.target.checked;
    if (target.gateDb == null) target.gateDb = -38;
    CTX.changed();
  };
  if ($('#fxGateDb')) {
    CTX.bindRange('fxGateDb', v => { target.gateDb = v; }, v => v + ' dB');
  }
  wrap.querySelectorAll('[data-gdb]').forEach(b => b.onclick = () => {
    CTX.pushUndo();
    target.gate = true;
    target.gateDb = +b.dataset.gdb;
    CTX.changed();
  });
  $('#fxDenoise').onchange = e => { CTX.pushUndo(); target.denoise = e.target.checked; CTX.changed(); };
  $('#fxComp').onchange = e => { CTX.pushUndo(); target.compress = e.target.checked; CTX.changed(); };
  if ($('#fxDuck')) $('#fxDuck').onchange = e => { CTX.pushUndo(); target.duck = e.target.checked; CTX.changed(); };
  $('#fxSilenceBtn').onclick = () => CTX.openSilenceModal && CTX.openSilenceModal(target, isTrack);
}

// ---------------- Katmanlar (Metin, Filigran PNG, .srt/.ass Altyazı)
let ovTab = 'text';

export function openOverlaysModal() {
  CTX.openModal('<div id="ovModal"></div>');
  renderOverlaysModal();
}

function renderOverlaysModal() {
  const box = $('#ovModal');
  if (!box) return;
  let body = '';
  const textOvs = (S.overlays || []).filter(o => o.kind === 'text');
  const imgOvs = (S.overlays || []).filter(o => o.kind === 'image');

  if (ovTab === 'text') {
    body = `
      <div class="v2grid2" style="margin-top:10px">
        <div class="field" style="grid-column:1/3"><label>Metin</label><input class="inp" id="ovTxtIn" placeholder="Başlık veya açıklama metni…"></div>
        <div class="field"><label>Yazı boyutu</label><input class="inp mono" id="ovSzIn" type="number" min="14" max="160" value="44"></div>
        <div class="field"><label>Renk</label><input class="inp" id="ovColIn" type="color" value="#ffffff" style="height:34px;padding:2px"></div>
        <div class="field"><label>Yatay konum (%)</label><input class="inp mono" id="ovXIn" type="number" min="0" max="100" value="50"></div>
        <div class="field"><label>Dikey konum (%)</label><input class="inp mono" id="ovYIn" type="number" min="0" max="100" value="85"></div>
        <div class="field"><label>Başlangıç (sn)</label><input class="inp mono" id="ovStIn" type="number" min="0" step="0.1" placeholder="tümü"></div>
        <div class="field"><label>Bitiş (sn)</label><input class="inp mono" id="ovEnIn" type="number" min="0" step="0.1" placeholder="tümü"></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px">
        <label class="switch mini"><input type="checkbox" id="ovBgIn" checked><i></i>Koyu arka plan</label>
        <button class="btn primary sm" id="ovAddTxt">Metin ekle</button>
      </div>
      <div class="v2list">${textOvs.map(o => `
        <div class="v2row">
          <span class="grow"><b>${esc(o.text)}</b> <small class="mono" style="color:var(--dim)">${o.size}px${o.end > o.start ? ` · ${o.start}s–${o.end}s` : ''}</small></span>
          <button class="btn sm danger" data-del-ov="${o.uid}">Sil</button>
        </div>`).join('') || '<div class="phint">Henüz metin katmanı yok.</div>'}</div>`;
  } else if (ovTab === 'img') {
    body = `
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px">
        <button class="btn primary sm" id="ovPickImg">Görsel seç</button>
        <span class="phint">PNG/WebP logo veya filigran ekleyin.</span>
      </div>
      <div class="v2list">${imgOvs.map(o => `
        <div class="v2row" style="flex-wrap:wrap">
          <img src="${esc(o.url || '')}" style="width:32px;height:32px;object-fit:contain;border-radius:4px;background:#000">
          <span class="grow">${esc(o.name || 'Logo')}</span>
          <label class="mono" style="font-size:11px"><span>Boyut</span> <input type="number" class="inp mono" data-ov-sc="${o.uid}" min="5" max="80" value="${Math.round((o.scale ?? 0.18) * 100)}" style="width:52px;height:26px">%</label>
          <label class="mono" style="font-size:11px"><span>Opaklık</span> <input type="number" class="inp mono" data-ov-op="${o.uid}" min="10" max="100" value="${Math.round((o.opacity ?? 0.85) * 100)}" style="width:52px;height:26px">%</label>
          <label class="mono" style="font-size:11px">X <input type="number" class="inp mono" data-ov-x="${o.uid}" min="0" max="100" value="${Math.round((o.x ?? 0.9) * 100)}" style="width:48px;height:26px">%</label>
          <label class="mono" style="font-size:11px">Y <input type="number" class="inp mono" data-ov-y="${o.uid}" min="0" max="100" value="${Math.round((o.y ?? 0.1) * 100)}" style="width:48px;height:26px">%</label>
          <button class="btn sm danger" data-del-ov="${o.uid}">Sil</button>
        </div>`).join('') || '<div class="phint">Henüz filigran eklenmedi.</div>'}</div>`;
  } else {
    const isAss = S.subtitle && /\.(ass|ssa)$/i.test(S.subtitle.name || S.subtitle.path || '');
    body = `
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px">
        <button class="btn primary sm" id="ovPickSub">Altyazı seç</button>
        ${S.subtitle ? '<button class="btn sm danger" id="ovDelSub">Kaldır</button>' : ''}
      </div>
      <div class="v2list">${S.subtitle
        ? `<div class="v2row">
            <span class="grow"><b>${esc(S.subtitle.name)}</b> <small class="mono" style="color:var(--dim)">(${(S.subtitle.cues || []).length} satır)</small></span>
            ${isAss
              ? `<small style="color:var(--dim)">${t('.ass dosyaları kendi stilini korur.')}</small>`
              : `<label class="mono" style="font-size:11px">${t('Yazı boyutu')} <input type="number" class="inp mono" id="ovSubFs" min="12" max="48" value="${S.subtitle.fontSize || 22}" style="width:52px;height:26px"></label>`}
          </div>`
        : '<div class="phint">Henüz .srt/.ass/.vtt altyazı dosyası yüklenmedi.</div>'}</div>`;
  }

  box.innerHTML = `
    <h2>Katmanlar</h2>
    <div class="v2tabs">
      <button data-ovt="text" class="${ovTab === 'text' ? 'on' : ''}">${t('Metin')}</button>
      <button data-ovt="img" class="${ovTab === 'img' ? 'on' : ''}">${t('Filigran (PNG)')}</button>
      <button data-ovt="sub" class="${ovTab === 'sub' ? 'on' : ''}">${t('Altyazı (.srt)')}</button>
    </div>
    ${body}
    <div class="actions"><button class="btn primary" onclick="closeModal()">Tamam</button></div>`;

  box.querySelectorAll('[data-ovt]').forEach(b => b.onclick = () => { ovTab = b.dataset.ovt; renderOverlaysModal(); });
  box.querySelectorAll('[data-del-ov]').forEach(b => b.onclick = () => {
    CTX.pushUndo();
    S.overlays = S.overlays.filter(o => o.uid !== b.dataset.delOv);
    bumpOvRev();
    refreshOverlaysBadge();
    CTX.changed(); renderOverlaysModal();
  });
  if ($('#ovAddTxt')) $('#ovAddTxt').onclick = () => {
    const txt = ($('#ovTxtIn').value || '').trim();
    if (!txt) return toast('Metin boş olamaz');
    const st = $('#ovStIn').value !== '' ? +$('#ovStIn').value : null;
    const en = $('#ovEnIn').value !== '' ? +$('#ovEnIn').value : null;
    CTX.pushUndo();
    S.overlays.push({
      uid: uid(), kind: 'text', text: txt,
      size: +$('#ovSzIn').value || 42, color: $('#ovColIn').value || '#ffffff',
      x: clamp((+$('#ovXIn').value || 50) / 100, 0, 1),
      y: clamp((+$('#ovYIn').value || 85) / 100, 0, 1),
      bg: $('#ovBgIn').checked,
      start: st, end: en,
    });
    bumpOvRev();
    refreshOverlaysBadge();
    CTX.changed(); renderOverlaysModal();
  };
  if ($('#ovPickImg')) $('#ovPickImg').onclick = async () => {
    try {
      const r = await api('/api/pick_image', { dir: S.lib.dir });
      if (r.cancelled) return;
      CTX.pushUndo();
      S.overlays.push({ uid: uid(), kind: 'image', path: r.path, name: r.name, url: r.url, scale: 0.18, opacity: 0.85, x: 0.9, y: 0.1 });
      bumpOvRev();
      refreshOverlaysBadge();
      CTX.changed(); renderOverlaysModal();
    } catch (e) { CTX.alertModal('Hata', e.message); }
  };
  const bindNum = (attr, key) => box.querySelectorAll(`[${attr}]`).forEach(inp => inp.onchange = () => {
    const o = S.overlays.find(x => x.uid === inp.getAttribute(attr));
    if (!o) return;
    CTX.pushUndo(); o[key] = clamp(+inp.value / 100, 0.05, 1); bumpOvRev(); CTX.changed();
  });
  bindNum('data-ov-sc', 'scale'); bindNum('data-ov-op', 'opacity'); bindNum('data-ov-x', 'x'); bindNum('data-ov-y', 'y');
  if ($('#ovPickSub')) $('#ovPickSub').onclick = async () => {
    try {
      const r = await api('/api/pick_sub', { dir: S.lib.dir });
      if (r.cancelled) return;
      CTX.pushUndo();
      S.subtitle = { path: r.path, name: r.name, content: r.content, cues: parseSrt(r.content), fontSize: 22 };
      bumpOvRev();
      refreshOverlaysBadge();
      CTX.changed(); renderOverlaysModal();
    } catch (e) { CTX.alertModal('Hata', e.message); }
  };
  if ($('#ovSubFs')) $('#ovSubFs').onchange = e => {
    if (!S.subtitle) return;
    CTX.pushUndo();
    S.subtitle.fontSize = clamp(parseInt(e.target.value, 10) || 22, 12, 48);
    bumpOvRev();
    CTX.changed();
  };
  if ($('#ovDelSub')) $('#ovDelSub').onclick = () => {
    CTX.pushUndo(); S.subtitle = null; bumpOvRev(); refreshOverlaysBadge(); CTX.changed(); renderOverlaysModal();
  };
}

export function initOverlays() {
  if ($('#btnOverlays')) $('#btnOverlays').onclick = openOverlaysModal;
  refreshOverlaysBadge();
}
