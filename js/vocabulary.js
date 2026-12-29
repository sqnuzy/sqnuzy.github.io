(function () {
  'use strict';
  var panel = document.querySelector('[data-vocabulary-review]');
  if (!panel) return;
  var core = window.VocabularyReviewCore;
  var gistSync = window.StudyGistSync;
  var KEY = 'sqnuzy-vocabulary-review-v1';
  var BOOK_KEY = 'sqnuzy-vocabulary-active-book-v1';
  var SYNC_KEY = 'kaoyan-study-timer-sync-v1';
  var GIST_FILE = 'vocabulary-review.json';
  var ALL_BOOK = 'all';
  var UNFAMILIAR_BOOK = 'unfamiliar';
  var defaultNames = { all: '全部单词', unfamiliar: '生词本' };
  var catalog = null;
  var stored = readStored();
  var progress = stored.progress || {};
  var dailyBatch = stored.daily_batch || null;
  var books = core.mergeBooks({}, stored.books);
  var bookId = readBookSelection();
  var queue = [];
  var bookQueues = new Map();
  var day = core.reviewDay();
  var selectionReady = !(config().token && config().gistId) || !!(dailyBatch && dailyBatch.day === day);
  var rolloverTimer;
  var loading = false;
  var syncing = false;
  var syncMessage = '';
  var lastLoadedAt = 0;
  function find(name) { return panel.querySelector('[data-vocabulary-' + name + ']'); }
  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function readStored() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; }
    catch (error) { return {}; }
  }
  function readBookSelection() {
    try {
      var id = localStorage.getItem(BOOK_KEY);
      return bookName(id) ? id : ALL_BOOK;
    } catch (error) { return ALL_BOOK; }
  }
  function bookName(id) {
    var book = books[id];
    return book && book.title ? book.title.name : Object.hasOwn(defaultNames, id) ? defaultNames[id] : '';
  }
  function inBook(word, id) {
    var record = books[id] && books[id].members[word.id];
    return record ? record.included : id === UNFAMILIAR_BOOK && word.default_unfamiliar === true;
  }
  function bookWords() {
    if (bookId === ALL_BOOK) return catalog.words;
    return catalog.words.filter(function (word) { return inBook(word, bookId); });
  }
  function bookBatch() {
    return bookId === ALL_BOOK ? dailyBatch : (books[bookId] && books[bookId].batch) || null;
  }
  function setBookBatch(batch) {
    if (bookId === ALL_BOOK) dailyBatch = batch;
    else {
      if (!books[bookId]) books[bookId] = { title: null, members: Object.create(null), batch: null };
      books[bookId].batch = batch;
    }
  }
  function payload(reviewProgress, batch, wordBooks) {
    var data = { version: 2, progress: reviewProgress, daily_batch: batch };
    if (Object.keys(wordBooks).length) data.books = wordBooks;
    return data;
  }
  function snapshot() { return JSON.stringify(payload(progress, dailyBatch, books)); }
  function mergeStored() {
    var local = readStored();
    progress = core.mergeProgress(local.progress, progress);
    dailyBatch = core.mergeDailyBatches(dailyBatch, local.daily_batch);
    books = core.mergeBooks(books, local.books);
  }
  function queueSync() {
    if (!config().token || !config().gistId) return;
    gistSync.schedule('vocabulary', function () { sync(false); });
  }
  function save() {
    mergeStored();
    if (catalog && selectionReady) {
      var now = Date.now();
      dailyBatch = core.selectDaily(catalog.words, progress, now, dailyBatch);
      if (bookId !== ALL_BOOK && bookBatch()) setBookBatch(core.selectDaily(bookWords(), progress, now, bookBatch()));
    }
    try { localStorage.setItem(KEY, snapshot()); return true; }
    catch (error) { find('feedback').textContent = '浏览器未能保存，请允许网站存储后重试。'; return false; }
  }
  function config() {
    try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); }
    catch (error) { return {}; }
  }
  function paintSync(message) {
    if (message !== undefined) syncMessage = message;
    var connected = !!(config().token && config().gistId);
    find('sync').hidden = !connected;
    find('sync').disabled = syncing;
    find('sync').textContent = syncing ? '同步中…' : '同步进度';
    find('connect').hidden = false;
    find('connect').textContent = connected ? '管理学习同步' : '连接已有的学习同步';
    find('sync-status').textContent = syncing ? '正在同步学习进度…' : syncMessage || (connected ? '已连接学习同步；有新进度时，最多每5分钟自动同步一次。' : '进度保存在此设备；连接学习同步后可跨设备继续。');
  }
  function syncFailure(message) {
    var error = new Error(message);
    error.syncMessage = message;
    return error;
  }
  async function syncRequest(url, options, action) {
    var response;
    try { response = await gistSync.request(url, options); }
    catch (error) {
      if (error.rateLimited || error.name === 'AbortError') throw error;
      throw syncFailure('此设备暂时连不上 GitHub，请检查网络或代理后重试。');
    }
    if (response.ok) return response;
    var status = response.status;
    if (status === 401) throw syncFailure('学习同步授权无效或已过期，请打开“管理学习同步”重新连接。');
    if (status === 403) throw syncFailure('学习同步授权缺少 Gist 读写权限，请打开“管理学习同步”检查授权。');
    if (status === 404) throw syncFailure('找不到已连接的云端数据，或当前授权无权访问，请打开“管理学习同步”检查连接。');
    throw syncFailure(action + '失败（HTTP ' + status + '），' + (status >= 500 ? 'GitHub 暂时无法处理，请稍后重试。' : '请检查学习同步设置。'));
  }
  function rate(word, rating) {
    checkDay();
    progress[word.id] = core.feedback(word, progress, rating, Date.now());
    var saved = save();
    var result = core.state(word, progress);
    queue = queue.filter(function (id) { return id !== word.id; });
    if (result.same_day_retest_pending) queue.push(word.id);
    render();
    if (saved) find('feedback').textContent = word.word + (result.same_day_retest_pending ? '：加入当日巩固，稍后再回忆一次；明天仍会复习。' : '：已记录，下次复习 ' + result.next_review_on + ' 05:00。');
    focusCurrent();
    queueSync();
  }
  function focusCurrent() {
    var nextCard = find('list').querySelector('.vocabulary-card');
    var next = nextCard ? nextCard.querySelector('.vocabulary-word-toggle') : find('empty');
    next.focus({ preventScroll: true });
    var scrollTarget = nextCard || next;
    var header = document.querySelector('.site-header');
    scrollTarget.style.scrollMarginTop = ((header ? header.offsetHeight : 0) + 16) + 'px';
    scrollTarget.scrollIntoView({ block: 'nearest' });
  }
  function handleShortcut(event) {
    var archive = panel.closest && panel.closest('details#cet4');
    if (archive && !archive.open) return;
    if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey || document.hidden) return;
    var target = event.target;
    if (target && (target.isContentEditable || (target.closest && target.closest('input, textarea, select, [role="textbox"], [data-vocabulary-library], [data-vocabulary-book-controls], [data-vocabulary-book-form]')))) return;
    var key = event.key.toLowerCase();
    var ratings = { a: 'remembered', s: 'hesitant', d: 'forgotten' };
    if (key !== 'w' && !ratings[key]) return;
    checkDay();
    if (!catalog || !selectionReady) return;
    var card = find('list').querySelector('.vocabulary-card');
    if (!card) return;
    if (key !== 'w' && card.querySelector('.vocabulary-answer').hidden) return;
    var button = card.querySelector(key === 'w' ? '.vocabulary-word-toggle' : '[data-rating="' + ratings[key] + '"]');
    if (button && !button.disabled) {
      event.preventDefault();
      button.click();
    }
  }
  function addExtra() {
    checkDay();
    if (!catalog || !selectionReady) return;
    mergeStored();
    var today = core.plan(bookWords(), progress, Date.now(), bookBatch());
    var added = today.extra_candidates.slice(0, core.dailyLimit);
    if (!added.length) return;
    added.forEach(function (word) { today.daily_batch.carry[word.id] = day; });
    setBookBatch(today.daily_batch);
    var saved = save();
    render();
    if (saved) find('feedback').textContent = '已增加复习 ' + added.length + ' 个单词，跳过今天已复习和已在清单中的单词。';
    focusCurrent();
    queueSync();
  }
  function paintBooks() {
    var selector = find('book');
    var ids = [ALL_BOOK, UNFAMILIAR_BOOK].concat(Object.keys(books).filter(function (id) {
      return id !== ALL_BOOK && id !== UNFAMILIAR_BOOK && bookName(id);
    }));
    selector.replaceChildren();
    ids.forEach(function (id) {
      var option = element('option', '', bookName(id));
      option.value = id;
      selector.appendChild(option);
    });
    selector.value = bookId;
    selector.disabled = !catalog;
    find('book-new').disabled = !catalog;
    find('book-rename').disabled = !catalog;
    find('browse-scope').hidden = bookId === ALL_BOOK;
    var browse = find('browse');
    var label = bookId === ALL_BOOK ? '全部单词' : '词书单词';
    browse.textContent = find('library').hidden ? label : '收起' + label;
  }
  function switchBook(id) {
    if (id === bookId || !bookName(id)) return;
    bookQueues.set(bookId, queue);
    bookId = id;
    queue = bookQueues.get(id) || [];
    find('search').value = '';
    find('browse-all').checked = false;
    find('book-form').hidden = true;
    find('feedback').textContent = '';
    try { localStorage.setItem(BOOK_KEY, bookId); }
    catch (error) { find('feedback').textContent = '浏览器未能保存所选词书。'; }
    render();
  }
  function editBook(create) {
    var form = find('book-form');
    var input = find('book-name');
    form.dataset.mode = create ? 'new' : 'rename';
    find('book-name-label').textContent = create ? '新词书名称' : '词书新名称';
    input.value = create ? '' : bookName(bookId);
    form.hidden = false;
    input.focus();
  }
  function saveBookName(event) {
    event.preventDefault();
    var form = find('book-form');
    var name = find('book-name').value.trim();
    if (!name || name.length > 40) {
      find('feedback').textContent = '请输入 1 至 40 字的词书名称。';
      return;
    }
    mergeStored();
    var create = form.dataset.mode === 'new';
    var id = create ? 'book-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) : bookId;
    var oldTitle = books[id] && books[id].title;
    var previous = books;
    books = core.mergeBooks(books, { [id]: { title: { name: name, updated_at: Math.max(Date.now(), oldTitle ? oldTitle.updated_at + 1 : 0) } } });
    if (!save()) { books = previous; return; }
    form.hidden = true;
    if (create) switchBook(id);
    else render(true);
    find('book').focus();
    find('feedback').textContent = (create ? '已新建词书“' : '词书已更名为“') + name + '”。';
    queueSync();
  }
  function membershipActions(parent, word, inLibrary) {
    var actions = element('div', 'vocabulary-membership-actions');
    var ids = [UNFAMILIAR_BOOK];
    if (bookId !== ALL_BOOK && bookId !== UNFAMILIAR_BOOK) ids.push(bookId);
    ids.forEach(function (id) {
      var include = !inBook(word, id);
      var name = bookName(id);
      var button = element('button', 'study-button vocabulary-membership', include ? '加入' + name : '从' + name + '移除');
      button.type = 'button';
      button.dataset.bookId = id;
      button.addEventListener('click', function () {
        mergeStored();
        var latest = books[id] && books[id].members[word.id];
        var previous = books;
        var membership = { included: include, updated_at: Math.max(Date.now(), latest ? latest.updated_at + 1 : 0) };
        books = core.mergeBooks(books, { [id]: { members: { [word.id]: membership } } });
        if (!save()) { books = previous; return; }
        render(true);
        find('feedback').textContent = word.word + (include ? ' 已加入“' : ' 已移出“') + bookName(id) + '”。';
        var list = find(inLibrary ? 'library-list' : 'list');
        var entry = Array.from(list.children).find(function (node) { return node.dataset.wordId === word.id; });
        var entryActions = entry && entry.querySelector('.vocabulary-membership-actions');
        var updated = entryActions && Array.from(entryActions.children).find(function (node) { return node.dataset.bookId === id; });
        if (updated) updated.focus({ preventScroll: true });
        else if (inLibrary) find('search').focus({ preventScroll: true });
        else focusCurrent();
        queueSync();
      });
      actions.appendChild(button);
    });
    parent.appendChild(actions);
  }
  function appendExamples(parent, word) {
    (word.examples || []).forEach(function (example) {
      var quote = element('blockquote', 'vocabulary-example');
      var sentence = element('p', '', example.original_sentence);
      sentence.lang = 'en';
      quote.appendChild(sentence);
      if (example.translation) quote.appendChild(element('p', 'vocabulary-translation', example.translation));
      parent.appendChild(quote);
    });
    var related = (word.related_words || []).map(function (id) {
      var match = catalog.words.find(function (item) { return item.id === id; });
      return match && match.word;
    }).filter(Boolean);
    if (related.length) parent.appendChild(element('p', 'vocabulary-related', '相近／易混词：' + related.join('、')));
  }
  function renderLibrary() {
    if (!catalog || find('library').hidden) return;
    var query = find('search').value.trim().toLowerCase();
    var all = bookId === ALL_BOOK || find('browse-all').checked;
    var source = all ? catalog.words : bookWords();
    var words = source.filter(function (word) {
      return [word.word, word.meaning, word.sense].join(' ').toLowerCase().indexOf(query) !== -1;
    }).sort(function (a, b) { return a.word.localeCompare(b.word); });
    find('library-title').textContent = bookName(all ? ALL_BOOK : bookId);
    find('library-count').textContent = '显示 ' + words.length + ' / ' + source.length + ' 个单词 · 点击展开释义和例句';
    find('library-empty').hidden = words.length > 0;
    find('library-empty').textContent = source.length ? '未找到匹配的单词。' : '这本词书还没有单词。';
    var list = find('library-list');
    var openIds = new Set(Array.from(list.children).filter(function (entry) { return entry.open; }).map(function (entry) { return entry.dataset.wordId; }));
    list.replaceChildren();
    words.forEach(function (item) {
      var word = core.state(item, progress);
      var entry = element('details', 'vocabulary-library-word');
      entry.dataset.wordId = word.id;
      entry.open = openIds.has(word.id);
      var summary = element('summary', 'vocabulary-library-name', word.word);
      summary.lang = 'en';
      entry.appendChild(summary);
      entry.appendChild(element('p', 'vocabulary-meaning', word.meaning || word.sense || '暂无释义'));
      entry.appendChild(element('p', 'vocabulary-meta', (word.last_reviewed_on ? '上次复习 ' + word.last_reviewed_on : word.first_learned_on ? '初学 ' + word.first_learned_on : '待学') + (word.next_review_on ? ' · 下次复习 ' + word.next_review_on : '')));
      membershipActions(entry, word, true);
      appendExamples(entry, word);
      list.appendChild(entry);
    });
  }
  function toggleLibrary() {
    var library = find('library');
    library.hidden = !library.hidden;
    find('browse').setAttribute('aria-expanded', String(!library.hidden));
    paintBooks();
    if (!library.hidden) {
      renderLibrary();
      find('search').focus({ preventScroll: true });
      library.scrollIntoView({ block: 'nearest' });
    }
  }
  function render(keepAnswer) {
    var list = find('list');
    var oldCard = keepAnswer && list.querySelector('.vocabulary-card');
    var openWord = oldCard && !oldCard.querySelector('.vocabulary-answer').hidden ? oldCard.dataset.wordId : null;
    find('day').textContent = day;
    find('day').dateTime = day;
    find('browse').disabled = !catalog;
    find('add-extra').disabled = true;
    mergeStored();
    paintBooks();
    if (!catalog) return;
    var words = bookWords();
    renderLibrary();
    if (!selectionReady) {
      list.replaceChildren();
      find('total').textContent = words.length;
      find('empty').hidden = false;
      find('empty').textContent = '正在同步学习进度，随后安排今日选词…';
      return;
    }
    var batch = bookBatch();
    var today = core.plan(words, progress, Date.now(), batch);
    if ((bookId === ALL_BOOK || words.length || batch) && JSON.stringify(batch) !== JSON.stringify(today.daily_batch)) {
      setBookBatch(today.daily_batch);
      save();
      if (!syncing) queueSync();
    }
    var due = today.due;
    find('add-extra').disabled = !today.extra_candidates.length;
    find('add-extra').title = today.extra_candidates.length ? '从剩余单词中增加复习 ' + Math.min(core.dailyLimit, today.extra_candidates.length) + ' 个，最久没复习的优先' : '今天的单词已复习或已在清单中，暂无可增加的单词';
    find('due').textContent = due.length;
    find('completed').textContent = today.completed;
    find('total').textContent = today.total;
    find('selected').textContent = today.rotation_total;
    var selectedIds = new Set(today.daily_batch.ids);
    find('extra').textContent = due.filter(function (word) { return !selectedIds.has(word.id); }).length;
    var dueIds = new Set(due.map(function (word) { return word.id; }));
    queue = queue.filter(function (id) { return dueIds.has(id); });
    var queued = new Set(queue);
    due.forEach(function (word) {
      if (!queued.has(word.id)) { queue.push(word.id); queued.add(word.id); }
    });
    var currentWord = due.find(function (word) { return word.id === queue[0]; });
    list.replaceChildren();
    if (currentWord) {
      var word = currentWord;
      var card = element('article', 'vocabulary-card');
      card.dataset.wordId = word.id;
      var heading = element('div', 'vocabulary-word');
      var title = element('h3');
      var toggle = element('button', 'vocabulary-word-toggle', word.word);
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', String(word.id === openWord));
      toggle.setAttribute('aria-controls', 'vocabulary-answer-' + word.id);
      toggle.setAttribute('aria-keyshortcuts', 'w');
      toggle.title = '按 W 展开或收起释义和例句';
      title.appendChild(toggle);
      heading.appendChild(title);
      heading.appendChild(element('span', 'vocabulary-badge', word.same_day_retest_pending ? '当日巩固' : !word.last_reviewed_on ? '首次复习' : word.next_review_on < day ? '逾期 · ' + word.next_review_on : word.next_review_on === day ? '今日到期' : today.daily_batch.carry[word.id] === day ? '追加复习' : '今日轮换'));
      card.appendChild(heading);
      card.appendChild(element('p', 'vocabulary-meta', word.last_reviewed_on ? '上次复习 ' + word.last_reviewed_on : '初学 ' + word.first_learned_on));
      membershipActions(card, word, false);
      var answer = element('div', 'vocabulary-answer');
      answer.id = 'vocabulary-answer-' + word.id;
      answer.hidden = word.id !== openWord;
      toggle.addEventListener('click', function () {
        answer.hidden = !answer.hidden;
        toggle.setAttribute('aria-expanded', String(!answer.hidden));
      });
      if (word.meaning || word.sense) answer.appendChild(element('p', 'vocabulary-meaning', word.meaning || word.sense));
      appendExamples(answer, word);
      var actions = element('div', 'vocabulary-ratings');
      [['remembered', '记得', 'a'], ['hesitant', '模糊', 's'], ['forgotten', '忘了', 'd']].forEach(function (choice) {
        var button = element('button', 'study-button' + (choice[0] === 'remembered' ? ' study-button-primary' : ''), choice[1] + ' (' + choice[2].toUpperCase() + ')');
        button.type = 'button';
        button.dataset.rating = choice[0];
        button.setAttribute('aria-keyshortcuts', choice[2]);
        button.addEventListener('click', function () { rate(word, choice[0]); });
        actions.appendChild(button);
      });
      answer.appendChild(actions);
      card.appendChild(answer);
      list.appendChild(card);
    }
    var empty = find('empty');
    empty.hidden = due.length > 0;
    empty.textContent = today.total === 0 ? (bookId === ALL_BOOK ? '词库还没有单词。把学过的单词和原句发给助手录入后，这里会自动安排复习。' : '这本词书还没有单词。打开“词书单词”，勾选“显示全部单词”即可添加。') :
      (today.completed ? '今天的选词和到期任务已复习完。' : '今天没有待复习单词。') + (today.extra_candidates.length ? '可点击“增加复习100个单词”继续。' : '') + (today.next ? '下次更新：' + today.next + ' 05:00。' : '');
  }
  async function refresh(force) {
    if (loading || (!force && Date.now() - lastLoadedAt < 60000)) return;
    loading = true;
    try {
      var response = await fetch(panel.dataset.source, { cache: 'no-store' });
      if (!response.ok) throw new Error('词库加载失败');
      var loaded = await response.json();
      if (!Array.isArray(loaded.words)) throw new Error('词库格式错误');
      find('load-status').textContent = '';
      catalog = loaded;
      lastLoadedAt = Date.now();
      render();
    } catch (error) {
      if (catalog) find('load-status').textContent = '暂时无法获取新词，当前清单仍可复习；联网后刷新页面可重试。';
      else find('empty').textContent = '暂时无法加载词库，请联网后刷新页面重试。';
    } finally {
      loading = false;
    }
  }
  async function sync(manual) {
    var cfg = config();
    if (!cfg.token || !cfg.gistId) {
      var waiting = !selectionReady;
      selectionReady = true;
      paintSync('');
      if (waiting) render();
      return;
    }
    if (syncing) { paintSync(); return; }
    if (!manual && !gistSync.automatic('vocabulary', function () { sync(false); })) {
      if (!selectionReady) { selectionReady = true; render(); }
      return;
    }
    if (manual) gistSync.started('vocabulary');
    syncing = true;
    paintSync('');
    var sent = '';
    var controller = new AbortController();
    var syncTimeout = setTimeout(function () { controller.abort(); }, 15000);
    try {
      var url = 'https://api.github.com/gists/' + encodeURIComponent(cfg.gistId);
      var headers = { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + cfg.token, 'X-GitHub-Api-Version': '2022-11-28' };
      var response = await syncRequest(url, { headers: headers, cache: 'no-store', signal: controller.signal }, '读取云端进度');
      var gist = await response.json();
      var file = gist.files && gist.files[GIST_FILE];
      var remote = {};
      var remoteBatch = null;
      var remoteBooks = {};
      if (file) {
        var content = file.content;
        if (file.truncated) {
          var rawUrl;
          try { rawUrl = new URL(file.raw_url); } catch (error) { throw syncFailure('云端完整进度的地址无效，请检查学习同步设置。'); }
          if (rawUrl.origin !== 'https://gist.githubusercontent.com') throw syncFailure('云端完整进度的地址无效，请检查学习同步设置。');
          var raw = await syncRequest(file.raw_url, { signal: controller.signal }, '读取完整进度');
          content = await raw.text();
        }
        var parsed = JSON.parse(content);
        remote = parsed && parsed.progress;
        if (!remote || typeof remote !== 'object' || Array.isArray(remote)) throw syncFailure('云端复习进度格式异常，请在“管理学习同步”中检查云端文件。');
        remoteBatch = parsed.daily_batch || null;
        remoteBooks = core.mergeBooks({}, parsed.books);
      }
      var before = snapshot();
      var wasReady = selectionReady;
      progress = core.mergeProgress(remote, progress);
      dailyBatch = core.mergeDailyBatches(dailyBatch, remoteBatch);
      books = core.mergeBooks(books, remoteBooks);
      selectionReady = true;
      save();
      if (!wasReady || snapshot() !== before) render(true);
      sent = snapshot();
      if (!file || JSON.stringify(payload(remote, remoteBatch, remoteBooks)) !== sent) {
        var files = {};
        files[GIST_FILE] = { content: sent };
        await syncRequest(url, { method: 'PATCH', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify({ files: files }), signal: controller.signal }, '保存云端进度');
      }
      gistSync.succeeded();
      paintSync(manual ? '复习进度已同步。' : '');
    } catch (error) {
      var message = error.syncMessage || (error.name === 'AbortError' ? '连接 GitHub 超时，请检查网络后重试。' : error.name === 'SyntaxError' ? '云端复习进度格式异常，请在“管理学习同步”中检查云端文件。' : '同步未完成，请稍后重试。');
      paintSync('云同步失败：' + message + ' 进度仍保存在此设备。');
    } finally {
      clearTimeout(syncTimeout);
      syncing = false;
      if (!selectionReady) { selectionReady = true; render(); }
      paintSync();
      // 同步期间刚提交的反馈要再推送，不能被旧快照覆盖。
      if (sent && sent !== snapshot()) queueSync();
    }
  }
  function checkDay() {
    var current = core.reviewDay();
    if (current !== day) {
      day = current;
      queue = [];
      bookQueues.clear();
      selectionReady = !(config().token && config().gistId) || !!(dailyBatch && dailyBatch.day === day);
      find('feedback').textContent = '';
      render();
      refresh(true);
      if (!selectionReady) sync(false);
    }
    clearTimeout(rolloverTimer);
    rolloverTimer = setTimeout(checkDay, Math.max(1, core.nextRollover() - Date.now()));
  }
  function resume() {
    if (document.hidden) return;
    checkDay();
    refresh(false);
    queueSync();
  }
  find('add-extra').addEventListener('click', addExtra);
  find('book').addEventListener('change', function () { switchBook(find('book').value); });
  find('book-new').addEventListener('click', function () { editBook(true); });
  find('book-rename').addEventListener('click', function () { editBook(false); });
  find('book-form').addEventListener('submit', saveBookName);
  find('book-cancel').addEventListener('click', function () {
    var form = find('book-form');
    form.hidden = true;
    find(form.dataset.mode === 'new' ? 'book-new' : 'book-rename').focus();
  });
  find('browse').addEventListener('click', toggleLibrary);
  find('browse-all').addEventListener('change', renderLibrary);
  find('search').addEventListener('input', renderLibrary);
  find('sync').addEventListener('click', function () { sync(true); });
  gistSync.onRetry(function () { sync(false); });
  document.addEventListener('keydown', handleShortcut);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);
  window.addEventListener('focus', resume);
  window.addEventListener('online', resume);
  window.addEventListener('storage', function (event) {
    if (event.key === KEY || event.key === null) render(true);
    if (event.key === SYNC_KEY || event.key === null) { paintSync(); sync(false); }
  });
  paintSync();
  render();
  checkDay();
  refresh(true);
  sync(false);
}());
