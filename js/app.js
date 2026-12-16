/* =========================================================
   app.js — 主逻辑：路由 / 衣橱 / 推荐 / 日历 / 设置
   ========================================================= */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const todayKey = () => new Date().toISOString().slice(0, 10);
  const catName = id => (DB.CATEGORIES.find(c => c.id === id) || { name: '其他' }).name;
  const catIcon = id => (DB.CATEGORIES.find(c => c.id === id) || { icon: '👕' }).icon;

  let state = {
    page: 'today', filterCat: 'all', sort: 'new', onlyFav: false,
    weather: null, curOutfit: null, editing: null, calY: 0, calM: 0,
    tmpImg: null, tmpAnalysis: null, seed: 0, pendingFiles: []
  };

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), ms || 1800);
  }

  /* ================= 路由 ================= */
  function go(page) {
    state.page = page;
    $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.page === page));
    $('#fabAdd').style.display = page === 'closet' || page === 'today' ? 'flex' : 'none';
    if (page === 'closet') renderCloset();
    if (page === 'calendar') renderCalendar();
    if (page === 'me') renderMe();
    if (page === 'today' && !state.curOutfit) renderRecommend();
  }

  /* ================= 顶部/天气 ================= */
  function renderTop() {
    const h = new Date().getHours();
    const g = h < 6 ? '夜深了' : h < 11 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : h < 23 ? '晚上好' : '夜深了';
    $('#greeting').textContent = g;
    const d = new Date();
    const wk = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    $('#dateStr').textContent = `${d.getMonth() + 1}月${d.getDate()}日 星期${wk}`;
  }

  function renderWeatherBar() {
    const w = state.weather;
    if (!w) return;
    $('#weatherIcon').textContent = w.icon;
    $('#wbIcon').textContent = w.icon;
    $('#wbTemp').textContent = (w.temp == null ? '--' : w.temp) + '°';
    $('#wbDesc').textContent = `${w.text} · ${w.lo}~${w.hi}°`
      + (w.gust ? ` · 风${w.gust}km/h` : '') + (w.fromCache ? ' · 离线数据' : '');
    let tip = Engine.tipOf(w.temp);
    if (w.rain > 60) tip += '｜带把伞';
    else if (w.gust > 30) tip += '｜风大，防风外套';
    $('#wbTip').textContent = tip;
  }

  async function loadWeather(force) {
    const p = DB.profile();
    const cache = DB.weather();
    if (cache && !force && Date.now() - cache.ts < 3600000) state.weather = cache;
    else {
      try { state.weather = await Weather.get(p.city); DB.saveWeather(state.weather); }
      catch (e) { state.weather = cache || Weather.fallback(p.city); }
    }
    renderWeatherBar();
  }

  /* ================= 今日推荐 ================= */
  const recentRecords = () => {
    const t = Date.now();
    return DB.history().filter(r => t - (r.ts || 0) < 7 * 86400000);
  };

  function renderRecommend() {
    const items = DB.all();
    const card = $('#recommendCard');
    if (items.length < 2) {
      card.innerHTML = `<div class="empty-state">
        <div class="empty-icon">👗</div><p>衣橱还是空的</p>
        <span>先添加几件衣服吧，至少 2 件才能搭配</span>
        <button class="btn-primary" onclick="App.go('closet')">去添加衣服</button></div>`;
      $('#todayExtra').classList.add('hidden');
      return;
    }
    const p = DB.profile();
    const ctx = { weather: state.weather, occasion: p.occasion, now: Date.now(),
                  dateStr: todayKey(), recent: recentRecords(), seed: state.seed };
    const res = Engine.recommend(items, ctx);
    if (!res.list.length) { card.innerHTML = '<div class="empty-state"><p>暂无可搭配组合</p></div>'; return; }

    const rec = res.list[0];
    state.curOutfit = rec;
    card.innerHTML = heroHTML(rec);
    bindHero(rec);

    $('#reasonBox').innerHTML = Engine.reasonText(rec, ctx);
    // 备选
    const alt = res.list.slice(1, 4);
    $('#altList').innerHTML = alt.map((a, i) => `
      <div class="alt-item">
        <div class="alt-thumbs">${a.items.slice(0, 4).map(it =>
          it.img ? `<img src="${it.img}" alt="">` : `<img src="" style="display:flex;align-items:center;justify-content:center" alt="">`
        ).join('')}</div>
        <div class="alt-info">
          <div class="t">${a.items.map(i => i.name).join(' + ')}</div>
          <div class="d">评分 ${a.score.total} · ${a.score.mainStyle || '基础'}风</div>
        </div>
        <button class="alt-use" data-alt="${i}">换上</button>
      </div>`).join('');
    $$('#altList .alt-use').forEach(b => b.onclick = () => {
      const a = alt[+b.dataset.alt];
      state.curOutfit = a;
      card.innerHTML = heroHTML(a); bindHero(a);
      $('#reasonBox').innerHTML = Engine.reasonText(a, ctx);
      toast('已切换方案');
      $('#recommendCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    $('#todayExtra').classList.remove('hidden');
  }

  function heroHTML(rec) {
    const its = rec.items;
    const main = its.filter(i => ['outer', 'dress', 'top', 'sport'].indexOf(i.category) >= 0).slice(0, 1);
    const rest = its.filter(i => !main.includes(i));
    const cells = [];
    if (main[0]) cells.push(cellHTML(main[0], 'wide'));
    rest.slice(0, 4).forEach(i => cells.push(cellHTML(i, '')));
    const d = rec.score.detail;
    return `<div class="outfit-hero fade-in">
      <div class="hero-items">${cells.join('')}</div>
    </div>
    <div class="outfit-meta">
      <div class="om-name">${its.map(i => i.name).join(' + ')}</div>
      <div class="om-score">
        <span>匹配度</span><span class="score-bar"><i style="width:${rec.score.total}%"></i></span>
        <span>${rec.score.total}分</span>
      </div>
      <div class="om-tags">
        <span>🎯 ${d.color}色彩</span><span>✨ ${d.style}风格</span>
        <span>🌡 ${d.temp}温度</span><span>🆕 ${d.fresh}新鲜</span>
        <span>👕 ${its.length}件</span>
      </div>
      <button class="btn-primary sm om-wear">✅ 今天这样穿</button>
    </div>`;
  }
  const cellHTML = (i, cls) => `<div class="hi ${cls}" data-id="${i.id}">
      ${i.img ? `<img src="${i.img}" alt="${i.name}">` : '<span class="ph">' + catIcon(i.category) + '</span>'}
      <span class="tag">${catName(i.category)}</span></div>`;

  function bindHero(rec) {
    $$('#recommendCard .hi').forEach(el => {
      el.onclick = () => showDetail(rec.items.find(i => i.id === el.dataset.id));
    });
  }

  function reroll() {
    state.seed = (state.seed || 0) + 1 + Math.floor(Math.random() * 3);
    renderRecommend();
    toast('已换一套 ✨');
  }

  /* 标记今日已穿 */
  function wearToday() {
    if (!state.curOutfit) return;
    const ids = state.curOutfit.items.map(i => i.id);
    DB.markWorn(ids);
    DB.saveHistory({ date: todayKey(), ts: Date.now(), items: ids,
                     score: state.curOutfit.score.total });
    toast('已记入穿搭日历 👍');
    renderRecommend();
  }

  /* ================= 衣橱 ================= */
  function renderCloset() {
    const list = DB.all();
    $('#closetCount').textContent = list.length + ' 件';
    // 分类 chips
    const cnt = {}; list.forEach(i => cnt[i.category] = (cnt[i.category] || 0) + 1);
    const chips = [{ id: 'all', name: '全部', n: list.length }]
      .concat(DB.CATEGORIES.filter(c => cnt[c.id]).map(c => ({ id: c.id, name: c.icon + c.name, n: cnt[c.id] })));
    $('#categoryChips').innerHTML = chips.map(c =>
      `<button class="chip ${state.filterCat === c.id ? 'on' : ''}" data-cat="${c.id}">${c.name} ${c.n}</button>`).join('');
    $$('#categoryChips .chip').forEach(b => b.onclick = () => { state.filterCat = b.dataset.cat; renderCloset(); });

    let arr = state.filterCat === 'all' ? list.slice() : list.filter(i => i.category === state.filterCat);
    if (state.onlyFav) arr = arr.filter(i => i.fav);
    const s = state.sort;
    arr.sort((a, b) => s === 'new' ? b.created - a.created
      : s === 'wear' ? (a.wear || 0) - (b.wear || 0) || b.created - a.created
      : (b.fav || 0) - (a.fav || 0) || b.created - a.created);

    const grid = $('#closetGrid');
    if (!arr.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:span 2">
        <div class="empty-icon">${list.length ? '🔍' : '👚'}</div>
        <p>${list.length ? '没有符合条件的衣物' : '衣橱空空如也'}</p>
        <span>${list.length ? '换个筛选条件试试' : '点右下角 + 拍下第一件衣服'}</span></div>`;
      return;
    }
    grid.innerHTML = arr.map(i => `
      <div class="cloth-card" data-id="${i.id}">
        ${i.img ? `<img class="cloth-img" src="${i.img}" alt="${i.name}" loading="lazy">`
                : `<div class="cloth-img" style="display:flex;align-items:center;justify-content:center;font-size:38px;opacity:.35">${catIcon(i.category)}</div>`}
        <button class="fav-btn" data-fav="${i.id}">${i.fav ? '❤️' : '🤍'}</button>
        ${(i.wear || 0) > 0 ? `<span class="wear-badge">穿过${i.wear}次</span>` : '<span class="wear-badge">新</span>'}
        <div class="cloth-info">
          <div class="cloth-name">${i.name}</div>
          <div class="cloth-sub"><span>${colorOf(i.color).name}·${['', '薄', '中', '厚'][i.thick || 2]}</span><span>${catName(i.category)}</span></div>
        </div>
      </div>`).join('')
      + `<div class="cloth-card add-card" id="addCard"><div class="add-plus">+</div><div class="add-txt">添加衣服</div></div>`;

    $$('.cloth-card[data-id]').forEach(c => {
      c.onclick = e => {
        if (e.target.dataset.fav) return;
        showDetail(DB.get(c.dataset.id));
      };
    });
    $$('.fav-btn').forEach(b => b.onclick = e => {
      e.stopPropagation(); DB.toggleFav(b.dataset.fav); renderCloset();
    });
    $('#addCard').onclick = pickImage;
  }
  const colorOf = id => DB.COLORS.find(c => c.id === id) || DB.COLORS[2];

  function showDetail(item) {
    if (!item) return;
    $('#detailImg').src = item.img || '';
    $('#detailImg').style.display = item.img ? 'block' : 'none';
    const a = item.ai || {};
    $('#detailInfo').innerHTML = `
      <div><b>${item.name}</b> ${item.fav ? '❤️' : ''}</div>
      <div>类别：${catIcon(item.category)} ${catName(item.category)}</div>
      <div>颜色：${colorOf(item.color).name}${a.warm != null ? (a.warm ? '（暖调）' : '（冷调）') : ''}</div>
      <div>厚度：${['', '薄', '适中', '厚'][item.thick || 2]}</div>
      <div>风格：${(item.styles || []).length ? item.styles.join('、') : '未标注'}</div>
      <div>场合：${(item.occasions || []).length ? item.occasions.join('、') : '未标注'}</div>
      ${item.note ? `<div>备注：${item.note}</div>` : ''}
      <div>穿着：<b>${item.wear || 0}</b> 次${item.lastWear ? '，上次 ' + new Date(item.lastWear).toLocaleDateString('zh-CN') : ''}</div>
      ${a.texture ? `<div>纹理：${{ plain: '纯色平整', medium: '中等纹理', complex: '复杂纹理' }[a.texture]}${a.pattern === 'printed' ? ' / 印花图案' : ''}</div>` : ''}
      <div style="margin-top:10px;display:flex;gap:6px">
        <button class="btn-primary sm" id="dEdit">编辑</button>
        <button class="btn-ghost sm" id="dWear">记一次穿着</button>
      </div>`;
    $('#modalDetail').classList.remove('hidden');
    $('#dEdit').onclick = () => { $('#modalDetail').classList.add('hidden'); openModal(item); };
    $('#dWear').onclick = () => {
      DB.markWorn([item.id]);
      $('#modalDetail').classList.add('hidden');
      toast('已记录穿着');
      refreshCurrent();
    };
  }

  /* ================= 添加/编辑衣物 ================= */
  function pickImage() {
    const inp = $('#fileInput');
    inp.value = '';
    inp.removeAttribute('capture');
    inp.click();
  }
  function takePhoto() {
    const inp = $('#fileInput');
    inp.value = '';
    inp.setAttribute('capture', 'environment');
    inp.click();
  }

  async function handleFiles(files) {
    if (!files || !files.length) return;
    const arr = Array.from(files).slice(0, 9);
    if (arr.length > 1) {
      // 批量添加：自动识别后直接入库
      toast(`正在处理 ${arr.length} 张图片…`, 2600);
      let ok = 0;
      for (const f of arr) {
        try {
          const dataURL = await DB.compressImage(f);
          const item = await DB.addItemFromImage(dataURL, f.name);
          DB.upsert(item); ok++;
        } catch (e) {}
      }
      toast(`已添加 ${ok} 件衣物${ok ? '，可在衣橱中完善信息' : '，处理失败'}`);
      renderCloset();
      return;
    }
    try {
      const f = arr[0];
      const dataURL = await DB.compressImage(f);
      state.tmpImg = dataURL;
      state.tmpAnalysis = await DB.Analyzer.analyze(dataURL);
      openModal(null);
    } catch (e) {
      toast('图片读取失败，请重试');
    }
  }

  function buildFormOptions() {
    $('#fCategory').innerHTML = DB.CATEGORIES.map(c => `<option value="${c.id}">${c.icon} ${c.name}</option>`).join('');
    $('#colorPicker').innerHTML = DB.COLORS.map(c =>
      `<span class="color-dot" data-color="${c.id}" style="background:${c.hex}" title="${c.name}"></span>`).join('');
    $('#styleTags').innerHTML = DB.STYLES.map(s => `<span class="chip-m" data-style="${s}">${s}</span>`).join('');
    $('#occTags').innerHTML = DB.OCCASIONS.map(s => `<span class="chip-m" data-occ="${s}">${s}</span>`).join('');
  }

  function openModal(item) {
    const isNew = !item;
    state.editing = item ? JSON.parse(JSON.stringify(item)) : {
      id: 'new_' + Date.now(), name: '', category: 'top', color: 'gray', thick: 2,
      styles: [], occasions: [], note: '', img: state.tmpImg, fav: 0, wear: 0,
      created: Date.now(), ai: state.tmpAnalysis || null
    };
    const e = state.editing;
    $('#modalTitle').textContent = isNew ? '添加衣物' : '编辑衣物';
    $('#itemPreview').src = e.img || '';
    $('#itemPreview').style.display = e.img ? 'block' : 'none';
    $('#btnDelItem').style.display = isNew ? 'none' : 'block';
    $('#fName').value = e.name || '';
    $('#fCategory').value = e.category;
    $('#fNote').value = e.note || '';
    // 颜色
    $$('.color-dot').forEach(d => d.classList.toggle('on', d.dataset.color === e.color));
    // 厚度
    $$('#segThick button').forEach(b => b.classList.toggle('on', +b.dataset.v === (e.thick || 2)));
    // 多选标签
    $$('.chip-m[data-style]').forEach(c => c.classList.toggle('on', (e.styles || []).indexOf(c.dataset.style) >= 0));
    $$('.chip-m[data-occ]').forEach(c => c.classList.toggle('on', (e.occasions || []).indexOf(c.dataset.occ) >= 0));
    // AI 提示
    const tip = $('#aiTip');
    if (isNew && e.ai) {
      tip.classList.remove('hidden');
      const a = e.ai;
      tip.innerHTML = `🤖 已识别：<b>${colorOf(a.color).name}</b>色 · ${a.warm ? '暖调' : '冷调'} · `
        + `${a.pattern === 'printed' ? '印花图案' : { plain: '纯色', medium: '纹理', complex: '丰富纹理' }[a.texture]}\n`
        + `推断类别：${catName(e.category)}（如不准可手动修改）`;
      tip.classList.add('ok');
    } else if (isNew && !e.img) {
      tip.textContent = '📷 先拍一张或选择衣服照片，会自动识别颜色和类型';
      tip.classList.remove('ok');
    } else {
      tip.classList.add('hidden');
    }
    $('#modalItem').classList.remove('hidden');
  }

  function saveItem() {
    const e = state.editing;
    if (!e) return;
    e.name = $('#fName').value.trim() || Analyzer_fallbackName(e);
    e.category = $('#fCategory').value;
    e.note = $('#fNote').value.trim();
    e.styles = $$('.chip-m[data-style].on').map(c => c.dataset.style);
    e.occasions = $$('.chip-m[data-occ].on').map(c => c.dataset.occ);
    if (!e.img) { toast('请先添加衣服照片'); return; }
    const isNew = !DB.get(e.id);
    DB.upsert(e);
    closeModal();
    toast(isNew ? '已加入衣橱 👚' : '已保存修改');
    state.seed = 0;
    refreshCurrent();
  }
  const Analyzer_fallbackName = e => {
    const a = e.ai || {};
    return `${colorOf(e.color).name}色${catName(e.category)}`;
  };

  function closeModal() { $('#modalItem').classList.add('hidden'); state.editing = null; }

  function refreshCurrent() {
    if (state.page === 'closet') renderCloset();
    else if (state.page === 'today') renderRecommend();
    else if (state.page === 'me') renderMe();
  }

  /* ================= 日历 ================= */
  function renderCalendar() {
    const now = new Date();
    if (!state.calY) { state.calY = now.getFullYear(); state.calM = now.getMonth(); }
    const y = state.calY, m = state.calM;
    $('#calTitle').textContent = `${y}年${m + 1}月`;
    const first = new Date(y, m, 1);
    const start = first.getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const prevDays = new Date(y, m, 0).getDate();
    const recs = {};
    DB.history().forEach(r => { if (r.date) recs[r.date.slice(0, 10)] = r; });
    const tKey = todayKey();

    let html = ['日', '一', '二', '三', '四', '五', '六'].map(d => `<div class="cal-cell head">${d}</div>`).join('');
    const cells = [];
    for (let i = start - 1; i >= 0; i--) cells.push({ d: prevDays - i, other: true, key: null });
    for (let d = 1; d <= days; d++) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ d, other: false, key });
    }
    const tail = (7 - cells.length % 7) % 7;
    for (let i = 1; i <= tail; i++) cells.push({ d: i, other: true, key: null });

    html += cells.map(c => {
      if (c.other) return `<div class="cal-cell other"><div class="cal-d">${c.d}</div><div class="cal-empty"></div></div>`;
      const r = recs[c.key];
      const imgs = r ? r.items.slice(0, 1).map(id => { const it = DB.get(id); return it && it.img; }).filter(Boolean) : [];
      return `<div class="cal-cell ${c.key === tKey ? 'today' : ''}" data-date="${c.key}">
        <div class="cal-d">${c.d}</div>
        ${imgs.length ? `<img class="cal-thumb" src="${imgs[0]}" alt="">`
          : `<div class="cal-empty">${c.key > tKey ? '·' : '+'}</div>`}
      </div>`;
    }).join('');
    $('#calGrid').innerHTML = html;
    $$('.cal-cell[data-date]').forEach(el => el.onclick = () => showDay(el.dataset.date));

    // 月度统计
    const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
    const mr = DB.monthRecords(ym);
    const wornSet = new Set();
    mr.forEach(r => r.items.forEach(id => wornSet.add(id)));
    const st = DB.stats();
    $('#statRow').innerHTML = [
      ['穿搭天数', mr.length], ['记录套数', mr.length],
      ['动用衣物', wornSet.size], ['衣橱总数', st.total],
      ['穿着总次', st.totalWear], ['未穿单品', st.never]
    ].map(([l, n]) => `<div class="stat-box"><div class="stat-n">${n}</div><div class="stat-l">${l}</div></div>`).join('');
  }

  function showDay(date) {
    const r = DB.getByDate(date);
    if (!r || !r.items.length) { toast(`${date} 没有穿搭记录`); return; }
    const items = r.items.map(id => DB.get(id)).filter(Boolean);
    $('#detailImg').src = items[0] ? items[0].img : '';
    $('#detailImg').style.display = items[0] && items[0].img ? 'block' : 'none';
    $('#detailInfo').innerHTML = `<div><b>${date}</b> · 评分 ${r.score || '-'}</div>`
      + items.map(i => `<div>${catIcon(i.category)} ${i.name}（${colorOf(i.color).name}）</div>`).join('');
    $('#modalDetail').classList.remove('hidden');
  }

  /* ================= 我的 ================= */
  function renderMe() {
    const p = DB.profile();
    $('#setStyle').value = p.style;
    $('#setOccasion').value = p.occasion;
    $('#setCity').value = p.city || '';
    const st = DB.stats();
    const top = DB.CATEGORIES.filter(c => st.byCat[c.id]).map(c => `${c.icon}${st.byCat[c.id]}`);
    $('#meStat').innerHTML = [
      ['总件数', st.total], ['总穿着', st.totalWear], ['人均次', st.avg],
      ['收藏', st.fav], ['未穿', st.never]
    ].map(([l, n]) => `<div class="stat-box"><div class="stat-n">${n}</div><div class="stat-l">${l}</div></div>`).join('')
      + `<div style="font-size:11px;color:var(--ink3);width:100%;margin-top:4px">分类：${top.join(' ') || '暂无'}</div>`;
  }

  /* ================= 初始化 & 事件 ================= */
  function bind() {
    $$('.tab').forEach(t => t.onclick = () => go(t.dataset.page));
    $('#fabAdd').onclick = () => {
      // 长按拍照，短按选择；这里给出选择面板
      const m = confirm('确定＝直接拍照\n取消＝从相册选择');
      m ? takePhoto() : pickImage();
    };
    $('#fileInput').onchange = e => handleFiles(e.target.files);
    $('#btnChangeImg').onclick = pickImage;

    $('#closeModal').onclick = closeModal;
    $('#btnSaveItem').onclick = saveItem;
    $('#btnDelItem').onclick = () => {
      if (state.editing && confirm('确定删除这件衣物？')) {
        DB.remove(state.editing.id); closeModal(); renderCloset(); toast('已删除');
      }
    };
    $$('#segThick button').forEach(b => b.onclick = () => {
      $$('#segThick button').forEach(x => x.classList.remove('on')); b.classList.add('on');
    });
    $$('.color-dot').forEach(d => d.onclick = () => {
      $$('.color-dot').forEach(x => x.classList.remove('on')); d.classList.add('on');
    });
    $$('.chip-m').forEach(c => c.onclick = () => c.classList.toggle('on'));
    // 类别变化时若名称为空则给个默认
    $('#fCategory').onchange = () => {
      const n = $('#fName');
      if (!n.value.trim()) n.value = Analyzer_fallbackName(state.editing);
    };

    $('#closeDetail').onclick = () => $('#modalDetail').classList.add('hidden');
    $('#modalDetail').onclick = e => { if (e.target.id === 'modalDetail') $('#modalDetail').classList.add('hidden'); };
    $('#modalItem').onclick = e => { if (e.target.id === 'modalItem') closeModal(); };

    $('#btnReroll').onclick = reroll;
    $('#btnWeather').onclick = () => { loadWeather(true).then(() => { renderRecommend(); toast('天气已更新'); }); };
    $('#btnSettings').onclick = () => go('me');
    $('#btnSaveProfile').onclick = () => {
      DB.saveProfile({ style: $('#setStyle').value, occasion: $('#setOccasion').value, city: $('#setCity').value.trim() || '青岛' });
      loadWeather(true).then(() => { renderRecommend(); });
      toast('设置已保存');
    };

    $('#sortSelect').onchange = e => { state.sort = e.target.value; renderCloset(); };
    $('#onlyFav').onchange = e => { state.onlyFav = e.target.checked; renderCloset(); };

    $('#calPrev').onclick = () => { state.calM--; if (state.calM < 0) { state.calM = 11; state.calY--; } renderCalendar(); };
    $('#calNext').onclick = () => { state.calM++; if (state.calM > 11) { state.calM = 0; state.calY++; } renderCalendar(); };

    $('#btnExport').onclick = () => {
      const blob = new Blob([DB.exportAll()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `我的衣橱_${todayKey()}.json`;
      a.click(); URL.revokeObjectURL(a.href);
      toast('已导出备份文件');
    };
    $('#btnImport').onclick = () => $('#fileImport').click();
    $('#fileImport').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        try { const n = DB.importAll(fr.result); toast(`导入成功，共 ${n} 件衣物`); renderMe(); renderCloset(); }
        catch (err) { toast('导入失败：文件格式不对'); }
      };
      fr.readAsText(f);
    };
    $('#btnClear').onclick = () => {
      if (confirm('确定清空全部衣物和穿搭记录？此操作不可恢复')) {
        if (confirm('再确认一次：真的要清空吗？')) {
          DB.clearAll(); state.curOutfit = null; state.seed = 0;
          toast('已清空'); renderMe(); renderCloset(); go('today');
        }
      }
    };

    // 给推荐页加"记一次穿着"入口（点推荐卡名称区域）
    // “记一次穿着”按钮（推荐卡 meta 区）
    $('#recommendCard').addEventListener('click', e => {
      if (e.target.closest('.om-wear') || e.target.closest('.om-save')) { wearToday(); }
    });
  }

  async function init() {
    buildFormOptions();
    bind();
    renderTop();
    await loadWeather();
    go('today');
    // 每日首次进入：自动生成当日穿搭并落库
    const tKey = todayKey();
    if (!DB.getByDate(tKey) && DB.all().length >= 2) {
      const p = DB.profile();
      const res = Engine.recommend(DB.all(), { weather: state.weather, occasion: p.occasion,
        now: Date.now(), dateStr: tKey, recent: recentRecords(), seed: 0 });
      if (res.list[0]) {
        DB.saveHistory({ date: tKey, ts: Date.now(), auto: 1,
          items: res.list[0].items.map(i => i.id), score: res.list[0].score.total });
      }
    }
    setTimeout(() => { $('#splash').classList.add('hidden'); $('#app').classList.remove('hidden'); }, 1550);
  }

  global.App = { go, reroll, wearToday, refreshCurrent };
  document.addEventListener('DOMContentLoaded', init);
})();
