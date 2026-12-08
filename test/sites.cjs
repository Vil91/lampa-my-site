// Поддельные сайты для проверки плагина. Каждый — частый на практике вид сайта с фильмами.
//  kino.test   — классический киносайт (DLE): карточки, страницы 1-2-3, плеер Playerjs во фрейме, поиск POST
//  simple.test — самописный сайт: <video>/<source>, JSON-LD, hls.js, фон-постеры, «Дальше»
//  files.test  — папка с файлами (Index of /movies/)
//  json.test   — список фильмов в JSON (с tmdb_id)

const KINO = [
  { id: 101, cat: 'films', slug: 'matrica', title: 'Матрица', year: 1999 },
  { id: 102, cat: 'films', slug: 'nachalo', title: 'Начало / Inception', year: 2010 },
  { id: 103, cat: 'films', slug: 'interstellar', title: 'Интерстеллар', year: 2014, altOnly: true },
  { id: 104, cat: 'films', slug: 'terminator-2', title: 'Терминатор 2: Судный день', year: 1991 },
  { id: 105, cat: 'films', slug: 'terminator', title: 'Терминатор', year: 1984 },
  { id: 106, cat: 'serials', slug: 'igra-prestolov', title: 'Игра престолов', year: 2011, series: true },
  { id: 107, cat: 'films', slug: 'avatar-2', title: 'Аватар 2: Путь воды', year: 2022 },
  { id: 108, cat: 'films', slug: 'dyuna', title: 'Дюна', year: 2021, hls: true },
  { id: 109, cat: 'films', slug: 'nash-otpusk', title: 'Наш отпуск на море', year: 2023 },
  { id: 110, cat: 'films', slug: 'boycovskiy-klub', title: 'Бойцовский клуб', year: 1999 },
  { id: 111, cat: 'films', slug: 'forrest-gamp', title: 'Форрест Гамп', year: 1994 },
  { id: 112, cat: 'films', slug: 'kriminalnoe-chtivo', title: 'Криминальное чтиво', year: 1994 },
  { id: 113, cat: 'films', slug: 'vlastelin-1', title: 'Властелин колец: Братство кольца', year: 2001 },
  { id: 114, cat: 'films', slug: 'vlastelin-3', title: 'Властелин колец: Возвращение короля', year: 2003 },
  { id: 115, cat: 'serials', slug: 'vo-vse-tyazhkie', title: 'Во все тяжкие', year: 2008, series: true, stringJson: true },
];
const KINO_HIDDEN = { id: 116, cat: 'films', slug: 'hodyachiy-zamok', title: 'Ходячий замок', year: 2004 };
const PER = 6;

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function kinoUrl(m) {
  return '/' + m.cat + '/' + m.id + '-' + m.slug + '.html';
}

function kinoCard(m) {
  const alt = m.altOnly ? m.title + ' смотреть онлайн' : m.title + ' (' + m.year + ') смотреть онлайн';
  const head = m.altOnly ? 'Смотреть' : m.title + ' (' + m.year + ')';
  return `<div class="shortstory">
    <div class="short-img"><a href="${kinoUrl(m)}"><img src="/templates/kino/images/blank.gif" data-src="/uploads/posters/${m.id}.jpg" alt="${esc(alt)}"></a></div>
    <h2 class="short-title"><a href="${kinoUrl(m)}">${esc(head)}</a></h2>
    <div class="short-meta"><span class="year">${m.year}</span> · драма</div>
  </div>`;
}

function kinoLayout(title, content) {
  const side = [KINO[0], KINO[2], KINO[7]].map((m) => `<li><a href="${kinoUrl(m)}"><img src="/uploads/mini/${m.id}.jpg" alt=""><span>${esc(m.title)}</span></a></li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>
  <header><a href="/" class="logo"><img src="/templates/kino/images/logo.png" alt="Кино"></a>
    <nav><ul><li><a href="/films/">Фильмы</a></li><li><a href="/serials/">Сериалы</a></li><li><a href="/cartoons/">Мультфильмы</a></li><li><a href="/index.php?do=feedback">Связь</a></li></ul></nav>
    <form method="post" action=""><input type="hidden" name="do" value="search"><input type="hidden" name="subaction" value="search"><input id="story" name="story" type="text" placeholder="Поиск"></form>
  </header>
  <main>${content}</main>
  <aside><h3>Популярное</h3><ul class="popular">${side}</ul></aside>
  <footer><a href="/rules.html">Правила</a></footer></body></html>`;
}

function kinoPager(page, total) {
  let html = '<div class="navigation">';
  for (let i = 1; i <= total; i++) {
    html += i === page ? `<span>${i}</span>` : `<a href="${i === 1 ? '/' : '/page/' + i + '/'}">${i}</a>`;
  }
  if (page < total) html += `<span class="pnext"><a href="/page/${page + 1}/">Вперед</a></span>`;
  return html + '</div>';
}

function kinoList(page) {
  const total = Math.ceil(KINO.length / PER);
  const items = KINO.slice((page - 1) * PER, page * PER);
  if (!items.length) return null;
  return kinoLayout('Кино — страница ' + page, items.map(kinoCard).join('\n') + kinoPager(page, total));
}

function kinoMovie(m) {
  return kinoLayout(m.title + ' (' + m.year + ') смотреть онлайн', `
    <meta property="og:title" content="${esc(m.title)} (${m.year})">
    <article class="fullstory"><h1>${esc(m.title)} (${m.year}) смотреть онлайн</h1>
      <img src="/uploads/posters/${m.id}.jpg" alt="">
      <div class="player"><iframe src="/engine/player.php?id=${m.id}" allowfullscreen></iframe></div>
      <iframe src="https://www.youtube.com/embed/trailer${m.id}"></iframe>
    </article>`);
}

function kinoPlayer(m) {
  let file;
  if (m.series && m.stringJson) {
    file = `file:'[{"title":"1 сезон 1 серия","file":"https://cdn.kino.test/v/${m.id}_s1e1.mp4"},{"title":"1 сезон 2 серия","file":"https://cdn.kino.test/v/${m.id}_s1e2.mp4"}]'`;
  } else if (m.series) {
    file = `file:[{"title":"Сезон 1","folder":[{"title":"Серия 1","file":"[480p]https://cdn.kino.test/v/${m.id}_s1e1_480.mp4,[720p]https://cdn.kino.test/v/${m.id}_s1e1_720.mp4"},{"title":"Серия 2","file":"https://cdn.kino.test/v/${m.id}_s1e2.mp4"},{"title":"Серия 3","file":"https://cdn.kino.test/v/${m.id}_s1e3.mp4"}]}]`;
  } else if (m.hls) {
    file = `file:"https://cdn.kino.test/hls/${m.id}/index.m3u8"`;
  } else {
    file = `file:"[480p]https://cdn.kino.test/v/${m.id}_480.mp4,[720p]https://cdn.kino.test/v/${m.id}_720.mp4", subtitle:"[Русские]https://cdn.kino.test/subs/${m.id}.vtt"`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><script src="/templates/kino/playerjs.js"></script></head>
  <body><div id="player"></div><script>var player = new Playerjs({id:"player", ${file}, poster:"/uploads/posters/${m.id}.jpg"});</script></body></html>`;
}

function kinoSearch(body) {
  const params = new URLSearchParams(body || '');
  const q = (params.get('story') || '').toLowerCase();
  const found = KINO.concat([KINO_HIDDEN]).filter((m) => q && m.title.toLowerCase().indexOf(q) >= 0);
  return kinoLayout('Поиск', found.length ? found.map(kinoCard).join('\n') : '<p>Ничего не найдено</p>');
}

function kino(u, method, body) {
  const p = u.pathname;
  if (method === 'POST' && /do=search/.test(body || '')) return { body: kinoSearch(body) };
  if (p === '/') return { body: kinoList(1) };
  let m = /^\/page\/(\d+)\/$/.exec(p);
  if (m) {
    const html = kinoList(parseInt(m[1], 10));
    return html ? { body: html } : { status: 404, body: 'nf' };
  }
  if (p === '/engine/player.php') {
    const id = parseInt(u.searchParams.get('id'), 10);
    const mv = KINO.concat([KINO_HIDDEN]).find((x) => x.id === id);
    return mv ? { body: kinoPlayer(mv) } : { status: 404, body: 'nf' };
  }
  m = /^\/(films|serials)\/(\d+)-[^/]+\.html$/.exec(p);
  if (m) {
    const mv = KINO.concat([KINO_HIDDEN]).find((x) => x.id === parseInt(m[2], 10));
    return mv ? { body: kinoMovie(mv) } : { status: 404, body: 'nf' };
  }
  if (/^\/(films|serials|cartoons)\/$/.test(p)) return { body: kinoList(1) };
  return null;
}

/* ------------------------------------------------------------------ simple.test */

const SIMPLE = [
  { slug: 'interstellar', title: 'Interstellar', year: 2014, kind: 'sources' },
  { slug: 'dune-1984', title: 'Дюна', year: 1984, kind: 'videosrc' },
  { slug: 'fight-club', title: 'Бойцовский клуб', year: 1999, kind: 'jsonld' },
  { slug: 'pulp-fiction', title: 'Криминальное чтиво', year: 1994, kind: 'hlsjs' },
  { slug: 'dacha-2024', title: 'Лето на даче', year: 2024, kind: 'videosrc' },
];

function simpleCard(m, i) {
  if (i % 2) {
    return `<article class="item"><a href="/watch/${m.slug}" class="cover" style="background-image:url('/img/${m.slug}.webp')"></a>
      <h3><a href="/watch/${m.slug}">${esc(m.title)}</a></h3><span class="year">${m.year}</span></article>`;
  }
  return `<article class="item"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/img/${m.slug}.jpg" alt="">
      <h3><a href="/watch/${m.slug}">${esc(m.title)}</a></h3><span class="year">${m.year}</span></article>`;
}

function simplePage(page) {
  const items = page === 1 ? SIMPLE.slice(0, 3) : SIMPLE.slice(3);
  const next = page === 1 ? '<nav class="pages"><a class="next" href="/?page=2">Дальше</a></nav>' : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Мои фильмы</title></head><body>
    <header><a href="/">Домой</a> <a href="/about">О сайте</a></header>
    <section class="grid">${items.map(simpleCard).join('')}</section>${next}</body></html>`;
}

function simpleWatch(m) {
  let player = '';
  if (m.kind === 'sources') {
    player = `<video controls poster="/img/${m.slug}.jpg"><source src="/media/${m.slug}-1080.mp4" type="video/mp4" size="1080"><source src="/media/${m.slug}-720.mp4" type="video/mp4" size="720"><track kind="subtitles" src="/subs/${m.slug}.vtt" srclang="ru" label="Русские"></video>`;
  } else if (m.kind === 'videosrc') {
    player = `<video controls src="/media/${m.slug}.mp4"></video>`;
  } else if (m.kind === 'jsonld') {
    player = `<div id="app"></div><script type="application/ld+json">{"@context":"https://schema.org","@type":"Movie","name":"${m.title}","trailer":{"@type":"VideoObject","contentUrl":"https://simple.test/media/trailer.mp4"},"video":{"@type":"VideoObject","name":"${m.title}","contentUrl":"https://simple.test/media/${m.slug}-full.mp4"}}</script>`;
  } else if (m.kind === 'hlsjs') {
    player = `<video id="v" controls></video><script>var hls = new Hls(); hls.loadSource('/streams/${m.slug}/index.m3u8'); hls.attachMedia(document.getElementById('v'));</script>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(m.title)} — Мои фильмы</title>
    <meta property="og:title" content="${esc(m.title)}"><meta property="og:image" content="/img/${m.slug}.jpg"></head>
    <body><h1>${esc(m.title)} (${m.year})</h1>${player}<a href="/">Назад</a></body></html>`;
}

function simple(u) {
  if (u.pathname === '/') return { body: simplePage(u.searchParams.get('page') === '2' ? 2 : 1) };
  const m = /^\/watch\/([^/]+)$/.exec(u.pathname);
  if (m) {
    const mv = SIMPLE.find((x) => x.slug === m[1]);
    return mv ? { body: simpleWatch(mv) } : null;
  }
  return null;
}

/* ------------------------------------------------------------------ files.test */

function autoindex(dir, entries) {
  const rows = entries.map((e) => `<a href="${encodeURI(e)}">${esc(e)}</a>                 08-Dec-2026 10:00     123456789`).join('\n');
  return `<html><head><title>Index of ${dir}</title></head><body><h1>Index of ${dir}</h1><hr><pre><a href="../">../</a>\n${rows}\n</pre><hr></body></html>`;
}

function files(u) {
  if (u.pathname === '/movies/') return { body: autoindex('/movies/', ['Serials/', 'The.Matrix.1999.1080p.BluRay.x264.mp4', 'Inception.2010.720p.WEB-DL.mp4', 'Домашнее видео 2025.mp4', 'poster.jpg']) };
  if (u.pathname === '/movies/Serials/') return { body: autoindex('/movies/Serials/', ['Breaking.Bad.S01E01.720p.mp4', 'Breaking.Bad.S01E02.720p.mp4']) };
  return null;
}

/* ------------------------------------------------------------------ json.test */

function json(u) {
  if (u.pathname !== '/lampa.json') return null;
  return {
    type: 'application/json',
    body: JSON.stringify({
      movies: [
        { title: 'Матрица', year: 1999, type: 'movie', tmdb_id: 603, file: 'https://json.test/v/matrix.mp4', poster: '/p/matrix.jpg' },
        { title: 'Игра престолов', year: 2011, type: 'tv', tmdb_id: 1399, poster: '/p/got.jpg', episodes: [
          { title: 'Сезон 1 Серия 1', file: 'https://json.test/v/got_s1e1.mp4' },
          { title: 'Сезон 1 Серия 2', file: 'https://json.test/v/got_s1e2.mp4' },
        ] },
        { title: 'Мой фильм без базы', year: 2025, file: 'https://json.test/v/mine.m3u8' },
      ],
    }),
  };
}

function handle(url, method, body) {
  const u = new URL(url);
  if (u.hostname === 'kino.test' || u.hostname === 'nocors.test') return kino(u, method, body);
  if (u.hostname === 'simple.test') return simple(u);
  if (u.hostname === 'files.test') return files(u);
  if (u.hostname === 'json.test') return json(u);
  return null;
}

module.exports = { handle, KINO, KINO_HIDDEN, SIMPLE };
