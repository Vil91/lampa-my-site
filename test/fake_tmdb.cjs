// Поддельная база постеров (TMDB) для проверок: несколько известных фильмов,
// включая «ловушки» — две «Дюны», «Терминатор» и «Терминатор 2», «Аватар» и «Аватар: Путь воды».
const DB = [
  { id: 603, media_type: 'movie', title: 'Матрица', original_title: 'The Matrix', release_date: '1999-03-30', popularity: 90 },
  { id: 27205, media_type: 'movie', title: 'Начало', original_title: 'Inception', release_date: '2010-07-15', popularity: 95 },
  { id: 157336, media_type: 'movie', title: 'Интерстеллар', original_title: 'Interstellar', release_date: '2014-11-05', popularity: 99 },
  { id: 218, media_type: 'movie', title: 'Терминатор', original_title: 'The Terminator', release_date: '1984-10-26', popularity: 60 },
  { id: 280, media_type: 'movie', title: 'Терминатор 2: Судный день', original_title: 'Terminator 2: Judgment Day', release_date: '1991-07-03', popularity: 70 },
  { id: 19995, media_type: 'movie', title: 'Аватар', original_title: 'Avatar', release_date: '2009-12-10', popularity: 80 },
  { id: 76600, media_type: 'movie', title: 'Аватар: Путь воды', original_title: 'Avatar: The Way of Water', release_date: '2022-12-14', popularity: 85 },
  { id: 438631, media_type: 'movie', title: 'Дюна', original_title: 'Dune', release_date: '2021-09-15', popularity: 88 },
  { id: 841, media_type: 'movie', title: 'Дюна', original_title: 'Dune', release_date: '1984-12-14', popularity: 30 },
  { id: 550, media_type: 'movie', title: 'Бойцовский клуб', original_title: 'Fight Club', release_date: '1999-10-15', popularity: 75 },
  { id: 13, media_type: 'movie', title: 'Форрест Гамп', original_title: 'Forrest Gump', release_date: '1994-06-23', popularity: 77 },
  { id: 680, media_type: 'movie', title: 'Криминальное чтиво', original_title: 'Pulp Fiction', release_date: '1994-09-10', popularity: 74 },
  { id: 120, media_type: 'movie', title: 'Властелин колец: Братство кольца', original_title: 'The Lord of the Rings: The Fellowship of the Ring', release_date: '2001-12-18', popularity: 72 },
  { id: 122, media_type: 'movie', title: 'Властелин колец: Возвращение короля', original_title: 'The Lord of the Rings: The Return of the King', release_date: '2003-12-01', popularity: 71 },
  { id: 4935, media_type: 'movie', title: 'Ходячий замок', original_title: 'ハウルの動く城', release_date: '2004-09-09', popularity: 50 },
  { id: 1399, media_type: 'tv', name: 'Игра престолов', original_name: 'Game of Thrones', first_air_date: '2011-04-17', popularity: 98 },
  { id: 1396, media_type: 'tv', name: 'Во все тяжкие', original_name: 'Breaking Bad', first_air_date: '2008-01-20', popularity: 97 },
];

DB.forEach((m) => {
  m.poster_path = '/p' + m.id + '.jpg';
  m.backdrop_path = '/b' + m.id + '.jpg';
  m.vote_average = 7.5;
  m.overview = 'Описание «' + (m.title || m.name) + '» из базы постеров.';
  m.genre_ids = [18];
});

function norm(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9぀-ヿ一-鿿]+/g, ' ').trim();
}

function search(q) {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  return DB.filter((m) => {
    const hay = norm([m.title, m.original_title, m.name, m.original_name].join(' '));
    return words.every((w) => hay.indexOf(w) >= 0);
  }).sort((a, b) => b.popularity - a.popularity);
}

function details(type, id) {
  const m = DB.find((x) => x.id === id && x.media_type === type);
  if (!m) return null;
  const d = Object.assign({}, m, {
    genres: [{ id: 18, name: 'драма' }],
    production_countries: [{ iso_3166_1: 'US', name: 'США' }],
    production_companies: [],
    spoken_languages: [],
    status: 'Released',
    tagline: '',
    runtime: 120,
    vote_count: 1000,
    credits: { cast: [], crew: [] },
    videos: { results: [] },
    images: { backdrops: [], posters: [], logos: [] },
    keywords: { keywords: [], results: [] },
    release_dates: { results: [] },
    content_ratings: { results: [] },
    alternative_titles: { titles: [] },
    external_ids: {},
    recommendations: { results: [] },
    similar: { results: [] },
  });
  delete d.media_type;
  if (type === 'tv') {
    Object.assign(d, {
      number_of_seasons: 1,
      number_of_episodes: 3,
      episode_run_time: [50],
      seasons: [{ season_number: 1, episode_count: 3, name: 'Сезон 1', air_date: m.first_air_date, poster_path: m.poster_path }],
      last_episode_to_air: { season_number: 1, episode_number: 3, air_date: m.first_air_date },
      next_episode_to_air: null,
      networks: [],
      created_by: [],
    });
  }
  return d;
}

function list() {
  return { page: 1, total_pages: 1, total_results: DB.length, results: DB.map((m) => Object.assign({}, m)) };
}

function handle(url) {
  const u = new URL(url);
  if (!/themoviedb|tmdb/i.test(u.hostname)) return null;
  if (!/\/3\//.test(u.pathname)) return { body: [] }; // служебные списки Лампы (lgbt.json, blocked)
  const p = u.pathname.replace(/^.*?\/3\//, '');

  if (p === 'search/multi' || p === 'search/movie' || p === 'search/tv') {
    let res = search(u.searchParams.get('query') || '');
    if (p !== 'search/multi') res = res.filter((m) => m.media_type === p.split('/')[1]);
    return { body: { page: 1, total_pages: 1, total_results: res.length, results: res } };
  }

  let m = /^(movie|tv)\/(\d+)$/.exec(p);
  if (m) {
    const d = details(m[1], parseInt(m[2], 10));
    return d ? { body: d } : { status: 404, body: { status_code: 34 } };
  }

  m = /^tv\/(\d+)\/season\/(\d+)$/.exec(p);
  if (m) {
    const eps = [1, 2, 3].map((n) => ({ episode_number: n, season_number: parseInt(m[2], 10), name: 'Серия ' + n, air_date: '2011-04-17', still_path: null, overview: '', runtime: 50, vote_average: 8 }));
    return { body: { season_number: parseInt(m[2], 10), episodes: eps, name: 'Сезон ' + m[2] } };
  }

  if (/^(movie|tv)\/\d+\//.test(p)) return { body: { results: [], cast: [], crew: [], keywords: [], backdrops: [], posters: [], logos: [] } };
  if (/^genre\//.test(p)) return { body: { genres: [{ id: 18, name: 'драма' }] } };

  return { body: list() };
}

module.exports = { handle, DB };
