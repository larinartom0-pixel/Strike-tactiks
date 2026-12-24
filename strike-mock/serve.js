const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname + '\\site';
const REMOTE = 'https://striketactics.net';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml'
};

// Служебные пути, которые не надо проксировать
function shouldProxy(p) {
  if (p.startsWith('/cdn-cgi/')) return false;
  if (p.startsWith('/.well-known/')) return false;
  if (p === '/favicon.ico') return false;
  return true;
}

// Докачка файла с удалённого сервера и сохранение локально
function fetchRemote(urlPath, dest) {
  return new Promise((resolve, reject) => {
    const url = REMOTE + urlPath;
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                      '(KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
        'Referer': 'https://striketactics.net/play',
        'Accept': '*/*'
      }
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        // Передаём дальше по новой ссылке
        https.get(next, { headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://striketactics.net/' } }, (r2) => {
          if (r2.statusCode !== 200) {
            r2.resume();
            return reject(new Error('HTTP ' + r2.statusCode));
          }
          const chunks = [];
          r2.on('data', c => chunks.push(c));
          r2.on('end', () => {
            const buf = Buffer.concat(chunks);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, buf);
            resolve(buf);
          });
        }).on('error', reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        resolve(buf);
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
  });
}

function sendFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const ct = MIME[ext] || (ext === '' ? 'text/html; charset=utf-8' : 'application/octet-stream');
    res.writeHead(200, { 'Content-Type': ct });
    res.end(data);
  });
}

http.createServer(async function(req, res) {
  const u = new URL(req.url, 'http://localhost:8000');
  let p = decodeURIComponent(u.pathname);

  // Обработка /play?page=N
  if (p === '/' || p === '/play') {
    const page = u.searchParams.get('page') || '1';
    const f = page === '1' ? 'play' : 'play_page_' + page + '.html';
    return sendFile(res, path.join(ROOT, f));
  }

  // Пробуем отдать локально
  const file = path.join(ROOT, p);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) {
    return sendFile(res, file);
  }

  // Нет локально — проксируем с striketactics.net (с сохранением)
  if (!shouldProxy(p)) {
    console.log('[404-skip]', p);
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  console.log('[fetch]', p, '→', REMOTE + p);
  try {
    const buf = await fetchRemote(p, file);
    console.log('  ✓ ' + buf.length + ' bytes');
    const ext = path.extname(file).toLowerCase();
    const ct = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': ct });
    res.end(buf);
  } catch (e) {
    console.log('  ✗ FAIL:', e.message);
    res.writeHead(404);
    res.end('Not found (remote failed: ' + e.message + ')');
  }
}).listen(8000, function() {
  console.log('http://localhost:8000  (auto-fetch enabled)');
});