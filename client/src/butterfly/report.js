import { PARTS } from './parts';

const normalize = value => String(value ?? '').toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const ids = new Map(PARTS.flatMap(part => [part.name, ...part.aliases].map(name => [normalize(name), part.id])));
const byCount = (a, b) => b.count - a.count;
const normalizeZone = value => String(value ?? '').trim().toUpperCase();
export const mppKey = row => JSON.stringify([row.MODEL, row.PART_NAME, row.PROBLEM_TYPE]);
export const number = value => value.toLocaleString('ru-RU');

// Subtract the part of the previous evening shift that continues after midnight,
// then format in Moscow time regardless of the viewer's browser time zone.
export function currentShiftDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' })
    .format(new Date(now.getTime() - 91 * 60000));
}

const shiftCounts = () => ({ A: 0, B: 0, C: 0, unknown: 0 });

export function summarize(rows, configs) {
  const shifts = shiftCounts();
  const parts = PARTS.map(part => ({ ...part, ...configs[part.id], count: 0, shifts: shiftCounts(), zones: new Map() }));
  const byId = new Map(parts.map(part => [part.id, part]));
  const groups = new Map();
  const days = new Map();
  const unmapped = [];
  let mapped = 0;
  for (const row of rows) {
    const key = mppKey(row);
    if (!groups.has(key)) groups.set(key, { key, row, count: 0, descriptions: new Set() });
    const group = groups.get(key);
    group.count++;
    if (row.PROBLEM_DESCRIPTION) group.descriptions.add(row.PROBLEM_DESCRIPTION);

    const crew = ['A', 'B', 'C'].includes(row.SHIFT) ? row.SHIFT : 'unknown';
    shifts[crew]++;
    const day = row.SHIFT_DATE;
    if (day && crew !== 'unknown') {
      if (!days.has(day)) days.set(day, { day, A: 0, B: 0, C: 0, count: 0 });
      days.get(day)[row.SHIFT]++;
      days.get(day).count++;
    }
    const part = normalize(row.MODEL) === 'jeland j6' && byId.get(ids.get(normalize(row.PART_NAME)));
    if (part) {
      part.count++;
      part.shifts[crew]++;
    }
    const coord = normalizeZone(row.PROBLEM_COORDINATE);
    const match = /^([A-Z])([1-9]\d?)$/.exec(coord);
    if (!part || !match || match[1].charCodeAt(0) - 64 > part.columns || Number(match[2]) > part.rows) {
      unmapped.push(row);
      continue;
    }
    if (!part.zones.has(coord)) part.zones.set(coord, { part, coord, count: 0, rows: [], shifts: shiftCounts(), types: new Map(), topType: null });
    const zone = part.zones.get(coord);
    zone.count++;
    zone.shifts[crew]++;
    zone.rows.push(row);
    const type = row.PROBLEM_TYPE || 'Тип не указан';
    zone.types.set(type, (zone.types.get(type) || 0) + 1);
    if (zone.types.get(type) > (zone.types.get(zone.topType) || 0)) zone.topType = type;
    mapped++;
  }
  return {
    shifts, parts: parts.sort(byCount),
    zones: parts.flatMap(part => [...part.zones.values()]).sort(byCount),
    top: [...groups.values()].sort(byCount).slice(0, 10),
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-14),
    mapped, unmapped, vins: new Set(rows.map(r => r.VIN).filter(Boolean)).size,
  };
}
