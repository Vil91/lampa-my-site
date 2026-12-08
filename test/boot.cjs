const h = require('./harness.cjs');
(async () => {
  const env = await h.launch({ viewport: { width: 390, height: 844 } });
  try {
    await h.bootLampa(env);
    await env.page.waitForTimeout(1500);
    console.log('shot', await h.shot(env.page, 'boot'));
    console.log('menu item:', await env.page.evaluate(() => !!document.querySelector('.menu [data-action="my_site"]')));
    console.log('plugin api:', await env.page.evaluate(() => window.MySitePlugin && window.MySitePlugin.version));
  } catch (e) { console.log('FAIL', e.message); await h.shot(env.page, 'boot_fail'); }
  console.log('errors:', env.log.errors.slice(0, 10)); console.log(env.log.requests.filter(r=>r.startsWith('TMDB')).slice(0,30).join('\n'));
  console.log('console errors:', env.log.console.filter(l => l.startsWith('error')).slice(0, 15));
  await h.close(env);
})();
