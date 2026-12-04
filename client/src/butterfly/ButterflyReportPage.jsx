import React, { useEffect, useMemo, useState } from 'react';
import { summarize, number, mppKey, currentShiftDate } from './report';
import './report.css';

const api = '/api/butterfly-report';
const fields = [
  ['model', 'Модель', 'MODEL'], ['vin', 'VIN'], ['part', 'Деталь / BOM', 'PART_NAME'],
  ['defect', 'Тип дефекта', 'PROBLEM_TYPE'], ['post', 'Пост', 'POST_NAME'],
  ['checkpoint', 'Чекпойнт', 'CHECK_POINT'], ['category', 'Категория', 'CLASS'],
];
function defaults() {
  const today = currentShiftDate();
  const from = new Date(today + 'T12:00:00Z');
  from.setUTCDate(from.getUTCDate() - 13);
  return { model: 'JELAND J6', dateFrom: from.toISOString().slice(0, 10), dateTo: today };
}

async function json(path, options) {
  const response = await fetch(api + path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Сервер отчёта недоступен.');
  return data;
}

function Filters({ filters, change, apply, rows, categoryAvailable }) {
  const choices = useMemo(() => Object.fromEntries(fields.map(([key, , column]) => [
    key, column ? [...new Set(rows.map(row => row[column]).filter(Boolean))].sort() : [],
  ])), [rows]);
  return <details className="bf-filters"><summary>Фильтры отчёта</summary>
    <form onSubmit={event => { event.preventDefault(); apply(filters); }}>
      {fields.filter(([key]) => key !== 'category' || categoryAvailable).map(([key, label]) =>
        <label key={key}>{label}<input list={'bf-opt-' + key} value={filters[key] || ''} maxLength={250}
          placeholder={key === 'vin' ? 'VIN или его часть' : 'Любое значение'}
          onChange={e => change({ ...filters, [key]: e.target.value })} />
          <datalist id={'bf-opt-' + key}>{choices[key].map(v => <option key={v} value={v} />)}</datalist>
        </label>)}
      <label>Смена<select aria-label="Смена" value={filters.shift || ''} onChange={e => change({ ...filters, shift: e.target.value })}>
        <option value="">Все смены</option>{['A', 'B', 'C'].map(s => <option key={s}>{s}</option>)}</select></label>
      {[['dateFrom', 'Дата смены с'], ['dateTo', 'Дата смены по']].map(([key, label]) => <label key={key}>{label}
        <input type="date" value={filters[key] || ''} min={key === 'dateTo' ? filters.dateFrom : undefined}
          max={key === 'dateFrom' ? filters.dateTo : undefined} onChange={e => change({ ...filters, [key]: e.target.value })}/></label>)}
      <div><p>Дата смены по Москве начинается в 01:31. До 01:30 включительно продолжается предыдущая вечерняя смена.</p><button className="bf-primary">Применить</button> <button type="button" onClick={() => {
        const initial = defaults(); change(initial); apply(initial);
      }}>Сбросить</button></div>
    </form>
  </details>;
}

function GridEditor({ part, close, save }) {
  const [rows, setRows] = useState(part.rows);
  const [columns, setColumns] = useState(part.columns);
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await json('/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partId: part.id, password, rows: Number(rows), columns: Number(columns) }) });
      save(part.id, result);
    } catch (err) { setStatus(err.message); setBusy(false); }
  }
  return <form className="bf-editor" onSubmit={submit}><h3>Сетка · {part.name}</h3>
    <p>Размеры сохраняются для всех пользователей MBS.</p>
    <label>Столбцы<input type="number" min="1" max="26" value={columns} required onChange={e => setColumns(e.target.value)}/></label>
    <label>Строки<input type="number" min="1" max="40" value={rows} required onChange={e => setRows(e.target.value)}/></label>
    <label>Пароль редактирования<input type="password" autoComplete="off" required value={password} onChange={e => setPassword(e.target.value)}/></label>
    {status && <p role="alert">{status}</p>}<button className="bf-primary" disabled={busy}>Сохранить</button> <button type="button" disabled={busy} onClick={close}>Отмена</button>
  </form>;
}

function PartMap({ part, max, selected, choose }) {
  const style = { '--cols': part.columns, '--rows': part.rows };
  return <div className="bf-stage"><div className="bf-diagram" style={style}>
    <img src={'/butterfly/jeland-j6/' + part.image} alt={part.name + ', координатная сетка'}/>
    <div className="bf-xlabels" aria-hidden="true">{Array.from({ length: part.columns }, (_, i) => <span key={i}>{String.fromCharCode(65 + i)}</span>)}</div>
    <div className="bf-ylabels" aria-hidden="true">{Array.from({ length: part.rows }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
    <div className="bf-overlay">{[...part.zones.values()].map(zone => {
      const column = zone.coord.charCodeAt(0) - 64;
      const row = Number(zone.coord.slice(1));
      return <button key={zone.coord} aria-label={part.name + ', ' + zone.coord + ', дефектов ' + zone.count}
        aria-pressed={selected === zone.coord} title={zone.coord + ' · ' + zone.count}
        className={zone.count / max > 0.65 ? 'bf-hot' : 'bf-warm'}
        style={{ gridColumn: column, gridRow: row }} onClick={() => choose(zone)}>{zone.count}</button>;
    })}</div>
  </div></div>;
}

function ShiftCounts({ counts, label }) {
  return <div className="bf-crew-counts"><span>{label}</span>
    {['A', 'B', 'C'].map(s => <span key={s}>Смена {s} <b>{number(counts[s])}</b></span>)}
    {counts.unknown > 0 && <span>Без времени <b>{number(counts.unknown)}</b></span>}
  </div>;
}

function Trend({ days, shifts }) {
  const max = Math.max(1, ...days.map(d => d.count));
  return <section className="bf-panel"><h2>Динамика по сменам</h2>
    <ShiftCounts label="За выбранный период" counts={shifts}/>
    <p>Последние {days.length} сменных дат с записями</p>
    <div className="bf-bars">{days.map(day => <div key={day.day} title={day.day + ' · A ' + day.A + ' · B ' + day.B + ' · C ' + day.C}>
      <b>{day.count}</b><div className="bf-stack" style={{ height: (day.count / max * 100) + 'px' }}>
        {['A', 'B', 'C'].map(s => <i key={s} className={'bf-shift-' + s} style={{ flexGrow: day[s] }}/>)}</div><small>{day.day.slice(8)}.{day.day.slice(5, 7)}</small>
    </div>)}</div><div className="bf-legend">{['A', 'B', 'C'].map(s => <span key={s}><i className={'bf-shift-' + s}/>Смена {s}</span>)}</div>
  </section>;
}

const rowFields = [['CREATION_TIME', 'Дата и время'], ['SHIFT_DATE', 'Дата смены'], ['VIN', 'VIN'], ['MODEL', 'Модель'], ['PART_NAME', 'Деталь'],
  ['PROBLEM_COORDINATE', 'Зона'], ['PROBLEM_TYPE', 'Тип дефекта'], ['PROBLEM_DESCRIPTION', 'Описание'], ['POST_NAME', 'Пост'], ['SHIFT', 'Смена']];
function Records({ rows, title, reset }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / 25));
  const current = Math.min(page, pages - 1);
  return <section id="bf-records" className="bf-panel"><div className="bf-line"><h2>{title}</h2>
    {reset && <button onClick={reset}>Все записи</button>}</div><p>{number(rows.length)} записей</p>
    <div className="bf-scroll"><table><thead><tr>{rowFields.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
      <tbody>{rows.slice(current * 25, current * 25 + 25).map((row, i) => <tr key={i}>
        {rowFields.map(([key]) => <td key={key}>{row[key] || '—'}</td>)}</tr>)}</tbody></table></div>
    {pages > 1 && <div className="bf-pagination"><button disabled={!current} onClick={() => setPage(current - 1)}>Назад</button>
      <span>{current + 1} / {pages}</span><button disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Далее</button></div>}
  </section>;
}

function Report({ rows, configs, updateConfig, configWarning }) {
  const stats = useMemo(() => summarize(rows, configs), [rows, configs]);
  const [partId, setPartId] = useState('');
  const [selection, setSelection] = useState(null);
  const [editing, setEditing] = useState(false);
  const part = stats.parts.find(p => p.id === partId) || stats.parts[0];
  const zone = selection?.kind === 'zone' && part.zones.get(selection.key);
  function choosePart(id) { setPartId(id); setSelection(null); setEditing(false); }
  function chooseZone(zone) { choosePart(zone.part.id); setSelection({ kind: 'zone', key: zone.coord }); }
  function drill(next) {
    setSelection(next);
    document.getElementById('bf-records')?.scrollIntoView({ block: 'start' });
  }
  const mpp = selection?.kind === 'mpp' && stats.top.find(g => g.key === selection.key);
  let records = rows, title = 'Журнал дефектов';
  if (zone) { records = zone.rows; title = part.name + ' · зона ' + zone.coord; }
  if (mpp) { records = rows.filter(r => mppKey(r) === mpp.key); title = mpp.row.PART_NAME + ' · ' + (mpp.row.PROBLEM_TYPE || 'Тип не указан'); }
  if (selection?.kind === 'unmapped') { records = stats.unmapped; title = 'Дефекты вне карты'; }

  return <>
    <div className="bf-kpis">{[['Дефекты', rows.length], ['Автомобили с дефектами', stats.vins],
      ['Дефекты на карте', stats.mapped], ['Дефекты вне карты', stats.unmapped.length]].map(([label, n], i) =>
      <div key={label}><span>{label}</span><strong>{number(n)}</strong>{i === 3 && n > 0 && <button onClick={() => drill({ kind: 'unmapped' })}>Посмотреть записи</button>}</div>)}</div>
    <section className="bf-panel bf-map"><div className="bf-line"><div><h2>Карта повреждений</h2>
      <p>JELAND J6 · 12 деталей кузова</p></div><span className="bf-key"><i/>Количество дефектов в ячейке</span></div>
      {configWarning && <p className="bf-notice" role="status">{configWarning}</p>}
      <div className="bf-map-layout"><div className="bf-nav"><h3>Детали</h3>{stats.parts.map(p =>
        <button key={p.id} aria-pressed={p.id === part.id} onClick={() => choosePart(p.id)}>
          <span>{p.name}</span><b>{p.count}</b></button>)}</div>
        <div className="bf-figure"><div className="bf-line"><h3>{part.name}</h3><span>{part.columns} × {part.rows}</span></div>
          <PartMap part={part} max={stats.zones[0]?.count || 1} selected={zone?.coord} choose={chooseZone}/>
          <ShiftCounts label={zone ? 'Зона ' + zone.coord : part.name} counts={zone ? zone.shifts : part.shifts}/>
          <div className="bf-line bf-foot"><span>{zone ? 'Зона ' + zone.coord + ' · дефектов ' + zone.count : 'Зон с дефектами: ' + part.zones.size}</span>
            {zone && <button onClick={() => drill(selection)}>Записи зоны</button>}
            <button onClick={() => setEditing(!editing)}>Настроить сетку</button></div>
          {editing && <GridEditor key={part.id} part={part} close={() => setEditing(false)} save={(id, config) => {
            updateConfig(id, config); setEditing(false); setSelection(null);
          }}/>}
        </div>
        <div className="bf-ranking"><h3>Частые зоны</h3><p>Зона, основной дефект и количество записей</p>
          {stats.zones.slice(0, 5).map(z => <button key={z.part.id + z.coord} onClick={() => chooseZone(z)} aria-pressed={zone === z}>
            <span className="bf-tag">{z.coord}</span><span>{z.part.name}<small>{z.topType}</small></span><b>{z.count}</b>
          </button>)}{!stats.zones.length && <p>В выборке нет дефектов с координатой на схеме J6.</p>}</div>
      </div>
      {stats.unmapped.length > 0 && <p className="bf-note">Вне карты учтены записи без подходящей схемы, с пустой координатой или координатой за границей сетки.</p>}
    </section>
    <div className="bf-analysis"><Trend days={stats.days} shifts={stats.shifts}/><section className="bf-panel"><h2>Частые дефекты · MPP</h2><p>Топ-10 сочетаний модели, детали и типа дефекта</p>
      <div className="bf-scroll bf-top"><table><thead><tr><th>Деталь и модель</th><th>Дефект</th><th>Кол-во</th></tr></thead>
        <tbody>{stats.top.map(g => <tr key={g.key}><td><button onClick={() => drill({ kind: 'mpp', key: g.key })}>{g.row.PART_NAME}</button><small>{g.row.MODEL || 'Модель неизвестна'}</small></td>
          <td>{g.row.PROBLEM_TYPE || '—'}<small>{[...g.descriptions].slice(0, 2).join(' · ')}</small></td><td>{g.count}</td></tr>)}</tbody></table></div></section></div>
    <Records key={JSON.stringify([partId, selection])} rows={records} title={title} reset={selection && (() => setSelection(null))}/>
  </>;
}

export default function ButterflyReportPage() {
  const [filters, setFilters] = useState(defaults);
  const [applied, setApplied] = useState(filters);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [configs, setConfigs] = useState({});
  const [configWarning, setConfigWarning] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    setData(null); setError(''); setConfigWarning('');
    const q = new URLSearchParams(Object.entries(applied).filter(([, value]) => value));
    const config = json('/config', opts).catch(err => ({ warning: err.message }));
    Promise.all([json('/data?' + q, opts), config]).then(([result, config]) => {
      if (controller.signal.aborted) return;
      setConfigs(config.warning ? {} : config);
      setConfigWarning(config.warning || '');
      setData(result);
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [applied]);

  return <div className="bf"><header className="bf-header"><div><h1>Butterfly Quality Report</h1>
    <p>{applied.model || 'Все модели'}<span> / </span>{applied.shift ? 'Смена ' + applied.shift : 'Все смены'} · {applied.dateFrom || 'Начало периода'} — {applied.dateTo || 'Текущая дата'}</p></div>
    <button onClick={() => setApplied({ ...applied })}>↻ Обновить</button></header>
    <Filters filters={filters} change={setFilters} apply={f => setApplied({ ...f })} rows={data?.rows || []} categoryAvailable={data?.categoryAvailable !== false}/>
    {error ? <section className="bf-panel" role="alert"><h2>Отчёт недоступен</h2><p>{error}</p></section>
      : !data ? <section className="bf-panel" role="status">Загрузка отчёта…</section>
      : <>{!data.rows.length && <section className="bf-panel" role="status"><h2>Дефектов не найдено</h2><p>Проверьте период и значения фильтров.</p></section>}
      <Report rows={data.rows} configs={configs} configWarning={configWarning} updateConfig={(id, config) => setConfigs(prev => ({ ...prev, [id]: config }))}/></>}
  </div>;
}
