/* =========================================================
   KING Download Manager
   glass UI · download queue · local cloud vault · Chrome hand-off
   ========================================================= */

(() => {
  'use strict';

  /* ---------------- config ---------------- */

  const QUOTA_BYTES = 512 * 1024 * 1024;   // soft visual quota for the vault
  const MAX_ACTIVE = 2;                    // simultaneous downloads
  const DB_NAME = 'king-download-manager';
  const DB_STORE = 'blobs';

  // Optional CORS proxy for real cross-origin downloads, e.g.:
  // const CORS_PROXY = 'https://corsproxy.io/?url=';
  const CORS_PROXY = '';

  const LS = {
    items: 'kingdm.items.v1',
    cloud: 'kingdm.cloud.v1',
    stats: 'kingdm.stats.v1',
    prefs: 'kingdm.prefs.v1'
  };

  const DEMO_MB = [7.2, 10.4, 14.6, 19.8];

  const sameOrigin = /^https?:$/.test(location.protocol) ? location.origin : '';
  const SAMPLE_LINKS = [
    ...(sameOrigin ? [
      `${sameOrigin}/demo/sample.apk`,
      `${sameOrigin}/demo/sample.zip`,
      `${sameOrigin}/demo/sample.docx`,
      `${sameOrigin}/demo/sample.xlsx`,
      `${sameOrigin}/demo/sample.pptx`,
      `${sameOrigin}/demo/sample.pdf`,
      `${sameOrigin}/demo/sample.mp4`,
      `${sameOrigin}/demo/sample.mp3`,
      `${sameOrigin}/demo/sample.jpg`,
      `${sameOrigin}/demo/sample.7z`,
      `${sameOrigin}/demo/sample.rar`,
      `${sameOrigin}/demo/sample.exe`
    ] : []),
    'https://cdn.example.com/apps/king-player-3.4.1.apk',
    'https://dl.example.net/apps/photo-editor-pro.apk',
    'https://files.example.org/office/company-contract.docx',
    'https://files.example.org/office/sales-2026.xlsx',
    'https://files.example.org/office/product-deck.pptx',
    'https://files.example.org/packs/music-pack-vol2.zip',
    'https://files.example.org/packs/archive-backup.7z',
    'https://files.example.org/packs/photo-pack.rar',
    'https://files.example.org/packs/source.tar.gz',
    'https://media.example.com/videos/movie-trailer-4k.mp4',
    'https://media.example.com/audio/podcast-episode-1.mp3',
    'https://media.example.com/images/wallpaper-4k.jpg',
    'https://cdn.io/manuals/king-manual-2026.pdf',
    'https://cdn.io/tools/installer.exe'
  ];

  /* ---------------- tiny helpers ---------------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const els = {};

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const randomBetween = (a, b) => a + Math.random() * (b - a);
  const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  const ICON = {
    pause: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8.5 5.6v12.8L19 12 8.5 5.6Z" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    retry: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5V10H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 17.5a3.6 3.6 0 0 1-.35-7.2A5 5 0 0 1 16.6 8a4.3 4.3 0 0 1 .15 9.5H7Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    chrome: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 18.5V20h14v-1.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15M9.5 7V5h5v2m-7.5 0 .8 12h8.4l.8-12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/><path d="M12 11v5.5M12 8h.01" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4.5 21 20H3L12 4.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.5h.01" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/><path d="m9 9 6 6m0-6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
  };

  const TYPE_GROUPS = {
    apk: 'apk apks xapk apkm aab ipa',
    zip: 'zip zipx rar 7z tar gz tgz bz2 tbz2 xz txz zst lz lzma cab arj lha lzh ace apkg jar war ear crx xpi vsix nupkg whl gem',
    disk: 'iso img dmg vhd vhdx vmdk vdi',
    video: 'mp4 m4v mkv mov webm avi flv wmv mpg mpeg mpe mpv m2ts mts ts vob ogv 3gp 3g2 asf rm rmvb divx xvid f4v hevc h264 h265 av1 mxf swf',
    audio: 'mp3 wav flac m4a aac ogg oga opus wma aiff aif alac ape mid midi amr ac3 dts mka ra au caf weba',
    image: 'jpg jpeg jpe jfif png gif webp svg bmp tif tiff ico heic heif avif raw cr2 cr3 nef arw dng orf rw2 psd ai eps xcf tga ppm pgm pbm',
    pdf: 'pdf',
    doc: 'doc docx docm dot dotx dotm xls xlsx xlsm xlsb xlt xltx xltm ppt pptx pptm pps ppsx ppsm pot potx potm odt ods odp rtf txt csv tsv md markdown tex pages numbers key wps wpd vsd vsdx mpp msg one onetoc2 xps oxps pub log',
    ebook: 'epub mobi azw azw3 fb2 djvu chm',
    code: 'html htm css scss sass less js mjs cjs ts tsx jsx json xml yaml yml toml ini cfg conf env py rb php java kt kts c h cpp cc cxx hpp hh cs go rs swift m mm pl lua r sql sh bash zsh fish ps1 psm1 bat cmd vbs vbe',
    exe: 'exe msi msix msixbundle appx appxbundle com scr cpl msc reg dll sys drv ocx run pkg mpkg deb rpm',
    font: 'ttf otf ttc woff woff2 eot fon fnt',
    db: 'db db3 sqlite sqlite3 mdb accdb dbf parquet avro orc',
    other: 'bin dat bak tmp'
  };

  const TYPE_MAP = Object.entries(TYPE_GROUPS).reduce((map, [type, list]) => {
    list.split(/\s+/).forEach((ext) => {
      if (ext) map[ext] = type;
    });
    return map;
  }, {});

  const MIME_GROUPS = {
    'application/vnd.android.package-archive': 'apk apks xapk apkm aab ipa',
    'application/zip': 'zip zipx jar war ear apkg crx xpi vsix nupkg whl gem',
    'application/x-rar-compressed': 'rar',
    'application/vnd.rar': 'rar',
    'application/x-7z-compressed': '7z',
    'application/gzip': 'gz tgz',
    'application/x-gzip': 'gz tgz',
    'application/x-tar': 'tar',
    'application/x-bzip2': 'bz2 tbz2',
    'application/x-xz': 'xz txz',
    'application/zstd': 'zst',
    'application/x-lzma': 'lz lzma',
    'application/x-cab': 'cab',
    'application/x-arj': 'arj',
    'application/x-lzh-compressed': 'lha lzh',
    'application/x-ace-compressed': 'ace',
    'application/x-iso9660-image': 'iso',
    'application/x-apple-diskimage': 'dmg',
    'application/x-raw-disk-image': 'img',
    'application/x-vhd': 'vhd vhdx',
    'application/x-vmdk': 'vmdk',
    'application/x-virtualbox-vdi': 'vdi',
    'application/pdf': 'pdf',
    'application/msword': 'doc dot',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.template': 'dotx',
    'application/vnd.ms-word.document.macroenabled.12': 'docm',
    'application/vnd.ms-word.template.macroenabled.12': 'dotm',
    'application/vnd.ms-excel': 'xls xlt',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.template': 'xltx',
    'application/vnd.ms-excel.sheet.macroenabled.12': 'xlsm',
    'application/vnd.ms-excel.sheet.binary.macroenabled.12': 'xlsb',
    'application/vnd.ms-excel.template.macroenabled.12': 'xltm',
    'application/vnd.ms-powerpoint': 'ppt pot pps',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'application/vnd.openxmlformats-officedocument.presentationml.slideshow': 'ppsx',
    'application/vnd.openxmlformats-officedocument.presentationml.template': 'potx',
    'application/vnd.ms-powerpoint.presentation.macroenabled.12': 'pptm',
    'application/vnd.ms-powerpoint.slideshow.macroenabled.12': 'ppsm',
    'application/vnd.ms-powerpoint.template.macroenabled.12': 'potm',
    'application/vnd.oasis.opendocument.text': 'odt',
    'application/vnd.oasis.opendocument.spreadsheet': 'ods',
    'application/vnd.oasis.opendocument.presentation': 'odp',
    'application/rtf': 'rtf',
    'text/plain': 'txt log',
    'text/csv': 'csv',
    'text/tab-separated-values': 'tsv',
    'text/markdown': 'md markdown',
    'text/html': 'html htm',
    'text/css': 'css',
    'text/javascript': 'js mjs cjs',
    'application/javascript': 'js mjs cjs',
    'application/json': 'json',
    'application/xml': 'xml',
    'text/xml': 'xml',
    'application/x-yaml': 'yaml yml',
    'text/yaml': 'yaml yml',
    'application/toml': 'toml',
    'application/x-sh': 'sh bash zsh',
    'application/x-httpd-php': 'php',
    'application/x-python-code': 'py',
    'application/typescript': 'ts tsx',
    'video/mp4': 'mp4',
    'video/x-m4v': 'm4v',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
    'video/x-matroska': 'mkv',
    'video/x-msvideo': 'avi',
    'video/x-flv': 'flv',
    'video/x-ms-wmv': 'wmv',
    'video/mpeg': 'mpg mpeg mpe',
    'video/ogg': 'ogv',
    'video/3gpp': '3gp',
    'video/3gpp2': '3g2',
    'video/mp2t': 'ts m2ts mts',
    'video/mxf': 'mxf',
    'application/x-shockwave-flash': 'swf',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/wav': 'wav',
    'audio/flac': 'flac',
    'audio/ogg': 'ogg oga opus',
    'audio/aac': 'aac',
    'audio/webm': 'weba',
    'audio/x-ms-wma': 'wma',
    'audio/aiff': 'aiff aif',
    'audio/midi': 'mid midi',
    'audio/x-ape': 'ape',
    'image/jpeg': 'jpg jpeg jpe jfif',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/bmp': 'bmp',
    'image/tiff': 'tif tiff',
    'image/x-icon': 'ico',
    'image/heic': 'heic',
    'image/heif': 'heif',
    'image/avif': 'avif',
    'image/vnd.adobe.photoshop': 'psd',
    'font/ttf': 'ttf',
    'font/otf': 'otf',
    'font/woff': 'woff',
    'font/woff2': 'woff2',
    'application/vnd.ms-fontobject': 'eot',
    'application/vnd.sqlite3': 'sqlite sqlite3 db',
    'application/x-msaccess': 'mdb accdb',
    'application/x-dbf': 'dbf',
    'application/vnd.apache.parquet': 'parquet',
    'application/avro': 'avro',
    'application/vnd.apache.orc': 'orc',
    'application/x-msi': 'msi',
    'application/x-msdownload': 'exe com scr',
    'application/vnd.microsoft.portable-executable': 'exe dll sys',
    'application/vnd.ms-appx': 'appx appxbundle',
    'application/vnd.ms-appx.msix': 'msix msixbundle',
    'application/epub+zip': 'epub',
    'application/x-mobipocket-ebook': 'mobi azw azw3',
    'application/vnd.amazon.ebook': 'azw azw3',
    'application/vnd.ms-visio.drawing': 'vsdx',
    'application/vnd.ms-project': 'mpp',
    'application/vnd.ms-outlook': 'msg',
    'application/x-debian-package': 'deb',
    'application/x-rpm': 'rpm'
  };

  const MIME = Object.entries(MIME_GROUPS).reduce((map, [mime, list]) => {
    list.split(/\s+/).forEach((ext) => {
      if (ext && !map[ext]) map[ext] = mime;
    });
    return map;
  }, {});

  const MIME_EXT = Object.entries(MIME_GROUPS).reduce((map, [mime, list]) => {
    const first = list.trim().split(/\s+/)[0];
    if (first) map[mime] = first;
    return map;
  }, {});
  Object.assign(MIME_EXT, {
    'application/x-zip-compressed': 'zip',
    'application/x-compressed': 'zip',
    'application/x-rar': 'rar',
    'application/x-7z': '7z',
    'application/x-gzip-compressed': 'gz',
    'application/x-bzip': 'bz2',
    'application/x-zstandard': 'zst',
    'application/x-sqlite3': 'sqlite',
    'application/x-msaccess': 'mdb',
    'application/x-msi': 'msi',
    'application/x-deb': 'deb',
    'application/x-rpm': 'rpm',
    'application/x-font-ttf': 'ttf',
    'application/x-font-otf': 'otf',
    'application/font-woff': 'woff',
    'font/collection': 'ttc',
    'application/x-7z-compressed': '7z'
  });

  const TOAST_ICONS = { info: ICON.info, success: ICON.check, warn: ICON.warn, error: ICON.error };

  /* ---------------- state ---------------- */

  let state = {
    items: [],
    cloud: [],
    stats: { total: 0, history: {} },
    prefs: { autoCloud: true, autoChrome: true, provider: 'auto' },
    tab: 'downloader',
    query: '',
    sort: 'newest',
    user: null,
    cloudMode: 'local',
    storage: [],
    storageTotals: { totalLimit: QUOTA_BYTES, totalUsed: 0 },
    statsApplied: 0
  };

  const memBlobs = new Map();

  /* ---------------- storage ---------------- */

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      console.warn('Could not read', key, err);
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn('Could not save', key, err);
    }
  }

  function loadState() {
    const savedItems = readJSON(LS.items, []);
    if (Array.isArray(savedItems)) {
      state.items = savedItems
        .filter((item) => item && item.id && item.url)
        .map((item) => ({
          id: String(item.id),
          url: String(item.url),
          name: String(item.name || nameFromUrl(item.url)),
          size: Number(item.size) || 0,
          received: Number(item.received) || 0,
          status: ['completed', 'failed', 'paused'].includes(item.status) ? item.status : 'paused',
          source: item.source === 'demo' ? 'demo' : (item.source === 'live' ? 'live' : 'auto'),
          addedAt: Number(item.addedAt) || Date.now(),
          finishedAt: Number(item.finishedAt) || 0,
          cloudId: item.cloudId || null,
          blobKey: item.blobKey || item.id,
          type: item.type || '',
          error: item.error || '',
          speed: 0
        }));
    }

    const savedCloud = readJSON(LS.cloud, []);
    if (Array.isArray(savedCloud)) {
      state.cloud = savedCloud
        .filter((rec) => rec && rec.id && rec.blobKey && rec.name)
        .map((rec) => ({
          id: String(rec.id),
          blobKey: String(rec.blobKey),
          name: fileNameFor(rec.name, rec.type || mimeFor(rec.name)),
          size: Number(rec.size) || 0,
          type: rec.type || mimeFor(rec.name),
          url: rec.url || '',
          savedAt: Number(rec.savedAt) || Date.now()
        }));
    }

    // Repair old .bin names saved before extension inference existed.
    state.items.forEach((item) => {
      if (item.type) {
        item.name = fileNameFor(item.name, item.type);
        return;
      }
      if (item.status !== 'completed') return;
      const match = state.cloud.find((rec) =>
        baseName(rec.name) === baseName(item.name) &&
        Number(rec.size) === Number(item.size)
      );
      if (match) {
        item.name = fileNameFor(item.name, match.type);
        item.type = match.type;
      }
    });

    const stats = readJSON(LS.stats, null);
    if (stats && typeof stats === 'object') {
      state.stats.total = Math.max(0, Math.round(Number(stats.total) || 0));
      state.stats.history = (stats.history && typeof stats.history === 'object') ? stats.history : {};
    }

    const prefs = readJSON(LS.prefs, null);
    if (prefs && typeof prefs === 'object') {
      state.prefs.autoCloud = prefs.autoCloud !== false;
      state.prefs.autoChrome = prefs.autoChrome !== false;
      state.prefs.provider = ['auto', 'b2', 'tigris'].includes(prefs.provider) ? prefs.provider : 'auto';
    }

    pruneHistory();
  }

  function saveItems() {
    writeJSON(LS.items, state.items.map((item) => ({
      id: item.id,
      url: item.url,
      name: item.name,
      size: item.size,
      received: item.received,
      status: item.status,
      source: item.source,
      addedAt: item.addedAt,
      finishedAt: item.finishedAt,
      cloudId: item.cloudId,
      blobKey: item.blobKey || null,
      type: item.type || '',
      error: item.error || ''
    })));
  }

  function saveCloud() {
    writeJSON(LS.cloud, state.cloud);
  }

  function saveStats() {
    writeJSON(LS.stats, state.stats);
  }

  function savePrefs() {
    writeJSON(LS.prefs, state.prefs);
  }

  /* ---------------- IndexedDB blob store ---------------- */

  let dbPromise = null;

  function getDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB error'));
      request.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    return dbPromise;
  }

  function idbRequest(mode, action) {
    return getDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, mode);
      const store = tx.objectStore(DB_STORE);
      let request;
      try {
        request = action(store);
      } catch (err) {
        reject(err);
        return;
      }
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB aborted'));
    }));
  }

  async function putBlob(key, blob) {
    try {
      await idbRequest('readwrite', (store) => store.put({ key, blob }));
      memBlobs.delete(key);
    } catch (err) {
      console.warn('IndexedDB write failed, keeping blob in memory', err);
      memBlobs.set(key, blob);
    }
  }

  async function getBlob(key) {
    try {
      const record = await idbRequest('readonly', (store) => store.get(key));
      if (record && record.blob) return record.blob;
    } catch (err) {
      /* fall through to memory */
    }
    return memBlobs.get(key) || null;
  }

  async function delBlob(key) {
    try {
      await idbRequest('readwrite', (store) => store.delete(key));
    } catch (err) {
      /* ignore */
    }
    memBlobs.delete(key);
  }

  /* ---------------- formatting ---------------- */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  function formatBytes(bytes, decimals) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value < 1024) return value > 0 ? `${Math.round(value)} B` : '0 B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = value;
    let index = -1;
    do {
      size /= 1024;
      index += 1;
    } while (size >= 1024 && index < units.length - 1);
    const places = decimals !== undefined ? decimals : (size >= 100 ? 0 : 1);
    return `${size.toFixed(places)} ${units[index]}`;
  }

  function formatSpeed(bytesPerSecond) {
    return `${formatBytes(bytesPerSecond, 1)}/s`;
  }

  function formatEta(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0.7) return 'almost done';
    if (seconds < 60) return `${Math.ceil(seconds)}s left`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ${Math.round(seconds % 60)}s left`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m left`;
  }

  function timeAgo(timestamp) {
    if (!timestamp) return '';
    const seconds = Math.max(0, (Date.now() - timestamp) / 1000);
    if (seconds < 45) return 'just now';
    if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
    if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.round(seconds / 86400)}d ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  function dayKey(date = new Date()) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
  }

  function lastDays(count) {
    const keys = [];
    const now = new Date();
    for (let i = count - 1; i >= 0; i -= 1) {
      keys.push(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
    }
    return keys;
  }

  function shortDay(key) {
    const parts = key.split('-').map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date.toLocaleDateString(undefined, { weekday: 'short' });
  }

  function pruneHistory() {
    const keep = new Set(lastDays(30));
    Object.keys(state.stats.history).forEach((key) => {
      if (!keep.has(key)) delete state.stats.history[key];
    });
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function decodeName(value) {
    try {
      return decodeURIComponent(String(value || ''));
    } catch (err) {
      return String(value || '');
    }
  }

  function nameFromUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const pathParts = parsed.pathname.split('/').filter(Boolean).map(decodeName);
      const queryParts = ['filename', 'file', 'name', 'download', 'title', 'fname']
        .map((key) => parsed.searchParams.get(key))
        .filter(Boolean)
        .map(decodeName);
      const candidates = [...pathParts.slice().reverse(), ...queryParts];
      let name = candidates.find((part) => /\.[a-z0-9]{1,12}$/i.test(part))
        || pathParts[pathParts.length - 1]
        || queryParts[0]
        || '';
      if (!name || !/[a-z0-9]/i.test(name)) {
        name = `download-${Date.now().toString(36)}.bin`;
      }
      if (!/\.[a-z0-9]{1,12}$/i.test(name)) name += '.bin';
      return name.slice(0, 140);
    } catch (err) {
      return `download-${Date.now().toString(36)}.bin`;
    }
  }

  function extOf(name) {
    const match = /\.([a-z0-9]{1,12})$/i.exec(String(name || ''));
    return match ? match[1].toLowerCase() : '';
  }

  function baseName(name) {
    const safe = safeFileName(name);
    const ext = extOf(safe);
    return ext ? safe.slice(0, -(ext.length + 1)) : safe;
  }

  function extFromMime(type) {
    const raw = String(type || '').split(';')[0].trim().toLowerCase();
    return MIME_EXT[raw] || '';
  }

  function fileNameFor(name, type, overrideExt) {
    const safe = safeFileName(name);
    const current = extOf(safe);
    const wanted = String(overrideExt || extFromMime(type) || '')
      .replace(/^\./, '')
      .toLowerCase();
    if (!wanted || !/^[a-z0-9]{1,12}$/.test(wanted)) return safe;
    if (current && current !== 'bin') return safe;
    const base = current ? safe.slice(0, -(current.length + 1)) : safe;
    return `${base || 'download'}.${wanted}`;
  }

  function fileNameFromDisposition(value) {
    const text = String(value || '');
    const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(text);
    if (star && star[1]) return decodeName(star[1].trim().replace(/^["']|["']$/g, ''));
    const quoted = /filename\s*=\s*"([^"]+)"/i.exec(text);
    if (quoted && quoted[1]) return decodeName(quoted[1].trim());
    const plain = /filename\s*=\s*([^;]+)/i.exec(text);
    if (plain && plain[1]) return decodeName(plain[1].trim().replace(/^["']|["']$/g, ''));
    return '';
  }

  async function sniffExtension(blob) {
    try {
      const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
      const ascii = (start, length) => String.fromCharCode(...head.slice(start, start + length));
      const text = new TextDecoder('latin1').decode(head);

      if (ascii(4, 4) === 'ftyp' || ascii(0, 4) === 'ftyp') {
        const brand = ascii(4, 4) === 'ftyp' ? ascii(8, 4) : ascii(4, 4);
        if (brand === 'qt  ') return 'mov';
        if (brand === 'M4A ' || brand === 'M4B ') return 'm4a';
        if (brand === 'M4V ') return 'm4v';
        return 'mp4';
      }
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
        return text.includes('webm') ? 'webm' : 'mkv';
      }
      if (head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)) {
        if (text.includes('AndroidManifest.xml')) return 'apk';
        if (text.includes('word/')) return 'docx';
        if (text.includes('xl/')) return 'xlsx';
        if (text.includes('ppt/')) return 'pptx';
        if (text.includes('META-INF/MANIFEST.MF')) return 'jar';
        if (text.includes('extension.vsixmanifest')) return 'vsix';
        if (text.includes('application/epub+zip')) return 'epub';
        return 'zip';
      }
      if (ascii(0, 2) === 'MZ') return 'exe';
      if (ascii(0, 4) === 'MSCF') return 'cab';
      if (head[0] === 0x1f && head[1] === 0x8b) return 'gz';
      if (ascii(0, 3) === 'BZh') return 'bz2';
      if (head[0] === 0xfd && head[1] === 0x37 && head[2] === 0x7a && head[3] === 0x58) return 'xz';
      if (head[0] === 0x28 && head[1] === 0xb5 && head[2] === 0x2f && head[3] === 0xfd) return 'zst';
      if (head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf) return '7z';
      if (ascii(0, 4) === 'Rar!') return 'rar';
      if (ascii(257, 5) === 'ustar') return 'tar';
      if (ascii(32769, 5) === 'CD001') return 'iso';
      if (ascii(0, 15) === 'SQLite format 3') return 'sqlite';
      if (ascii(0, 4) === 'RIFF') {
        const kind = ascii(8, 4);
        if (kind === 'WAVE') return 'wav';
        if (kind === 'AVI ') return 'avi';
        if (kind === 'WEBP') return 'webp';
      }
      if (ascii(0, 4) === 'OggS') return 'ogg';
      if (ascii(0, 4) === 'fLaC') return 'flac';
      if (ascii(0, 4) === 'wOFF') return 'woff';
      if (ascii(0, 4) === 'wOF2') return 'woff2';
      if (ascii(0, 4) === 'OTTO') return 'otf';
      if (head[0] === 0x00 && head[1] === 0x01 && head[2] === 0x00 && head[3] === 0x00) return 'ttf';
      if (ascii(0, 4) === '%PDF') return 'pdf';
      if (ascii(0, 4) === '{\\rtf') return 'rtf';
      if (ascii(0, 5) === '<?xml') return 'xml';
      if (ascii(0, 9).toLowerCase() === '<!doctype') return 'html';
      if (ascii(0, 5).toLowerCase() === '<html') return 'html';
      if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
      if (head[0] === 0x89 && ascii(1, 3) === 'PNG') return 'png';
      if (ascii(0, 3) === 'GIF') return 'gif';
      if (ascii(0, 3) === 'ID3') return 'mp3';
      if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return 'mp3';
    } catch (err) { /* keep existing name */ }
    return '';
  }

  function typeClass(name) {
    return TYPE_MAP[extOf(name)] || 'other';
  }

  function extLabel(name) {
    const ext = extOf(name);
    if (!ext) return 'FILE';
    return ext.length > 4 ? ext.slice(0, 4).toUpperCase() : ext.toUpperCase();
  }

  function mimeFor(name) {
    return MIME[extOf(name)] || 'application/octet-stream';
  }

  function prettyUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      return `${parsed.hostname}${parsed.pathname}`;
    } catch (err) {
      return rawUrl;
    }
  }

  function safeFileName(name) {
    return String(name || 'download.bin')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .slice(0, 180) || 'download.bin';
  }

  function normalizeUrl(raw) {
    let candidate = String(raw || '').trim();
    if (!candidate) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
      if (!/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(candidate)) return null;
      candidate = `https://${candidate}`;
    }
    try {
      const parsed = new URL(candidate);
      if (!/^https?:$/.test(parsed.protocol)) return null;
      return parsed.href;
    } catch (err) {
      return null;
    }
  }

  function demoSizeFor() {
    const mb = DEMO_MB[Math.floor(Math.random() * DEMO_MB.length)];
    return Math.round(mb * 1024 * 1024 + Math.random() * 320000);
  }

  function proxiedUrl(url) {
    return CORS_PROXY ? `${CORS_PROXY}${encodeURIComponent(url)}` : url;
  }

  function cloudUsed() {
    if (state.cloudMode === 'remote' && state.storageTotals) {
      return Number(state.storageTotals.totalUsed) || 0;
    }
    return state.cloud.reduce((sum, rec) => sum + (Number(rec.size) || 0), 0);
  }

  function cloudLimit() {
    if (state.cloudMode === 'remote' && state.storageTotals && state.storageTotals.totalLimit) {
      return Number(state.storageTotals.totalLimit) || QUOTA_BYTES;
    }
    return QUOTA_BYTES;
  }

  function isRemote() {
    return state.cloudMode === 'remote';
  }

  function itemInCloud(item) {
    return Boolean(item.cloudId && state.cloud.some((rec) => rec.id === item.cloudId));
  }

  function providerLabel(id) {
    if (id === 'b2') return 'B2';
    if (id === 'tigris') return 'Tigris';
    if (id === 'local') return 'Local';
    return 'Cloud';
  }

  function todayCount() {
    return state.stats.history[dayKey()] || 0;
  }

  /* ---------------- API ---------------- */

  async function apiRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    let body = options.body;
    if (body && typeof body === 'object' && !(body instanceof Blob) && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers,
      body
    });
    let data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }
    if (!response.ok) {
      const error = new Error((data && data.error) || `Request failed (${response.status})`);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function applyStorage(payload) {
    if (!payload) return;
    state.storage = Array.isArray(payload.providers) ? payload.providers : [];
    state.storageTotals = {
      totalLimit: Number(payload.totalLimit) || cloudLimit(),
      totalUsed: Number(payload.totalUsed) || 0
    };
    renderProviderBars();
    renderProviderOptions();
    updateStorage();
    renderStats();
    renderAccount();
  }

  async function loadRemoteData() {
    const [filesResult, storageResult, statsResult] = await Promise.allSettled([
      apiRequest('/api/cloud/files'),
      apiRequest('/api/cloud/storage'),
      apiRequest('/api/stats')
    ]);

    if (filesResult.status === 'rejected' && filesResult.reason && filesResult.reason.status === 401) {
      throw filesResult.reason;
    }
    if (filesResult.status === 'fulfilled') {
      const files = Array.isArray(filesResult.value.files) ? filesResult.value.files : [];
      state.cloud = files.map((file) => ({
        ...file,
        name: fileNameFor(file.name, file.type),
        blobKey: null,
        savedAt: Number(file.savedAt || file.createdAt) || Date.now()
      }));
      state.items.forEach((item) => {
        if (item.status !== 'completed') return;
        if (itemInCloud(item)) return;
        const match = state.cloud.find((file) =>
          baseName(file.name) === baseName(item.name) &&
          Number(file.size) === Number(item.size)
        );
        if (match) {
          item.cloudId = match.id;
          item.name = match.name;
          if (match.type) item.type = match.type;
        }
      });
      saveItems();
    }
    if (storageResult.status === 'fulfilled') {
      applyStorage(storageResult.value);
    }
    if (statsResult.status === 'fulfilled' && statsResult.value) {
      state.stats = {
        total: Number(statsResult.value.total) || 0,
        history: statsResult.value.history && typeof statsResult.value.history === 'object' ? statsResult.value.history : {}
      };
      saveStats();
    }
  }

  async function bootAuth() {
    if (!/^https?:$/.test(location.protocol)) {
      state.cloudMode = 'local';
      return;
    }
    try {
      const data = await apiRequest('/api/auth/me');
      state.user = data.user;
      state.cloudMode = 'remote';
      await loadRemoteData();
    } catch (err) {
      if (err.status === 401) {
        window.location.replace('/login.html');
        return;
      }
      state.cloudMode = 'local';
      console.warn('Cloud API unavailable, using local vault:', err.message);
      toast('warn', 'Cloud offline', 'Using the local vault until the server reconnects.');
    }
  }

  async function refreshStorage() {
    if (!isRemote()) return;
    try {
      applyStorage(await apiRequest('/api/cloud/storage'));
    } catch (err) {
      console.warn('Could not refresh storage:', err.message);
    }
  }

  function downloadRemote(file, name, type) {
    const id = typeof file === 'string' ? file : file.id;
    const label = name || (file && file.name) || 'download.bin';
    if (!id) return false;
    const anchor = document.createElement('a');
    anchor.href = `/api/cloud/files/${encodeURIComponent(id)}/download`;
    anchor.download = fileNameFor(label, type);
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  }

  function uploadBlobXHR(item, blob, provider, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/cloud/upload', true);
      xhr.responseType = 'json';
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(item.name));
      xhr.setRequestHeader('X-File-Type', item.type || blob.type || mimeFor(item.name));
      xhr.setRequestHeader('X-Cloud-Provider', provider || 'auto');

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
        }
      };
      xhr.onload = () => {
        item._xhr = null;
        let data = xhr.response;
        if (!data) {
          try { data = JSON.parse(xhr.responseText); } catch (err) { data = null; }
        }
        if (xhr.status >= 200 && xhr.status < 300 && data) {
          resolve(data);
          return;
        }
        const error = new Error((data && data.error) || `Cloud upload failed (${xhr.status})`);
        error.status = xhr.status;
        error.data = data;
        reject(error);
      };
      xhr.onerror = () => {
        item._xhr = null;
        reject(new Error('Cloud upload failed — check your connection.'));
      };
      xhr.onabort = () => {
        item._xhr = null;
        const error = new Error('Cloud upload cancelled.');
        error.aborted = true;
        reject(error);
      };
      item._xhr = xhr;
      xhr.send(blob);
    });
  }

  /* ---------------- DOM ---------------- */

  function cacheEls() {
    const ids = [
      'addForm', 'inputWrap', 'urlInput', 'pasteBtn', 'sampleBtn', 'clearFinishedBtn',
      'autoCloud', 'autoChrome', 'queue', 'queueEmpty', 'queueSummary', 'queueTabCount',
      'cloudTabCount', 'statTotal', 'statToday', 'statActive', 'statQueued', 'statCloud',
      'statCloudNote', 'statStorage', 'statStorageNote', 'spark', 'topStatus', 'liveDot', 'cloudGrid',
      'cloudEmpty', 'storageLabel', 'storageFill', 'storageFiles', 'storageNote', 'cloudSearch',
      'cloudSort', 'cloudProvider', 'cloudBadgeLabel', 'providerBars',
      'accountBtn', 'accountMenu', 'signOutBtn', 'menuCloudBtn',
      'userEmail', 'userInitial', 'menuEmail', 'menuInitial', 'menuStorage', 'accountMode',
      'toasts', 'confetti', 'footerCount', 'year'
    ];
    ids.forEach((id) => { els[id] = document.getElementById(id); });
  }

  function bind() {
    els.addForm.addEventListener('submit', onSubmit);
    els.pasteBtn.addEventListener('click', pasteLink);
    els.sampleBtn.addEventListener('click', addSamples);
    els.clearFinishedBtn.addEventListener('click', clearFinished);

    els.autoCloud.addEventListener('change', () => {
      state.prefs.autoCloud = els.autoCloud.checked;
      savePrefs();
    });
    els.autoChrome.addEventListener('change', () => {
      state.prefs.autoChrome = els.autoChrome.checked;
      savePrefs();
    });

    $$('.tab').forEach((tab) => {
      tab.addEventListener('click', () => setTab(tab.dataset.tab, true));
    });

    els.queue.addEventListener('click', onQueueClick);
    els.cloudGrid.addEventListener('click', onCloudClick);

    els.cloudSearch.addEventListener('input', () => {
      state.query = els.cloudSearch.value;
      renderCloud();
    });
    els.cloudSort.addEventListener('change', () => {
      state.sort = els.cloudSort.value;
      renderCloud();
    });

    if (els.cloudProvider) {
      els.cloudProvider.value = state.prefs.provider;
      els.cloudProvider.addEventListener('change', () => {
        state.prefs.provider = els.cloudProvider.value;
        savePrefs();
        renderProviderOptions();
      });
    }

    if (els.accountBtn) {
      els.accountBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const open = els.accountMenu.hidden;
        els.accountMenu.hidden = !open;
        els.accountBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', (event) => {
        if (!els.accountMenu.hidden && !event.target.closest('.account')) {
          els.accountMenu.hidden = true;
          els.accountBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }
    if (els.signOutBtn) els.signOutBtn.addEventListener('click', signOut);
    if (els.menuCloudBtn) els.menuCloudBtn.addEventListener('click', () => {
      els.accountMenu.hidden = true;
      els.accountBtn.setAttribute('aria-expanded', 'false');
      setTab('cloud', true);
    });

    window.addEventListener('resize', sizeConfetti);
    document.addEventListener('pointerdown', onRipple, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
  }

  async function signOut() {
    if (!state.user) {
      window.location.reload();
      return;
    }
    if (isRemote()) {
      try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch (err) { /* ignore */ }
    }
    try {
      Object.values(LS).forEach((key) => localStorage.removeItem(key));
    } catch (err) { /* ignore */ }
    window.location.replace('/login.html');
  }

  function setTab(tab, shouldScroll) {
    state.tab = tab;
    $$('.tab').forEach((btn) => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    $$('.view').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tab;
    });
    if (shouldScroll) {
      const panel = document.getElementById(`panel-${tab}`);
      if (panel) {
        setTimeout(() => panel.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
      }
    }
  }

  function onPointerMove(event) {
    if (onPointerMove.raf) return;
    onPointerMove.raf = requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--mx', `${event.clientX}px`);
      document.documentElement.style.setProperty('--my', `${event.clientY}px`);
      onPointerMove.raf = 0;
    });
  }

  function onRipple(event) {
    const host = event.target.closest('.btn, .chip, .icon-btn, .cloud-btn, .ghost-btn');
    if (!host) return;
    host.classList.add('ripple-host');
    const rect = host.getBoundingClientRect();
    const diameter = Math.max(rect.width, rect.height) * 1.7;
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.width = `${diameter}px`;
    ripple.style.height = `${diameter}px`;
    ripple.style.left = `${event.clientX - rect.left}px`;
    ripple.style.top = `${event.clientY - rect.top}px`;
    host.appendChild(ripple);
    setTimeout(() => ripple.remove(), 720);
  }

  /* ---------------- adding downloads ---------------- */

  function onSubmit(event) {
    event.preventDefault();
    const value = els.urlInput.value.trim();
    if (!value) {
      shakeInput();
      toast('warn', 'Link needed', 'Paste a download link first.');
      return;
    }
    const url = normalizeUrl(value);
    if (!url) {
      shakeInput();
      toast('error', 'That link looks wrong', 'Use a full https:// link to the file.');
      return;
    }
    if (addDownload(url)) {
      els.urlInput.value = '';
    }
    els.urlInput.focus();
  }

  function shakeInput() {
    els.inputWrap.classList.remove('shake');
    void els.inputWrap.offsetWidth;
    els.inputWrap.classList.add('shake');
    setTimeout(() => els.inputWrap.classList.remove('shake'), 500);
  }

  async function pasteLink() {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        throw new Error('Clipboard API unavailable');
      }
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        toast('warn', 'Clipboard is empty', 'Copy a link from the app first.');
        return;
      }
      els.urlInput.value = text.trim();
      els.urlInput.focus();
      toast('info', 'Link pasted', 'Press Add download to start.');
    } catch (err) {
      toast('warn', 'Clipboard blocked', 'Paste manually with Ctrl+V (⌘V on Mac).');
      els.urlInput.focus();
    }
  }

  function addDownload(rawUrl, options = {}) {
    const url = normalizeUrl(rawUrl);
    if (!url) return false;

    const duplicate = state.items.some((item) => item.url === url && item.status !== 'completed');
    if (duplicate) {
      if (!options.quiet) toast('warn', 'Already in the queue', 'That link is already downloading.');
      return false;
    }

    const name = nameFromUrl(url);
    const item = {
      id: uid('dl'),
      url,
      name,
      size: demoSizeFor(),
      received: 0,
      status: 'queued',
      source: options.demo ? 'demo' : 'auto',
      addedAt: Date.now(),
      finishedAt: 0,
      cloudId: null,
      blobKey: null,
      type: mimeFor(name),
      error: '',
      speed: 0
    };

    state.items.unshift(item);
    saveItems();
    if (!options.quiet) {
      toast('info', 'Added to download manager', prettyUrl(url));
    }
    renderAll();
    pumpQueue();
    return true;
  }

  function addSamples() {
    const pool = SAMPLE_LINKS.slice();
    let added = 0;
    for (let i = 0; i < 2 && pool.length; i += 1) {
      const index = Math.floor(Math.random() * pool.length);
      const url = pool.splice(index, 1)[0];
      if (addDownload(url, { quiet: true, demo: true })) added += 1;
    }
    if (added > 0) {
      toast('info', `${added} sample download${added > 1 ? 's' : ''} added`, 'Demo files show the full download → cloud → Chrome flow.');
    } else {
      toast('warn', 'Samples already queued', 'Clear finished downloads and try again.');
    }
  }

  /* ---------------- download engine ---------------- */

  function pumpQueue() {
    const active = state.items.filter((item) => item.status === 'downloading').length;
    let slots = MAX_ACTIVE - active;
    if (slots <= 0) return;

    const queued = state.items
      .filter((item) => item.status === 'queued')
      .sort((a, b) => a.addedAt - b.addedAt);

    let started = 0;
    for (const item of queued) {
      if (slots <= 0) break;
      slots -= 1;
      started += 1;
      startItem(item);
    }
    if (started > 0) renderAll();
  }

  function startItem(item) {
    if (item.status === 'downloading') return;
    item.token = (item.token || 0) + 1;
    item.status = 'downloading';
    item.error = '';
    item.speed = 0;
    if (item.source !== 'demo') item.received = 0;
    saveItems();
    renderAll();
    runItem(item, item.token).catch((err) => handleRunError(item, err));
  }

  function handleRunError(item, err) {
    if (!state.items.includes(item)) return;
    if (item.status !== 'downloading') return;
    console.warn('Download failed', err);
    item.status = 'failed';
    item.error = err && err.message ? err.message : 'Something went wrong';
    item.speed = 0;
    saveItems();
    renderAll();
    pumpQueue();
    toast('error', 'Download failed', item.name);
  }

  async function runItem(item, token) {
    if (item.source === 'demo') {
      await runDemo(item, token);
    } else {
      await runLive(item, token);
    }
  }

  function safeCancel(reader) {
    try { reader.cancel(); } catch (err) { /* ignore */ }
  }

  async function runLive(item, token) {
    const controller = new AbortController();
    item._controller = controller;
    let response;

    try {
      response = await fetch(proxiedUrl(item.url), {
        signal: controller.signal,
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store'
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (err) {
      if (token !== item.token || item.status !== 'downloading') return;
      console.info('Live fetch unavailable, using demo mode:', err && err.message);
      item.source = 'demo';
      item.received = 0;
      toast('warn', 'Link blocked — demo mode', 'The host blocked the request (CORS). Watch the full flow with a demo file.');
      await runDemo(item, token);
      return;
    }

    const mime = response.headers.get('content-type') || '';
    const disposition = response.headers.get('content-disposition') || '';
    const headerName = fileNameFromDisposition(disposition);
    item.name = fileNameFor(headerName || item.name, mime);

    // Some hosts redirect to a URL that includes the real filename.
    const redirected = nameFromUrl(response.url || item.url);
    const redirectedExt = extOf(redirected);
    if (extOf(item.name) === 'bin' && redirectedExt && redirectedExt !== 'bin') {
      item.name = fileNameFor(item.name, mime, redirectedExt);
    }

    const total = Number(response.headers.get('content-length')) || 0;
    if (total > 0) item.size = total;

    if (!response.body || typeof response.body.getReader !== 'function') {
      try {
        const blob = await response.blob();
        item.size = blob.size;
        item.received = blob.size;
        await finish(item, blob, 'live', token);
      } catch (err) {
        if (token !== item.token || item.status !== 'downloading') return;
        item.source = 'demo';
        item.received = 0;
        item.size = demoSizeFor();
        await runDemo(item, token);
      }
      return;
    }

    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    let speed = 0;
    let lastTime = performance.now();
    let lastBytes = 0;
    item.source = 'live';
    item.received = 0;
    if (!item.size) item.size = 1;

    try {
      while (true) {
        if (token !== item.token) { safeCancel(reader); return; }
        if (item.status !== 'downloading') { safeCancel(reader); return; }
        const { done, value } = await reader.read();
        if (done) break;
        if (token !== item.token) { safeCancel(reader); return; }
        chunks.push(value);
        received += value.length;
        item.received = received;
        if (!total) item.size = Math.max(received, 1);
        const now = performance.now();
        const dt = (now - lastTime) / 1000;
        if (dt >= 0.2) {
          const instant = (received - lastBytes) / dt;
          speed = speed ? speed * 0.65 + instant * 0.35 : instant;
          item.speed = speed;
          lastTime = now;
          lastBytes = received;
          updateProgress(item);
        }
      }
    } catch (err) {
      if (token !== item.token || item.status !== 'downloading') return;
      console.info('Stream interrupted, using demo mode:', err && err.message);
      item.source = 'demo';
      item.received = 0;
      item.size = demoSizeFor();
      toast('warn', 'Stream interrupted', 'Switching to a demo download so the flow can finish.');
      await runDemo(item, token);
      return;
    }

    if (token !== item.token || item.status !== 'downloading') return;
    const blob = new Blob(chunks, { type: response.headers.get('content-type') || mimeFor(item.name) });
    item.size = blob.size || received;
    item.received = item.size;
    await finish(item, blob, 'live', token);
  }

  async function runDemo(item, token) {
    if (!item.size || item.size < 4096) item.size = demoSizeFor();
    item.source = 'demo';
    let last = performance.now();
    let speed = 0;

    while (true) {
      if (token !== item.token || item.status !== 'downloading') return;
      if (item.received >= item.size) break;
      await wait(170);
      if (token !== item.token || item.status !== 'downloading') return;
      const target = randomBetween(1.0, 2.9) * 1024 * 1024;
      speed = speed ? speed * 0.72 + target * 0.28 : target;
      const now = performance.now();
      const dt = Math.min(0.6, (now - last) / 1000);
      last = now;
      const addition = speed * dt * randomBetween(0.8, 1.2);
      item.received = Math.min(item.size, item.received + addition);
      item.speed = speed;
      updateProgress(item);
    }

    await wait(180);
    if (token !== item.token || item.status !== 'downloading') return;
    item.received = item.size;
    const blob = makeDemoBlob(item.size, item.name);
    await finish(item, blob, 'demo', token);
  }

  function makeDemoBlob(size, name) {
    const header = [
      'KING DOWNLOAD MANAGER — DEMO PACKAGE',
      `File: ${name}`,
      `Size: ${formatBytes(size)}`,
      `Created: ${new Date().toISOString()}`,
      '',
      'This is a placeholder file. The original host blocked the browser request,',
      'so the manager generated this demo package to complete the flow.',
      ''
    ].join('\n');
    const head = new TextEncoder().encode(header);
    const data = new Uint8Array(Math.max(size, head.length));
    data.set(head, 0);
    const randomEnd = Math.min(data.length, head.length + 65536);
    for (let i = head.length; i < randomEnd; i += 1) {
      data[i] = Math.floor(Math.random() * 256);
    }
    return new Blob([data], { type: mimeFor(name) });
  }

  async function finish(item, blob, source, token) {
    if (token !== item.token) return;
    if (item.status !== 'downloading') return;
    if (!state.items.includes(item)) return;

    const mime = blob.type || mimeFor(item.name);
    const sniffed = extOf(item.name) === 'bin' || !extOf(item.name) ? await sniffExtension(blob) : '';
    item.name = fileNameFor(item.name, mime, sniffed);
    item.type = mimeFor(item.name) || mime;
    item.status = 'completed';
    item.source = source;
    item.received = blob.size;
    item.size = blob.size || item.size;
    item.speed = 0;
    item.finishedAt = Date.now();
    item.blobKey = item.id;

    await putBlob(item.id, blob);
    if (token !== item.token) return;

    await registerDownload();
    saveItems();
    renderAll();
    pumpQueue();
    burstConfetti();

    toast('success', 'Download complete', `${item.name} · ${formatBytes(item.size)}`);

    if (state.prefs.autoCloud) {
      saveToCloud(item, true).then(() => {
        saveItems();
        renderAll();
      });
    }

    if (state.prefs.autoChrome) {
      setTimeout(async () => {
        const ok = await downloadForItem(item);
        if (ok) {
          toast('info', 'Handed to Chrome', 'Check the download bubble — allow multiple downloads if Chrome asks.');
        }
      }, 450);
    }
  }

  async function registerDownload() {
    const key = dayKey();
    state.stats.total += 1;
    state.stats.history[key] = (state.stats.history[key] || 0) + 1;
    pruneHistory();
    saveStats();

    if (isRemote()) {
      try {
        const data = await apiRequest('/api/stats/increment', { method: 'POST', body: { day: key } });
        if (data && typeof data === 'object') {
          state.stats = {
            total: Number(data.total) || state.stats.total,
            history: data.history && typeof data.history === 'object' ? data.history : state.stats.history
          };
          saveStats();
          renderStats();
        }
      } catch (err) {
        console.warn('Could not sync stats:', err.message);
      }
    }
  }

  /* ---------------- queue actions ---------------- */

  function pauseItem(item) {
    if (item.status !== 'downloading') return;
    item.status = 'paused';
    item.speed = 0;
    if (item._controller) {
      try { item._controller.abort(); } catch (err) { /* ignore */ }
      item._controller = null;
    }
    saveItems();
    renderAll();
    pumpQueue();
    toast('info', 'Download paused', item.name);
  }

  function resumeItem(item) {
    if (item.status !== 'paused') return;
    item.status = 'queued';
    item.error = '';
    saveItems();
    renderAll();
    pumpQueue();
  }

  function retryItem(item) {
    item.status = 'queued';
    item.error = '';
    item.source = 'auto';
    item.received = 0;
    item.size = demoSizeFor();
    saveItems();
    renderAll();
    pumpQueue();
  }

  async function removeItem(item) {
    item.token = (item.token || 0) + 1;
    if (item._controller) {
      try { item._controller.abort(); } catch (err) { /* ignore */ }
      item._controller = null;
    }
    if (item._xhr) {
      try { item._xhr.abort(); } catch (err) { /* ignore */ }
      item._xhr = null;
    }
    const index = state.items.indexOf(item);
    if (index >= 0) state.items.splice(index, 1);

    const stillInCloud = state.cloud.some((rec) => rec.blobKey === item.id);
    if (!stillInCloud) await delBlob(item.id);

    saveItems();
    renderAll();
    pumpQueue();
  }

  async function clearFinished() {
    const finished = state.items.filter((item) => item.status === 'completed');
    if (finished.length === 0) {
      toast('info', 'Nothing to clear', 'No finished downloads right now.');
      return;
    }
    for (const item of finished) {
      await removeItem(item);
    }
    toast('success', 'Cleared finished', `${finished.length} item${finished.length > 1 ? 's' : ''} removed from the queue.`);
  }

  async function onQueueClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const item = state.items.find((entry) => entry.id === button.dataset.id);
    if (!item) return;

    switch (button.dataset.action) {
      case 'pause':
        pauseItem(item);
        break;
      case 'resume':
        resumeItem(item);
        break;
      case 'retry':
        retryItem(item);
        break;
      case 'remove':
        await removeItem(item);
        break;
      case 'save':
        await saveToCloud(item, false);
        break;
      case 'chrome': {
        const ok = await downloadForItem(item);
        if (ok) toast('info', 'Sent to Chrome', 'Check the download bubble.');
        break;
      }
      default:
        break;
    }
  }

  /* ---------------- cloud actions ---------------- */

  async function saveToCloud(item, silent) {
    if (item.cloudId) {
      if (!silent) toast('info', 'Already in cloud', item.name);
      return;
    }
    const blob = await getBlob(item.id);
    if (!blob) {
      toast('error', 'Stored copy missing', 'Download the link again to save it to cloud.');
      return;
    }

    if (isRemote()) {
      if (item._uploading) return;
      item._uploading = true;
      renderAll();
      try {
        const provider = state.prefs.provider || 'auto';
        const data = await uploadBlobXHR(item, blob, provider, (percent) => {
          item.uploadPercent = percent;
          renderAll();
        });
        const record = {
          id: data.file.id,
          blobKey: item.id,
          name: data.file.name,
          size: data.file.size,
          type: data.file.type,
          provider: data.file.provider,
          createdAt: data.file.createdAt,
          savedAt: Date.now(),
          url: item.url
        };
        state.cloud.unshift(record);
        item.cloudId = record.id;
        if (data.storage) applyStorage(data.storage);
        if (!silent) {
          toast('success', `Saved to ${providerLabel(record.provider)}`, `${record.name} · ${formatBytes(record.size)}`);
        }
      } catch (err) {
        if (err.aborted) return;
        if (err.status === 507) {
          toast('error', 'Cloud is full', err.message || 'Delete a file to free up space.');
        } else {
          toast('error', 'Cloud upload failed', (err && err.message) || 'Please try again.');
        }
      } finally {
        item._uploading = false;
        item.uploadPercent = 0;
        saveItems();
        renderAll();
      }
      return;
    }

    const record = {
      id: uid('cloud'),
      blobKey: item.id,
      name: item.name,
      size: item.size || blob.size,
      type: item.type || blob.type || mimeFor(item.name),
      url: item.url,
      savedAt: Date.now()
    };
    state.cloud.unshift(record);
    item.cloudId = record.id;
    saveCloud();
    saveItems();
    renderAll();
    if (!silent) {
      toast('success', 'Saved to cloud', `${record.name} · ${formatBytes(record.size)}`);
    }
  }

  async function downloadForItem(item) {
    if (isRemote() && item.cloudId) return downloadRemote(item.cloudId, item.name, item.type);
    return downloadBlob(item.blobKey || item.id, item.name, item.type);
  }

  async function downloadBlob(key, name, type) {
    const blob = await getBlob(key);
    if (!blob) {
      toast('error', 'File data missing', 'The stored copy is gone. Download the link again.');
      return false;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileNameFor(name, type || blob.type);
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    return true;
  }

  async function onCloudClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const record = state.cloud.find((entry) => entry.id === button.dataset.id);
    if (!record) return;

    if (button.dataset.action === 'download') {
      const ok = isRemote()
        ? downloadRemote(record.id, record.name, record.type)
        : await downloadBlob(record.blobKey, record.name, record.type);
      if (ok) toast('info', 'Sent to Chrome', record.name);
    } else if (button.dataset.action === 'delete') {
      await deleteCloudRecord(record);
    }
  }

  async function deleteCloudRecord(record) {
    if (isRemote()) {
      try {
        const data = await apiRequest(`/api/cloud/files/${encodeURIComponent(record.id)}`, { method: 'DELETE' });
        if (data && data.storage) applyStorage(data.storage);
      } catch (err) {
        toast('error', 'Could not delete', (err && err.message) || 'Please try again.');
        return;
      }
    }
    state.cloud = state.cloud.filter((entry) => entry.id !== record.id);
    const linked = state.items.find((item) => item.cloudId === record.id);
    state.items.forEach((item) => {
      if (item.cloudId === record.id) item.cloudId = null;
    });
    if (!isRemote() && !linked) await delBlob(record.blobKey);
    saveCloud();
    saveItems();
    renderAll();
    toast('info', 'Removed from cloud', record.name);
  }

  async function verifyStoredBlobs() {
    if (isRemote()) return;
    const completed = state.items.filter((item) => item.status === 'completed');
    let changed = false;
    for (const item of completed) {
      const blob = await getBlob(item.blobKey || item.id);
      if (!blob) {
        item.status = 'failed';
        item.error = 'Stored file is missing — retry the link';
        changed = true;
      }
    }
    if (changed) {
      saveItems();
      renderAll();
    }
  }

  /* ---------------- rendering ---------------- */

  function renderAll() {
    renderStats();
    renderQueue();
    renderCloud();
    renderTabs();
    renderTopStatus();
    renderAccount();
    renderProviderBars();
  }

  function countTo(element, target) {
    if (!element) return;
    const value = Math.max(0, Math.round(Number(target) || 0));
    const from = Number(element.dataset.count || 0);
    if (from === value) {
      if (element.textContent !== value.toLocaleString()) {
        element.textContent = value.toLocaleString();
      }
      return;
    }
    element.dataset.count = String(value);
    const start = performance.now();
    const duration = 620;
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = Math.round(from + (value - from) * eased).toLocaleString();
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function renderStats() {
    const active = state.items.filter((item) => item.status === 'downloading').length;
    const queued = state.items.filter((item) => item.status === 'queued').length;
    const used = cloudUsed();

    countTo(els.statTotal, state.stats.total);
    els.statToday.textContent = `+${todayCount()} today`;
    countTo(els.statActive, active);
    els.statQueued.textContent = queued > 0
      ? `${queued} queued`
      : (active > 0 ? 'downloading now' : 'queue empty');
    countTo(els.statCloud, state.cloud.length);
    els.statCloudNote.textContent = state.cloud.length > 0
      ? `${formatBytes(used)} stored`
      : 'no files yet';
    els.statStorage.textContent = used > 0 ? formatBytes(used, 1) : '0 MB';
    if (els.statStorageNote) els.statStorageNote.textContent = `of ${formatBytes(cloudLimit(), cloudLimit() >= 1024 * 1024 * 1024 ? 0 : 1)} cloud`;
    countTo(els.footerCount, state.stats.total);

    updateSpark();
    updateStorage();
  }

  function updateSpark() {
    if (!els.spark) return;
    const days = lastDays(7);
    const values = days.map((key) => state.stats.history[key] || 0);
    const max = Math.max(1, ...values);
    els.spark.innerHTML = days.map((key, index) => {
      const value = values[index];
      const height = value === 0 ? 4 : Math.max(12, Math.round((value / max) * 100));
      const label = index === days.length - 1 ? 'Today' : shortDay(key);
      return `<div class="spark-col" title="${esc(label)}: ${value} download${value === 1 ? '' : 's'}"><span style="height:${height}%"></span></div>`;
    }).join('');
  }

  function updateStorage() {
    if (!els.storageFill) return;
    const used = cloudUsed();
    const limit = cloudLimit();
    const percent = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
    els.storageFill.style.width = `${used > 0 ? Math.max(1, percent) : 0}%`;
    els.storageLabel.textContent = `${used > 0 ? formatBytes(used, 1) : '0 MB'} / ${formatBytes(limit, limit >= 1024 * 1024 * 1024 ? 0 : 1)}`;
    els.storageFiles.textContent = `${state.cloud.length} file${state.cloud.length === 1 ? '' : 's'} stored`;
    if (els.storageNote) {
      if (isRemote()) {
        const names = state.storage.filter((p) => p.active).map((p) => p.label).join(' + ');
        els.storageNote.textContent = names ? `${names} · encrypted in transit` : 'Cloud storage';
      } else {
        els.storageNote.textContent = 'Stored on this device — local dev vault';
      }
    }
  }

  function renderQueue() {
    if (!els.queue) return;
    const items = state.items;

    els.queue.innerHTML = items.map(queueRow).join('');
    els.queueEmpty.hidden = items.length > 0;
    els.queue.hidden = items.length === 0;

    const downloading = items.filter((item) => item.status === 'downloading').length;
    const queued = items.filter((item) => item.status === 'queued').length;
    const paused = items.filter((item) => item.status === 'paused').length;
    const failed = items.filter((item) => item.status === 'failed').length;
    const completed = items.filter((item) => item.status === 'completed').length;

    const parts = [];
    if (downloading) parts.push(`${downloading} downloading`);
    if (queued) parts.push(`${queued} queued`);
    if (paused) parts.push(`${paused} paused`);
    if (failed) parts.push(`${failed} failed`);
    if (completed) parts.push(`${completed} done`);
    els.queueSummary.textContent = parts.length ? parts.join(' · ') : 'Idle';
  }

  function queueRow(item) {
    const percent = item.size > 0 ? Math.min(100, (item.received / item.size) * 100) : 0;
    const type = typeClass(item.name);

    return `<li class="q-item status-${item.status}" data-id="${esc(item.id)}">
      <div class="q-icon t-${type}">${extLabel(item.name)}</div>
      <div class="q-main">
        <div class="q-top">
          <div class="q-title-wrap">
            <span class="q-name" title="${esc(item.name)}">${esc(item.name)}</span>
            ${statusPill(item)}
          </div>
          <div class="q-actions">${actionsFor(item)}</div>
        </div>
        <span class="q-url" title="${esc(item.url)}">${esc(prettyUrl(item.url))}</span>
        <div class="q-progress">
          <div class="bar"><span class="bar-fill" style="width:${percent.toFixed(2)}%"></span></div>
          <div class="q-meta">${metaFor(item, percent)}</div>
        </div>
      </div>
    </li>`;
  }

  function statusPill(item) {
    const labels = {
      downloading: 'Downloading',
      queued: 'Queued',
      paused: 'Paused',
      completed: 'Completed',
      failed: 'Failed'
    };
    const demo = item.source === 'demo'
      ? '<span class="pill demo-tag" title="Host blocked the live request, so this is a demo file">demo</span>'
      : '';
    return `<span class="pill st-${item.status}"><i></i>${labels[item.status] || 'Unknown'}</span>${demo}`;
  }

  function metaFor(item, percent) {
    if (item.status === 'completed') {
      const bits = [
        '<span class="pct">100%</span>',
        `<span>${formatBytes(item.size)}</span>`,
        `<span>${timeAgo(item.finishedAt)}</span>`
      ];
      if (item._uploading) {
        bits.push(`<span class="saved saving">${ICON.check} Uploading ${Math.max(1, Math.round(item.uploadPercent || 0))}%</span>`);
      } else if (itemInCloud(item)) {
        const rec = state.cloud.find((r) => r.id === item.cloudId);
        bits.push(`<span class="saved">${ICON.check} ${rec ? providerLabel(rec.provider) : 'In cloud'}</span>`);
      }
      return bits.join('');
    }
    if (item.status === 'failed') {
      return `<span class="error">${esc(item.error || 'Download failed')}</span>`;
    }
    if (item.status === 'queued') {
      return `<span>${formatBytes(item.size)}</span><span>waiting for a free slot…</span>`;
    }
    if (item.status === 'paused') {
      return `<span class="pct">${Math.floor(percent)}%</span><span>${formatBytes(item.received)} / ${formatBytes(item.size)}</span><span>paused</span>`;
    }
    return `<span class="pct">${Math.floor(percent)}%</span>
      <span class="q-size">${formatBytes(item.received)} / ${formatBytes(item.size)}</span>
      <span class="q-speed">${item.speed > 0 ? formatSpeed(item.speed) : 'connecting…'}</span>
      <span class="q-eta">${item.speed > 0 ? formatEta((item.size - item.received) / item.speed) : ''}</span>`;
  }

  function actionsFor(item) {
    const button = (action, label, icon, tone = '') =>
      `<button class="icon-btn ${tone}" type="button" data-action="${action}" data-id="${esc(item.id)}" title="${label}" aria-label="${label}">${ICON[icon]}</button>`;

    switch (item.status) {
      case 'downloading':
        return button('pause', 'Pause', 'pause', 'warn') + button('remove', 'Cancel', 'x', 'bad');
      case 'paused':
        return button('resume', 'Resume', 'play', 'good') + button('remove', 'Remove', 'x', 'bad');
      case 'queued':
        return button('remove', 'Remove', 'x', 'bad');
      case 'failed':
        return button('retry', 'Retry', 'retry', 'warn') + button('remove', 'Remove', 'x', 'bad');
      case 'completed':
        return (itemInCloud(item) ? '' : button('save', 'Save to cloud', 'cloud', 'violet')) +
          button('chrome', 'Download in Chrome', 'chrome', 'good') +
          button('remove', 'Remove', 'x', 'bad');
      default:
        return '';
    }
  }

  function updateProgress(item) {
    const row = els.queue.querySelector(`.q-item[data-id="${item.id}"]`);
    if (!row) return;
    const percent = item.size > 0 ? Math.min(100, (item.received / item.size) * 100) : 0;
    const fill = row.querySelector('.bar-fill');
    if (fill) fill.style.width = `${percent.toFixed(2)}%`;
    const pct = row.querySelector('.pct');
    if (pct) pct.textContent = `${Math.floor(percent)}%`;
    const size = row.querySelector('.q-size');
    if (size) size.textContent = `${formatBytes(item.received)} / ${formatBytes(item.size)}`;
    const speed = row.querySelector('.q-speed');
    if (speed) speed.textContent = item.speed > 0 ? formatSpeed(item.speed) : 'connecting…';
    const eta = row.querySelector('.q-eta');
    if (eta) eta.textContent = item.speed > 0 ? formatEta((item.size - item.received) / item.speed) : '';
  }

  function renderProviderBars() {
    if (!els.providerBars) return;
    const providers = state.storage.length ? state.storage : [
      { id: 'local', label: 'Local dev storage', active: true, limit: QUOTA_BYTES, used: cloudUsed() }
    ];
    els.providerBars.innerHTML = providers.filter((p) => p.active || Number(p.used) > 0).map((provider) => {
      const used = Number(provider.used) || 0;
      const limit = Number(provider.limit) || 0;
      const percent = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
      const off = !provider.active;
      return `<div class="provider-row${off ? ' is-off' : ''}" data-provider="${esc(provider.id)}">
        <span class="p-name" title="${esc(provider.label)}">${esc(provider.label)}</span>
        <span class="p-track" aria-hidden="true"><span class="p-fill" style="width:${used > 0 ? Math.max(2, percent) : 0}%"></span></span>
        <span class="p-meta">${formatBytes(used, 0)} / ${formatBytes(limit, 0)}</span>
      </div>`;
    }).join('');
  }

  function renderProviderOptions() {
    if (!els.cloudProvider) return;
    const active = state.storage.filter((p) => p.active);
    const options = [];
    options.push('<option value="auto">Auto (B2 first, then Tigris)</option>');
    active.forEach((provider) => {
      if (provider.id === 'local') return;
      options.push(`<option value="${esc(provider.id)}">${esc(provider.label)} · ${formatBytes(provider.limit, 0)}</option>`);
    });
    if (active.some((p) => p.id === 'local')) {
      options.length = 0;
      options.push('<option value="auto">Local dev storage (auto)</option>');
    }
    els.cloudProvider.innerHTML = options.join('');
    const wanted = state.prefs.provider || 'auto';
    const exists = [...els.cloudProvider.options].some((o) => o.value === wanted);
    els.cloudProvider.value = exists ? wanted : 'auto';
    state.prefs.provider = els.cloudProvider.value;
  }

  function renderAccount() {
    if (!state.user) {
      if (els.userEmail) els.userEmail.textContent = 'Local mode';
      if (els.userInitial) els.userInitial.textContent = 'K';
      if (els.menuEmail) els.menuEmail.textContent = 'Local mode';
      if (els.menuInitial) els.menuInitial.textContent = 'K';
      if (els.accountMode) els.accountMode.textContent = 'Local vault';
      if (els.cloudBadgeLabel) els.cloudBadgeLabel.textContent = 'Local vault';
      if (els.menuStorage) els.menuStorage.textContent = `${formatBytes(cloudUsed(), 1)} of ${formatBytes(cloudLimit(), 0)} used`;
      return;
    }
    const email = state.user.email || 'account';
    const initial = (email.trim()[0] || 'K').toUpperCase();
    if (els.userEmail) { els.userEmail.textContent = email; els.userEmail.title = email; }
    if (els.userInitial) els.userInitial.textContent = initial;
    if (els.menuEmail) { els.menuEmail.textContent = email; els.menuEmail.title = email; }
    if (els.menuInitial) els.menuInitial.textContent = initial;
    const names = state.storage.filter((p) => p.active).map((p) => p.short || p.label).join(' + ') || 'Cloud';
    if (els.accountMode) els.accountMode.textContent = names;
    if (els.cloudBadgeLabel) els.cloudBadgeLabel.textContent = names;
    if (els.menuStorage) els.menuStorage.textContent = `${formatBytes(cloudUsed(), 1)} of ${formatBytes(cloudLimit(), 0)} used across ${state.cloud.length} files`;
  }

  function renderCloud() {
    if (!els.cloudGrid) return;
    const query = state.query.trim().toLowerCase();
    let list = state.cloud.slice();

    if (query) {
      list = list.filter((record) =>
        record.name.toLowerCase().includes(query) ||
        String(record.url).toLowerCase().includes(query)
      );
    }

    switch (state.sort) {
      case 'oldest':
        list.sort((a, b) => a.savedAt - b.savedAt);
        break;
      case 'name':
        list.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'size':
        list.sort((a, b) => b.size - a.size);
        break;
      default:
        list.sort((a, b) => b.savedAt - a.savedAt);
        break;
    }

    els.cloudGrid.innerHTML = list.map(cloudCard).join('');
    const empty = list.length === 0;
    els.cloudGrid.hidden = empty;
    els.cloudEmpty.hidden = !empty;

    const title = els.cloudEmpty.querySelector('h3');
    const copy = els.cloudEmpty.querySelector('p');
    if (state.cloud.length > 0 && query) {
      title.textContent = 'No matches';
      copy.textContent = 'Try a different search term.';
    } else {
      title.textContent = 'Your vault is empty';
      copy.textContent = 'Finish a download and it will be stored here automatically.';
    }

    updateStorage();
  }

  function cloudCard(record) {
    const type = typeClass(record.name);
    const provider = record.provider ? `<span class="cloud-provider p-${esc(record.provider)}">${esc(providerLabel(record.provider))}</span>` : '';
    const stamp = record.createdAt || record.savedAt;
    return `<article class="cloud-card" data-id="${esc(record.id)}">
      <div class="cloud-top">
        <div class="cloud-icon t-${type}">${extLabel(record.name)}</div>
        <div class="cloud-info">
          <div class="cloud-name" title="${esc(record.name)}">${esc(record.name)}</div>
          <div class="cloud-sub">${formatBytes(record.size)} · ${timeAgo(stamp)} ${provider}</div>
        </div>
      </div>
      <div class="cloud-actions">
        <button class="cloud-btn" type="button" data-action="download" data-id="${esc(record.id)}">
          ${ICON.chrome} Download
        </button>
        <button class="cloud-btn icon-only" type="button" data-action="delete" data-id="${esc(record.id)}" title="Delete from cloud" aria-label="Delete ${esc(record.name)}">
          ${ICON.trash}
        </button>
      </div>
    </article>`;
  }

  function renderTabs() {
    const active = state.items.filter((item) =>
      item.status === 'downloading' || item.status === 'queued'
    ).length;

    els.queueTabCount.hidden = active === 0;
    els.queueTabCount.textContent = String(active);
    els.cloudTabCount.hidden = state.cloud.length === 0;
    els.cloudTabCount.textContent = String(state.cloud.length);
  }

  function renderTopStatus() {
    const downloading = state.items.filter((item) => item.status === 'downloading').length;
    const queued = state.items.filter((item) => item.status === 'queued').length;
    let text = 'Ready';
    let busy = false;

    if (downloading > 0) {
      text = `${downloading} downloading`;
      busy = true;
    } else if (queued > 0) {
      text = `${queued} queued`;
      busy = true;
    }

    els.topStatus.textContent = text;
    els.liveDot.classList.toggle('is-busy', busy);
  }

  /* ---------------- toasts ---------------- */

  function toast(tone, title, message) {
    if (!els.toasts) return;
    const element = document.createElement('div');
    element.className = `toast t-${tone}`;
    element.innerHTML = `
      <span class="toast-icon">${TOAST_ICONS[tone] || TOAST_ICONS.info}</span>
      <div class="toast-body">
        <div class="toast-title">${esc(title)}</div>
        ${message ? `<div class="toast-msg">${esc(message)}</div>` : ''}
      </div>
      <button class="toast-x" type="button" aria-label="Dismiss">×</button>`;

    const close = () => {
      if (element.classList.contains('is-out')) return;
      element.classList.add('is-out');
      setTimeout(() => element.remove(), 280);
    };

    element.querySelector('.toast-x').addEventListener('click', close);
    els.toasts.appendChild(element);

    const all = els.toasts.querySelectorAll('.toast');
    if (all.length > 4) all[0].remove();
    setTimeout(close, 5400);
  }

  /* ---------------- confetti ---------------- */

  let confettiCtx = null;
  let confettiParticles = [];
  let confettiRaf = 0;

  function sizeConfetti() {
    if (!els.confetti) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    els.confetti.width = Math.floor(window.innerWidth * dpr);
    els.confetti.height = Math.floor(window.innerHeight * dpr);
    confettiCtx = els.confetti.getContext('2d');
    if (confettiCtx) {
      confettiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      confettiCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }

  function burstConfetti() {
    if (!confettiCtx) sizeConfetti();
    if (!confettiCtx) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const colors = ['#7c5cff', '#4f8bff', '#22d3ee', '#ff4ecd', '#34e0a1', '#ffc857'];
    for (let i = 0; i < 74; i += 1) {
      confettiParticles.push({
        x: window.innerWidth * 0.5 + randomBetween(-90, 90),
        y: window.innerHeight * 0.6,
        vx: randomBetween(-8.5, 8.5),
        vy: randomBetween(-11, -3),
        size: randomBetween(4, 10),
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * Math.PI * 2,
        spin: randomBetween(-0.22, 0.22),
        life: 1,
        decay: randomBetween(0.009, 0.02)
      });
    }

    if (confettiParticles.length > 230) {
      confettiParticles = confettiParticles.slice(-210);
    }
    if (!confettiRaf) confettiRaf = requestAnimationFrame(animateConfetti);
  }

  function animateConfetti() {
    if (!confettiCtx) {
      confettiRaf = 0;
      return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    confettiCtx.clearRect(0, 0, width, height);

    confettiParticles.forEach((particle) => {
      particle.vy += 0.22;
      particle.vx *= 0.995;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.rotation += particle.spin;
      particle.life -= particle.decay;
    });
    confettiParticles = confettiParticles.filter((particle) =>
      particle.life > 0 && particle.y < height + 50 && particle.x > -80 && particle.x < width + 80
    );

    confettiParticles.forEach((particle) => {
      confettiCtx.save();
      confettiCtx.globalAlpha = Math.max(0, particle.life);
      confettiCtx.translate(particle.x, particle.y);
      confettiCtx.rotate(particle.rotation);
      confettiCtx.fillStyle = particle.color;
      confettiCtx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * 0.62);
      confettiCtx.restore();
    });

    if (confettiParticles.length > 0) {
      confettiRaf = requestAnimationFrame(animateConfetti);
    } else {
      confettiRaf = 0;
      confettiCtx.clearRect(0, 0, width, height);
    }
  }



  /* ---------------- boot ---------------- */

  async function init() {
    cacheEls();
    loadState();
    els.autoCloud.checked = state.prefs.autoCloud;
    els.autoChrome.checked = state.prefs.autoChrome;
    els.cloudSort.value = state.sort;
    els.year.textContent = String(new Date().getFullYear());
    sizeConfetti();
    setTab('downloader', false);
    bind();
    renderAll();
    await bootAuth();
    renderAll();
    verifyStoredBlobs();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
