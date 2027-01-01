'use strict';
// Scope only /words/. Cache a complete version, never API responses or credentials.
const version='shici-shell-20270101-14';
const paths=['/words/','/words/index.html','/words/style.css','/words/core.js','/words/sync.js',
  '/words/store.js','/words/app.js','/js/vocabulary-core.js','/words/mark.svg','/words/manifest.webmanifest',
  '/words/icon-192.png','/words/icon-512.png','/words/maskable-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(paths.map(p=>new Request(p,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if((name.startsWith('shici-shell-')&&name!==version)||name.startsWith('sqnuzy-vocabulary-app-'))await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const r=event.request,url=new URL(r.url);
  if(r.method!=='GET'||url.origin!==self.location.origin||!paths.includes(url.pathname)||r.headers.has('authorization'))return;
  event.respondWith(caches.open(version).then(async cache=>(await cache.match(url.pathname))||fetch(r)));
});
