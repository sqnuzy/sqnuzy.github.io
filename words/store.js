/* Device store: IDB transaction commits before acknowledging a local operation. */
(function(root) {
  'use strict';
  const C=root.WordCore;
  let opening;
  function db() {
    if (!opening) opening=new Promise((resolve,reject)=>{
      const req=indexedDB.open('sqnuzy-english-exam-v1',1);
      req.onupgradeneeded=()=>{
        req.result.createObjectStore('events',{keyPath:'id'});
        req.result.createObjectStore('settings');
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    return opening;
  }
  async function transaction(names,mode,run) {
    const handle=await db();
    return new Promise((resolve,reject)=>{
      const tx=handle.transaction(names,mode);
      let result,reason;
      tx.onabort=()=>reject(reason||tx.error||Error('本地保存未完成'));
      tx.oncomplete=()=>resolve(result);
      run(tx, value=>{result=value;},error=>{reason=error;tx.abort();});
    });
  }
  const setting=(name,value)=>transaction(['settings'],value===undefined?'readonly':'readwrite',(tx,finish)=>{
    const store=tx.objectStore('settings');
    if (value===undefined) {
      const req=store.get(name);req.onsuccess=()=>finish(req.result);
    } else if(value===null) store.delete(name);
    else store.put(value,name);
  });
  // Never overwrite another tab's writes or writes made while a request was in flight.
  function change(incoming=[], synced=null, guard=null) {
    const write=!!(incoming.length||synced);
    return transaction(['events','settings'],write?'readwrite':'readonly',(tx,finish,fail)=>{
      const store=tx.objectStore('events'),prefs=tx.objectStore('settings'),all=store.getAll(),stat=prefs.get('sync');
      stat.onsuccess=()=>{
        try {
          const old=all.result, rows=C.merge(old,incoming);
          if (guard && !guard(C.build(C.merge(old)))) throw Error('进度已在其他窗口更新，请核对后重试');
          const prior=stat.result||{count:0};
          const info=synced?{at:Date.now(),head:synced.head,count:synced.rows.length}:prior;
          if (write) {
            C.build(rows);
            const known=new Set(old.map(e=>e.id));
            for(const row of rows) if (!known.has(row.id)) store.add(row);
            if (synced) prefs.put(info,'sync');
          }
          finish({rows,info,pending:rows.length>info.count});
        } catch(err) {fail(err);}
      };
    });
  }
  // Only store an optional passphrase-protected credential, never its unlock key.
  async function vault(pass, token) {
    if (pass.length<10) throw Error('请输入至少 10 位的设备解锁口令');
    const enc=new TextEncoder(), subtle=crypto.subtle;
    const box=token?{salt:crypto.getRandomValues(new Uint8Array(16)),iv:crypto.getRandomValues(new Uint8Array(12))}:await setting('vault');
    if (!box) throw Error('此设备尚未保存凭据');
    const material=await subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
    const key=await subtle.deriveKey({name:'PBKDF2',salt:box.salt,iterations:600000,hash:'SHA-256'},
      material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const options={name:'AES-GCM',iv:box.iv,additionalData:enc.encode(root.WordSync.repo)};
    if (token) {
      box.data=await subtle.encrypt(options,key,enc.encode(token));
      return setting('vault',box);
    }
    try {return new TextDecoder().decode(await subtle.decrypt(options,key,box.data));}
    catch {throw Error('解锁口令不正确，或本机凭据已损坏');}
  }
  root.WordStore={setting,change,vault};
})(globalThis);

