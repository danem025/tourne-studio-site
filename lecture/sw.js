const SHELL_VERSION='02e131788bc3';
const CACHE='tourne-app-shell-'+SHELL_VERSION;
const APP_ENTRY=new URL('./?v='+SHELL_VERSION,self.registration.scope).href;
async function cleanRedirect(response) {
  if (!response || !response.redirected) return response;
  return new Response(await response.clone().blob(), {status:response.status,statusText:response.statusText,headers:response.headers});
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([APP_ENTRY,'./manifest.webmanifest','./book-cover-fallback.svg'])).then(() => self.skipWaiting()));
 });
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const hadPrevious = keys.some(key => key.startsWith('tourne-app-') && key !== CACHE);
    await Promise.all(keys.filter(key => key.startsWith('tourne-app-') && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
    if (hadPrevious) {
      const windows = await self.clients.matchAll({type:'window'});
      await Promise.all(windows.map(client => client.navigate(client.url).catch(() => {})));
    }
  })());
 });
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  const url = new URL(event.request.url);
  if (url.pathname.endsWith('/catalog.json') || url.pathname.endsWith('/app-version.json')) {
    const stable = './' + url.pathname.split('/').pop();
    event.respondWith(fetch(event.request, {cache:'no-store'}).then(response => { if (response.ok) caches.open(CACHE).then(cache => cache.put(stable, response.clone())); return response; }).catch(() => caches.match(stable,{cacheName:CACHE})));
    return;
  }
  if (event.request.mode === 'navigate') {
    const requested = new URL(event.request.url);
    const scope = new URL(self.registration.scope);
    const root = requested.pathname === scope.pathname || requested.pathname.endsWith('/index.html');
    if (root) {
      const entry = new URL(APP_ENTRY);
      requested.searchParams.forEach((value, key) => { if (key !== 'v') entry.searchParams.set(key, value); });
      event.respondWith(fetch(entry.href, {cache:'no-store'}).then(cleanRedirect).then(response => {
        if (response && response.ok) caches.open(CACHE).then(cache => cache.put(APP_ENTRY, response.clone()));
        return response;
      }).catch(() => caches.match(APP_ENTRY,{cacheName:CACHE})));
      return;
    }
    event.respondWith(fetch(event.request, {cache:'no-store'}).then(cleanRedirect).then(response => {
      if (response.ok && requested.pathname.endsWith('/index.html')) caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
      return response;
    }).catch(() => caches.match(event.request,{cacheName:CACHE}).then(cached => cached || caches.match(APP_ENTRY,{cacheName:CACHE}))));
    return;
  }
  event.respondWith(caches.match(event.request,{cacheName:CACHE}).then(cached => cached || fetch(event.request).then(response => { if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, response.clone())); return response; }).catch(() => Response.error())));
 });
