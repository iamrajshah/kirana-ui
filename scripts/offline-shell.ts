import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';

export function offlineShell(): Plugin {
  return {
    name: 'offline-counter-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const files = [
        '/index.html',
        ...Object.keys(bundle)
          .filter((k) => /\.(js|css|woff2)$/.test(k))
          .map((k) => '/' + k),
      ];
      const name =
        'kirana-counter-' +
        createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);
      this.emitFile({
        type: 'asset',
        fileName: 'counter-sw.js',
        source: `
const name=${JSON.stringify(name)},files=${JSON.stringify(files)};
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);await cache.addAll(files.map(path=>new Request(path,{cache:'reload'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('kirana-counter-')&&key!==name)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin)return;
  if(req.mode==='navigate' && !url.pathname.startsWith('/api/')){
    event.respondWith(fetch(req).catch(async()=>url.pathname==='/offline-counter'
      ? await (await caches.open(name)).match('/index.html')||Response.error()
      : Response.redirect(new URL('/offline-counter',url.origin).href)));
  } else if(files.includes(url.pathname) && url.pathname!=='/index.html'){
    event.respondWith((async()=>await (await caches.open(name)).match(url.pathname)||fetch(req))());
  }
});
`,
      });
    },
  };
}
