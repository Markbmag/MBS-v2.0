import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LabelList, PieChart, Pie, Cell
} from 'recharts';

const API_BASE = '';

const containerStyle = {
  padding: 30,
  fontFamily: 'Inter, Segoe UI, Arial, sans-serif',
  maxWidth: 1400,
  margin: '0 auto',
  background: '#FFFFFF',
  minHeight: 'calc(100vh - 60px)',
  boxSizing: 'border-box',
  color: '#111827',
  fontSize: 14,
  fontWeight: 700,
};
const headerStyle = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 22, flexWrap: 'wrap', gap: 12 };
const titleStyle = { fontSize: 26, fontWeight: 800, color: '#111827', margin: 0, letterSpacing: '-0.4px' };
const subtitleStyle = { margin: '4px 0 0', color: '#6B7280', fontSize: 13, fontWeight: 600 };
const headerButtonsStyle = { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' };
const buttonStyle = { padding: '9px 18px', borderRadius: 8, border: 'none', background: '#2563EB', color: '#FFFFFF', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, boxShadow: '0 2px 6px rgba(37,99,235,0.3)' };
const refreshButtonStyle = { ...buttonStyle, background: '#10B981', boxShadow: '0 2px 6px rgba(16,185,129,0.3)' };
const exportButtonStyle = { ...buttonStyle, background: '#8B5CF6', boxShadow: '0 2px 6px rgba(139,92,246,0.3)' };
const tabStyle = (active) => ({ padding: '10px 27px', borderRadius: 10, border: 'none', fontWeight: 700, fontSize: 14, background: active ? '#2563EB' : '#F3F4F6', color: active ? '#FFFFFF' : '#6B7280', cursor: 'pointer', boxShadow: active ? '0 4px 12px rgba(37,99,235,0.25)' : 'none', transition: 'all 0.2s' });
const tabsStyle = { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 };
const cardStyle = { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 20, boxShadow: '0 4px 12px rgba(0,0,0,0.04)', border: '1px solid #F0F0F5', marginBottom: 16, overflow: 'hidden', minWidth: 0 };
const cardTitleStyle = { margin: '0 0 14px', fontSize: 16, fontWeight: 800, color: '#1F2937' };
const filterContainerStyle = { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 18, padding: 15, backgroundColor: '#F9FAFB', borderRadius: 12, border: '1px solid #E5E7EB' };
const periodButtonStyle = (active) => ({ padding: '7px 13px', borderRadius: 8, border: active ? '1px solid #2563EB' : '1px solid #E5E7EB', background: active ? '#EEF2FF' : '#FFFFFF', color: active ? '#1E40AF' : '#6B7280', fontWeight: 700, fontSize: 12, cursor: 'pointer' });
const fieldStyle = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 800, color: '#6B7280' };
const selectStyle = { padding: '7px 9px', border: '1px solid #E5E7EB', borderRadius: 8, background: '#FFFFFF', color: '#111827', fontSize: 13, fontWeight: 700, minWidth: 170 };
const kpiGridStyle = { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14, marginBottom: 16 };
const kpiStyle = { background: '#FFFFFF', border: '1px solid #F0F0F5', borderRadius: 14, padding: '16px 18px', boxShadow: '0 4px 12px rgba(0,0,0,0.04)', borderTop: '3px solid #CBD5E1' };
const kpiLabelStyle = { fontSize: 11, fontWeight: 800, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.04em' };
const kpiValueStyle = { fontSize: 27, fontWeight: 800, letterSpacing: '-0.7px', marginTop: 7, color: '#111827' };
const kpiHintStyle = { fontSize: 11, color: '#6B7280', marginTop: 3, fontWeight: 600 };
const chartsRowStyle = { display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 16 };
const chartCardStyle = { ...cardStyle, flex: '1 1 360px', minWidth: 0, marginBottom: 0 };
const chartCardWideStyle = { ...cardStyle, flex: '1 1 100%', minWidth: 0, marginBottom: 0 };
const tableWrapperStyle = { maxHeight: 640, overflow: 'auto', borderRadius: 8, border: '1px solid #F0F0F5', position: 'relative' };
const thStyle = { padding: '10px 10px', textAlign: 'left', fontWeight: 800, color: '#374151', borderBottom: '2px solid #E5E7EB', background: '#F9FAFB', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 10, fontSize: 11 };
const tdStyle = { padding: '9px 10px', textAlign: 'left', borderBottom: '1px solid #F3F4F6', color: '#1F2937', fontSize: 12.5, fontWeight: 600 };
const badgeStyle = (type) => ({ padding: '4px 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 800, display: 'inline-block', whiteSpace: 'nowrap', backgroundColor: type === 'ok' ? '#ECFDF5' : type === 'err' ? '#FEF2F2' : type === 'warn' ? '#FFFBEB' : '#F1F5F9', color: type === 'ok' ? '#047857' : type === 'err' ? '#B91C1C' : type === 'warn' ? '#B45309' : '#64748B' });
const loadingStyle = { textAlign: 'center', color: '#6B7280', fontSize: 16, padding: 40, fontWeight: 700 };
const errorStyle = { background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '12px 15px', marginBottom: 16, fontSize: 13, fontWeight: 700 };
const hintStyle = { color: '#6B7280', fontSize: 12, lineHeight: 1.5, marginTop: 10, fontWeight: 600 };
const summaryLineStyle = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13, color: '#4B5563', marginBottom: 15, fontWeight: 700 };

const PROCESS = {
  2: { label: 'Согласовано', cls: 'ok' },
  6: { label: 'В подготовке', cls: 'warn' },
  7: { label: 'Подготовка завершена', cls: 'warn' },
  9: { label: 'Частичная допоставка', cls: 'warn' },
  11: { label: 'Полная допоставка', cls: 'warn' },
  1: { label: 'Возврат на доработку', cls: 'warn' },
  3: { label: 'Отклонено', cls: 'err' },
  none: { label: 'Без результата', cls: 'muted' },
};
const PROCESS_ORDER = ['2', '6', '7', '9', '11', '1', '3', 'none'];
const FALLBACK_PEOPLE = [
  { idmsName: 'Andrey Belikov', displayName: 'Андрей Беликов' },
  { idmsName: 'Cherchil Olga', displayName: 'Ольга Черчиль' },
];
const PROCESS_COLORS = { '2': '#16A34A', '3': '#DC2626', '1': '#F59E0B', 'none': '#94A3B8', '6': '#0EA5E9', '7': '#6366F1', '9': '#A855F7', '11': '#14B8A6' };
const PRESETS = [
  { key: 'all', label: 'Всё время' },
  { key: 'year', label: 'Год' },
  { key: 'month', label: 'Месяц' },
  { key: 'week', label: 'Неделя' },
  { key: 'day', label: 'День' },
  { key: 'yesterday', label: 'Вчера' },
  { key: 'custom', label: 'Период' },
];

const pad2 = (v) => String(v).padStart(2, '0');
const localIso = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const todayIso = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return localIso(d); };
const addDays = (iso, n) => { const d = new Date(String(iso) + 'T00:00:00'); d.setDate(d.getDate() + n); return localIso(d); };
const daysBetween = (from, to) => !from || !to ? 0 : Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 86400000) + 1;
const fmtDate = (v) => { if (!v) return '—'; const s = String(v); const d = new Date(s.length > 10 ? s : s + 'T00:00:00'); if (isNaN(d.getTime())) return s; return d.toLocaleDateString('ru-RU'); };
const fmtShortDate = (v) => { if (!v) return ''; const d = new Date(String(v).length > 10 ? v : String(v) + 'T00:00:00'); if (isNaN(d.getTime())) return String(v); return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1); };
const fmtDateTime = (v) => { if (!v) return '—'; const d = new Date(v); if (isNaN(d.getTime())) return String(v); return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const fmtNum = (v) => Number(v || 0).toLocaleString('ru-RU');
const fmtRate = (v) => (Math.round(Number(v || 0) * 10) / 10).toFixed(1).replace('.', ',') + '%';
const fmtMoney = (v) => Number(v || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtMoneyShort = (v) => { const n = Number(v || 0); if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(1).replace('.', ',') + ' млн'; if (Math.abs(n) >= 1000) return Math.round(n / 1000) + ' тыс.'; return fmtNum(n); };
const fmtBytes = (v) => { const n = Number(v || 0); if (n < 1024) return n + ' Б'; if (n < 1048576) return (n / 1024).toFixed(1).replace('.', ',') + ' КБ'; if (n < 1073741824) return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ'; return (n / 1073741824).toFixed(2).replace('.', ',') + ' ГБ'; };
const processKey = (v) => v === null || v === undefined ? 'none' : String(v);
const processInfo = (v) => PROCESS[processKey(v)] || { label: 'Код ' + processKey(v), cls: 'muted' };
const processColor = (v) => PROCESS_COLORS[processKey(v)] || '#CBD5E1';
const trackedNames = (people) => (people && people.length ? people : FALLBACK_PEOPLE).filter((p) => p.enabled !== false).map((p) => p.idmsName);
const displayName = (name, people) => { const list = people && people.length ? people : FALLBACK_PEOPLE; const p = list.find((x) => x.idmsName === name); return p ? p.displayName : name; };
const monthKey = (iso) => iso ? String(iso).slice(0, 7) : '';
const monthLabel = (key) => { if (!key) return ''; const [y, m] = key.split('-'); return ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][Number(m) - 1] + ' ' + String(y).slice(2); };
const monthOffset = (key, delta) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); };
const weekStart = (iso) => { const d = new Date(String(iso) + 'T00:00:00'); const day = d.getDay() || 7; d.setDate(d.getDate() - day + 1); return localIso(d); };
const weekLabel = (iso) => { const d = new Date(String(iso) + 'T00:00:00'); return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1); };

const getPeriod = (preset, from, to) => {
  const end = todayIso();
  if (preset === 'year') return { from: end.slice(0, 4) + '-01-01', to: end, label: 'Текущий год', key: preset };
  if (preset === 'month') return { from: end.slice(0, 7) + '-01', to: end, label: 'Текущий месяц', key: preset };
  if (preset === 'week') return { from: addDays(end, -6), to: end, label: 'Последние 7 дней', key: preset };
  if (preset === 'day') return { from: end, to: end, label: 'Сегодня', key: preset };
  if (preset === 'yesterday') { const y = addDays(end, -1); return { from: y, to: y, label: 'Вчера', key: preset }; }
  if (preset === 'custom') return { from: from || null, to: to || null, label: (from || to) ? (from ? 'с ' + fmtDate(from) : '') + (to ? ' по ' + fmtDate(to) : '') : 'Период', key: preset };
  return { from: null, to: null, label: 'Всё время', key: preset };
};
const inPeriod = (date, period) => { if (!date) return !period.from && !period.to; if (period.from && date < period.from) return false; if (period.to && date > period.to) return false; return true; };
const point = (label, row) => ({ label, total: Number(row && row.total) || 0, approved: Number(row && row.approved) || 0, returned: Number(row && row.returned) || 0, rejected: Number(row && row.rejected) || 0, noResult: Number(row && row.noResult) || 0, labor: Number(row && row.totalPrice) || 0, approvedLabor: Number(row && row.approvedPrice) || 0 });

const buildDaily = (days, from, to, fallback) => {
  const map = new Map((days || []).map((r) => [r.date, r]));
  let end = to || todayIso();
  let start = from || addDays(end, -((fallback || 14) - 1));
  if (start > end) { const t = start; start = end; end = t; }
  const out = [];
  let d = start; let guard = 0;
  while (d <= end && guard < 400) { out.push(point(fmtShortDate(d), map.get(d))); d = addDays(d, 1); guard++; }
  return out;
};
const buildMonthly = (months, from, to, fallback) => {
  const map = new Map((months || []).map((r) => [r.month, r]));
  let end = monthKey(to || todayIso());
  let start = from ? monthKey(from) : monthOffset(end, -((fallback || 3) - 1));
  if (start > end) { const t = start; start = end; end = t; }
  const out = []; let key = start; let guard = 0;
  while (key <= end && guard < 120) { out.push(point(monthLabel(key), map.get(key))); key = monthOffset(key, 1); guard++; }
  return out;
};
const buildWeekly = (weeks, from, to, fallback) => {
  const map = new Map((weeks || []).map((r) => [r.weekStart, r]));
  let end = to || todayIso();
  let start = from ? weekStart(from) : weekStart(addDays(end, -7 * ((fallback || 4) - 1)));
  const last = weekStart(end);
  if (start > last) start = last;
  const out = []; let w = start; let guard = 0;
  while (w <= last && guard < 120) { out.push(point(weekLabel(w), map.get(w))); w = addDays(w, 7); guard++; }
  return out;
};
const buildRange = (analytics, period) => {
  if (!period.from && !period.to) return buildDaily(analytics && analytics.days, null, null, 14);
  const count = daysBetween(period.from || period.to, period.to || period.from);
  if (count > 120) return buildMonthly(analytics && analytics.months, period.from, period.to, 12);
  if (count > 45) return buildWeekly(analytics && analytics.weeks, period.from, period.to, 10);
  return buildDaily(analytics && analytics.days, period.from, period.to, count || 14);
};
const buildRetroDates = (period, days) => {
  const end = period.to || todayIso();
  let start = period.from && daysBetween(period.from, end) <= (days || 14) ? period.from : addDays(end, -((days || 14) - 1));
  if (start > end) { const t = start; start = end; end = t; }
  const out = []; let d = start; let guard = 0;
  while (d <= end && guard < 60) { out.push(d); d = addDays(d, 1); guard++; }
  return out;
};
const buildRetroRows = (dayProcess, dates) => {
  const map = new Map();
  for (const r of dayProcess || []) {
    if (!r.date) continue;
    const key = r.date + '|' + processKey(r.processResult);
    map.set(key, (map.get(key) || 0) + (Number(r.total) || 0));
  }
  return PROCESS_ORDER.map((key) => {
    const values = dates.map((d) => map.get(d + '|' + key) || 0);
    return { key, label: processInfo(key).label, values, total: values.reduce((a, b) => a + b, 0) };
  });
};
const buildEmployees = (analytics, people, employeeFilter) => {
  const list = (people && people.length ? people : FALLBACK_PEOPLE).filter((p) => p.enabled !== false);
  const rows = analytics && Array.isArray(analytics.employees) ? analytics.employees : [];
  const by = new Map(rows.map((r) => [String(r.applicant || ''), r]));
  let names;
  if (employeeFilter === 'ALL') names = rows.map((r) => String(r.applicant || '(без имени)'));
  else if (employeeFilter === 'TRACKED') names = list.map((p) => p.idmsName);
  else names = [employeeFilter];
  return names.map((name) => {
    const r = by.get(name) || {};
    return { name, displayName: displayName(name, people), total: Number(r.total) || 0, approved: Number(r.approved) || 0, approvalRate: Number(r.approvalRate) || 0, totalPrice: Number(r.totalPrice) || 0, approvedPrice: Number(r.approvedPrice) || 0, financePercent: Number(r.financePercent) || 0 };
  }).sort((a, b) => b.total - a.total);
};
const buildProcesses = (analytics) => {
  const rows = analytics && Array.isArray(analytics.processes) ? analytics.processes : [];
  const by = new Map(rows.map((r) => [processKey(r.processResult), r]));
  return PROCESS_ORDER.map((key) => {
    const r = by.get(key) || {};
    return { key, label: processInfo(key).label, total: Number(r.total) || 0, approved: Number(r.approved) || 0, totalPrice: Number(r.totalPrice) || 0, approvedPrice: Number(r.approvedPrice) || 0 };
  });
};
const buildModels = (analytics, limit) => ((analytics && analytics.models) || []).map((r) => ({ label: r.modelCode || '—', total: Number(r.total) || 0, approved: Number(r.approved) || 0, labor: Number(r.totalPrice) || 0 })).sort((a, b) => b.total - a.total).slice(0, limit || 8);
const sortClaims = (rows, field, dir) => rows.slice().sort((a, b) => {
  let av = a[field]; let bv = b[field];
  if (field === 'processResult') { av = av === null || av === undefined ? -999 : Number(av); bv = bv === null || bv === undefined ? -999 : Number(bv); }
  if (field === 'quantity' || field === 'laborHourPrice') { av = Number(av || 0); bv = Number(bv || 0); }
  if (av === bv) return String(a.applicationNo || '').localeCompare(String(b.applicationNo || ''));
  if (av === null || av === undefined) return 1;
  if (bv === null || bv === undefined) return -1;
  return (av > bv ? 1 : -1) * (dir === 'asc' ? 1 : -1);
});

async function api(path, options) {
  const res = await fetch(API_BASE + path, { headers: { Accept: 'application/json', ...((options && options.headers) || {}) }, ...(options || {}) });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) throw new Error((data && data.error) || 'HTTP ' + res.status);
  return data;
}
async function loadAllClaims() {
  let offset = 0; let total = null; const rows = []; const seen = new Set();
  while (total === null || offset < total) {
    const d = await api('/api/idms/claims?limit=500&offset=' + offset + '&sort=claim_date&dir=desc');
    if (!d || !Array.isArray(d.rows)) throw new Error('Некорректный /api/claims');
    total = d.total;
    for (const r of d.rows) {
      const key = String(r.applicationNo || '') + '|' + String(r.claimDate || '');
      if (seen.has(key)) continue;
      seen.add(key); rows.push(r);
    }
    offset += d.rows.length;
    if (!d.rows.length) break;
  }
  return rows;
}

function Kpi({ label, value, hint, color }) {
  return <div style={{ ...kpiStyle, borderTopColor: color || '#CBD5E1' }}><div style={kpiLabelStyle}>{label}</div><div style={kpiValueStyle}>{value}</div>{hint ? <div style={kpiHintStyle}>{hint}</div> : null}</div>;
}
function Card({ title, children, style, extra }) {
  return <section style={{ ...cardStyle, ...(style || {}) }}>{title || extra ? <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}><h2 style={{ ...cardTitleStyle, margin: 0 }}>{title}</h2>{extra}</div> : null}{children}</section>;
}
function Badge({ value }) {
  const info = processInfo(value);
  return <span style={badgeStyle(info.cls)}>{info.label}</span>;
}
function ProcessPie({ rows, total }) {
  const data = rows.filter((r) => r.total > 0).map((r) => ({ name: r.label, value: r.total, color: processColor(r.key) }));
  return <ResponsiveContainer width="100%" height={260}>
    <PieChart>
      <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={92} paddingAngle={2}>
        {data.map((d) => <Cell key={d.name} fill={d.color} />)}
      </Pie>
      <Tooltip formatter={(v) => fmtNum(v)} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
    </PieChart>
  </ResponsiveContainer>;
}
function TrendChart({ data, color, height, showLabels, bars }) {
  const series = bars || [{ key: 'total', label: 'Заявки', color: color || '#2563EB' }];
  return <ResponsiveContainer width="100%" height={height || 260}>
    <BarChart data={data} margin={{ top: 26, right: 14, bottom: 34, left: 2 }} barCategoryGap="18%">
      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
      <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 700, fill: '#6B7280' }} axisLine={false} tickLine={false} angle={data.length > 12 ? -28 : 0} textAnchor={data.length > 12 ? 'end' : 'middle'} height={42} />
      <YAxis tick={{ fontSize: 11, fontWeight: 700, fill: '#9CA3AF' }} axisLine={false} tickLine={false} allowDecimals={false} />
      <Tooltip formatter={(v, name) => [fmtNum(v), name]} contentStyle={{ borderRadius: 8, fontSize: 12, fontWeight: 700 }} />
      {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} maxBarSize={64} radius={[4, 4, 0, 0]}>
        {showLabels ? <LabelList dataKey={s.key} position="top" style={{ fontSize: 11, fontWeight: 800, fill: '#374151' }} /> : null}
      </Bar>)}
    </BarChart>
  </ResponsiveContainer>;
}
function EmployeeTable({ rows }) {
  return <div style={tableWrapperStyle}><table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}><thead><tr><th style={thStyle}>Сотрудник</th><th style={thStyle}>Заявок</th><th style={thStyle}>Одобрено</th><th style={thStyle}>% одобрения</th><th style={thStyle}>labor hour price</th><th style={thStyle}>финансовый %</th></tr></thead><tbody>
    {rows.map((r) => <tr key={r.name}><td style={tdStyle}><b>{r.displayName}</b><div style={{ color: '#6B7280', fontSize: 11 }}>{r.name}</div></td><td style={tdStyle}>{fmtNum(r.total)}</td><td style={{ ...tdStyle, color: '#047857' }}>{fmtNum(r.approved)}</td><td style={tdStyle}><b>{fmtRate(r.approvalRate)}</b></td><td style={tdStyle}><div>{fmtMoney(r.totalPrice)}</div><div style={{ color: '#6B7280', fontSize: 11 }}>одобрено: {fmtMoney(r.approvedPrice)}</div></td><td style={tdStyle}><b>{r.totalPrice > 0 ? fmtRate(r.financePercent) : 'нет данных'}</b></td></tr>)}
  </tbody></table></div>;
}
function ProcessTable({ rows, total }) {
  return <div style={tableWrapperStyle}><table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}><thead><tr><th style={thStyle}>Результат</th><th style={thStyle}>Заявок</th><th style={thStyle}>Доля</th><th style={thStyle}>labor hour price</th></tr></thead><tbody>
    {rows.map((r) => <tr key={r.key}><td style={tdStyle}><Badge value={r.key === 'none' ? null : r.key} /></td><td style={tdStyle}>{fmtNum(r.total)}</td><td style={tdStyle}>{total > 0 ? fmtRate(Math.round(r.total * 1000 / total) / 10) : '0,0%'}</td><td style={tdStyle}>{fmtMoney(r.totalPrice)}</td></tr>)}
  </tbody></table></div>;
}
function RetroTable({ dates, rows, onCellClick }) {
  const totals = dates.map((_, i) => rows.reduce((s, r) => s + (r.values[i] || 0), 0));
  return <div style={tableWrapperStyle}><table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}><thead><tr><th style={{ ...thStyle, position: 'sticky', left: 0, zIndex: 12 }}>Результат</th>{dates.map((d) => <th key={d} style={thStyle}>{fmtShortDate(d)}</th>)}<th style={thStyle}>Итого</th></tr></thead><tbody>
    {rows.map((r) => <tr key={r.key}><td style={{ ...tdStyle, position: 'sticky', left: 0, background: '#FFFFFF', zIndex: 2 }}><Badge value={r.key === 'none' ? null : r.key} /></td>{r.values.map((v, i) => <td key={i} style={{ ...tdStyle, cursor: v > 0 ? 'pointer' : 'default', color: v > 0 ? '#B45309' : '#9CA3AF', background: v > 0 ? '#FFFBEB' : '#FFFFFF', fontWeight: 800 }} onClick={() => v > 0 && onCellClick(dates[i], r.key)}>{v || ''}</td>)}<td style={tdStyle}><b>{r.total || ''}</b></td></tr>)}
  </tbody><tfoot><tr><td style={{ ...tdStyle, fontWeight: 800 }}>Всего за день</td>{totals.map((v, i) => <td key={i} style={{ ...tdStyle, fontWeight: 800 }}>{v || ''}</td>)}<td style={tdStyle}>{fmtNum(totals.reduce((a, b) => a + b, 0))}</td></tr></tfoot></table></div>;
}
function TopModels({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return <div>{rows.length ? rows.map((r) => <div key={r.label} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 42px', gap: 10, alignItems: 'center', marginBottom: 10 }}><div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</div><div style={{ height: 9, background: '#F1F5F9', borderRadius: 999, overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', width: Math.max(2, r.total / max * 100) + '%', background: '#2563EB', borderRadius: 999 }} /></div><b style={{ fontSize: 12 }}>{fmtNum(r.total)}</b></div>) : <div style={{ color: '#6B7280', textAlign: 'center', padding: 20 }}>Нет данных</div>}</div>;
}

function FilterBar({ filters, setFilters, people, models, count, period }) {
  const options = [{ value: 'TRACKED', label: 'Беликов + Черчиль' }, { value: 'ALL', label: 'Все заявители' }].concat((people || []).map((p) => ({ value: p.idmsName, label: p.displayName })));
  const processes = [{ value: 'ALL', label: 'Все результаты' }, { value: 'none', label: 'Без результата' }].concat(PROCESS_ORDER.filter((k) => k !== 'none').map((k) => ({ value: k, label: processInfo(k).label })));
  const change = (patch) => setFilters((f) => ({ ...f, ...patch }));
  return <div style={filterContainerStyle}>
    <span style={{ fontSize: 12, fontWeight: 800, color: '#4B5563' }}>Период:</span>
    {PRESETS.map((p) => <button key={p.key} type="button" style={periodButtonStyle(filters.preset === p.key)} onClick={() => change({ preset: p.key, from: p.key === 'custom' ? filters.from : '', to: p.key === 'custom' ? filters.to : '' })}>{p.label}</button>)}
    {filters.preset === 'custom' ? <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="date" value={filters.from || ''} onChange={(e) => change({ from: e.target.value })} style={selectStyle} /><input type="date" value={filters.to || ''} onChange={(e) => change({ to: e.target.value })} style={selectStyle} /></span> : null}
    <span style={{ marginLeft: 'auto', color: '#6B7280', fontSize: 12 }}>{fmtNum(count)} заявок · {period.label}</span>
    <div style={{ display: 'flex', gap: 10, width: '100%', flexWrap: 'wrap', paddingTop: 4, borderTop: '1px solid #E5E7EB' }}>
      <label style={fieldStyle}>Сотрудник<select style={selectStyle} value={filters.employee} onChange={(e) => change({ employee: e.target.value })}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <label style={fieldStyle}>Результат<select style={selectStyle} value={filters.process} onChange={(e) => change({ process: e.target.value })}>{processes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <label style={fieldStyle}>Модель<select style={selectStyle} value={filters.model} onChange={(e) => change({ model: e.target.value })}><option value="ALL">Все модели</option>{models.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
    </div>
  </div>;
}

function Modal({ title, children, onClose }) {
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);
  return <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }} onClick={onClose}>
    <div style={{ background: '#FFFFFF', borderRadius: 16, width: 'min(900px, 96vw)', maxHeight: '88vh', overflow: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,0.25)' }} onClick={(e) => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 22px', borderBottom: '1px solid #F0F0F5' }}><h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>{title}</h3><button type="button" onClick={onClose} style={{ border: 0, background: 'none', fontSize: 28, lineHeight: 1, cursor: 'pointer', color: '#6B7280' }}>×</button></div>
      <div style={{ padding: '18px 22px 22px' }}>{children}</div>
    </div>
  </div>;
}
function ClaimModal({ claim, onClose }) {
  if (!claim) return null;
  return <Modal title="Карточка заявки" onClose={onClose}>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '12px 22px', marginBottom: 14 }}>
      {[['Application No.', claim.applicationNo], ['Сотрудник', claim.applicant], ['Дата', fmtDate(claim.claimDate)], ['Занесено', fmtDateTime(claim.createTime)], ['Модель', claim.modelCode || '—'], ['Part No.', claim.partNo || '—'], ['Количество', claim.quantity == null ? '—' : fmtNum(claim.quantity)], ['labor hour price', fmtMoney(claim.laborHourPrice)]].map(([label, value], i) => <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}><span style={{ fontSize: 10, color: '#6B7280', fontWeight: 800, textTransform: 'uppercase' }}>{label}</span><b style={{ fontSize: 13 }}>{value}</b></div>)}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}><span style={{ fontSize: 10, color: '#6B7280', fontWeight: 800 }}>PROCESS RESULT</span><Badge value={claim.processResult} /></div>
    </div>
    <div style={{ borderTop: '1px solid #F0F0F5', paddingTop: 12 }}><h4 style={{ margin: '0 0 8px', fontSize: 13 }}>Вложения из IDMS</h4>{claim.attachments && claim.attachments.length ? <ul style={{ paddingLeft: 18, margin: 0, fontSize: 12.5 }}>{claim.attachments.map((a) => <li key={a.fileId} style={{ marginBottom: 5 }}><a href={API_BASE + '/api/idms/attachments/download?fileId=' + encodeURIComponent(a.fileId)} target="_blank" rel="noreferrer">{a.fileName}</a> <span style={{ color: '#6B7280' }}>{fmtBytes(a.sizeBytes)}</span></li>)}</ul> : <div style={{ color: '#6B7280', fontSize: 13 }}>Вложений нет</div>}</div>
  </Modal>;
}
function ClaimsListModal({ title, claims, onClose, onOpen }) {
  return <Modal title={title} onClose={onClose}><div style={tableWrapperStyle}><table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}><thead><tr><th style={thStyle}>Application No.</th><th style={thStyle}>Дата</th><th style={thStyle}>Сотрудник</th><th style={thStyle}>Результат</th><th style={thStyle}>labor hour price</th></tr></thead><tbody>{claims.map((c) => <tr key={c.applicationNo + c.claimDate} onClick={() => onOpen(c)} style={{ cursor: 'pointer' }}><td style={tdStyle}>{c.applicationNo}</td><td style={tdStyle}>{fmtDate(c.claimDate)}</td><td style={tdStyle}>{c.applicant}</td><td style={tdStyle}><Badge value={c.processResult} /></td><td style={tdStyle}>{fmtMoney(c.laborHourPrice)}</td></tr>)}</tbody></table></div></Modal>;
}

export default function IdmsAnalyticsForMark() {
  const [tab, setTab] = useState('report');
  const [filters, setFilters] = useState({ preset: 'all', from: '', to: '', employee: 'TRACKED', process: 'ALL', model: 'ALL' });
  const [period, setPeriod] = useState(getPeriod('all', '', ''));
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');
  const [claims, setClaims] = useState([]);
  const [people, setPeople] = useState(FALLBACK_PEOPLE);
  const [status, setStatus] = useState(null);
  const [attachments, setAttachments] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [runs, setRuns] = useState([]);
  const [scheduleForm, setScheduleForm] = useState({ enabled: true, value: 1, unit: 'days' });
  const [lastUpdate, setLastUpdate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'claimDate', dir: 'desc' });
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [claimModal, setClaimModal] = useState(null);
  const [listModal, setListModal] = useState(null);

  useEffect(() => {
    setPeriod(getPeriod(filters.preset, filters.from, filters.to));
    setPage(0);
  }, [filters.preset, filters.from, filters.to]);

  const refreshBase = async () => {
    setLoading(true); setError('');
    try {
      const [st, pe, at, sc, ru, cl] = await Promise.all([
        api('/api/idms/status'), api('/api/idms/people'), api('/api/idms/attachments/status'),
        api('/api/idms/schedule'), api('/api/idms/runs?limit=10'), loadAllClaims(),
      ]);
      setStatus(st);
      setPeople(pe && Array.isArray(pe.people) ? pe.people : FALLBACK_PEOPLE);
      setAttachments(at);
      setSchedule(sc);
      setRuns((ru && ru.rows) || []);
      setClaims(cl);
      if (sc) setScheduleForm({ enabled: Boolean(sc.enabled), value: Number(sc.value) || 1, unit: sc.unit || 'days' });
      setLastUpdate(new Date());
      setRefreshTick((v) => v + 1);
    } catch (e) {
      setError(e.message || String(e));
    } finally { setLoading(false); }
  };
  useEffect(() => { refreshBase(); }, []);

  const analyticsQuery = useMemo(() => {
    const p = new URLSearchParams();
    if (period.from) p.set('from', period.from);
    if (period.to) p.set('to', period.to);
    p.set('employee', filters.employee);
    if (filters.process !== 'ALL') p.set('processResult', filters.process);
    if (filters.model !== 'ALL') p.set('model', filters.model);
    return p.toString();
  }, [period.from, period.to, filters.employee, filters.process, filters.model]);

  useEffect(() => {
    let cancelled = false;
    setAnalyticsLoading(true); setAnalyticsError('');
    api('/api/idms/analytics?' + analyticsQuery)
      .then((data) => { if (!cancelled) { setAnalytics(data); setAnalyticsLoading(false); } })
      .catch((e) => { if (!cancelled) { setAnalyticsError(e.message || String(e)); setAnalyticsLoading(false); } });
    return () => { cancelled = true; };
  }, [analyticsQuery, refreshTick]);

  const allModels = useMemo(() => Array.from(new Set(claims.map((c) => c.modelCode).filter(Boolean))).sort(), [claims]);
  const tNames = useMemo(() => trackedNames(people), [people]);
  const periodClaims = useMemo(() => claims.filter((c) => {
    if (!inPeriod(c.claimDate, period)) return false;
    if (filters.employee === 'TRACKED') { if (!tNames.includes(c.applicant)) return false; }
    else if (filters.employee !== 'ALL' && c.applicant !== filters.employee) return false;
    if (filters.model !== 'ALL' && c.modelCode !== filters.model) return false;
    return true;
  }), [claims, period, filters.employee, filters.model, tNames]);
  const filteredClaims = useMemo(() => periodClaims.filter((c) => filters.process === 'ALL' || processKey(c.processResult) === filters.process), [periodClaims, filters.process]);
  const stats = (analytics && analytics.totals) || { total: 0, approved: 0, approvalRate: 0, totalPrice: 0, approvedPrice: 0, financePercent: 0 };
  const processes = buildProcesses(analytics);
  const employees = buildEmployees(analytics, people, filters.employee);
  const models = buildModels(analytics, 8);
  const reportSeries = filters.preset === 'all' ? buildDaily(analytics && analytics.days, null, null, 14) : (filters.preset === 'year' ? buildMonthly(analytics && analytics.months, period.from, period.to, 12) : buildRange(analytics, period));
  const monthsSeries = buildMonthly(analytics && analytics.months, null, null, 3);
  const weeksSeries = buildWeekly(analytics && analytics.weeks, null, null, 4);
  const daysSeries = buildDaily(analytics && analytics.days, null, null, 14);
  const rangeSeries = buildRange(analytics, period);
  const retroDates = buildRetroDates(period, 14);
  const retroRows = buildRetroRows(analytics && analytics.dayProcess, retroDates);
  const tableClaims = useMemo(() => {
    let rows = filteredClaims;
    if (search.trim()) { const q = search.trim().toLowerCase(); rows = rows.filter((c) => [c.applicationNo, c.partNo, c.partName, c.description, c.applicant, c.modelCode].some((v) => String(v || '').toLowerCase().includes(q))); }
    return sortClaims(rows, sort.field, sort.dir);
  }, [filteredClaims, search, sort.field, sort.dir]);
  const pageRows = tableClaims.slice(page * pageSize, page * pageSize + pageSize);
  const pageCount = Math.max(1, Math.ceil(tableClaims.length / pageSize));

  const refresh = async () => { await refreshBase(); };
  const runNow = async () => { setBusy('run'); try { const r = await api('/api/idms/run', { method: 'POST' }); if (r.started) { setError(''); setTimeout(refreshBase, 2500); } else setError(r.error || 'Сбор уже идёт'); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const syncAttachments = async () => { setBusy('attachments'); try { const r = await api('/api/idms/attachments/sync', { method: 'POST' }); if (!r.started) setError(r.error || 'Сбор уже идёт'); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const saveSchedule = async () => { setBusy('schedule'); try { const s = await api('/api/idms/schedule', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(scheduleForm), }); setSchedule(s); } catch (e) { setError(e.message); } finally { setBusy(''); } };
  const openCell = (date, resultKey) => { const list = filteredClaims.filter((c) => c.claimDate === date && processKey(c.processResult) === resultKey); setListModal({ title: fmtDate(date) + ' · ' + processInfo(resultKey).label, claims: list }); };
  const exportClaims = () => {
    const rows = tableClaims.map((c) => ({ 'Application No.': c.applicationNo, 'Дата': fmtDate(c.claimDate), 'Сотрудник': c.applicant, 'Модель': c.modelCode || '', 'Part No.': c.partNo || '', 'Количество': c.quantity == null ? '' : c.quantity, 'Process result': processInfo(c.processResult).label, 'labor hour price': c.laborHourPrice || 0 }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Заявки');
    XLSX.writeFile(wb, 'idms-claims.xlsx');
  };
  const tabItems = [{ key: 'report', label: 'Отчет' }, { key: 'analytics', label: 'Аналитика' }, { key: 'claims', label: 'Заявки' }, { key: 'setup', label: 'Сбор' }];
  const showFilters = tab !== 'setup';

  if (loading || (analyticsLoading && !analytics)) return <div style={containerStyle}><div style={loadingStyle}>Загрузка данных…</div></div>;
  return <div style={containerStyle}>
    <div style={headerStyle}>
      <div><h1 style={titleStyle}>IDMS Аналитика</h1><p style={subtitleStyle}>Рекламации · статистика IDMS</p></div>
      <div style={headerButtonsStyle}>
        <span style={{ fontSize: 12, color: '#6B7280', fontWeight: 600 }}>Обновлено: {lastUpdate ? lastUpdate.toLocaleTimeString('ru-RU') : '—'}</span>
        <button style={exportButtonStyle} type="button" onClick={exportClaims}>Экспорт</button>
        <button style={refreshButtonStyle} type="button" onClick={refresh}>Обновить</button>
      </div>
    </div>
    <div style={tabsStyle}>{tabItems.map((t) => <button key={t.key} type="button" style={tabStyle(tab === t.key)} onClick={() => setTab(t.key)}>{t.label}</button>)}</div>
    {error ? <div style={errorStyle}>Ошибка: {error}</div> : null}
    {analyticsError ? <div style={errorStyle}>Ошибка аналитики: {analyticsError}</div> : null}
    {showFilters ? <FilterBar filters={filters} setFilters={setFilters} people={people} models={allModels} count={stats.total} period={period} /> : null}
    {tab === 'report' ? <ReportView stats={stats} period={period} employees={employees} processes={processes} models={models} series={reportSeries} attachments={attachments} chartLabel={filters.preset === 'all' ? 'последние 14 дней' : period.label} /> : null}
    {tab === 'analytics' ? <AnalyticsView stats={stats} period={period} monthsSeries={monthsSeries} weeksSeries={weeksSeries} daysSeries={daysSeries} rangeSeries={rangeSeries} retroDates={retroDates} retroRows={retroRows} employees={employees} onCellClick={openCell} /> : null}
    {tab === 'claims' ? <ClaimsView rows={pageRows} total={tableClaims.length} page={page} pages={pageCount} pageSize={pageSize} setPage={setPage} setPageSize={setPageSize} search={search} setSearch={setSearch} sort={sort} setSort={setSort} onOpen={setClaimModal} /> : null}
    {tab === 'setup' ? <SetupView status={status} attachments={attachments} schedule={schedule} form={scheduleForm} setForm={setScheduleForm} runs={runs} busy={busy} onRefresh={refresh} onRun={runNow} onSync={syncAttachments} onSave={saveSchedule} /> : null}
    {claimModal ? <ClaimModal claim={claimModal} onClose={() => setClaimModal(null)} /> : null}
    {listModal ? <ClaimsListModal title={listModal.title} claims={listModal.claims} onClose={() => setListModal(null)} onOpen={(c) => { setListModal(null); setClaimModal(c); }} /> : null}
  </div>;
}

function ReportView({ stats, period, employees, processes, models, series, attachments, chartLabel }) {
  return <div>
    <div style={summaryLineStyle}><span>{period.label}</span><span>·</span><span>{fmtNum(stats.total)} заявок</span><span>·</span><span>одобрено <b style={{ color: '#047857' }}>{fmtNum(stats.approved)}</b> ({fmtRate(stats.approvalRate)})</span><span>·</span><span>labor hour price <b>{fmtMoney(stats.totalPrice)}</b>, одобрено <b style={{ color: '#047857' }}>{fmtMoney(stats.approvedPrice)}</b> ({fmtRate(stats.financePercent)})</span></div>
    <div style={{ ...kpiGridStyle, marginBottom: 16 }}>
      <Kpi label="Заявок за период" value={fmtNum(stats.total)} hint={period.label} />
      <Kpi label="Одобрено" value={fmtNum(stats.approved)} hint={fmtRate(stats.approvalRate) + ' от всех'} color="#10B981" />
      <Kpi label="Финансовый %" value={stats.totalPrice > 0 ? fmtRate(stats.financePercent) : '—'} hint={fmtMoney(stats.approvedPrice) + ' из ' + fmtMoney(stats.totalPrice)} color="#8B5CF6" />
      <Kpi label="Вложений в базе" value={fmtNum(attachments ? attachments.files : 0)} hint={attachments ? fmtBytes(attachments.bytes) : '—'} color="#2563EB" />
    </div>
    <div style={chartsRowStyle}>
      <Card title={'Динамика заявок · ' + chartLabel} style={{ flex: '1 1 420px', marginBottom: 0 }}>
        <TrendChart data={series} height={270} showLabels={false} bars={[{ key: 'total', label: 'Всего', color: '#2563EB' }, { key: 'approved', label: 'Одобрено', color: '#16A34A' }, { key: 'rejected', label: 'Отклонено', color: '#DC2626' }]} />
      </Card>
      <Card title="Структура по результатам" style={{ flex: '1 1 420px', marginBottom: 0 }}>
        <ProcessPie rows={processes} total={stats.total} />
        <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>{processes.filter((p) => p.total > 0).map((p) => <div key={p.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}><span>{p.label}</span><b>{fmtNum(p.total)}</b><span style={{ color: '#6B7280' }}>{stats.total ? fmtRate(Math.round(p.total * 1000 / stats.total) / 10) : ''}</span></div>)}</div>
      </Card>
    </div>
    <div style={chartsRowStyle}>
      <Card title="По сотрудникам" style={{ flex: '1 1 420px', marginBottom: 0 }}><EmployeeTable rows={employees} /></Card>
      <Card title="По результатам обработки" style={{ flex: '1 1 420px', marginBottom: 0 }}><ProcessTable rows={processes} total={stats.total} /></Card>
    </div>
    <div style={chartsRowStyle}>
      <Card title={'labor hour price · ' + chartLabel} style={{ flex: '1 1 420px', marginBottom: 0 }}><TrendChart data={series} height={240} showLabels={false} bars={[{ key: 'labor', label: 'Всего', color: '#8B5CF6' }, { key: 'approvedLabor', label: 'Одобрено', color: '#16A34A' }]} /></Card>
      <Card title="Топ моделей по количеству" style={{ flex: '1 1 420px', marginBottom: 0 }}><TopModels rows={models} /></Card>
    </div>
  </div>;
}

function AnalyticsView({ stats, period, monthsSeries, weeksSeries, daysSeries, rangeSeries, retroDates, retroRows, employees, onCellClick }) {
  const isAll = period.key === 'all';
  return <div>
    <div style={summaryLineStyle}><span>{period.label}</span><span>·</span><span>{fmtNum(stats.total)} заявок</span><span>·</span><span>одобрено <b style={{ color: '#047857' }}>{fmtNum(stats.approved)}</b> ({fmtRate(stats.approvalRate)})</span><span>·</span><span>labor hour price <b>{fmtMoney(stats.totalPrice)}</b></span></div>
    {isAll ? <div style={chartsRowStyle}>
      <Card title="3 месяца" style={{ flex: '1 1 360px', marginBottom: 0 }}><TrendChart data={monthsSeries} color="#60A5FA" height={260} showLabels /></Card>
      <Card title="4 недели" style={{ flex: '1 1 360px', marginBottom: 0 }}><TrendChart data={weeksSeries} color="#34D399" height={260} showLabels /></Card>
      <Card title="14 дней" style={{ flex: '1 1 100%', marginBottom: 0 }}><TrendChart data={daysSeries} color="#FBBF24" height={260} showLabels /></Card>
    </div> : <Card title={'Динамика · ' + period.label}><TrendChart data={rangeSeries} height={280} showLabels={false} bars={[{ key: 'total', label: 'Всего', color: '#2563EB' }, { key: 'approved', label: 'Одобрено', color: '#16A34A' }]} /></Card>}
    <Card title={'Ретроспектива по результатам · ' + fmtDate(retroDates[0]) + ' — ' + fmtDate(retroDates[retroDates.length - 1])}><RetroTable dates={retroDates} rows={retroRows} onCellClick={onCellClick} /><div style={hintStyle}>Нажмите на число, чтобы открыть список заявок за этот день и результат.</div></Card>
    <div style={chartsRowStyle}>
      <Card title="Сравнение сотрудников" style={{ flex: '1 1 420px', marginBottom: 0 }}><div style={{ display: 'grid', gap: 12 }}>{employees.map((r) => <div key={r.name} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 48px', gap: 10, alignItems: 'center' }}><span style={{ fontSize: 12, fontWeight: 700 }}>{r.displayName}</span><div style={{ height: 10, background: '#EEF2F7', borderRadius: 999, overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', width: Math.max(2, r.total / Math.max(1, ...employees.map((x) => x.total)) * 100) + '%', background: '#2563EB', borderRadius: 999 }} /></div><b style={{ fontSize: 12, textAlign: 'right' }}>{fmtNum(r.total)}</b></div>)}</div></Card>
      <Card title="Краткий итог" style={{ flex: '1 1 420px', marginBottom: 0 }}><div style={{ color: '#374151', fontSize: 13, lineHeight: 1.65 }}><p>Заявок: <b>{fmtNum(stats.total)}</b>. Одобрено: <b style={{ color: '#047857' }}>{fmtNum(stats.approved)}</b> ({fmtRate(stats.approvalRate)}).</p><p>labor hour price: <b>{fmtMoney(stats.totalPrice)}</b>; одобрено: <b style={{ color: '#047857' }}>{fmtMoney(stats.approvedPrice)}</b>; финансовый процент: <b>{stats.totalPrice > 0 ? fmtRate(stats.financePercent) : '—'}</b>.</p><p style={{ color: '#6B7280' }}>Финансовый процент считается только по заявкам с labor hour price; остальные показатели — по всем заявкам.</p></div></Card>
    </div>
  </div>;
}

function ClaimsView({ rows, total, page, pages, pageSize, setPage, setPageSize, search, setSearch, sort, setSort, onOpen }) {
  const th = (field, label) => <th style={{ ...thStyle, cursor: 'pointer' }} onClick={() => setSort((s) => ({ field, dir: s.field === field && s.dir === 'desc' ? 'asc' : 'desc' }))}>{label}{sort.field === field ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>;
  return <Card title="Заявки" extra={<span style={{ color: '#6B7280', fontSize: 12 }}>всего: <b>{fmtNum(total)}</b></span>}>
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
      <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} placeholder="Поиск: № заявки, Part No., описание…" style={{ flex: '1 1 260px', minWidth: 0, padding: '9px 11px', border: '1px solid #E5E7EB', borderRadius: 8, fontSize: 13, fontWeight: 600 }} />
      <label style={{ ...fieldStyle, flexDirection: 'row', alignItems: 'center' }}>На странице <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} style={{ ...selectStyle, minWidth: 75 }}>{[50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
    </div>
    <div style={tableWrapperStyle}><table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}><thead><tr>{th('claimDate', 'Дата')}{th('applicationNo', 'Application No.')}<th style={thStyle}>Вложения</th>{th('applicant', 'Сотрудник')}{th('modelCode', 'Модель')}{th('partNo', 'Part No.')}{th('quantity', 'Кол-во')}{th('processResult', 'Process result')}<th style={thStyle}>Статус</th>{th('laborHourPrice', 'labor hour price')}</tr></thead><tbody>
      {rows.map((c) => <tr key={c.applicationNo + '|' + c.claimDate} onClick={() => onOpen(c)} style={{ cursor: 'pointer' }}>
        <td style={tdStyle}>{fmtDate(c.claimDate)}</td><td style={tdStyle}>{c.applicationNo}</td>
        <td style={tdStyle}>{c.attachments && c.attachments.length ? c.attachments.slice(0, 2).map((a) => <a key={a.fileId} href={API_BASE + '/api/idms/attachments/download?fileId=' + encodeURIComponent(a.fileId)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ display: 'block', color: '#2563EB', fontSize: 11 }}>{a.fileName && a.fileName.length > 23 ? a.fileName.slice(0, 20) + '…' : a.fileName}</a>) : <span style={{ color: '#9CA3AF' }}>—</span>}</td>
        <td style={tdStyle}>{c.applicant}</td><td style={tdStyle}>{c.modelCode || '—'}</td><td style={tdStyle}>{c.partNo || '—'}</td><td style={tdStyle}>{c.quantity == null ? '—' : fmtNum(c.quantity)}</td><td style={tdStyle}><Badge value={c.processResult} /></td><td style={tdStyle}>{c.status == null ? '—' : 'Код ' + c.status}</td><td style={tdStyle}>{fmtMoney(c.laborHourPrice)}</td>
      </tr>)}
      {!rows.length ? <tr><td colSpan={10} style={{ ...tdStyle, textAlign: 'center', color: '#6B7280', padding: 28 }}>Заявок по выбранным фильтрам нет</td></tr> : null}
    </tbody></table></div>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}><span style={{ color: '#6B7280', fontSize: 12 }}>страница {page + 1} из {pages}</span><div style={{ display: 'flex', gap: 8 }}><button type="button" style={{ ...buttonStyle, background: '#FFFFFF', color: '#374151', border: '1px solid #E5E7EB', boxShadow: 'none' }} disabled={page <= 0} onClick={() => setPage(page - 1)}>← Назад</button><button type="button" style={{ ...buttonStyle, background: '#FFFFFF', color: '#374151', border: '1px solid #E5E7EB', boxShadow: 'none' }} disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Вперёд →</button></div></div>
  </Card>;
}

function SetupView({ status, attachments, schedule, form, setForm, runs, busy, onRefresh, onRun, onSync, onSave }) {
  return <div>
    <div style={chartsRowStyle}>
      <Card title="Частота проверки" style={{ flex: '1 1 380px', marginBottom: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} /> Автоматический сбор</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><input type="number" min="1" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: Number(e.target.value) || 1 }))} style={{ ...selectStyle, minWidth: 80 }} /><select value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} style={selectStyle}><option value="minutes">минут</option><option value="hours">часов</option><option value="days">дней</option><option value="weeks">недель</option><option value="months">месяцев</option></select><button type="button" style={buttonStyle} disabled={busy === 'schedule'} onClick={onSave}>Сохранить</button><button type="button" style={refreshButtonStyle} disabled={busy === 'run'} onClick={onRun}>Проверить сейчас</button></div>
          <div style={hintStyle}>Последняя проверка: {status && status.lastRun ? fmtDateTime(status.lastRun.startedAt) : '—'}; следующая: {schedule && schedule.nextRunAt ? new Date(schedule.nextRunAt).toLocaleString('ru-RU') : '—'}.</div>
        </div>
      </Card>
      <Card title="Вложения из IDMS" style={{ flex: '1 1 380px', marginBottom: 0 }}>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 12 }}><div><div style={{ ...kpiLabelStyle }}>Файлов</div><b style={{ fontSize: 20 }}>{fmtNum(attachments ? attachments.files : 0)}</b></div><div><div style={{ ...kpiLabelStyle }}>Размер</div><b style={{ fontSize: 20 }}>{attachments ? fmtBytes(attachments.bytes) : '—'}</b></div></div>
        <button type="button" style={buttonStyle} disabled={busy === 'attachments' || (attachments && attachments.running)} onClick={onSync}>{attachments && attachments.running ? 'Сбор идёт…' : 'Скачать вложения'}</button>
        <div style={hintStyle}>Оригинальные Excel/фото/видео из IDMS хранятся на сервере; в интерфейсе — ссылки.</div>
      </Card>
    </div>
    <Card title="История проверок" extra={<button type="button" style={refreshButtonStyle} onClick={onRefresh}>Обновить</button>}><div style={tableWrapperStyle}><table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}><thead><tr><th style={thStyle}>Дата</th><th style={thStyle}>Тип</th><th style={thStyle}>Статус</th><th style={thStyle}>Заявок</th><th style={thStyle}>Новых</th><th style={thStyle}>Обновлено</th><th style={thStyle}>Длительность</th><th style={thStyle}>Сообщение</th></tr></thead><tbody>{(runs || []).map((r) => <tr key={r.id}><td style={tdStyle}>{fmtDateTime(r.startedAt)}</td><td style={tdStyle}>{r.trigger === 'manual' ? 'вручную' : r.trigger === 'startup' ? 'при запуске' : 'по расписанию'}</td><td style={tdStyle}><span style={badgeStyle(r.status === 'ok' ? 'ok' : r.status === 'error' ? 'err' : 'warn')}>{r.status}</span></td><td style={tdStyle}>{r.totalFetched == null ? '—' : fmtNum(r.totalFetched)}</td><td style={tdStyle}>{r.newClaims == null ? '—' : fmtNum(r.newClaims)}</td><td style={tdStyle}>{r.updatedClaims == null ? '—' : fmtNum(r.updatedClaims)}</td><td style={tdStyle}>{r.durationMs ? Math.round(r.durationMs / 1000) + ' с' : '—'}</td><td style={{ ...tdStyle, maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.message || ''}>{r.message || '—'}</td></tr>)}{!runs || !runs.length ? <tr><td colSpan="8" style={{ ...tdStyle, textAlign: 'center', color: '#6B7280', padding: 28 }}>Проверок пока не было</td></tr> : null}</tbody></table></div></Card>
  </div>;
}