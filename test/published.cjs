// Настоящая ссылка: Лампа загружает плагин с GitHub Pages и он работает
const h = require('./harness.cjs');
const URL_PLUGIN = 'https://vil91.github.io/lampa-my-site/my_site.js';
(async () => {
  const env = await h.launch({ viewport: { width: 390, height: 844 }, allowHosts: ['vil91.github.io'] });
  const { page, base } = env;
  let ok = false;
  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.appready === true && window.Lampa && Lampa.Activity.active() && Lampa.Activity.active().component === 'main', null, { timeout: 60000 });
    await page.waitForTimeout(1000);
    await page.addScriptTag({ url: URL_PLUGIN + '?site=' + encodeURIComponent('https://kino.test/') });
    await page.waitForFunction(() => document.querySelector('.menu [data-action="my_site"]'), null, { timeout: 15000 });
    const site = await page.evaluate(() => Lampa.Storage.get('my_site_url', ''));
    await page.evaluate(() => Lampa.Utils.trigger(document.querySelector('.menu [data-action="my_site"]'), 'hover:enter'));
    await page.waitForFunction(() => { const a = Lampa.Activity.active(); return a.component === 'my_site' && a.activity.render().find('.card').length > 0; }, null, { timeout: 40000 });
    const n = await page.evaluate(() => Lampa.Activity.active().activity.render().find('.card').length);
    ok = site === 'https://kino.test/' && n === 15;
    console.log((ok ? 'OK   ' : 'FAIL ') + 'плагин по ссылке с GitHub: версия ' + await page.evaluate(() => MySitePlugin.version) + ', адрес из ?site=: ' + site + ', фильмов в разделе: ' + n);
  } catch (e) { console.log('FAIL ' + e.message); }
  if (env.log.errors.length) console.log('ошибки:', env.log.errors.slice(0, 3));
  await h.close(env);
  process.exit(ok ? 0 : 1);
})();
