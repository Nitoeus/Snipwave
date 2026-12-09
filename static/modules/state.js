import { clamp, LS } from './core.js';

export const pendingDelMap = new Map();
export const activeDockExports = [];

export const RT = {
  activeExportPathSet: new Set(),
  caps: { gpu: [] },
  ovRev: 0,
};

export function bumpOvRev() {
  RT.ovRev += 1;
  return RT.ovRev;
}

export const S = {
  media: {},          // id -> media info (+ thumbs, wave, proxy)
  byPath: {},         // path -> id
  lib: { dir: null, files: [] },
  clips: [],          // video şeridi: {uid,id,in,out,speed,volume,mute,detached,k0,k1,ease,fx,trans}
  aclips: [],         // ses şeritleri: {uid,id,in,out,speed,start,lane,volume,mute,fadeIn,fadeOut,link}
  overlays: [],       // metin ve PNG filigran katmanları
  subtitle: null,     // {path, name, content, cues, fontSize}
  markers: [],        // {id, t, label}
  projectPath: null,  // kaydedilmiş .snipwave dosya yolu
  sel: null,          // seçili klip uid (video ya da ses)
  multi: new Set(),   // çoklu seçili klip uid kümesi
  T: 0, playing: false, loop: false, previewMuted: false,
  showVu: LS.get('showVu', true) !== false,
  previewVol: clamp(+(LS.get('previewVol', 100)), 0, 100) / 100,
  pps: 50, fitPps: 50,
  undo: [], redo: [],
  aspect: 'orig', bg: 'black',
  kf: 0,              // animasyonda düzenlenen anahtar kare
};

// Modüller arası editör fonksiyon köprüsü (editor.js tarafından doldurulur)
export const CTX = {};
