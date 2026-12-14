import { LANG, t } from './i18n.js';

export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// ============================================================ tema renkleri (canvas çizimleri için)
export const TC = {
  ruler: '#12151c', tick: '#2a3040', tickMaj: '#5f6779', rulerTxt: '#a3abbe',
  laneV: '#0e1117', laneVA: '#0e1117', laneA: '#0e1117', laneMic: '#15130b',
  clip: '#171b23', ph1: '#1a1e27', ph2: '#20252f', vaOff: '#13161d', vaMute: '#1a1e27', vaOn: '#122039',
  vuBg: '#0b0d12', vuOff: '#1a1e27',
};

export function refreshThemeColors() {
  if (!document.body) return;
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const cs = getComputedStyle(document.documentElement);
  for (const k of Object.keys(TC)) {
    const v = cs.getPropertyValue('--tc-' + k).trim();
    if (!v) continue;
    probe.style.color = '';
    probe.style.color = v;
    const c = getComputedStyle(probe).color;
    if (c) TC[k] = c;
  }
  probe.remove();
}

// ============================================================ api
export async function api(path, body) {
  const tok = typeof TOKEN !== 'undefined' ? TOKEN : (globalThis.TOKEN || '');
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Token': tok },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || (j && j.error)) throw new Error((j && j.error) || ('HTTP ' + r.status));
  if (!j) throw new Error('Sunucu yanıt vermedi');
  return j;
}

export const getJSON = p => fetch(p).then(r => r.json());

// ============================================================ helpers
export function fmt(sec, ms = true) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const ss = ms ? (Math.floor(s * 100) / 100).toFixed(2).padStart(5, '0') : String(Math.floor(s)).padStart(2, '0');
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + ss;
}

export function fmtSize(b) {
  if (b == null || !isFinite(b)) return '—';
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
  if (b < 1024 ** 3) return (b / 1024 / 1024).toFixed(b < 100 * 1024 * 1024 ? 1 : 0) + ' MB';
  return (b / 1024 ** 3).toFixed(2) + ' GB';
}

export function fmtDate(sec) {
  const d = new Date(sec * 1000), now = new Date();
  const loc = LANG === 'en' ? 'en-US' : 'tr-TR';
  const hm = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'Bugün ' + hm;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Dün ' + hm;
  return d.toLocaleDateString(loc, { day: 'numeric', month: 'short' }) + ' ' + hm;
}

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const shortPath = p => !p ? '—' : p.length > 46 ? '…' + p.slice(-44) : p;

let toastT;
export function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = t(msg);
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), 1900);
}

export const uid = () => Math.random().toString(36).slice(2, 10);

export const LS = {
  get: (k, d) => {
    try {
      const v = localStorage.getItem('snipwave.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set: (k, v) => localStorage.setItem('snipwave.' + k, JSON.stringify(v)),
};
