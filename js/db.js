/* =========================================================
   db.js — 本地数据层 + 图像分析（服装自动识别）
   数据全部保存在 localStorage，图片压缩为 base64
   ========================================================= */
(function (global) {
  'use strict';

  const KEY_ITEMS = 'outfit_items_v1';
  const KEY_OUTFIT = 'outfit_history_v1';
  const KEY_PROFILE = 'outfit_profile_v1';
  const KEY_WEATHER = 'outfit_weather_v1';
  const MAX_IMG = 720;      // 图片最长边
  const QUALITY = 0.72;

  /* ---------- 分类体系 ---------- */
  const CATEGORIES = [
    { id: 'top',     name: '上衣',   icon: '👕', layer: 2 },
    { id: 'bottom',  name: '下装',   icon: '👖', layer: 2 },
    { id: 'dress',   name: '连衣裙', icon: '👗', layer: 3 },
    { id: 'outer',   name: '外套',   icon: '🧥', layer: 1 },
    { id: 'shoes',   name: '鞋子',   icon: '👟', layer: 4 },
    { id: 'bag',     name: '包',     icon: '👜', layer: 5 },
    { id: 'hat',     name: '帽子',   icon: '🧢', layer: 6 },
    { id: 'scarf',   name: '围巾',   icon: '🧣', layer: 6 },
    { id: 'acc',     name: '配饰',   icon: '💍', layer: 6 },
    { id: 'sport',   name: '运动装', icon: '🏃', layer: 2 }
  ];

  const COLORS = [
    { id: 'black',  name: '黑',   hex: '#2b2b2b', warm: 0, light: 1 },
    { id: 'white',  name: '白',   hex: '#f2f0ec', warm: 0, light: 9 },
    { id: 'gray',   name: '灰',   hex: '#9d9a95', warm: 0, light: 6 },
    { id: 'beige',  name: '米/驼', hex: '#d9c7a7', warm: 1, light: 7 },
    { id: 'brown',  name: '棕',   hex: '#8a6244', warm: 1, light: 3 },
    { id: 'navy',   name: '藏蓝', hex: '#2f4059', warm: 0, light: 2 },
    { id: 'blue',   name: '蓝',   hex: '#4a7fb5', warm: 0, light: 4 },
    { id: 'green',  name: '绿',   hex: '#5f8a6d', warm: 0, light: 4 },
    { id: 'red',    name: '红',   hex: '#b4453c', warm: 1, light: 3 },
    { id: 'orange', name: '橙',   hex: '#d9823f', warm: 1, light: 5 },
    { id: 'yellow', name: '黄',   hex: '#e5c14b', warm: 1, light: 7 },
    { id: 'purple', name: '紫',   hex: '#7d5ba6', warm: 0, light: 3 },
    { id: 'pink',   name: '粉',   hex: '#d99aa6', warm: 1, light: 7 },
    { id: 'denim',  name: '牛仔', hex: '#6b8cab', warm: 0, light: 4 },
    { id: 'khaki',  name: '卡其', hex: '#bfa06a', warm: 1, light: 6 },
    { id: 'multi',  name: '花色', hex: 'linear-gradient(135deg,#e5c14b,#b4453c,#4a7fb5)', warm: 1, light: 5 }
  ];

  const STYLES = ['休闲', '通勤', '简约', '甜美', '运动', '街头', '复古', '优雅', '文艺', '性感', '学院', '工装'];
  const OCCASIONS = ['日常', '上班', '约会', '聚会', '运动', '正式', '旅行'];

  /* ---------- 工具 ---------- */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const read = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  /* ---------- 图片压缩 ---------- */
  function compressImage(file, maxSide) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width: w, height: h } = img;
          const m = maxSide || MAX_IMG;
          if (w > h && w > m) { h = Math.round(h * m / w); w = m; }
          else if (h >= w && h > m) { w = Math.round(w * m / h); h = m; }
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', QUALITY));
        };
        img.onerror = reject;
        img.src = fr.result;
      };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  /* =========================================================
     图像分析器：从 canvas 像素推断 颜色/明度/纹理/类别线索
     ========================================================= */
  const Analyzer = {
    async analyze(dataURL) {
      const img = await new Promise((res, rej) => {
        const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataURL;
      });
      const S = 64;
      const c = document.createElement('canvas');
      c.width = S; c.height = S;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      // 去背景：把图片居中裁成正方形主体区域
      const side = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
      const d = ctx.getImageData(0, 0, S, S).data;

      let r = 0, g = 0, b = 0, n = 0;
      const buckets = {};
      let edgeSum = 0, satSum = 0, lumSum = 0;
      const lumMap = [];

      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const i = (y * S + x) * 4;
          const R = d[i], G = d[i + 1], B = d[i + 2], A = d[i + 3];
          if (A < 30) continue;
          r += R; g += G; b += B; n++;
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          const lum = 0.299 * R + 0.587 * G + 0.114 * B;
          const sat = mx === 0 ? 0 : (mx - mn) / mx;
          lumSum += lum; satSum += sat;
          lumMap.push(lum);
          // 量化到 4 位色桶，找主色
          const key = (R >> 4) << 8 | (G >> 4) << 4 | (B >> 4);
          buckets[key] = buckets[key] || { c: 0, r: 0, g: 0, b: 0 };
          const bk = buckets[key];
          bk.c++; bk.r += R; bk.g += G; bk.b += B;
          // 边缘强度（纹理复杂度）
          if (x > 0 && y > 0) {
            const j = (y * S + x - 1) * 4;
            edgeSum += Math.abs(lum - (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]));
          }
        }
      }
      if (!n) return { color: 'gray', confidence: 0 };
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);

      // 主色（取最大色桶）
      let top = null;
      Object.values(buckets).forEach(v => { if (!top || v.c > top.c) top = v; });
      const mr = Math.round(top.r / top.c), mg = Math.round(top.g / top.c), mb = Math.round(top.b / top.c);

      const lum = lumSum / n, sat = satSum / n;
      const edge = edgeSum / n;
      const colorId = Analyzer.nearestColor(mr, mg, mb);
      const colorObj = COLORS.find(c => c.id === colorId) || COLORS[2];

      // 画面构成线索：主体占比/长宽倾向
      const lumSorted = lumMap.slice().sort((a, z) => a - z);
      const contrast = (lumSorted[Math.floor(lumSorted.length * 0.9)] - lumSorted[Math.floor(lumSorted.length * 0.1)]) || 0;

      return {
        rgb: { r, g, b }, main: { r: mr, g: mg, b: mb },
        color: colorId, colorName: colorObj.name,
        warm: colorObj.warm, light: colorObj.light,
        lum: Math.round(lum), sat: +sat.toFixed(3),
        texture: edge > 9 ? 'complex' : edge > 4.5 ? 'medium' : 'plain',
        pattern: sat > 0.28 && edge > 7 ? 'printed' : 'solid',
        contrast: Math.round(contrast),
        confidence: Math.min(0.95, 0.55 + Math.min(edge, 12) / 40)
      };
    },

    nearestColor(r, g, b) {
      let best = 'gray', bd = Infinity;
      COLORS.forEach(c => {
        if (c.id === 'multi') return;
        const h = c.hex.replace('#', '');
        const cr = parseInt(h.slice(0, 2), 16), cg = parseInt(h.slice(2, 4), 16), cb = parseInt(h.slice(4, 6), 16);
        // 加权色距（人眼对绿更敏感）
        const d = 2 * (r - cr) * (r - cr) + 4 * (g - cg) * (g - cg) + 3 * (b - cb) * (b - cb);
        if (d < bd) { bd = d; best = c.id; }
      });
      return best;
    },

    /* 依据图像特征 + 文件名猜测类别（作为默认值，用户可改） */
    guessCategory(a, fileName) {
      const s = (fileName || '').toLowerCase();
      const kw = [
        ['coat|jacket|outer|外套|夹克|大衣|风衣|羽绒', 'outer'],
        ['dress|裙|连衣', 'dress'],
        ['shoe|sneaker|boot|鞋|靴|拖', 'shoes'],
        ['bag|包|backpack', 'bag'],
        ['hat|cap|帽', 'hat'],
        ['scarf|围巾|围脖', 'scarf'],
        ['ring|necklace|watch|配饰|耳环|项链|表', 'acc'],
        ['pant|jean|short|skirt|裤|半裙|裙裤', 'bottom'],
        ['sport|gym|运动|瑜伽', 'sport'],
        ['shirt|tee|top|knit|sweater|hoodie|上衣|恤|衫|毛衣|卫衣', 'top']
      ];
      for (const [re, id] of kw) if (new RegExp(re).test(s)) return id;
      // 无关键词时：低饱和+高纹理 → 下装/牛仔概率高；否则上衣
      if (a && a.sat < 0.16 && a.texture === 'complex') return 'bottom';
      return 'top';
    },

    guessName(a, catId) {
      const c = COLORS.find(x => x.id === a.color) || COLORS[2];
      const cn = CATEGORIES.find(x => x.id === catId);
      const tex = a.pattern === 'printed' ? '印花' : a.texture === 'complex' ? '纹理' : '';
      const warm = a.warm ? '暖调' : '冷调';
      return `${c.name}色${tex}${cn ? cn.name : ''}·${warm}`;
    },

    guessThickness(a) {
      if (!a) return 2;
      if (a.lum < 70 && a.contrast > 60) return 3;
      if (a.lum > 195 && a.sat < 0.1) return 1;
      return 2;
    }
  };

  /* ---------- 衣物 CRUD ---------- */
  const DB = {
    CATEGORIES, COLORS, STYLES, OCCASIONS,

    async addItemFromImage(dataURL, fileName) {
      const a = await Analyzer.analyze(dataURL);
      const cat = Analyzer.guessCategory(a, fileName);
      return {
        id: uid(), name: Analyzer.guessName(a, cat), category: cat,
        color: a.color, thick: Analyzer.guessThickness(a),
        styles: [], occasions: [], note: '',
        img: dataURL, fav: 0, wear: 0, lastWear: 0,
        created: Date.now(), ai: a
      };
    },

    all() { return read(KEY_ITEMS, []); },
    saveAll(list) { write(KEY_ITEMS, list); },
    get(id) { return this.all().find(i => i.id === id) || null; },
    upsert(item) {
      const list = this.all();
      const i = list.findIndex(x => x.id === item.id);
      if (i >= 0) list[i] = item; else list.unshift(item);
      this.saveAll(list);
      return item;
    },
    remove(id) {
      this.saveAll(this.all().filter(i => i.id !== id));
      // 同时清理历史记录中的引用
      const h = this.history();
      h.forEach(rec => { rec.items = rec.items.filter(x => x !== id); });
      write(KEY_OUTFIT, h.filter(r => r.items.length));
    },
    toggleFav(id) {
      const it = this.get(id); if (!it) return;
      it.fav = it.fav ? 0 : 1; this.upsert(it);
    },
    markWorn(ids) {
      const t = Date.now();
      const list = this.all();
      ids.forEach(id => {
        const it = list.find(x => x.id === id);
        if (it) { it.wear = (it.wear || 0) + 1; it.lastWear = t; }
      });
      this.saveAll(list);
    },

    /* 穿搭历史：{date:'2026-12-16', items:[id...], score, reason} */
    history() { return read(KEY_OUTFIT, []); },
    saveHistory(rec) {
      const h = this.history().filter(r => r.date !== rec.date);
      h.push(rec);
      write(KEY_OUTFIT, h.slice(-400));
    },
    getByDate(d) { return this.history().find(r => r.date === d) || null; },
    monthRecords(ym) { return this.history().filter(r => (r.date || '').indexOf(ym) === 0); },

    profile() { return Object.assign({ style: 'universal', occasion: 'casual', city: '青岛' }, read(KEY_PROFILE, {})); },
    saveProfile(p) { write(KEY_PROFILE, p); },

    weather() { return read(KEY_WEATHER, null); },
    saveWeather(w) { write(KEY_WEATHER, Object.assign({}, w, { ts: Date.now() })); },

    /* 统计 */
    stats() {
      const list = this.all();
      const byCat = {};
      CATEGORIES.forEach(c => byCat[c.id] = 0);
      list.forEach(i => { byCat[i.category] = (byCat[i.category] || 0) + 1; });
      const totalWear = list.reduce((s, i) => s + (i.wear || 0), 0);
      const never = list.filter(i => !i.wear).length;
      const fav = list.filter(i => i.fav).length;
      return { total: list.length, byCat, totalWear, never, fav,
               avg: list.length ? (totalWear / list.length).toFixed(1) : 0 };
    },

    exportAll() {
      return JSON.stringify({
        v: 1, exportAt: new Date().toISOString(),
        items: this.all(), history: this.history(), profile: this.profile()
      }, null, 2);
    },
    importAll(json) {
      const d = JSON.parse(json);
      if (!d || !Array.isArray(d.items)) throw new Error('数据格式不正确');
      if (d.items.length) write(KEY_ITEMS, d.items);
      if (Array.isArray(d.history)) write(KEY_OUTFIT, d.history);
      if (d.profile) write(KEY_PROFILE, d.profile);
      return d.items.length;
    },
    clearAll() { [KEY_ITEMS, KEY_OUTFIT, KEY_PROFILE, KEY_WEATHER].forEach(k => localStorage.removeItem(k)); },

    compressImage, Analyzer
  };

  global.DB = DB;
})(window);
