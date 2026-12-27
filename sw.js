const CACHE='personal-study-v53';
const ROOT=new URL('./',self.location.href);
const ASSETS=[
  './?app=53','./index.html','./style.css?v=53','./data.js?v=53','./weekly-current.js?v=53',
  './circuit-20261101.js?v=53','./ministry-short-a.js?v=53','./ministry-short-b.js?v=53',
  './lff-intros-01.js?v=53','./lff-intros-02.js?v=53','./lff-intros-03.js?v=53',
  './lff-intros-04.js?v=53','./lff-intros-05.js?v=53','./lff-intros-06.js?v=53',
  './app.js?v=53','./icon.svg','./icon.svg?v=53','./manifest.json?v=53'
];
const ASSET_URLS=new Set(ASSETS.map(path=>new URL(path,ROOT).href));

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE)
    .then(cache=>cache.addAll(ASSETS.map(path=>new Request(new URL(path,ROOT),{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(key=>key.startsWith('personal-study-v')&&key!==CACHE).map(key=>caches.delete(key))))
    .then(()=>self.clients.claim()));
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==ROOT.origin)return;
  const isAppPage=request.mode==='navigate'&&(url.pathname===ROOT.pathname||url.pathname===ROOT.pathname+'index.html');
  if(!isAppPage&&!ASSET_URLS.has(url.href))return;
  event.respondWith(fetch(request).catch(async()=>{
    const cache=await caches.open(CACHE);
    const fallback=await cache.match(request);
    if(fallback)return fallback;
    if(isAppPage){
      const index=await cache.match(new URL('index.html',ROOT).href);
      if(index)return index;
    }
    return Response.error();
  }));
});
