import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  ReferenceLine, Label, ResponsiveContainer, Cell, LabelList
} from 'recharts';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

const API_BASE = '';

// === КЛИЕНТСКИЙ КЭШ ===
const CACHE_PREFIX = 'drr_logistics_';
const CACHE_TTL_CLIENT = 5 * 60 * 1000; // 5 минут

function getClientCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const { data, timestamp } = JSON.parse(raw);
    if (Date.now() - timestamp > CACHE_TTL_CLIENT) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    return data;
  } catch { return null; }
}

function setClientCache(key, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ data, timestamp: Date.now() }));
  } catch { /* quota exceeded — игнорируем */ }
}

// === ЦВЕТА И СТИЛИ (без изменений) ===
const typeColors = { year: '#4C1D95', month: '#6D28D9', week: '#8B5CF6', day: '#A78BFA' };
const typeBgColors = {
  year: 'rgba(76, 29, 149, 0.1)', month: 'rgba(109, 40, 217, 0.1)',
  week: 'rgba(139, 92, 246, 0.1)', day: 'rgba(167, 139, 250, 0.1)',
};

const cardStyle = { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 24, marginBottom: 30, boxShadow: '0 4px 12px rgba(0,0,0,0.04)', border: '1px solid #F0F0F5' };
const tabStyle = (active) => ({ padding: '10px 28px', borderRadius: 10, border: 'none', fontWeight: 600, fontSize: 15, background: active ? '#8B5CF6' : '#F3F4F6', color: active ? '#FFFFFF' : '#6B7280', cursor: 'pointer', boxShadow: active ? '0 4px 12px rgba(139, 92, 246, 0.25)' : 'none', transition: 'all 0.2s' });
const inputStyle = { padding: '8px 12px', borderRadius: 8, border: '1px solid #D1D5DB', fontSize: 14, background: '#F9FAFB' };
const buttonStyle = { padding: '8px 20px', borderRadius: 8, border: 'none', background: '#8B5CF6', color: 'white', fontWeight: 600, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 };
const thStyle = { textAlign: 'center', fontWeight: 600, color: '#374151', borderBottom: '2px solid #E5E7EB', background: '#F9FAFB', whiteSpace: 'nowrap', padding: '6px 4px', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis' };
const tdStyle = { textAlign: 'center', borderBottom: '1px solid #F0F0F5', color: '#1F2937', whiteSpace: 'nowrap', padding: '4px 4px', fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis' };
const topThStyle = { padding: '10px 12px', textAlign: 'center', fontWeight: 600, color: '#374151', borderBottom: '2px solid #E5E7EB', background: '#F9FAFB', whiteSpace: 'nowrap' };
const topTdStyle = { padding: '8px 12px', textAlign: 'center', borderBottom: '1px solid #F0F0F5', color: '#1F2937' };

const modelShortNames = { 'ESTEO MX': 'MX', 'JELAND J6': 'J6', 'JELAND J7': 'J7', 'TENET A8': 'A8', 'JELAND J8': 'J8' };
const allModelKeys = Object.keys(modelShortNames);

const loadingAnimation = `
  @keyframes loadingDotBlink { 0%, 20% { opacity: 0.2; } 50% { opacity: 1; } 100% { opacity: 0.2; } }
  .loading-dots { display: inline-flex; align-items: baseline; gap: 2px; }
  .loading-dots span { animation: loadingDotBlink 1.4s infinite both; font-weight: 600; color: #6B7280; font-size: 18px; line-height: 1; }
  .loading-dots span:nth-child(2) { animation-delay: 0.2s; }
  .loading-dots span:nth-child(3) { animation-delay: 0.4s; }
  .loading-dots span:nth-child(4) { animation-delay: 0.6s; }
`;

const LoadingDots = ({ label = 'Загрузка', padding = 40 }) => (
  <div style={{ textAlign: 'center', padding }}>
    <style>{loadingAnimation}</style>
    <div className="loading-dots"><span>{label}</span><span>.</span><span>.</span><span>.</span></div>
  </div>
);

export default function DrrLogisticsHistoryPage() {
  const [period, setPeriod] = useState('all');
  const [count, setCount] = useState(3);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [fromCache, setFromCache] = useState(false); // Показываем что данные из кэша

  const [topAbsenceData, setTopAbsenceData] = useState([]);
  const [topAbsenceLoading, setTopAbsenceLoading] = useState(false);

  const getYesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().split('T')[0]; };
  const [absDateFrom, setAbsDateFrom] = useState(getYesterday());
  const [absDateTo, setAbsDateTo] = useState(getYesterday());

  const handlePeriodChange = (newPeriod) => {
    setPeriod(newPeriod);
    if (newPeriod === 'all') { setFromDate(''); setToDate(''); }
    else { const defaults = { year: 2, month: 3, week: 4, day: 14 }; setCount(defaults[newPeriod] || 3); }
  };

  const loadHistory = useCallback(async (forceRefresh = false) => {
    const cacheKey = `history_${period}_${count}_${fromDate}_${toDate}`;

    // Проверяем клиентский кэш (мгновенная загрузка!)
    if (!forceRefresh) {
      const cachedData = getClientCache(cacheKey);
      if (cachedData) {
        setData(cachedData.periods || []);
        setFromCache(true);
        return; // Не делаем запрос — данные уже есть!
      }
    }

    setLoading(true);
    setError(null);
    setFromCache(false);
    try {
      const params = new URLSearchParams({ period });
      if (period !== 'all' && count) params.append('count', count);
      if (period !== 'all' && fromDate && toDate) { params.append('fromDate', fromDate); params.append('toDate', toDate); }

      const res = await fetch(`${API_BASE}/api/drr-logistics-history?${params.toString()}`);
      if (!res.ok) throw new Error('Ошибка загрузки данных');
      const json = await res.json();
      const periods = json.periods || [];
      setData(periods);
      setFromCache(json.fromCache || false);

      // Сохраняем в клиентский кэш
      setClientCache(cacheKey, { periods });
    } catch (err) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [period, count, fromDate, toDate]);

  const loadTopAbsence = useCallback(async (forceRefresh = false) => {
    const cacheKey = `top_${absDateFrom}_${absDateTo}`;

    if (!forceRefresh) {
      const cachedData = getClientCache(cacheKey);
      if (cachedData) {
        setTopAbsenceData(cachedData);
        return;
      }
    }

    setTopAbsenceLoading(true);
    try {
      const params = new URLSearchParams();
      if (absDateFrom) params.append('dateFrom', absDateFrom);
      if (absDateTo) params.append('dateTo', absDateTo);
      const res = await fetch(`${API_BASE}/api/drr-logistics-top-absence?${params.toString()}`);
      if (!res.ok) throw new Error('Ошибка загрузки топа');
      const json = await res.json();
      setTopAbsenceData(json);
      setClientCache(cacheKey, json);
    } catch (err) { console.error(err); }
    finally { setTopAbsenceLoading(false); }
  }, [absDateFrom, absDateTo]);

  // Первоначальная загрузка — с кэшем (мгновенно если есть)
  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => { loadTopAbsence(); }, [loadTopAbsence]);

  const handleRefresh = () => {
    loadHistory(true);
    loadTopAbsence(true);
  };

  const chartData = useMemo(() => data.map(d => ({ label: d.label, type: d.type, drr: d.drr })), [data]);

  const tableData = useMemo(() => {
    const rows = allModelKeys.map(key => ({
      model: modelShortNames[key], fullModel: key,
      cells: data.map(p => { const modelData = p.models && p.models[key]; return modelData ? modelData.drr : ''; }),
    }));
    const totalRow = { model: 'Total', fullModel: 'Total', cells: data.map(p => p.drr) };
    return [...rows, totalRow];
  }, [data]);

  const exportToExcel = () => {
    const exportData = tableData.map(row => {
      const rowObj = { 'Модель': row.model };
      data.forEach((p, idx) => { rowObj[p.label] = row.cells[idx] !== '' ? `${row.cells[idx]}%` : ''; });
      return rowObj;
    });
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DRR Logistics History');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    saveAs(new Blob([buf], { type: 'application/octet-stream' }), `drr_logistics_history_${period}.xlsx`);
  };

  return (
    <div style={{ padding: '20px 30px 20px 16px', fontFamily: 'Inter, Segoe UI, Arial, sans-serif', maxWidth: 1300, margin: '0 auto' }}>
      <h1 style={{ color: '#111827', fontSize: 28, fontWeight: 800, marginBottom: 30 }}>
        DRR Логистика History
        {fromCache && <span style={{ fontSize: 12, color: '#9CA3AF', fontWeight: 400, marginLeft: 12 }}>⚡ из кэша</span>}
      </h1>

      <div style={{ display: 'flex', gap: 12, marginBottom: 30, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>Период:</span>
          <button onClick={() => handlePeriodChange('all')} style={tabStyle(period === 'all')}>Все</button>
          <button onClick={() => handlePeriodChange('year')} style={tabStyle(period === 'year')}>Год</button>
          <button onClick={() => handlePeriodChange('month')} style={tabStyle(period === 'month')}>Месяц</button>
          <button onClick={() => handlePeriodChange('week')} style={tabStyle(period === 'week')}>Неделя</button>
          <button onClick={() => handlePeriodChange('day')} style={tabStyle(period === 'day')}>День</button>
        </div>

        {period !== 'all' && (
          <>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#4B5563' }}>
              Кол-во:
              <input type="number" min="1" max="50" value={count} onChange={(e) => setCount(parseInt(e.target.value, 10) || 1)} style={{ ...inputStyle, width: 80 }} />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>От:</span>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} style={inputStyle} />
              <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>По:</span>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} style={inputStyle} />
              {(fromDate || toDate) && (
                <button onClick={() => { setFromDate(''); setToDate(''); }} style={{ ...buttonStyle, background: '#9CA3AF', padding: '4px 10px' }}>✕</button>
              )}
            </div>
          </>
        )}

        <button onClick={handleRefresh} style={buttonStyle}>🔄 Обновить</button>
        <button onClick={exportToExcel} style={{ ...buttonStyle, background: '#059669' }}>📥 Экспорт</button>
      </div>

      <div style={cardStyle}>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: '#8B5CF6', marginBottom: 20 }}>Динамика DRR Логистики</h2>

        {loading ? (
          <LoadingDots label="Загрузка данных" padding={40} />
        ) : error ? (
          <p style={{ textAlign: 'center', color: '#DC2626', padding: 20 }}>❌ {error}</p>
        ) : (
          <>
            <ResponsiveContainer width="100%" height={350}>
              <BarChart data={chartData} margin={{ top: 20, right: 60, left: 20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                <ReferenceLine y={80} stroke="#EF4444" strokeDasharray="5 5">
                  <Label value="80%" position="right" style={{ fill: '#EF4444', fontSize: 14, fontWeight: 700 }} />
                </ReferenceLine>
                <Bar dataKey="drr" barSize={25} radius={[6, 6, 0, 0]}>
                  {chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={typeColors[entry.type] || '#8B5CF6'} />
                  ))}
                  <LabelList dataKey="drr" position="top" formatter={(v) => `${v}%`} style={{ fill: '#1F2937', fontSize: 11, fontWeight: 600 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>

            <div style={{ overflowX: 'auto', marginTop: 12, paddingRight: 60 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, width: '8%', paddingLeft: 12 }}>Модель</th>
                    {data.map((p, idx) => (
                      <th key={idx} style={{ ...thStyle, backgroundColor: typeBgColors[p.type] || '#F9FAFB' }}>{p.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableData.map((row, rowIdx) => (
                    <tr key={rowIdx} style={{ backgroundColor: rowIdx % 2 === 0 ? '#FFFFFF' : '#F9FAFB' }}>
                      <td style={{ ...tdStyle, fontWeight: 700, paddingLeft: 12 }}>{row.model}</td>
                      {data.map((p, colIdx) => (
                        <td key={colIdx} style={{ ...tdStyle, backgroundColor: typeBgColors[p.type] || 'transparent' }}>
                          {row.cells[colIdx] !== '' ? `${row.cells[colIdx]}%` : ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div style={{ ...cardStyle, width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#1F2937' }}>Топ дефектов отсутствия</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>с</span>
            <input type="date" value={absDateFrom} onChange={e => setAbsDateFrom(e.target.value)} style={inputStyle} />
            <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>по</span>
            <input type="date" value={absDateTo} onChange={e => setAbsDateTo(e.target.value)} style={inputStyle} />
          </div>
        </div>

        {topAbsenceLoading ? (
          <LoadingDots label="Загрузка" padding={30} />
        ) : topAbsenceData.length === 0 ? (
          <p style={{ color: '#6B7280', textAlign: 'center', padding: 10 }}>Нет данных за выбранный период</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr>
                <th style={{ ...topThStyle, textAlign: 'left', paddingLeft: 16 }}>Дефект (Деталь - Тип)</th>
                <th style={{ ...topThStyle, width: 150 }}>Количество (VIN)</th>
              </tr>
            </thead>
            <tbody>
              {topAbsenceData.map((item, idx) => (
                <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? '#F9FAFB' : 'white' }}>
                  <td style={{ ...topTdStyle, textAlign: 'left', paddingLeft: 16 }}>{item.defect}</td>
                  <td style={{ ...topTdStyle, fontWeight: 600 }}>{item.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}