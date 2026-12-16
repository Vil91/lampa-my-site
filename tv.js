(function () {
  'use strict';

  if (window.lampac_tv_loader) return;
  window.lampac_tv_loader = true;

  var FALLBACK_TUNNEL = 'https://promotional-bookstore-manhattan-increases.trycloudflare.com';
  var FALLBACK_LAN = 'http://192.168.20.178:9118';
  var CONFIG_URLS = [
    'https://vil91.github.io/lampa-my-site/server.json',
    'https://raw.githubusercontent.com/Vil91/lampa-my-site/main/server.json'
  ];

  function loadScript(url, onFail) {
    var done = false;
    var timer = setTimeout(function () {
      if (!done) {
        done = true;
        if (onFail) onFail();
      }
    }, 7000);

    var s = document.createElement('script');
    s.type = 'text/javascript';
    s.async = true;
    s.src = url + '?v=' + new Date().getTime();
    s.onload = function () {
      if (!done) {
        done = true;
        clearTimeout(timer);
      }
    };
    s.onerror = function () {
      if (!done) {
        done = true;
        clearTimeout(timer);
        if (onFail) onFail();
      }
    };
    (document.head || document.documentElement).appendChild(s);
  }

  function bootWithConfig(cfg) {
    var tunnel = (cfg && cfg.tunnel) ? cfg.tunnel : FALLBACK_TUNNEL;
    var lan = (cfg && cfg.lan) ? cfg.lan : FALLBACK_LAN;
    var canTryLan = !window.location || window.location.protocol !== 'https:';

    if (tunnel) {
      loadScript(tunnel + '/online.js', function () {
        if (canTryLan && lan) {
          loadScript(lan + '/online.js', function () {});
        }
      });
    } else if (canTryLan && lan) {
      loadScript(lan + '/online.js', function () {});
    }
  }

  function fetchConfig(idx) {
    if (idx >= CONFIG_URLS.length) {
      bootWithConfig(null);
      return;
    }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', CONFIG_URLS[idx] + '?t=' + new Date().getTime(), true);
      xhr.timeout = 4000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            var data = JSON.parse(xhr.responseText);
            if (data && (data.tunnel || data.lan)) {
              bootWithConfig(data);
              return;
            }
          } catch (e) {}
        }
        fetchConfig(idx + 1);
      };
      xhr.ontimeout = function () {
        fetchConfig(idx + 1);
      };
      xhr.onerror = function () {
        fetchConfig(idx + 1);
      };
      xhr.send();
    } catch (e) {
      fetchConfig(idx + 1);
    }
  }

  fetchConfig(0);
})();
