// Адрес сайта сохраняется после перезапуска Лампы?
const h = require('./harness.cjs');
(async () => {
  const env = await h.launch({ viewport: { width: 390, height: 844 } });
  const { page } = env;
  await h.bootLampa(env);
  await page.evaluate(() => Lampa.Storage.set('my_site_url', 'https://kino.test/'));
  await page.reload({ waitUntil: 'domcontentloaded' });         // «закрыли и открыли Лампу»
  await h.bootLampa(env);
  const site = await page.evaluate(() => Lampa.Storage.get('my_site_url', ''));
  console.log(site === 'https://kino.test/' ? 'OK   адрес сохранился после перезапуска: ' + site : 'FAIL адрес потерялся: "' + site + '"');
  await h.close(env);
})();
