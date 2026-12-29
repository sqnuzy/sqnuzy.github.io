(function(){
  'use strict';
  const src=document.currentScript.dataset.archive;
  const archive=document.querySelector('#cet4');
  let started=false;
  function load() {
    if(started||!archive.open)return;
    started=true;
    const script=document.createElement('script');
    script.src=src;
    script.onerror=()=>{started=false;};
    document.body.append(script);
  }
  archive.addEventListener('toggle',load);
  function locate(){if(location.hash==='#cet4'){archive.open=true;load();}}
  window.addEventListener('hashchange',locate);locate();
  window.addEventListener('pageshow',async ()=>{
    try{
      const state=await WordStore.change(), s=WordCore.build(state.rows);
      if(s.total)document.querySelector('#exam-count').textContent='本机待复习 '+s.pending+' 词 · 今日已复习 '+s.recall.n+' 词 · 词库共 '+s.total+' 词';
    }catch{/* The archive and other study tools do not depend on IndexedDB. */}
  });
})();
