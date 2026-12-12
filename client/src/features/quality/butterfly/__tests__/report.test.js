import { summarize, currentShiftDate } from '../report';

const row = (coord, type = 'Скол', description = '') => ({
  MODEL: 'JELAND J6', PART_NAME: 'Боковина ЛВ', PROBLEM_COORDINATE: coord,
  PROBLEM_TYPE: type, PROBLEM_DESCRIPTION: description, VIN: 'DEMO',
});

test('сетка учитывает модель, псевдоним детали и сохранённые границы', () => {
  const rows = [row(' c18 '), row(null), row('Z9'), row('C0'), { ...row('C18'), MODEL: 'Другая модель' }];
  const stats = summarize(rows, {});
  expect(stats.mapped).toBe(1);
  expect(stats.unmapped).toEqual(rows.slice(1, 4));
  expect(stats.zones[0].coord).toBe('C18');
  expect(stats.zones[0].part.count).toBe(4);
  expect(summarize(rows, { 'side-left': { columns: 20, rows: 17 } }).mapped).toBe(0);
});

test('зона показывает частый тип дефекта и сохраняет все исходные записи', () => {
  const rows = [row('B2', 'Вмятина'), row('B2', 'Скол', 'Кромка'), row('B2', 'Скол', 'Стык')];
  const stats = summarize(rows, {});
  expect(stats.zones[0].topType).toBe('Скол');
  expect(stats.zones[0].rows).toEqual(rows);
  expect(stats.vins).toBe(1);
  expect(stats.top[0].count).toBe(2);
  expect([...stats.top[0].descriptions]).toEqual(['Кромка', 'Стык']);
});

test('после полуночи учитывает вечернюю смену предыдущей даты и отдельно считает дефекты вне карты', () => {
  const shared = { ...row('C18'), CREATION_TIME: '2026-11-23 00:45:00', SHIFT_DATE: '2026-11-22', SHIFT: 'B' };
  const stats = summarize([shared, { ...shared, PROBLEM_COORDINATE: null },
    { ...shared, SHIFT_DATE: '2026-11-23', CREATION_TIME: '2026-11-23 01:31:00', SHIFT: 'C' }], {});
  expect(stats.shifts).toEqual({ A: 0, B: 2, C: 1, unknown: 0 });
  expect(stats.parts[0].shifts).toEqual(stats.shifts);
  expect(stats.zones[0].shifts).toEqual({ A: 0, B: 1, C: 1, unknown: 0 });
  expect(stats.days.map(d => [d.day, d.B, d.C])).toEqual([['2026-11-22', 2, 0], ['2026-11-23', 0, 1]]);
});

test('выбирает дату текущей смены по Москве на границе сменного дня и года', () => {
  expect(currentShiftDate(new Date('2027-01-01T01:30:59+03:00'))).toBe('2026-12-31');
  expect(currentShiftDate(new Date('2027-01-01T01:31:00+03:00'))).toBe('2027-01-01');
});
