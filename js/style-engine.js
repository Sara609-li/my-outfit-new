/* =========================================================
   style-engine.js — 穿搭推荐引擎
   维度：温度适配 / 色彩和谐 / 风格一致 / 场合适配 / 新鲜度 / 场合轮换
   ========================================================= */
(function (global) {
  'use strict';

  const C = ['top', 'bottom', 'dress', 'outer', 'shoes', 'bag', 'hat', 'scarf', 'acc', 'sport'];
  const colorOf = id => (DB.COLORS.find(c => c.id === id) || DB.COLORS[2]);
  const NEUTRAL = ['black', 'white', 'gray', 'beige', 'khaki', 'navy', 'denim', 'brown'];

  /* ---------- 温度 → 所需保暖等级 ---------- */
  function tempLevel(t) {
    if (t == null) return 3;
    if (t >= 28) return 0;
    if (t >= 23) return 1;
    if (t >= 17) return 2;
    if (t >= 11) return 3;
    if (t >= 5)  return 4;
    if (t >= -2) return 5;
    return 6;
  }
  const TIP = [
    { max: 5,  t: '严寒 · 羽绒/棉服+厚内搭+围巾帽子' },
    { max: 11, t: '冷 · 大衣或厚外套，内搭针织' },
    { max: 17, t: '微凉 · 薄外套或卫衣刚好' },
    { max: 23, t: '舒适 · 单件长袖或薄衫' },
    { max: 28, t: '偏热 · 短袖/薄裙透气面料' },
    { max: 99, t: '炎热 · 轻薄浅色，注意防晒' }
  ];
  const tipOf = t => (TIP.find(x => t <= x.max) || TIP[3]).t;

  /* ---------- 色彩和谐评分 ---------- */
  function colorScore(items) {
    const cs = items.map(i => colorOf(i.color)).filter(Boolean);
    if (cs.length < 2) return { s: 82, notes: ['单色干净利落'] };
    const uniq = [...new Set(cs.map(c => c.id))];
    const neutrals = cs.filter(c => NEUTRAL.indexOf(c.id) >= 0);
    const accents = cs.filter(c => NEUTRAL.indexOf(c.id) < 0);
    let s = 78;
    const notes = [];

    // 同类色/全中性
    if (accents.length === 0) { s += 8; notes.push('全中性色，稳重百搭'); }
    else if (accents.length === 1) {
      s += 12; notes.push(`以${neutrals.length ? '中性色打底+' : ''}${accents[0].name}色点缀，层次清晰`);
    } else if (accents.length === 2) {
      const w0 = accents[0].warm, w1 = accents[1].warm;
      const l0 = accents[0].light, l1 = accents[1].light;
      if (w0 === w1) { s += 6; notes.push(`双${w0 ? '暖' : '冷'}色系呼应，色调统一`); }
      else { s -= 8; notes.push('冷暖色撞色，建议其中一件换成中性色'); }
      if (Math.abs(l0 - l1) >= 4) { s += 3; notes.push('明度有拉开，不显沉闷'); }
      if (uniq.length >= 4) { s -= 8; notes.push('颜色略多，整体易显杂乱'); }
    } else {
      s -= 12; notes.push('彩色过多（≥3），建议控制在2个以内');
    }
    // 全身同暗色
    if (cs.every(c => c.light <= 3)) { s -= 4; notes.push('全身偏暗，可加浅色提亮'); }
    // 上浅下深 / 上深下浅 都OK，同等明度略减分
    const top = items.find(i => i.category === 'top' || i.category === 'dress');
    const bot = items.find(i => i.category === 'bottom');
    if (top && bot) {
      const a = colorOf(top.color).light, b = colorOf(bot.color).light;
      if (Math.abs(a - b) <= 1 && a <= 4) s -= 3;
    }
    return { s: Math.max(35, Math.min(98, s)), notes };
  }

  /* ---------- 风格一致性 ---------- */
  function styleScore(items) {
    const cnt = {};
    items.forEach(i => (i.styles || []).forEach(s => cnt[s] = (cnt[s] || 0) + 1));
    const arr = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
    if (!arr.length) return { s: 70, notes: ['未标注风格，按基础搭配处理'], main: '' };
    const [main, n] = arr[0];
    let s = 74 + Math.min(16, n * 6);
    const notes = [`整体偏「${main}」风`];
    const conflict = { '运动': ['优雅', '性感', '通勤'], '街头': ['优雅', '学院'], '通勤': ['运动', '街头'], '优雅': ['运动', '工装'] };
    (conflict[main] || []).forEach(k => {
      if (cnt[k]) { s -= 11; notes.push(`「${main}」与「${k}」风格冲突，建议统一`); }
    });
    if (arr.length >= 3) { s -= 5; notes.push('风格标签较分散'); }
    return { s: Math.max(40, Math.min(97, s)), notes, main };
  }

  /* ---------- 场合适配 ---------- */
  function occasionScore(items, occ) {
    if (!occ) return { s: 78, notes: [] };
    const map = { casual: '日常', work: '上班', date: '约会', sport: '运动', formal: '正式', travel: '旅行', party: '聚会' };
    const want = map[occ] || '日常';
    let hit = 0, total = 0;
    items.forEach(i => {
      const o = i.occasions || [];
      if (!o.length) return;
      total++;
      if (o.indexOf(want) >= 0) hit++;
    });
    if (!total) return { s: 76, notes: [`未标注场合，按${want}通用处理`] };
    const r = hit / total;
    return {
      s: Math.round(60 + r * 36),
      notes: r === 1 ? [`完全契合「${want}」场合`] : r >= 0.5 ? [`大部分适合「${want}」`] : [`部分单品不太适合「${want}」`]
    };
  }

  /* ---------- 温度适配 ---------- */
  function tempFit(items, t) {
    if (t == null) return { s: 78, notes: [] };
    const lv = tempLevel(t);
    const body = items.filter(i => ['top', 'bottom', 'dress', 'outer', 'sport'].indexOf(i.category) >= 0);
    if (!body.length) return { s: 70, notes: [] };
    const warmth = body.reduce((s, i) => s + (Number(i.thick) || 2), 0);
    // 理想保暖量：随温级上升
    const ideal = [3, 4, 5.5, 7, 8.5, 10, 11.5][Math.min(6, Math.max(0, lv))];
    const diff = warmth - ideal;
    let s = 94 - Math.abs(diff) * 11;
    const notes = [];
    if (diff > 1.2) notes.push(`穿得偏厚了（约${Math.round(diff)}个厚度单位），体感会热`);
    else if (diff < -1.2) notes.push(`保暖不足（差${Math.abs(Math.round(diff))}个单位），建议加外套或换厚一点`);
    else notes.push('厚度与当前气温匹配');

    const hasOuter = items.some(i => i.category === 'outer');
    if (t <= 12 && !hasOuter) { s -= 8; notes.push('这个温度建议加一件外套'); }
    if (t >= 26 && hasOuter) { s -= 7; notes.push('较热，外套可以省了'); }
    if (t <= 8 && !items.some(i => i.category === 'scarf' || i.category === 'hat')) notes.push('可搭围巾/帽子提升保暖与层次');
    return { s: Math.max(35, Math.min(98, Math.round(s))), notes };
  }

  /* ---------- 组合合法性 ---------- */
  function buildCandidates(items, weather) {
    const by = {};
    C.forEach(k => by[k] = []);
    items.forEach(i => { (by[i.category] = by[i.category] || []).push(i); });
    const lv = tempLevel(weather && weather.temp);
    const out = [];

    const tops = by.top || [], bots = by.bottom || [], dresses = by.dress || [], sports = by.sport || [];
    const outers = (by.outer || []).slice(), shoes = by.shoes || [], bags = by.bag || [];
    const extras = [].concat(by.hat || [], by.scarf || [], by.acc || []);

    // 运动场景：整套运动装
    if (sports.length) sports.slice(0, 6).forEach(s => {
      const it = [s];
      if (shoes.length) it.push(pick(shoes, 0));
      out.push(it);
    });

    // 连衣裙路线
    dresses.slice(0, 8).forEach(d => {
      const it = [d];
      if (lv >= 3 && outers.length) it.push(pick(outers, 0));
      if (shoes.length) it.push(pick(shoes, d.color === 'black' ? 1 : 0));
      if (bags.length && Math.random() < .55) it.push(pick(bags, 0));
      out.push(it);
    });

    // 上装 + 下装路线（主力）
    const tl = Math.min(tops.length, 7), bl = Math.min(bots.length, 7);
    for (let a = 0; a < tl; a++) for (let b = 0; b < bl; b++) {
      const it = [tops[a], bots[b]];
      if (lv >= 3 && outers.length) it.push(pick(outers, a + b));
      if (shoes.length) it.push(pick(shoes, a * 3 + b));
      if (bags.length && ((a + b) % 2 === 0)) it.push(pick(bags, a));
      if (lv >= 4 && extras.length && (a + b) % 3 === 0) it.push(pick(extras, a + b));
      out.push(it);
    }
    return out.filter(x => x.length >= 2).slice(0, 260);
  }
  const pick = (arr, seed) => arr[Math.abs(Math.floor(seed)) % arr.length];

  /* ---------- 新鲜度：久未穿的加权 ---------- */
  function freshness(items, now) {
    let score = 0;
    items.forEach(i => {
      const w = i.wear || 0;
      if (w === 0) score += 9;
      else if (w < 3) score += 5;
      else score += Math.max(-6, 4 - w * 1.2);
      if (i.lastWear) {
        const d = (now - i.lastWear) / 86400000;
        if (d > 30) score += 5; else if (d < 3) score -= 6;
      }
    });
    return Math.max(0, Math.min(100, 50 + score));
  }

  /* ---------- 主评分 ---------- */
  function scoreOutfit(items, ctx) {
    const w = ctx.weather || {};
    const co = colorScore(items), st = styleScore(items),
          oc = occasionScore(items, ctx.occasion), tp = tempFit(items, w.temp),
          fr = freshness(items, ctx.now || Date.now());
    const total = Math.round(
      co.s * 0.30 + st.s * 0.20 + oc.s * 0.16 + tp.s * 0.24 + fr * 0.10
    );
    return {
      total: Math.max(20, Math.min(99, total)),
      detail: { color: co.s, style: st.s, occasion: oc.s, temp: tp.s, fresh: fr },
      notes: [].concat(tp.notes, co.notes, st.notes, oc.notes).filter(Boolean),
      mainStyle: st.main || ''
    };
  }

  /* ---------- 生成推荐 ---------- */
  function recommend(allItems, ctx) {
    if (!allItems || allItems.length < 2) return { list: [], reason: null };
    const cands = buildCandidates(allItems, ctx.weather);
    const today = ctx.dateStr || new Date().toDateString();
    const key = 'rr_' + today;
    const scored = cands.map(items => {
      const sc = scoreOutfit(items, ctx);
      let bonus = 0;
      // 近 7 天已穿过的整套降权
      (ctx.recent || []).forEach(r => {
        const same = r.items.filter(id => items.some(i => i.id === id)).length;
        if (same >= Math.min(3, items.length)) bonus -= 16;
        else if (same >= 2) bonus -= 8;
      });
      // 随机扰动，保证"换一套"有变化
      bonus += (ctx.seed || 0) * 0.6;
      return { items, score: sc, rank: sc.total + bonus };
    }).sort((a, b) => b.rank - a.rank);

    return { list: scored.slice(0, 6), reason: scored[0] ? scored[0].score : null };
  }

  /* ---------- 生成推荐理由文本 ---------- */
  function reasonText(rec, ctx) {
    const w = ctx.weather || {};
    const parts = [];
    if (w.temp != null) parts.push(`今天${w.text || ''}${w.temp}°C，${tipOf(w.temp).split('·')[1].trim()}`);
    const names = rec.items.map(i => i.name).join(' + ');
    parts.push(`<b>${names}</b>`);
    if (rec.score.notes.length) {
      parts.push('<ul>' + rec.score.notes.slice(0, 4).map(n => `<li>${n}</li>`).join('') + '</ul>');
    }
    const d = rec.score.detail;
    parts.push(`综合评分 <b>${rec.score.total}</b>（色彩${d.color}·风格${d.style}·温度${d.temp}·新鲜${d.fresh}）`);
    return parts.join('<br>');
  }

  global.Engine = { recommend, scoreOutfit, reasonText, tempLevel, tipOf, colorScore, styleScore };
})(window);
