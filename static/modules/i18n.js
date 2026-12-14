// ============================================================ dil (Türkçe / English)
// Arayüz Türkçe yazılır; İngilizce seçiliyse ekrana gelen her metin bu sözlükle anında çevrilir.

function readLangPref() {
  try {
    const raw = localStorage.getItem('snipwave.settings');
    const obj = raw == null ? {} : JSON.parse(raw);
    return (obj && obj.lang) || 'auto';
  } catch {
    return 'auto';
  }
}

const rawSys = typeof RAW_SYSLANG !== 'undefined' ? RAW_SYSLANG : (globalThis.RAW_SYSLANG || '');
export const SYS_LANG = (rawSys && !rawSys.startsWith('__'))
  ? rawSys
  : ((typeof navigator !== 'undefined' && (navigator.language || 'en').toLowerCase().startsWith('tr')) ? 'tr' : 'en');
export const LANG_PREF = readLangPref();
export const LANG = LANG_PREF === 'auto' ? SYS_LANG : LANG_PREF;
if (typeof document !== 'undefined') document.documentElement.lang = LANG;

export const EN = {
  // üst çubuk / genel
  'Dışa Aktar': 'Export', 'Dışa aktarma ön ayarı': 'Export preset', 'Dışa aktarma ayarları': 'Export settings', 'Ayarlar': 'Settings',
  'Medya': 'Media', 'Klasör': 'Folder', 'Dosya': 'File', 'Ara…': 'Search…', 'En yeni': 'Newest', 'En eski': 'Oldest', 'Ada göre': 'By name', 'Boyuta göre': 'By size',
  'Klasör seç (Ctrl+O)': 'Choose folder (Ctrl+O)', 'Dosya içe aktar (Ctrl+I)': 'Import files (Ctrl+I)', 'Üst klasör': 'Parent folder', 'Yenile': 'Refresh', "Gezgin'de aç": 'Open in Explorer',
  'Klip klasörünü seç': 'Choose your clips folder', 'OBS, ShadowPlay, Medal veya telefon': 'Pick the folder with your OBS, ShadowPlay, Medal', 'videolarının olduğu klasörü seç;': 'or phone videos;',
  'içindeki klipler burada listelenir.': 'its clips will be listed here.', 'Klasör Seç': 'Choose Folder', 'Sonuç yok': 'No results', 'Bu klasörde video ya da ses dosyası yok.': 'No video or audio files in this folder.',
  'Açılamadı': 'Could not open', 'Bugün': 'Today', 'Dün': 'Yesterday', '♪ Ses': '♪ Audio', "Timeline'a ekle": 'Add to timeline', 'Ses şeridine ekle': 'Add to audio lane',
  // önizleme
  'Oran': 'Aspect', 'Orijinal': 'Original', 'Boşluk': 'Fill', 'Siyah': 'Black', 'Bulanık': 'Blur', 'Timeline boş': 'Timeline is empty',
  'Soldan bir klibi sürükle ya da + ile ekle.': 'Drag a clip from the left or add it with +.', "Gezgin'den dosya da bırakabilirsin.": 'You can also drop files from Explorer.',
  'Sürükle: kaydır · Tekerlek: %10 zoom · Çift tık: sığdır': 'Drag: pan · Wheel: 10% zoom · Double-click: fit', 'Yükleniyor…': 'Loading…',
  'Başa git (Home)': 'Go to start (Home)', '1 kare geri (←)': '1 frame back (←)', 'Oynat / Durdur (Boşluk)': 'Play / Pause (Space)', '1 kare ileri (→)': '1 frame forward (→)',
  'Sona git (End)': 'Go to end (End)', 'Döngü (L)': 'Loop (L)', 'Önizleme sesi (M)': 'Preview audio (M)', 'Döngü açık': 'Loop on', 'Döngü kapalı': 'Loop off',
  'Tam ekran (F)': 'Fullscreen (F)', 'Tam ekrandan çık (F)': 'Exit fullscreen (F)', 'Tam ekran': 'Fullscreen',
  // timeline
  'Böl (S)': 'Split (S)', 'Solunu kırp (Q)': 'Trim left (Q)', 'Sağını kırp (W)': 'Trim right (W)', 'Çoğalt (Ctrl+D)': 'Duplicate (Ctrl+D)', 'Sil (Del)': 'Delete (Del)',
  'Sesi ayır — alt şeride (U)': 'Detach audio to its own lane (U)', 'Geri al (Ctrl+Z)': 'Undo (Ctrl+Z)', 'Yinele (Ctrl+Y)': 'Redo (Ctrl+Y)', 'Kısayollar': 'Shortcuts',
  'Sığdır (0)': 'Fit (0)', "Timeline'ı temizle": 'Clear timeline', 'Klipleri buraya sürükle': 'Drag clips here', 'Video üst şeride, müzik / ses alt şeride gider': 'Video goes to the top lane, music / audio below',
  'Tıkla / sürükle: konuma git': 'Click / drag to seek', 'Video': 'Video', 'Video sesi': 'Video audio', 'Ses ekle': 'Add audio',
  'Müzik / ses dosyası ekle (imleç konumuna, yeni katmana)': 'Add music / audio (at the playhead, on a new layer)',
  'Sürükleyerek genişlet · çift tık: sıfırla': 'Drag to resize · double-click: reset', "Sürükleyerek timeline'ı büyüt · çift tık: sıfırla": 'Drag to resize the timeline · double-click: reset',
  '⤢ anim': '⤢ anim', '🔇 kapalı': '🔇 off', '⇣ alt katmana ayrıldı': '⇣ detached to a layer',
  // klip paneli
  'Klip seçilmedi': 'No clip selected', "Timeline'da bir klibe ya da sesine tıkla; ayarları burada görünür.": 'Click a clip or its audio on the timeline; its settings appear here.',
  "Timeline'da bir klibe ya da sesine tıkla; tüm ayarları burada açılır.": 'Click a clip or its audio on the timeline; all settings appear here.',
  'Klip': 'Clips', 'Ses klibi': 'Audio clips', 'Süre': 'Duration', 'Tuval': 'Canvas', '+ Ses ekle': '+ Add audio', 'Kırp': 'Trim', 'Kare': 'Snapshot', 'Kare yakala': 'Capture frame', 'Timeline': 'Timeline', 'Sesi kapat': 'Mute audio', 'İçe aktar': 'Import', 'Dışa aktar (JSON)': 'Export (JSON)', 'Dışa aktarılıyor': 'Exporting', 'Görev bulunamadı': 'Job not found',
  '💡 Zoom atmak için: S ile böl, ikinci parçayı seç, önizlemede tekerlekle yakınlaştır (%10 adım).': '💡 To zoom in: split with S, select the second part, then zoom with the mouse wheel over the preview (10% steps).',
  "🎵 Müzik eklemek için: timeline'ın solundaki + Ses ekle'ye bas ya da kütüphaneden bir dosyayı ses katmanına sürükle.": '🎵 To add music: press + Add audio on the left of the timeline, or drag a file from the library onto an audio layer.',
  'Önizlemede tekerlek: %10 (Shift ile %1) · sürükle: kaydır · çift tık: sığdır': 'In the preview — wheel: 10% (Shift: 1%) · drag: pan · double-click: fit',
  'Bu klibin sesi alt katmana ayrıldı ve videoyla senkron. Ayarlamak için ses klibini seç.': "This clip's audio is detached to a layer and stays in sync with the video. Select the audio clip to adjust it.",
  '🔗 Video sesi videoya bağlı: videoyu kırpınca, taşıyınca, bölünce ses de birlikte gider. Bağımsız düzenlemek için Sesi ayır.': '🔗 The video audio is linked: trimming, moving or splitting the video moves the audio too. To edit it independently, use Detach audio.',
  'Sürükle: zamanda kaydır · kenarlar: kırp · yukarı/aşağı: başka katmana taşı': 'Drag: move in time · edges: trim · up/down: move to another layer',
  'Boşluk tuşu': 'Space',
  'VİDEO': 'VIDEO', 'VİDEO SESİ': 'VIDEO AUDIO', 'AYRILMIŞ SES': 'DETACHED AUDIO', 'SES': 'AUDIO',
  'Böl': 'Split', 'Çoğalt': 'Duplicate', 'Sil': 'Delete', 'Sesi ayır': 'Detach audio', 'Sesi bağla': 'Relink audio', 'Sessize al': 'Mute', 'Sesi aç': 'Unmute', 'Sesi sil': 'Remove audio',
  'Hizala': 'Align', 'Bağı kopar': 'Unlink', 'İmleçten böl (S)': 'Split at playhead (S)', 'Ctrl+D': 'Ctrl+D', 'Del': 'Del',
  'Sesi alt katmana ayır (U)': 'Detach audio to a layer (U)', 'Ayrılmış sesi videoya geri bağla': 'Relink the detached audio to the video',
  'Video ile birlikte böler (S)': 'Splits together with the video (S)', 'Bağımsız ses klibi yap (U)': 'Make an independent audio clip (U)', 'Video sesini kapatır': 'Turns off the video audio',
  'Videoyla senkrona hizala': 'Align back in sync with the video', 'Videodan bağımsız yap': 'Make independent of the video',
  'Görüntü': 'Picture', 'Hız': 'Speed', 'Ses': 'Audio', 'Zoom': 'Zoom', 'Sığdır': 'Fit', 'Doldur': 'Fill', 'Ortala': 'Center',
  'Bu klipte eski bir zoom animasyonu var.': 'This clip has an old zoom animation.', 'Kaldır': 'Remove',
  'Ses de aynı hızla oynar (perdesi korunur).': 'Audio plays at the same speed (pitch is preserved).',
  'Bu klipte ses yok.': 'This clip has no audio.', 'Ses klibini seç': 'Select audio clip', 'Sesi geri bağla': 'Relink audio',
  'Ses seviyesi': 'Volume', 'Seviye': 'Level', 'Kapalı': 'Off', 'Yumuşak giriş / çıkış': 'Fade in / out', 'Giriş (fade in)': 'Fade in', 'Çıkış (fade out)': 'Fade out',
  'Bu ses alt katmana ayrıldı.': 'This audio is detached to a layer.',
  'Videoya bağlı': 'Linked to the video', '— video kırpılınca / taşınınca ses de senkron gelir.': '— the audio follows when the video is trimmed / moved.',
  'Elle kaydırma:': 'Manual offset:', 'Videoya geri bağla': 'Relink to video', 'Bu ses videonun bitişinden uzun; video bitince kesilir.': 'This audio runs past the end of the video; it is cut where the video ends.',
  'Ses izi': 'Track',
  // düzenleme bildirimleri
  'Bölündü': 'Split', 'Ses bölündü': 'Audio split', 'Klibin kenarına çok yakın': 'Too close to the clip edge', 'İmleç seçili ses klibinin üzerinde değil': 'The playhead is not over the selected audio clip',
  'Burada kırpılamaz': "Can't trim here", 'Sol kırpıldı': 'Trimmed left', 'Sağ kırpıldı': 'Trimmed right', 'Ses solu kırpıldı': 'Audio trimmed left', 'Ses sağı kırpıldı': 'Audio trimmed right',
  'Klip silindi': 'Clip deleted', 'Klip ve ayrılmış sesi silindi': 'Clip and its detached audio deleted', 'Ses klibi silindi': 'Audio clip deleted', 'Çoğaltıldı': 'Duplicated', 'Ses klibi çoğaltıldı': 'Audio clip duplicated',
  'Timeline temizlendi (Ctrl+Z ile geri al)': 'Timeline cleared (Ctrl+Z to undo)', 'Geri alındı': 'Undone', 'Yinelendi': 'Redone',
  'Video sesi kapatıldı (Ctrl+Z ile geri al)': 'Video audio turned off (Ctrl+Z to undo)', 'Video sesi zaten kapalı': 'Video audio is already off',
  'Bu klipte ses yok': 'This clip has no audio', 'Ses zaten ayrılmış': 'Audio is already detached', 'Ses alt şeride ayrıldı — videoyla senkron kalır, ayrıca düzenleyebilirsin': 'Audio detached to its own lane — it stays in sync and can be edited separately',
  'Bağlı video klibi bulunamadı': 'Linked video clip not found', 'Ses videoya geri bağlandı': 'Audio relinked to the video', 'Ses videoyla hizalandı': 'Audio aligned with the video',
  'Bağ koparıldı — ses artık videodan bağımsız': 'Unlinked — the audio is now independent', 'Ayrılmış ses klibi silinmiş': 'The detached audio clip was deleted', 'Bu dosyada ses yok': 'This file has no audio',
  'Dosya eklenemedi': 'Could not add file', 'Desteklenmeyen dosyalar atlandı': 'Unsupported files were skipped', 'Bırakılanlar açılamadı': 'Could not open the dropped items', 'Klasör açıldı': 'Folder opened',
  'Klasörün yeri bulunamadı': "Couldn't find the folder", 'Klasörü seç': 'Choose folder', 'Vazgeç': 'Cancel', 'Tamam': 'OK', 'Kapat': 'Close', 'Klasör açılamadı': 'Could not open folder', 'Hata': 'Error',
  'Bırak': 'Drop', 'Video, ses dosyası ya da klasör': 'Video, audio file or folder', 'Yükleme başarısız': 'Upload failed', 'Sunucu yanıt vermedi': 'The server did not respond',
  'Önizleme hatası': 'Preview error', 'Önizleme oluşturulamadı': 'Could not create preview', 'Önizleme hazır — dışa aktarma orijinal dosyadan yapılır': 'Preview ready — exports still use the original file',
  'Yol kopyalandı': 'Path copied', "Geri Dönüşüm Kutusu'na taşındı": 'Moved to the Recycle Bin', 'Silinemedi': 'Could not delete', 'Yeniden adlandırıldı': 'Renamed', 'Yeniden adlandırılamadı': 'Could not rename',
  'Yeniden adlandırılamaz': "Can't rename", "Bu video timeline'da kullanılıyor. Önce timeline'dan kaldır ya da dışa aktarmayı bitir.": 'This video is used on the timeline. Remove it from the timeline first.',
  'Dosya silinsin mi?': 'Delete file?', "Geri Dönüşüm Kutusu'na taşınacak. Oradan geri alabilirsin.": 'will be moved to the Recycle Bin. You can restore it from there.', 'Yeniden adlandır': 'Rename', 'Kaydet': 'Save',
  // sağ tık menüsü
  'Varsayılan oynatıcıda aç': 'Open in default player', 'Dosya konumunu aç': 'Show in folder', 'Dosyayı panoya kopyala': 'Copy file to clipboard', 'Dosya yolunu kopyala': 'Copy file path',
  'Sil (Geri Dönüşüm Kutusu)': 'Delete (Recycle Bin)', 'Aç': 'Open', 'Klasör yolunu kopyala': 'Copy folder path', 'Kopyalanamadı': 'Could not copy',
  // yeni klip / paylaşım
  '🎬 Yeni klip': '🎬 New clip', 'Hızlı paylaş': 'Quick share', 'Klip panoya kopyalandı — Ctrl+V ile yapıştır': 'Clip copied — paste with Ctrl+V',
  'Panoya kopyalandı — Ctrl+V ile yapıştır': 'Copied — paste with Ctrl+V', 'Dosya panoya kopyalandı — Ctrl+V ile yapıştır': 'File copied — paste with Ctrl+V', 'Panoya kopyalanıyor…': 'Copying to clipboard…',
  "✓ Dosya panoya kopyalandı — Discord'da": '✓ File copied — paste it in Discord with', 'ile yapıştır': '',
  // ön ayarlar
  'Orijinal kalite': 'Original quality', '🎮 Oyun (Yüksek kalite)': '🎮 Game (High quality)', '🎮 Oyun (Orta kalite)': '🎮 Game (Medium quality)', 'YouTube 1080p60': 'YouTube 1080p60', '120 FPS akıcı': '120 FPS smooth', 'Küçük dosya (HEVC)': 'Small file (HEVC)', '⚡ Anında kes': '⚡ Instant cut',
  '🎵 Sadece ses (MP3)': '🎵 Audio only (MP3)', 'Ön ayarlar': 'Presets', 'Ön ayarları düzenle…': 'Edit presets…', 'Yeni ön ayar oluştur, ayarları değiştir': 'Create presets, change settings',
  'Dışa aktarırken dosya adını sor': 'Ask for a file name on export', 'Açık — her seferinde ad girersin': 'On — you type a name each time', 'Kapalı — ad otomatik verilir': 'Off — the name is automatic',
  'Dışa aktarırken dosya adı sorulacak': 'You will be asked for a file name', 'Dosya adı otomatik verilecek': 'File names will be automatic',
  'Yeni ön ayar': 'New preset', 'Varsayılana döndür': 'Reset to default', 'Bu ayarlarla dışa aktar': 'Export with these settings', 'Bunu kullan': 'Use this', 'Son ön ayar silinemez': "The last preset can't be deleted",
  'Mod': 'Mode', 'H.264': 'H.264', 'H.265 / HEVC': 'H.265 / HEVC', 'Çözünürlük': 'Resolution', 'Kaynak': 'Source', 'Kare hızı (FPS)': 'Frame rate (FPS)', 'Kaynaktan yüksek FPS için': 'When above the source FPS',
  'Kare çoğalt': 'Duplicate frames', 'Harmanla': 'Blend', 'Akıcı ✦': 'Smooth ✦', 'Sıkıştırma': 'Compression', 'Kaliteye göre': 'By quality', 'Hedef boyut': 'Target size', 'Kalite': 'Quality',
  'Maks': 'Max', 'Yüksek': 'High', 'Dengeli': 'Balanced', 'Küçük': 'Small', 'Mini': 'Mini', 'Kodlama hızı': 'Encoding speed', 'Hızlı': 'Fast', 'En iyi sıkıştırma': 'Best compression',
  'Dosya türü': 'File type', 'Sesi normalleştir': 'Normalize audio', 'Video ayarları': 'Video', 'Ses ve dosya': 'Audio & file',
  'Her yerde açılır (Discord, WhatsApp, YouTube, telefon). Önerilen.': 'Plays everywhere (Discord, WhatsApp, YouTube, phones). Recommended.',
  'Aynı kalitede ~%35 daha küçük. Kodlaması daha yavaş; bazı eski cihazlar açamayabilir.': '~35% smaller at the same quality. Slower to encode; some old devices may not play it.',
  'Yeniden kodlamadan kopyalar: saniyeler sürer, kalite kaybı sıfır. Kesimler en yakın anahtar kareye kayabilir; zoom/hız/ses efektleri ve diğer ayarlar uygulanmaz.': 'Copies without re-encoding: takes seconds, zero quality loss. Cuts may snap to the nearest keyframe; zoom/speed/audio effects and other settings are not applied.',
  'Kareler tekrarlanır: hızlı, ama hareket akıcılığı artmaz.': 'Frames are repeated: fast, but motion is not smoother.',
  'Ara kareler komşu karelerin karışımıyla üretilir: biraz daha yumuşak, hızlı harekette hafif bulanıklık.': 'In-between frames are blends of neighbours: a bit smoother, slight blur in fast motion.',
  'Hareket tahminiyle gerçek ara kareler (optik akış). En akıcı ama ÇOK yavaş; hızlı sahnelerde bozulma olabilir.': 'Real in-between frames via motion estimation (optical flow). Smoothest but VERY slow; fast scenes may show artifacts.',
  "Sadece ses dışa aktarılır (video yok). Timeline'daki tüm sesler — videoların sesi ve ses şeritleri — karıştırılır. Yukarıdaki video ayarları uygulanmaz.": 'Exports audio only (no video). All audio on the timeline — video audio and audio lanes — is mixed. Video settings above are not applied.',
  'Tüm sesi aynı yüksekliğe getirir (−14 LUFS, YouTube/Discord seviyesi). Kısık klipler yükselir, bağıranlar kısılır.': 'Brings all audio to the same loudness (−14 LUFS, YouTube/Discord level). Quiet clips get louder, loud ones quieter.',
  'Kaynak çöz.': 'Source res.', 'kaynak': 'source', 'kalite': 'quality', 'maks': 'max', 'yüksek': 'high', 'dengeli': 'balanced', 'küçük': 'small', 'mini': 'mini', 'ses dengeli': 'normalized', 'Kayıpsız · yeniden kodlamaz': 'Lossless · no re-encode',
  // dışa aktarma
  'Dışa aktarılıyor…': 'Exporting…', 'İptal': 'Cancel', 'İptal edildi': 'Cancelled', 'Hazır!': 'Done!', 'Oynat': 'Play', 'Panoya kopyala': 'Copy to clipboard', 'Klasörde göster': 'Show in folder',
  "Discord'a vb. Ctrl+V ile yapıştır": 'Paste into Discord etc. with Ctrl+V', 'Dışa aktarma başarısız': 'Export failed', 'Dışa aktarma başlatılamadı': 'Could not start export', 'Bilinmeyen hata': 'Unknown error',
  'Dosya adı': 'File name', 'Kayıt yeri:': 'Saved to:', 'Her dışa aktarmada sor': 'Ask on every export', 'Anında kes kullanılamıyor': "Instant cut isn't available",
  '⚡ Anında kes, zoom / hız / ses efekti olan klipleri dışa aktaramaz (yeniden kodlamadığı için). Başka bir ön ayar seç ya da efektleri kaldır.': "⚡ Instant cut can't export clips with zoom / speed / audio effects (it doesn't re-encode). Choose another preset or remove the effects.",
  '⚡ Anında kes, zoom / hız / renk / geçiş / ses efekti olan klipleri dışa aktaramaz (yeniden kodlamadığı için). Başka bir ön ayar seç ya da efektleri kaldır.': "⚡ Instant cut can't export clips with zoom / speed / color / transition / audio effects (it doesn't re-encode). Choose another preset or remove the effects.",
  '⚡ Anında kes modunda metin, filigran veya altyazı gömülemez.': "⚡ Instant cut can't burn in text, watermarks or subtitles.",
  '⚡ Anında kes modunda zoom, renk, döndürme, geçiş, hız veya ses efektleri uygulanamaz. Efektli klipler için başka bir ön ayar seçin.': "⚡ Instant cut can't apply zoom, color, rotation, transition, speed or audio effects. Choose another preset for clips with effects.",
  'Sessiz animasyon çıktısı üretir (Discord/forumlar için optimize palet).': 'Exports a silent animation (optimized palette for Discord and forums).',
  'Geçersiz ad: < > : " / \\ | ? * kullanılamaz': 'Invalid name: < > : " / \\ | ? * are not allowed',
  "dosya Geri Dönüşüm Kutusu'na taşınacak.": 'files will be moved to the Recycle Bin.',
  '⏳ Bu dosya şu an dışa aktarılıyor. Onaylarsan dışa aktarma bitince otomatik olarak silinecek.': '⏳ This file is currently exporting. If confirmed, it will be deleted automatically when the export finishes.',
  'Bu dosya dışa aktarma bitince silinmek üzere bekliyor': 'This file is already waiting to be deleted after export',
  'Desteklenen görsel dosyası bulunamadı.': 'Supported image file not found.',
  'Sessizlik tespiti başarısız: ses akışı okunamadı.': 'Silence detection failed: could not read audio stream.',
  'Eksik yükleme verisi.': 'Incomplete upload data.',
  'Geçersiz işlem.': 'Invalid operation.',
  'Proje dosyası bulunamadı.': 'Project file not found.',
  'Geçersiz proje dosyası.': 'Invalid project file.',
  'Medya bulunamadı.': 'Media not found.',
  'Bu dosyada ses akışı yok.': 'This file has no audio stream.',
  'Kare yakalamak için geçerli bir video klibi seçili olmalı.': 'Select a valid video clip to capture a frame.',
  'Ad yok.': 'No name provided.',
  'Bu dosya şu an dışa aktarılıyor veya silinmek üzere bekliyor.': 'This file is currently exporting or waiting to be deleted.',
  'Altyazı dosyası bulunamadı (.srt/.ass/.vtt).': 'Subtitle file not found (.srt/.ass/.vtt).',
  'Windows dışı sistemlerde desteklenmiyor.': 'Not supported on non-Windows systems.',
  "Dışa aktarma bitti — dosya Geri Dönüşüm Kutusu'na taşındı": 'Export finished — file moved to Recycle Bin',
  'Dışa aktarma bitince silinecek': 'Will delete after export',
  'Silinecek · Dışa aktarma bekleniyor': 'Pending delete · Waiting for export',
  '⚡ Anında kes modunda oran "Orijinal" olmalı.': '⚡ Instant cut needs the "Original" aspect ratio.', '⚡ Anında kes, ayrı ses şeridindeki klipleri birleştiremez. Başka bir ön ayar seç.': "⚡ Instant cut can't mix audio lanes. Choose another preset.",
  "Timeline'da video yok — sadece ses MP3 olarak aktarılıyor": 'No video on the timeline — exporting audio only as MP3', 'Birleştiriliyor': 'Merging',
  // genel ayarlar
  'Genel': 'General', 'Dil': 'Language', 'Otomatik': 'Automatic', 'Dışa aktarma': 'Export', 'Kütüphane': 'Library', 'Hakkında': 'About', 'Kaydetme konumu': 'Save location', 'Değiştir': 'Change',
  'Kodlayıcı': 'Encoder', 'İşlemci (CPU) — en iyi kalite': 'Processor (CPU) — best quality', 'NVIDIA GPU (NVENC) — çok hızlı': 'NVIDIA GPU (NVENC) — very fast',
  'Intel GPU (Quick Sync) — hızlı': 'Intel GPU (Quick Sync) — fast', 'AMD GPU (AMF) — hızlı': 'AMD GPU (AMF) — fast', 'Bitince panoya kopyala': 'Copy to clipboard when done',
  'Klasörü izle': 'Watch folder', 'Dosya adını sor': 'Ask for file name', 'Konumu her seferinde sor': 'Ask for location every time', 'Bitince klasörü aç': 'Open folder when done',
  'Son projeyi açılışta geri yükle': 'Restore the last project on startup', 'Varsayılan sıralama': 'Default sort', 'Önbellek': 'Cache', 'Önbelleği temizle': 'Clear cache',
  'Önbellek temizlendi': 'Cache cleared', 'Veri klasörünü aç': 'Open data folder', 'Ön ayarları düzenle': 'Edit presets', 'Sürüm': 'Version', 'Ekran kartı': 'Graphics card', 'Bulunamadı': 'Not found',
  'Dil değişikliği için uygulama yeniden yükleniyor…': 'Reloading the app to change the language…', 'Türkçe': 'Türkçe', 'English': 'English',
  // sunucu mesajları
  'Video süresi okunamadı. Dosya bozuk ya da desteklenmiyor olabilir.': "Couldn't read the video length. The file may be damaged or unsupported.",
  'Bu dosyada video ya da ses akışı yok.': 'This file has no video or audio stream.', "Timeline'daki bir video bulunamadı, projeyi yeniden açın.": 'A video on the timeline was not found; reopen the project.',
  'Çok kısa bir klip var.': 'A clip is too short.', 'Ses şeridindeki bir dosya bulunamadı, projeyi yeniden açın.': 'A file on an audio lane was not found; reopen the project.',
  'Dışa aktarılacak ses yok.': 'There is no audio to export.', "Timeline'da video yok.": 'There is no video on the timeline.', 'Çıkış dosyası kaynak videonun üzerine yazılamaz.': "The output can't overwrite a source video.",
  'Zaten devam eden bir dışa aktarma var.': 'An export is already running.', 'Video bulunamadı.': 'Video not found.', 'Dosya bulunamadı.': 'File not found.', 'Bu adla bir dosya zaten var.': 'A file with this name already exists.',
  'Geçersiz dosya adı. Şu karakterler kullanılamaz: < > : " / \\ | ? *': 'Invalid file name. These characters are not allowed: < > : " / \\ | ? *',
  '⚡ Anında kes modunda zoom, hız ve ses efektleri uygulanamaz. Efektli klipler için başka bir ön ayar seçin.': "⚡ Instant cut can't apply zoom, speed or audio effects. Choose another preset for clips with effects.",
  '⚡ Anında kes, sadece aynı formattaki (kodek/çözünürlük) klipleri birleştirebilir.': '⚡ Instant cut can only join clips with the same format (codec/resolution).',
  "⚡ Anında kes modunda oran 'Orijinal' olmalı.": "⚡ Instant cut needs the 'Original' aspect ratio.", '⚡ Anında kes, ses şeridindeki klipleri birleştiremez. Başka bir ön ayar seçin.': "⚡ Instant cut can't mix audio lanes. Choose another preset.",
  'FFmpeg bulunamadı.': 'FFmpeg not found.',
  // kısayol listesi
  'Oynat / durdur': 'Play / pause', 'Kare kare': 'Frame by frame', '1 saniye': '1 second', 'Önceki / sonraki klip': 'Previous / next clip', 'İmleçten böl': 'Split at playhead',
  'Solunu / sağını kırp': 'Trim left / right', 'Seçili klibi sil': 'Delete selected clip', 'Sesi alt şeride ayır': 'Detach audio to a lane', 'Geri al / yinele': 'Undo / redo', 'Döngü': 'Loop',
  'Önizleme sesi': 'Preview audio', 'Timeline yakınlaştır': 'Zoom timeline', 'Ctrl+tekerlek, + −, 0': 'Ctrl+wheel, + −, 0', 'Kadraj zoom (%10 / Shift %1)': 'Frame zoom (10% / Shift 1%)',
  'Önizlemede tekerlek': 'Wheel over preview', 'Klasör aç / dosya ekle': 'Open folder / add files', 'Dışa aktar': 'Export', 'Şeritleri dikey kaydır': 'Scroll lanes vertically', 'Shift+tekerlek': 'Shift+wheel',
  'Ayarlar (Ctrl+,)': 'Settings (Ctrl+,)', 'Ön ayarı değiştir': 'Change preset',
  'Ekran kartı bulunduğunda otomatik seçilir.': 'The graphics card is picked automatically when available.',
  'Ekran kartı kodlayıcısı yok (NVIDIA için sürücü 610+ gerekir).': 'No graphics card encoder (NVIDIA needs driver 610+).',
  "Discord'a Ctrl+V ile yapıştır": 'Paste into Discord with Ctrl+V', '(yeni klip bildirimi)': '(new clip notification)',
  'Tümünü seç (Ctrl+A)': 'Select all (Ctrl+A)', 'Geçersiz dosya': 'Invalid file',
  // v2 + modüler eklemeler
  'Katmanlar': 'Overlays', 'Kuyruk': 'Queue',
  'Proje aç (Ctrl+Shift+O)': 'Open project (Ctrl+Shift+O)', 'Projeyi kaydet (Ctrl+S)': 'Save project (Ctrl+S)',
  'Metin, filigran ve altyazı': 'Text, watermark & subtitles', 'Toplu dışa aktarma kuyruğu': 'Batch export queue',
  'Kare yakala — PNG (Ctrl+Shift+S)': 'Capture frame — PNG (Ctrl+Shift+S)',
  'İşaretçi ekle (N)': 'Add marker (N)', 'Sessizlikleri tespit et ve kes': 'Detect & cut silences',
  'Renk ve döndürme': 'Color & transform', 'Parlaklık': 'Brightness', 'Kontrast': 'Contrast',
  'Doygunluk': 'Saturation', 'Keskinlik': 'Sharpen', '90° Döndür': 'Rotate 90°',
  'Yatay çevir': 'Flip H', 'Dikey çevir': 'Flip V', 'Sıfırla': 'Reset',
  'Geçiş efekti (önceki klipten)': 'Transition (from previous clip)', 'Tür': 'Type',
  'Yok': 'None', 'Yumuşak (Fade)': 'Crossfade', 'Siyaha geç': 'Fade to black',
  'Kaydır ←': 'Slide ←', 'Kaydır →': 'Slide →', 'Sil ←': 'Wipe ←', 'Çözül': 'Dissolve', 'Daire aç': 'Circle open',
  'Geçiş süresi': 'Duration',
  'Ses temizleme ve efektler': 'Audio cleanup & effects',
  'Gürültü azalt (FFmpeg)': 'Noise reduction (FFmpeg)', 'Ses kompresörü': 'Audio compressor',
  'Otomatik kısma (Auto-Duck)': 'Auto-duck video audio',
  'Sessizlikleri tespit et': 'Detect silences', 'Sessizlikleri kes': 'Cut silences',
  'Metin': 'Text', 'Filigran (PNG)': 'Watermark (PNG)', 'Altyazı (.srt)': 'Subtitles (.srt)',
  'Metin ekle': 'Add text', 'Görsel seç': 'Pick image', 'Altyazı seç': 'Pick subtitle',
  'Kuyruğa ekle': 'Add to queue', 'İşaretçilere göre toplu ekle': 'Batch enqueue by markers',
  'Temizle': 'Clear', 'Tümünü iptal et': 'Cancel all', 'Bekliyor': 'Queued', 'Çalışıyor': 'Running',
  'Tamamlandı': 'Done', 'Kare yakalandı': 'Frame captured', 'Proje kaydedildi': 'Project saved',
  'Proje yüklendi': 'Project loaded', 'İşaretçi eklendi': 'Marker added',
  '🎞 GIF (Optimize)': '🎞 GIF (Optimized)', '🖼 WebP (Animasyon)': '🖼 WebP (Animated)',
  '🎞 GIF': '🎞 GIF', '🖼 WebP': '🖼 WebP',
  'Windows entegrasyonu': 'Windows integration',
  'Sağ tık menüsü ve .snipwave ilişkisi': 'Explorer context menu & .snipwave association',
  '"Snipwave ile Düzenle" kısayolunu ekler ve .snipwave dosyalarını çift tıkla açar': 'Adds "Edit with Snipwave" to Explorer and opens .snipwave files on double-click',
  'Aktif': 'Active', 'Ekle': 'Install',
  'Windows sağ tık menüsü eklendi': 'Windows context menu installed',
  'Windows sağ tık menüsü kaldırıldı': 'Windows context menu removed',
  'Silinecek · Export bekleniyor': 'Pending delete · Export running',
  'Export bitince silinecek': 'Will delete after export',
  'Sırada…': 'Queued…',
  'Arka planda dışa aktarma başlatıldı': 'Background export started',
  'Silme iptal edildi': 'Deletion cancelled',
  'Bu dosya dışa aktarma bitince silinmek üzere zaten bekliyor': 'This file is already waiting to be deleted after export',
  'Enter ile onayla': 'Press Enter to confirm',
  'Canlı ses seviyesi (VU / dB)': 'Live audio level (VU / dB)',
  'Clipping göstergesi (sıfırlamak için tıkla)': 'Clipping indicator (click to reset)',
  'Önizleme': 'Preview',
  'Önizleme kalitesi (dışa aktarmayı etkilemez)': 'Preview quality (does not affect export)',
  'Önizleme sesi (dışa aktarmayı etkilemez)': 'Preview volume (does not affect export)',
  '480p (Hızlı)': '480p (Fast)', '360p (Ultra Hızlı)': '360p (Ultra Fast)',
  'Dosyayı aç': 'Open file', 'Kopyala': 'Copy', 'Şuraya kaydedildi': 'Saved to',
  'Doğal': 'Natural', 'Canlı': 'Vivid', 'Sinematik': 'Cinematic', 'Siyah-Beyaz': 'B&W', 'Sıcak': 'Warm',
  'Hızlı görünümler': 'Quick looks', 'Özel hız': 'Custom speed', 'Zaman aralığı': 'Trim range', 'Başlangıç': 'In', 'Bitiş': 'Out',
  'Klip sesi (dışa aktarmaya uygulanır)': 'Clip volume (applies to export)', 'Hızlı kısayollar': 'Quick shortcuts',
  'Önizleme kalitesi': 'Preview quality', 'Şeritler': 'Tracks', 'Şerit yüksekliklerini sıfırla': 'Reset track heights',
  'Sürükleyerek yüksekliği ayarla · çift tık: sıfırla': 'Drag to resize height · double-click: reset',
  'Mikrofon sesi': 'Microphone', 'Mikrofon': 'Mic', 'MİKROFON SESİ': 'MICROPHONE',
  'ÇOKLU SEÇİM': 'MULTI-SELECT', 'seçili': 'selected', 'klip seçildi': 'clips selected', 'klip silindi': 'clips deleted', 'klip çoğaltıldı': 'clips duplicated',
  'Buradan oynat': 'Play from here', 'Seçimi temizle': 'Clear selection', 'Seçilenleri sil': 'Delete selected', 'Tümünü seç': 'Select all', 'İmleci buraya taşı': 'Move playhead here',
  'Çoklu seçim': 'Multi-select', 'Sürükle / Ctrl+Tık / Shift+Tık': 'Drag / Ctrl+Click / Shift+Click',
  'dosya seçili': 'files selected', 'dosya seçildi': 'files selected', 'dosya silinsin mi?': 'files deleted?',
  "Seçilenleri timeline'a ekle": 'Add selected to timeline', "dosya timeline'a eklendi": 'files added to timeline',
  'Sürükleyerek ses seviyesini ayarla · çift tık: %100': 'Drag to adjust volume · double-click: 100%', 'Ses seviyesi %100': 'Volume reset to 100%',
  'Renk teması': 'Color theme', 'Arayüz renk temasını anında değiştirir': 'Changes the interface color theme immediately',
  'Varsayılan (Snipwave)': 'Default (Snipwave)', 'Tema': 'Theme',
  'Kesilmiş klipleri birleştir (J)': 'Merge cut clips (J)', 'Kesilmiş klipleri birleştir': 'Merge cut clips',
  'Seçilen klipleri birleştir (J)': 'Merge selected clips (J)', 'Önceki kliple birleştir': 'Merge with previous clip',
  'Sonraki kliple birleştir (J)': 'Merge with next clip (J)', 'Önceki sesle birleştir': 'Merge with previous audio',
  'Sonraki sesle birleştir (J)': 'Merge with next audio (J)', 'Klipler birleştirildi': 'Clips merged',
  'Klipler birleştirildi (aradaki kesik kısım geri eklendi)': 'Clips merged (cut gap restored)', 'Ses klipleri birleştirildi': 'Audio clips merged',
  'Birleştirmek için aynı videonun ardışık kesilmiş parçalarını seçin': 'Select adjacent cut segments of the same video to merge',
  'Canlı ses ölçeri göster/gizle': 'Show/hide live audio meter', 'Canlı ses ölçeri gizle': 'Hide live audio meter',
  'Canlı ses ölçeri göster': 'Show live audio meter', 'Canlı ses ölçer açıldı': 'Live audio meter shown', 'Canlı ses ölçer gizlendi': 'Live audio meter hidden',
  'bildirim': 'notifications', 'dışa aktarma': 'exports', 'Bildirimleri göster': 'Show notifications', 'Bildirimleri küçült': 'Minimize notifications',
  'Bitenleri temizle': 'Clear finished', 'Bildirimleri sil': 'Delete notifications', 'Bildirimi sil': 'Delete notification', 'Bildirimler silindi': 'Notifications deleted',
  'medya dosyası': 'media files', 'alt klasör': 'subfolders',
  'Mavi': 'Blue', 'Varsayılan mavi': 'Default blue', 'Snipwave mavisi': 'Snipwave blue', 'Gri': 'Gray', 'Varsayılan tema': 'Default theme', 'Yumuşak koyu gri': 'Soft dark gray',
  'Okyanus': 'Ocean', 'Derin camgöbeği': 'Deep cyan', 'Mor': 'Purple', 'Klasik Snipwave moru': 'Classic Snipwave purple', 'Orijinal Snipwave teması': 'Original Snipwave theme',
  'Dosyayı sil': 'Delete file', 'Bildirimleri temizle': 'Clear notifications',
  'Gürültü kapısı (Noise Gate)': 'Noise Gate', 'Konuşulmadığında klavye/fan sesini keser': 'Cuts keyboard/fan noise when silent',
  'Kapı eşiği': 'Gate threshold', 'Hafif': 'Light', 'Orta': 'Medium', 'Güçlü': 'Strong',
  '⇄ Yatay çevir': '⇄ Flip H', '⇅ Dikey çevir': '⇅ Flip V', 'Konuşurken video sesini kısar': 'Ducks video audio while speaking',
  'Eşik (dB)': 'Threshold (dB)', 'En az süre (sn)': 'Min duration (s)', 'Analiz için "Tara"ya bas.': 'Click "Scan" to analyze.',
  'Ses analiz ediliyor…': 'Analyzing audio…', 'Seçili aralıkta sessizlik bulunamadı.': 'No silences found in the selected range.',
  'Tara': 'Scan', 'Tüm klip sessiz — kesilemedi': 'Entire clip is silent — could not cut', 'Önce bir klip seçin': 'Select a clip first',
  "Önce timeline'a bir video ekleyin": 'Add a video to the timeline first', 'Başlık veya açıklama metni…': 'Title or caption text…',
  'Yazı boyutu': 'Font size', 'Renk': 'Color', 'Yatay konum (%)': 'Horizontal position (%)', 'Dikey konum (%)': 'Vertical position (%)',
  'Başlangıç (sn)': 'Start (s)', 'Bitiş (sn)': 'End (s)', 'tümü': 'all', 'Koyu arka plan': 'Dark background',
  'Henüz metin katmanı yok.': 'No text overlays yet.', 'PNG/WebP logo veya filigran ekleyin.': 'Add a PNG/WebP logo or watermark.',
  'Boyut': 'Size', 'Opaklık': 'Opacity', 'Henüz filigran eklenmedi.': 'No watermarks added yet.',
  'Henüz .srt/.ass/.vtt altyazı dosyası yüklenmedi.': 'No .srt/.ass/.vtt subtitle file loaded yet.',
  'Metin boş olamaz': 'Text cannot be empty', 'İşaretçi silindi': 'Marker deleted', 'Şerit yükseklikleri sıfırlandı': 'Track heights reset',
  'Kuyruk boş. Mevcut kurguyu veya işaretçiler arası bölümleri ekleyebilirsin.': 'Queue is empty. Add the current edit or marker segments.',
  'Projeyi kaydet / aç': 'Save / open project', 'Kare yakala (PNG)': 'Capture frame (PNG)', 'İşaretçi ekle': 'Add marker',
  'Varsayılan': 'Default', 'Monokrom': 'Monochrome', 'Grafit': 'Graphite', 'Taş': 'Stone', 'Adaçayı': 'Sage', 'Karbon': 'Carbon',
  'Orijinal Snipwave': 'Original Snipwave', 'Sade nötr tonlar': 'Clean neutral tones', 'Mat koyu gri': 'Matte dark gray', 'Sıcak koyu taş': 'Warm dark stone',
  'Dingin mat yeşil': 'Calm matte green', 'Derin saf siyah': 'Deep pure black',
  'Tema, dil ve başlangıç tercihleri': 'Theme, language & startup preferences', 'Kayıt klasörü, donanım hızlandırma ve çıktı seçenekleri': 'Save folder, hardware acceleration & output options',
  'Klasör izleme, sıralama ve önbellek yönetimi': 'Folder watching, sorting & cache management', 'Düzenlemeyi hızlandıran klavye kısayolları': 'Keyboard shortcuts to speed up editing',
  'Sürüm bilgileri ve sistem durumu': 'Version info & system status', 'Görünüm': 'Appearance', 'Tercihler': 'Preferences', 'Sistem': 'System',
  'Konum ve kodlayıcı': 'Location & encoder', 'Dışa aktarma davranışı': 'Export behavior', 'Klasör ve görünüm': 'Folder & view', 'Depolama': 'Storage',
  'Değişiklikler otomatik kaydedilir': 'Changes are saved automatically', 'Kısayol ara…': 'Search shortcuts…', 'Eşleşen kısayol yok': 'No matching shortcuts',
  'Görüntü ve Zoom': 'Picture & Zoom', 'Geçiş efekti': 'Transition', 'Ses seviyesi ve solma': 'Volume & Fade',
  'Ayrık': 'Detached', 'Discord (10 MB)': 'Discord (10 MB)', 'YouTube (1080p60)': 'YouTube (1080p60)', 'Shorts / Reels (9:16)': 'Shorts / Reels (9:16)',
  'Silinecek': 'Pending delete', 'Dışa aktarma devam ediyor': 'Export in progress',
  'Uygulamayı şimdi kapatırsan devam eden dışa aktarma iptal edilecek.': 'Closing now will cancel the ongoing export.',
  'Bekle, kapatma': 'Keep exporting', 'Yine de kapat': 'Close anyway',
  'Dışa aktarma tamamlandı — güvenle kapatabilirsin': 'Export finished — you can safely close now',
  // eksik medya yeniden bağlama & altyazı stili
  'Eksik dosyalar bulundu': 'Missing files found',
  'Projedeki bazı medya dosyaları eski konumlarında bulunamadı. Yeniden bağlayabilir veya eksiklerle devam edebilirsin.': 'Some media files in this project could not be found at their saved locations. You can relink them or continue without them.',
  'Otomatik bul': 'Auto locate', 'Dosya seç': 'Browse', 'Bağlandı': 'Relinked', 'Aranıyor…': 'Searching…',
  'Bulunamadı — elle seçebilirsin': 'Not found — pick manually',
  'Eksiklerle devam et': 'Continue with available', 'Projeyi aç': 'Open project',
  'Video klibi': 'Video clip', 'Ses klibi': 'Audio clip', 'Filigran': 'Watermark', 'Altyazı': 'Subtitle',
  '.ass dosyaları kendi stilini korur.': '.ass files preserve their native styling.',
  // otomatik güncelleme
  'Yeni sürüm': 'New version', 'Yeni sürüm mevcut': 'New version available',
  'Güncelle': 'Update', 'Daha sonra': 'Later', 'Güncellemeler': 'Updates',
  'Güncellemeleri denetle': 'Check for updates', 'Güncellemeler denetleniyor…': 'Checking for updates…',
  'GitHub Releases üzerinden otomatik denetlenir': 'Checked automatically via GitHub Releases',
  'Güncelleme indiriliyor…': 'Downloading update…',
  'Güncelleme indirildi ve uygulamaya hazır.': 'Update downloaded and ready to install.',
  'Güncelleme uygulanıyor, Snipwave yeniden başlatılıyor…': 'Applying update, restarting Snipwave…',
  'Kur ve yeniden başlat': 'Install & restart', 'Klasöre kaydet': 'Save to folder',
  "GitHub'da gör": 'View on GitHub', 'Güncel': 'Up to date',
};

export const EN_PATTERNS = [
  [/^Eklendi: (.+) — (\d+) ses izi ayrı katmanlarda$/, 'Added: $1 — $2 audio tracks on separate layers'],
  [/^Eklendi: (.+)$/, 'Added: $1'], [/^Ses şeridine eklendi: (.+)$/, 'Added to audio lane: $1'], [/^Klasör açıldı: (.+)$/, 'Folder opened: $1'],
  [/^"(.+)" klasörü aranıyor…$/, 'Looking for folder "$1"…'], [/^"(.+)" açılıyor…$/, 'Opening "$1"…'], [/^"(.+)" kopyalanıyor…$/, 'Copying "$1"…'],
  [/^"(.+)" açılamadı$/, 'Couldn\'t open "$1"'], [/^"(.+)" desteklenmiyor$/, '"$1" is not supported'],
  [/^"(.+)" klasörünü bilgisayarda otomatik bulamadım\. (.+)$/, 'I couldn\'t find the folder "$1" automatically. Pick it once in the folder dialog and it will be added to the library.'],
  [/^"(.+)" tarayıcıda önizlenemiyor, önizleme kopyası hazırlanıyor…$/, '"$1" can\'t be previewed directly; preparing a preview copy…'],
  [/^(\d+) video içe aktarıldı$/, '$1 files imported'], [/^Önceki proje geri yüklendi \((\d+) klip(?:, (\d+) ses)?\)$/, (m, a, b) => `Previous project restored (${a} clips${b ? ', ' + b + ' audio' : ''})`],
  [/^(\d+) klip(?: · (\d+) ses)? · (.+)$/, (m, a, b, c) => `${a} clip${a === '1' ? '' : 's'}${b ? ' · ' + b + ' audio' : ''} · ${c}`],
  [/^Oran (.+) yapıldı — kadrajı önizlemede sürükleyerek ayarla$/, 'Aspect set to $1 — drag in the preview to frame'],
  [/^(.+) ekran kartı bulundu — dışa aktarma GPU ile hızlanacak$/, '$1 graphics card found — exports will use the GPU'],
  [/^Bu video timeline'da (\d+) yerde kullanılıyor; oradan da kaldırılacak\.$/, 'This video is used $1 times on the timeline; it will be removed there too.'],
  [/^Bu videoda (\d+) ses izi var \(ör\. oyun \+ mikrofon\)\. (.+)$/, 'This video has $1 audio tracks (e.g. game + mic). The other tracks are on their own layers; set each level separately.'], [/^Ses (\d+)$/, 'Audio $1'], [/^Ses izi (\d+)$/, 'Track $1'], [/^SES İZİ (\d+)$/, 'TRACK $1'], [/^iz (\d+)\/(\d+)$/, 'track $1/$2'],
  [/^Video sesi · (.+)$/, 'Video audio · $1'], [/^🎙 iz (\d+) · (.+)$/, '🎙 track $1 · $2'], [/^Parça (\d+)\/(\d+)$/, 'Part $1/$2'],
  [/^Bu projede (.+)$/, 'This project: $1'], [/^Sadece ses · (.+)$/, (m, a) => 'Audio only · ' + a.replace('(kayıpsız)', '(lossless)')], [/^(.+) dosyası$/, '$1 file'],
  [/^Bugün (.+)$/, 'Today $1'], [/^Dün (.+)$/, 'Yesterday $1'], [/^Video şeridinde sadece ses dosyası olamaz: (.+)$/, 'An audio-only file cannot go on the video lane: $1'],
  [/^Ses şeridindeki dosyada ses yok: (.+)$/, 'The file on the audio lane has no audio: $1'], [/^Klasör bulunamadı: (.+)$/, 'Folder not found: $1'],
  [/^Panoya kopyalanamadı: (.*)$/, 'Could not copy to clipboard: $1'], [/^Dosya silinemedi \(başka bir program kullanıyor olabilir\)\.([\s\S]*)$/, 'Could not delete the file (another program may be using it).$1'],
  [/^hız (.+)$/, 'speed $1'], [/^kalan ~(.+)$/, '~$1 left'],
  [/^✓ Kaynak (\d+) fps — (.+)× ağır çekim akıcı görünür\.$/, '✓ Source $1 fps — $2× slow motion will look smooth.'],
  [/^Kaynak (\d+) fps; ağır çekim biraz takılabilir\.$/, 'Source $1 fps; slow motion may appear slightly choppy.'],
  [/^Kayıt yeri: (.+)$/, 'Save location: $1'],
  [/^Kare yakalanamadı: (.*)$/, 'Could not capture frame: $1'],
  [/^İçe aktarılamadı: (.*)$/, 'Could not import: $1'],
  [/^(\d+) ön ayar içe aktarıldı$/, '$1 preset(s) imported'],
  [/^Proje kaydedildi: (.+)$/, 'Project saved: $1'],
  [/^Proje yüklendi: (.+)$/, 'Project loaded: $1'],
  [/^İşaretçi eklendi \((.+)\)$/, 'Marker added ($1)'],
  [/^Kuyruk \((\d+)\)$/, 'Queue ($1)'],
  [/^İşaretçilere göre toplu ekle \((\d+)\)$/, 'Batch enqueue by markers ($1)'],
  [/^(\d+) bölüm kuyruğa eklendi$/, '$1 segments added to queue'],
  [/^(\d+) sessiz aralık bulundu \(toplam ([\d.]+) sn\)$/, '$1 silent segments found (total $2 s)'],
  [/^(\d+) sessizlik kesildi$/, '$1 silences cut'],
  [/^(\d+) dosya Geri Dönüşüm Kutusu'na taşındı$/, '$1 files moved to Recycle Bin'],
  [/^(\d+) dosya dışa aktarma bitince silinecek$/, '$1 files will delete after export'],
  [/^(\d+) dosya silindi · (\d+) dosya dışa aktarma bitince silinecek$/, '$1 deleted · $2 will delete after export'],
  [/^Dışa aktarma bitince silinecek: (.+)$/, 'Will delete after export: $1'],
  [/^Seçilenlerden bazıları timeline'da \((\d+) klip\) kullanılıyor; oradan da kaldırılacak\.$/, 'Some selected files are used on the timeline ($1 clips) and will be removed there too.'],
  [/^⏳ (\d+) dosya şu an dışa aktarılıyor\. Dışa aktarma bitince otomatik silinecek\.$/, '⏳ $1 file(s) are currently exporting and will be deleted automatically when done.'],
  [/^↻ 90° \((\d+)°\)$/, '↻ Rotate 90° ($1°)'],
  [/^\((\d+) satır\)$/, '($1 cues)'],
  [/^([+\-]?\d+(?:\.\d+)?) sn$/, '$1 s'],
  [/^Sil \((\d+)\)$/, 'Delete ($1)'],
  [/^Snipwave güncel \(v(.+)\)$/, 'Snipwave is up to date (v$1)'],
  [/^Yeni sürüm kaydedildi: (.+)$/, 'New version saved: $1'],
];

const EN_FRAG = [
  ['Kaynak çöz.', 'Source res.'], ['kaynak fps', 'source fps'], ['maks kalite', 'max quality'], ['yüksek kalite', 'high quality'], ['dengeli kalite', 'balanced quality'],
  ['küçük kalite', 'small quality'], ['mini kalite', 'mini quality'], ['ses dengeli', 'normalized'], ['Kayıpsız · yeniden kodlamaz', 'Lossless · no re-encode'],
  ['(kayıpsız)', '(lossless)'],
];

export function t(s) {
  if (LANG !== 'en' || typeof s !== 'string') return s;
  const k = s.trim();
  if (!k) return s;
  let r = EN[k];
  if (r === undefined) {
    for (const [re, rep] of EN_PATTERNS) if (re.test(k)) { r = k.replace(re, rep); break; }
  }
  if (r === undefined && k.includes(' · ')) {
    let x = k; for (const [a, b] of EN_FRAG) x = x.split(a).join(b);
    if (x !== k) r = x;
  }
  if (r === undefined) return s;
  return s.replace(k, r);
}

const TR_CHARS = /[A-Za-zÇĞİÖŞÜçğıöşü]/;
function trAttrs(el) {
  for (const a of ['title', 'data-tip', 'placeholder', 'aria-label']) {
    const v = el.getAttribute(a); if (v) { const r = t(v); if (r !== v) el.setAttribute(a, r); }
  }
}

export function trNode(n) {
  if (!n) return;
  if (n.nodeType === 3) {
    const v = n.nodeValue;
    if (v && TR_CHARS.test(v)) { const r = t(v); if (r !== v) n.nodeValue = r; }
  } else if (n.nodeType === 1) {
    if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE') return;
    trAttrs(n);
    if (n.tagName === 'CANVAS' || n.tagName === 'VIDEO') return;
    for (const c of n.childNodes) trNode(c);
  }
}

export function initI18n() {
  if (typeof window !== 'undefined') window.trNode = trNode;
  if (LANG === 'en' && typeof document !== 'undefined' && document.body) {
    trNode(document.body);
    new MutationObserver(ms => {
      for (const m of ms) {
        if (m.type === 'characterData') trNode(m.target);
        else if (m.type === 'attributes') trAttrs(m.target);
        else m.addedNodes.forEach(trNode);
      }
    }).observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['title', 'data-tip', 'placeholder', 'aria-label'],
    });
  }
}
