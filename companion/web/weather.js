/* Grau weather (Open-Meteo): pure helpers. */
(function (root) {
  'use strict';
  function kind(code) {
    code = Number(code);
    if (code === 0 || code === 1) return '晴れ';
    if (code === 2 || code === 3) return 'くもり';
    if (code === 45 || code === 48) return '霧';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return '雨';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '雪';
    if (code >= 95 && code <= 99) return '雷';
    return 'くもり';
  }
  const r = (x) => Math.round(Number(x));
  // data = Open-Meteo forecast response -> compact snapshot (today)
  function parse(data) {
    try {
      const c = data.current, d = data.daily;
      return { code: c.weather_code, kind: kind(c.weather_code), temp: r(c.temperature_2m), max: r(d.temperature_2m_max[0]), min: r(d.temperature_2m_min[0]), pop: r(d.precipitation_probability_max[0] || 0),
        tomorrow: d.weather_code && d.weather_code[1] != null ? { kind: kind(d.weather_code[1]), max: r(d.temperature_2m_max[1]), min: r(d.temperature_2m_min[1]), pop: r(d.precipitation_probability_max[1] || 0) } : null };
    } catch (e) { return null; }
  }
  const line = (city, w) => '天気: ' + (city || '') + ' ' + w.kind + ' ' + w.temp + '℃ (最高' + w.max + '/最低' + w.min + ', 降水' + w.pop + '%)';
  // which talk.json weather.<key> to use: rainSoon / hot / cold / <kind>
  function lineKey(w) {
    if (w.pop >= 60 && w.kind !== '雨' && w.kind !== '雪' && w.kind !== '雷') return 'rainSoon';
    if (w.temp >= 30 || w.max >= 30) return 'hot';
    if (w.temp <= 3) return 'cold';
    return w.kind;
  }
  const vars = (w) => ({ temp: w.temp, max: w.max, min: w.min, pop: w.pop });
  const api = { kind, parse, line, lineKey, vars };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GrauWeather = api;
})(typeof window !== 'undefined' ? window : globalThis);
