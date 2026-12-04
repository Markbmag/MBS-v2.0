import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import './idms-analytics.css';

const UNITS = [
  { value: 'minutes', label: 'минут' },
  { value: 'hours', label: 'часов' },
  { value: 'days', label: 'дней' },
  { value: 'weeks', label: 'недель' },
  { value: 'months', label: 'месяцев' },
];

const PROCESS_RESULT = {
  1: 'Возврат на доработку',
  2: 'Согласовано',
  3: 'Отклонено',
  6: 'В подготовке',
  7: 'Подготовка завершена',
  9: 'Частичная допоставка',
  11: 'Полная допоставка',
};

const WORKFLOW_STATUS = {
  '-2': 'Отклонена',
  '-1': 'Аннулирована',
  3: 'Аудит представителя',
  4: 'Аудит отдела поддержки',
  5: 'Возврат',
  10: 'Подтверждение завода',
};

const CLAIM_STATUS = { 1: 'Открыта', 2: 'Закрыта' };

// ---------------------------------------------------------------- helpers

function pad2(n) { return String(n).padStart(2, '0'); }

function isoLocal(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function fmtNum(n) {
  if (n === null || n === undefined) return '0';
  return Number(n).toLocaleString('ru-RU');
}

function fmtRate(v) {
  const n = Number(v || 0);
  return n.toFixed(1).replace('.', ',') + '%';
}

function fmtDateTime(ms) {
  if (!ms) return '—';
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtIso(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtDateOnly(iso) {
  if (!iso) return '—';
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('ru-RU');
}

function fmtDuration(ms) {
  if (ms === null || ms === undefined) return '—';
  const s = Math.round(Number(ms) / 1000);
  if (s < 60) return s + ' с';
  return Math.floor(s / 60) + ' мин ' + (s % 60) + ' с';
}

function fmtBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return n + ' Б';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace('.', ',') + ' КБ';
  return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';
}

function unitPlural(unit, value) {
  if (unit === 'minutes') return value === 1 ? 'минуту' : (value < 5 ? 'минуты' : 'минут');
  if (unit === 'hours') return value === 1 ? 'час' : (value < 5 ? 'часа' : 'часов');
  if (unit === 'days') return value === 1 ? 'день' : (value < 5 ? 'дня' : 'дней');
  if (unit === 'weeks') return value === 1 ? 'неделю' : (value < 5 ? 'недели' : 'недель');
  if (unit === 'months') return value === 1 ? 'месяц' : (value < 5 ? 'месяца' : 'месяцев');
  return unit;
}

async function apiGet(path) {
  const r = await fetch(path, { headers: { Accept: 'application/json' } });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  if (!r.ok) throw new Error((json && json.error) ? json.error : ('HTTP ' + r.status));
  return json;
}

async function apiSend(path, method, body) {
  const r = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  if (!r.ok) throw new Error((json && json.error) ? json.error : ('HTTP ' + r.status));
  return json;
}

function buildPeriod(preset, customFrom, customTo) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case 'today': { const t = isoLocal(now); return { from: t, to: t }; }
    case 'yesterday': { const d = new Date(y, m, now.getDate() - 1); const t = isoLocal(d); return { from: t, to: t }; }
    case '7d': { const f = new Date(y, m, now.getDate() - 6); return { from: isoLocal(f), to: isoLocal(now) }; }
    case '30d': { const f = new Date(y, m, now.getDate() - 29); return { from: isoLocal(f), to: isoLocal(now) }; }
    case 'month': { const f = new Date(y, m, 1); return { from: isoLocal(f), to: isoLocal(now) }; }
    case 'prevMonth': { const f = new Date(y, m - 1, 1); const l = new Date(y, m, 0); return { from: isoLocal(f), to: isoLocal(l) }; }
    case 'custom': return { from: customFrom || '', to: customTo || '' };
    default: return { from: '', to: '' };
  }
}

function periodQs(period) {
  const qs = new URLSearchParams();
  if (period.from) qs.set('from', period.from);
  if (period.to) qs.set('to', period.to);
  return qs.toString();
}

function runStatusTag(status) {
  if (status === 'ok') return <span className="tag ok">успешно</span>;
  if (status === 'running') return <span className="tag warn">выполняется</span>;
  if (status === 'error') return <span className="tag err">ошибка</span>;
  return <span className="tag muted">{status || '—'}</span>;
}

// ---------------------------------------------------------------- components

function StatusStrip({ status }) {
  const schedule = (status && status.schedule) || {};
  const lastRun = status && status.lastRun;
  const running = status && status.running;
  const lastText = lastRun ? fmtIso(lastRun.startedAt) : '—';
  const lastStatus = lastRun ? lastRun.status : null;
  return (
    <div className="status-strip">
      <div className="status-item">
        <div className="label">Последняя синхронизация</div>
        <div className="value">{lastText}</div>
        <div className="hint">{runStatusTag(lastStatus)}</div>
      </div>
      <div className="status-item">
        <div className="label">Следующая проверка</div>
        <div className="value">{schedule.enabled ? (schedule.cron ? 'cron '+schedule.cron : fmtDateTime(schedule.nextRunAt)) : 'выключена'}</div>
        <div className="hint">
          {schedule.enabled
            ? schedule.cron ? 'расписание сервера' : `каждые ${schedule.value} ${unitPlural(schedule.unit, schedule.value)}`
            : 'автосбор отключён'}
        </div>
      </div>
      <div className="status-item">
        <div className="label">Заявок в базе</div>
        <div className="value">{status ? fmtNum(status.claims) : '—'}</div>
      </div>
      <div className="status-item">
        <div className="label">Состояние сбора</div>
        <div className="value">{running ? 'выполняется…' : 'ожидание'}</div>
      </div>
    </div>
  );
}

function PersonCard({ person, accent }) {
  const total = Number(person.total || 0);
  const approved = Number(person.approved || 0);
  const b = person.breakdown || {};
  const returned = Number(b.returned || 0);
  const rejected = Number(b.rejected || 0);
  const noResult = Number(b.noResult || 0);
  const pct = (v) => (total > 0 ? (v * 100 / total) : 0);
  const rows = [
    ['Согласовано (Agreed)', b.agreed, true],
    ['Полная допоставка', b.totalSupp, true],
    ['Частичная допоставка', b.partialSupp, true],
    ['Подготовка завершена', b.prepFinished, true],
    ['В подготовке', b.preparing, true],
    ['Возврат на доработку', b.returned, false],
    ['Отклонено', b.rejected, false],
    ['Без результата', b.noResult, false],
  ];
  return (
    <div className="card person" style={{ '--accent': accent }}>
      <div className="person-head">
        <div>
          <div className="person-name">{person.displayName}</div>
          <div className="person-idms">{person.idmsName}</div>
        </div>
        <div className="person-rate">одобрено {fmtRate(person.approvalRate)}</div>
      </div>
      <div className="person-body">
        <div className="metric">
          <div className="m-label">Занесено всего</div>
          <div className="m-value">{fmtNum(total)}</div>
        </div>
        <div className="metric">
          <div className="m-label">Одобрено</div>
          <div className="m-value green">{fmtNum(approved)}</div>
        </div>
      </div>
      <div className="bar" title="Структура заявок">
        <span className="seg-approved" style={{ width: pct(approved) + '%' }} />
        <span className="seg-returned" style={{ width: pct(returned) + '%' }} />
        <span className="seg-rejected" style={{ width: pct(rejected) + '%' }} />
        <span className="seg-none" style={{ width: pct(noResult) + '%' }} />
      </div>
      <div className="legend">
        <span className="chip"><i className="sw" style={{ background: '#16a34a' }} />Одобрено</span>
        <span className="chip"><i className="sw" style={{ background: '#f59e0b' }} />Возврат</span>
        <span className="chip"><i className="sw" style={{ background: '#dc2626' }} />Отклонено</span>
        <span className="chip"><i className="sw" style={{ background: '#cbd5e1' }} />Без результата</span>
      </div>
      <div className="breakdown">
        {rows.map(([label, value, positive]) => (
          <div className="row" key={label}>
            <span>{label}</span>
            <b style={positive ? { color: value ? 'var(--green)' : undefined } : undefined}>{fmtNum(value)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function Donut({ totals }) {
  const total = Number((totals && totals.total) || 0);
  const approved = Number((totals && totals.approved) || 0);
  const b = (totals && totals.breakdown) || {};
  const returned = Number(b.returned || 0);
  const rejected = Number(b.rejected || 0);
  const rest = Math.max(0, total - approved - returned - rejected);
  const segments = [
    { value: approved, color: '#16a34a', label: 'Одобрено' },
    { value: returned, color: '#f59e0b', label: 'Возврат' },
    { value: rejected, color: '#dc2626', label: 'Отклонено' },
    { value: rest, color: '#cbd5e1', label: 'Без результата' },
  ];
  const R = 54;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="donut-wrap">
      <svg className="donut" viewBox="0 0 140 140" role="img" aria-label="Общая структура заявок">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#eef2f7" strokeWidth="16" />
        {segments.map((s, i) => {
          const frac = total > 0 ? s.value / total : 0;
          const len = frac * C;
          const dash = `${len} ${C - len}`;
          const off = -offset;
          offset += len;
          if (len <= 0) return null;
          return (
            <circle
              key={i}
              cx="70" cy="70" r={R} fill="none"
              stroke={s.color} strokeWidth="16"
              strokeDasharray={dash} strokeDashoffset={off}
              transform="rotate(-90 70 70)"
            />
          );
        })}
      </svg>
      <div className="donut-center">
        <b>{fmtRate(totals ? totals.approvalRate : 0)}</b>
        <span>одобрено</span>
      </div>
    </div>
  );
}

function SummaryCard({ totals, periodLabel }) {
  if (!totals) return null;
  const approved = Number(totals.approved || 0);
  const b = totals.breakdown || {};
  const returned = Number(b.returned || 0);
  const rejected = Number(b.rejected || 0);
  const cells = [
    { label: 'Занесено всего', value: fmtNum(totals.total), cls: '' },
    { label: 'Одобрено', value: fmtNum(approved), cls: 'green' },
    { label: 'Средний % одобрения', value: fmtRate(totals.approvalRate), cls: '' },
  ];
  return (
    <div className="card summary-card">
      <Donut totals={totals} />
      <div className="summary-info">
        <div className="summary-title">Общий итог · {periodLabel}</div>
        <div className="summary-metrics">
          {cells.map((c) => (
            <div className="metric" key={c.label}>
              <div className="m-label">{c.label}</div>
              <div className={'m-value ' + c.cls}>{c.value}</div>
            </div>
          ))}
        </div>
        <div className="legend">
          <span className="chip"><i className="sw" style={{ background: '#16a34a' }} />Одобрено — <b>{fmtNum(approved)}</b></span>
          <span className="chip"><i className="sw" style={{ background: '#f59e0b' }} />Возврат — <b>{fmtNum(returned)}</b></span>
          <span className="chip"><i className="sw" style={{ background: '#dc2626' }} />Отклонено — <b>{fmtNum(rejected)}</b></span>
          <span className="chip"><i className="sw" style={{ background: '#cbd5e1' }} />Без результата — <b>{fmtNum(Math.max(0, Number(totals.total || 0) - approved - returned - rejected))}</b></span>
        </div>
      </div>
    </div>
  );
}

function ScheduleCard({ form, setForm, onSave, onRun, onQuick, busy, schedule }) {
  const up = (patch) => { setForm((f) => ({ ...f, ...patch })); };
  return (
    <div className="card">
      <h2 className="card-title">Частота проверки</h2>
      <div className="settings-row">
        <label>Проверять каждые</label>
        <input
          className="input-num"
          type="number"
          min="1"
          max="500000"
          value={form.value}
          onChange={(e) => up({ value: e.target.value })}
        />
        <select value={form.unit} onChange={(e) => up({ unit: e.target.value })}>
          {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
        <label className="checkbox">
          <input type="checkbox" checked={form.enabled} onChange={(e) => up({ enabled: e.target.checked })} />
          Автоматический сбор
        </label>
      </div>
      <div className="quick" style={{ marginTop: 10 }}>
        <button className="btn small ghost" onClick={() => onQuick(1, 'hours')}>1 час</button>
        <button className="btn small ghost" onClick={() => onQuick(1, 'days')}>1 день</button>
        <button className="btn small ghost" onClick={() => onQuick(1, 'weeks')}>1 неделя</button>
        <button className="btn small ghost" onClick={() => onQuick(1, 'months')}>1 месяц</button>
      </div>
      <div className="hint-line">
        Следующая проверка: <b>{schedule && schedule.enabled ? (schedule.cron ? 'cron '+schedule.cron : fmtDateTime(schedule.nextRunAt)) : 'автосбор выключен'}</b>
        {schedule && schedule.enabled && !schedule.cron ? ` (каждые ${schedule.value} ${unitPlural(schedule.unit, schedule.value)})` : ''}
      </div>
      <div className="settings-row" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={onSave} disabled={busy}>Сохранить настройки</button>
        <button className="btn" onClick={onRun} disabled={busy}>Проверить IDMS сейчас</button>
      </div>
    </div>
  );
}

function RunsTable({ runs }) {
  return (
    <div className="card">
      <h2 className="card-title">История проверок</h2>
      {(!runs || runs.length === 0) ? (
        <div className="empty">Проверок пока не было.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Дата и время</th>
                <th>Тип</th>
                <th>Статус</th>
                <th>Заявок</th>
                <th>Новых</th>
                <th>Обновлено</th>
                <th>Длительность</th>
                <th>Сообщение</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{fmtIso(r.startedAt)}</td>
                  <td>{r.trigger === 'manual' ? 'вручную' : (r.trigger === 'startup' ? 'при запуске' : 'по расписанию')}</td>
                  <td>{runStatusTag(r.status)}</td>
                  <td>{r.totalFetched === null || r.totalFetched === undefined ? '—' : fmtNum(r.totalFetched)}</td>
                  <td>{r.newClaims === null || r.newClaims === undefined ? '—' : fmtNum(r.newClaims)}</td>
                  <td>{r.updatedClaims === null || r.updatedClaims === undefined ? '—' : fmtNum(r.updatedClaims)}</td>
                  <td className="nowrap">{fmtDuration(r.durationMs)}</td>
                  <td className="desc">{r.message || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function shortName(name) {
  const s = String(name || '');
  return s.length > 26 ? s.slice(0, 23) + '…' : s;
}

function AttachmentsCell({ items }) {
  if (!items || items.length === 0) return '—';
  return (
    <div className="att-links">
      {items.map((a) => (
        <a
          key={a.fileId}
          className="att-link"
          title={a.fileName}
          href={'/api/idms/attachments/download?fileId=' + encodeURIComponent(a.fileId)}
        >
          {shortName(a.fileName)}
        </a>
      ))}

    </div>
  );
}

const SORT_OPTIONS = [
  ['claim_date', 'Дата'],
  ['application_no', 'Application No.'],
  ['applicant', 'Сотрудник'],
  ['model_code', 'Модель'],
  ['part_no', 'Part No.'],
  ['quantity', 'Кол-во'],
  ['process_result', 'Process result'],
  ['status', 'Статус'],
  ['claim_status', 'Claim Status'],
  ['approved', 'Одобрено'],
  ['create_time', 'Занесено (время)'],
];

const PROCESS_OPTIONS = [
  ['', 'Все результаты'],
  ['2', 'Согласовано'],
  ['1', 'Возврат'],
  ['3', 'Отклонено'],
  ['6', 'В подготовке'],
  ['7', 'Подготовка завершена'],
  ['9', 'Частичная допоставка'],
  ['11', 'Полная допоставка'],
  ['none', 'Без результата'],
];

const WORKFLOW_OPTIONS = [
  ['', 'Все статусы'],
  ['3', 'Аудит представителя'],
  ['4', 'Аудит отдела поддержки'],
  ['5', 'Возврат'],
  ['10', 'Подтверждение завода'],
  ['-1', 'Аннулирована'],
  ['-2', 'Отклонена'],
];

function AttachmentsCard({ status, onSync, busy }) {
  const st = status || {};
  const p = st.progress || {};
  const running = Boolean(st.running);
  const pct = p.totalClaims ? Math.round((Number(p.scannedClaims || 0) * 100) / Number(p.totalClaims)) : 0;
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 className="card-title" style={{ margin: 0 }}>Вложения из IDMS</h2>
        <button className="btn primary small" onClick={onSync} disabled={busy || running}>
          {running ? 'Идёт сбор…' : 'Скачать вложения из IDMS'}
        </button>
      </div>
      <div className="settings-row" style={{ marginTop: 12, gap: 26 }}>
        <span className="hint-line" style={{ marginTop: 0 }}>Файлов на сервере: <b>{fmtNum(st.files || 0)}</b></span>
        <span className="hint-line" style={{ marginTop: 0 }}>Размер: <b>{fmtBytes(st.bytes || 0)}</b></span>
        {p.totalClaims ? (
          <span className="hint-line" style={{ marginTop: 0 }}>
            Просканировано: <b>{fmtNum(p.scannedClaims || 0)} / {fmtNum(p.totalClaims)}</b> ({pct}%)
          </span>
        ) : null}
      </div>
      {running && (
        <div className="hint-line">
          Сканируется: {p.current || '…'} · найдено файлов: {fmtNum(p.filesDownloaded || 0)} · ошибок: {fmtNum(p.errors || 0)}
        </div>
      )}
      {!running && st.lastMessage && <div className="hint-line">{st.lastMessage}</div>}
      <div className="hint-line">
        Оригиналы вложений сохраняются на сервере MBS.
        Скачивание с IDMS идёт постепенно, повторное нажатие продолжает с места остановки.
      </div>
    </div>
  );
}

function ClaimsTable({ claims, people, filter, setFilter, page, setPage, pageSize, setPageSize }) {
  const total = Number(claims.total || 0);
  const rows = claims.rows || [];
  const maxPage = Math.max(0, Math.ceil(total / pageSize) - 1);
  const [search, setSearch] = React.useState(filter.q || '');

  React.useEffect(() => {
    const t = setTimeout(() => {
      if ((filter.q || '') !== search) {
        setFilter((f) => ({ ...f, q: search }));
        setPage(0);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const patch = (p) => {
    setFilter((f) => ({ ...f, ...p }));
    setPage(0);
  };

  const sortTh = (key, label) => (
    <th
      className={'sortable' + (filter.sort === key ? ' sorted' : '')}
      onClick={() => {
        if (filter.sort === key) patch({ dir: filter.dir === 'asc' ? 'desc' : 'asc' });
        else patch({ sort: key, dir: 'asc' });
      }}
      title="Нажмите для сортировки"
    >
      {label}{filter.sort === key ? (filter.dir === 'asc' ? ' ▲' : ' ▼') : ''}
    </th>
  );

  return (
    <div className="card">
      <h2 className="card-title">Заявки</h2>
      <div className="controls" style={{ marginTop: 0 }}>
        <div className="settings-row" style={{ flexWrap: 'wrap' }}>
          <input
            className="search-input"
            type="search"
            placeholder="Поиск: № заявки, Part No., описание…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={filter.applicant} onChange={(e) => patch({ applicant: e.target.value })}>
            <option value="">Все сотрудники</option>
            {people.map((p) => <option key={p.idmsName} value={p.idmsName}>{p.displayName}</option>)}
          </select>
          <select value={filter.processResult} onChange={(e) => patch({ processResult: e.target.value })}>
            {PROCESS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={filter.workflowStatus} onChange={(e) => patch({ workflowStatus: e.target.value })}>
            {WORKFLOW_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={filter.claimStatus} onChange={(e) => patch({ claimStatus: e.target.value })}>
            <option value="">Открытые и закрытые</option>
            <option value="1">Открытые</option>
            <option value="2">Закрытые</option>
          </select>
        </div>
      </div>
      <div className="controls" style={{ marginTop: 10 }}>
        <div className="settings-row">
          <label className="hint-inline">Сортировка:</label>
          <select value={filter.sort} onChange={(e) => patch({ sort: e.target.value })}>
            {SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button
            className="btn small"
            onClick={() => patch({ dir: filter.dir === 'asc' ? 'desc' : 'asc' })}
            title="Направление сортировки"
          >
            {filter.dir === 'asc' ? 'по возрастанию ↑' : 'по убыванию ↓'}
          </button>
          <label className="hint-inline">На странице:</label>
          <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
          </select>
        </div>
        <div className="settings-row">
          <span className="hint-line" style={{ marginTop: 0 }}>всего: <b>{fmtNum(total)}</b></span>
          <button className="btn small" disabled={page <= 0} onClick={() => setPage(Math.max(0, page - 1))}>← Назад</button>
          <span className="hint-line" style={{ marginTop: 0 }}>{page + 1} / {maxPage + 1}</span>
          <button className="btn small" disabled={page >= maxPage} onClick={() => setPage(Math.min(maxPage, page + 1))}>Вперёд →</button>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="empty">Нет данных по выбранным фильтрам</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {sortTh('claim_date', 'Дата')}
                {sortTh('application_no', 'Application No.')}
                <th>Вложения</th>
                {sortTh('applicant', 'Сотрудник')}
                {sortTh('model_code', 'Модель')}
                {sortTh('part_no', 'Part No.')}
                {sortTh('quantity', 'Кол-во')}
                {sortTh('process_result', 'Process result')}
                {sortTh('status', 'Статус')}
                <th>Описание</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const pr = r.processResult;
                const prLabel = pr === null || pr === undefined ? '—' : (PROCESS_RESULT[pr] || ('код ' + pr));
                const prClass = r.approved ? 'ok' : (pr === 1 ? 'warn' : (pr === 3 ? 'err' : 'muted'));
                return (
                  <tr key={(r.applicationNo || '') + i}>
                    <td className="nowrap">{fmtDateOnly(r.claimDate)}</td>
                    <td className="mono">{r.applicationNo || '—'}</td>
                    <td><AttachmentsCell items={r.attachments} /></td>
                    <td className="nowrap">{r.applicant || '—'}</td>
                    <td>{r.modelCode || '—'}</td>
                    <td className="mono">{r.partNo || '—'}</td>
                    <td>{r.quantity === null || r.quantity === undefined ? '—' : fmtNum(r.quantity)}</td>
                    <td><span className={'tag ' + prClass}>{prLabel}</span></td>
                    <td>{WORKFLOW_STATUS[r.status] || (r.status === null || r.status === undefined ? '—' : ('код ' + r.status))}</td>
                    <td className="desc">{r.description || ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- app

export default function IdmsAnalyticsPage() {
  const [status, setStatus] = useState(null);
  const [summary, setSummary] = useState(null);
  const [runs, setRuns] = useState([]);
  const [claims, setClaims] = useState({ total: 0, rows: [] });
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const [preset, setPreset] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [scheduleForm, setScheduleForm] = useState({ enabled: true, value: 1, unit: 'days' });
  const [formDirty, setFormDirty] = useState(false);
  const summaryGeneration = useRef(0);
  const claimsGeneration = useRef(0);
  const attachmentsRunning = useRef(false);
  const [claimsError, setClaimsError] = useState('');
  const [attachmentError, setAttachmentError] = useState('');
  const [claimsFilter, setClaimsFilter] = useState({
    applicant: '', processResult: '', workflowStatus: '', claimStatus: '',
    q: '', sort: 'claim_date', dir: 'desc',
  });
  const [claimsPage, setClaimsPage] = useState(0);
  const [claimsPageSize, setClaimsPageSize] = useState(50);
  const [attachmentsStatus, setAttachmentsStatus] = useState(null);
  const [attachmentsBusy, setAttachmentsBusy] = useState(false);

  const period = useMemo(() => buildPeriod(preset, customFrom, customTo), [preset, customFrom, customTo]);
  const periodRef = useRef(period);
  const runningRef = useRef(false);
  const filterRef = useRef(claimsFilter);
  const pageRef = useRef(claimsPage);
  const sizeRef = useRef(claimsPageSize);
  useEffect(() => { periodRef.current = period; }, [period]);
  useEffect(() => { filterRef.current = claimsFilter; }, [claimsFilter]);
  useEffect(() => { pageRef.current = claimsPage; }, [claimsPage]);
  useEffect(() => { sizeRef.current = claimsPageSize; }, [claimsPageSize]);

  const loadSummary = useCallback(async (p) => {
    const version = ++summaryGeneration.current;
    try {
      const data = await apiGet('/api/idms/summary?' + periodQs(p));
      if (version !== summaryGeneration.current) return;
      setSummary(data);
      setError('');
    } catch (e) {
      if (version !== summaryGeneration.current) return;
      setSummary(null);
      setError('Не удалось получить статистику: ' + e.message);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    try {
      const data = await apiGet('/api/idms/runs?limit=25');
      setRuns((data && data.rows) || []);
    } catch (e) { /* не критично */ }
  }, []);

  const loadClaims = useCallback(async () => {
    const version = ++claimsGeneration.current;
    try {
      const f = filterRef.current;
      const qs = new URLSearchParams(periodQs(periodRef.current));
      if (f.applicant) qs.set('applicant', f.applicant);
      if (f.processResult) qs.set('processResult', f.processResult);
      if (f.workflowStatus) qs.set('workflowStatus', f.workflowStatus);
      if (f.claimStatus) qs.set('claimStatus', f.claimStatus);
      if (f.q) qs.set('q', f.q);
      qs.set('sort', f.sort || 'claim_date');
      qs.set('dir', f.dir || 'desc');
      qs.set('limit', String(sizeRef.current));
      qs.set('offset', String(pageRef.current * sizeRef.current));
      const data = await apiGet('/api/idms/claims?' + qs.toString());
      if (version !== claimsGeneration.current) return;
      setClaimsError('');
      setClaims(data || { total: 0, rows: [] });
    } catch (e) { if (version === claimsGeneration.current) { setClaims({ total: 0, rows: [] }); setClaimsError('Не удалось загрузить заявки.'); } }
  }, []);

  const loadAttachments = useCallback(async () => {
    try {
      const data = await apiGet('/api/idms/attachments/status');
      setAttachmentError('');
      setAttachmentsStatus(data);
      if (attachmentsRunning.current && !data.running) loadClaims();
      attachmentsRunning.current = Boolean(data.running);
    } catch (e) { setAttachmentError('Вложения недоступны. Проверьте таблицу claim_attachments.'); }
  }, [loadClaims]);

  const refreshAll = useCallback(() => {
    loadSummary(periodRef.current);
    loadRuns();
    loadClaims();
    loadAttachments();
  }, [loadSummary, loadRuns, loadClaims, loadAttachments]);

  // первичная загрузка + опрос состояния
  useEffect(() => {
    let alive = true;
    let timer = null;
    const loop = async () => {
      if (!alive) return;
      try {
        const st = await apiGet('/api/idms/status');
        if (!alive) return;
        setStatus(st);
        setStatusError('');
        const wasRunning = runningRef.current;
        runningRef.current = Boolean(st.running);
        if (wasRunning && !st.running) refreshAll();
        loadAttachments();
      } catch (e) {
        if (alive) setStatusError('Сервис аналитики IDMS временно недоступен.');
      }
      if (alive) timer = setTimeout(loop, 12000);
    };
    loop();
    return () => { alive = false; clearTimeout(timer); };
  }, [refreshAll]);

  // статус -> форма настроек
  useEffect(() => {
    if (status && status.schedule && !formDirty) {
      setScheduleForm({
        enabled: Boolean(status.schedule.enabled),
        value: status.schedule.value,
        unit: status.schedule.unit,
      });
    }
  }, [status, formDirty]);

  // период -> статистика
  useEffect(() => {
    setClaimsPage(0);
    loadSummary(period);
  }, [period, loadSummary]);

  // период/фильтры -> заявки
  useEffect(() => {
    loadClaims();
  }, [period, claimsFilter, claimsPage, claimsPageSize, loadClaims]);

  // первичная история запусков, выгрузок и вложений
  useEffect(() => { loadRuns(); loadAttachments(); }, [loadRuns, loadAttachments]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const saveSchedule = async () => {
    setBusy(true);
    try {
      const data = await apiSend('/api/idms/schedule', 'PUT', {
        enabled: Boolean(scheduleForm.enabled),
        value: Math.max(1, Number(scheduleForm.value) || 1),
        unit: scheduleForm.unit,
      });
      setFormDirty(false);
      setStatus((s) => (s ? { ...s, schedule: data } : s));
      setToast({
        type: 'ok',
        msg: data.enabled
          ? `Сохранено. Следующая проверка: ${fmtDateTime(data.nextRunAt)}`
          : 'Сохранено. Автоматический сбор выключен.',
      });
    } catch (e) {
      setToast({ type: 'err', msg: 'Не удалось сохранить: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/idms/run', { method: 'POST' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
      runningRef.current = true;
      setStatus((s) => (s ? { ...s, running: true } : s));
      setToast({ type: 'ok', msg: 'Проверка запущена.' });
    } catch (e) {
      setToast({ type: 'err', msg: 'Не удалось запустить: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const quick = (value, unit) => {
    setFormDirty(true);
    setScheduleForm((f) => ({ ...f, value, unit }));
  };

  const syncAttachments = async () => {
    setAttachmentsBusy(true);
    try {
      const r = await fetch('/api/idms/attachments/sync', { method: 'POST' });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
      attachmentsRunning.current = true;
      setToast({ type: 'ok', msg: 'Сбор вложений запущен.' });
      setTimeout(loadAttachments, 1500);
    } catch (e) {
      setToast({ type: 'err', msg: 'Вложения: ' + e.message });
    } finally {
      setAttachmentsBusy(false);
    }
  };

  const people = (summary && summary.people) || [];
  const totals = (summary && summary.totals) || null;
  const periodLabel = (summary && summary.periodLabel) || 'всё время';
  const schedule = (status && status.schedule) || null;
  const lastRun = status && status.lastRun;
  const isRunning = Boolean(status && status.running);

  return (
    <div className="idms-workspace">
      <div className="header">
        <div>
          <h1>IDMS · Аналитика рекламаций</h1>
        </div>
        <div className="header-badges">
          <span className={'pill ' + (schedule && schedule.enabled ? 'ok' : 'warn')}>
            <i className="dot" />
            {schedule && schedule.enabled
              ? schedule.cron ? 'автосбор по IDMS_CRON' : `автосбор: каждые ${schedule.value} ${unitPlural(schedule.unit, schedule.value)}`
              : 'автосбор выключен'}
          </span>
          <span className={'pill ' + (lastRun && lastRun.status === 'error' ? 'err' : 'ok')}>
            <i className="dot" />
            {lastRun ? (lastRun.status === 'ok' ? 'последний сбор: успешно' : (lastRun.status === 'error' ? 'последний сбор: ошибка' : 'сбор идёт')) : 'данных ещё нет'}
          </span>
        </div>
      </div>

      {isRunning && (
        <div className="banner">
          <i className="spinner" />
          Идёт сбор данных…
        </div>
      )}
      {(error || statusError) && <div role="alert" className="banner err">{error || statusError}</div>}

      <StatusStrip status={status} />

      <div className="controls">
        <div className="tabs">
          <button className={'tab' + (preset === 'all' ? ' active' : '')} onClick={() => setPreset('all')}>Всё время</button>
          <button className={'tab' + (preset === 'today' ? ' active' : '')} onClick={() => setPreset('today')}>Сегодня</button>
          <button className={'tab' + (preset === 'yesterday' ? ' active' : '')} onClick={() => setPreset('yesterday')}>Вчера</button>
          <button className={'tab' + (preset === '7d' ? ' active' : '')} onClick={() => setPreset('7d')}>7 дней</button>
          <button className={'tab' + (preset === '30d' ? ' active' : '')} onClick={() => setPreset('30d')}>30 дней</button>
          <button className={'tab' + (preset === 'month' ? ' active' : '')} onClick={() => setPreset('month')}>Этот месяц</button>
          <button className={'tab' + (preset === 'prevMonth' ? ' active' : '')} onClick={() => setPreset('prevMonth')}>Прошлый месяц</button>
          <button className={'tab' + (preset === 'custom' ? ' active' : '')} onClick={() => setPreset('custom')}>Период</button>
        </div>
        <div className="custom-dates">
          {preset === 'custom' && (
            <React.Fragment>
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <span style={{ color: 'var(--muted)' }}>—</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </React.Fragment>
          )}
          <a className="btn small" href={'/api/idms/report?download=1&'+periodQs(period)}>Скачать отчёт TXT</a>
          <button className="btn small" onClick={refreshAll} disabled={busy}>Обновить</button>
        </div>
      </div>

      <div className="people-grid">
        {people.map((p, i) => (
          <PersonCard key={p.idmsName} person={p} accent={i === 0 ? '#1d4ed8' : '#7c3aed'} />
        ))}
        {people.length === 0 && <div className="card empty">Данных пока нет.</div>}
      </div>

      <div style={{ marginTop: 16 }}>
        <SummaryCard totals={totals} periodLabel={periodLabel} />
      </div>

      <div style={{ marginTop: 16 }}>
        <ScheduleCard
          form={scheduleForm}
          setForm={(updater) => { setFormDirty(true); setScheduleForm(updater); }}
          onSave={saveSchedule}
          onRun={runNow}
          onQuick={quick}
          busy={busy}
          schedule={schedule}
        />
      </div>

      <div style={{ marginTop: 16 }}>
        <RunsTable runs={runs} />
      </div>

      <div style={{ marginTop: 16 }}>
        {attachmentError && <p role="alert">{attachmentError}</p>}
        <AttachmentsCard
          status={attachmentsStatus}
          onSync={syncAttachments}
          busy={attachmentsBusy}
        />
      </div>

      <div style={{ marginTop: 16 }}>
        {claimsError && <p role="alert">{claimsError}</p>}
        <ClaimsTable
          claims={claims}
          people={people}
          filter={claimsFilter}
          setFilter={setClaimsFilter}
          page={claimsPage}
          setPage={setClaimsPage}
          pageSize={claimsPageSize}
          setPageSize={setClaimsPageSize}
        />
      </div>

      {toast && <div className={'toast ' + (toast.type === 'err' ? 'err' : '')}>{toast.msg}</div>}
    </div>
  );
}
