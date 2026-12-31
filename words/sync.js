/* Shared by the static site and the local importer. No credentials in files or URLs. */
(function (root, factory) {
  if (typeof module === 'object') module.exports = factory(require('./core.js'));
  else root.WordSync = factory(root.WordCore);
})(globalThis, function (core) {
  'use strict';
  const repo = 'sqnuzy/english-study-data';
  const origin = 'https://api.github.com/repos/' + repo;
  const eventsPath = /^data\/events\/\d{4}-\d{2}\.json$/;
  const testSha = '52de1e56680845b5475b482a02eed604575a001a';
  const hash = s => {
    if (!/^[0-9a-f]{40}$/.test(s)) throw Error('GitHub 返回了无效的版本号，已停止同步');
    return s;
  };
  function transport(token, send = fetch) {
    if (!token || /\s/.test(token)) throw Error('请填写有效的访问令牌');
    return async function request(path, method = 'GET', body) {
      let res;
      try {
        res = await send(origin + path, {
          method, headers: {
            Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token,
            ...(body ? {'Content-Type':'application/json'} : {})
          },
          body: body ? JSON.stringify(body) : undefined, referrerPolicy:'no-referrer',
          cache:'no-store', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(25000)
        });
      } catch {
        throw Object.assign(Error('暂时连不上 GitHub，联网后会重试'), {retry:true});
      }
      if (res.ok) return res.json();
      const status = res.status;
      const limited = status === 429 || (status === 403 &&
        (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')));
      const wait = limited ? Math.max(60000, Number(res.headers.get('retry-after') || 0)*1000,
        Number(res.headers.get('x-ratelimit-reset') || 0)*1000-Date.now()+1500) : 0;
      const reason = limited ? 'GitHub 暂时限流，稍后会自动重试' : ({
        401:'令牌无效或已过期，请重新连接', 403:'请检查该仓库的 Contents 读写权限',
        404:'未找到私有仓库或文件，请检查仓库授权', 409:'云端有新版本，请重试',
        422:'GitHub 拒绝提交，请检查分支规则或文件大小'
      })[status] || 'GitHub 返回错误 ' + status;
      throw Object.assign(Error(reason), {status,retry:limited || status >= 500 || status===409,wait});
    };
  }
  // Read at a single immutable revision. Never merge against multiple drifting HEADs.
  async function read(request, cache = new Map()) {
    const meta = await request('');
    if (String(meta.id) !== '1516356197' || meta.full_name !== repo || meta.private !== true ||
        meta.archived || meta.default_branch !== 'main') throw Error('仓库身份、私有状态或主分支不匹配，已停止同步');
    const ref = await request('/git/ref/heads/main');
    const head = hash(ref.object.sha);
    const commit = await request('/git/commits/' + head);
    const base = hash(commit.tree.sha);
    const tree = await request('/git/trees/' + base + '?recursive=1');
    if (tree.truncated || tree.sha !== base || !Array.isArray(tree.tree)) throw Error('仓库目录不完整，已停止同步');
    const files = new Map(tree.tree.map(x => [x.path,x]));
    async function get(entry) {
      if (entry.type !== 'blob' || entry.mode !== '100644') throw Error('数据路径异常，已停止同步');
      const sha = hash(entry.sha);
      if (cache.has(sha)) return cache.get(sha);
      const blob = await request('/git/blobs/' + sha);
      if (blob.sha !== sha || blob.encoding !== 'base64' || !blob.content) throw Error('无法读取完整数据');
      const bytes = Uint8Array.from(atob(blob.content), c => c.charCodeAt(0));
      const value = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      cache.set(sha, value);
      return value;
    }
    const events = [];
    for (const [path,file] of files) {
      if (!path.startsWith('data/events/')) continue;
      if (!eventsPath.test(path)) throw Error('云端有无法识别的事件文件，请先检查版本');
      const rows = core.decode(await get(file));
      for (const e of rows) {
        if (path !== eventPath(e)) throw Error('云端记录的月份不匹配');
        events.push(e);
      }
    }
    const file = files.get('summary.json');
    const example = file?.sha === testSha;
    const summary = file && !example ? await get(file) : null;
    if (file && !example && (summary?.format !== 'shici-summary-v1' || summary.test_only !== false))
      throw Error('已有未知格式的 summary.json，已停止写入');
    if (!file) throw Error('云端缺少 summary.json，已停止同步，请先检查仓库历史');
    if (example && events.length) throw Error('测试摘要与正式记录混用，已停止同步');
    if (summary && (summary.event_count !== events.length||core.merge(events).length!==events.length))
      throw Error('云端摘要与记录数不一致，已停止同步');
    // Codex can drop an immutable batch without receiving a browser credential.
    const receipts = {...(summary?.included_imports || {})};
    const pending = [];
    for (const [path,entry] of files) {
      if (!path.startsWith('data/inbox/')) continue;
      if (!/^data\/inbox\/[a-f0-9]{32}\.json$/.test(path)) throw Error('遇到未知导入批次，已停止同步');
      if (receipts[path]===entry.sha) continue;
      if (receipts[path]) throw Error('历史导入批次被修改，请恢复原文件并使用新批次');
      const batch = core.decode(await get(entry));
      if (!batch.length || batch.some(e=>e.type!=='add')) throw Error('待导入文件只能包含新增词条');
      for (const row of batch) pending.push(row);
      receipts[path]=entry.sha;
    }
    return {files,head,base,events:core.merge(events),example,summary,pending,receipts};
  }
  function eventPath(e) {return 'data/events/' + core.day(e.at).slice(0,7) + '.json';}
  function filesFor(remote, rows, now) {
    const previous = new Set(remote.events.map(r=>r.id));
    const months = new Set(rows.filter(r=>!previous.has(r.id)).map(eventPath));
    const tree = [];
    const add = (path, obj) => tree.push({path,mode:'100644',type:'blob',
      content: JSON.stringify(obj,null,path==='summary.json'?2:0)+'\n'});
    for (const path of months) add(path,core.encode(rows.filter(e=>eventPath(e)===path)));
    if (!months.size && !remote.pending?.length && remote.summary && remote.summary.study_day === core.day(now) && remote.summary.schedule_version===core.scheduleVersion) return [];
    if (remote.example) {
      const path = 'fixtures/initial-read-test.json';
      if (remote.files.has(path) && remote.files.get(path).sha!==testSha) throw Error('原测试文件的备份路径已被占用');
      tree.push({path,mode:'100644',type:'blob',sha:testSha});
    }
    add('summary.json',{...core.summary(rows,now),included_imports:remote.receipts||{}});
    return tree;
  }
  async function sync(request, local, options={}) {
    const cache = options.cache || new Map();
    // A concurrent commit is never overwritten. Replay the same local IDs against its new tree.
    for (let attempt=0; attempt<4; ++attempt) {
      const remote = await read(request,cache);
      const rows = core.merge(remote.events,remote.pending,local);
      const tree = filesFor(remote,rows,options.now ?? Date.now());
      if (!tree.length) return {rows,head:remote.head,written:false};
      const next = await request('/git/trees','POST',{base_tree:remote.base,tree});
      const commit = await request('/git/commits','POST',{
        message:'Sync English review log and summary',tree:hash(next.sha),parents:[remote.head]
      });
      const sha = hash(commit.sha);
      try {
        const updated = await request('/git/refs/heads/main','PATCH',{sha,force:false});
        if (updated.object?.sha!==sha) throw Object.assign(Error('未能确认提交，稍后将重新核对'),{retry:true});
        return {rows,head:sha,written:true};
      } catch (err) {
        if (![409,422].includes(err.status) || attempt===3) throw err;
        const current = await request('/git/ref/heads/main');
        if (current.object.sha===remote.head) throw err;
      }
    }
  }
  return {repo,transport,read,sync,filesFor};
});

