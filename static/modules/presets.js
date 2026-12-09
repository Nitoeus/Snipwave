import { $, esc, fmtSize, LS, shortPath, toast, uid } from './core.js';
import { LANG, t } from './i18n.js';
import { CTX, S } from './state.js';
import { encName, openAppSettings, saveSettings, settings } from './settings.js';

const BASE = { codec: 'h264', res: 0, fps: 0, fpsMode: 'blend', sizeMode: 'q', quality: 'high', targetMB: 25, speed: 'med', audio: true, abr: 192, container: 'mp4' };
const BUILTIN_VER = 9;
const BUILTIN = [
  { id: 'b-orig',     name: 'Orijinal kalite',       ...BASE },
  { id: 'b-game-hi',  name: '🎮 Oyun (Yüksek kalite)', ...BASE, res: 1080, fps: 120, quality: 'high', speed: 'slow' },
  { id: 'b-game-mid', name: '🎮 Oyun (Orta kalite)',   ...BASE, res: 1080, fps: 120, quality: 'mid', speed: 'slow' },
  { id: 'b-copy',     name: '⚡ Anında kes',          ...BASE, codec: 'copy' },
  { id: 'b-discord',  name: 'Discord (10 MB)',       ...BASE, res: 720, fps: 60, sizeMode: 't', targetMB: 10, abr: 96, normalize: true },
  { id: 'b-yt',       name: 'YouTube (1080p60)',     ...BASE, res: 1080, fps: 60, quality: 'max', speed: 'med', abr: 320 },
  { id: 'b-shorts',   name: 'Shorts / Reels (9:16)', ...BASE, res: 1080, fps: 60, quality: 'high', aspect: '9:16', normalize: true },
  { id: 'b-gif',      name: '🎞 GIF',                 ...BASE, res: 480, fps: 15, audio: false, container: 'gif' },
  { id: 'b-mp3',      name: '🎵 Sadece ses (MP3)',    ...BASE, container: 'mp3', abr: 192 },
];

export const AUDIO_CT = ['mp3', 'm4a', 'wav'];
export const ANIM_CT = ['gif', 'webp'];
export const isAudioOut = p => AUDIO_CT.includes(p.container);
export const isAnimOut = p => ANIM_CT.includes(p.container);

let presets = LS.get('presets', null);
if (!Array.isArray(presets) || LS.get('presetsVer', 0) < BUILTIN_VER) {
  const userCustom = Array.isArray(presets) ? presets.filter(p => p && p.id && !p.id.startsWith('b-')) : [];
  presets = [...JSON.parse(JSON.stringify(BUILTIN)), ...userCustom];
  LS.set('presets', presets);
  LS.set('presetsVer', BUILTIN_VER);
}
{
  const removedB = LS.get('removedBuiltins', []);
  let added = false;
  BUILTIN.forEach((b, bi) => {
    if (presets.some(p => p.id === b.id) || removedB.includes(b.id)) return;
    let at = presets.length;
    for (let k = bi - 1; k >= 0; k--) { const i = presets.findIndex(p => p.id === BUILTIN[k].id); if (i >= 0) { at = i + 1; break; } }
    presets.splice(at, 0, JSON.parse(JSON.stringify(b)));
    added = true;
  });
  if (added) LS.set('presets', presets);
}
let presetSel = LS.get('presetSel', 'b-orig');
if (!LS.get('gamePresetsMerged', false)) {
  const sig = p => JSON.stringify(Object.keys(p).filter(k => k !== 'id' && k !== 'name').sort().map(k => [k, p[k]]));
  for (const id of ['b-game-hi', 'b-game-mid']) {
    const b = presets.find(p => p.id === id); if (!b) continue;
    for (const dup of presets.filter(p => !p.id.startsWith('b-') && sig(p) === sig(b))) {
      presets.splice(presets.indexOf(dup), 1);
      if (presetSel === dup.id) presetSel = id;
    }
  }
  LS.set('presets', presets); LS.set('presetSel', presetSel); LS.set('gamePresetsMerged', true);
}
if (!presets.some(p => p.id === presetSel)) { presetSel = presets[0]?.id || 'b-orig'; LS.set('presetSel', presetSel); }

export const savePresets = () => { LS.set('presets', presets); LS.set('presetSel', presetSel); };
export const curPreset = () => presets.find(p => p.id === presetSel) || presets[0];
const isBuiltin = p => p.id.startsWith('b-');

export function outDims(p) {
  const [W, H] = CTX.canvasDims();
  if (!p.res || p.codec === 'copy') return [W, H];
  const s = p.res / Math.min(W, H), ev = v => Math.round(v / 2) * 2;
  return [ev(W * s), ev(H * s)];
}

export function presetSummary(p) {
  if (isAudioOut(p)) return `Sadece ses · ${p.container.toUpperCase()}${p.container === 'wav' ? ' (kayıpsız)' : ' · ' + p.abr + ' kbps'}`;
  if (isAnimOut(p)) return `${p.container.toUpperCase()} · ${p.res ? p.res + 'p' : 'Kaynak çöz.'} · ${p.fps || 15} fps`;
  if (p.codec === 'copy') return 'Kayıpsız · yeniden kodlamaz';
  const bits = [p.res ? (p.res === 2160 ? '4K' : p.res + 'p') : 'Kaynak çöz.', (p.fps ? p.fps : 'kaynak') + ' fps'];
  bits.push(p.sizeMode === 't' ? '≤' + p.targetMB + ' MB' : { max: 'maks', high: 'yüksek', mid: 'dengeli', low: 'küçük', min: 'mini' }[p.quality] + ' kalite');
  if (p.codec === 'hevc') bits.push('HEVC');
  if (p.normalize) bits.push('ses dengeli');
  return bits.join(' · ');
}

export function estimate(p) {
  if (isAudioOut(p) || (!S.clips.length && S.aclips.length)) {
    const d = CTX.projDur(); if (!d) return null;
    return p.container === 'wav' ? d * 48000 * 4 : d * (isAudioOut(p) ? p.abr : 192) * 125;
  }
  if (!S.clips.length) return null;
  if (isAnimOut(p)) return null;
  const dur = CTX.total();
  if (p.codec === 'copy') return S.clips.reduce((a, c) => { const m = S.media[c.id]; return a + (m.bitrate ? m.bitrate * 125 : m.size / m.duration) * (c.out - c.in); }, 0);
  if (p.sizeMode === 't') return p.targetMB * 1024 * 1024 * 0.95;
  const [w, h] = outDims(p), src = CTX.baseFps(), out = p.fps || src;
  const bpp = { max: .15, high: .095, mid: .055, low: .033, min: .02 }[p.quality] * (p.codec === 'hevc' ? .62 : 1);
  let eff = Math.min(out, src);
  if (out > src + .5) eff = src * (p.fpsMode === 'dup' ? 1.06 : Math.pow(out / src, .55));
  const b = Math.pow(w * h / (1920 * 1080), .85) * 1920 * 1080 * eff * bpp * dur / 8 + (p.audio ? p.abr * 125 * dur : 0);
  return b * (p.speed === 'fast' ? 1.15 : p.speed === 'slow' ? .9 : 1);
}

export function refreshPreset() {
  const p = curPreset();
  $('#presetName').textContent = p.name;
  const est = estimate(p);
  const showEst = est && !(p.sizeMode === 't' && p.codec !== 'copy');
  $('#presetSum').textContent = presetSummary(p) + (showEst ? ' · ≈' + fmtSize(est) : '');
}

export function selectPreset(id) {
  presetSel = id; savePresets(); refreshPreset();
  const p = curPreset();
  if (p.aspect && S.aspect !== p.aspect && S.clips.length) {
    CTX.pushUndo();
    S.aspect = p.aspect;
    S.clips.forEach(c => { CTX.normK(S.media[c.id], c.k0); if (c.k1) CTX.normK(S.media[c.id], c.k1); });
    CTX.changed();
    toast(`Oran ${p.aspect} yapıldı — kadrajı önizlemede sürükleyerek ayarla`);
  }
}

export function openMenu() {
  const m = $('#presetMenu'), r = $('#presetBtn').getBoundingClientRect();
  m.innerHTML = presets.map(p => `<div class="mi" data-id="${p.id}"><span class="ck">${p.id === presetSel ? '✓' : ''}</span><div><b>${esc(p.name)}</b><small>${esc(presetSummary(p))}</small></div></div>`).join('')
    + `<div class="mdiv"></div><div class="mi" data-act="askname"><span class="ck">${settings.askName ? '✓' : ''}</span><div><b>Dışa aktarırken dosya adını sor</b><small>${settings.askName ? 'Açık — her seferinde ad girersin' : 'Kapalı — ad otomatik verilir'}</small></div></div>`
    + `<div class="mi" data-act="edit"><span class="ck">⚙</span><div><b>Ön ayarları düzenle…</b><small>Yeni ön ayar oluştur, ayarları değiştir</small></div></div>`;
  m.style.top = (r.bottom + 6) + 'px';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - 320)) + 'px';
  m.classList.add('on');
}

export function closeMenu() {
  $('#presetMenu').classList.remove('on');
}

let editId = null;
const FIELDS = [
  { key: 'codec', label: 'Mod', opts: [['h264', 'H.264'], ['hevc', 'H.265 / HEVC'], ['copy', '⚡ Anında kes']], hint: p => ({ h264: 'Her yerde açılır (Discord, WhatsApp, YouTube, telefon). Önerilen.', hevc: 'Aynı kalitede ~%35 daha küçük. Kodlaması daha yavaş; bazı eski cihazlar açamayabilir.', copy: 'Yeniden kodlamadan kopyalar: saniyeler sürer, kalite kaybı sıfır. Kesimler en yakın anahtar kareye kayabilir; zoom/hız/ses efektleri ve diğer ayarlar uygulanmaz.' })[p.codec] },
  { key: 'res', label: 'Çözünürlük', enc: 1, opts: [[0, 'Kaynak'], [2160, '4K'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p']] },
  { key: 'fps', label: 'Kare hızı (FPS)', enc: 1, opts: [[0, 'Kaynak'], [30, '30'], [60, '60'], [120, '120']] },
  {
    key: 'fpsMode', label: 'Kaynaktan yüksek FPS için', enc: 1,
    show: p => p.fps > 0 && (!S.clips.length || p.fps > CTX.baseFps() + .5),
    opts: [['dup', 'Kare çoğalt'], ['blend', 'Harmanla'], ['smooth', 'Akıcı ✦']],
    hint: p => ({ dup: 'Kareler tekrarlanır: hızlı, ama hareket akıcılığı artmaz.', blend: 'Ara kareler komşu karelerin karışımıyla üretilir: biraz daha yumuşak, hızlı harekette hafif bulanıklık.', smooth: 'Hareket tahminiyle gerçek ara kareler (optik akış). En akıcı ama ÇOK yavaş; hızlı sahnelerde bozulma olabilir.' })[p.fpsMode],
    warn: 1,
  },
  { key: 'sizeMode', label: 'Sıkıştırma', enc: 1, opts: [['q', 'Kaliteye göre'], ['t', 'Hedef boyut']] },
  { key: 'quality', label: 'Kalite', enc: 1, show: p => p.sizeMode === 'q', opts: [['max', 'Maks'], ['high', 'Yüksek'], ['mid', 'Dengeli'], ['low', 'Küçük'], ['min', 'Mini']] },
  { key: 'targetMB', label: 'Hedef boyut', enc: 1, show: p => p.sizeMode === 't', type: 'mb' },
  { key: 'speed', label: 'Kodlama hızı', enc: 1, opts: [['fast', 'Hızlı'], ['med', 'Dengeli'], ['slow', 'En iyi sıkıştırma']] },
  { key: 'audio', label: 'Ses', type: 'audio' },
  {
    key: 'container', label: 'Dosya türü',
    opts: [['mp4', 'MP4'], ['mov', 'MOV'], ['mkv', 'MKV'], ['gif', '🎞 GIF'], ['webp', '🖼 WebP'], ['mp3', '🎵 MP3'], ['m4a', '🎵 M4A'], ['wav', '🎵 WAV']],
    hint: p => isAudioOut(p)
      ? "Sadece ses dışa aktarılır (video yok). Timeline'daki tüm sesler — videoların sesi ve ses şeritleri — karıştırılır. Yukarıdaki video ayarları uygulanmaz."
      : (isAnimOut(p) ? 'Sessiz animasyon çıktısı üretir (Discord/forumlar için optimize palet).' : ''),
  },
];

export function openSettings(id) {
  editId = id || presetSel;
  $('#smodal').classList.add('on');
  renderSettings();
}

export function closeSettings() {
  $('#smodal').classList.remove('on');
  savePresets();
  refreshPreset();
}

function renderSettings() {
  const p = presets.find(x => x.id === editId) || presets[0]; editId = p.id;
  const box = $('#settingsBox');
  const copy = p.codec === 'copy', aOut = isAudioOut(p);
  const est = estimate(p);
  const fieldHtml = f => {
    if (f.show && !f.show(p)) return '';
    const dis = (f.enc || f.key === 'codec') && (copy || aOut) && !(f.key === 'codec' && !aOut) ? ' style="opacity:.35;pointer-events:none"' : '';
    let inner = '';
    if (f.type === 'mb') inner = `<div style="display:flex;gap:6px;align-items:center"><input class="inp mono" id="fMB" type="number" min="1" value="${p.targetMB}" style="width:90px"><span style="color:var(--dim)">MB</span>
        <div class="chips" style="margin-left:6px">${[10, 25, 50, 100].map(v => `<div class="chip ${+p.targetMB === v ? 'on' : ''}" data-mb="${v}">${v}${v === 10 ? '<span class="tag">Discord</span>' : ''}</div>`).join('')}</div></div>`;
    else if (f.type === 'audio') inner = `<div style="display:flex;gap:10px;align-items:center"><label class="switch"><input type="checkbox" id="fAudio" ${p.audio ? 'checked' : ''}><i></i></label>
        <select id="fAbr" ${(!p.audio && !aOut) || copy || p.container === 'wav' ? 'disabled' : ''}>${[96, 128, 160, 192, 256, 320].map(v => `<option value="${v}" ${+p.abr === v ? 'selected' : ''}>${v} kbps ${p.container === 'mp3' ? 'MP3' : 'AAC'}</option>`).join('')}</select>
        <label class="switch" style="margin-left:8px;${copy ? 'opacity:.35;pointer-events:none' : ''}" title="Tüm sesi aynı yüksekliğe getirir (−14 LUFS, YouTube/Discord seviyesi). Kısık klipler yükselir, bağıranlar kısılır."><input type="checkbox" id="fNorm" ${p.normalize ? 'checked' : ''}><i></i>Sesi normalleştir</label></div>`;
    else inner = `<div class="chips" data-key="${f.key}">${f.opts.map(([v, l]) => `<div class="chip ${String(p[f.key]) === String(v) ? 'on' : ''}" data-v="${v}">${l}</div>`).join('')}</div>`;
    const ht = f.hint && f.hint(p);
    const h = ht ? `<div class="hint ${f.warn ? 'warn' : ''}" style="margin-top:2px">${ht}</div>` : '';
    return `<div class="field"${dis}><label>${f.label}</label>${inner}${h}</div>`;
  };
  box.innerHTML = `
    <div class="plist"><h3>Ön ayarlar</h3>
      ${presets.map(x => `<div class="pitem ${x.id === p.id ? 'on' : ''}" data-id="${x.id}"><b>${esc(x.name)}${x.id === presetSel ? ' <span style="color:var(--acc2)">●</span>' : ''}</b><small>${esc(presetSummary(x))}</small></div>`).join('')}
      <button class="btn sm" id="pNew" style="margin-top:8px;justify-content:center"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>Yeni ön ayar</button>
      <div style="display:flex;gap:6px;margin-top:6px"><button class="btn sm" id="pExportJson" style="flex:1;justify-content:center">Dışa aktar</button><button class="btn sm" id="pImportJson" style="flex:1;justify-content:center">İçe aktar</button></div>
    </div>
    <div class="pform">
      <div class="pinfo">
        <span title="${esc(settings.outDir || '')}">📁 ${esc(shortPath(settings.outDir))}</span>
        <span>⚙ ${esc(t(encName(settings.encoder)))}</span>
        <button class="btn sm" id="pToApp">Ayarlar</button>
      </div>
      <div style="display:flex;align-items:center;gap:10px"><input class="inp namein" id="pName" value="${esc(p.name)}" style="flex:1">
        <span class="pest">${est ? 'Bu projede ' + (p.sizeMode === 't' && !copy ? '≤' : '≈') + fmtSize(est) : ''}</span></div>
      <div class="pgroup">
        <div class="pgtitle">Video ayarları</div>
        ${fieldHtml(FIELDS[0])}
        <div class="two">${fieldHtml(FIELDS[1])}${fieldHtml(FIELDS[2])}</div>
        ${fieldHtml(FIELDS[3])}
        <div class="two">${fieldHtml(FIELDS[4])}${fieldHtml(FIELDS[7])}</div>
        ${fieldHtml(FIELDS[5])}${fieldHtml(FIELDS[6])}
      </div>
      <div class="pgroup">
        <div class="pgtitle">Ses ve dosya</div>
        ${fieldHtml(FIELDS[8])}
        ${fieldHtml(FIELDS[9])}
      </div>
    </div>
    <div class="pfoot">
      ${isBuiltin(p) ? `<button class="btn sm" id="pReset">Varsayılana döndür</button>` : ''}
      <button class="btn sm danger" id="pDel">Sil</button>
      <div class="spacer"></div>
      <button class="btn" id="pClose">Kapat</button>
      <button class="btn primary" id="pUse">${p.id === presetSel ? 'Bu ayarlarla dışa aktar' : 'Bunu kullan'}</button>
    </div>`;

  const upd = (k, v) => { p[k] = v; savePresets(); renderSettings(); };
  box.querySelectorAll('.chips[data-key]').forEach(g => g.onclick = e => { const c = e.target.closest('.chip'); if (!c) return; const raw = c.dataset.v; upd(g.dataset.key, isNaN(+raw) ? raw : +raw); });
  box.querySelectorAll('[data-mb]').forEach(c => c.onclick = () => upd('targetMB', +c.dataset.mb));
  const mb = $('#fMB'); if (mb) mb.onchange = () => upd('targetMB', Math.max(1, +mb.value || 1));
  $('#fAudio').onchange = e => upd('audio', e.target.checked);
  $('#fAbr').onchange = e => upd('abr', +e.target.value);
  $('#fNorm').onchange = e => upd('normalize', e.target.checked);
  $('#pName').onchange = e => { p.name = e.target.value.trim() || p.name; savePresets(); renderSettings(); refreshPreset(); };
  box.querySelectorAll('.pitem').forEach(it => it.onclick = () => { editId = it.dataset.id; renderSettings(); });
  $('#pNew').onclick = () => {
    const n = { ...JSON.parse(JSON.stringify(p)), id: 'u-' + uid(), name: t(p.name) + (LANG === 'en' ? ' (copy)' : ' (kopya)') };
    delete n.aspect; presets.push(n); editId = n.id; savePresets(); renderSettings();
    setTimeout(() => { $('#pName').focus(); $('#pName').select(); }, 0);
  };
  $('#pExportJson').onclick = () => {
    const b = new Blob([JSON.stringify(presets, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'snipwave-presets.json'; a.click(); URL.revokeObjectURL(a.href);
  };
  $('#pImportJson').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try {
        const arr = JSON.parse(await f.text());
        if (!Array.isArray(arr) || !arr.length) throw new Error('Geçersiz dosya');
        let added = 0;
        for (const it of arr) if (it && it.name && !presets.some(x => x.id === it.id)) { presets.push(it); added++; }
        savePresets(); renderSettings(); toast(added + ' ön ayar içe aktarıldı');
      } catch (e) { toast('İçe aktarılamadı: ' + e.message); }
    };
    inp.click();
  };
  $('#pDel').onclick = () => {
    if (presets.length <= 1) return toast('Son ön ayar silinemez');
    if (isBuiltin(p)) LS.set('removedBuiltins', [...LS.get('removedBuiltins', []), p.id]);
    presets = presets.filter(x => x.id !== p.id);
    if (presetSel === p.id) presetSel = presets[0].id;
    editId = presets[0].id; savePresets(); renderSettings();
  };
  if ($('#pReset')) $('#pReset').onclick = () => {
    const b = BUILTIN.find(x => x.id === p.id);
    Object.keys(p).forEach(k => delete p[k]);
    Object.assign(p, JSON.parse(JSON.stringify(b)));
    savePresets(); renderSettings();
  };
  $('#pClose').onclick = closeSettings;
  $('#pToApp').onclick = () => { closeSettings(); openAppSettings('exp'); };
  $('#pUse').onclick = () => { const wasSel = p.id === presetSel; selectPreset(p.id); closeSettings(); if (wasSel) CTX.startExport(); };
}

export function initPresets() {
  $('#presetBtn').onclick = e => { e.stopPropagation(); $('#presetMenu').classList.contains('on') ? closeMenu() : openMenu(); };
  $('#presetMenu').onclick = e => {
    const it = e.target.closest('.mi'); if (!it) return;
    closeMenu();
    if (it.dataset.act === 'edit') openSettings();
    else if (it.dataset.act === 'askname') { settings.askName = !settings.askName; saveSettings(); toast(settings.askName ? 'Dışa aktarırken dosya adı sorulacak' : 'Dosya adı otomatik verilecek'); }
    else selectPreset(it.dataset.id);
  };
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#presetMenu,#presetBtn')) closeMenu(); });
  $('#smodal').addEventListener('pointerdown', e => { if (e.target.id === 'smodal') closeSettings(); });
}
