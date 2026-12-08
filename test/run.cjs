// Полная проверка плагина в настоящей Лампе (веб-сборка), экран телефона.
// Запуск: node test/run.cjs        (скриншоты — в test/out/)
const h = require('./harness.cjs');

const results = [];
function check(name, cond, info) {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : '  → ' + JSON.stringify(info)));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------ разбор страниц */

async function parserTests(page) {
  const r = await page.evaluate(async () => {
    const P = window.MySitePlugin;
    const get = async (u) => (await fetch(u)).text();
    const lists = {};
    const L = [['k1', 'https://kino.test/', 1], ['k2', 'https://kino.test/page/2/', 2], ['k3', 'https://kino.test/page/3/', 3],
      ['s1', 'https://simple.test/', 1], ['s2', 'https://simple.test/?page=2', 2], ['f', 'https://files.test/movies/', 1],
      ['fs', 'https://files.test/movies/Serials/', 1], ['j', 'https://json.test/lampa.json', 1]];
    for (const [k, u, n] of L) lists[k] = P.parseListing(await get(u), u, n);
    const pages = {};
    for (const u of ['https://kino.test/films/101-matrica.html', 'https://kino.test/engine/player.php?id=101', 'https://kino.test/engine/player.php?id=106',
      'https://kino.test/engine/player.php?id=115', 'https://kino.test/engine/player.php?id=108', 'https://simple.test/watch/interstellar',
      'https://simple.test/watch/dune-1984', 'https://simple.test/watch/fight-club', 'https://simple.test/watch/pulp-fiction']) {
      pages[u] = P.parseVideoPage(await get(u), u);
    }
    return { lists, pages };
  });

  const L = r.lists;
  const byId = (items, id) => items.find((i) => i.url.indexOf('/' + id + '-') >= 0);
  const ids = (items) => items.map((i) => (/\/(\d+)-/.exec(i.url) || [])[1]).filter(Boolean).sort();

  check('киносайт стр.1: 6 карточек + «Дюна» из «Популярного»', JSON.stringify(ids(L.k1.items)) === JSON.stringify(['101', '102', '103', '104', '105', '106', '108']), ids(L.k1.items));
  check('киносайт: меню, рубрики и пагинация не попали в фильмы', L.k1.items.every((i) => /\/(films|serials)\/\d+-/.test(i.url)), L.k1.items.map((i) => i.url));
  check('киносайт: сериалы из /serials/ тоже взяты', !!byId(L.k1.items, 106) && byId(L.k1.items, 106).series === true, byId(L.k1.items, 106));
  const m101 = byId(L.k1.items, 101);
  check('киносайт: название и год «Матрица» (1999)', m101 && m101.title === 'Матрица' && m101.year === 1999, m101);
  check('киносайт: постер из data-src, а не заглушка', m101 && m101.poster === 'https://kino.test/uploads/posters/101.jpg', m101 && m101.poster);
  const m103 = byId(L.k1.items, 103);
  check('киносайт: «Смотреть» не стало названием, год из .year', m103 && m103.title === 'Интерстеллар' && m103.year === 2014, m103);
  check('киносайт: «Начало / Inception» сохранено целиком', byId(L.k1.items, 102).title === 'Начало / Inception', byId(L.k1.items, 102));
  check('киносайт: следующая страница', L.k1.next === 'https://kino.test/page/2/', L.k1.next);
  check('киносайт: форма поиска (POST, story)', L.k1.search && L.k1.search.method === 'post' && L.k1.search.field === 'story' && L.k1.search.extra.do === 'search', L.k1.search);
  check('киносайт стр.2 → стр.3', ids(L.k2.items).includes('107') && ids(L.k2.items).includes('112') && L.k2.next === 'https://kino.test/page/3/', { ids: ids(L.k2.items), next: L.k2.next });
  check('киносайт стр.3 последняя', ids(L.k3.items).includes('115') && L.k3.next === '', { ids: ids(L.k3.items), next: L.k3.next });

  const s = L.s1.items;
  check('самописный сайт: 3 фильма', s.length === 3, s);
  check('самописный сайт: постеры из data-src и background-image', s[0] && /interstellar\.jpg$/.test(s[0].poster) && s[1] && /dune-1984\.webp$/.test(s[1].poster), s.map((i) => i.poster));
  check('самописный сайт: годы из .year', s.map((i) => i.year).join(',') === '2014,1984,1999', s.map((i) => i.year));
  check('самописный сайт: «Дальше» → ?page=2', L.s1.next === 'https://simple.test/?page=2', L.s1.next);
  check('самописный сайт стр.2: 2 фильма, конец', L.s2.items.length === 2 && L.s2.next === '', L.s2);

  const f = L.f.items;
  check('папка: 3 видео, картинка не считается фильмом', f.length === 3 && f.every((i) => i.kind === 'video'), f);
  check('папка: «The Matrix» 1999 из имени файла', f[0] && f[0].title === 'The Matrix' && f[0].year === 1999, f[0]);
  check('папка: подпапка Serials/ будет прочитана', JSON.stringify(L.f.folders) === JSON.stringify(['https://files.test/movies/Serials/']), L.f.folders);
  const fs = L.fs.items;
  check('папка сериала: S01E01 и S01E02 собраны в один сериал', fs.length === 1 && fs[0].kind === 'list' && fs[0].list.length === 2 && fs[0].title === 'Breaking Bad' && fs[0].series, fs);

  const j = L.j.items;
  check('JSON: 3 фильма, tmdb_id и сериал с сериями', j.length === 3 && j[0].tmdb === 603 && j[1].kind === 'list' && j[1].list.length === 2 && j[1].tmdbType === 'tv', j);

  const P = r.pages;
  const mp = P['https://kino.test/films/101-matrica.html'];
  check('страница фильма: плеер во фрейме найден, YouTube-трейлер пропущен', mp.playlist.length === 0 && mp.iframes[0] === 'https://kino.test/engine/player.php?id=101' && !mp.iframes.some((u) => /youtube/.test(u)), mp.iframes);
  const p101 = P['https://kino.test/engine/player.php?id=101'].playlist;
  check('Playerjs: качества 480p/720p, по умолчанию лучшее, субтитры', p101.length === 1 && Object.keys(p101[0].quality || {}).join() === '480p,720p' && /101_720\.mp4$/.test(p101[0].url) && p101[0].subtitles.length === 1, p101);
  const p106 = P['https://kino.test/engine/player.php?id=106'].playlist;
  check('Playerjs: сериал — 3 серии с названиями', p106.length === 3 && p106[0].title === 'Сезон 1 / Серия 1' && p106[0].quality, p106);
  const p115 = P['https://kino.test/engine/player.php?id=115'].playlist;
  check('Playerjs: плейлист строкой JSON', p115.length === 2 && p115[1].title === '1 сезон 2 серия', p115);
  check('Playerjs: HLS m3u8', /index\.m3u8$/.test((P['https://kino.test/engine/player.php?id=108'].playlist[0] || {}).url), P['https://kino.test/engine/player.php?id=108']);
  const pi = P['https://simple.test/watch/interstellar'].playlist;
  check('<video><source size>: 1080p/720p + субтитры <track>', pi.length === 1 && pi[0].quality && pi[0].quality['1080p'] && pi[0].subtitles.length === 1, pi);
  check('<video src>', /dune-1984\.mp4$/.test((P['https://simple.test/watch/dune-1984'].playlist[0] || {}).url), P['https://simple.test/watch/dune-1984']);
  check('JSON-LD: фильм, а не трейлер', /fight-club-full\.mp4$/.test((P['https://simple.test/watch/fight-club'].playlist[0] || {}).url), P['https://simple.test/watch/fight-club'].playlist);
  check('hls.js loadSource', /streams\/pulp-fiction\/index\.m3u8$/.test((P['https://simple.test/watch/pulp-fiction'].playlist[0] || {}).url), P['https://simple.test/watch/pulp-fiction'].playlist);
}

/* ------------------------------------------------------------ интерфейс */

async function spy(page) {
  await page.evaluate(() => {
    window.__plays = [];
    const play = Lampa.Player.play;
    Lampa.Player.play = function (d) {
      window.__plays.push({ title: d.title, url: d.url, quality: d.quality ? Object.keys(d.quality) : null, subs: d.subtitles ? d.subtitles.length : 0, playlist: d.playlist ? d.playlist.map((x) => x.title) : null, hash: d.timeline && d.timeline.hash });
      return play.apply(this, arguments);
    };
  });
}

async function lastPlay(page, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const p = await page.evaluate(() => window.__plays.length ? window.__plays[window.__plays.length - 1] : null);
    if (p) return p;
    await wait(200);
  }
  return null;
}

async function closePlayer(page) {
  await page.evaluate(() => {
    window.__plays = [];
    try { Lampa.Player.close(); } catch (e) {}
  });
  await wait(600);
}

async function noty(page) {
  return page.evaluate(() => (document.querySelector('.noty') || {}).textContent || '');
}

async function setSite(page, site) {
  await page.evaluate((s) => {
    Lampa.Storage.set('my_site_url', s);
    Lampa.Storage.set('my_site_links', {});
    window.MySitePlugin.resetIndex();
  }, site);
}

async function openCatalog(page) {
  await page.evaluate(() => Lampa.Utils.trigger(document.querySelector('.menu [data-action="my_site"]'), 'hover:enter'));
  await page.waitForFunction(() => {
    const a = Lampa.Activity.active();
    return a && a.component === 'my_site' && a.activity.render().find('.card').length > 0 && !document.querySelector('.loading-layer');
  }, null, { timeout: 40000 });
  await wait(800);
  return page.evaluate(() => Lampa.Activity.active().activity.render().find('.card .card__title').map(function () { return this.textContent.trim(); }).get());
}

async function openFull(page, card) {
  await page.evaluate((c) => {
    Lampa.Activity.push({ url: '', component: 'full', id: c.id, method: c.original_name ? 'tv' : 'movie', card: c, source: 'tmdb' });
  }, card);
  await page.waitForFunction(() => {
    const a = Lampa.Activity.active();
    return a && a.component === 'full' && a.activity.render().find('.view--my_site').length > 0;
  }, null, { timeout: 20000 });
  await wait(300);
}

async function pressMySite(page) {
  await page.evaluate(() => {
    window.__plays = [];
    const btn = Lampa.Activity.active().activity.render().find('.view--my_site')[0];
    Lampa.Utils.trigger(btn, 'hover:enter');
  });
}

const CARDS = {
  matrix: { id: 603, title: 'Матрица', original_title: 'The Matrix', release_date: '1999-03-30', source: 'tmdb' },
  terminator: { id: 218, title: 'Терминатор', original_title: 'The Terminator', release_date: '1984-10-26', source: 'tmdb' },
  terminator2: { id: 280, title: 'Терминатор 2: Судный день', original_title: 'Terminator 2: Judgment Day', release_date: '1991-07-03', source: 'tmdb' },
  avatar: { id: 19995, title: 'Аватар', original_title: 'Avatar', release_date: '2009-12-10', source: 'tmdb' },
  avatar2: { id: 76600, title: 'Аватар: Путь воды', original_title: 'Avatar: The Way of Water', release_date: '2022-12-14', source: 'tmdb' },
  dune21: { id: 438631, title: 'Дюна', original_title: 'Dune', release_date: '2021-09-15', source: 'tmdb' },
  dune84: { id: 841, title: 'Дюна', original_title: 'Dune', release_date: '1984-12-14', source: 'tmdb' },
  got: { id: 1399, name: 'Игра престолов', original_name: 'Game of Thrones', first_air_date: '2011-04-17', source: 'tmdb' },
  howl: { id: 4935, title: 'Ходячий замок', original_title: 'ハウルの動く城', release_date: '2004-09-09', source: 'tmdb' },
  inception: { id: 27205, title: 'Начало', original_title: 'Inception', release_date: '2010-07-15', source: 'tmdb' },
  bb: { id: 1396, name: 'Во все тяжкие', original_name: 'Breaking Bad', first_air_date: '2008-01-20', source: 'tmdb' },
};

async function kinoFlow(env) {
  const { page } = env;
  await setSite(page, 'https://kino.test/');
  await spy(page);

  const titles = await openCatalog(page);
  await h.shot(page, 'catalog_kino_390');
  const cols = await page.evaluate(() => {
    const cards = Lampa.Activity.active().activity.render().find('.card').slice(0, 4).get();
    return new Set(cards.map((c) => Math.round(c.getBoundingClientRect().top))).size === 2 ? cards.filter((c) => Math.round(c.getBoundingClientRect().top) === Math.round(cards[0].getBoundingClientRect().top)).length : -1;
  });
  check('раздел на телефоне — 3 колонки, как родной каталог Лампы', cols === 3, cols);
  check('раздел «Мой сайт»: все 15 фильмов сайта, скрытый — нет', titles.length === 15, titles);
  check('раздел: названия из базы Лампы (Терминатор 2: Судный день, Игра престолов)', titles.includes('Терминатор 2: Судный день') && titles.includes('Игра престолов'), titles);
  check('раздел: фильм без пары в базе показан с названием сайта', titles.includes('Наш отпуск на море'), titles);

  const map = await page.evaluate(() => {
    const s = Lampa.Storage.get('my_site_tmdb', {});
    const out = {};
    for (const u in s) { const id = (/\/(\d+)-/.exec(u) || [])[1]; if (id) out[id] = s[u].c ? (s[u].c.original_name ? 'tv' : 'movie') + s[u].c.id : 'нет'; }
    return out;
  });
  const want = { 101: 'movie603', 102: 'movie27205', 103: 'movie157336', 104: 'movie280', 105: 'movie218', 106: 'tv1399', 107: 'movie76600', 108: 'movie438631', 109: 'нет', 110: 'movie550', 111: 'movie13', 112: 'movie680', 113: 'movie120', 114: 'movie122', 115: 'tv1396' };
  const wrong = Object.keys(want).filter((k) => map[k] !== want[k]).map((k) => k + ': ' + map[k] + ' вместо ' + want[k]);
  check('постеры совпали с фильмами сайта: 14 из 14 + 1 без пары', wrong.length === 0, wrong);

  const index = await page.evaluate(() => { const i = window.MySitePlugin.loadIndex(); return { n: i.items.length, y108: (i.items.find((x) => /108-/.test(x.u)) || {}).y }; });
  check('год «Дюны» дополнен со стр.2 (в «Популярном» его не было)', index.y108 === 2021, index);

  // Открываем «Матрицу» из раздела → карточка Лампы → кнопка «Мой сайт»
  await page.evaluate(() => {
    const el = Lampa.Activity.active().activity.render().find('.card').filter(function () { return $(this).find('.card__title').text().trim() === 'Матрица'; })[0];
    Lampa.Utils.trigger(el, 'hover:enter');
  });
  await page.waitForFunction(() => Lampa.Activity.active().component === 'full' && Lampa.Activity.active().activity.render().find('.view--my_site').length, null, { timeout: 20000 });
  await wait(500);
  const sub = await page.evaluate(() => Lampa.Activity.active().activity.render().find('.view--my_site').attr('data-subtitle'));
  check('карточка «Матрица»: кнопка «Мой сайт» с подписью «Есть на сайте»', sub === 'Есть на сайте', sub);
  await h.shot(page, 'full_matrix_390');

  // Как человек: нажимает обычную кнопку «Смотреть» пальцем
  await page.evaluate(() => { window.__plays = []; });
  await page.click('.activity--active .button--play, .full-start-new__buttons .button--play');
  await wait(1500);
  const playedDirect = await page.evaluate(() => window.__plays.length > 0);
  if (!playedDirect && await page.isVisible('.selectbox')) {
    await h.shot(page, 'watch_select_390');
    await page.evaluate(() => {
      const item = Array.from(document.querySelectorAll('.selectbox-item')).find((el) => /Мой сайт/.test(el.textContent));
      Lampa.Utils.trigger(item, 'hover:enter');
    });
  }
  let p = await lastPlay(page);
  check('кнопка «Смотреть» (нажатие пальцем) включает фильм с сайта', p && /101_720\.mp4$/.test(p.url), p);
  await closePlayer(page);

  await pressMySite(page);
  p = await lastPlay(page);
  check('«Матрица» запускается с сайта (плеер во фрейме, 720p, выбор качества, субтитры)', p && /101_720\.mp4$/.test(p.url) && p.quality && p.quality.length === 2 && p.subs === 1, p);
  check('прогресс пишется туда же, куда у других источников (полоска на постере)', p && p.hash === (await page.evaluate(() => Lampa.Utils.hash('The Matrix'))), p && p.hash);

  // Видео реально играет
  const playing = await page.waitForFunction(() => {
    const v = document.querySelector('.player video');
    return v && v.currentTime > 0.5;
  }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  await h.shot(page, 'player_390');
  check('видео действительно идёт в плеере Лампы', playing, null);
  await wait(2500);
  await closePlayer(page);
  const progress = await page.evaluate(() => Lampa.Timeline.view(Lampa.Utils.hash('The Matrix')).time);
  check('Лампа запомнила, до какой секунды досмотрено', progress > 0, progress);

  // Карточки Лампы, открытые не из раздела — подбор по названию и году
  await page.evaluate(() => Lampa.Storage.set('my_site_links', {}));
  const cases = [
    ['terminator', /player\.php\?id=105|105_720/, 'Терминатор (1984) → страница 105, не «Терминатор 2»'],
    ['terminator2', /105_720|104_720/, null],
    ['avatar2', /107_720/, '«Аватар: Путь воды» → «Аватар 2: Путь воды» на сайте'],
    ['dune21', /108\/index\.m3u8/, 'Дюна (2021) → HLS'],
    ['inception', /102_720/, '«Начало» → «Начало / Inception»'],
  ];
  for (const [key, re, label] of cases) {
    await openFull(page, CARDS[key]);
    await pressMySite(page);
    p = await lastPlay(page);
    const expect = key === 'terminator2' ? /104_720/ : re;
    check(label || 'Терминатор 2 → страница 104', p && expect.test(p.url), p);
    await closePlayer(page);
    await page.evaluate(() => Lampa.Activity.backward());
    await wait(300);
  }

  // Сериал: плейлист из сезонов/серий, прогресс по сериям
  await openFull(page, CARDS.got);
  await pressMySite(page);
  p = await lastPlay(page);
  check('«Игра престолов»: плейлист из 3 серий', p && p.playlist && p.playlist.length === 3 && /Серия 1/.test(p.playlist[0]), p);
  check('серии пишут прогресс как в Лампе (сезон/серия)', p && p.hash === (await page.evaluate(() => Lampa.Utils.hash([1, '', 1, 'Game of Thrones'].join('')))), p && p.hash);
  await closePlayer(page);
  await page.evaluate(() => Lampa.Activity.backward());

  // Фильм есть только в поиске сайта
  await openFull(page, CARDS.howl);
  await pressMySite(page);
  p = await lastPlay(page);
  check('«Ходячий замок» найден через поиск сайта', p && /116_720/.test(p.url), p);
  await closePlayer(page);
  await page.evaluate(() => Lampa.Activity.backward());

  // Ловушки: этих фильмов на сайте нет — не включать чужой
  for (const key of ['avatar', 'dune84']) {
    await openFull(page, CARDS[key]);
    await pressMySite(page);
    await wait(2500);
    const plays = await page.evaluate(() => window.__plays.length);
    const text = await noty(page);
    check((key === 'avatar' ? '«Аватар» (2009)' : '«Дюна» (1984)') + ': на сайте нет — честно говорит, чужой фильм не включает', plays === 0 && /не нашёл/.test(text), { plays, text });
    await page.evaluate(() => Lampa.Activity.backward());
    await wait(300);
  }

  // Фильм без пары в базе: из раздела запускается сразу
  await page.evaluate(() => { while (Lampa.Activity.active().component !== 'my_site') Lampa.Activity.backward(); });
  await wait(500);
  await page.evaluate(() => {
    window.__plays = [];
    const el = Lampa.Activity.active().activity.render().find('.card').filter(function () { return $(this).find('.card__title').text().trim() === 'Наш отпуск на море'; })[0];
    Lampa.Utils.trigger(el, 'hover:enter');
  });
  p = await lastPlay(page);
  check('«Наш отпуск на море» (нет в базе) играет прямо из раздела', p && /109_720/.test(p.url), p);
  await closePlayer(page);
}

async function otherSites(env) {
  const { page } = env;

  // Самописный сайт
  await page.evaluate(() => { while (Lampa.Activity.all && Lampa.Activity.all().length > 1) Lampa.Activity.backward(); });
  await setSite(page, 'https://simple.test/');
  let titles = await openCatalog(page);
  check('самописный сайт: 5 фильмов с двух страниц', titles.length === 5, titles);
  await openFull(page, CARDS.dune84);
  await pressMySite(page);
  let p = await lastPlay(page);
  check('«Дюна» (1984) на самописном сайте → её файл, не 2021-го', p && /dune-1984\.mp4$/.test(p.url), p);
  await closePlayer(page);
  await page.evaluate(() => Lampa.Activity.backward());

  // Папка с файлами
  await setSite(page, 'https://files.test/movies/');
  titles = await openCatalog(page);
  check('папка: «Матрица», «Начало», «Во все тяжкие» с постерами Лампы + домашнее видео', titles.includes('Матрица') && titles.includes('Начало') && titles.includes('Во все тяжкие') && titles.some((t) => /Домашнее видео/.test(t)) && titles.length === 4, titles);
  await openFull(page, CARDS.bb);
  await pressMySite(page);
  p = await lastPlay(page);
  check('«Во все тяжкие» из папки: 2 серии в плейлисте', p && p.playlist && p.playlist.length === 2 && /S01E01/.test(p.url), p);
  await closePlayer(page);
  await page.evaluate(() => Lampa.Activity.backward());

  // JSON со ссылками tmdb_id — точное совпадение
  await setSite(page, 'https://json.test/lampa.json');
  titles = await openCatalog(page);
  check('JSON: 3 фильма', titles.length === 3 && titles.includes('Матрица') && titles.includes('Игра престолов'), titles);
  await openFull(page, CARDS.matrix);
  await pressMySite(page);
  p = await lastPlay(page);
  check('JSON: «Матрица» по tmdb_id → её файл', p && /json\.test\/v\/matrix\.mp4$/.test(p.url), p);
  await closePlayer(page);
  await page.evaluate(() => Lampa.Activity.backward());
}

async function firstRun(env) {
  // Адреса нет — Лампа спрашивает его сама
  const { page } = env;
  await page.evaluate(() => {
    Lampa.Storage.set('my_site_url', '');
    Lampa.Storage.set('keyboard_type', 'integrate'); // системная клавиатура, как на телефоне
    window.MySitePlugin.resetIndex();
    Lampa.Activity.push({ url: '', title: 'Главная', component: 'main', source: 'tmdb', page: 1 });
  });
  await wait(800);
  await page.evaluate(() => {
    Lampa.Controller.toggle('menu'); // как пользователь: открыл меню и выбрал пункт
    Lampa.Utils.trigger(document.querySelector('.menu [data-action="my_site"]'), 'hover:enter');
  });
  const asked = await page.waitForSelector('.settings-input', { timeout: 5000 }).then(() => true).catch(() => false);
  await h.shot(page, 'ask_site_390');
  check('первый запуск: Лампа спрашивает адрес сайта', asked, null);
  if (!asked) return;

  const typed = await page.evaluate(() => {
    const input = document.querySelector('.settings-input .simple-keyboard-input');
    return input ? input.tagName + '.' + input.className : '';
  });
  await page.click('.settings-input .simple-keyboard-input');
  await page.keyboard.type('kino.test', { delay: 60 });
  await wait(1200); // Лампа игнорирует Enter в первую секунду после фокуса
  await page.keyboard.press('Enter');
  const opened = await page.waitForFunction(() => {
    const a = Lampa.Activity.active();
    return a && a.component === 'my_site' && a.activity.render().find('.card').length > 0;
  }, null, { timeout: 30000 }).then(() => true).catch(() => false);
  const site = await page.evaluate(() => Lampa.Storage.get('my_site_url', ''));
  check('ввёл «kino.test» → адрес сохранён как https://kino.test/ и раздел открылся', opened && site === 'https://kino.test/', { opened, site, typed });
}

async function phoneWidths(env) {
  const { page } = env;
  for (const w of [360, 430]) {
    await page.setViewportSize({ width: w, height: 800 });
    await wait(700);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    await h.shot(page, 'catalog_' + w);
    check('ширина ' + w + ' px: без горизонтальной прокрутки', !overflow, null);
  }
  await page.setViewportSize({ width: 390, height: 844 });
}

async function settingsCheck(env) {
  // Как человек: шестерёнка → «Мой сайт» → видно адрес сайта (с уже вписанным адресом!)
  const { page } = env;
  const before = env.log.errors.length;
  await page.evaluate(() => {
    Lampa.Storage.set('my_site_url', 'https://kino.test/');
    Lampa.Storage.set('my_site_proxy', 'https://proxy.test/?u={url}');
    Lampa.Utils.trigger(document.querySelector('.head .open--settings'), 'hover:enter');
  });
  const folder = await page.waitForSelector('.settings-folder[data-component="my_site"]', { timeout: 10000 }).then(() => true).catch(() => false);
  check('в настройках есть раздел «Мой сайт»', folder, null);
  if (!folder) return;
  await page.evaluate(() => Lampa.Utils.trigger(document.querySelector('.settings-folder[data-component="my_site"]'), 'hover:enter'));
  const opened = await page.waitForSelector('.settings-param[data-name="my_site_url"]', { timeout: 10000 }).then(() => true).catch(() => false);
  await wait(500);
  await h.shot(page, 'settings_390');
  const shown = await page.evaluate(() => (document.querySelector('.settings-param[data-name="my_site_url"] .settings-param__value') || {}).textContent || '');
  const crashed = env.log.errors.slice(before);
  check('экран настроек «Мой сайт» открывается с вписанным адресом, без сбоя', opened && shown === 'https://kino.test/' && crashed.length === 0, { opened, shown, crashed: crashed.slice(0, 2) });
  await page.evaluate(() => { Lampa.Storage.set('my_site_proxy', ''); });
}

/* Media Station X: Лампа — веб-страница, сайт должен разрешать чтение (CORS) */
async function msxChecks() {
  const env = await h.launch({ viewport: { width: 390, height: 844 } });
  const { page } = env;
  try {
    await h.bootLampa(env, '?site=' + encodeURIComponent(env.nocors));
    const site = await page.evaluate(() => Lampa.Storage.get('my_site_url', ''));
    check('ссылка плагина с ?site=… сразу задаёт адрес сайта', site === env.nocors, site);

    await page.evaluate(() => Lampa.Utils.trigger(document.querySelector('.menu [data-action="my_site"]'), 'hover:enter'));
    await wait(4000);
    const text = await noty(page);
    const comp = await page.evaluate(() => Lampa.Activity.active().component);
    await h.shot(page, 'nocors_390');
    check('сайт без CORS: понятное сообщение, а не зависание', /не открылся/.test(text) && comp !== 'my_site', { text, comp });

    await page.evaluate(() => { Lampa.Storage.set('my_site_proxy', 'https://proxy.test/?u={url}'); window.MySitePlugin.resetIndex(); });
    const titles = await openCatalog(page);
    check('с прокси тот же сайт читается: 15 фильмов', titles.length === 15, titles);
  } catch (e) {
    check('проверка Media Station X дошла до конца', false, String(e && e.message || e));
  }
  check('нет ошибок JavaScript от плагина (MSX)', env.log.errors.length === 0, env.log.errors.slice(0, 3));
  await h.close(env);
}

(async () => {
  await msxChecks();
  const env = await h.launch({ viewport: { width: 390, height: 844 } });
  const t0 = Date.now();
  try {
    await h.bootLampa(env);
    await parserTests(env.page);
    await kinoFlow(env);
    await phoneWidths(env);
    await otherSites(env);
    await firstRun(env);
    await settingsCheck(env);
  } catch (e) {
    check('проверка дошла до конца', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
    await h.shot(env.page, 'crash');
  }
  check('нет ошибок JavaScript от плагина', env.log.errors.length === 0, env.log.errors.slice(0, 5));
  const failed = results.filter((r) => !r.ok).length;
  console.log('\nИтого: ' + (results.length - failed) + ' из ' + results.length + ' проверок прошли за ' + Math.round((Date.now() - t0) / 1000) + ' с');
  await h.close(env);
  process.exit(failed ? 1 : 0);
})();
