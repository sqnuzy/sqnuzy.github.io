(function(root, factory) {
  if (typeof module === 'object') module.exports = factory(require('../../themes/firefly/source/js/vocabulary-core.js'));
  else root.WordCore = factory(root.VocabularyReviewCore);
})(globalThis, function(calendar) {
  'use strict';
  const {reviewDay:day, addDays, nextRollover} = calendar;
  const intervals=[1,3,7,15,30,60];
  const scheduleVersion='paper-calendar-v3';
  // Checkpoints are offsets from the original learning/relearning date, not cumulative delays.
  function nextCheckpoint(anchor, reviewed) {
    return intervals.map(gap=>addDays(anchor,gap)).find(d=>d>reviewed)||addDays(reviewed,60);
  }
  const fields=['pos','meaning','ipa','phrase','example','translation','compare','hint'];
  // Reserved v1 undo targets are ignored by older clients. No existing score
  // is undone, and all devices can still merge the same version-1 event log.
  const familiarOn='shici-familiar-v1', familiarOff='shici-unfamiliar-v1';
  const familiarFlag=e=>e.type==='undo'&&(e.target===familiarOn||e.target===familiarOff);
  const familiarAction=(key,enabled,now=Date.now())=>action('undo',key,{target:enabled?familiarOn:familiarOff},now);
  const keyOf = s => String(s??'').normalize('NFKC').replace(/[’‘]/g,"'").trim().replace(/\s+/g,' ').toLowerCase();
  const text = s => String(s??'').trim();
  const validKey = k => typeof k==='string' && k===keyOf(k) && /^[a-z][a-z' .-]{0,99}$/.test(k);
  const uuid=()=>crypto.randomUUID();
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  const order=(a,b)=>a.at-b.at || cmp(a.id,b.id);
  const fraction=(correct,n)=>({correct,n,rate:n?Number((correct/n).toFixed(6)):null});
  function validate(e) {
    if (!e || !/^[\w-]{8,80}$/.test(e.id) || typeof e.id!=='string' ||
        !Number.isSafeInteger(e.at) || e.at<946684800000 || e.at>4102444800000 ||
        !['add','edit','review','undo','extra'].includes(e.type) || !validKey(e.key))
      throw Error('记录格式或版本无效，未写入');
    const allowed=['id','key','type','at'];
    if (['add','edit'].includes(e.type)) {
      const keys=[...fields,'word','unit','source','paper'];
      allowed.push(...keys,'marks');
      if (!e.meaning || !text(e.meaning) || keyOf(e.word)!==e.key ||
          keys.some(k=>e[k]!=null && (typeof e[k]!=='string'||e[k].length>1500)) ||
          !Number.isInteger(e.marks) || e.marks<0 || e.marks>99 || (e.marks>0&&!text(e.paper)))
        throw Error('无效单词、释义或纸质标记');
    }
    if (e.type==='review') allowed.push('rating');
    if (e.type==='undo') allowed.push('target');
    if (Object.keys(e).some(k=>!allowed.includes(k))) throw Error('发现未知数据字段，停止合并，请检查备份版本');
    if (e.type==='review'&&!['A','S','D'].includes(e.rating)) throw Error('无效评分');
    if (e.type==='undo' && (typeof e.target!=='string'||!/^[\w-]{8,80}$/.test(e.target))) throw Error('无效撤销记录');
    return e;
  }
  function merge(...lists) {
    const map=new Map();
    for (const list of lists) for (const e of list) {
      const prev=map.get(validate(e).id);
      if (prev && JSON.stringify(prev,Object.keys(prev).sort())!==JSON.stringify(e,Object.keys(e).sort()))
        throw Error('同一编号的记录内容不同，已保留本地数据并暂停合并');
      map.set(e.id,e);
    }
    return [...map.values()].sort(order);
  }
  function encode(events) { return {format:'shici-events-v1',events}; }
  function decode(obj) {
    if (obj?.format!=='shici-events-v1'||!Array.isArray(obj.events)) throw Error('请选择拾词备份文件');
    return merge(obj.events);
  }
  function parse(raw) {
    const lines=raw.replace(/^\uFEFF/,'').trim();
    if (!lines) throw Error('请先粘贴单词');
    if (lines.startsWith('[')) {
      const value=JSON.parse(lines);
      if (!Array.isArray(value)) throw Error('请使用单词数组');
      return value;
    }
    return lines.split(/\r?\n/).flatMap((line,i)=>{
      if (!line.trim()) return [];
      let parts=line.trim().split(/ *[|｜\t] */);
      if (parts.length===1) {
        const match=line.trim().match(/^([a-zA-Z'’.-]+)\s+(.+)$/);
        if (match) parts=match.slice(1);
      }
      if (parts.length<2 || parts.length>9) throw Error('第 '+(i+1)+' 行请填写「单词 | 词性 | 释义」');
      if (parts.length===2) parts.splice(1,0,'');
      return [Object.fromEntries(['word',...fields].map((k,n)=>[k,parts[n]||'']))];
    });
  }
  function additions(existing, items, defaults={}, now=Date.now()) {
    if (!Array.isArray(items)||!items.length) throw Error('未发现可导入的单词');
    const out=[], duplicates=new Set(), fresh=new Set(), returned=new Set();
    const states=build(existing,now).byKey;
    const seen=new Set(existing.filter(e=>e.type==='add').map(signature));
    function signature(e){return JSON.stringify([e.key,e.source,e.unit,...fields.map(f=>e[f]||''),e.paper,e.marks]);}
    for (const [i,item] of items.entries()) {
      const word=text(item?.word), key=keyOf(word);
      const e={type:'add',key,word,at:now,id:uuid(),
        source:text(item?.source||defaults.source||'手动录入'),unit:text(item?.unit||defaults.unit),
        paper:text(item?.paper||defaults.paper),marks:Number(item?.marks??defaults.marks??0)};
      for (const f of fields) e[f]=text(item?.[f]);
      try {validate(e);} catch {throw Error('第 '+(i+1)+' 项请检查单词、中文释义或错词批次');}
      const sign=signature(e);
      if (states.has(key)||fresh.has(key)) duplicates.add(key); else fresh.add(key);
      if (seen.has(sign)) continue;
      const state=states.get(key);
      if (e.marks && (state?.pool==='large'||state?.familiar) && (state.paper.get(e.paper)||0)<e.marks) returned.add(key);
      seen.add(sign); out.push(e);
    }
    return {events:out,added:fresh.size,duplicates:duplicates.size,returned:returned.size};
  }
  function action(type,key,detail={},now=Date.now()){
    return validate({...detail,type,key,at:now,id:uuid()});
  }
  // A dated first-pass paper batch can establish the original study calendar.
  // Only infer undated adjacent units within the same imported batch; ordinary
  // marks and individual reviews keep their existing scheduling behaviour.
  function paperFirstDue(events) {
    const groups=new Map(), due=new Map();
    for(const e of events){
      if(e.type!=='add'||!e.marks||e.source!=='红宝书')continue;
      const m=/^HBS-U(\d+)-R1(?:-(\d{8}))?$/.exec(e.paper||'');
      const u=/^Unit\s+(\d+)$/i.exec(e.unit||'');
      if(!m||!u||Number(m[1])!==Number(u[1]))continue;
      const key=String(e.at), list=groups.get(key)||[];
      list.push({e,unit:Number(u[1]),date:m[2]||''});groups.set(key,list);
    }
    for(const list of groups.values()){
      const nums=[...new Set(list.map(x=>x.unit))].sort((a,b)=>a-b);
      const anchors=[...new Map(list.filter(x=>x.date).map(x=>[x.unit+'|'+x.date,x])).values()];
      if(!anchors.length||nums.at(-1)-nums[0]+1!==nums.length)continue;
      const a=anchors[0], stamp=a.date;
      const learned=stamp.slice(0,4)+'-'+stamp.slice(4,6)+'-'+stamp.slice(6,8);
      let normalized;
      try{normalized=addDays(learned,0);}catch{continue;}
      if(normalized!==learned)continue;
      const imported=day(a.e.at);
      if(addDays(learned,nums.at(-1)-a.unit)>imported)continue;
      if(anchors.some(x=>addDays(learned,x.unit-a.unit).replaceAll('-','')!==x.date))continue;
      for(const x of list){
        const initial=addDays(learned,x.unit-a.unit);
        const next=intervals.map(gap=>addDays(initial,gap)).find(d=>d>=imported)||imported;
        due.set(x.e.id,{anchor:intervals.some(gap=>addDays(initial,gap)>=imported)?initial:imported,due:next});
      }
    }
    return due;
  }
  // Each cohort is evaluated on the very next study day. A later success
  // cannot change a first response, and missing tests stay out of the rate.
  function retention(byKey,withDay,date) {
    const yesterday=addDays(date,-1);
    let total=0, tested=0, correct=0, recovered=0, retested=0, retained=0;
    for (const first of withDay.get(yesterday)||[]) {
      if (first.rating==='A') continue;
      total++;
      const w=byKey.get(first.key), answer=w.first.get(date);
      if (answer) {tested++; if(answer==='A')correct++;}
      if (w.ends.get(yesterday)!=='A')continue;
      recovered++;
      if (answer) {retested++; if(answer==='A')retained++;}
    }
    return {date, ...fraction(retained,retested), total:recovered, pending:recovered-retested,
      all:{...fraction(correct,tested),total,pending:total-tested}};
  }
  function workload(due,previous) {
    const weak=previous.length>=20 && previous.filter(e=>e.rating==='A').length/previous.length<.70;
    const size=due>=120||weak?20:due>=60?25:30;
    const cap=due>=120?0:due>=80?10:due>=40?25:60;
    return {due,size,weak,limit:weak?Math.min(cap,10):cap};
  }
  // Prefer distinct intervening words, never a clock lock.
  // A third miss gets one final recall after the ordinary queue.
  function retryDetails(w,history) {
    w.evening=w.times===3;
    w.spacing=w.evening?0:w.times===1?15:30;
    const intervening=new Set();
    for(let i=w.lastIndex+1;i<history.length&&intervening.size<w.spacing;i++){
      if(history[i].key!==w.key)intervening.add(history[i].key);
    }
    w.gap=intervening.size;
    // Queue order supplies the gap; no wall-clock waiting.
  }
  function build(events,now=Date.now()) {
    const today=day(now);
    const byKey=new Map(), undone=new Set(events.filter(e=>e.type==='undo'&&!familiarFlag(e)).map(e=>e.key+'#'+e.target));
    const history=[], familiarHistory=[], withDay=new Map(), paperDates=paperFirstDue(events);
    for (const e of events) {
      if ((e.type==='undo'&&!familiarFlag(e))||(e.type==='review' && undone.has(e.key+'#'+e.id))) continue;
      const d=day(e.at);
      let w=byKey.get(e.key);
      if (!w) {
        if (e.type!=='add'&&e.type!=='edit') throw Error('复习记录缺少单词，请先恢复完整备份');
        w={key:e.key,word:e.word,added:d,units:new Set(),sources:new Set(),paper:new Map(),
          pool:'small',anchor:d,due:d,streak:0,firstDay:null,first:new Map(),ends:new Map(),miss:new Set(),
          log:[],marks:0,times:0,retry:false,extra:false,score:0,familiar:false,familiarDay:null};
        byKey.set(e.key,w);
      }
      if (familiarFlag(e)) {
        w.familiar=e.target===familiarOn;
        w.familiarDay=w.familiar?d:null;
        w.retry=false;w.extra=false;
        if (!w.familiar) {
          if (w.lastDay===d&&w.last.rating!=='A') {
            // Undoing a "familiar" tap restores the same retry stage.
            w.retry=d===today&&w.times<=3;
          } else {
            w.anchor=d;w.due=d;w.paperDue=null;w.extra=d===today;w.streak=0;
          }
        }
        familiarHistory.push(e);
        continue;
      }
      if (e.type==='add'||e.type==='edit') {
        if (e.unit) w.units.add(e.unit);
        if (e.source) w.sources.add(e.source);
        if (e.type==='edit') { w.word=e.word; for(const f of fields) w[f]=e[f]||''; }
        else for(const f of fields) if (e[f] && !('；'+(w[f]||'')+'；').includes('；'+e[f]+'；'))
          w[f]=w[f]?w[f]+'；'+e[f]:e[f];
        const old=w.paper.get(e.paper)||0;
        if (e.marks>old) {
          w.marks+=e.marks-old; w.paper.set(e.paper,e.marks);w.familiar=false;w.familiarDay=null;
          const calendar=paperDates.get(e.id);
          w.pool='small';w.streak=0;w.anchor=calendar?.anchor||d;w.due=calendar?.due||d;w.paperDue=w.due;
        }
        continue;
      }
      if (e.type==='extra') {w.extra=d===today;continue;}
      const correct=e.rating==='A', first=!w.first.has(d);
      w.ends.set(d,e.rating);
      if (first) {
        // A deferred ordinary word starts its clock on the first real attempt.
        if (!w.log.length&&!w.marks) w.anchor=d;
        w.first.set(d,e.rating);
        if (!withDay.has(d)) withDay.set(d,[]);
        withDay.get(d).push(e);
        if (correct) {
          if (!w.streak) w.firstDay=d;
          w.streak++;
          if (w.streak>=3) w.score=Math.max(0,w.score-1);
        }
      }
      if (!correct) {
        w.familiar=false;w.familiarDay=null;
        w.streak=0; w.anchor=d;w.due=addDays(d,intervals[0]);
        if (e.rating==='D'&&!w.miss.has(d)) {w.miss.add(d);w.score++;}
      }
      w.pool=correct?'large':'small';
      // An early extra review, or a same-day successful retry, must not postpone the existing checkpoint.
      if(correct && d>=w.due) w.due=nextCheckpoint(w.anchor,d);
      w.extra=false;w.paperDue=null;
      w.times=d===today?w.times+1:0;
      w.retry=d===today&&!correct && w.times<=3;
      w.last=e;w.lastDay=d;w.lastIndex=history.length;
      history.push(e);w.log.push(e);
    }
    const words=[...byKey.values()];
    const firstToday=withDay.get(today)||[];
    let waiting=[];
    const queue=[],future=[],fresh=[],evening=[];
    for (const w of words) {
      if (w.familiar) {w.stable=false;w.hard=false;w.status='已标熟';continue;}
      w.stable=w.streak>=3 && addDays(w.firstDay,7)<=w.lastDay;
      const latestMiss=[...w.miss].at(-1);
      w.consecutive=!!latestMiss&&w.miss.has(addDays(latestMiss,-1))&&w.miss.has(addDays(latestMiss,-2));
      w.hard=(w.score>=3||w.consecutive) && !w.stable;
      w.status=w.stable?'稳定掌握':w.hard?'反复遗忘':w.pool==='large'?'暂时掌握':!w.log.length&&!w.marks?'未学习':'尚未掌握';
      if (w.retry) {
        retryDetails(w,history);
        if (w.evening) {w.priority=5;evening.push(w);}
        else if (w.gap>=w.spacing) {w.priority=0;queue.push(w);}
        else waiting.push(w);
      } else if (w.extra || (w.due<=today && (!w.times || w.paperDue===today))) {
        w.priority=w.extra?0:!(w.log.length||w.marks)?4:w.due<today?1:w.hard?2:3;
        (w.priority===4?fresh:queue).push(w);
      } else if (!w.times && w.pool==='large') future.push(w);
    }
    const compare=(a,b)=>a.priority-b.priority||
      (a.retry&&b.retry?a.last.at-b.last.at:0)||cmp(a.due,b.due)||b.score-a.score||
      (a.priority===4?0:mix(a.key)-mix(b.key))||cmp(a.key,b.key);
    queue.sort(compare); fresh.sort(compare);
    // Keep today's new-word allowance stable as each review moves from the queue to history.
    const newDone=words.filter(w=>w.times && day(w.log[0].at)===today && !w.marks).length;
    // An answered word still waiting for its second attempt only counts once.
    const dueLoad=queue.filter(w=>!w.times&&!w.extra).length+firstToday.length-newDone;
    const plan=workload(dueLoad,withDay.get(addDays(today,-1))||[]);
    const newCount=Math.max(0,plan.limit-newDone);
    plan.newDone=newDone;
    plan.newLeft=Math.min(newCount,fresh.length);
    plan.attempts=words.reduce((sum,w)=>sum+w.times,0);
    const deferred=fresh.slice(newCount);
    queue.push(...fresh.slice(0,newCount));
    function mix(k){let h=9;for(const ch of today+k)h=Math.imul(h^ch.charCodeAt(0),16777619);return h>>>0;}
    future.sort((a,b)=>mix(a.key)-mix(b.key)||cmp(a.key,b.key));
    // Final recalls are always available, but ordinary review comes first.
    evening.sort(compare);
    queue.push(...evening);
    // If nothing else remains, let the learner finish the short tail now.
    // Oldest first keeps other failed words between repeat attempts when possible.
    waiting.sort((a,b)=>a.last.at-b.last.at||cmp(a.key,b.key));
    if(!queue.length&&waiting.length){
      const released=waiting.shift(); released.priority=0; queue.push(released);
    }
    const wakeAt=undefined;
    const nextDay=retention(byKey,withDay,today);
    const stable=words.filter(w=>w.stable).length;
    const small=words.filter(w=>!w.familiar&&w.pool==='small').length;
    const familiar=words.filter(w=>w.familiar).length;
    const hard=words.filter(w=>w.hard).sort((a,b)=>Number(b.consecutive)-Number(a.consecutive)||b.score-a.score||cmp(a.key,b.key));
    const recall=fraction(firstToday.filter(e=>e.rating==='A').length,firstToday.length);
    const pendingKeys=new Set([...queue,...waiting].map(w=>w.key));
    const handledKeys=new Set([...firstToday.map(e=>e.key),...words.filter(w=>w.familiarDay===today).map(w=>w.key)]);
    const todayTotal=new Set([...pendingKeys,...handledKeys]).size;
    const progress={completed:todayTotal-pendingKeys.size,total:todayTotal,remaining:pendingKeys.size};
    return {today,words,byKey,queue,waiting,future,deferred,history,firstToday,withDay,plan,evening,wakeAt,nextDay,
      stable,small,large:words.length-small-familiar,familiar,familiarToday:words.filter(w=>w.familiarDay===today).length,familiarHistory,hard,recall,progress,total:words.length,pending:progress.remaining};
  }
  function summary(events,now=Date.now()){
    const s=build(events,now), units=new Map();
    let wrong=0, converted=0;
    for (const w of s.words) {
      for (const unit of w.units.size?w.units:['未分组']) {
        const u=units.get(unit)||{unit,total:0,stable:0,small:0,familiar:0};
        u.total++; if (w.familiar) u.familiar++; else {if (w.stable) u.stable++; if (w.pool==='small') u.small++;}
        units.set(unit,u);
      }
      const answers=[...w.first.values()];
      if (w.times && answers.length>1 && answers.at(-2)!=='A') {wrong++;if (answers.at(-1)==='A') converted++;}
    }
    const recent=Array.from({length:30},(_,i)=>{
      const date=addDays(s.today,i-29), first=s.withDay.get(date)||[];
      const fresh=first.filter(e=>s.byKey.get(e.key).log[0].id===e.id);
      const correct=first.filter(e=>e.rating==='A').length, newCorrect=fresh.filter(e=>e.rating==='A').length;
      return {date,...fraction(correct,first.length),retention:retention(s.byKey,s.withDay,date),forgotten:first.filter(e=>e.rating==='D').length,
        new_words:fraction(newCorrect,fresh.length),old_words:fraction(correct-newCorrect,first.length-fresh.length)};
    });
    return {format:'shici-summary-v1',test_only:false,schedule_version:scheduleVersion,updated_at:new Date(now).toISOString(),
      study_day:s.today,timezone:'Asia/Shanghai 05:00',event_count:events.length,
      total:s.total,studied:s.words.filter(w=>w.log.length).length,small:s.small,large:s.large,familiar:s.familiar,today_marked_familiar:s.familiarToday,
      stable:s.stable,stable_rate:fraction(s.stable,s.total).rate,temporary:s.large-s.stable,
      unlearned:s.words.filter(w=>!w.familiar&&!w.log.length&&!w.marks).length,stubborn_count:s.hard.length,
      added_today:s.words.filter(w=>w.added===s.today).length,today_reviewed:s.recall.n,
      first_recall_correct:s.recall.correct,first_recall_rate:s.recall.rate,
      forgotten_words:s.firstToday.filter(e=>e.rating==='D').map(e=>e.key),
      hesitant_words:s.firstToday.filter(e=>e.rating==='S').map(e=>e.key),
      next_day_retention:s.nextDay,evening_pending:s.evening.length,review_plan:s.plan,
      remaining:s.pending,today_completed:s.progress.completed,today_total:s.progress.total,deferred_new:s.deferred.length,conversion:fraction(converted,wrong),
      due_tomorrow:s.words.filter(w=>!w.familiar&&w.due===addDays(s.today,1)).length,
      stubborn:s.hard.map(w=>({word:w.word,days:w.miss.size,last:[...w.miss].at(-1),score:w.score})),
      units:[...units.values()],recent};
  }
  return {fields,scheduleVersion,day,addDays,nextRollover,parse,additions,action,familiarAction,merge,encode,decode,build,summary,keyOf};
});

