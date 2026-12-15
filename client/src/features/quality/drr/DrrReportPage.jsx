import {ShopDirectory, UnlinkedExport, TypeSelect, request} from './ShopDirectory';
import React, { useState, useEffect, useMemo } from 'react';
import { QualityBars, QualityPie } from '../../../components/QualityChart';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

const API_BASE = '';

const modelColors = {
  'ESTEO MX': '#F59E0B',
  'JELAND J6': '#6EE7B7',
  'JELAND J7': '#8B5CF6',
  'TENET A8': '#3B82F6',
  'JELAND J8': '#EC4899',
};

const modelShortNames = {
  'ESTEO MX': 'MX',
  'JELAND J6': 'J6',
  'JELAND J7': 'J7',
  'TENET A8': 'A8',
  'JELAND J8': 'J8',
  'total': 'Total'
};

const typeColors = {
  year: '#F0F9FF',
  month: '#F0FFF4',
  week: '#FFF7ED',
  day: '#FEF2F2',
};

const barTypeColors = {
  year: '#0284C7',
  month: '#16A34A',
  week: '#EA580C',
  day: '#DC2626',
};

const cardStyle = {
  backgroundColor: '#FFFFFF',
  borderRadius: 16,
  padding: 24,
  marginBottom: 30,
  boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
  border: '1px solid #F0F0F5',
};

const tabStyle = (active) => ({
  padding: '10px 28px',
  borderRadius: 10,
  border: 'none',
  fontWeight: 600,
  fontSize: 15,
  background: active ? '#2563EB' : '#F3F4F6',
  color: active ? '#FFFFFF' : '#6B7280',
  cursor: 'pointer',
  boxShadow: active ? '0 4px 12px rgba(37,99,235,0.25)' : 'none',
  transition: 'all 0.2s',
});

const inputStyle = {
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid #D1D5DB',
  fontSize: 14,
  background: '#F9FAFB',
};

const buttonStyle = {
  padding: '8px 20px',
  borderRadius: 8,
  border: 'none',
  background: '#2563EB',
  color: 'white',
  fontWeight: 600,
  fontSize: 14,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const PIE_COLORS = ['#3B82F6', '#F59E0B', '#10B981', '#EF4444', '#8B5CF6', '#EC4899', '#6366F1', '#14B8A6', '#F97316', '#84CC16', '#DC2626', '#059669'];

const shopNames = {
  AS: 'Цех сборки (AS)',
  BS: 'Цех сварки (BS)',
  PS: 'Цех окраски (PS)',
  LS: 'Логистика (LS)',
};

const shopColors = {
  AS: '#F59E0B',
  BS: '#3B82F6',
  PS: '#10B981',
  LS: '#8B5CF6',
};

// === Анимация загрузки ===
const loadingAnimation = `
  @keyframes loadingDotBlink {
    0%, 20% { opacity: 0.2; }
    50% { opacity: 1; }
    100% { opacity: 0.2; }
  }
  .loading-dots {
    display: inline-flex;
    align-items: baseline;
    gap: 2px;
  }
  .loading-dots span {
    animation: loadingDotBlink 1.4s infinite both;
    font-weight: 600;
    color: #6B7280;
    font-size: 18px;
    line-height: 1;
  }
  .loading-dots span:nth-child(2) { animation-delay: 0.2s; }
  .loading-dots span:nth-child(3) { animation-delay: 0.4s; }
  .loading-dots span:nth-child(4) { animation-delay: 0.6s; }
`;

const LoadingDots = ({ label = 'Загрузка', padding = 40 }) => (
  <div style={{ textAlign: 'center', padding }}>
    <style>{loadingAnimation}</style>
    <div className="loading-dots">
      <span>{label}</span><span>.</span><span>.</span><span>.</span>
    </div>
  </div>
);

export default function DrrReportPage() {
  const [activeTab, setActiveTab] = useState('factory');
  const [selectedModel, setSelectedModel] = useState('ALL');
  const [period, setPeriod] = useState('all');
  const [count, setCount] = useState(3);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dataPoints, setDataPoints] = useState([]);
  const [loading, setLoading] = useState(false);

  // ==== DPU OFF retro ====
  const [dpuOffDataPoints, setDpuOffDataPoints] = useState([]);
  const [dpuOffLoading, setDpuOffLoading] = useState(false);

  const [shopTab, setShopTab] = useState('graphs');
  const [drrData, setDrrData] = useState(null);
  const [drrLoading, setDrrLoading] = useState(false);
  const [shopData, setShopData] = useState(null);
  const [shopLoading, setShopLoading] = useState(false);
  const [shopModel, setShopModel] = useState('ALL');
  const [graphType,setGraphType]=useState('all');
  const [topType,setTopType]=useState('all');
  const [reportError,setReportError]=useState('');

  // ==== ТАБЛИЦЫ ИЗ DAILY DASHBOARD ====
  const yesterday = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split('T')[0];
  }, []);

  // DRR TOP 3
  const [showTop3Filter, setShowTop3Filter] = useState(false);
  const [top3DateFrom, setTop3DateFrom] = useState(yesterday);
  const [top3DateTo, setTop3DateTo] = useState(yesterday);
  const [top3Data, setTop3Data] = useState([]);
  const [top3Loading, setTop3Loading] = useState(false);

  // TOP 5 A/B
  const [showTop5Filter, setShowTop5Filter] = useState(false);
  const [showGradeFilter, setShowGradeFilter] = useState(false);
  const [top5DateFrom, setTop5DateFrom] = useState(yesterday);
  const [top5DateTo, setTop5DateTo] = useState(yesterday);
  const [selectedGrades, setSelectedGrades] = useState(['A', 'B', 'A1', 'B1']);
  const [availableGrades, setAvailableGrades] = useState([]);
  const [top5Data, setTop5Data] = useState([]);
  const [top5Loading, setTop5Loading] = useState(false);

  // DRR TOP 3 — неделя
  const [weekTop3Data, setWeekTop3Data] = useState([]);
  const [weekTop3Loading, setWeekTop3Loading] = useState(false);
  const [selectedWeekOffset, setSelectedWeekOffset] = useState(0);
  const [shiftFilter, setShiftFilter] = useState('all');

  // Список последних 4 недель
  const weekOptions = useMemo(() => {
    const options = [];
    const today = new Date();
    for (let i = 0; i < 4; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() - i * 7);
      const day = d.getDay();
      const monday = new Date(d);
      monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      const weekNum = (() => {
        const target = new Date(monday);
        const dayNr = (target.getDay() + 6) % 7;
        target.setDate(target.getDate() - dayNr + 3);
        const firstThursday = target.valueOf();
        target.setMonth(0, 1);
        if (target.getDay() !== 4) target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
        return 1 + Math.ceil((firstThursday - target) / 604800000);
      })();
      options.push({
        value: i,
        label: `CW${weekNum} (${monday.toISOString().split('T')[0]} – ${sunday.toISOString().split('T')[0]})`,
        start: monday.toISOString().split('T')[0],
        end: sunday.toISOString().split('T')[0],
        weekNum,
      });
    }
    return options;
  }, []);

  const currentWeek = weekOptions[selectedWeekOffset];

  const availableModels = ['ALL', 'ESTEO MX', 'JELAND J6', 'JELAND J7', 'JELAND J8', 'TENET A8'];

  const handlePeriodChange = (newPeriod) => {
    setPeriod(newPeriod);
    if (newPeriod === 'all') {
      setFromDate('');
      setToDate('');
    } else {
      const defaults = { year: 2, month: 3, week: 4, day: 14 };
      setCount(defaults[newPeriod] || 3);
    }
  };

  // ==== DRR загрузка ====
  useEffect(() => {
    if (activeTab !== 'factory') return;
    setLoading(true);
    const params = new URLSearchParams({ period });
    if (period !== 'all' && count) params.append('count', count);
    if (period !== 'all' && fromDate && toDate) {
      params.append('fromDate', fromDate);
      params.append('toDate', toDate);
    }
    fetch(`${API_BASE}/api/drr-retrospective?${params.toString()}`)
      .then(res => res.json())
      .then(json => {
        setDataPoints(json.dataPoints || []);
        setLoading(false);
      })
      .catch(err => {
        console.error('Ошибка загрузки DRR:', err);
        setLoading(false);
      });
  }, [activeTab, period, count, fromDate, toDate]);

  // ==== DPU OFF загрузка ====
  useEffect(() => {
    if (activeTab !== 'factory') return;
    setDpuOffLoading(true);
    const params = new URLSearchParams({ period });
    if (period !== 'all' && count) params.append('count', count);
    if (period !== 'all' && fromDate && toDate) {
      params.append('fromDate', fromDate);
      params.append('toDate', toDate);
    }
    fetch(`${API_BASE}/api/dpu-off-retrospective?${params.toString()}`)
      .then(res => res.json())
      .then(json => {
        setDpuOffDataPoints(json.dataPoints || []);
        setDpuOffLoading(false);
      })
      .catch(err => {
        console.error('Ошибка загрузки DPU OFF:', err);
        setDpuOffLoading(false);
      });
  }, [activeTab, period, count, fromDate, toDate]);

  // ==== Загрузка таблиц из Daily Dashboard ====
  const loadTop3 = () => {
    setTop3Loading(true);
    const params = new URLSearchParams({
      dateFrom: top3DateFrom,
      dateTo: top3DateTo,
    });
    fetch(`${API_BASE}/api/daily-dashboard-top3?${params.toString()}`)
      .then(res => res.json())
      .then(json => {
        setTop3Data(json || []);
        setTop3Loading(false);
      })
      .catch(() => setTop3Loading(false));
  };

  const loadTop5 = () => {
    setTop5Loading(true);
    const params = new URLSearchParams({
      dateFrom: top5DateFrom,
      dateTo: top5DateTo,
    });
    if (selectedGrades.length > 0) {
      params.append('grades', selectedGrades.join(','));
    }
    fetch(`${API_BASE}/api/daily-dashboard-top5?${params.toString()}`)
      .then(res => res.json())
      .then(json => {
        setTop5Data(json || []);
        setTop5Loading(false);
      })
      .catch(() => setTop5Loading(false));
  };

  const handleGradeToggle = (grade) => {
    setSelectedGrades(prev => prev.includes(grade) ? prev.filter(g => g !== grade) : [...prev, grade]);
  };

  // Список классов дефектов
  useEffect(() => {
    if (activeTab !== 'factory') return;
    fetch(`${API_BASE}/api/problem-grades`)
      .then(res => res.json())
      .then(grades => setAvailableGrades(grades || []))
      .catch(() => {});
  }, [activeTab]);

  // Загрузка TOP 3 и TOP 5
  useEffect(() => {
    if (activeTab !== 'factory') return;
    loadTop3();
  }, [activeTab, top3DateFrom, top3DateTo]);

  useEffect(() => {
    if (activeTab !== 'factory') return;
    loadTop5();
  }, [activeTab, top5DateFrom, top5DateTo, selectedGrades]);

  // Загрузка недельного TOP 3
  useEffect(() => {
    if (activeTab !== 'factory' || !currentWeek) return;
    setWeekTop3Loading(true);
    const params = new URLSearchParams({
      dateFrom: currentWeek.start,
      dateTo: currentWeek.end,
      shift: shiftFilter,
    });
    fetch(`${API_BASE}/api/daily-dashboard-week-top3?${params.toString()}`)
      .then(res => res.json())
      .then(json => setWeekTop3Data(json || []))
      .catch(() => setWeekTop3Data([]))
      .finally(() => setWeekTop3Loading(false));
  }, [activeTab, currentWeek.start, currentWeek.end, shiftFilter]);

  useEffect(()=>{
    if(activeTab!=='workshops'||shopTab==='mapping')return;
    const controller=new AbortController();
    const graph=shopTab==='graphs';
    const setData=graph?setDrrData:setShopData;
    const setBusy=graph?setDrrLoading:setShopLoading;
    const params=new URLSearchParams({model:shopModel,defectType:graph?graphType:topType});
    if(!graph)params.set('shop',shopTab);
    setBusy(true);setData(null);setReportError('');
    request('/api/'+(graph?'drr-by-shop':'shop-top-defects')+'?'+params,{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setData(data);})
      .catch(err=>{if(!controller.signal.aborted)setReportError(err.message);})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[activeTab,shopTab,shopModel,graphType,topType]);

  const chartData = useMemo(() => {
    return dataPoints.map(point => {
      const modelValues = Object.entries(point)
        .filter(([key]) => key !== 'label' && key !== 'type' && key !== 'total')
        .map(([, val]) => val)
        .filter(v => v !== null && v !== undefined);
      const max = modelValues.length > 0 ? Math.max(...modelValues) : 0;
      return { ...point, maxValue: max };
    });
  }, [dataPoints]);

  const barDataKey = selectedModel === 'ALL' ? 'maxValue' : selectedModel;
  const modelKeys = Object.keys(modelColors);

  const dpuOffChartData = useMemo(() => {
    return dpuOffDataPoints.map(point => {
      const modelValues = Object.entries(point)
        .filter(([key]) => key !== 'label' && key !== 'type' && key !== 'total')
        .map(([, val]) => val)
        .filter(v => v !== null && v !== undefined);
      const max = modelValues.length > 0 ? Math.max(...modelValues) : 0;
      return { ...point, maxValue: max };
    });
  }, [dpuOffDataPoints]);

  const dpuOffBarDataKey = selectedModel === 'ALL' ? 'total' : selectedModel;

  const totalCols = chartData.length + 1;
  const colWidth = `${100 / totalCols}%`;

  const shopChartData = useMemo(() => {
    if (!drrData) return [];
    return drrData.weeks.map((week, idx) => {
      const asValue = parseFloat(drrData.AS?.[idx]) || 0;
      const bsValue = parseFloat(drrData.BS?.[idx]) || 0;
      const psValue = parseFloat(drrData.PS?.[idx]) || 0;
      const lsValue = parseFloat(drrData.LS?.[idx]) || 0;

      return {
        week,
        AS: Math.max(0, Math.min(100, 100 - asValue)),
        BS: bsValue,
        PS: psValue,
        LS: lsValue,
      };
    });
  }, [drrData]);

  const pieData = useMemo(() => {
    if (!shopData || !shopData.data.length) return [];
    const lastWeek = shopData.weeks[shopData.weeks.length - 1];
    return shopData.data
      .map(d => ({ name: d.name, value: d[lastWeek] || 0 }))
      .filter(d => d.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [shopData]);

  const exportShopTable = () => {
    if (!shopData || !shopData.data.length) return;
    const exportData = shopData.data.map(d => ({
      'Дефект': d.name,
      ...shopData.weeks.reduce((acc, w) => ({ ...acc, [w]: d[w] || 0 }), {}),
    }));
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Топ дефектов');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    saveAs(new Blob([buf], { type: 'application/octet-stream' }), `Топ_дефектов_${shopTab}.xlsx`);
  };

  return (
    <div style={{ padding: '20px 30px 20px 16px', fontFamily: 'Inter, Segoe UI, Arial, sans-serif', maxWidth: 1300, margin: '0 auto' }}>
      <h1 style={{ color: '#111827', fontSize: 28, fontWeight: 800, marginBottom: 30 }}>DRR Report</h1>

      <div style={{ display: 'flex', gap: 12, marginBottom: 30 }}>
        <button onClick={() => setActiveTab('factory')} style={tabStyle(activeTab === 'factory')}>По заводу</button>
        <button onClick={() => setActiveTab('workshops')} style={tabStyle(activeTab === 'workshops')}>По цехам</button>
        <button onClick={() => setActiveTab('cp78')} style={tabStyle(activeTab === 'cp78')}>По CP7/СР8</button>
      </div>

      {activeTab === 'factory' && (
        <>
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
              <h2 style={{ fontSize: 22, fontWeight: 700, color: '#1F2937' }}>Выход годной продукции с первого раза - Ретроспектива</h2>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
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
                      Кол-во периодов:
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={count}
                        onChange={(e) => setCount(parseInt(e.target.value, 10) || 1)}
                        style={{ ...inputStyle, width: 80 }}
                      />
                    </label>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>От:</span>
                      <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} style={inputStyle} />
                      <span style={{ fontSize: 14, fontWeight: 600, color: '#4B5563' }}>По:</span>
                      <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} style={inputStyle} />
                      {(fromDate || toDate) && (
                        <button
                          onClick={() => { setFromDate(''); setToDate(''); }}
                          style={{ ...buttonStyle, background: '#9CA3AF', padding: '4px 10px' }}
                        >✕</button>
                      )}
                    </div>
                  </>
                )}
                <label style={{ fontSize: 14, color: '#4B5563', display: 'flex', alignItems: 'center', gap: 6 }}>
                  Модель:
                  <select value={selectedModel} onChange={e => setSelectedModel(e.target.value)} style={inputStyle}>
                    <option value="ALL">Все</option>
                    {modelKeys.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              </div>
            </div>

            {loading ? (
              <LoadingDots label="Загрузка данных" padding={20} />
            ) : (
              <>
                <QualityBars data={chartData} height={350} category="label" series={[{key: barDataKey, color: entry => barTypeColors[entry.type], width: 28}]} max={100} target={80} unit="%" />

                <div style={{ overflowX: 'auto', marginTop: 12, paddingRight: 45 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F9FAFB' }}>
                        <th style={{ ...thStyle, width: colWidth, paddingLeft: 16 }}>Модель</th>
                        {chartData.map((point, idx) => (
                          <th key={idx} style={{ ...thStyle, width: colWidth, backgroundColor: typeColors[point.type] }}>
                            {point.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedModel === 'ALL' ? [...modelKeys, 'total'] : [selectedModel]).map(modelKey => (
                        <tr key={modelKey} style={{
                          backgroundColor: modelKey === 'total' ? '#F3F4F6' : 'white',
                          fontWeight: modelKey === 'total' ? 700 : 400,
                          display: (selectedModel !== 'ALL' && modelKey === 'total') ? 'none' : undefined,
                        }}>
                          <td style={{ ...tdStyle, width: colWidth, paddingLeft: 16 }}>
                            {modelShortNames[modelKey] || modelKey}
                          </td>
                          {chartData.map((point, idx) => {
                            const val = modelKey === 'total' ? point.maxValue : point[modelKey];
                            return (
                              <td key={idx} style={{
                                ...tdStyle, width: colWidth, backgroundColor: typeColors[point.type],
                                color: val !== null && val !== undefined ? '#1F2937' : '#9CA3AF'
                              }}>
                                {val !== null && val !== undefined ? `${val}%` : ''}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
              <h2 style={{ fontSize: 22, fontWeight: 700, color: '#1F2937' }}>DPU OFF - Ретроспектива</h2>
            </div>
            {dpuOffLoading ? (
              <LoadingDots label="Загрузка данных" padding={20} />
            ) : (
              <>
                <QualityBars data={dpuOffChartData} height={350} category="label" series={[{key: dpuOffBarDataKey, color: entry => barTypeColors[entry.type], width: 28}]} target={2} />

                <div style={{ overflowX: 'auto', marginTop: 12, paddingRight: 45 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#F9FAFB' }}>
                        <th style={{ ...thStyle, width: colWidth, paddingLeft: 16 }}>Модель</th>
                        {dpuOffChartData.map((point, idx) => (
                          <th key={idx} style={{ ...thStyle, width: colWidth, backgroundColor: typeColors[point.type] }}>
                            {point.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedModel === 'ALL' ? [...modelKeys, 'total'] : [selectedModel]).map(modelKey => (
                        <tr key={modelKey} style={{
                          backgroundColor: modelKey === 'total' ? '#F3F4F6' : 'white',
                          fontWeight: modelKey === 'total' ? 700 : 400,
                          display: (selectedModel !== 'ALL' && modelKey === 'total') ? 'none' : undefined,
                        }}>
                          <td style={{ ...tdStyle, width: colWidth, paddingLeft: 16 }}>
                            {modelShortNames[modelKey] || modelKey}
                          </td>
                          {dpuOffChartData.map((point, idx) => {
                            const val = modelKey === 'total' ? point.total : point[modelKey];
                            return (
                              <td key={idx} style={{
                                ...tdStyle, width: colWidth, backgroundColor: typeColors[point.type],
                                color: val !== null && val !== undefined ? '#1F2937' : '#9CA3AF'
                              }}>
                                {val !== null && val !== undefined ? val : ''}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 20 }}>
            <div style={{ ...cardStyle, flex: 1, minWidth: 300 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 style={{ fontSize: 18, fontWeight: 700, color: '#1F2937', margin: 0 }}>DRR TOP 3</h2>
                <button onClick={() => setShowTop3Filter(!showTop3Filter)} style={{
                  background: showTop3Filter ? '#2563EB' : '#F3F4F6',
                  color: showTop3Filter ? '#FFFFFF' : '#374151',
                  border: 'none', padding: '6px 14px', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer',
                }}>{showTop3Filter ? 'Скрыть фильтр' : 'Фильтр'}</button>
              </div>
              {showTop3Filter && (
                <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: '#6B7280' }}>с</span>
                  <input type="date" value={top3DateFrom} onChange={e => setTop3DateFrom(e.target.value)} style={inputStyle} />
                  <span style={{ fontSize: 12, color: '#6B7280' }}>по</span>
                  <input type="date" value={top3DateTo} onChange={e => setTop3DateTo(e.target.value)} style={inputStyle} />
                </div>
              )}
              {top3Loading ? <LoadingDots padding={10} /> : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>DEFECT</th>
                      <th style={thStyle}>COUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top3Data.length === 0 ? (
                      <tr><td colSpan={2} style={{ ...tdStyle, color: '#94A3B8' }}>Нет данных</td></tr>
                    ) : top3Data.map((item, idx) => (
                      <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? '#F9FAFB' : 'white' }}>
                        <td style={tdStyle}>{item.defect}</td>
                        <td style={tdStyle}>{item.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ ...cardStyle, flex: 1, minWidth: 300 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 style={{ fontSize: 18, fontWeight: 700, color: '#1F2937', margin: 0 }}>TOP 5 A/B дефектов на CP7 и CP8</h2>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => setShowTop5Filter(!showTop5Filter)} style={{
                    background: showTop5Filter ? '#2563EB' : '#F3F4F6',
                    color: showTop5Filter ? '#FFFFFF' : '#374151',
                    border: 'none', padding: '6px 14px', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer',
                  }}>{showTop5Filter ? 'Скрыть фильтр' : 'Фильтр'}</button>
                  <button onClick={() => setShowGradeFilter(!showGradeFilter)} style={{
                    background: showGradeFilter ? '#2563EB' : '#F3F4F6',
                    color: showGradeFilter ? '#FFFFFF' : '#374151',
                    border: 'none', padding: '6px 14px', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer',
                  }}>{showGradeFilter ? 'Скрыть классы' : 'Классы дефектов'}</button>
                </div>
              </div>
              {showTop5Filter && (
                <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: '#6B7280' }}>с</span>
                  <input type="date" value={top5DateFrom} onChange={e => setTop5DateFrom(e.target.value)} style={inputStyle} />
                  <span style={{ fontSize: 12, color: '#6B7280' }}>по</span>
                  <input type="date" value={top5DateTo} onChange={e => setTop5DateTo(e.target.value)} style={inputStyle} />
                </div>
              )}
              {showGradeFilter && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {availableGrades.map(grade => (
                    <label key={grade} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" checked={selectedGrades.includes(grade)} onChange={() => handleGradeToggle(grade)} />
                      {grade}
                    </label>
                  ))}
                </div>
              )}
              {top5Loading ? <LoadingDots padding={10} /> : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>DEFECT</th>
                      <th style={thStyle}>COUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top5Data.length === 0 ? (
                      <tr><td colSpan={2} style={{ ...tdStyle, color: '#94A3B8' }}>Нет данных</td></tr>
                    ) : top5Data.map((item, idx) => (
                      <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? '#F9FAFB' : 'white' }}>
                        <td style={tdStyle}>{item.defect}</td>
                        <td style={tdStyle}>{item.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 12 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: '#1F2937', margin: 0 }}>
                DRR TOP 3 — неделя CW{currentWeek?.weekNum}
                <span style={{ fontSize: 14, fontWeight: 400, color: '#6B7280', marginLeft: 8 }}>
                  ({currentWeek?.start} – {currentWeek?.end})
                </span>
              </h2>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <select value={selectedWeekOffset} onChange={e => setSelectedWeekOffset(Number(e.target.value))} style={{ ...inputStyle, fontWeight: 500 }}>
                  {weekOptions.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
                <select value={shiftFilter} onChange={e => setShiftFilter(e.target.value)} style={{ ...inputStyle, fontWeight: 500 }}>
                  <option value="all">Сутки</option>
                  <option value="day">День</option>
                  <option value="evening">Вечер</option>
                  <option value="night">Ночь</option>
                </select>
              </div>
            </div>
            {weekTop3Loading ? <LoadingDots padding={10} /> : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr>
                    <th style={thStyle}>DEFECT</th>
                    <th style={{ ...thStyle, width: 120 }}>COUNT</th>
                  </tr>
                </thead>
                <tbody>
                  {weekTop3Data.length === 0 ? (
                    <tr><td colSpan={2} style={{ ...tdStyle, color: '#94A3B8' }}>Нет данных</td></tr>
                  ) : weekTop3Data.map((item, idx) => (
                    <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? '#F9FAFB' : 'white' }}>
                      <td style={{ ...tdStyle, textAlign: 'left' }}>{item.defect}</td>
                      <td style={tdStyle}>{item.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {activeTab === 'workshops' && (
        <>
          <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
            <button onClick={() => setShopTab('graphs')} style={{
              ...tabStyle(shopTab === 'graphs'),
              background: shopTab === 'graphs' ? '#2563EB' : '#F3F4F6',
            }}>📊 Графики</button>
            <button onClick={() => setShopTab('AS')} style={{
              ...tabStyle(shopTab === 'AS'),
              background: shopTab === 'AS' ? '#F59E0B' : '#F3F4F6',
            }}>🔧 Цех сборки</button>
            <button onClick={() => setShopTab('BS')} style={{
              ...tabStyle(shopTab === 'BS'),
              background: shopTab === 'BS' ? '#3B82F6' : '#F3F4F6',
            }}>🔩 Цех сварки</button>
            <button onClick={() => setShopTab('PS')} style={{
              ...tabStyle(shopTab === 'PS'),
              background: shopTab === 'PS' ? '#10B981' : '#F3F4F6',
            }}>🎨 Цех окраски</button>
            <button onClick={() => setShopTab('LS')} style={{
              ...tabStyle(shopTab === 'LS'),
              background: shopTab === 'LS' ? '#8B5CF6' : '#F3F4F6',
            }}>🚚 Логистика</button>

            <button style={tabStyle(shopTab==='mapping')} onClick={()=>setShopTab('mapping')}>Привязка бригад</button>
            <UnlinkedExport models={availableModels}/>
          </div>
          <details className="drr-help"><summary>Как рассчитывается отчёт</summary><p>Дефект относится к цеху бригады, назначенной в бригадном отчёте. Одной бригаде можно назначить один цех. Отсутствие на посту PIP относится к LS в первую очередь.</p><p>Online — дефект создан до первого сканирования CP72 в MES или в течение 15 минут после него включительно. Остальные дефекты относятся к Offline. Знаменатель для всех цехов — число уникальных VIN в трекинге за неделю с учётом модели. Для AS график показывает 100 − DRR.</p><p>В выгрузке непривязанных указано, чего не хватает: назначения бригады для дефекта или цеха для бригады.</p></details>
          {shopTab==='mapping'&&<ShopDirectory/>}
          {shopTab==='graphs'&&<div className="drr-fields drr-graph-filters">
            <label>Модель <select value={shopModel} onChange={e=>setShopModel(e.target.value)} style={inputStyle}>{availableModels.map(m=><option key={m} value={m}>{m==='ALL'?'Все':m}</option>)}</select></label>
            <TypeSelect value={graphType} onChange={setGraphType}/>
          </div>}
          {reportError&&shopTab!=='mapping'&&<p role="alert">{reportError}</p>}
          {shopTab === 'graphs' && (
            <>
              {drrLoading ? (
                <LoadingDots />
              ) : shopChartData.length > 0 ? (
                <>
                  <div style={cardStyle}>
                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#F59E0B', marginBottom: 20 }}>🔧 Цех сборки (AS) — % дефектов</h2>
                    <QualityBars data={shopChartData} height={250} category="week" series={[{key: 'AS', color: "#F59E0B", width: 40}]} max={100} unit="%" digits={2} />
                  </div>

                  <div style={cardStyle}>
                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#3B82F6', marginBottom: 20 }}>🔩 Цех сварки (BS) — DRR %</h2>
                    <QualityBars data={shopChartData} height={250} category="week" series={[{key: 'BS', color: "#3B82F6", width: 40}]} min={({min}) => min - 3} max={({max}) => max + 3} unit="%" digits={2} />
                  </div>

                  <div style={cardStyle}>
                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#10B981', marginBottom: 20 }}>🎨 Цех окраски (PS) — DRR %</h2>
                    <QualityBars data={shopChartData} height={250} category="week" series={[{key: 'PS', color: "#10B981", width: 40}]} min={({min}) => min - 3} max={({max}) => max + 3} unit="%" digits={2} />
                  </div>

                  {/* НОВЫЙ ГРАФИК ЛОГИСТИКИ */}
                  <div style={cardStyle}>
                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#8B5CF6', marginBottom: 20 }}>🚚 Логистика (LS) — DRR %</h2>
                    <QualityBars data={shopChartData} height={250} category="week" series={[{key: 'LS', color: "#8B5CF6", width: 40}]} min={({min}) => min - 3} max={({max}) => max + 3} unit="%" digits={2} />
                  </div>

                </>
              ) : (
                <p style={{ textAlign: 'center', padding: 40, color: '#6B7280' }}>Нет данных для выбранных фильтров.</p>
              )}
            </>
          )}

          {['AS', 'BS', 'PS', 'LS'].includes(shopTab) && (
            <div style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
                <h2 style={{ fontSize: 20, fontWeight: 700, color: shopColors[shopTab], margin: 0 }}>
                  {shopNames[shopTab]}
                </h2>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#4B5563', fontWeight: 500 }}>
                    Модель:
                    <select value={shopModel} onChange={e => setShopModel(e.target.value)} style={inputStyle}>
                      {availableModels.map(m => <option key={m} value={m}>{m === 'ALL' ? 'Все' : m}</option>)}
                    </select>
                  </label>
                  <button onClick={exportShopTable} style={{ ...buttonStyle, background: '#059669' }}>
                    📊 Экспорт
                  </button>
                </div>
              </div>

              <div className="drr-fields drr-graph-filters"><TypeSelect value={topType} onChange={setTopType}/></div>
              {shopLoading ? (
                <LoadingDots />
              ) : shopData && shopData.data.length > 0 ? (
                <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start' }}>
                  <div style={{ flex: '0 0 40%', maxWidth: '40%' }}>
                    <h3 style={{ fontWeight: 600, color: '#1F2937', marginBottom: 16, fontSize: 18 }}>
                      Доля дефектов {shopTab}
                    </h3>
                    <QualityPie data={pieData} colors={PIE_COLORS} height={300} outer={120} labels />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16, alignItems: 'flex-start' }}>
                      {pieData.map((d, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 14, color: '#1F2937', textAlign: 'left' }}>
                          <span style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: PIE_COLORS[i % PIE_COLORS.length], display: 'inline-block', flexShrink: 0, marginTop: 3 }} />
                          <span style={{ lineHeight: 1.3 }}>{d.name} ({d.value})</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ flex: '0 0 60%', maxWidth: '60%', overflowX: 'auto' }}>
                    <h3 style={{ fontWeight: 600, color: '#1F2937', marginBottom: 16, fontSize: 18 }}>
                      Топы дефектов {shopTab}
                    </h3>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                      <thead>
                        <tr style={{ backgroundColor: '#F9FAFB' }}>
                          <th style={{ ...thStyle, textAlign: 'left', paddingLeft: 12 }}>Дефект</th>
                          {shopData.weeks.map(week => (
                            <th key={week} style={{ ...thStyle, textAlign: 'center' }}>{week}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {shopData.data.map((row, idx) => (
                          <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F9FAFB' }}>
                            <td style={{ ...tdStyle, textAlign: 'left', paddingLeft: 12, whiteSpace: 'normal', wordBreak: 'break-word', minWidth: 150 }}>{row.name}</td>
                            {shopData.weeks.map(week => (
                              <td key={week} style={{ ...tdStyle, textAlign: 'center', fontWeight: 600 }}>
                                {row[week] || ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <p style={{ textAlign: 'center', padding: 40, color: '#6B7280' }}>Нет данных для выбранных фильтров.</p>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'cp78' && (
        <div style={cardStyle}>
          <p style={{ fontSize: 16, color: '#374151', marginBottom: 20, textAlign: 'center' }}>
            Отчёт по дефектам CP7/CP8 (DRR Defects Top).
          </p>
          <div style={{ textAlign: 'center' }}>
            <a
              href="/mpp-weekly-top"
              style={{
                display: 'inline-block',
                padding: '12px 28px',
                backgroundColor: '#2563EB',
                color: '#FFFFFF',
                borderRadius: 8,
                textDecoration: 'none',
                fontWeight: 600,
                fontSize: 16,
                boxShadow: '0 2px 6px rgba(37,99,235,0.3)',
              }}
            >
              Перейти к DRR Defects Top CP7/СP8
            </a>
          </div>
        </div>
      )}


    </div>
  );
}

const thStyle = {
  textAlign: 'center',
  fontWeight: 600,
  color: '#374151',
  borderBottom: '2px solid #E5E7EB',
  background: '#F9FAFB',
  whiteSpace: 'nowrap',
  padding: '6px 4px',
  fontSize: '11px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const tdStyle = {
  textAlign: 'center',
  borderBottom: '1px solid #F0F0F5',
  color: '#1F2937',
  whiteSpace: 'nowrap',
  padding: '4px 4px',
  fontSize: '14px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};