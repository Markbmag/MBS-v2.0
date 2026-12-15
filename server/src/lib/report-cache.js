const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 60;

function getCache(map, key) {
  const entry = map.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL) return entry.data;
  if (entry) map.delete(key);
  return null;
}

function setCache(map, key, data) {
  if (map.size >= CACHE_MAX) {
    // удаляем самую старую запись
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, { ts: Date.now(), data });
}

function clearCache(map) {
  map.clear();
}

module.exports = { getCache, setCache, clearCache };
