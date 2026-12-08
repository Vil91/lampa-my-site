// Общая обвязка проверок: локальная Лампа + поддельные сайты + поддельная база постеров (TMDB).
// Никаких внешних запросов: всё, что не localhost и не *.test, обрывается.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PW = process.env.PLAYWRIGHT_PATH || '/home/kryp/Projects/ageless-conference/node_modules/playwright';
const { chromium } = require(PW);

const ROOT = path.join(__dirname, '..');
const LAMPA = path.join(__dirname, '.lampa-web');
const MEDIA = path.join(__dirname, 'media');
const OUT = path.join(__dirname, 'out');

const sites = require('./sites.cjs');
const tmdb = require('./fake_tmdb.cjs');

function ensureLampa() {
  if (fs.existsSync(path.join(LAMPA, 'app.min.js'))) return;
  execSync('git clone --depth 1 https://github.com/yumata/lampa.git ' + JSON.stringify(LAMPA), { stdio: 'inherit' });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      let file;
      if (p.startsWith('/plugin/')) file = path.join(ROOT, p.slice('/plugin/'.length));
      else file = path.join(LAMPA, p === '/' ? 'index.html' : p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('nf');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function mediaFor(url) {
  const p = new URL(url).pathname;
  if (/\.m3u8$/.test(p)) return { type: 'application/vnd.apple.mpegurl', body: fs.readFileSync(path.join(MEDIA, 'hls/index.m3u8')) };
  if (/\.ts$/.test(p)) return { type: 'video/mp2t', body: fs.readFileSync(path.join(MEDIA, 'hls', path.basename(p))) };
  if (/\.(mp4|m4v|mkv)$/.test(p)) return { type: 'video/mp4', body: fs.readFileSync(path.join(MEDIA, 'movie.mp4')) };
  if (/\.(jpe?g|webp|png)$/.test(p)) return { type: 'image/jpeg', body: fs.readFileSync(path.join(MEDIA, 'poster.jpg')) };
  if (/\.vtt$/.test(p)) return { type: 'text/vtt', body: 'WEBVTT\n\n00:00.000 --> 00:05.000\nТестовые субтитры\n' };
  return null;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };

// Настоящий сервер на другом порту БЕЗ заголовка CORS — как сайт, который не разрешает чтение с другого адреса.
// (Подменённые через Playwright ответы Chrome по CORS не проверяет, поэтому нужен живой сервер.)
function startNoCorsServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const r = sites.handle('https://nocors.test' + req.url, req.method, body);
        res.writeHead(r ? r.status || 200 : 404, { 'Content-Type': (r && r.type) || 'text/html; charset=utf-8' });
        res.end(r ? r.body : 'nf');
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function launch(opts = {}) {
  ensureLampa();
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const nocorsServer = await startNoCorsServer();
  const nocors = 'http://127.0.0.1:' + nocorsServer.address().port + '/';
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--disable-gpu', '--no-zygote', '--renderer-process-limit=1', '--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 720 }, locale: 'ru-RU' });
  const log = { requests: [], errors: [], console: [] };

  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    const u = new URL(url);
    if (u.hostname === '127.0.0.1' || (opts.allowHosts || []).includes(u.hostname)) return route.continue();

    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });

    if (u.hostname === 'image.tmdb.org' || /imagetmdb\./.test(u.hostname)) {
      return route.fulfill({ status: 200, headers: CORS, contentType: 'image/jpeg', body: fs.readFileSync(path.join(MEDIA, 'poster.jpg')) });
    }

    const t = tmdb.handle(url);
    if (t) {
      log.requests.push('TMDB ' + u.pathname + u.search.replace(/api_key=[^&]+&?/, ''));
      return route.fulfill({ status: t.status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(t.body) });
    }

    if (u.hostname.endsWith('.test')) {
      log.requests.push(req.method() + ' ' + url);
      // proxy.test/?u=<адрес> — как простой CORS-прокси
      let target = url;
      if (u.hostname === 'proxy.test') {
        target = u.searchParams.get('u') || '';
        if (target.indexOf(nocors) === 0) target = 'https://nocors.test/' + target.slice(nocors.length);
      }
      // nocors.test — сайт, который НЕ разрешает чтение с другого адреса (нет заголовка CORS)
      const headers = CORS;
      const media = mediaFor(target);
      if (media) return route.fulfill({ status: 200, headers, contentType: media.type, body: media.body });
      const r = sites.handle(target, req.method(), req.postData());
      if (r) return route.fulfill({ status: r.status || 200, headers: Object.assign({}, headers, r.headers || {}), contentType: r.type || 'text/html; charset=utf-8', body: r.body });
      return route.fulfill({ status: 404, headers, body: 'not found' });
    }

    return route.abort();
  });

  const page = await context.newPage();
  page.on('pageerror', (e) => log.errors.push(String(e && e.stack || e)));
  page.on('console', (m) => {
    const text = m.text();
    log.console.push(m.type() + ': ' + text);
    if (m.type() === 'error' && /MySite|my_site/i.test(text)) log.errors.push(text);
  });

  await page.addInitScript((settings) => {
    try {
      if (!localStorage.getItem('__my_site_test')) {
        localStorage.clear();
        localStorage.setItem('__my_site_test', '1');
        for (const k in settings) localStorage.setItem(k, settings[k]);
      }
    } catch (e) {}
  }, Object.assign({
    language: 'ru',
    tmdb_lang: 'ru',
    source: 'tmdb',
    proxy_tmdb: 'false',
    proxy_tmdb_auto: 'false',
    screensaver: 'false',
    start_page: 'main',
  }, opts.storage || {}));

  return { server, nocorsServer, nocors, base, browser, context, page, log };
}

async function bootLampa(env, pluginQuery = '') {
  const { page, base } = env;
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.appready === true && window.Lampa && document.querySelector('.menu .menu__list'), null, { timeout: 60000 });
  // ждём, пока Лампа сама откроет главную страницу (иначе она перекроет наш раздел)
  await page.waitForFunction(() => { const a = window.Lampa.Activity.active(); return a && a.component === 'main'; }, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  await page.addScriptTag({ url: base + '/plugin/my_site.js' + pluginQuery });
  await page.waitForFunction(() => document.querySelector('.menu [data-action="my_site"]'), null, { timeout: 10000 });
}

async function shot(page, name) {
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file });
  return file;
}

async function close(env) {
  await env.browser.close();
  env.server.close();
  env.nocorsServer.close();
}

module.exports = { launch, bootLampa, shot, close, OUT };
