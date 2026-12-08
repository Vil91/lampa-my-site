/*!
 * «Мой сайт» — плагин для Lampa. Версия 1.0.1
 *
 * Что делает:
 *  1. Читает ваш сайт с фильмами (страницы с плеером, папку с файлами, JSON или M3U)
 *     и составляет список всех фильмов.
 *  2. В карточке любого фильма в Лампе появляется кнопка «Мой сайт»: плагин находит
 *     этот фильм на вашем сайте и включает его во встроенном плеере Лампы.
 *  3. В меню появляется раздел «Мой сайт»: все фильмы с сайта с родными постерами Лампы.
 *
 * Установка: Настройки → Расширения → Добавить плагин → ссылка на этот файл.
 * Адрес сайта: спросит при первом открытии (или Настройки → Мой сайт → Адрес сайта).
 * Можно сразу дописать адрес к ссылке плагина: .../my_site.js?site=https://ваш-сайт.ru
 *
 * Код намеренно на ES5 (var, function, без стрелок) — чтобы работал на старых ТВ.
 */
(function () {
    'use strict';

    if (window.my_site_plugin_ready) return;
    window.my_site_plugin_ready = true;

    var VERSION = '1.0.1';
    var NAME = 'Мой сайт';
    var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';

    var INDEX_KEY = 'my_site_index';
    var TMDB_KEY = 'my_site_tmdb';
    var LINKS_KEY = 'my_site_links';
    var INDEX_TTL = 1000 * 60 * 60 * 12;      // список фильмов обновляется раз в 12 часов
    var MISS_TTL = 1000 * 60 * 60 * 24 * 7;   // «не нашёл в базе постеров» — переспросить через неделю
    var MAX_PAGES = 400;
    var MAX_ITEMS = 6000;
    var PER_PAGE = 24;

    var ICON = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="2.5" y="4" width="19" height="13" rx="2.5" stroke="currentColor" stroke-width="2"/>' +
        '<path d="M10 7.8v5.4l4.6-2.7L10 7.8z" fill="currentColor"/>' +
        '<path d="M8 20.5h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

    var NO_POSTER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">' +
        '<rect width="300" height="450" fill="#22252b"/>' +
        '<rect x="95" y="170" width="110" height="80" rx="10" fill="none" stroke="#5b616e" stroke-width="8"/>' +
        '<path d="M138 192v36l30-18z" fill="#5b616e"/></svg>');

    var FOLDER_POSTER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">' +
        '<rect width="300" height="450" fill="#22252b"/>' +
        '<path d="M80 175h50l15 18h75v85H80z" fill="none" stroke="#5b616e" stroke-width="8" stroke-linejoin="round"/></svg>');

    /* ==================================================================
     * Мелкие помощники
     * ================================================================== */

    function trim(s) {
        return (s === null || s === undefined ? '' : String(s)).replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '');
    }

    function clean(s) {
        return trim(String(s === null || s === undefined ? '' : s).replace(/[\s\u00a0]+/g, ' '));
    }

    function str(v) {
        return typeof v === 'string' || typeof v === 'number' ? trim(v) : '';
    }

    function startsWith(s, p) {
        return String(s).lastIndexOf(p, 0) === 0;
    }

    function isArray(a) {
        return Object.prototype.toString.call(a) === '[object Array]';
    }

    function each(list, fn) {
        if (!list) return;
        for (var i = 0; i < list.length; i++) fn(list[i], i);
    }

    function now() {
        return new Date().getTime();
    }

    function decodeSafe(s) {
        try {
            return decodeURIComponent(s);
        } catch (e) {
            return s;
        }
    }

    function stripTags(s) {
        return String(s || '').replace(/<[^>]*>/g, ' ');
    }

    function textOf(el) {
        return el ? clean(el.textContent) : '';
    }

    function tryJson(s) {
        try {
            return JSON.parse(s);
        } catch (e) {
            return null;
        }
    }

    /* Ограниченная параллельность: fn(item, done) для каждого элемента */
    function mapLimit(list, limit, fn, done) {
        var result = new Array(list.length);
        var next = 0;
        var active = 0;
        var finished = 0;

        if (!list.length) return done(result);

        function run() {
            while (active < limit && next < list.length) {
                (function (k) {
                    active++;
                    fn(list[k], function (value) {
                        result[k] = value;
                        active--;
                        finished++;
                        if (finished === list.length) done(result);
                        else run();
                    });
                })(next++);
            }
        }

        run();
    }

    /* ==================================================================
     * Адреса
     * ================================================================== */

    function parseUrl(url) {
        var m = /^([a-z][a-z0-9+.\-]*:)?(\/\/([^\/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(url || '') || [];
        return {
            protocol: (m[1] || '').toLowerCase(),
            host: (m[3] || '').toLowerCase(),
            path: m[4] || '',
            query: m[5] || '',
            hash: m[6] || ''
        };
    }

    function normalizePath(path) {
        var parts = path.split('/');
        var out = [];

        for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            var last = i === parts.length - 1;

            if (p === '.') {
                if (last) out.push('');
                continue;
            }
            if (p === '..') {
                if (out.length > 1) out.pop();
                if (last) out.push('');
                continue;
            }
            out.push(p);
        }

        return out.join('/');
    }

    function normalizeRef(ref) {
        var m = /^([^?#]*)(.*)$/.exec(ref);
        return normalizePath(m[1]) + m[2];
    }

    function absUrl(url, base) {
        url = trim(url).replace(/&amp;/g, '&');
        if (!url) return '';
        if (/^[a-z][a-z0-9+.\-]*:/i.test(url)) return url;

        var b = parseUrl(base);
        var proto = b.protocol || 'https:';
        var origin = proto + '//' + b.host;

        if (startsWith(url, '//')) return proto + url;
        if (url.charAt(0) === '/') return origin + normalizeRef(url);
        if (url.charAt(0) === '?') return origin + (b.path || '/') + url;
        if (url.charAt(0) === '#') return origin + (b.path || '/') + b.query + url;

        var dir = (b.path || '/').replace(/[^\/]*$/, '') || '/';
        return origin + normalizeRef(dir + url);
    }

    function stripHash(url) {
        return String(url || '').split('#')[0];
    }

    function hostKey(url) {
        return parseUrl(url).host.replace(/^www\./, '');
    }

    function originOf(url) {
        var u = parseUrl(url);
        return u.protocol + '//' + u.host + '/';
    }

    function normalizeSite(v) {
        v = trim(v);
        if (!v) return '';
        if (!/^https?:\/\//i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
        if (!parseUrl(v).path) v += '/';
        return v;
    }

    var VIDEO_EXT = /\.(m3u8|mp4|m4v|webm|mkv|mov|avi|mpd|flv|ts)$/i;

    function looksVideo(url) {
        var u = parseUrl(url);
        return VIDEO_EXT.test(u.path) || /\.(m3u8|mpd)(\?|$)/i.test(url);
    }

    /* ==================================================================
     * Сеть
     * ================================================================== */

    function proxify(url) {
        var proxy = trim(Lampa.Storage.get('my_site_proxy', ''));

        if (!proxy || !/^https?:/i.test(url)) return url;
        if (proxy.indexOf('{url}') >= 0) return proxy.replace('{url}', encodeURIComponent(url));

        return proxy + url;
    }

    function errorText(network, xhr, exc) {
        try {
            if (xhr && xhr.status === 404) return 'страница не найдена (404)';
            if (xhr && xhr.status === 403) return 'сайт не пустил (403)';
            if (xhr && xhr.status === 0) return 'нет ответа. Проверьте адрес. Если он верный — сайт не разрешает чтение из Лампы: нужен заголовок CORS на сайте или прокси (Настройки → Мой сайт)';
            return network.errorDecode(xhr, exc) || 'ошибка сети';
        } catch (e) {
            return 'ошибка сети';
        }
    }

    function Fetcher() {
        var network = new Lampa.Reguest();
        var cache = {};

        this.get = function (url, ok, fail, post) {
            var key = url + (post ? '|' + JSON.stringify(post) : '');

            if (cache[key]) return ok(cache[key]);

            network.native(proxify(url), function (data) {
                if (typeof data !== 'string') {
                    try {
                        data = JSON.stringify(data);
                    } catch (e) {
                        data = '';
                    }
                }
                cache[key] = data;
                ok(data);
            }, function (xhr, exc) {
                fail(errorText(network, xhr, exc));
            }, post || false, {
                dataType: 'text',
                timeout: 1000 * 20
            });
        };

        this.clear = function () {
            network.clear();
            cache = {};
        };
    }

    /* ==================================================================
     * HTML
     * ================================================================== */

    function parseHtml(text) {
        var doc = null;

        try {
            doc = new DOMParser().parseFromString(text, 'text/html');
        } catch (e) {
            doc = null;
        }

        if (!doc || !doc.body) {
            try {
                doc = document.implementation.createHTMLDocument('');
                doc.documentElement.innerHTML = text;
            } catch (e) {
                doc = null;
            }
        }

        return doc;
    }

    function baseOf(doc, url) {
        var b = doc.querySelector('base[href]');
        return b ? absUrl(b.getAttribute('href'), url) : url;
    }

    function metaContent(doc, name) {
        var el = doc.querySelector('meta[property="' + name + '"]') || doc.querySelector('meta[name="' + name + '"]');
        return el ? trim(el.getAttribute('content')) : '';
    }

    var BAD_IMG = /(^data:)|(\.svg(\?|$))|((^|\/)(blank|spacer|pixel|lazy|placeholder|loading|loader|no[-_]?(image|poster|photo))[^\/]*$)/i;
    var IMG_ATTRS = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-srcset', 'data-poster', 'srcset', 'src'];

    function pickSrcset(v) {
        var best = '';
        var bestW = -1;

        each(v.split(/,\s+/), function (part) {
            var bits = trim(part).split(/\s+/);
            var w = parseFloat(bits[1]) || 0;
            if (bits[0] && w >= bestW) {
                best = bits[0];
                bestW = w;
            }
        });

        return best;
    }

    function imgSrc(img, base) {
        if (!img || !img.getAttribute) return '';

        for (var i = 0; i < IMG_ATTRS.length; i++) {
            var v = trim(img.getAttribute(IMG_ATTRS[i]));
            if (!v) continue;
            if (/srcset/.test(IMG_ATTRS[i])) v = pickSrcset(v);
            if (!v || BAD_IMG.test(v.split('?')[0]) || /^data:/i.test(v)) continue;
            return absUrl(v, base);
        }

        return '';
    }

    function bgImage(el, base) {
        if (!el || !el.getAttribute) return '';

        var style = el.getAttribute('style') || '';
        var m = /background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(style);
        if (m && !BAD_IMG.test(m[1])) return absUrl(m[1], base);

        var d = el.getAttribute('data-bg') || el.getAttribute('data-background') || el.getAttribute('data-background-image');
        if (d) {
            d = d.replace(/^url\(\s*['"]?|['"]?\s*\)$/g, '');
            if (!BAD_IMG.test(d)) return absUrl(d, base);
        }

        return '';
    }

    function findPoster(root, base) {
        if (!root || !root.querySelectorAll) return '';

        var src = bgImage(root, base);
        if (src) return src;

        var imgs = root.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
            src = imgSrc(imgs[i], base);
            if (src) return src;
        }

        var sources = root.querySelectorAll('picture source[srcset], picture source[data-srcset]');
        for (var j = 0; j < sources.length; j++) {
            src = pickSrcset(sources[j].getAttribute('data-srcset') || sources[j].getAttribute('srcset') || '');
            if (src && !BAD_IMG.test(src)) return absUrl(src, base);
        }

        var bgs = root.querySelectorAll('[style*="url("], [data-bg], [data-background], [data-background-image]');
        for (var k = 0; k < bgs.length; k++) {
            src = bgImage(bgs[k], base);
            if (src) return src;
        }

        return '';
    }

    /* ==================================================================
     * Названия и сравнение
     * ================================================================== */

    var GENERIC_TITLE = /^(смотреть|смотреть онлайн|смотреть фильм|подробнее|далее|читать далее|перейти|открыть|play|watch|watch now|more|read more|details|hd|full ?hd|4k|uhd|new|новинка|новинки|трейлер|trailer|фильм|сериал|онлайн|\d+(\.\d+)?|\d+p|[^a-zа-яё0-9]*)$/i;

    function tidyTitle(s) {
        s = clean(stripTags(s));
        var cut = s.replace(/\s*[\-–—|:,]?\s*(смотреть|watch)(?=\s|$).*$/i, '')
            .replace(/\s*(онлайн|online)\s+(бесплатно|в хорошем качестве|free).*$/i, '')
            .replace(/\s*(бесплатно\s+)?в хорошем качестве.*$/i, '');
        cut = clean(cut);
        return cut.length >= 1 ? cut : s;
    }

    function goodTitle(s) {
        s = tidyTitle(s);
        return s.length >= 1 && s.length <= 160 && !GENERIC_TITLE.test(s) ? s : '';
    }

    function pushTitle(list, s) {
        s = clean(s);
        if (s && s.length <= 300) list.push(s);
    }

    function pickTitle(list) {
        for (var i = 0; i < list.length; i++) {
            var t = goodTitle(list[i]);
            if (t) return t;
        }
        return '';
    }

    function yearOf(s) {
        var m = /(?:^|[^\d])(19[2-9]\d|20[0-4]\d)(?:[^\d]|$)/.exec(String(s || ''));
        return m ? parseInt(m[1], 10) : 0;
    }

    function yearInBrackets(s) {
        var m = /[(\[]\s*(19[2-9]\d|20[0-4]\d)\s*[)\]]/.exec(String(s || ''));
        return m ? parseInt(m[1], 10) : 0;
    }

    function displayTitle(s) {
        return clean(String(s || '').replace(/\s*[(\[]\s*(19|20)\d\d\s*[)\]]\s*/g, ' '));
    }

    function slugTitle(url) {
        var seg = parseUrl(url).path.replace(/\/+$/, '').split('/').pop() || '';
        seg = decodeSafe(seg).replace(/\.[a-z0-9]{1,5}$/i, '').replace(/^\d+[-_]/, '');
        return clean(seg.replace(/[-_+.]+/g, ' '));
    }

    function fileTitle(url) {
        var name = decodeSafe(parseUrl(url).path.split('/').pop() || '');
        name = name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]+/g, ' ');

        var y = /(^|[\s(\[])((?:19|20)\d\d)([\s)\]]|$)/.exec(name);
        if (y && y.index > 0) name = name.slice(0, y.index) + ' (' + y[2] + ')';

        name = name.replace(/\b(2160p|1080p|720p|480p|360p|4k|uhd|hdr|bdrip|brrip|blu ?ray|web ?dl|webrip|hdrip|dvdrip|hdtv|x264|x265|h264|h265|hevc|aac|ac3|dts)\b.*$/i, '');

        return clean(name.replace(/\s*-\s*$/, ''));
    }

    function looksSeries(s) {
        return /(сезон|серия|серии|сериал|season|episode|serial|s\d{1,2}e\d{1,3})/i.test(String(s || ''));
    }

    function normTitle(s) {
        s = String(s || '').toLowerCase().replace(/ё/g, 'е');
        s = stripTags(s).replace(/&[a-z]+;|&#\d+;/g, ' ');
        s = s.replace(/[\s!-\/:-@\[-`{-~\u00a0-\u00bf\u2010-\u206f\u2190-\u2bff\u3000-\u303f№]+/g, ' ');
        return trim(s);
    }

    function titleVariants(raw) {
        var out = [];
        var s = String(raw || '').replace(/[(\[]\s*(19|20)\d\d\s*[)\]]/g, ' ');
        var parts = s.split(/\s+[\/|]\s+|\s*\/\s*(?=[A-Za-z])/);

        each(parts, function (p) {
            p = p.replace(/\s*\((?:сериал|фильм|мультфильм|мультсериал|аниме|tv|мини-сериал)[^)]*\)/gi, ' ')
                .replace(/[\s._\-]*s\d{1,2}[\s._\-]*e\d{1,3}.*$/i, '')
                .replace(/\s*\d+\s*(?:-?й\s*)?сезон.*$/i, '')
                .replace(/\s*(?:сезон|season)\s*\d+.*$/i, '');

            var n = normTitle(p);
            if (n && out.indexOf(n) < 0) out.push(n);

            var n2 = normTitle(p.replace(/\s(19|20)\d\d\s*$/, ''));
            if (n2 && out.indexOf(n2) < 0) out.push(n2);
        });

        return out;
    }

    function bigrams(s) {
        var list = [];
        for (var i = 0; i < s.length - 1; i++) list.push(s.substr(i, 2));
        return list;
    }

    function dice(a, b) {
        if (a === b) return 1;
        if (a.length < 2 || b.length < 2) return 0;

        var A = bigrams(a);
        var B = bigrams(b);
        var counts = {};
        var shared = 0;

        each(A, function (g) {
            counts[g] = (counts[g] || 0) + 1;
        });
        each(B, function (g) {
            if (counts[g]) {
                counts[g]--;
                shared++;
            }
        });

        return (2 * shared) / (A.length + B.length);
    }

    function digitsOf(s) {
        return (String(s).match(/\d+/g) || []).join(',');
    }

    /* похожесть двух уже нормализованных названий, 0…1 */
    function similarity(a, b, sameYear) {
        if (!a || !b) return 0;
        if (a === b) return 1;

        /* быстрый отсев: при такой разнице длин похожесть всё равно ниже 0.6 */
        var la = a.length;
        var lb = b.length;
        if (Math.min(la, lb) / Math.max(la, lb) < 0.42) return 0;

        var score = dice(a.replace(/ /g, ''), b.replace(/ /g, ''));

        if (digitsOf(a) !== digitsOf(b)) score *= sameYear ? 0.92 : 0.6;

        return score;
    }

    function cardYear(card) {
        return parseInt(String(card.release_date || card.first_air_date || card.year || '').slice(0, 4), 10) || 0;
    }

    function cardType(card) {
        return card.original_name || card.first_air_date || card.number_of_seasons || card.media_type === 'tv' ? 'tv' : 'movie';
    }

    function cardTitles(card) {
        var list = [];

        each([card.title, card.name, card.original_title, card.original_name], function (t) {
            each(titleVariants(t), function (v) {
                if (list.indexOf(v) < 0) list.push(v);
            });
        });

        return list;
    }

    /* насколько фильм с сайта (item) похож на карточку Лампы (card) */
    function matchScore(item, card) {
        var iv = item.v || titleVariants(item.t);
        var cv = cardTitles(card);
        var iy = item.y || 0;
        var cy = cardYear(card);
        var sameYear = iy && cy && iy === cy;
        var best = 0;

        each(iv, function (a) {
            each(cv, function (b) {
                var s = similarity(a, b, sameYear);
                if (s > best) best = s;
            });
        });

        if (iy && cy) {
            var d = Math.abs(iy - cy);
            if (d === 0) best += 0.05;
            else if (d > 1) best *= 0.5;
        }

        if (item.s && cardType(card) === 'movie') best *= 0.85;

        return best;
    }

    /* ==================================================================
     * Список фильмов на странице сайта
     * ================================================================== */

    function shapeOf(url) {
        var p = parseUrl(url);
        var segs = p.path.split('/');
        var idx = segs.length - 1;
        var out = [];

        if (segs[idx] === '' && idx > 0) idx--;

        for (var i = 0; i < segs.length; i++) {
            var s = segs[i];
            if (i === idx && s) {
                var m = /(\.[a-z0-9]{1,5})$/i.exec(s);
                s = '*' + (m ? m[1].toLowerCase() : '');
            } else {
                s = s.replace(/\d+/g, '#');
            }
            out.push(s);
        }

        return out.join('/') + p.query.replace(/=[^&]*/g, '=');
    }

    /* /films/*.html и /serials/*.html → /~/*.html (папки любые, глубина та же) */
    function familyOf(shape) {
        var q = shape.indexOf('?');
        var path = q >= 0 ? shape.slice(0, q) : shape;
        var segs = path.split('/');

        for (var i = 1; i < segs.length; i++) {
            if (segs[i] && segs[i].charAt(0) !== '*') segs[i] = '~';
        }

        return segs.join('/') + (q >= 0 ? shape.slice(q) : '');
    }

    function cardBox(el, inGroup, base) {
        var box = el;
        var node = el.parentNode;
        var depth = 0;

        while (node && node.nodeType === 1 && depth < 5 && node.tagName !== 'BODY' && node.tagName !== 'HTML') {
            var links = node.querySelectorAll('a[href]');
            var seen = {};
            var count = 0;

            for (var i = 0; i < links.length; i++) {
                var u = stripHash(absUrl(links[i].getAttribute('href'), base));
                if (inGroup[u] && !seen[u]) {
                    seen[u] = 1;
                    count++;
                    if (count > 1) break;
                }
            }

            if (count > 1) break;

            box = node;
            node = node.parentNode;
            depth++;
        }

        return box;
    }

    var TITLE_SEL = 'h1,h2,h3,h4,h5,[itemprop="name"],[class*="title"],[class*="name"]';
    var SKIP_LINK = /\.(jpe?g|png|gif|webp|svg|ico|css|js|json|xml|rss|txt|pdf|zip|rar|7z|torrent)$/i;

    function collectCards(doc, base, pageUrl) {
        var host = hostKey(pageUrl);
        var current = stripHash(pageUrl);
        var home = originOf(pageUrl);
        var map = {};
        var order = [];
        var anchors = doc.querySelectorAll('a[href]');

        for (var i = 0; i < anchors.length; i++) {
            var a = anchors[i];
            var href = stripHash(absUrl(a.getAttribute('href'), base));

            if (!/^https?:\/\//i.test(href) || hostKey(href) !== host) continue;
            if (href === current || href === home || href + '/' === home) continue;
            if (SKIP_LINK.test(parseUrl(href).path) || looksVideo(href)) continue;

            var e = map[href];
            if (!e) {
                e = map[href] = {url: href, els: [], titles: [], poster: ''};
                order.push(e);
            }

            e.els.push(a);

            if (!e.poster) e.poster = findPoster(a, base);

            var img = a.querySelector('img');
            if (img) {
                pushTitle(e.titles, img.getAttribute('alt'));
                pushTitle(e.titles, img.getAttribute('title'));
            }
            pushTitle(e.titles, a.getAttribute('title'));
            pushTitle(e.titles, a.textContent);
        }

        /*
         * Группируем ссылки по «форме» адреса: у карточек фильмов она одинаковая.
         * Похожие формы (/films/1-x.html и /serials/2-y.html) объединяем в одну «семью».
         */
        var groups = {};
        var keys = [];

        each(order, function (e) {
            e.shape = shapeOf(e.url);

            var f = familyOf(e.shape);
            if (!groups[f]) {
                groups[f] = {list: [], shapes: {}};
                keys.push(f);
            }
            groups[f].list.push(e);
            groups[f].shapes[e.shape] = (groups[f].shapes[e.shape] || 0) + 1;
        });

        var best = null;

        each(keys, function (k) {
            var g = groups[k];
            if (g.list.length < 2) return;

            var inGroup = {};
            each(g.list, function (e) {
                inGroup[e.url] = 1;
            });

            g.posters = 0;
            each(g.list, function (e) {
                e.box = cardBox(e.els[0], inGroup, base);
                e.poster2 = e.poster || findPoster(e.box, base);
                if (e.poster2) g.posters++;
            });

            g.score = g.posters * 3 + g.list.length;
            if (!best || g.score > best.score) best = g;
        });

        if (!best) return [];

        /* Есть постеры — берём только карточки с постером (отсекаем меню и рубрики).
           Список без картинок — берём самую частую форму адреса. */
        var strict = (best.posters >= 3 && best.posters >= best.list.length * 0.3) || best.posters >= Math.max(2, best.list.length * 0.5);
        var mainShape = '';
        var mainCount = 0;

        for (var sh in best.shapes) {
            if (best.shapes.hasOwnProperty(sh) && best.shapes[sh] > mainCount) {
                mainCount = best.shapes[sh];
                mainShape = sh;
            }
        }

        var out = [];

        each(best.list, function (e) {
            if (strict ? !e.poster2 : e.shape !== mainShape) return;

            var titles = [];
            var heading = e.box && e.box !== e.els[0] ? e.box.querySelector(TITLE_SEL) : null;

            if (heading) pushTitle(titles, heading.textContent);
            titles = titles.concat(e.titles);

            var title = pickTitle(titles) || slugTitle(e.url);
            var year = yearInBrackets(title) || yearOf(title);

            if (!year) {
                each(titles, function (t) {
                    if (!year) year = yearInBrackets(t);
                });
            }

            if (!year && e.box) {
                var y = e.box.querySelector('[class*="year"], [itemprop="dateCreated"], [itemprop="datePublished"]');
                if (y) year = yearOf(y.textContent);
            }

            out.push({
                url: e.url,
                title: displayTitle(title) || title,
                year: year,
                poster: e.poster2 || '',
                kind: 'page',
                series: looksSeries(title + ' ' + e.url)
            });
        });

        return out;
    }

    function collectVideoLinks(doc, base) {
        var anchors = doc.querySelectorAll('a[href]');
        var seen = {};
        var out = [];

        for (var i = 0; i < anchors.length; i++) {
            var href = stripHash(absUrl(anchors[i].getAttribute('href'), base));
            if (!/^https?:\/\//i.test(href) || seen[href] || !looksVideo(href)) continue;
            seen[href] = 1;

            var title = fileTitle(href);
            out.push({
                url: href,
                title: displayTitle(title) || title,
                year: yearInBrackets(title),
                poster: findPoster(anchors[i], base),
                kind: 'video',
                series: looksSeries(title)
            });
        }

        return out;
    }

    /* Файлы серий (Name.S01E02.mp4, Name 1x02.mkv) собираем в один сериал с плейлистом */
    function groupEpisodes(files, pageUrl) {
        var groups = {};
        var out = [];

        each(files, function (f) {
            var name = decodeSafe(parseUrl(f.url).path.split('/').pop() || '');
            var m = /^(.*?)[\s._\-\[(]*s(\d{1,2})[\s._\-]*e(\d{1,3})/i.exec(name) || /^(.*?)[\s._\-]+(\d{1,2})x(\d{1,3})(?!\d)/i.exec(name);
            var title = m ? clean(m[1].replace(/[._]+/g, ' ').replace(/\s*-\s*$/, '')) : '';

            if (!title) return out.push(f);

            var key = normTitle(title);
            var g = groups[key];

            if (!g) {
                g = groups[key] = {
                    url: stripHash(pageUrl).split('?')[0] + '#' + encodeURIComponent(key),
                    title: displayTitle(title) || title,
                    year: yearInBrackets(title) || yearOf(title),
                    poster: '',
                    kind: 'list',
                    list: [],
                    series: true
                };
                out.push(g);
            }

            g.list.push({s: parseInt(m[2], 10), e: parseInt(m[3], 10), url: f.url});
        });

        each(out, function (it) {
            if (it.kind !== 'list') return;

            it.list.sort(function (a, b) {
                return a.s - b.s || a.e - b.e;
            });

            for (var i = 0; i < it.list.length; i++) {
                var ep = it.list[i];
                it.list[i] = {title: 'Сезон ' + ep.s + ' / Серия ' + ep.e, url: ep.url, quality: null, subtitles: []};
            }
        });

        return out;
    }

    function isDirIndex(doc) {
        var t = textOf(doc.querySelector('title'));
        var h = textOf(doc.querySelector('h1'));
        return /^index of\b/i.test(t) || /^index of\b/i.test(h) || /^directory listing/i.test(t);
    }

    function collectFolders(doc, base, pageUrl) {
        var dir = stripHash(pageUrl).split('?')[0].replace(/[^\/]*$/, '');
        var anchors = doc.querySelectorAll('a[href]');
        var seen = {};
        var out = [];

        for (var i = 0; i < anchors.length; i++) {
            var href = stripHash(absUrl(anchors[i].getAttribute('href'), base)).split('?')[0];
            if (!/\/$/.test(href) || !startsWith(href, dir) || href === dir || seen[href]) continue;
            seen[href] = 1;
            out.push(href);
        }

        return out;
    }

    var NEXT_TEXT = /^(далее|дальше|следующая|следующая страница|вперед|вперёд|next|next page|older|older posts|»|›|→|>|>>|»»|показать ещё|показать еще|загрузить ещё|загрузить еще|load more)$/i;
    var NEXT_CLASS = /(^|[\s_\-])(next|pnext|nextpostslink|pagination-next|page-next|next-page|nav-next)([\s_\-]|$)/i;

    function findNext(doc, base, url, pageNum, items) {
        var current = stripHash(url);
        var host = hostKey(url);
        var isItem = {};

        each(items, function (it) {
            isItem[it.url] = 1;
        });

        function ok(h) {
            if (!h) return '';
            h = stripHash(absUrl(h, base));
            return /^https?:/i.test(h) && hostKey(h) === host && h !== current && !isItem[h] ? h : '';
        }

        var rel = doc.querySelector('link[rel="next"], a[rel~="next"]');
        var found = rel ? ok(rel.getAttribute('href')) : '';
        if (found) return found;

        var want = String((pageNum || 1) + 1);
        var byClass = '';
        var byNum = '';
        var byText = '';
        var anchors = doc.querySelectorAll('a[href]');

        for (var i = 0; i < anchors.length; i++) {
            var a = anchors[i];
            var u = ok(a.getAttribute('href'));
            if (!u) continue;

            var txt = clean(a.textContent);
            var cls = (a.getAttribute('class') || '') + ' ' + (a.id || '') + ' ' +
                (a.parentNode && a.parentNode.getAttribute ? (a.parentNode.getAttribute('class') || '') : '');

            if (!byClass && NEXT_CLASS.test(cls)) byClass = u;
            if (!byNum && txt === want && u.indexOf(want) >= 0) byNum = u;
            if (!byText && NEXT_TEXT.test(txt)) byText = u;
        }

        return byClass || byNum || byText || '';
    }

    function findSearchForm(doc, base) {
        var forms = doc.querySelectorAll('form');

        for (var i = 0; i < forms.length; i++) {
            var f = forms[i];
            var input = f.querySelector('input[type="search"]') ||
                f.querySelector('input[name="story"], input[name="q"], input[name="s"], input[name="query"], input[name="search"], input[name="keyword"], input[name="text"], input[name="title"]');

            if (!input || !input.getAttribute('name')) continue;

            var extra = {};
            each(f.querySelectorAll('input[type="hidden"][name]'), function (h) {
                extra[h.getAttribute('name')] = h.getAttribute('value') || '';
            });

            return {
                action: absUrl(f.getAttribute('action') || '', base) || base,
                method: (f.getAttribute('method') || 'get').toLowerCase() === 'post' ? 'post' : 'get',
                field: input.getAttribute('name'),
                extra: extra
            };
        }

        return null;
    }

    function findList(obj) {
        if (!obj || typeof obj !== 'object') return null;

        var keys = ['results', 'items', 'movies', 'films', 'videos', 'data', 'list', 'playlist', 'catalog', 'content', 'docs'];
        for (var i = 0; i < keys.length; i++) {
            var v = obj[keys[i]];
            if (isArray(v)) return v;
            if (v && typeof v === 'object') {
                var inner = findList(v);
                if (inner) return inner;
            }
        }

        for (var k in obj) {
            if (obj.hasOwnProperty(k) && isArray(obj[k]) && obj[k].length && typeof obj[k][0] === 'object') return obj[k];
        }

        return null;
    }

    function parseJsonListing(json, url) {
        var list = isArray(json) ? json : findList(json) || [];
        var items = [];

        each(list, function (o) {
            if (!o || typeof o !== 'object') return;

            var title = str(o.title || o.name || o.ru_title || o.title_ru || o.original_title || o.orig_title);
            var video = str(o.file || o.video || o.stream || o.src || o.video_url || o.stream_url || o.m3u8 || o.mp4);
            var link = str(o.url || o.link || o.page || o.href || o.page_url);
            var nested = o.playlist || o.folder || o.episodes || o.seasons;

            if (!video && link && looksVideo(link)) {
                video = link;
                link = '';
            }

            var inline = [];
            if (isArray(nested)) flattenPlaylist(nested, '', url, inline, true);

            if (!video && !link && !inline.length) return;

            var poster = str(o.poster || o.poster_url || o.image || o.img || o.cover || o.thumb || o.thumbnail || o.picture || o.preview);
            var year = parseInt(o.year, 10) || parseInt(String(o.release_date || o.date || '').slice(0, 4), 10) || yearInBrackets(title);
            var target = video || link || (url + '#' + encodeURIComponent(title || items.length));
            var type = str(o.type || o.media_type).toLowerCase();

            items.push({
                url: absUrl(target, url),
                title: displayTitle(title) || fileTitle(video || link),
                original: str(o.original_title || o.orig_title || o.title_en || o.title_orig),
                year: year > 1900 ? year : 0,
                poster: poster ? absUrl(poster, url) : '',
                kind: inline.length ? 'list' : (video ? 'video' : 'page'),
                list: inline.length ? inline : null,
                series: type === 'tv' || type === 'serial' || type === 'series' || inline.length > 1,
                tmdb: parseInt(o.tmdb_id || o.tmdb || o.tmdbId, 10) || 0,
                tmdbType: type === 'tv' || type === 'serial' || type === 'series' ? 'tv' : (type === 'movie' || type === 'film' ? 'movie' : '')
            });
        });

        var next = !isArray(json) && json ? str(json.next || json.next_page || json.next_page_url) : '';

        return {items: items, next: next ? absUrl(next, url) : '', folders: [], search: null};
    }

    function m3uAttr(line, name) {
        var m = new RegExp(name + '="([^"]*)"', 'i').exec(line);
        return m ? m[1] : '';
    }

    function parseM3U(text, url) {
        if (/#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/i.test(text)) {
            var t = fileTitle(url);
            return {items: [{url: url, title: displayTitle(t) || t, year: yearInBrackets(t), poster: '', kind: 'video'}], next: '', folders: []};
        }

        var items = [];
        var info = null;

        each(text.split(/\r?\n/), function (line) {
            line = trim(line);
            if (!line) return;

            if (/^#EXTINF/i.test(line)) {
                var inQuote = false;
                var title = '';
                for (var i = line.indexOf(':') + 1; i < line.length; i++) {
                    var c = line.charAt(i);
                    if (c === '"') inQuote = !inQuote;
                    if (c === ',' && !inQuote) {
                        title = line.slice(i + 1);
                        break;
                    }
                }
                info = {title: clean(title), poster: m3uAttr(line, 'tvg-logo')};
            } else if (line.charAt(0) !== '#') {
                var u = absUrl(line, url);
                var name = info && info.title ? info.title : fileTitle(u);
                items.push({
                    url: u,
                    title: displayTitle(name) || name,
                    year: yearInBrackets(name),
                    poster: info && info.poster ? absUrl(info.poster, url) : '',
                    kind: 'video',
                    series: looksSeries(name)
                });
                info = null;
            }
        });

        return {items: items, next: '', folders: [], search: null};
    }

    /* Главный разбор страницы-списка. Возвращает {items, next, folders, search} */
    function parseListing(text, url, pageNum) {
        var t = trim(text);
        var first = t.charAt(0);

        if (first === '[' || first === '{') {
            var json = tryJson(t);
            if (json) return parseJsonListing(json, url);
        }

        if (/^#EXTM3U/i.test(t)) return parseM3U(t, url);

        var doc = parseHtml(text);
        if (!doc) return {items: [], next: '', folders: [], search: null};

        var base = baseOf(doc, url);
        var res = {items: [], next: '', folders: [], search: findSearchForm(doc, base)};
        var dirIndex = isDirIndex(doc);
        var files = collectVideoLinks(doc, base);
        var cards = dirIndex ? [] : collectCards(doc, base, url);

        if (dirIndex || files.length >= Math.max(2, cards.length)) {
            res.items = groupEpisodes(files, url);
            if (dirIndex) res.folders = collectFolders(doc, base, url);
        } else {
            res.items = cards;
            res.next = findNext(doc, base, url, pageNum, cards);
        }

        if (!res.items.length && !res.folders.length) {
            var page = parseVideoPage(text, url, doc);
            if (page.playlist.length) {
                res.items = [{
                    url: stripHash(url),
                    title: displayTitle(page.title) || slugTitle(url),
                    year: yearInBrackets(page.title) || yearOf(page.title),
                    poster: page.poster,
                    kind: 'page',
                    series: page.playlist.length > 1
                }];
            }
        }

        return res;
    }

    /* ==================================================================
     * Видео на странице фильма
     * ================================================================== */

    function unescapeJs(text) {
        return String(text || '')
            .replace(/\\\//g, '/')
            .replace(/\\u002[fF]/g, '/')
            .replace(/\\u0026/g, '&')
            .replace(/&amp;/g, '&');
    }

    function unescapeStr(s) {
        return s.replace(/\\u([0-9a-fA-F]{4})/g, function (m, h) {
            return String.fromCharCode(parseInt(h, 16));
        }).replace(/\\(.)/g, '$1');
    }

    function readString(raw, pos) {
        var quote = raw.charAt(pos);
        var limit = Math.min(raw.length, pos + 200000);

        for (var i = pos + 1; i < limit; i++) {
            var c = raw.charAt(i);
            if (c === '\\') {
                i++;
                continue;
            }
            if (c === quote) return {value: unescapeStr(raw.slice(pos + 1, i)), end: i + 1};
        }

        return null;
    }

    function readBracket(raw, pos) {
        var depth = 0;
        var quote = '';
        var limit = Math.min(raw.length, pos + 500000);

        for (var i = pos; i < limit; i++) {
            var c = raw.charAt(i);

            if (quote) {
                if (c === '\\') i++;
                else if (c === quote) quote = '';
                continue;
            }

            if (c === '"' || c === "'") quote = c;
            else if (c === '[' || c === '{') depth++;
            else if (c === ']' || c === '}') {
                depth--;
                if (depth === 0) return {value: raw.slice(pos, i + 1), end: i + 1};
            }
        }

        return null;
    }

    function looseJson(s) {
        var v = tryJson(s);
        if (v !== null) return v;

        var t = s.replace(/'((?:\\.|[^'\\])*)'/g, function (m, inner) {
            return '"' + inner.replace(/\\'/g, "'").replace(/"/g, '\\"') + '"';
        }).replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":').replace(/,\s*([}\]])/g, '$1');

        return tryJson(t);
    }

    function qualityFromText(s) {
        var m = /(2160|1440|1080|720|576|480|360|240)\s*[pр]?(?![\d])/i.exec(String(s || ''));
        if (m) return m[1] + 'p';
        if (/\b4k\b|uhd/i.test(s)) return '2160p';
        return '';
    }

    function qualityScore(label) {
        var m = /(\d{3,4})/.exec(label || '');
        if (m) return parseInt(m[1], 10);
        if (/4k|uhd/i.test(label)) return 2160;
        if (/full ?hd|fhd/i.test(label)) return 1080;
        if (/hd/i.test(label)) return 720;
        return 0;
    }

    var BAD_VIDEO = /\.(jpe?g|png|gif|webp|svg|css|js|html?|php|vtt|srt|ass|json|xml|txt)(\?|$)/i;

    function filterVariants(list, isPlayer) {
        var out = [];
        var seen = {};

        each(list, function (v) {
            var u = v.url;
            if (!/^https?:\/\//i.test(u) || seen[u]) return;
            if (!(looksVideo(u) || (isPlayer && !BAD_VIDEO.test(parseUrl(u).path)))) return;
            seen[u] = 1;
            out.push(v);
        });

        return out;
    }

    /* Формат Playerjs: "[720p]url1,[1080p]url2" или "{Озвучка}[720p]url" или "url1 or url2" */
    function parseFileString(s, base) {
        s = trim(s);
        if (!s || s.charAt(0) === '#') return [];

        var out = [];
        each(s.split(/\s*[,;]\s*(?=[\[{])/), function (part) {
            var label = '';
            var m;

            while ((m = /^\s*(\[[^\]]*\]|\{[^}]*\})/.exec(part))) {
                var inner = clean(m[1].slice(1, -1));
                if (inner) label += (label ? ' ' : '') + inner;
                part = part.slice(m[0].length);
            }

            var u = trim(part.split(/\s+or\s+/)[0]);
            if (u) out.push({label: label, url: absUrl(u, base)});
        });

        return out;
    }

    function parseSubs(v, base) {
        var out = [];

        if (isArray(v)) {
            each(v, function (s) {
                if (!s) return;
                var u = typeof s === 'string' ? s : (s.url || s.file || s.src);
                if (u) out.push({label: clean(s.label || s.title || s.lang || 'Субтитры'), url: absUrl(u, base)});
            });
        } else if (typeof v === 'string' && v) {
            each(parseFileString(v, base), function (s, i) {
                out.push({label: s.label || ('Субтитры ' + (i + 1)), url: s.url});
            });
        }

        return out;
    }

    function makeEntry(title, variants, subs) {
        var entry = {title: clean(title), url: variants[0].url, quality: null, subtitles: subs || []};

        if (variants.length > 1) {
            var q = {};
            var best = variants[0];
            var bestScore = -1;

            each(variants, function (v, i) {
                var label = v.label || qualityFromText(v.url) || ('Вариант ' + (i + 1));
                if (q[label]) label += ' (' + (i + 1) + ')';
                q[label] = v.url;

                var score = qualityScore(label);
                if (score > bestScore) {
                    bestScore = score;
                    best = v;
                }
            });

            entry.quality = q;
            entry.url = best.url;
        }

        return entry;
    }

    function flattenPlaylist(list, prefix, base, out, isPlayer) {
        each(list, function (it, i) {
            if (!it || typeof it !== 'object') return;

            var t = clean(stripTags(it.title || it.comment || it.name || ''));
            var name = prefix && t ? prefix + ' / ' + t : (t || prefix);
            var kids = it.folder || it.playlist || it.episodes || it.items;

            if (isArray(kids)) return flattenPlaylist(kids, name, base, out, isPlayer);

            var f = it.file || it.src || it.url || it.stream || it.video;
            if (typeof f !== 'string') return;

            var vars = filterVariants(parseFileString(f, base), isPlayer);
            if (vars.length) out.push(makeEntry(name || ('Видео ' + (i + 1)), vars, parseSubs(it.subtitle || it.subtitles, base)));
        });
    }

    function nearValue(raw, pos, key) {
        var chunk = raw.slice(Math.max(0, pos - 3000), Math.min(raw.length, pos + 3000));
        var re = new RegExp('["\']?' + key + '["\']?\\s*:\\s*(["\'])((?:\\\\.|(?!\\1).)*)\\1');
        var m = re.exec(chunk);
        return m ? unescapeStr(m[2]) : '';
    }

    function playerConfigs(raw, base) {
        var out = [];
        var used = [];
        var isPlayer = /playerjs|jwplayer|plyr|videojs|video\.js|clappr|flowplayer|fluidplayer|new\s+Hls|hls\.js|dplayer|artplayer|mediaelement|shaka/i.test(raw);
        var m;
        var guard = 0;

        function inUsed(p) {
            for (var i = 0; i < used.length; i++) {
                if (p >= used[i][0] && p < used[i][1]) return true;
            }
            return false;
        }

        /* jwplayer / video.js: sources: [{file|src, label}] — это качества одного видео */
        var srcRe = /["']?\bsources["']?\s*:\s*\[/g;
        while ((m = srcRe.exec(raw)) && guard++ < 30) {
            var start = m.index + m[0].length - 1;
            var block = readBracket(raw, start);
            if (!block) continue;

            used.push([start, block.end]);

            var arr = looseJson(block.value);
            if (!isArray(arr)) continue;

            var vars = [];
            each(arr, function (s) {
                if (s && typeof s === 'object') {
                    var u = s.file || s.src || s.url;
                    if (typeof u === 'string') {
                        vars.push({label: clean(s.label || s.res || s.size || s.quality || ''), url: absUrl(u, base)});
                    }
                } else if (typeof s === 'string') {
                    vars.push({label: '', url: absUrl(s, base)});
                }
            });

            each(vars, function (v) {
                if (/^\d+$/.test(v.label)) v.label += 'p';
            });

            vars = filterVariants(vars, true);
            if (vars.length) out.push(makeEntry('', vars, []));
        }

        /* Playerjs и подобные: file: "..." или file: [...] */
        var fileRe = /["']?\bfile["']?\s*:\s*/g;
        guard = 0;

        while ((m = fileRe.exec(raw)) && guard++ < 60) {
            var pos = m.index + m[0].length;
            if (inUsed(m.index)) continue;

            var ch = raw.charAt(pos);

            if (ch === '"' || ch === "'") {
                var s = readString(raw, pos);
                if (!s) continue;

                var value = trim(s.value);

                if (value.charAt(0) === '[' && /"file"|'file'|file\s*:/.test(value)) {
                    var inner = looseJson(value);
                    if (isArray(inner)) {
                        flattenPlaylist(inner, '', base, out, true);
                        continue;
                    }
                }

                var fv = filterVariants(parseFileString(value, base), isPlayer);
                if (fv.length) out.push(makeEntry('', fv, parseSubs(nearValue(raw, pos, 'subtitle'), base)));
            } else if (ch === '[') {
                var br = readBracket(raw, pos);
                if (!br) continue;

                used.push([pos, br.end]);

                var list = looseJson(br.value);
                if (isArray(list)) flattenPlaylist(list, '', base, out, true);
            }
        }

        /* hls.loadSource("...") */
        var hlsRe = /loadSource\(\s*["']([^"']+)["']/g;
        guard = 0;
        while ((m = hlsRe.exec(raw)) && guard++ < 10) {
            var hv = filterVariants([{label: '', url: absUrl(m[1], base)}], true);
            if (hv.length) out.push(makeEntry('', hv, []));
        }

        return dedupeEntries(out);
    }

    function dedupeEntries(list) {
        var seen = {};
        var out = [];

        each(list, function (e) {
            if (seen[e.url]) return;
            seen[e.url] = 1;
            out.push(e);
        });

        return out;
    }

    function videoTags(doc, base) {
        var vars = [];
        var subs = [];

        each(doc.querySelectorAll('video'), function (v) {
            var src = v.getAttribute('src') || v.getAttribute('data-src');
            if (src && !/^blob:/i.test(src)) vars.push({label: v.getAttribute('data-quality') || '', url: absUrl(src, base)});

            each(v.querySelectorAll('source'), function (so) {
                var s = so.getAttribute('src') || so.getAttribute('data-src');
                if (!s || /^blob:/i.test(s)) return;

                var label = so.getAttribute('label') || so.getAttribute('data-quality') || so.getAttribute('title') || '';
                var size = so.getAttribute('size') || so.getAttribute('res') || so.getAttribute('data-res');
                if (!label && size) label = size + 'p';

                vars.push({label: clean(label), url: absUrl(s, base)});
            });

            each(v.querySelectorAll('track'), function (tr) {
                var kind = (tr.getAttribute('kind') || 'subtitles').toLowerCase();
                var s = tr.getAttribute('src');
                if (s && (kind === 'subtitles' || kind === 'captions')) {
                    subs.push({label: tr.getAttribute('label') || tr.getAttribute('srclang') || 'Субтитры', url: absUrl(s, base)});
                }
            });
        });

        vars = filterVariants(vars, true);
        return vars.length ? [makeEntry('', vars, subs)] : [];
    }

    function jsonLdVideos(doc, base, iframes) {
        var out = [];

        function walk(o, depth) {
            if (!o || typeof o !== 'object' || depth > 6) return;
            if (isArray(o)) return each(o, function (x) {
                walk(x, depth + 1);
            });

            var type = String(o['@type'] || '');
            if (/VideoObject/i.test(type)) {
                if (typeof o.contentUrl === 'string') {
                    var v = filterVariants([{label: '', url: absUrl(o.contentUrl, base)}], true);
                    if (v.length) out.push(makeEntry('', v, []));
                }
                if (typeof o.embedUrl === 'string') iframes.push(absUrl(o.embedUrl, base));
            }

            for (var k in o) {
                if (o.hasOwnProperty(k) && k !== 'trailer' && typeof o[k] === 'object') walk(o[k], depth + 1);
            }
        }

        each(doc.querySelectorAll('script[type="application/ld+json"]'), function (s) {
            walk(tryJson(s.textContent), 0);
        });

        return out;
    }

    function metaVideos(doc, base, iframes) {
        var vars = [];

        each(['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream'], function (name) {
            var v = metaContent(doc, name);
            if (!v) return;
            v = absUrl(v, base);
            if (looksVideo(v)) vars.push({label: '', url: v});
            else iframes.push(v);
        });

        var tw = metaContent(doc, 'twitter:player');
        if (tw) iframes.push(absUrl(tw, base));

        vars = filterVariants(vars, false);
        return vars.length ? [makeEntry('', vars, [])] : [];
    }

    var TRAILER = /trailer|трейлер|teaser|preview|promo|sample|advert|reklama|\/ads?\//i;

    function rawVideoUrls(raw, base) {
        var urls = [];
        var seen = {};
        var m;
        var abs = /((?:https?:)?\/\/[^\s"'<>()\\,]+?\.(?:m3u8|mp4|m4v|webm|mkv|mov|mpd)(?:\?[^\s"'<>\\]*)?)(?=["'\s<>\\),]|$)/gi;
        var rel = /["'](\/[^\s"'<>]+?\.(?:m3u8|mp4|m4v|webm|mkv|mov|mpd)(?:\?[^\s"'<>]*)?)["']/gi;

        function add(u) {
            u = absUrl(u, base);
            if (!seen[u] && /^https?:/i.test(u)) {
                seen[u] = 1;
                urls.push(u);
            }
        }

        while ((m = abs.exec(raw))) add(m[1]);
        while ((m = rel.exec(raw))) add(m[1]);

        var main = [];
        each(urls, function (u) {
            if (!TRAILER.test(u)) main.push(u);
        });
        if (main.length) urls = main;
        if (!urls.length) return [];

        var master = [];
        each(urls, function (u) {
            if (/master\.m3u8|playlist\.m3u8|index\.m3u8$/i.test(u.split('?')[0])) master.push(u);
        });
        if (master.length === 1) urls = master;

        if (urls.length === 1) return [makeEntry('', [{label: '', url: urls[0]}], [])];

        var allQuality = true;
        each(urls, function (u) {
            if (!qualityFromText(u)) allQuality = false;
        });

        if (allQuality) {
            return [makeEntry('', urls.map(function (u) {
                return {label: qualityFromText(u), url: u};
            }), [])];
        }

        return urls.map(function (u) {
            return makeEntry(fileTitle(u), [{label: '', url: u}], []);
        });
    }

    var SKIP_FRAME = /youtube\.com|youtu\.be|youtube-nocookie|vimeo\.com|googletagmanager|doubleclick|googlesyndication|facebook\.com|twitter\.com|disqus|recaptcha|an\.yandex|mc\.yandex|vk\.com\/widget|t\.me\/|instagram|tiktok/i;

    function collectIframes(doc, base, pageUrl, list) {
        each(doc.querySelectorAll('iframe, [data-iframe], [data-player], [data-embed]'), function (el) {
            var src = el.getAttribute('src') || el.getAttribute('data-src') || el.getAttribute('data-lazy-src') ||
                el.getAttribute('data-iframe') || el.getAttribute('data-player') || el.getAttribute('data-embed');
            if (src) list.push(absUrl(src, base));
        });

        var host = hostKey(pageUrl);
        var same = [];
        var other = [];
        var seen = {};

        each(list, function (u) {
            u = stripHash(u);
            if (!/^https?:\/\//i.test(u) || seen[u] || SKIP_FRAME.test(u) || u === stripHash(pageUrl)) return;
            seen[u] = 1;
            (hostKey(u) === host ? same : other).push(u);
        });

        list.length = 0;
        each(same.concat(other), function (u) {
            list.push(u);
        });
    }

    /* Разбор страницы фильма: {title, poster, description, playlist: [{title, url, quality, subtitles}], iframes} */
    function parseVideoPage(text, url, doc) {
        doc = doc || parseHtml(text);

        var base = doc ? baseOf(doc, url) : url;
        var raw = unescapeJs(text);
        var res = {title: '', poster: '', description: '', playlist: [], iframes: []};

        if (doc) {
            res.title = clean(metaContent(doc, 'og:title') || textOf(doc.querySelector('h1')) || textOf(doc.querySelector('title')));
            var img = metaContent(doc, 'og:image');
            if (img) res.poster = absUrl(img, base);
            res.description = clean(metaContent(doc, 'og:description') || metaContent(doc, 'description'));
        }

        var list = playerConfigs(raw, base);
        if (!list.length && doc) list = videoTags(doc, base);
        if (!list.length && doc) list = jsonLdVideos(doc, base, res.iframes);
        if (!list.length && doc) list = metaVideos(doc, base, res.iframes);
        if (!list.length) list = rawVideoUrls(raw, base);

        res.playlist = list;

        if (doc) collectIframes(doc, base, url, res.iframes);

        return res;
    }

    /* Открывает страницу, при необходимости — плееры во фреймах (до 2 уровней) */
    function extractVideo(fetcher, url, done, fail) {
        var tried = {};
        var top = null;

        function visit(u, depth, cb) {
            if (tried[u]) return cb(null);
            tried[u] = 1;

            fetcher.get(u, function (text) {
                var r;
                try {
                    r = parseVideoPage(text, u);
                } catch (e) {
                    r = {title: '', poster: '', playlist: [], iframes: []};
                }

                if (!top) top = r;
                if (r.playlist.length) return cb(r);
                if (depth >= 2 || !r.iframes.length) return cb(null);

                var frames = r.iframes.slice(0, 4);
                var i = 0;

                (function next() {
                    if (i >= frames.length) return cb(null);
                    visit(frames[i++], depth + 1, function (got) {
                        if (got) cb(got);
                        else next();
                    });
                })();
            }, function (err) {
                if (!top) fail(err);
                else cb(null);
            });
        }

        visit(url, 0, function (got) {
            if (got && top && got !== top) {
                got.title = top.title || got.title;
                got.poster = top.poster || got.poster;
            }
            done(got || top || {playlist: [], iframes: []});
        });
    }

    /* ==================================================================
     * Список всех фильмов сайта (индекс)
     * ================================================================== */

    var memoryIndex = null;

    function siteUrl() {
        return normalizeSite(Lampa.Storage.get('my_site_url', ''));
    }

    function packItem(it) {
        var p = {u: it.url, t: it.title, k: it.kind};
        if (it.year) p.y = it.year;
        if (it.poster) p.p = it.poster;
        if (it.series) p.s = 1;
        if (it.original) p.o = it.original;
        if (it.tmdb) p.i = it.tmdb;
        if (it.tmdbType) p.m = it.tmdbType;
        if (it.list) p.l = it.list;
        return p;
    }

    function loadIndex() {
        if (memoryIndex && memoryIndex.site === siteUrl()) return memoryIndex;

        var idx = Lampa.Storage.get(INDEX_KEY, {});
        if (idx && idx.site === siteUrl() && isArray(idx.items)) {
            prepareIndex(idx);
            memoryIndex = idx;
            return idx;
        }

        return null;
    }

    function prepareIndex(idx) {
        each(idx.items, function (it) {
            it.v = titleVariants(it.t + (it.o ? ' / ' + it.o : ''));
        });
    }

    function saveIndex(idx) {
        var copy = {site: idx.site, time: idx.time, search: idx.search, complete: idx.complete, items: []};

        each(idx.items, function (it) {
            var c = {};
            for (var k in it) {
                if (it.hasOwnProperty(k) && k !== 'v') c[k] = it[k];
            }
            copy.items.push(c);
        });

        try {
            Lampa.Storage.set(INDEX_KEY, copy);
        } catch (e) {
            console.log('MySite', 'index save error', e && e.message);
        }

        prepareIndex(idx);
        memoryIndex = idx;
    }

    function resetIndex() {
        memoryIndex = null;
        Lampa.Storage.set(INDEX_KEY, {});
    }

    /*
     * Обходит страницы сайта. old — прежний индекс для быстрого обновления:
     * тогда обход останавливается, как только страница не принесла ничего нового.
     */
    function crawlSite(fetcher, site, old, progress, done, fail) {
        var queue = [site];
        var visited = {};
        var items = [];
        var known = {};
        var oldSet = {};
        var search = null;
        var pages = 0;
        var stale = 0;

        visited[stripHash(site)] = 1;

        if (old) {
            each(old.items, function (it) {
                oldSet[it.u] = 1;
            });
        }

        function finish(complete) {
            if (old) {
                each(old.items, function (it) {
                    if (!known[it.u] && items.length < MAX_ITEMS) {
                        known[it.u] = it;
                        items.push(it);
                    }
                });
            }

            done({
                site: site,
                time: now(),
                complete: complete,
                search: search || (old && old.search) || null,
                items: items
            });
        }

        function step(retry) {
            if (!queue.length || pages >= MAX_PAGES || items.length >= MAX_ITEMS) return finish(true);

            var url = queue[0];

            fetcher.get(url, function (text) {
                queue.shift();
                pages++;

                var res;
                try {
                    res = parseListing(text, url, pages);
                } catch (e) {
                    res = {items: [], next: '', folders: []};
                }

                if (!search && res.search) search = res.search;

                var fresh = 0;
                each(res.items, function (it) {
                    var had = known[it.url];

                    /* фильм уже встречался (например, в блоке «Популярное») — дополняем год и постер */
                    if (had) {
                        if (!had.y && it.year) had.y = it.year;
                        if (!had.p && it.poster) had.p = it.poster;
                        return;
                    }

                    if (items.length >= MAX_ITEMS) return;

                    var packed = packItem(it);
                    known[it.url] = packed;
                    items.push(packed);
                    if (!oldSet[it.url]) fresh++;
                });

                each(res.folders, function (f) {
                    if (!visited[f]) {
                        visited[f] = 1;
                        queue.push(f);
                    }
                });

                if (res.next && !visited[res.next]) {
                    visited[res.next] = 1;
                    queue.unshift(res.next);
                }

                if (progress) progress(pages, items.length);

                if (old) {
                    stale = fresh ? 0 : stale + 1;
                    if (stale >= 2 || (pages >= 2 && !fresh)) return finish(true);
                }

                step(0);
            }, function (err) {
                if (pages === 0 && !retry) return step(1);
                if (pages === 0) return fail(err);

                queue.shift();
                step(0);
            });
        }

        step(0);
    }

    /* Даёт индекс (из памяти, или обновляет/строит заново с окном загрузки) */
    function withIndex(opts, done) {
        var site = siteUrl();
        var idx = loadIndex();
        var valid = idx && idx.items && idx.items.length;
        var fresh = valid && idx.complete && now() - idx.time < INDEX_TTL;

        if (fresh && !opts.force) return done(idx);

        var fetcher = new Fetcher();
        var cancelled = false;
        var update = valid && idx.complete && !opts.force;

        Lampa.Loading.start(function () {
            cancelled = true;
            fetcher.clear();
            stopLoading();
            if (valid && !opts.force) done(idx);
        });

        setLoadingText(update ? 'Проверяю новые фильмы на сайте…' : 'Читаю сайт…');

        crawlSite(fetcher, site, update ? idx : null, function (pages, count) {
            setLoadingText('Читаю сайт: страница ' + pages + ', фильмов ' + count);
        }, function (result) {
            if (cancelled) return;

            stopLoading();
            saveIndex(result);
            done(result);
        }, function (err) {
            if (cancelled) return;

            stopLoading();

            if (valid) return done(idx);

            Lampa.Noty.show('Сайт не открылся: ' + err);
        });
    }

    /* Закрыть окно загрузки. Если Лампа при этом споткнётся о свой экран — не обрываем нашу работу */
    function stopLoading() {
        try {
            Lampa.Loading.stop();
        } catch (e) {
            console.log('MySite', 'loading stop:', e && e.message);
            try {
                Lampa.Controller.toggle('content');
            } catch (e2) {}
        }
    }

    function setLoadingText(text) {
        if (Lampa.Loading.setText) Lampa.Loading.setText(text);
    }

    /* Поиск фильма по сайту через его собственную форму поиска */
    function searchOnSite(idx, card, done) {
        var form = idx && idx.search;
        var query = card.title || card.name || card.original_title || card.original_name || '';

        if (!form || !query) return done([]);

        var fetcher = new Fetcher();
        var url = form.action;
        var post = null;
        var params = {};

        for (var k in form.extra) {
            if (form.extra.hasOwnProperty(k)) params[k] = form.extra[k];
        }
        params[form.field] = query;

        if (form.method === 'post') {
            post = params;
        } else {
            var q = [];
            for (var p in params) {
                if (params.hasOwnProperty(p)) q.push(encodeURIComponent(p) + '=' + encodeURIComponent(params[p]));
            }
            url = url.split('?')[0] + '?' + q.join('&');
        }

        fetcher.get(url, function (text) {
            var res;
            try {
                res = parseListing(text, url, 1);
            } catch (e) {
                res = {items: []};
            }

            var items = [];
            each(res.items, function (it) {
                var p = packItem(it);
                p.v = titleVariants(p.t + (p.o ? ' / ' + p.o : ''));
                items.push(p);
            });

            done(items);
        }, function () {
            done([]);
        }, post);
    }

    /* Подбор фильма сайта к карточке Лампы. {sure: item|null, list: [item…]} */
    function findInIndex(items, card) {
        var type = cardType(card);
        var scored = [];

        each(items, function (it) {
            var s;

            if (it.i && card.id) {
                s = it.i === card.id && (!it.m || it.m === type) ? 2 : 0;
            } else {
                s = matchScore(it, card);
            }

            if (s >= 0.6) scored.push({item: it, score: s});
        });

        scored.sort(function (a, b) {
            return b.score - a.score;
        });

        var list = [];
        each(scored.slice(0, 12), function (x) {
            list.push(x.item);
        });

        var top = scored[0];
        var second = scored[1];
        var sure = null;

        if (top && top.score >= 0.82 && (!second || second.score < top.score - 0.08 || second.score < 0.82)) sure = top.item;

        return {sure: sure, list: list, best: top ? top.score : 0};
    }

    /* ==================================================================
     * Постеры Лампы (TMDB) для фильмов сайта
     * ================================================================== */

    function liteCard(r, type) {
        var c = {
            id: r.id,
            source: 'tmdb',
            poster_path: r.poster_path || '',
            backdrop_path: r.backdrop_path || '',
            vote_average: r.vote_average || 0,
            overview: ''
        };

        if (type === 'tv') {
            c.name = r.name;
            c.original_name = r.original_name;
            c.first_air_date = r.first_air_date || '';
        } else {
            c.title = r.title;
            c.original_title = r.original_title;
            c.release_date = r.release_date || '';
        }

        return c;
    }

    function cloneCard(c) {
        var o = {};
        for (var k in c) {
            if (c.hasOwnProperty(k)) o[k] = c[k];
        }
        return o;
    }

    var tmdbCache = null;

    function tmdbStore() {
        if (!tmdbCache) tmdbCache = Lampa.Storage.get(TMDB_KEY, {}) || {};
        return tmdbCache;
    }

    var saveTimer = 0;

    function tmdbSave() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () {
            Lampa.Storage.set(TMDB_KEY, tmdbStore());
        }, 400);
    }

    function remember(card, url) {
        var links = Lampa.Storage.get(LINKS_KEY, {}) || {};
        links[cardType(card) + '_' + card.id] = url;
        Lampa.Storage.set(LINKS_KEY, links);
    }

    function forget(card) {
        var links = Lampa.Storage.get(LINKS_KEY, {}) || {};
        delete links[cardType(card) + '_' + card.id];
        Lampa.Storage.set(LINKS_KEY, links);
    }

    function rememberedUrl(card) {
        var links = Lampa.Storage.get(LINKS_KEY, {}) || {};
        return links[cardType(card) + '_' + card.id] || '';
    }

    function tmdbGet(method, query, ok, fail) {
        try {
            Lampa.Api.sources.tmdb.get(method, query ? {query: encodeURIComponent(query)} : {}, ok, fail);
        } catch (e) {
            fail(e);
        }
    }

    /* Найти карточку Лампы для фильма сайта. cb(card|null) */
    function tmdbMatch(item, cb) {
        var store = tmdbStore();
        var hit = store[item.u];

        if (hit && hit.c) return cb(cloneCard(hit.c));
        if (hit && hit.n && now() - hit.t < MISS_TTL) return cb(null);

        if (item.i) {
            var type = item.m || (item.s ? 'tv' : 'movie');
            return tmdbGet(type + '/' + item.i, '', function (r) {
                var c = r && r.id ? liteCard(r, type) : null;
                store[item.u] = c ? {c: c, t: now()} : {n: 1, t: now()};
                if (c && !rememberedUrl(c)) remember(c, item.u);
                tmdbSave();
                cb(c ? cloneCard(c) : null);
            }, function () {
                cb(null);
            });
        }

        var queries = [];
        var parts = String(item.t || '').split(/\s+[\/|]\s+/);
        each(parts.concat(item.o ? [item.o] : []), function (q) {
            q = clean(String(q).replace(/[(\[]\s*(19|20)\d\d\s*[)\]]/g, ' ')
                .replace(/[\s._\-]*s\d{1,2}[\s._\-]*e\d{1,3}.*$/i, '')
                .replace(/\s*\d+\s*(?:-?й\s*)?сезон.*$/i, ''));
            if (q && queries.indexOf(q) < 0 && queries.length < 2) queries.push(q);
        });

        /* запасные запросы: без номера части («Аватар 2: Путь воды» → «Аватар: Путь воды») и до двоеточия */
        if (queries.length) {
            var q0 = queries[0];
            var noNum = clean(q0.replace(/(^|\s)\d{1,2}(?=[\s:.,]|$)/g, ' ').replace(/\s+:/g, ':'));
            var head = clean(q0.split(':')[0]);
            if (noNum && noNum !== q0 && queries.indexOf(noNum) < 0) queries.push(noNum);
            if (head && head !== q0 && head.length >= 3 && queries.indexOf(head) < 0) queries.push(head);
        }

        if (!item.v) item.v = titleVariants(item.t + (item.o ? ' / ' + item.o : ''));

        var qi = 0;

        (function next() {
            if (qi >= queries.length) {
                store[item.u] = {n: 1, t: now()};
                tmdbSave();
                return cb(null);
            }

            tmdbGet('search/multi', queries[qi++], function (json) {
                var best = null;
                var bestScore = 0;

                each(json && json.results, function (r) {
                    if (r.media_type !== 'movie' && r.media_type !== 'tv') return;

                    var c = liteCard(r, r.media_type);
                    var s = matchScore(item, c);
                    if (item.s && r.media_type === 'tv') s += 0.03;
                    if (s > bestScore) {
                        bestScore = s;
                        best = c;
                    }
                });

                if (best && bestScore >= 0.82) {
                    store[item.u] = {c: best, t: now()};
                    if (!rememberedUrl(best)) remember(best, item.u);
                    tmdbSave();
                    return cb(cloneCard(best));
                }

                next();
            }, function () {
                cb(null);
            });
        })();
    }

    /* ==================================================================
     * Плеер
     * ================================================================== */

    function seasonEpisode(title) {
        var t = String(title || '');
        var se = /s(\d{1,2})\s*e(\d{1,3})/i.exec(t);
        if (se) return {s: parseInt(se[1], 10), e: parseInt(se[2], 10)};

        var s = /(?:сезон|season)\s*(\d{1,2})|(\d{1,2})\s*(?:-?й\s*)?сезон/i.exec(t);
        var e = /(?:серия|эпизод|episode|ep\.?)\s*(\d{1,4})|(\d{1,4})\s*(?:-?я\s*)?(?:серия|эпизод)/i.exec(t);

        if (!e) return null;

        return {
            s: s ? parseInt(s[1] || s[2], 10) : 1,
            e: parseInt(e[1] || e[2], 10)
        };
    }

    function timelineFor(card, se, fallback) {
        var hash;
        var link;

        if (card && card.id) {
            var orig = card.original_name || card.original_title || card.title || card.name || '';

            if (se) hash = Lampa.Utils.hash([se.s, se.s > 10 ? ':' : '', se.e, orig].join(''));
            else if (fallback) hash = Lampa.Utils.hash(orig + '|' + fallback);
            else hash = Lampa.Utils.hash(orig);

            if (Lampa.Timeline.link) link = se ? Lampa.Timeline.link(card, se.s, se.e) : Lampa.Timeline.link(card);
        } else {
            hash = Lampa.Utils.hash('my_site|' + fallback);
        }

        return link ? Lampa.Timeline.view(hash, link) : Lampa.Timeline.view(hash);
    }

    function startPlayer(list, card, title, pageUrl) {
        if (!list || !list.length) return Lampa.Noty.show('Видео не найдено');

        var name = card ? (card.title || card.name) : title;
        var many = list.length > 1;
        var items = [];

        each(list, function (en, i) {
            var se = many ? seasonEpisode(en.title) : null;
            var item = {
                title: many ? (name ? name + ' — ' : '') + (en.title || ('Видео ' + (i + 1))) : (name || en.title || 'Видео'),
                url: en.url,
                timeline: timelineFor(card, se, many ? (en.title || String(i + 1)) : (card ? '' : pageUrl || en.url))
            };

            if (en.quality) item.quality = en.quality;
            if (en.subtitles && en.subtitles.length) item.subtitles = en.subtitles;

            items.push(item);
        });

        if (card && card.id && Lampa.Favorite && Lampa.Favorite.add) {
            try {
                Lampa.Favorite.add('history', card, 100);
            } catch (e) {}
        }

        var first = items[0];
        if (many) first.playlist = items;

        Lampa.Player.play(first);
        Lampa.Player.playlist(items);
    }

    function playItem(item, card, onMissing) {
        if (item.k === 'list' && item.l) return startPlayer(item.l, card, item.t, item.u);
        if (item.k === 'video') return startPlayer([{title: '', url: item.u}], card, item.t, item.u);

        playPage(item.u, card, item.t, onMissing);
    }

    /* onMissing — если страницы больше нет (сайт её убрал или переименовал) */
    function playPage(url, card, title, onMissing) {
        var fetcher = new Fetcher();
        var cancelled = false;

        Lampa.Loading.start(function () {
            cancelled = true;
            fetcher.clear();
            stopLoading();
        });
        setLoadingText('Ищу видео на странице…');

        extractVideo(fetcher, url, function (res) {
            if (cancelled) return;
            stopLoading();

            if (!res.playlist.length) {
                return Lampa.Noty.show('На странице фильма не нашёл видео. Пришлите ссылку на эту страницу разработчику плагина.');
            }

            startPlayer(res.playlist, card, title || res.title, url);
        }, function (err) {
            if (cancelled) return;
            stopLoading();
            if (onMissing && /404|не найдена/.test(err)) return onMissing();
            Lampa.Noty.show('Страница не открылась: ' + err);
        });
    }

    /* ==================================================================
     * Кнопка «Мой сайт» в карточке фильма
     * ================================================================== */

    function askSite(next) {
        Lampa.Input.edit({
            title: 'Адрес сайта с фильмами',
            value: Lampa.Storage.get('my_site_url', '') || '',
            free: true,
            nosave: true,
            nomic: true
        }, function (value) {
            var site = normalizeSite(value);

            if (!site) return Lampa.Controller.toggle(Lampa.Controller.enabled().name);

            Lampa.Storage.set('my_site_url', site);
            memoryIndex = null;
            /* даём Лампе закрыть клавиатуру и вернуть управление, потом продолжаем */
            if (next) setTimeout(next, 50);
        });
    }

    function chooseItem(list, card, onBack) {
        var items = [];

        each(list, function (it) {
            items.push({
                title: it.t + (it.y ? ' (' + it.y + ')' : ''),
                subtitle: decodeSafe(parseUrl(it.u).path),
                item: it
            });
        });

        items.push({title: 'Обновить список фильмов сайта', refresh: true});

        var enabled = Lampa.Controller.enabled().name;

        Lampa.Select.show({
            title: 'Какой это фильм на сайте?',
            items: items,
            onSelect: function (a) {
                Lampa.Controller.toggle(enabled);

                if (a.refresh) {
                    return withIndex({force: true}, function () {
                        watchCard(card);
                    });
                }

                remember(card, a.item.u);
                playItem(a.item, card);
            },
            onBack: function () {
                Lampa.Controller.toggle(enabled);
                if (onBack) onBack();
            }
        });
    }

    function itemByUrl(idx, url) {
        var found = null;
        each(idx && idx.items, function (it) {
            if (!found && it.u === url) found = it;
        });
        return found;
    }

    function watchCard(card, retry) {
        if (!card) return;
        if (!siteUrl()) return askSite(function () {
            watchCard(card);
        });

        withIndex(retry ? {force: true} : {}, function (idx) {
            var known = rememberedUrl(card);
            if (known) {
                return playItem(itemByUrl(idx, known) || {u: known, k: 'page', t: ''}, card, retry ? null : function () {
                    /* страница пропала с сайта — забываем связь и ищем заново по свежему списку */
                    forget(card);
                    watchCard(card, true);
                });
            }

            var found = findInIndex(idx.items, card);
            if (found.sure) {
                remember(card, found.sure.u);
                return playItem(found.sure, card);
            }

            searchOnSite(idx, card, function (extra) {
                var more = findInIndex(extra, card);

                if (more.sure) {
                    remember(card, more.sure.u);
                    return playItem(more.sure, card);
                }

                var list = found.list.concat(more.list);
                if (list.length) return chooseItem(list.slice(0, 12), card);

                Lampa.Noty.show('«' + (card.title || card.name) + '» на сайте не нашёл');
            });
        });
    }

    function manualChoose(card) {
        if (!siteUrl()) return askSite(function () {
            manualChoose(card);
        });

        withIndex({}, function (idx) {
            forget(card);

            var found = findInIndex(idx.items, card);
            var list = found.list.length ? found.list : idx.items.slice(0, 50);

            chooseItem(list, card);
        });
    }

    function addFullButton(e) {
        var movie = e.data && e.data.movie;
        if (!movie || !e.object || !e.object.activity) return;

        var render = e.object.activity.render();
        if (render.find('.view--my_site').length) return;

        var btn = $('<div class="full-start__button selector view--my_site" data-subtitle="Смотреть через ваш сайт">' +
            ICON + '<span>' + NAME + '</span></div>');

        /* Подпись «Есть на сайте» считаем после отрисовки, чтобы не тормозить открытие карточки */
        setTimeout(function () {
            var idx = loadIndex();
            if (rememberedUrl(movie) || (idx && idx.items.length && findInIndex(idx.items, movie).sure)) {
                btn.attr('data-subtitle', 'Есть на сайте');
            }
        }, 50);

        btn.on('hover:enter', function () {
            watchCard(movie);
        });

        btn.on('hover:long', function () {
            manualChoose(movie);
        });

        var torrent = render.find('.view--torrent');

        if (torrent.length) torrent.after(btn);
        else render.find('.buttons--container, .full-start__buttons').eq(0).append(btn);
    }

    /* ==================================================================
     * Раздел «Мой сайт»
     * ================================================================== */

    function siteCard(item) {
        return {
            id: 'my_site_' + Lampa.Utils.hash(item.u),
            title: item.t,
            original_title: item.t,
            poster: item.p || (item.k === 'folder' ? FOLDER_POSTER : NO_POSTER),
            release_date: item.y ? item.y + '-01-01' : '',
            my_site_item: item
        };
    }

    function Catalog(object) {
        var comp = new Lampa.InteractionCategory(object);
        var alive = true;
        var idx = loadIndex();
        var list = idx ? idx.items : [];
        var shown = {};

        function page(num, ok, fail) {
            var slice = list.slice((num - 1) * PER_PAGE, num * PER_PAGE);
            if (!slice.length) return fail();

            mapLimit(slice, 4, function (item, cb) {
                tmdbMatch(item, function (card) {
                    if (card) card.my_site_url = item.u;
                    cb(card || siteCard(item));
                });
            }, function (cards) {
                if (!alive) return;

                /* один фильм дважды (две страницы на сайте) — второй показываем постером сайта */
                for (var i = 0; i < cards.length; i++) {
                    if (cards[i].my_site_item) continue;

                    var key = cardType(cards[i]) + '_' + cards[i].id;
                    if (shown[key]) cards[i] = siteCard(slice[i]);
                    else shown[key] = 1;
                }

                ok({results: cards, page: num, total_pages: Math.ceil(list.length / PER_PAGE)});
            });
        }

        comp.create = function () {
            var self = this;

            this.activity.loader(true);

            page(1, function (data) {
                self.build(data);

                /* сетка как в родных каталогах Лампы (на телефоне — 3 колонки на всю ширину) */
                comp.render().find('.category-full').addClass('mapping--grid cols--6');
            }, function () {
                Lampa.Noty.show('На сайте не нашёл фильмов. Проверьте адрес: Настройки → ' + NAME);
                self.empty();
            });

            return this.render();
        };

        comp.nextPageReuest = function (obj, resolve, reject) {
            page(obj.page, resolve.bind(comp), reject.bind(comp));
        };

        comp.cardRender = function (obj, element, card) {
            if (element.my_site_item) {
                card.onMenu = false;
                card.onEnter = function () {
                    playItem(element.my_site_item, null);
                };
            }
        };

        var destroy = comp.destroy;
        comp.destroy = function () {
            alive = false;
            destroy.call(comp);
        };

        return comp;
    }

    function openCatalog() {
        if (!siteUrl()) return askSite(openCatalog);

        withIndex({}, function (idx) {
            if (!idx.items.length) {
                return Lampa.Noty.show('На сайте не нашёл фильмов. Проверьте адрес: Настройки → ' + NAME);
            }

            Lampa.Activity.push({
                url: '',
                title: NAME,
                component: 'my_site',
                page: 1
            });
        });
    }

    /* ==================================================================
     * Настройки, меню, запуск
     * ================================================================== */

    function siteFromScript() {
        var m = /[?&]site=([^&#]+)/.exec(SCRIPT_SRC);
        return m ? normalizeSite(decodeSafe(m[1])) : '';
    }

    function addSettings() {
        Lampa.SettingsApi.addComponent({
            component: 'my_site',
            name: NAME,
            icon: ICON
        });

        Lampa.SettingsApi.addParam({
            component: 'my_site',
            param: {name: 'my_site_url', type: 'input', values: '', default: ''}, /* values: '' обязательно, иначе экран настроек падает */
            field: {
                name: 'Адрес сайта',
                description: 'Главная страница или страница со списком фильмов, например https://мой-сайт.ru'
            },
            onChange: function () {
                memoryIndex = null;
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'my_site',
            param: {name: 'my_site_refresh', type: 'button'},
            field: {
                name: 'Обновить список фильмов',
                description: 'Заново прочитать все страницы сайта (сам список обновляется раз в 12 часов)'
            },
            onChange: function () {
                if (!siteUrl()) return Lampa.Noty.show('Сначала укажите адрес сайта');

                withIndex({force: true}, function (idx) {
                    Lampa.Noty.show('Готово: на сайте ' + idx.items.length + ' фильмов');
                });
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'my_site',
            param: {name: 'my_site_menu', type: 'trigger', default: true},
            field: {
                name: 'Раздел в меню',
                description: 'Показывать «' + NAME + '» в левом меню'
            },
            onChange: function (value) {
                $('.menu [data-action="my_site"]').toggleClass('hide', !(value === true || value === 'true'));
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'my_site',
            param: {name: 'my_site_proxy', type: 'input', values: '', default: ''}, /* values: '' обязательно, иначе экран настроек падает */
            field: {
                name: 'Прокси (необязательно)',
                description: 'Нужен только если сайт не открывается в браузерной версии Лампы. Адрес подставляется перед ссылкой или вместо {url}'
            }
        });
    }

    function addMenu() {
        var item = $('<li class="menu__item selector" data-action="my_site">' +
            '<div class="menu__ico">' + ICON + '</div>' +
            '<div class="menu__text">' + NAME + '</div></li>');

        item.on('hover:enter', openCatalog);

        if (Lampa.Storage.field('my_site_menu') === false) item.addClass('hide');

        $('.menu .menu__list').eq(0).append(item);
    }

    function init() {
        var fromScript = siteFromScript();
        if (fromScript && !Lampa.Storage.get('my_site_url', '')) Lampa.Storage.set('my_site_url', fromScript);

        Lampa.Component.add('my_site', Catalog);

        Lampa.Manifest.plugins = {
            type: 'video',
            version: VERSION,
            name: NAME,
            description: 'Фильмы с вашего сайта в Лампе',
            component: 'my_site',
            onContextMenu: function () {
                return {title: 'Смотреть на моём сайте', subtitle: hostKey(siteUrl())};
            },
            onContextLauch: function (card) {
                watchCard(card);
            }
        };

        Lampa.Listener.follow('full', function (e) {
            if (e.type === 'complite') addFullButton(e);
        });

        addSettings();
        addMenu();
    }

    /* Для проверок: разбор страниц без интерфейса */
    window.MySitePlugin = {
        version: VERSION,
        parseListing: parseListing,
        parseVideoPage: parseVideoPage,
        titleVariants: titleVariants,
        matchScore: matchScore,
        findInIndex: function (items, card) {
            each(items, function (it) {
                if (!it.v) it.v = titleVariants(it.t + (it.o ? ' / ' + it.o : ''));
            });
            return findInIndex(items, card);
        },
        absUrl: absUrl,
        loadIndex: loadIndex,
        resetIndex: resetIndex
    };

    if (window.appready) init();
    else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') init();
        });
    }
})();
