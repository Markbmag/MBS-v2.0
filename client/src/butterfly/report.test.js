import { summarize } from './report';

const row = (coord, type = 'Скол', description = '') => ({
  MODEL: 'JELAND J6', PART_NAME: 'Боковина ЛВ', PROBLEM_COORDINATE: coord,
  PROBLEM_TYPE: type, PROBLEM_DESCRIPTION: description, VIN: 'DEMO',
});

test('сетка учитывает модель, псевдоним детали и сохранённые границы', () => {
  const rows = [row(' c18 '), row(null), row('Z9'), row('C0'), { ...row('C18'), MODEL: 'Другая модель' }];
  const stats = summarize(rows, {});
  expect(stats.mapped).toBe(1);
  expect(stats.unmapped).toHaveLength(4);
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
