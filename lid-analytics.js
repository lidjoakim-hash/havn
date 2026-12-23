/* Lid analytics: PostHog EU (free). Consent first, inputs masked, no recording on private pages. */
(function(){
  var KEY='phc_t7xHP4TtWj6C7zoXzFihkk5UyY47LPUW4jqaVbU7Z5zL',HOST='https://eu.i.posthog.com';
  var PRIVATE=/^\/(admin|auth|login|logg-inn|faktura|kunde|betaling|dashboard|konto|account)(\/|$)/i;
  // Never track the owner's own pages, private customer links, or Lovable/preview/local builds.
  var ADMIN=/^\/(admin|crm|jobb|hq(\.html)?)(\/|$)/i;
  var PREVIEW=/(^|\.)lovableproject(-dev)?\.com$|(^|\.)lovable\.dev$|^(id-)?preview-.*\.lovable\.app$|^(localhost|127\.0\.0\.1|\[::1\])$/i;
  function off(){return ADMIN.test(location.pathname)||/^#\/?admin\b/i.test(location.hash)}
  if(PREVIEW.test(location.hostname))return;
  var LS='lid_consent_v1',nb=/^(nb|nn|no)/i.test(navigator.language||'');
  var T=nb?{t:'Vi bruker anonym statistikk for å forbedre siden.',y:'Greit',n:'Nei takk'}:{t:'We use anonymous analytics to improve this site.',y:'OK',n:'No thanks'};
  function get(){try{return localStorage.getItem(LS)}catch(e){return null}}
  function set(v){try{localStorage.setItem(LS,v)}catch(e){}}
  function load(cb){var s=document.createElement('script');s.async=true;s.src='https://eu-assets.i.posthog.com/static/array.js';s.onload=cb;document.head.appendChild(s)}
  function start(){
    if(!window.posthog||!posthog.init)return;
    posthog.init(KEY,{api_host:HOST,person_profiles:'identified_only',autocapture:true,capture_pageview:true,capture_pageleave:true,
      enable_heatmaps:true,capture_dead_clicks:true,
      before_send:function(e){return !e||off()||(e.event==='$snapshot'&&PRIVATE.test(location.pathname))?null:e},
      persistence:'localStorage+cookie',
      disable_session_recording:PRIVATE.test(location.pathname),
      session_recording:{maskAllInputs:true,maskInputOptions:{password:true},maskTextSelector:'[data-ph-mask]'},
      loaded:function(p){p.register({site:location.hostname})}});
  }
  function banner(){
    var d=document.createElement('div');
    d.setAttribute('role','dialog');d.setAttribute('aria-label','Analytics');
    d.style.cssText='position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;max-width:460px;margin:0 auto;background:#111;color:#fff;font:14px/1.4 system-ui,sans-serif;padding:12px 14px;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.35);display:flex;gap:10px;align-items:center;flex-wrap:wrap';
    d.innerHTML='<span style="flex:1 1 200px">'+T.t+'</span>';
    function b(l,v,p){var x=document.createElement('button');x.textContent=l;x.style.cssText='min-height:40px;padding:0 14px;border-radius:8px;border:1px solid #fff;font:600 14px system-ui;cursor:pointer;'+(p?'background:#fff;color:#111':'background:transparent;color:#fff');x.onclick=function(){set(v);d.remove();if(v==='yes')load(start)};return x}
    d.appendChild(b(T.n,'no',0));d.appendChild(b(T.y,'yes',1));document.body.appendChild(d);
  }
  if(off())return;
  var c=get();
  if(c==='yes')load(start);
  else if(c!=='no'){if(document.body)banner();else document.addEventListener('DOMContentLoaded',banner)}
})();
