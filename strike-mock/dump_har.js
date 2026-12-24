// Запуск: node dump_har.js "C:\шлях\до\striketactics.har"
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { URL } = require('url');

const HAR_PATH = process.argv[2];
if (!HAR_PATH) {
  console.error('Usage: node dump_har.js <path-to.har>');
  process.exit(1);
}

const OUT_DIR = path.join(__dirname, 'site');
fs.mkdirSync(OUT_DIR, { recursive: true });

const har = JSON.parse(fs.readFileSync(HAR_PATH, 'utf8'));
const entries = har.log?.entries || [];

console.log(`Всего записей в HAR: ${entries.length}`);

// Что считаем "нужным" для локальной игры:
// - всё с striketactics.net
// - pako.min.js с cdnjs (нужен для работы)
// - всё с /game_vx/
// Игнорируем: google-analytics, googlesyndication, fundingchoices, gstatic,
//              adtrafficquality, cdn-cgi, любые рекламные/аналитические
const SKIP_HOSTS = [
  'google-analytics.com',
  'googlesyndication.com',
  'fundingchoicesmessages.google.com',
  'adtrafficquality.google',
  'googletagmanager.com',
  'gtmpx.net',
  'doubleclick.net',
  'gstatic.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

function shouldDownload(urlStr) {
  try {
    const u = new URL(urlStr);
    if (SKIP_HOSTS.some(h => u.hostname.includes(h))) return false;
    if (u.hostname.includes('striketactics.net')) return true;
    if (urlStr.includes('/game_vx/')) return true;
    if (urlStr.includes('pako')) return true;
    return false;
  } catch { return false; }
}

function localPath(urlStr) {
  const u = new URL(urlStr);
  let p = decodeURIComponent(u.pathname);
  if (p === '/' || p === '') p = '/index.html';

  // Мапимо:
  //   https://striketactics.net/game_vx/...       → site/game_vx/...
  //   https://striketactics.net/sites/...         → site/sites/...
  //   https://striketactics.net/play              → site/play
  //   https://cdnjs.cloudflare.com/.../pako.min.js → site/vendor/pako.min.js
  let rel;
  if (u.hostname.includes('striketactics.net')) {
    rel = p.replace(/^\//, '');
  } else if (urlStr.includes('pako')) {
    rel = 'vendor/pako.min.js';
  } else {
    rel = path.join('vendor', u.hostname, p.replace(/^\//, ''));
  }

  return path.join(OUT_DIR, rel);
}

// Убираем дубликаты URL
const seen = new Set();
const tasks = [];
for (const e of entries) {
  const url = e.request?.url;
  if (!url || seen.has(url)) continue;
  seen.add(url);
  if (!shouldDownload(url)) continue;
  tasks.push({ url, entry: e });
}

console.log(`Скачиваем ${tasks.length} файлов...`);

function fetchUrl(urlStr, redirects = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(urlStr, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                      '(KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
        'Referer': 'https://striketactics.net/play',
        'Accept': '*/*'
      }
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        const next = new URL(res.headers.location, urlStr).toString();
        res.resume();
        return fetchUrl(next, redirects + 1).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('timeout')));
  });
}

(async () => {
  let ok = 0, fail = 0, skipped = 0;
  const failed = [];

  for (let i = 0; i < tasks.length; i++) {
    const { url } = tasks[i];
    const dest = localPath(url);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
      skipped++;
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try {
      const buf = await fetchUrl(url);
      fs.writeFileSync(dest, buf);
      ok++;
      console.log(`[${i+1}/${tasks.length}] OK   ${buf.length.toString().padStart(8)}  ${url}`);
    } catch (e) {
      fail++;
      failed.push({ url, error: e.message });
      console.log(`[${i+1}/${tasks.length}] FAIL (${e.message})  ${url}`);
    }
  }

  console.log('\n=== ИТОГО ===');
  console.log(`OK: ${ok}, пропущено (уже есть): ${skipped}, ошибок: ${fail}`);
  if (failed.length) {
    console.log('\nНе удалось скачать:');
    failed.forEach(f => console.log(`  ${f.url} — ${f.error}`));
  }
  console.log(`\nГотово. Файлы в: ${OUT_DIR}`);
})();