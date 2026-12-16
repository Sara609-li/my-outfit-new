/* =========================================================
   weather.js — 天气获取（Open-Meteo 免费接口，无需 key）
   失败时使用季节+本地时段兜底估算
   ========================================================= */
(function (global) {
  'use strict';

  const WMO = {
    0: ['☀️', '晴'], 1: ['🌤', '大部晴'], 2: ['⛅', '多云'], 3: ['☁️', '阴'],
    45: ['🌫', '雾'], 48: ['🌫', '雾凇'], 51: ['🌦', '毛毛雨'], 53: ['🌦', '小雨'], 55: ['🌧', '细雨'],
    56: ['🌨', '冻雨'], 57: ['🌨', '冻雨'], 61: ['🌧', '小雨'], 63: ['🌧', '中雨'], 65: ['⛈', '大雨'],
    66: ['🌨', '冻雨'], 67: ['🌨', '冻雨'], 71: ['🌨', '小雪'], 73: ['❄️', '中雪'], 75: ['❄️', '大雪'],
    77: ['❄️', '雪粒'], 80: ['🌦', '阵雨'], 81: ['🌧', '强阵雨'], 82: ['⛈', '暴阵雨'],
    85: ['🌨', '阵雪'], 86: ['❄️', '强阵雪'], 95: ['⛈', '雷阵雨'], 96: ['⛈', '雷阵雨伴冰雹'], 99: ['⛈', '强雷暴']
  };

  const CITY = {
    '青岛': [36.07, 120.38], '北京': [39.90, 116.41], '上海': [31.23, 121.47],
    '广州': [23.13, 113.26], '深圳': [22.54, 114.06], '杭州': [30.27, 120.16],
    '成都': [30.57, 104.07], '重庆': [29.56, 106.55], '武汉': [30.59, 114.31],
    '西安': [34.34, 108.94], '南京': [32.06, 118.80], '天津': [39.13, 117.20],
    '苏州': [31.30, 120.62], '长沙': [28.23, 112.94], '郑州': [34.75, 113.63],
    '济南': [36.65, 117.12], '合肥': [31.86, 117.28], '福州': [26.07, 119.30],
    '厦门': [24.48, 118.09], '昆明': [25.04, 102.72], '哈尔滨': [45.80, 126.53],
    '沈阳': [41.80, 123.43], '大连': [38.91, 121.61], '长春': [43.82, 125.32],
    '南昌': [28.68, 115.89], '贵阳': [26.65, 106.63], '南宁': [22.82, 108.32],
    '太原': [37.87, 112.55], '石家庄': [38.04, 114.51], '兰州': [36.06, 103.83],
    '海口': [20.04, 110.32], '拉萨': [29.65, 91.14], '银川': [38.49, 106.23],
    '西宁': [36.62, 101.78], '乌鲁木齐': [43.83, 87.62], '呼和浩特': [40.84, 111.75],
    '宁波': [29.87, 121.55], '无锡': [31.49, 120.31], '佛山': [23.02, 113.14],
    '东莞': [23.02, 113.75], '温州': [27.99, 120.70], '珠海': [22.27, 113.58], '烟台': [37.46, 121.45]
  };

  /* 兜底：按月份+纬度粗估青岛气候 */
  function fallback(city) {
    const m = new Date().getMonth() + 1;
    const lat = (CITY[city] || CITY['青岛'])[0];
    const base = { 1: 2, 2: 4, 3: 9, 4: 15, 5: 20, 6: 24, 7: 27, 8: 27, 9: 23, 10: 17, 11: 10, 12: 4 }[m];
    const adj = lat > 40 ? -3 : lat < 30 ? 4 : 0;
    return { temp: base + adj, hi: base + adj + 4, lo: base + adj - 4, code: 2,
             icon: '⛅', text: '多云', rain: 0, gust: 0, fromCache: true };
  }

  function norm(code, temp, hi, lo, rain, gust) {
    const w = WMO[code] || ['⛅', '多云'];
    return { temp, hi, lo, code, icon: w[0], text: w[1], rain: rain || 0, gust: gust || 0, fromCache: false };
  }

  async function get(city, geo) {
    const c = city || '青岛';
    let lat, lon;
    if (geo) { lat = geo.lat; lon = geo.lon; }
    else if (CITY[c]) { lat = CITY[c][0]; lon = CITY[c][1]; }
    if (lat == null) {
      // 非预置城市：尝试地理编码
      try {
        const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(c)}&count=1&language=zh`)
          .then(r => r.json());
        if (g.results && g.results[0]) { lat = g.results[0].latitude; lon = g.results[0].longitude; }
      } catch (e) {}
    }
    if (lat == null) return fallback(c);
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
        + `&current=temperature_2m,weather_code,wind_speed_10m,precipitation_probability`
        + `&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto&forecast_days=2`;
      const d = await fetch(u).then(r => r.json());
      const cu = d.current, dl = d.daily;
      return norm(cu.weather_code, Math.round(cu.temperature_2m),
        Math.round(dl.temperature_2m_max[0]), Math.round(dl.temperature_2m_min[0]),
        cu.precipitation_probability, Math.round(cu.wind_speed_10m));
    } catch (e) {
      const cache = DB.weather();
      if (cache && Date.now() - cache.ts < 86400000 * 2) return cache;
      return fallback(c);
    }
  }

  /* 未来几天（用于日历页小图标） */
  async function forecast(city, days) {
    const c = city || '青岛';
    const p = CITY[c] || CITY['青岛'];
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${p[0]}&longitude=${p[1]}`
        + `&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto&forecast_days=${days || 7}`;
      const d = await fetch(u).then(r => r.json());
      return d.daily.time.map((t, i) => ({
        date: t, hi: Math.round(d.daily.temperature_2m_max[i]),
        lo: Math.round(d.daily.temperature_2m_min[i]),
        icon: (WMO[d.daily.weather_code[i]] || ['⛅'])[0]
      }));
    } catch (e) { return []; }
  }

  global.Weather = { get, forecast, CITY, WMO };
})(window);
