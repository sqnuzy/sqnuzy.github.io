(function() {
  'use strict';
  const C=WordCore, DB=WordStore, Sync=WordSync;
  const $=s=>document.querySelector(s), page=$('#page'), modal=$('#modal');
  const escape=v=>String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
  const percent=n=>n==null?'—':+(100*n).toFixed(2)+'%';
  const stamp=n=>new Date(n+28800000).toISOString().slice(5,16).replace('T',' ');
  const choices={A:'记得',S:'模糊',D:'忘了'};
  const labels={pos:'词性',meaning:'释义',ipa:'音标',phrase:'常用搭配',example:'例句',translation:'译文',compare:'易混词',hint:'助记'};
  const paths={
    today:'M4 4h16v16H4z M4 9h16 M8 2v4 M16 2v4 M8 14l3 3 5-5',
    words:'M12 6C9 4 5 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
    stats:'M4 20V9 M12 20V4 M20 20v-7',
    settings:'M3 6h5m4 0h9M3 18h10m4 0h4M3 12h12m4 0h2 M8 4v4 M17 10v4 M13 16v4',
    audio:'M11 4 5 9H2v6h3l6 5z M15 9q3 3 0 6 M18 5q7 7 0 14',
    moon:'M20 16A9 9 0 0 1 8 4a9 9 0 1 0 12 12Z',
    sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 1v2 M12 21v2 M1 12h2 M21 12h2 M4 4l1 1 M19 19l1 1 M4 20l1-1 M19 5l1-1',
    undo:'M9 14 3 8l6-6 M3 8h11a7 7 0 0 1 0 14h-2'
  };
  const icon=name=>'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
  const art=`<svg class="art" viewBox="0 0 224 150" fill="none" aria-hidden="true">
    <ellipse cx="113" cy="132" rx="80" ry="8" fill="currentColor" opacity=".08"/>
    <path d="M31 110C2 78 33 34 109 39S209 79 190 110" stroke="currentColor" opacity=".32" stroke-width="1.5" stroke-dasharray="4 6"/>
    <g transform="rotate(-13 90 81)"><rect x="47" y="23" width="99" height="102" rx="10" fill="#b7d594" stroke="#245846" stroke-width="2"/><path d="M60 40h22m-22 9h37" stroke="#49725a" stroke-width="3" stroke-linecap="round"/></g>
    <g transform="rotate(9 127 76)"><rect x="80" y="24" width="101" height="105" rx="10" fill="#fbf8eb" stroke="#245846" stroke-width="2"/>
    <path d="M98 83l14-37 14 37m-23-12h18 M156 60v22m0-13c0-14-21-13-21 2s21 15 21 0" stroke="#215844" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M101 100h58m-58 9h36" stroke="#aec2b0" stroke-width="3" stroke-linecap="round"/></g>
    <path d="M182 68C166 95 163 113 166 131m-1-16q1-27 33-28-7 24-33 28m2-20q-22-10-16-27 17 7 16 27" fill="#659b71" stroke="#245846" stroke-width="2"/>
    <path d="M43 18v18m-9-9h18m136-14v14m-7-7h14M20 96v10m-5-5h10" stroke="#d59b44" stroke-width="3" stroke-linecap="round"/></svg>`;
  const button=(act,label,cls='',extra='')=>`<button class="${cls}" data-do="${act}" ${extra}>${label}</button>`;
  let state={rows:[],info:{count:0},pending:false}, s=C.build([]), view='today', openKey='', filter='large',unit='',query='',limit=60;
  let ready=false, saving=false, active=false, syncTimer, retry=0, retryAt=0, error='', savedKey=false, messageTimer;
  let request=null, persistent=false, connecting=false, memo=new Map(), wake, lastAuto=0, batchStart=0, currentDay=s.today;
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('shici-v1'):null;
  function theme(mode) {
    document.documentElement.dataset.theme=mode;
    $('#theme').innerHTML=icon(mode==='dark'?'sun':'moon');
    $('#theme').setAttribute('aria-label',mode==='dark'?'切换浅色模式':'切换深色模式');
  }
  let range=7,showExamples=true,showHints=true,initialMode;
  try { initialMode=localStorage.getItem('firefly-theme'); } catch {}
  theme(initialMode?.match(/^(light|dark)$/)?.[0]|| (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'));
  $('#theme').onclick=()=>{
    const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    theme(next);try{localStorage.setItem('firefly-theme',next);}catch{}
  };
  for (const a of document.querySelectorAll('[data-view]')) a.insertAdjacentHTML('afterbegin',icon(a.dataset.view));
  function toast(msg) {
    const t=$('#toast'); t.hidden=false;t.textContent=msg;
    clearTimeout(messageTimer);messageTimer=setTimeout(()=>t.hidden=true,3600);
  }
  function fail(err) {
    const msg=err.name==='QuotaExceededError'?'本机空间不足，请先导出备份':err.message||'操作失败，未保存';
    if(modal.open) $('#dialog-error').textContent=msg;
    else toast(msg);
  }
  function status() {
    const connection=$('#connection'), online=navigator.onLine;
    const title=active?'同步中':error?'同步异常':!online?'离线':!request?savedKey?'待解锁':'仅本机':state.pending?'待同步':'已同步';
    connection.querySelector('span').textContent=title;
    connection.dataset.ok=!!request && !error && online && !state.pending;
    const notice=$('#notice');notice.hidden=!error&&online;
    notice.textContent=error?error+'。本地记录已保留。':!online?'当前离线，进度保存在本机。连接恢复且已解锁时将自动同步。':'';
    if ($('#sync-info')) $('#sync-info').textContent=title+' · '+(state.info.at?'最近同步 '+stamp(state.info.at)+'（北京）':'尚无成功同步记录');
    for (const b of document.querySelectorAll('[data-do="sync"],[data-do="forget"],[data-do="lock"],#connect button')) b.disabled=active;
  }
  const SYNC_IDLE=120000, SYNC_BATCH=300000;
  function syncDelay(delay,now=Date.now()){
    const remaining=batchStart?Math.max(0,batchStart+SYNC_BATCH-now):Infinity;
    return Math.max(Math.min(delay,remaining),retryAt-now);
  }
  function schedule(delay=SYNC_IDLE) {
    if (!request||!navigator.onLine) return;
    clearTimeout(syncTimer);
    syncTimer=setTimeout(()=>syncNow(false),syncDelay(delay));
  }
  function apply(next) {
    state=next; s=C.build(next.rows);
    if (currentWord()?.key!==openKey)openKey='';
    paint();status();
  }
  async function refresh() {
    if(saving) return;
    const old=state;
    const latest=await DB.change();
    if(old===state&&!saving) apply(latest);
  }
  async function syncNow(manual) {
    if(active||!request||!navigator.onLine) {status();return;}
    if(Date.now()<retryAt) {schedule(); if(manual)toast('请求过于频繁，请稍后重试');return;}
    const session=request;
    clearTimeout(syncTimer);active=true;lastAuto=Date.now();error='';status();
    try {
      const before=await DB.change();
      const result=await Sync.sync(session,before.rows,{cache:memo});
      const next=await DB.change(result.rows,result);
      if(memo.size>32) memo.clear();
      retry=0;retryAt=0;
      if(!saving) apply(next);else refreshLater();
      channel?.postMessage('cloud');
      if(manual) toast(result.written?'已写入私有仓库':'已与私有仓库核对');
      batchStart=next.pending||saving?Date.now():0;
      if(next.pending||saving) schedule();
    } catch(e) {
      if(request!==session)return;
      error=e instanceof SyntaxError?'云端 JSON 异常，已停止写入':e.message;
      if(e.status===401) {
        resetConnection(false);
        try {await DB.clearCredentials(true);savedKey=false;channel?.postMessage('credential-removed');}
        catch {error+='；无法清除本机过期凭据，请在设置中移除';}
      }
      if(e.retry) {
        const backoff=Math.min(300000,10000*2**Math.min(5,retry++));
        retryAt=Date.now()+Math.max(e.wait||0,backoff);
        schedule(backoff);
      }
    } finally {active=false; status(); if(view==='settings'&&!request)paint();}
  }
  async function write(events, msg, guard) {
    if(saving||!ready) return;
    if(!events.length) { if(modal.open)modal.close();toast(msg||'已存在，没有重复写入');return; }
    saving=true;
    try {
      const next=await DB.change(events,null,guard);
      if(modal.open)modal.close();
      openKey='';apply(next);
      channel?.postMessage('local');
      if(msg)toast(msg);
      const now=Date.now();
      if(!batchStart)batchStart=now;
      const flush=(!s.queue.length&&!s.waiting.length)||events.some(e=>e.type==='add');
      schedule(flush?1800:SYNC_IDLE);
    } catch(e){fail(e); if(guard)refreshLater();}
    finally {saving=false;}
  }
  const refreshLater=()=>setTimeout(()=>refresh().catch(fail),15);
  function header(kicker,title,side=''){
    return `<div class="heading row"><div><p class="eyebrow">${kicker}</p><h1>${title}</h1></div>${side}</div>`;
  }
  function empty(title,desc,buttons=''){
    return `<div class="empty">${art}<h2>${title}</h2><p>${desc}</p><div class="actions">${buttons}</div></div>`;
  }
  function answer(w) {
    const assist=(w.hard||drillMode())&&showHints&&!w.hint;
    return `<div class="answer"><span class="muted">${escape(w.ipa)}</span><strong>${escape(w.meaning)}</strong>
      ${w.phrase?'<p>'+escape(w.phrase)+'</p>':''}
      ${assist?'<p class="tip">回忆练习 · '+escape(cue(w))+'</p>':''}
      ${w.example&&(showExamples||view==='words')?'<blockquote>'+escape(w.example)+'<br><span>'+escape(w.translation)+'</span></blockquote>':''}
      ${['compare','hint'].filter(k=>w[k]&&(k!=='hint'||showHints||view==='words')).map(k=>'<p class="tip">'+labels[k]+' · '+escape(w[k])+'</p>').join('')}</div>`;
  }
  // The hard-word deck is a separate, unscored self-test. It only keeps
  // per-tab progress; ratings in the real schedule remain independent.
  let drill=null, trendMode='first', revealedHint=false;
  const mode=()=>view==='today'?location.hash.split('/')[1]||'':'';
  const drillMode=()=>mode()==='hard';
  const eveningMode=()=>mode()==='evening';
  function readLocal(key,otherwise) {
    try{return JSON.parse(sessionStorage.getItem('shici-'+key))??otherwise;}catch{return otherwise;}
  }
  function keepLocal(key,value){
    try{sessionStorage.setItem('shici-'+key,JSON.stringify(value));}catch{}
  }
  function startDrill(deck) {
    const list=deck.filter(w=>w.hard&&!w.familiar);
    drill={date:s.today,keys:list.map(w=>w.key),index:0,missed:[]};
    keepLocal('drill',drill);
    revealedHint=false;openKey='';
  }
  function currentDrill() {
    if(!drill)drill=readLocal('drill',null);
    if(!drill||drill.date!==s.today||(!drill.keys.length&&s.hard.length))startDrill(s.hard);
    while(drill.index<drill.keys.length){
      const w=s.byKey.get(drill.keys[drill.index]);
      if(w?.hard&&!w.familiar)return w;
      drill.index++;
    }
    return null;
  }
  function currentWord() {
    if(drillMode())return currentDrill();
    const available=eveningMode()?s.queue.filter(w=>w.evening):s.queue;
    return (openKey&&available.find(w=>w.key===openKey))||available[0];
  }
  const timeOf=at=>stamp(at).slice(-5);
  function cue(w) {
    const phrase=(w.phrase||'').split(/[\u3400-\u9fff；，。]/)[0].trim();
    const parts=phrase.split(/([a-zA-Z']+)/);
    let gap=false;
    const blank=parts.map(part=>{
      const key=C.keyOf(part);
      if(key===w.key||key===w.key+'s'||key===w.key+'ed'||key===w.key+'d'){
        gap=true; return '_____';
      }
      return part;
    }).join('');
    if(gap&&blank.replaceAll('_____','').trim())return '补全搭配 · '+blank;
    return '拼写提示 · '+w.word.slice(0,1)+' ··· '+w.word.slice(-1)+'（'+w.word.length+' 个字符）';
  }
  function drillView() {
    const w=currentDrill(), shown=w&&openKey===w.key;
    const total=drill.keys.length, missed=drill.missed.length;
    const note='专项自测不改复习日期，也不计入首次正确率。';
    const title=header('考研英语二  /  独立练习','顽固词专项','<a class="minor" href="#today">返回今日复习 ↗</a>');
    const again=drill.missed.filter(k=>s.byKey.get(k)?.hard);
    let inner;
    if(!w)inner=empty(total?'本轮练习完成':'暂无顽固词',total?'本轮还有 '+again.length+' 个词需要巩固。'+note:note,
      (again.length?button('drill-missed','重练这 '+again.length+' 词','primary'):'')+
      (s.hard.length?button('drill-all','再练全部',''):'')+'<a class="btn" href="#today">返回今日复习</a>');
    else inner=`<div class="prompt">
      <div class="review-meta"><span class="subtitle">${escape([...w.units].join(' · '))} · ${w.consecutive?'连续三天遗忘':'累计遗忘 '+w.miss.size+' 天'}</span>
      ${button('sound',icon('audio'),'icon audio','aria-label="朗读单词"')}</div>
      <div class="wordline">${button('reveal',escape(w.word),'word','aria-label="切换释义" aria-expanded="'+shown+'"')}</div>
      <div class="pos">${escape(w.pos||'')}</div>
      <div class="review-answer-slot" tabindex="0">${shown?answer(w):revealedHint?'<p class="muted">'+escape(cue(w))+'</p>':button('cue','给我一点提示','plain cue')}</div>
      </div><div class="controls">${shown?button('drill-good','记住了 <kbd>A</kbd>','grade gA')+button('drill-again','还要练 <kbd>D</kbd>','grade gD'):button('reveal','查看释义 <kbd>W</kbd>','primary reveal')}</div>`;
    return title+`<div class="review-only"><section class="panel practice">
      <div class="row"><span class="subhead">本轮进度 <b>${drill.index} / ${total}</b></span><span class="tag">还要练 ${missed}</span></div>
      <progress max="${total||1}" value="${drill.index}" aria-label="专项练习进度"></progress>${inner}</section>
      <p class="drill-note muted">${note}</p></div>`;
  }
  let rest=readLocal('rest',{});
  function atBreak(){
    const n=s.plan.attempts;
    return !mode()&&s.queue.length&&n>0&&n%s.plan.size===0&&
      !(rest.date===s.today&&(rest.skip||rest.id===s.history.at(-1)?.id));
  }
  function timingNote(w) {
    if(!w.retry)return w.hard?'顽固词':!w.log.length?'新词':'复习';
    if(w.evening)return '晚间专项';
    return w.gap>=w.spacing?'已隔 '+w.spacing+' 词':'间隔巩固';
  }
  function waitMessage(items){
    const next=items[0];
    if(!next)return '';
    const minutes=Math.max(1,Math.ceil((next.readyAt-Date.now())/60000));
    if(next.readyAt>=C.nextRollover(Date.now()))return '临近换日，剩余单词将进入下一学习日。';
    return (next.evening?'晚间专项':'间隔巩固')+'将于北京时间 '+timeOf(next.readyAt)+' 开放，约 '+minutes+' 分钟后可以继续。';
  }
  function planView(){
    const p=s.plan,r=s.nextDay, later=s.waiting.filter(w=>!w.evening);
    const waiting=s.evening.filter(w=>w.readyAt>Date.now()), unlocked=s.evening.length-waiting.length;
    const nextEvening=waiting.length?Math.min(...waiting.map(w=>w.readyAt)):null;
    const lesson=s.queue.filter(w=>!w.evening).length;
    const hardLink=s.hard.length?'<a class="plan-link" href="#today/hard"><span>顽固词专项</span><b>'+s.hard.length+' 词 ↗</b></a>':'';
    const eveningLink=s.evening.length?`<a class="plan-link" href="#today/evening"><span>晚间专项</span><b>${unlocked?unlocked+' 词可练':s.evening.length+' 词 · '+(nextEvening>=C.nextRollover(Date.now())?'明日复习':timeOf(nextEvening)+' 开放')} ↗</b></a>`:'';
    return `<section class="panel study-plan" aria-label="今日安排">
      <div class="row"><h2>今日安排</h2><span class="tag">每组 ${p.size} 次作答</span></div>
      <p class="muted">常规待练 ${lesson} 词 · 间隔等待 ${later.length} 词 · 晚间 ${s.evening.length} 词</p>
      ${s.deferred.length||p.newDone||p.newLeft?'<p class="muted">普通新词今日上限 '+p.limit+' 词 · 待学 '+p.newLeft+' 词 · 暂缓 '+s.deferred.length+' 词</p>':''}
      ${eveningLink}${hardLink}
      <a class="plan-link" href="#stats/retention"><span>次日保持率</span><b>${r.n?percent(r.rate)+' · '+r.correct+'/'+r.n:r.total?'待复测 '+r.pending+' 词':'暂无样本'} ↗</b></a>
    </section>`;
  }
  function review() {
    const evening=eveningMode(), w=currentWord(), done=s.recall.n;
    const wait=evening?s.waiting.filter(v=>v.evening):s.waiting;
    const hadEvening=v=>v?.times>=3&&v.log.slice(-v.times).slice(0,3).every(e=>e.rating!=='A');
    const eveningDone=s.words.filter(v=>hadEvening(v)&&(v.times>=4||v.familiar)).length;
    const rounds=evening?{completed:eveningDone,total:s.evening.length+eveningDone,remaining:s.evening.length}:s.progress;
    const {completed,total,remaining:left}=rounds;
    const count=total?(completed+'/'+total):'尚未开始';
    const last=s.history.at(-1);
    const mark=s.familiarHistory.at(-1), undoMark=mark&&C.day(mark.at)===s.today&&s.byKey.get(mark.key)?.familiar&&(!last||mark.at>=last.at);
    const target=s.byKey.get(undoMark?mark.key:last?.key);
    const canUndo=!evening||hadEvening(target)&&(undoMark?target.times===3:target.times===4);
    const undo=!canUndo?'':undoMark?button('undo-familiar','撤销标熟','plain','data-key="'+escape(mark.key)+'"'):last&&C.day(last.at)===s.today?button('undo',icon('undo')+'撤销','plain'):'';
    let inner='';
    if(!s.total) inner=empty('从第一个生词开始','粘贴单词和释义，或从私有仓库取回已有进度。',button('import','导入生词','primary')+(request?button('sync','同步词库'):'<a class="btn" href="#settings">连接仓库</a>'));
    else if(!w)inner=empty(wait.length?'稍后再回忆':evening?'当前没有晚间任务':'今天的复习完成了',
      wait.length?waitMessage(wait):evening?'同一天连续三次未记住的词会进入晚间专项。':
      (s.deferred.length?'另有 '+s.deferred.length+' 个新词，可留到明天。':'今天已复习 '+done+' 个不同单词。'),
      (evening?'<a href="#today" class="btn">返回今日复习</a>':(s.future.length+s.deferred.length?button('extra','再练一组','primary'):'')+'<a href="#stats" class="btn">查看统计</a>'));
    else if(atBreak())inner=empty('这一组完成了','已完成 '+s.plan.attempts+' 次作答，还有 '+s.queue.length+' 词可以继续。休息一下再开始下一组。',button('continue','开始下一组','primary')+button('continuous','今天连续练习','plain'));
    else {
      const shown=w.key===openKey;
      inner=`<div class="prompt">
        <div class="review-meta"><div class="subtitle">${escape([...w.units].join(' · ')||'考研英语二')} · ${timingNote(w)}</div>${button('familiar','标熟','familiar-action','data-key="'+escape(w.key)+'" aria-label="标熟，不再复习 '+escape(w.word)+'"')}</div>
        <div class="wordline">${button('reveal',escape(w.word),'word','aria-label="切换释义 '+escape(w.word)+'" aria-expanded="'+shown+'"')}</div>
        <div class="pos">${escape(w.pos||'')}</div>
        <div class="review-answer-slot"${shown?' tabindex="0" aria-label="单词释义，可滚动查看完整内容"':''}>${shown?answer(w):'<p class="muted">先回忆中文释义，再核对答案</p>'}</div>
        </div>
        <div class="controls">${shown?['A','S','D'].map(k=>button('rate',choices[k]+' <kbd>'+k+'</kbd>','grade g'+k,'data-rate="'+k+'"')).join(''):button('reveal','查看释义 <kbd>W</kbd>','primary reveal')}</div>`;
    }
    return `<section class="panel practice">
      <div class="row"><span class="subhead">${evening?'晚间进度':'今日进度'} <b>${count}</b></span><div class="inline">${undo}<span class="tag">待复习 ${left}</span></div></div>
      <progress max="${total||1}" value="${completed}" aria-label="今日复习及巩固完成进度"></progress>${inner}
    </section>`;
  }
  const tile=(n,label,sub)=>`<div><span>${label}</span><strong>${n}</strong><small>${sub}</small></div>`;
  function overview(){
    const done=s.recall.n, correct=s.recall.correct, first=s.firstToday;
    const forgotten=first.filter(e=>e.rating==='D').length;
    const hesitant=first.filter(e=>e.rating==='S').length;
    return `<section class="panel report today-overview" aria-label="今日学习概况">
      <div class="row"><h2>今日学习概况</h2><a href="#stats" class="minor">详情 ↗</a></div>
      <div class="pair">${tile(done,'今日已复习','按单词去重')}${tile(percent(s.recall.rate),'首次正确率',done?correct+' / '+done+' 词':'暂无作答')}</div>
      <p class="muted today-errors">忘了 ${forgotten} 词 · 模糊 ${hesitant} 词 · 待复习 ${s.pending} 词</p>
      <p class="muted today-errors">今日标熟 ${s.familiarToday} 词 · <a href="#words/familiar" class="minor">熟词池 ${s.familiar} 词 ↗</a></p>
      </section>`;
  }
  function today(){
    if(drillMode())return drillView();
    const evening=eveningMode();
    return header('考研英语二  /  '+s.today.replaceAll('-','.'),evening?'晚间专项':'今日复习',evening?'<a href="#today" class="minor">返回今日复习 ↗</a>':'')+
      '<div class="review-only">'+review()+(evening?'<p class="drill-note muted">每词只练一次，次日仍会独立复测。</p>':overview()+planView())+'</div>';
  }
  function unitOptions(){return [...new Set(s.words.flatMap(w=>[...w.units]))].sort((a,b)=>a.localeCompare(b,'zh',{numeric:true}));}
  function library() {
    const tabs=[['large','大池子'],['small','小池子'],['familiar','熟词池 '+s.familiar],['hard','顽固词']];
    return header('考研英语二  /  '+s.total+' 词','单词池',button('export','导出备份','plain'))+
      `<section class="panel pad"><div class="filters">${tabs.map(([k,label])=>'<a href="#words/'+k+'" class="'+(k===filter?'on':'')+'">'+label+'</a>').join('')}</div>
        <div class="search"><input type="search" id="query" autocomplete="off" placeholder="搜索英文或中文释义" aria-label="搜索" value="${escape(query)}">
        ${button('pick-unit',escape(unit||'全部单元')+' ▾','unit-picker','aria-label="按单元筛选" aria-haspopup="dialog"')}</div>
        <div id="listing"></div></section>`;
  }
  function filtered(){
    return s.words.filter(w=>(filter==='familiar'?w.familiar:!w.familiar&&(filter==='hard'?w.hard:w.pool===filter))&&(!unit||w.units.has(unit))&&
      (w.key+' '+w.meaning.toLowerCase()).includes(C.keyOf(query))).sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
  }
  function list(){
    const items=filtered();
    $('#listing').innerHTML=`<div class="row"><p class="muted">找到 ${items.length} 个词</p>
      ${filter==='hard'&&items.length?button('drill-filtered','专项练习','primary'):items.some(w=>!w.times&&!w.familiar)?button('practice','练习这组词','plain'):''}</div>`+
      items.slice(0,limit).map(w=>`<details class="item"><summary><span><b>${escape(w.word)}</b> <small>${escape(w.pos)}</small></span><span class="tag">${w.status}</span></summary>
      ${answer(w)}<p>${escape([...w.sources,...w.units].join(' · '))}</p><p class="muted">${w.familiar?'已标熟 · 暂停复习':'下次 '+w.due} · 遗忘 ${w.miss.size} 天 · 纸质标记 ${w.marks} 次</p>
      <p class="muted">导入于 ${w.added} · 复习 ${w.log.length} 次${w.miss.size?' · 最近遗忘 '+[...w.miss].at(-1):''}</p>
      <div class="log">${w.log.slice().reverse().map(e=>'<span>'+stamp(e.at)+' '+choices[e.rating]+'</span>').join('')}</div>
      <div class="actions">${button('edit','修改释义','plain','data-key="'+escape(w.key)+'"')}${button(w.familiar?'unfamiliar':'familiar',w.familiar?'移回复习':'标熟','plain','data-key="'+escape(w.key)+'"')}</div></details>`).join('')+
      (items.length>limit?button('more','显示更多','plain'):'')+
      (!items.length?'<p class="blank">暂无符合条件的单词</p>':'');
  }
  function retentionPanel(r) {
    const value=x=>x.n?percent(x.rate)+'（'+x.correct+' / '+x.n+'）':'暂无复测';
    return `<section class="panel pad retention-panel">
      <h2>次日保持率</h2>
      <p class="retained">${value(r)}</p>
      <p class="muted">昨天首次没记住、最后一次答对的 ${r.total} 词中，今天首答正确 ${r.correct} 词，未测 ${r.pending} 词。</p>
      <p>全部昨日错词 · ${value(r.all)}</p>
      <p class="muted">模糊和忘了都算错词。只统计次日已作答的词，未测不算错。</p>
    </section>`;
  }
  function stats(){
    const info=C.summary(state.rows,Date.now()), r=info.conversion;
    const retention=trendMode==='retention';
    const mastered=info.large+info.familiar, masteryRate=info.total?mastered/info.total:null;
    const part=(x,y)=>y?x+' / '+y+' 词':'暂无样本';
    const today=info.recent.at(-1), split=x=>percent(x.rate)+'（'+part(x.correct,x.n)+'）';
    return header('考研英语二  /  近 '+range+' 天','学习统计',button('range',range===7?'近 30 天':'近 7 天','plain'))+`<div class="panel statgrid">
      ${tile(percent(masteryRate),'全词库当前掌握率',part(mastered,info.total))}
      ${tile(s.recall.n,'今日已复习','按单词去重')}${tile(percent(s.recall.rate),'首次正确率',part(s.recall.correct,s.recall.n))}
      ${tile(percent(info.stable_rate),'稳定掌握率',part(s.stable,s.total))}${tile(percent(r.rate),'错词转化率',part(r.correct,r.n))}
      </div><div class="dashboard"><section class="panel pad">
      <div class="trend-switch">${button('first-trend','首次正确率',retention?'plain':'selected','aria-pressed="'+!retention+'"')}${button('retention-trend','次日保持率',retention?'selected':'plain','aria-pressed="'+retention+'"')}</div>
      <p class="muted">${retention?'按复测日展示。前一天答错后改对，次日第一次还能答对的比例。':'只计算每天第一次独立作答，右侧为答对词数 / 作答词数。'}</p>
      ${info.recent.slice(-range).map(d=>{
        const m=retention?d.retention:d;
        return `<div class="trend"><span>${d.date.slice(5).replace('-','/')}</span><progress max="1" value="${m.rate||0}" aria-label="${d.date} ${retention?'次日保持率':'首次正确率'}"></progress><b>${percent(m.rate)}</b><small>${m.n?m.correct+' / '+m.n:m.total?'未复测':'无样本'}</small></div>`;
      }).join('')}
      </section><aside>${retentionPanel(info.next_day_retention)}<section class="panel pad"><h2>今日首答</h2>
      <p>新词正确 ${split(today.new_words)}</p><p>旧词正确 ${split(today.old_words)}</p>
      <p class="muted">忘了 ${today.forgotten} 词 · 模糊 ${info.hesitant_words.length} 词</p>
      </section><section class="panel pad"><h2>记忆分布</h2>
      <p>稳定掌握 <b>${s.stable}</b> · 暂时掌握 <b>${info.temporary}</b> · 已标熟 <b>${s.familiar}</b> · 尚未掌握 <b>${s.small}</b></p>
      <p class="muted">当前掌握率 =（稳定掌握 + 暂时掌握 + 已标熟）÷ 全部词库。忘了或模糊的词回到小池，当前掌握率随复习调整；不代表长期记忆。</p>
      <p class="muted">稳定掌握要求至少连续 3 个复习日首答正确，且跨度不少于 7 天。</p>
      <p>明日到期 <b>${info.due_tomorrow}</b> 词</p></section>
      <section class="panel pad"><h2>顽固词 · ${s.hard.length}</h2>
      <p class="muted">${escape(s.hard.slice(0,8).map(w=>w.word).join('、')||'累计多个复习日遗忘的单词会出现在这里。')}</p>
      <div class="actions">${s.hard.length?'<a href="#today/hard" class="btn primary">开始专项</a>':''}<a href="#words/hard" class="minor">查看词表 ↗</a></div></section></aside></div>
      <section class="panel pad units"><h2>单元掌握情况</h2>
      ${info.units.length?[...info.units].sort((a,b)=>a.unit.localeCompare(b.unit,'zh',{numeric:true})).map(u=>'<div class="row"><b>'+escape(u.unit)+'</b><span>稳定 '+u.stable+' / '+u.total+' 词 · 小池 '+u.small+' · 熟词 '+u.familiar+'</span></div>').join(''):'<p class="muted">导入单词时可以指定红宝书单元。</p>'}</section>`;
  }
  function settings() {
    return header('考研英语二  /  数据管理','设置')+`<div class="dashboard">
    <section class="panel pad"><h2>GitHub 私有同步</h2>
    <p class="repo">${Sync.repo} · main</p>
    <p id="sync-info" class="muted"></p>
    ${request?'<div class="actions">'+button('sync','立即同步','primary')+button('lock','断开连接')+'</div><p class="muted">'+(persistent?'本机已保持连接，刷新或重新打开会自动同步。':'本次连接尚未在本机保持。')+'</p>':
      `<form id="connect" autocomplete="off">
      ${savedKey?'<p>使用这台设备的口令解锁，或下方移除凭据后重新连接。</p>':
        '<p>仅在自己的设备上连接。为这个私有仓库创建短期细粒度令牌，只勾选该仓库，授予 Contents 读写权限。</p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer" class="minor">在 GitHub 创建令牌 ↗</a><label>访问令牌<input type="password" id="pat" required autocomplete="new-password" placeholder="仅用于直连 GitHub"></label>'}
      <label id="unlock-label" ${savedKey?'':'hidden'}>设备解锁口令<input type="password" autocomplete="new-password" id="unlock" minlength="8" placeholder="至少 8 位，请勿使用 GitHub 密码" ${savedKey?'required':''}></label>
      <label class="inline"><input type="checkbox" id="remember" checked> 在本人设备上保持连接（刷新、重开无需解锁）</label>
      <button class="primary" type="submit">${savedKey?'解锁并同步':'连接并合并数据'}</button></form>`}
      ${savedKey?button('forget','移除本机凭据','plain'):''}
      <p class="muted">只合并本机考研记录与私有库。保持连接后会在此浏览器自动解锁，仅在信任的个人设备上使用；共用设备请取消勾选，离开时手动断开。请勿在聊天中发送令牌。</p>
      <p class="muted">答题实时保存到本机；连续复习约每5分钟批量同步，暂停约2分钟、导入或复习结束时同步。换设备前可点立即同步。离线时请保留浏览器数据。</p>
    </section><aside><section class="panel pad"><h2>本地备份</h2>
    <p class="muted">备份包含考研词条和完整评分记录，不含令牌。恢复会合并记录，保留现有单词。备份文件请妥善保管。</p>
    <div class="actions">${button('export','导出 JSON')}${button('restore','合并备份')}<input type="file" id="restore" accept="application/json,.json" hidden></div>
    </section><section class="panel pad"><h2>复习方式</h2>
    <label class="inline"><input type="checkbox" id="examples" ${showExamples?'checked':''}> 显示例句和译文</label>
    <label class="inline"><input type="checkbox" id="hints" ${showHints?'checked':''}> 显示助记</label>
    <p>先回忆，再点单词或按 W 展开。A 记得，S 模糊，D 忘了。</p><p class="muted">标熟的词进入独立熟词池，暂停每日复习；可随时移回。标熟不计入首次正确率。模糊和忘了都会回到小池，继续进入每日复习。以原学习日（遗忘后重新起算）安排第 1、3、7、15、30、60 天复习。</p>
    <h2>错词与分组</h2>
    <p class="muted">首次模糊或忘记后，隔 15 个不同的词再练。第二次隔 30 个。余下词数不足时，分别等到 10 或 20 分钟后再练。</p>
    <p class="muted">第三次仍未记住，进入 19:00 后的晚间专项，至少间隔 20 分钟。晚间每词一次，次日照常复测。</p>
    <p class="muted">到期词全部保留，优先复习逾期词和顽固词。按复习量及昨日首答表现，每组 20、25 或 30 次。复习量达到 120 词时暂停自动加入普通新词，纸质错词照常到期。</p>
    <p class="muted">连续三天遗忘或遗忘分达到 3 分，进入顽固词专项。这里的自测独立进行，不改变复习记录。</p>
    <a href="/study/#cet4" class="minor">查看原四级词书 ↗</a></section></aside></div>`;
  }
  // Position the word itself, not the whole card, in the visible phone/tablet viewport.
  // Recompute the actual space beneath the card instead of estimating its height.
  const reviewTouch=window.matchMedia('(max-width:1100px), (any-pointer:coarse)');
  function reviewCentered(){return reviewTouch.matches||navigator.maxTouchPoints>0;}
  let reviewPositionKey='',reviewFrame=0,reviewCenter=null;
  function centerReviewWord(move,restoreY) {
    const enabled=reviewCentered();
    document.body.classList.toggle('review-centered',enabled);
    const region=$('.review-only'),word=region?.querySelector('.word');
    if(!enabled||!region||!word)return;
    const viewport=window.visualViewport;
    const center=(viewport?.height||window.innerHeight)/2+(viewport?.offsetTop||0);
    const rect=word.getBoundingClientRect();
    const docY=rect.top+rect.height/2+window.scrollY;
    const lead=parseFloat(region.style.getPropertyValue('--review-lead'))||0;
    const nextLead=Math.max(0,Math.ceil(center-(docY-lead)));
    region.style.setProperty('--review-lead',nextLead+'px');
    region.style.setProperty('--review-tail','0px');
    const adjusted=word.getBoundingClientRect();
    const target=Math.max(0,Math.round(window.scrollY+adjusted.top+adjusted.height/2-center));
    const bottom=document.body.getBoundingClientRect().bottom+window.scrollY;
    // body bottom includes its reserved space for the fixed navigation.
    const tail=Math.max(0,Math.ceil(target+document.documentElement.clientHeight-bottom)+2);
    region.style.setProperty('--review-tail',tail+'px');
    reviewCenter=center;
    if(move)window.scrollTo({top:target,behavior:'instant'});
    else if(Number.isFinite(restoreY)&&Math.abs(window.scrollY-restoreY)>1)window.scrollTo({top:restoreY,behavior:'instant'});
  }
  function recenterReview() {
    cancelAnimationFrame(reviewFrame);
    reviewFrame=requestAnimationFrame(()=>{
      document.body.classList.toggle('review-centered',reviewCentered());
      const word=$('.review-only .word');
      if(!word||view!=='today')return;
      const r=word.getBoundingClientRect();
      // If the learner is deliberately reading a long revealed answer, don't fight their scroll.
      const near=reviewCenter===null||Math.abs(r.top+r.height/2-reviewCenter)<60;
      centerReviewWord(near);
    });
  }
  window.addEventListener('resize',recenterReview);
  window.visualViewport?.addEventListener('resize',recenterReview);
  function paint(){
    if(!ready)return;
    clearTimeout(wake);
    const route=location.hash.slice(1).split('/');
    view=['today','words','stats','settings'].includes(route[0])?route[0]:'today';
    filter=['large','small','hard','familiar'].includes(route[1])?route[1]:'large';
    document.querySelectorAll('nav a').forEach(a=>a.dataset.view===view?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
    const keepForm=view==='settings'&&$('#connect')&&!request&&!!$('#pat')===!savedKey;
    const keepQuery=view==='words'&&$('#query')===document.activeElement;
    document.body.classList.toggle('review-centered',reviewCentered());
    const previousScroll=window.scrollY;
    const previousAnswerScroll=$('.review-answer-slot')?.scrollTop||0;
    const previousAnswerShown=$('.review-answer-slot .answer')!==null;
    if(!keepForm&&!keepQuery) page.innerHTML=({today,words:library,stats,settings})[view]();
    status();
    const positionKey=view==='today'&&$('.review-only .word')?currentWord()?.key||'':'';
    if(positionKey&&reviewCentered())centerReviewWord(positionKey!==reviewPositionKey,previousScroll);
    if(positionKey===reviewPositionKey&&previousAnswerShown&&$('.review-answer-slot .answer'))$('.review-answer-slot').scrollTop=previousAnswerScroll;
    reviewPositionKey=positionKey;
    if(view==='words')list();
    let due=C.nextRollover(Date.now());
    if(s.wakeAt)due=Math.min(due,s.wakeAt);
    wake=setTimeout(()=>{
      if(C.day()!==currentDay) {currentDay=C.day();openKey='';schedule(800);}
      s=C.build(state.rows);paint();
    },Math.max(due-Date.now()+100,150));
  }
  function dialog(title,html) {
    $('#dialog-title').textContent=title;$('#dialog-error').textContent='';
    $('#dialog-body').innerHTML=html;modal.showModal();
  }
  function showUnitPicker(){
    dialog('选择单元','<div class="unit-grid">'+['',...unitOptions()].map(x=>button('choose-unit',escape(x||'全部单元'),'unit-choice'+(!x?' all-units':'')+(x===unit?' selected':''),'data-unit="'+escape(x)+'" aria-pressed="'+(x===unit)+'"')).join('')+'</div>');
  }
  function showImport() {
    dialog('导入单词',`<form id="import"><div class="columns">
      <label>来源<input id="source" value="红宝书" maxlength="60" required></label>
      <label>单元<input id="group" placeholder="如 Unit 12" maxlength="50"></label></div>
      <label>每行一个单词<textarea rows="6" id="raw" required placeholder="retain | v. | 保留，记住&#10;brisk | adj. | 轻快的&#10;也可粘贴制表符分隔的内容"></textarea></label>
      <p class="muted">词性可省略。支持单词 JSON 数组，可在释义后依次追加音标、搭配、例句、译文、辨析和助记。</p>
      <label class="inline"><input type="checkbox" id="marked"> 这批都是本次新打 × 的错词</label>
      <label id="paper-label" hidden>纸质批次编号<input id="paper" placeholder="同页重传使用原编号，如 U12-P3-第1次"></label>
      <p class="muted">同词合并来源，原有复习记录保留。只有新错词标记才会退回小池子。</p>
      <button type="submit" class="primary">确认导入</button></form>`);
  }
  function showEdit(w){
    dialog('编辑 '+w.word,`<form id="edit" data-key="${escape(w.key)}">`+
      C.fields.map(f=>'<label>'+labels[f]+'<input name="'+f+'" value="'+escape(w[f])+'" maxlength="1500" '+(f==='meaning'?'required':'')+'></label>').join('')+
      '<button type="submit" class="primary">保存修改</button></form>');
  }
  function backup(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(C.encode(state.rows))],{type:'application/json'}));
    const a=document.createElement('a'); a.href=url;a.download='shici-'+s.today+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
  function checkConnectionOrigin(){
    if(location.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname))throw Error('请使用 HTTPS 或本机回环地址打开');
    if(location.protocol==='https:' && !['sqnuzy.github.io','localhost','127.0.0.1','[::1]'].includes(location.hostname))throw Error('请在本人博客或本机预览中连接');
  }
  function resetConnection(clearError=true){
    clearTimeout(syncTimer);memo.clear();request=null;persistent=false;retry=0;retryAt=0;
    if(clearError)error='';
  }
  async function checkDeviceConnection(){
    if(persistent&&!(await DB.setting('deviceVault'))){resetConnection();savedKey=!!(await DB.setting('vault'));paint();}
  }
  async function connect(){
    if(active||connecting) return;
    if(!navigator.onLine)throw Error('请联网后再连接私有仓库');
    checkConnectionOrigin();
    const pass=$('#unlock').value, remember=$('#remember')?.checked;
    connecting=true;
    try {
      const token=savedKey?await DB.vault(pass):$('#pat').value.trim();
      const next=Sync.transport(token);
      $('#unlock').value='';if($('#pat'))$('#pat').value='';
      request=next;retryAt=0;retry=0;
      paint();
      await syncNow(true);
      if(remember&&!error&&request===next) {
        try {
          await DB.deviceCredential(token);
          if(request===next){persistent=true;paint();}
          else await DB.clearCredentials();
        } catch {toast('连接正常，但此浏览器无法保持连接；下次打开需重新解锁。');}
      }
    } finally {connecting=false;}
  }
  function advanceTime(){
    if(C.day()!==s.today){s=C.build(state.rows);openKey='';paint();return true;}
    return false;
  }
  async function command(act,b) {
    if(act==='close'){modal.close();return;}
    if(!ready||saving||advanceTime())return;
    const w=currentWord();
    switch(act){
      case 'first-trend':case 'retention-trend':trendMode=act==='first-trend'?'first':'retention';paint();break;
      case 'continue':case 'continuous':
        rest={date:s.today,skip:act==='continuous',id:s.history.at(-1)?.id};
        keepLocal('rest',rest);paint();break;
      case 'cue':revealedHint=true;paint();break;
      case 'drill-filtered':startDrill(filtered());location.hash='today/hard';break;
      case 'drill-all':startDrill(s.hard);paint();break;
      case 'drill-missed':startDrill(drill.missed.map(key=>s.byKey.get(key)).filter(Boolean));paint();break;
      case 'drill-good':case 'drill-again':
        if(!drillMode()||!w||openKey!==w.key)return;
        if(act==='drill-again')drill.missed.push(w.key);
        drill.index++;keepLocal('drill',drill);openKey='';revealedHint=false;paint();break;
      case 'pick-unit':showUnitPicker();break;
      case 'choose-unit':unit=b.dataset.unit;limit=60;modal.close();paint();break;
      case 'import':showImport();break;
      case 'reveal':if(w&&(!atBreak()||mode())){openKey=openKey?'':w.key;paint();if(openKey&&!reviewCentered()) $('.controls')?.scrollIntoView({block:'nearest'});}break;
      case 'rate':{
        if(!w||openKey!==w.key)return;
        if(drillMode()||atBreak())return;
        const prev=w.last?.id;
        await write([C.action('review',w.key,{rating:b.dataset.rate})],'',next=>next.queue.some(x=>x.key===w.key&&x.last?.id===prev));
        if(!reviewCentered()&&$('.practice'))$('.practice').scrollIntoView({block:'nearest'});
        break;
      }
      case 'sound':
        if (!w||!window.speechSynthesis) return toast('此设备暂不支持朗读');
        speechSynthesis.cancel();
        const speech=new SpeechSynthesisUtterance(w.word);speech.lang='en-US';speech.rate=0.88;
        speech.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))toast('无法朗读，请检查英文语音包');};
        speechSynthesis.speak(speech);break;
      case 'familiar': case 'unfamiliar': case 'undo-familiar':{
        const item=s.byKey.get(b?.dataset.key), enabled=act==='familiar';
        if(!item||item.familiar===enabled)return;
        await write([C.familiarAction(item.key,enabled)],enabled?'已移入熟词池，不再安排复习':'已移回复习池',next=>next.byKey.has(item.key)&&next.byKey.get(item.key).familiar===!enabled);
        break;
      }
      case 'undo':{
        const last=s.history.at(-1);
        if(last&&C.day(last.at)===s.today)await write([C.action('undo',last.key,{target:last.id})],'已撤销上次评分');
        break;
      }
      case 'extra': case 'practice':{
        const list=act==='extra'?[...s.deferred,...s.future].slice(0,10):filtered().filter(w=>!w.times&&!w.familiar).slice(0,30);
        const changes=list.filter(x=>!x.extra).map(x=>C.action('extra',x.key));
        if(changes.length) await write(changes,'已优先安排 '+changes.length+' 个词');
        location.hash='today';break;
      }
      case 'edit':showEdit(s.byKey.get(b.dataset.key));break;
      case 'more':limit+=60;list();break;
      case 'range':range=range===7?30:7;paint();break;
      case 'sync':await syncNow(true);break;
      case 'forget':case 'lock':
        if(active)return;
        await DB.clearCredentials(act==='forget');
        if(act==='forget')savedKey=false;
        resetConnection();
        channel?.postMessage(act==='forget'?'credential-removed':'credential-locked');
        paint();break;
      case 'export':backup();break;
      case 'restore':$('#restore').click();break;
    }
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-do]'); if(!b)return;
    e.preventDefault();command(b.dataset.do,b).catch(fail);
  });
  document.addEventListener('submit',async e=>{
    e.preventDefault();
    const form=e.target;
    if(saving||!ready)return;
    try{
      if(form.id==='connect')return await connect();
      if(form.id==='import'){
        const marked=$('#marked').checked;
        const r=C.additions(state.rows,C.parse($('#raw').value),{source:$('#source').value,unit:$('#group').value,
          paper:marked?$('#paper').value.trim():'',marks:marked?1:0});
        await write(r.events,'新增 '+r.added+' · 重复 '+r.duplicates+' · 退回小池 '+r.returned);
        if(view!=='today')location.hash='today';
      }
      if(form.id==='edit'){
        const w=s.byKey.get(form.dataset.key);
        await write([C.action('edit',w.key,{...Object.fromEntries(new FormData(form)),word:w.word,marks:0})],'释义已更新');
      }
    }catch(err){fail(err);}
  });
  document.addEventListener('input',e=>{if(e.target.id==='query'){query=e.target.value;limit=60;list();}});
  document.addEventListener('change',async e=>{
    const t=e.target;
    if(['examples','hints'].includes(t.id)){
      try {await DB.setting(t.id,t.checked);if(t.id==='examples')showExamples=t.checked;else showHints=t.checked;}
      catch(err){t.checked=!t.checked;fail(err);}
    }
    if(t.id==='marked'){$('#paper-label').hidden=!t.checked;$('#paper').required=t.checked;}
    if(t.id==='restore'&&t.files?.length){
      try {
        const incoming=C.decode(JSON.parse(await t.files[0].text()));
        await write(incoming,'备份已合并，重复记录已跳过');
      } catch(err){fail(err);}
      t.value='';
    }
  });
  document.addEventListener('keydown',e=>{
    if(!ready||view!=='today'||modal.open||e.repeat||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.target.closest('input,textarea,select,[contenteditable]'))return;
    const k=e.key.toUpperCase();
    if(!['W','A','S','D'].includes(k))return;
    e.preventDefault();
    if(k==='W')command('reveal').catch(fail);
    else if(openKey&&drillMode())command(k==='A'?'drill-good':'drill-again').catch(fail);
    else if(openKey)command('rate',{dataset:{rate:k}}).catch(fail);
  });
  window.addEventListener('hashchange',()=>{
    if(modal.open)modal.close();query=unit=openKey='';revealedHint=false;limit=60;
    trendMode=location.hash==='#stats/retention'?'retention':'first';reviewPositionKey='';paint();if(view!=='today'||!reviewCentered()||!$('.review-only .word'))window.scrollTo(0,0);
  });
  window.addEventListener('offline',status);
  window.addEventListener('online',()=>{status();schedule(600);});
  document.addEventListener('visibilitychange',()=>{
    if(!ready)return;
    if(document.hidden){if(state.pending&&request&&Date.now()-lastAuto>=SYNC_BATCH)syncNow(false);}
    else {checkDeviceConnection().then(refresh).then(()=>{if(Date.now()-lastAuto>=SYNC_BATCH)schedule(800);else if(state.pending)schedule();}).catch(fail);}
  });
  window.addEventListener('pagehide',()=>{if($('#pat'))$('#pat').value='';if($('#unlock'))$('#unlock').value='';});
  window.addEventListener('pageshow',e=>{if(e.persisted)checkDeviceConnection().catch(fail);});
  if(channel)channel.onmessage=e=>{
    if(e.data==='credential-removed'||e.data==='credential-locked'){
      resetConnection();if(e.data==='credential-removed')savedKey=false;paint();return;
    }
    refresh().catch(fail); if(e.data==='local')schedule();
  };
  async function start(){
    savedKey=!!(await DB.setting('vault'));
    showExamples=(await DB.setting('examples'))!==false;
    showHints=(await DB.setting('hints'))!==false;
    const snapshot=await DB.change();
    try {
      checkConnectionOrigin();
      const token=await DB.deviceCredential();
      if(token){request=Sync.transport(token);persistent=true;}
    } catch {
      // Keep learning usable even if the browser cannot restore a local credential.
      if(await DB.setting('deviceVault')){
        await DB.clearCredentials();
        error='本机自动连接凭据无法恢复，请在设置中重新连接';
      }
    }
    trendMode=location.hash==='#stats/retention'?'retention':'first';
    ready=true;apply(snapshot);
    if(request)schedule(800);
    if('serviceWorker' in navigator && window.isSecureContext)
      navigator.serviceWorker.register('./offline.js',{scope:'./',updateViaCache:'none'}).catch(()=>toast('离线资源未就绪，联网时可正常使用'));
  }
  start().catch(err=>{page.textContent='无法打开本地词库，请允许此网站使用浏览器存储。'+err.message;});
})();
