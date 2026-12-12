import React, { useEffect, useMemo, useState } from 'react';
import { summarize, number, currentShiftDate } from './report';
import { MODELS } from './parts';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  ResponsiveContainer, LabelList,
} from 'recharts';
import './report.css';

const api = '/api/butterfly-report';
const fields = [
  ['model', 'Модель', 'MODEL'], ['vin', 'VIN'], ['part', 'Деталь / BOM', 'PART_NAME'],
  ['defect', 'Тип дефекта', 'PROBLEM_TYPE'], ['post', 'Пост', 'POST_NAME'],
  ['checkpoint', 'Чекпойнт', 'CHECK_POINT']
];

function defaults() {
  const today = currentShiftDate();

  const from = new Date(today + 'T12:00:00Z');
  from.setUTCDate(from.getUTCDate() - 13);

  return {
    model: MODELS[0],
    dateFrom: from.toISOString().slice(0, 10),
    dateTo: today
  };
}

async function json(path, options) {
  const response = await fetch(api + path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Сервер отчёта недоступен.');
  return data;
}

function Filters({ filters, change, apply, rows }) {
  const choices = useMemo(() => Object.fromEntries(
    fields.map(([key, , column]) => [
      key,
      column
        ? [...new Set(rows.map(row => row[column]).filter(Boolean))].sort()
        : []
    ])
  ), [rows]);

  return (
    <details className="bf-filters">
      <summary>Фильтры отчёта</summary>

      <form onSubmit={event => {
        event.preventDefault();
        apply(filters);
      }}>

        {fields.map(([key, label]) => (
          <label key={key}>
            {label}

            {key === 'model' ? (
              <select
                value={filters.model || MODELS[0]}
                onChange={e => change({ ...filters, model: e.target.value })}
              >
                {MODELS.map(model => (
                  <option key={model} value={model}>{model}</option>
                ))}
              </select>
            ) : (
              <>
                <input
                  list={'bf-opt-' + key}
                  value={filters[key] || ''}
                  maxLength={250}
                  placeholder={key === 'vin' ? 'VIN или его часть' : 'Любое значение'}
                  onChange={e => change({ ...filters, [key]: e.target.value })}
                />
                <datalist id={'bf-opt-' + key}>
                  {choices[key].map(value => (
                    <option key={value} value={value} />
                  ))}
                </datalist>
              </>
            )}
          </label>
        ))}

        <label>
          Смена
          <select
            value={filters.shift || ''}
            onChange={e => change({ ...filters, shift: e.target.value })}
          >
            <option value="">Все смены</option>
            {['A', 'B', 'C'].map(s => <option key={s}>{s}</option>)}
          </select>
        </label>

        {[
          ['dateFrom', 'Дата с'],
          ['dateTo', 'Дата по']
        ].map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="date"
              value={filters[key] || ''}
              min={key === 'dateTo' ? filters.dateFrom : undefined}
              max={key === 'dateFrom' ? filters.dateTo : undefined}
              onChange={e => change({ ...filters, [key]: e.target.value })}
            />
          </label>
        ))}

        <div>
          <button className="bf-primary">Применить</button>
          <button
            type="button"
            onClick={() => {
              const initial = defaults();
              change(initial);
              apply(initial);
            }}
          >
            Сбросить
          </button>
        </div>
      </form>
    </details>
  );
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
        body: JSON.stringify({ model: part.model, partId: part.baseId, password, rows: Number(rows), columns: Number(columns) }) });
      save(part.baseId, result);
    } catch (err) { setStatus(err.message); setBusy(false); }
  }

  return (
    <form className="bf-editor" onSubmit={submit}>
      <h3>Сетка · {part.name}</h3>
      <p>Размеры сохраняются для всех пользователей MBS.</p>
      <label>Столбцы<input type="number" min="1" max="26" value={columns} required onChange={e => setColumns(e.target.value)}/></label>
      <label>Строки<input type="number" min="1" max="40" value={rows} required onChange={e => setRows(e.target.value)}/></label>
      <label>Пароль редактирования<input type="password" autoComplete="off" required value={password} onChange={e => setPassword(e.target.value)}/></label>
      {status && <p role="alert">{status}</p>}
      <button className="bf-primary" disabled={busy}>Сохранить</button> <button type="button" disabled={busy} onClick={close}>Отмена</button>
    </form>
  );
}

function PartMap({ part, max, selected, choose }) {
  const style = { '--cols': part.columns, '--rows': part.rows };
  return <div className="bf-stage"><div className="bf-diagram" style={style}>
    <img src={part.image} alt={part.name + ', координатная сетка'}/>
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

const colors = { A: '#F59E0B', B: '#10B981', C: '#6EE7B7' };

function processRowsForTrend(rows) {
  const months = {};
  const weeks = {};
  const days = {};

  rows.forEach(row => {
    if (!row.CREATION_TIME || !['A', 'B', 'C'].includes(row.SHIFT)) return;
    const d = new Date(row.SHIFT_DATE ? row.SHIFT_DATE + 'T12:00:00' : row.CREATION_TIME);
    if (isNaN(d)) return;

    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dayStr = String(d.getDate()).padStart(2, '0');

    const monthKey = `${y}-${m}`;
    const dayKey = `${y}-${m}-${dayStr}`;

    const onejan = new Date(y, 0, 1);
    const weekNum = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
    const weekKey = `${y}-W${String(weekNum).padStart(2, '0')}`;

    const add = (obj, key, label) => {
      if (!obj[key]) obj[key] = { key, label, A: 0, B: 0, C: 0, total: 0 };
      obj[key][row.SHIFT]++;
      obj[key].total++;
    };

    add(months, monthKey, `${m}'${y.toString().slice(2)}`);
    add(weeks, weekKey, `W${weekNum}`);
    add(days, dayKey, `${dayStr}.${m}`);
  });

  const sortFn = (a, b) => a.key.localeCompare(b.key);

  return {
    months: Object.values(months).sort(sortFn).slice(-3),
    weeks: Object.values(weeks).sort(sortFn).slice(-4),
    days: Object.values(days).sort(sortFn).slice(-14),
  };
}

function Trend({ rows }) {
  const data = useMemo(() => processRowsForTrend(rows), [rows]);

  const renderSection = (title, points) => {
    if (!points.length) return (
      <div className="bf-trend-panel">
        <h3>{title}</h3>
        <p style={{ color: '#6B7280', textAlign: 'center', marginTop: 50 }}>Нет данных</p>
      </div>
    );

    const displayData = points.map(p => {
      const cVal = Number(p.C) || 0;
      return {
        ...p,
        C: cVal > 0 ? cVal : 0.001,
      };
    });

    return (
      <div className="bf-trend-panel">
        <h3>{title}</h3>

        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={displayData} margin={{ top: 20, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 10 }}
              interval={0}
              minTickGap={0}
              height={30}
              tickMargin={6}
            />
            <YAxis domain={[0, 'auto']} tick={{ fontSize: 10 }} allowDecimals={false} width={30} />
            <Bar dataKey="A" stackId="s" fill={colors.A} barSize={22} />
            <Bar dataKey="B" stackId="s" fill={colors.B} barSize={22} />
            <Bar dataKey="C" stackId="s" fill={colors.C} barSize={22} radius={[4, 4, 0, 0]}>
              <LabelList
                dataKey="total"
                position="top"
                style={{ fontSize: 10, fontWeight: 700, fill: '#111827' }}
                formatter={(v) => (v !== null && v !== undefined && v > 0 ? v : '')}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>

        <table className="bf-trend-table">
          <thead>
            <tr>
              <th>Смена</th>
              {points.map((p, i) => <th key={i}>{p.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {['A', 'B', 'C'].map(shift => (
              <tr key={shift}>
                <td style={{ color: colors[shift] }}>{shift}</td>
                {points.map((p, i) => <td key={i}>{p[shift] || '—'}</td>)}
              </tr>
            ))}
            <tr className="bf-trend-total">
              <td>Всего</td>
              {points.map((p, i) => <td key={i}>{p.total}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="bf-trend-grid">
      {renderSection('📅 3 месяца', data.months)}
      {renderSection('📆 4 недели', data.weeks)}
      {renderSection('📊 14 дней', data.days)}
    </div>
  );
}

const rowFields = [['CREATION_TIME', 'Дата и время'], ['VIN', 'VIN'], ['MODEL', 'Модель'], ['PART_NAME', 'Деталь'],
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

function Report({ model, rows, configs, updateConfig, configWarning, carsCount }) {
  const stats = useMemo(() => summarize(rows, configs, model), [rows, configs, model]);
  const [partId, setPartId] = useState('');
  const [selection, setSelection] = useState(null);
  const [editing, setEditing] = useState(false);

  const part = stats.parts.find(p => p.id === partId) || stats.parts[0];
  const zone = selection?.kind === 'zone' && part?.zones.get(selection.key);

  function choosePart(id) { setPartId(id); setSelection(null); setEditing(false); }
  function chooseZone(zone) { choosePart(zone.part.id); setSelection({ kind: 'zone', key: zone.coord }); }

  function drill(next) {
    setSelection(next);
    document.getElementById('bf-records')?.scrollIntoView({ block: 'start' });
  }

  // === ДОПОЛНИТЕЛЬНАЯ ЗАЩИТА ОТ МУСОРА ===
  const validPartNames = new Set(stats.parts.flatMap(p => [p.name, ...p.aliases].map(n => n.toLowerCase().trim())));
  const strictUnmapped = stats.unmapped.filter(r => validPartNames.has(String(r.PART_NAME).toLowerCase().trim()));

  let records = stats.relevantRows || [], title = 'Журнал дефектов';
  if (zone) { records = zone.rows; title = part.name + ' · зона ' + zone.coord; }
  if (selection?.kind === 'unmapped') { records = strictUnmapped; title = 'Дефекты вне бабочки'; }

  return <>
    <div className="bf-kpis">
      {[
        ['Дефекты на бабочке', stats.mapped, false],
        ['Дефекты вне бабочки', strictUnmapped.length, true],
        ['Авто с дефектами', stats.vins, false],
        ['Авто, прошедшие CP72', carsCount, false]
      ].map(([label, n, showBtn]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{number(n)}</strong>
          {showBtn && n > 0 && (
            <button onClick={() => drill({ kind: 'unmapped' })}>Посмотреть записи</button>
          )}
        </div>
      ))}
    </div>

    <section className="bf-panel bf-map">
      <div className="bf-line">
        <div>
          <h2>Карта повреждений</h2>
          <p>{model || 'Все модели'} · схем деталей: {stats.parts.length}</p>
        </div>
        <span className="bf-key"><i/>Количество дефектов в ячейке</span>
      </div>
      {configWarning && <p className="bf-notice" role="status">{configWarning}</p>}

      {part && (
        <div className="bf-map-layout">
          <div className="bf-nav" style={{ maxHeight: '650px', overflowY: 'auto', paddingRight: '4px' }}>
            <h3>Детали</h3>
            {stats.parts.map(p =>
              <button key={p.id} aria-pressed={p.id === part.id} onClick={() => choosePart(p.id)}
                style={{ whiteSpace: 'normal', textAlign: 'left', wordBreak: 'break-word', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ flex: 1 }}>{!model && p.model + ' · '}{p.name}</span>
                <b style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0 }}>
                  {/* Зеленая цифра - на карте. Оранжевая - вне карты */}
                  <span style={{ color: '#10B981' }} title="Дефекты на карте">{p.mappedCount}</span>
                  {p.unmappedCount > 0 && (
                    <span style={{ color: '#F59E0B', fontSize: '11px', fontWeight: 'normal' }} title="Дефекты вне карты (без координат)">
                      (+{p.unmappedCount})
                    </span>
                  )}
                </b>
              </button>
            )}
          </div>

          <div className="bf-figure">
            <div className="bf-line"><h3>{part.name}</h3><span>{part.columns} × {part.rows}</span></div>
            <PartMap part={part} max={stats.zones[0]?.count || 1} selected={zone?.coord} choose={chooseZone}/>
            <div className="bf-line bf-foot">
              <span>{zone ? 'Зона ' + zone.coord + ' · дефектов ' + zone.count : 'Зон с дефектами: ' + part.zones.size}</span>
              {zone && <button onClick={() => drill(selection)}>Записи зоны</button>}
              <button onClick={() => setEditing(!editing)}>Настроить сетку</button>
            </div>
            {editing && <GridEditor key={part.id} part={part} close={() => setEditing(false)} save={(id, config) => {
              updateConfig(part.model, id, config); setEditing(false); setSelection(null);
            }}/>}
          </div>

          <div className="bf-ranking">
            <h3>Частые зоны</h3>
            <p>Зона, основной дефект и количество записей</p>
            {stats.zones.slice(0, 5).map(z =>
              <button key={z.part.id + z.coord} onClick={() => chooseZone(z)} aria-pressed={zone === z}>
                <span className="bf-tag">{z.coord}</span>
                <span>{z.part.name}<small>{z.topType}</small></span>
                <b>{z.count}</b>
              </button>
            )}
            {!stats.zones.length && <p>В выборке нет дефектов с координатой на выбранных схемах.</p>}
          </div>
        </div>
      )}
      {strictUnmapped.length > 0 && (
        <p className="bf-note">
          Вне бабочки учтены записи, у которых не найдена деталь, либо отсутствует/некорректна координата (например, пустая строка).
        </p>
      )}
    </section>

    <Trend rows={rows} />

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
    const requested = MODELS.filter(m => !applied.model || m === applied.model.trim().toUpperCase());

    const config = Promise.all(requested.map(async model => [model,
      await json('/config?model=' + encodeURIComponent(model), opts).catch(err => ({ warning: err.message }))]));

    Promise.all([json('/data?' + q, opts), config]).then(([result, config]) => {
      if (controller.signal.aborted) return;
      setConfigs(Object.fromEntries(config));
      setConfigWarning(config.filter(([, value]) => value.warning).map(([m]) => m + ': заводская сетка').join('; '));
      setData(result);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });

    return () => controller.abort();
  }, [applied]);

  return (
    <div className="bf">
      <header className="bf-header">
        <div>
          <h1>Butterfly Quality Report</h1>
          <p>{applied.model || 'Все модели'}<span> / </span>{applied.dateFrom || 'Начало периода'} — {applied.dateTo || 'Текущая дата'}</p>
        </div>
        <button onClick={() => setApplied({ ...applied })}>↻ Обновить</button>
      </header>

      <Filters filters={filters} change={setFilters} apply={f => setApplied({ ...f })} rows={data?.rows || []}/>

      {error ? <section className="bf-panel" role="alert"><h2>Отчёт недоступен</h2><p>{error}</p></section>
        : !data ? <section className="bf-panel" role="status">Загрузка отчёта…</section>
        : <>
            {!data.rows.length && <section className="bf-panel" role="status"><h2>Дефектов не найдено</h2><p>Проверьте период и значения фильтров.</p></section>}
            <Report
              model={applied.model}
              rows={data.rows}
              configs={configs}
              configWarning={configWarning}
              carsCount={data.carsCount || 0}
              updateConfig={(model, id, config) => setConfigs(prev => ({ ...prev, [model]: { ...prev[model], [id]: config } }))}
            />
          </>
      }
    </div>
  );
}