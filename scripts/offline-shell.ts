import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';

export function offlineShell(): Plugin {
  return {
    name: 'offline-counter-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      // Pages redirects /index.html to /. Chrome rejects a redirected response
      // when a service worker returns it for a navigation during an outage.
      const shell = '/';
      const files = [
        shell,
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
const name=${JSON.stringify(name)},shell=${JSON.stringify(shell)},files=${JSON.stringify(files)};
// Session capabilities are kept only in service-worker memory so a refresh can unlock
// an active offline tab without writing the billing key to disk.
const tabs = new Map();
self.addEventListener('message',event=>{
  const m=event.data;
  if(!event.source || new URL(event.source.url).origin!==self.location.origin || !m || !/^[a-f0-9]{64}$/.test(m.tab))return;
  if(m.vault==='forget'){tabs.delete(m.tab);return;}
  if(m.vault==='remember' && /^[a-f0-9]{64}$/.test(m.value)){
    tabs.set(m.tab,{scope:m.scope,value:m.value});return;
  }
  if(m.vault==='recall' && event.ports[0]){
    const saved=tabs.get(m.tab);
    event.ports[0].postMessage(saved && saved.scope===m.scope ? saved.value : null);
  }
});
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll(files.map(path=>new Request(path,{cache:'reload',redirect:path===shell?'error':'follow'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('kirana-counter-')&&key!==name)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin)return;
  if(req.mode==='navigate' && !url.pathname.startsWith('/api/')){
    event.respondWith(fetch(req).catch(async()=>['/offline-counter','/billing'].includes(url.pathname)
      ? await (await caches.open(name)).match(shell)||Response.error()
      : Response.redirect(new URL('/billing',url.origin).href)));
  } else if(url.pathname!==shell && files.includes(url.pathname)){
    event.respondWith((async()=>await (await caches.open(name)).match(url.pathname)||fetch(req))());
  }
});
`,
      });
    },
  };
}
