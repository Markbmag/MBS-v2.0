import { MODELS, modelParts } from './parts';

const normalize = value => String(value ?? '').toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const byCount = (a, b) => b.count - a.count;
const normalizeZone = value => String(value ?? '').trim().toUpperCase();
export const mppKey = row => JSON.stringify([row.MODEL, row.PART_NAME, row.PROBLEM_TYPE]);
export const number = value => value.toLocaleString('ru-RU');

export function currentShiftDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' })
    .format(new Date(now.getTime() - 91 * 60000));
}

const shiftCounts = () => ({ A: 0, B: 0, C: 0, unknown: 0 });

export function summarize(rows, configs, model = 'JELAND J6') {
  const shifts = shiftCounts();
  const parts = (model ? MODELS.filter(m => normalize(m) === normalize(model)) : MODELS)
    .flatMap(modelParts)
    .map(part => ({
      ...part,
      ...(configs[part.model]?.[part.baseId] ?? configs[part.baseId]),
      shifts: shiftCounts(),
      count: 0,
      mappedCount: 0,
      unmappedCount: 0,
      zones: new Map()
    }));

  const byName = new Map(parts.flatMap(part =>
    [part.name, ...part.aliases].map(name => [normalize(part.model) + '/' + normalize(name), part])
  ));

  const groups = new Map();
  const days = new Map();
  const unmapped = [];
  const relevantRows = [];
  let mapped = 0;

  for (const row of rows) {
    const key = mppKey(row);
    if (!groups.has(key)) groups.set(key, { key, row, count: 0, descriptions: new Set() });
    const group = groups.get(key);
    group.count++;
    if (row.PROBLEM_DESCRIPTION) group.descriptions.add(row.PROBLEM_DESCRIPTION);

    const crew = ['A', 'B', 'C'].includes(row.SHIFT) ? row.SHIFT : 'unknown';
    shifts[crew]++;
    const day = row.SHIFT_DATE || String(row.CREATION_TIME || '').slice(0, 10);
    if (day && ['A', 'B', 'C'].includes(row.SHIFT)) {
      if (!days.has(day)) days.set(day, { day, A: 0, B: 0, C: 0, count: 0 });
      days.get(day)[row.SHIFT]++;
      days.get(day).count++;
    }

    const part = byName.get(normalize(row.MODEL) + '/' + normalize(row.PART_NAME));

    // === ГЛАВНЫЙ ФИКС ===
    // Если детали (Батарея, Сиденье) НЕТ на фото, полностью её игнорируем
    if (!part) {
      continue;
    }

    part.count++;
    part.shifts[crew]++;
    relevantRows.push(row);

    const coord = normalizeZone(row.PROBLEM_COORDINATE);
    const match = /^([A-Z])([1-9]\d?)$/.exec(coord);

    // Если деталь ЕСТЬ на фото, но координаты нет — это "Вне бабочки"
    if (!match || match[1].charCodeAt(0) - 64 > part.columns || Number(match[2]) > part.rows) {
      part.unmappedCount++;
      unmapped.push(row);
      continue;
    }

    // Если всё ок — это "На бабочке"
    if (!part.zones.has(coord)) {
      part.zones.set(coord, { part, coord, count: 0, shifts: shiftCounts(), rows: [], types: new Map(), topType: null });
    }

    const zone = part.zones.get(coord);
    zone.count++;
    zone.shifts[crew]++;
    zone.rows.push(row);

    const type = row.PROBLEM_TYPE || 'Тип не указан';
    zone.types.set(type, (zone.types.get(type) || 0) + 1);
    if (zone.types.get(type) > (zone.types.get(zone.topType) || 0)) {
      zone.topType = type;
    }

    part.mappedCount++;
    mapped++;
  }

  return {
    parts: parts.sort(byCount),
    zones: parts.flatMap(part => [...part.zones.values()]).sort(byCount),
    top: [...groups.values()].sort(byCount).slice(0, 10),
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-14),
    shifts, mapped,
    unmapped,
    relevantRows,
    vins: new Set(rows.map(r => r.VIN).filter(Boolean)).size,
  };
}