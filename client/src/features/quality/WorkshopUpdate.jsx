import { checkPassword, passwordErrorText } from '../access/checkPassword';
import React, { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react';

const API_BASE = '';

/* ============================= ХУК ============================= */
function useDebounce(value, delay) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

/* ============================= ИКОНКИ ============================= */
const Icon = ({ d, size = 16, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" style={style}><path d={d} /></svg>
);
const I = {
  sync: 'M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8',
  plus: 'M12 5v14M5 12h14',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  check: 'M20 6L9 17l-5-5',
  x: 'M18 6L6 18M6 6l12 12',
  alert: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  undo: 'M3 7v6h6M21 17a9 9 0 0 0-15-6.7L3 13',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
  clone: 'M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3M8 8h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V8z',
  cut: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  help: 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  broom: 'M13 11l8 8M3 21h8M5 21l4-9M9 12l-4-1M13 8l-4-4M17 12l4-4',
  info: 'M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
};

/* ============================= CSS ============================= */
const css = `
.ws-root { --bg:#F1F5F9; --card:#FFFFFF; --ink:#0F172A; --mut:#64748B; --line:#E2E8F0;
  --acc:#2563EB; --acc-soft:#EFF6FF; --ok:#10B981; --warn:#F59E0B; --bad:#EF4444;
  font-family:'Inter','Segoe UI',Arial,sans-serif; background:var(--bg); color:var(--ink);
  min-height:100vh; padding:20px; box-sizing:border-box; padding-bottom: 100px; }
.ws-root * { box-sizing:border-box; }
.ws-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:16px; }
.ws-title { font-size:1.7rem; font-weight:900; margin:0; letter-spacing:-0.02em; }
.ws-sub { color:var(--mut); font-size:.85rem; margin-top:4px; }
.ws-actions { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
.btn { display:inline-flex; align-items:center; gap:6px; border:none; cursor:pointer;
  padding:9px 14px; border-radius:10px; font-weight:700; font-size:.85rem; transition:.15s; white-space:nowrap; }
.btn:disabled { opacity:.5; cursor:not-allowed; }
.btn-primary { background:var(--acc); color:#fff; box-shadow:0 4px 14px rgba(37,99,235,.35); }
.btn-primary:hover:not(:disabled){ transform:translateY(-1px); }
.btn-ghost { background:var(--card); color:var(--ink); border:1px solid var(--line); }
.btn-ghost:hover:not(:disabled){ border-color:var(--acc); color:var(--acc); }
.btn-success { background:var(--ok); color:#fff; box-shadow:0 4px 14px rgba(16,185,129,.35); }
.btn-success:hover:not(:disabled){ transform:translateY(-1px); }
.btn-danger { background:#FEF2F2; color:var(--bad); border:1px solid #FECACA; }
.btn-danger:hover:not(:disabled){ border-color:var(--bad); }
.btn-warn { background:#FFFBEB; color:#92400E; border:1px solid #FDE68A; }
.btn-violet { background:#8B5CF6; color:#fff; box-shadow:0 4px 14px rgba(139,92,246,.35); }
.btn-violet:hover:not(:disabled){ transform:translateY(-1px); }

/* Плавающая панель действий */
.floating-bar { position:fixed; bottom:20px; left:50%; transform:translateX(-50%);
  background:var(--ink); color:#fff; border-radius:16px; padding:12px 20px;
  display:flex; align-items:center; gap:16px; box-shadow:0 10px 40px rgba(0,0,0,.3); z-index:800;
  animation:slideUp .3s ease; }
@keyframes slideUp { from{opacity:0; transform:translate(-50%, 20px);} to{opacity:1; transform:translate(-50%, 0);} }
.floating-bar .counts { font-size:.9rem; font-weight:600; display:flex; gap:12px; }
.floating-bar .counts span { display:inline-flex; align-items:center; gap:4px; }
.floating-bar .counts b { background:rgba(255,255,255,.2); padding:2px 8px; border-radius:8px; }
.floating-bar .divider { width:1px; height:24px; background:rgba(255,255,255,.2); }
.floating-bar .btn-ghost { background:transparent; color:#fff; border:1px solid rgba(255,255,255,.3); }
.floating-bar .btn-ghost:hover { background:rgba(255,255,255,.1); color:#fff; }

/* Баннер инструкции */
.onboarding { background:#EFF6FF; border:1px solid #BFDBFE; border-radius:14px; padding:14px 18px;
  display:flex; align-items:flex-start; gap:12px; margin-bottom:16px; color:#1E40AF; font-size:.88rem; line-height:1.5; }
.onboarding svg { flex-shrink:0; margin-top:2px; }
.onboarding button { background:none; border:none; color:#1E40AF; font-weight:700; cursor:pointer; font-size:1.1rem; line-height:1; margin-left:auto; }

.kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; margin-bottom:16px; }
.kpi { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:12px 16px; }
.kpi .n { font-size:1.5rem; font-weight:900; line-height:1.1; }
.kpi .t { color:var(--mut); font-size:.7rem; font-weight:600; text-transform:uppercase; letter-spacing:.04em; margin-top:2px; }
.badge { background:rgba(100,116,139,.15); color:inherit; border-radius:999px; padding:1px 8px; font-size:.72rem; }
.toolbar { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px; }
.search { position:relative; flex:1; min-width:200px; max-width:380px; }
.search svg { position:absolute; left:12px; top:50%; transform:translateY(-50%); color:var(--mut); pointer-events: none; }
.search input { width:100%; padding:9px 12px 9px 36px; border-radius:10px; border:1px solid var(--line);
  font-size:.85rem; background:var(--card); outline:none; }
.search input:focus { border-color:var(--acc); box-shadow:0 0 0 3px var(--acc-soft); }
.grid-3 { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:12px; }
@media (max-width: 1100px) { .grid-3 { grid-template-columns:1fr; } }
.card { background:var(--card); border:1px solid var(--line); border-radius:14px; overflow:hidden; display:flex; flex-direction:column; min-width:0; }
.card-head { padding:12px 14px; border-bottom:1px solid var(--line); display:flex; flex-direction:column; gap:8px; }
.card-title { font-size:.95rem; font-weight:800; margin:0; display:flex; align-items:center; justify-content:space-between; gap:8px; }
.card-title .cnt { font-weight:600; color:var(--mut); font-size:.8rem; }
.card-tools { display:flex; gap:6px; align-items:center; }
.card-tools input[type=text] { flex:1; padding:7px 10px; border-radius:8px; border:1px solid var(--line);
  font-size:.8rem; outline:none; }
.card-tools input[type=text]:focus { border-color:var(--acc); box-shadow:0 0 0 2px var(--acc-soft); }
.card-tools label { display:flex; align-items:center; gap:4px; font-size:.72rem; color:var(--mut); cursor:pointer; white-space:nowrap; }
.tbl-wrap { max-height:480px; overflow:auto; }
table.ws { width:100%; border-collapse:collapse; font-size:.8rem; }
.ws th { text-align:left; padding:8px 8px; background:#F8FAFC; color:var(--mut); font-size:.65rem;
  text-transform:uppercase; letter-spacing:.05em; border-bottom:1px solid var(--line); position:sticky; top:0; z-index:1; white-space:nowrap; font-weight:700; }
.ws td { padding:4px 8px; border-bottom:1px solid #F1F5F9; vertical-align:middle; }
.ws tr { transition: background-color .15s ease; cursor: pointer; }
.ws input.cell { width:100%; padding:5px 7px; border-radius:6px; border:1px solid transparent;
  background:transparent; font:inherit; color:inherit; font-size:.8rem; }
.ws input.cell:hover { border-color:var(--line); background:#fff; }
.ws input.cell:focus { border-color:var(--acc); background:#fff; outline:none; box-shadow:0 0 0 2px var(--acc-soft); }
.ws input.cell.empty { border-color:#FECACA; }
.ws code.code { font-family:ui-monospace,Consolas,monospace; background:rgba(100,116,139,.12); padding:2px 6px;
  border-radius:5px; font-size:.74rem; white-space:nowrap; }
.iconbtn { border:none; background:transparent; cursor:pointer; color:var(--mut); padding:4px;
  border-radius:6px; display:inline-flex; align-items:center; }
.iconbtn:hover { background:#F1F5F9; color:var(--ink); }
.iconbtn.danger:hover { color:var(--bad); }
.iconbtn.acc:hover { color:var(--acc); }
.linkbtn { border:none; cursor:pointer; padding:2px 8px; border-radius:10px; font-weight:700;
  font-size:.72rem; display:inline-flex; align-items:center; gap:3px; white-space:nowrap; }
.linkbtn.has { background:#E0F2FE; color:#0369A1; }
.linkbtn.no { background:#F1F5F9; color:#94A3B8; }
.toast-wrap { position:fixed; bottom:20px; right:20px; display:flex; flex-direction:column; gap:10px; z-index:1000; }
.toast { display:flex; align-items:center; gap:10px; background:var(--ink); color:#fff; padding:12px 18px;
  border-radius:12px; font-size:.9rem; font-weight:600; box-shadow:0 10px 30px rgba(0,0,0,.25);
  animation:wsIn .25s ease; max-width:420px; }
.toast.ok { background:#065F46; } .toast.err { background:#991B1B; } .toast.warn { background:#92400E; } .toast.info { background:#1E40AF; }
@keyframes wsIn { from{opacity:0; transform:translateY(10px);} to{opacity:1; transform:none;} }
.dropzone { border:2px dashed var(--line); border-radius:14px; padding:14px; text-align:center;
  color:var(--mut); font-weight:600; font-size:.85rem; margin-bottom:14px; transition:.15s; background:var(--card); }
.dropzone.over { border-color:var(--acc); background:var(--acc-soft); color:var(--acc); }
.modal-back { position:fixed; inset:0; background:rgba(15,23,42,.55); display:flex; align-items:center;
  justify-content:center; z-index:900; padding:20px; }
.modal { background:var(--card); border-radius:20px; max-width:720px; width:100%; max-height:85vh;
  overflow:auto; padding:24px; box-shadow:0 25px 60px rgba(0,0,0,.3); }
.modal h3 { margin:0 0 16px; font-size:1.2rem; font-weight:900; }
.field { margin-bottom:12px; }
.field label { display:block; font-size:.85rem; color:#475569; margin-bottom:4px; font-weight:600; }
.field input { width:100%; padding:10px 14px; border-radius:10px; border:1px solid #E2E8F0;
  font-size:.95rem; outline:none; background:#fff; }
.field input:focus { border-color:var(--acc); box-shadow:0 0 0 3px var(--acc-soft); }
.field input.error { border-color: var(--bad); box-shadow: 0 0 0 3px #FEF2F2; }
.spinner { width:14px; height:14px; border:2px solid rgba(255,255,255,.35); border-top-color:#fff;
  border-radius:50%; animation:wsspin .7s linear infinite; display:inline-block; }
@keyframes wsspin { to{transform:rotate(360deg);} }
.empty { padding:40px; text-align:center; color:var(--mut); font-size:.85rem; }
.dirty-pill { background:#FEF3C7; color:#92400E; border-radius:999px; padding:3px 10px; font-size:.74rem; font-weight:800; margin-left:8px; }
.login-wrap { display:flex; align-items:center; justify-content:center; min-height:100vh; background:var(--bg); padding:20px; }
.login-card { background:var(--card); border-radius:20px; padding:32px; max-width:420px; width:100%;
  box-shadow:0 20px 50px rgba(0,0,0,.1); border:1px solid var(--line); }
.login-card h2 { margin:0 0 20px; text-align:center; font-size:1.4rem; font-weight:900; }

/* Стили для Diff / Предпросмотра */
.diff-grid { display:flex; flex-direction:column; gap:16px; margin-top:12px; }
.diff-block { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px; }
.diff-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid var(--line); }
.diff-head h3 { margin:0; font-size:1rem; color:var(--ink); display:flex; align-items:center; gap:8px; }
.diff-list { display:flex; flex-direction:column; gap:8px; max-height:350px; overflow-y:auto; padding-right:4px; }
.diff-item { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding:10px 14px; border-radius:8px; font-size:.85rem; border-left:4px solid transparent; }
.diff-item.added { background:#ECFDF5; border-left-color:#10B981; color:#065F46; }
.diff-item.removed { background:#FEF2F2; border-left-color:#EF4444; color:#991B1B; }
.diff-item.modified { background:#FFFBEB; border-left-color:#F59E0B; color:#92400E; }
.diff-item .old { text-decoration:line-through; color:#EF4444; margin-right:6px; }
.diff-item .new { font-weight:700; color:#10B981; }
.diff-revert { background:#FFF; border:1px solid #CBD5E1; border-radius:6px; padding:4px 8px; cursor:pointer; font-size:.75rem; display:flex; align-items:center; gap:4px; color:#64748B; transition:.15s; flex-shrink:0; }
.diff-revert:hover { background:#F1F5F9; color:#EF4444; border-color:#FECACA; }
`;

/* ============================= КОМПОНЕНТЫ ВВОДА (ОПТИМИЗАЦИЯ) ============================= */
const SearchInput = memo(({ value, onChange, placeholder }) => {
  const [local, setLocal] = useState(value);
  useEffect(() => { setLocal(value); }, [value]);
  useEffect(() => {
    const t = setTimeout(() => { if (local !== value) onChange(local); }, 300);
    return () => clearTimeout(t);
  }, [local, onChange, value]);
  return <input type="text" placeholder={placeholder} value={local} onChange={e => setLocal(e.target.value)} />;
});

const EditableCell = memo(({ value, onSave }) => {
  const [local, setLocal] = useState(value || '');
  useEffect(() => { setLocal(value || ''); }, [value]);

  const handleBlur = () => {
    if (local !== (value || '')) onSave(local);
  };

  return (
    <input
      className={`cell${!local.trim() ? ' empty' : ''}`}
      value={local}
      onChange={e => setLocal(e.target.value)}
      onBlur={handleBlur}
      onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); }}
    />
  );
});

/* ============================= МОДАЛКА ============================= */
const Modal = memo(({ title, children, onClose, width = 500 }) => {
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'unset'; };
  }, []);
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" style={{ maxWidth: width }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button onClick={onClose} style={{ border: 'none', background: 'transparent', fontSize: 22, cursor: 'pointer', color: '#64748B' }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
});

/* ============================= СВЯЗИ (модалка) ============================= */
const LinkManagerModal = memo(({ partCode, draftData, onUpdateDraft, onClose }) => {
  const [incSearch, setIncSearch] = useState('');
  const [posSearch, setPosSearch] = useState('');
  const dInc = useDebounce(incSearch, 200);
  const dPos = useDebounce(posSearch, 200);

  const linkedIncidents = draftData.links.partIncidents
    .filter(li => li.part_code === partCode)
    .map(li => draftData.incidents.find(i => i.code === li.problem_code))
    .filter(Boolean);
  const linkedPositions = draftData.links.partPositions
    .filter(lp => lp.part_code === partCode)
    .map(lp => draftData.positions.find(p => p.code === lp.position_code))
    .filter(Boolean);

  const availInc = useMemo(() => {
    if (!dInc) return [];
    return draftData.incidents.filter(i =>
      !linkedIncidents.find(li => li.code === i.code) &&
      (i.code.toLowerCase().includes(dInc.toLowerCase()) || (i.desc_text || '').toLowerCase().includes(dInc.toLowerCase()))
    );
  }, [draftData.incidents, linkedIncidents, dInc]);

  const availPos = useMemo(() => {
    if (!dPos) return [];
    return draftData.positions.filter(p =>
      !linkedPositions.find(lp => lp.code === p.code) &&
      (p.code.toLowerCase().includes(dPos.toLowerCase()) || (p.desc_text || '').toLowerCase().includes(dPos.toLowerCase()))
    );
  }, [draftData.positions, linkedPositions, dPos]);

  const addInc = code => onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partIncidents: [...prev.links.partIncidents, { part_code: partCode, problem_code: code }] } }));
  const addAllInc = () => {
    const links = availInc.map(i => ({ part_code: partCode, problem_code: i.code }));
    onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partIncidents: [...prev.links.partIncidents, ...links] } }));
    setIncSearch('');
  };
  const rmInc = code => onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partIncidents: prev.links.partIncidents.filter(li => !(li.part_code === partCode && li.problem_code === code)) } }));
  const clearInc = () => onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partIncidents: prev.links.partIncidents.filter(li => li.part_code !== partCode) } }));

  const addPos = code => onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partPositions: [...prev.links.partPositions, { part_code: partCode, position_code: code }] } }));
  const addAllPos = () => {
    const links = availPos.map(p => ({ part_code: partCode, position_code: p.code }));
    onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partPositions: [...prev.links.partPositions, ...links] } }));
    setPosSearch('');
  };
  const rmPos = code => onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partPositions: prev.links.partPositions.filter(lp => !(lp.part_code === partCode && lp.position_code === code)) } }));
  const clearPos = () => onUpdateDraft(prev => ({ ...prev, links: { ...prev.links, partPositions: prev.links.partPositions.filter(lp => lp.part_code !== partCode) } }));

  return (
    <Modal title={`Управление связями: ${partCode}`} onClose={onClose} width={720}>
      {/* Дефекты */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h4 style={{ fontSize: '.95rem', color: '#475569', margin: 0 }}>Дефекты ({linkedIncidents.length})</h4>
          {linkedIncidents.length > 0 && (
            <button onClick={clearInc} style={{ background: 'none', border: 'none', color: '#EF4444', fontSize: '.8rem', cursor: 'pointer', fontWeight: 600 }}>Очистить все</button>
          )}
        </div>
        <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8, padding: 8, marginBottom: 12, background: '#F8FAFC' }}>
          {linkedIncidents.map(i => (
            <div key={i.code} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.85rem', padding: '6px 8px', borderBottom: '1px solid #E2E8F0', background: '#FFF', borderRadius: 4, marginBottom: 4 }}>
              <span><b>{i.code}</b> — {i.desc_text}</span>
              <button onClick={() => rmInc(i.code)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#EF4444', fontWeight: 700 }}>×</button>
            </div>
          ))}
          {linkedIncidents.length === 0 && <div style={{ color: '#94A3B8', fontSize: '.85rem', textAlign: 'center', padding: 10 }}>Нет привязанных дефектов</div>}
        </div>
        <div style={{ position: 'relative' }}>
          <input type="text" placeholder="🔍 Поиск дефекта по коду или названию…" value={incSearch}
            onChange={e => setIncSearch(e.target.value)}
            style={{ width: '100%', padding: '10px 12px', fontSize: '.9rem', border: '1px solid #7C3AED', borderRadius: 8, outline: 'none', boxSizing: 'border-box' }} />
          {availInc.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, border: '1px solid #E2E8F0', borderRadius: '0 0 8px 8px', background: '#FFF', zIndex: 10, boxShadow: '0 10px 20px rgba(0,0,0,.1)', maxHeight: 260, overflowY: 'auto' }}>
              <div style={{ padding: 8, background: '#F3E8FF', borderBottom: '1px solid #E9D5FF', position: 'sticky', top: 0 }}>
                <button onClick={addAllInc} style={{ width: '100%', padding: 8, background: '#7C3AED', color: '#FFF', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer' }}>
                  + Привязать все найденные ({availInc.length})
                </button>
              </div>
              {availInc.slice(0, 50).map(i => (
                <div key={i.code} onClick={() => addInc(i.code)}
                  style={{ padding: '10px 12px', cursor: 'pointer', fontSize: '.85rem', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <span><b>{i.code}</b> — {i.desc_text}</span>
                  <span style={{ color: '#7C3AED', fontWeight: 600 }}>+ Привязать</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Локации */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h4 style={{ fontSize: '.95rem', color: '#475569', margin: 0 }}>Локации ({linkedPositions.length})</h4>
          {linkedPositions.length > 0 && (
            <button onClick={clearPos} style={{ background: 'none', border: 'none', color: '#EF4444', fontSize: '.8rem', cursor: 'pointer', fontWeight: 600 }}>Очистить все</button>
          )}
        </div>
        <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8, padding: 8, marginBottom: 12, background: '#F8FAFC' }}>
          {linkedPositions.map(p => (
            <div key={p.code} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.85rem', padding: '6px 8px', borderBottom: '1px solid #E2E8F0', background: '#FFF', borderRadius: 4, marginBottom: 4 }}>
              <span><b>{p.code}</b> — {p.desc_text}</span>
              <button onClick={() => rmPos(p.code)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#EF4444', fontWeight: 700 }}>×</button>
            </div>
          ))}
          {linkedPositions.length === 0 && <div style={{ color: '#94A3B8', fontSize: '.85rem', textAlign: 'center', padding: 10 }}>Нет привязанных локаций</div>}
        </div>
        <div style={{ position: 'relative' }}>
          <input type="text" placeholder="🔍 Поиск локации по коду или названию…" value={posSearch}
            onChange={e => setPosSearch(e.target.value)}
            style={{ width: '100%', padding: '10px 12px', fontSize: '.9rem', border: '1px solid #2563EB', borderRadius: 8, outline: 'none', boxSizing: 'border-box' }} />
          {availPos.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, border: '1px solid #E2E8F0', borderRadius: '0 0 8px 8px', background: '#FFF', zIndex: 10, boxShadow: '0 10px 20px rgba(0,0,0,.1)', maxHeight: 260, overflowY: 'auto' }}>
              <div style={{ padding: 8, background: '#DBEAFE', borderBottom: '1px solid #BFDBFE', position: 'sticky', top: 0 }}>
                <button onClick={addAllPos} style={{ width: '100%', padding: 8, background: '#2563EB', color: '#FFF', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer' }}>
                  + Привязать все найденные ({availPos.length})
                </button>
              </div>
              {availPos.slice(0, 50).map(p => (
                <div key={p.code} onClick={() => addPos(p.code)}
                  style={{ padding: '10px 12px', cursor: 'pointer', fontSize: '.85rem', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F5F9' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <span><b>{p.code}</b> — {p.desc_text}</span>
                  <span style={{ color: '#2563EB', fontWeight: 600 }}>+ Привязать</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
});

/* ============================= ПРЕДПРОСМОТР (DIFF) ============================= */
const DiffSection = memo(({ title, items, origItems, type, onRevert }) => {
  const added = items.filter(i => !origItems.some(o => o.code === i.code));
  const modified = items.filter(i => {
    const o = origItems.find(x => x.code === i.code);
    if (!o) return false;
    return (i.desc_text || '') !== (o.desc_text || '') || !!i.is_deleted !== !!o.is_deleted;
  });

  const total = added.length + modified.length;
  if (!total) return null;

  return (
    <div className="diff-block">
      <div className="diff-head">
        <h3>{title} <span className="badge">{total}</span></h3>
        <button className="btn btn-ghost" style={{ fontSize: '.75rem', padding: '4px 8px' }} onClick={() => {
          added.forEach(i => onRevert(type, i.code));
          modified.forEach(i => onRevert(type, i.code));
        }}>Отменить все</button>
      </div>
      <div className="diff-list">
        {added.map(i => (
          <div key={'add_' + i.code} className="diff-item added">
            <div className="diff-content"><b>Добавлен:</b> {i.code} — {i.desc_text}</div>
            <button className="diff-revert" onClick={() => onRevert(type, i.code)}><Icon d={I.undo} size={14} /> Отменить</button>
          </div>
        ))}
        {modified.map(i => {
          const o = origItems.find(x => x.code === i.code);
          const descChanged = (i.desc_text || '') !== (o.desc_text || '');
          const delChanged = !!i.is_deleted !== !!o.is_deleted;
          return (
            <div key={'mod_' + i.code} className="diff-item modified">
              <div className="diff-content">
                <b>Изменен:</b> {i.code}
                {descChanged && (
                  <div style={{ marginTop: 4, fontSize: '.8rem' }}>
                    Описание: <span className="old">{o.desc_text || '(пусто)'}</span> → <span className="new">{i.desc_text || '(пусто)'}</span>
                  </div>
                )}
                {delChanged && (
                  <div style={{ marginTop: 4, fontSize: '.8rem' }}>
                    Статус: {i.is_deleted ? 'Помечен на удаление' : 'Восстановлен'}
                  </div>
                )}
              </div>
              <button className="diff-revert" onClick={() => onRevert(type, i.code)}><Icon d={I.undo} size={14} /> Отменить</button>
            </div>
          );
        })}
      </div>
    </div>
  );
});

const LinkDiff = memo(({ draft, original, onRevert }) => {
  const origInc = new Set(original.links.partIncidents.map(l => `${l.part_code}|${l.problem_code}`));
  const draftInc = new Set(draft.links.partIncidents.map(l => `${l.part_code}|${l.problem_code}`));
  const addedInc = draft.links.partIncidents.filter(l => !origInc.has(`${l.part_code}|${l.problem_code}`));
  const removedInc = original.links.partIncidents.filter(l => !draftInc.has(`${l.part_code}|${l.problem_code}`));

  const origPos = new Set(original.links.partPositions.map(l => `${l.part_code}|${l.position_code}`));
  const draftPos = new Set(draft.links.partPositions.map(l => `${l.part_code}|${l.position_code}`));
  const addedPos = draft.links.partPositions.filter(l => !origPos.has(`${l.part_code}|${l.position_code}`));
  const removedPos = original.links.partPositions.filter(l => !draftPos.has(`${l.part_code}|${l.position_code}`));

  const total = addedInc.length + removedInc.length + addedPos.length + removedPos.length;
  if (!total) return null;

  const getPart = code => draft.parts.find(p => p.code === code)?.desc_text || code;
  const getInc = code => draft.incidents.find(i => i.code === code)?.desc_text || code;
  const getPos = code => draft.positions.find(p => p.code === code)?.desc_text || code;

  return (
    <div className="diff-block" style={{ border: '2px solid #8B5CF6' }}>
      <div className="diff-head">
        <h3 style={{ color: '#8B5CF6' }}>Изменения в связях <span className="badge">{total}</span></h3>
        <button className="btn btn-ghost" style={{ fontSize: '.75rem', padding: '4px 8px' }} onClick={() => {
          addedInc.forEach(l => onRevert('partIncidents', l.part_code, l.problem_code));
          removedInc.forEach(l => onRevert('partIncidents', l.part_code, l.problem_code));
          addedPos.forEach(l => onRevert('partPositions', l.part_code, l.position_code));
          removedPos.forEach(l => onRevert('partPositions', l.part_code, l.position_code));
        }}>Отменить все</button>
      </div>
      <div className="diff-list">
        {addedInc.map((l, i) => (
          <div key={'ai'+i} className="diff-item added">
            <div className="diff-content"><b>Дефект привязан:</b> {getPart(l.part_code)} 🔗 {getInc(l.problem_code)}</div>
            <button className="diff-revert" onClick={() => onRevert('partIncidents', l.part_code, l.problem_code)}><Icon d={I.undo} size={14} /> Отменить</button>
          </div>
        ))}
        {removedInc.map((l, i) => (
          <div key={'ri'+i} className="diff-item removed">
            <div className="diff-content"><b>Дефект отвязан:</b> {getPart(l.part_code)} ✂️ {getInc(l.problem_code)}</div>
            <button className="diff-revert" onClick={() => onRevert('partIncidents', l.part_code, l.problem_code)}><Icon d={I.undo} size={14} /> Отменить</button>
          </div>
        ))}
        {addedPos.map((l, i) => (
          <div key={'ap'+i} className="diff-item added">
            <div className="diff-content"><b>Локация привязана:</b> {getPart(l.part_code)} 🔗 {getPos(l.position_code)}</div>
            <button className="diff-revert" onClick={() => onRevert('partPositions', l.part_code, l.position_code)}><Icon d={I.undo} size={14} /> Отменить</button>
          </div>
        ))}
        {removedPos.map((l, i) => (
          <div key={'rp'+i} className="diff-item removed">
            <div className="diff-content"><b>Локация отвязана:</b> {getPart(l.part_code)} ✂️ {getPos(l.position_code)}</div>
            <button className="diff-revert" onClick={() => onRevert('partPositions', l.part_code, l.position_code)}><Icon d={I.undo} size={14} /> Отменить</button>
          </div>
        ))}
      </div>
    </div>
  );
});

/* ============================= ТАБЛИЦА ============================= */
const DataTable = memo(({
  type, title, rows, totalCount,
  selection, onToggleSel, onSelectAll,
  focusedRow, highlighted,
  onRowClick, onEdit, onToggleDeleted, onUpdateRow,
  links, showLinks, onViewLinks,
  search, onSearchChange,
  hideEmptyToggle, hideEmpty, onToggleHideEmpty,
  loading,
}) => {
  const allSel = rows.length > 0 && rows.every(r => selection.has(r.code));

  const renderRow = (row, i) => {
    const isSel = selection.has(row.code);
    const isFocused = focusedRow?.type === type && focusedRow?.code === row.code;
    const isHL = highlighted.has(row.code);

    let bg = i % 2 === 1 ? '#FAFBFC' : '#FFF';
    let borderLeft = '4px solid transparent';
    if (isSel) { bg = '#DBEAFE'; borderLeft = '4px solid #2563EB'; }
    else if (isFocused) { bg = '#E2E8F0'; borderLeft = '4px solid #1E293B'; }
    else if (isHL) { bg = '#FEF3C7'; borderLeft = '4px solid #F59E0B'; }

    const linkCount = type === 'part' && links
      ? links.partIncidents.filter(l => l.part_code === row.code).length
        + links.partPositions.filter(l => l.part_code === row.code).length
      : 0;

    return (
      <tr key={row.code}
        onClick={() => onRowClick(type, row.code)}
        style={{
          background: bg,
          borderLeft,
          opacity: row.is_deleted ? 0.45 : 1,
          textDecoration: row.is_deleted ? 'line-through' : 'none',
        }}>
        <td style={{ textAlign: 'center', width: 28 }} onClick={e => e.stopPropagation()}>
          <input type="checkbox" checked={isSel} onChange={() => onToggleSel(type, row.code)} />
        </td>
        <td style={{ width: 90 }} title={row.code}>
          <code className="code">{row.code}</code>
        </td>
        <td onClick={e => e.stopPropagation()}>
          <EditableCell 
            value={row.desc_text} 
            onSave={(val) => onUpdateRow(type, row.code, 'desc_text', val)} 
          />
        </td>
        {showLinks && (
          <td style={{ width: 44, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
            <button className={`linkbtn ${linkCount ? 'has' : 'no'}`} onClick={() => onViewLinks(row.code)} title="Связи">
              {linkCount} <Icon d={I.link} size={10} />
            </button>
          </td>
        )}
        <td style={{ width: 56, textAlign: 'center', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
          <button className="iconbtn acc" title="Редактировать"
            onClick={() => onEdit(type, row)}>
            <Icon d={I.edit} size={13} />
          </button>
          <button className="iconbtn danger" title={row.is_deleted ? 'Вернуть' : 'Удалить'}
            onClick={() => onToggleDeleted(type, row.code)}>
            <Icon d={row.is_deleted ? I.undo : I.trash} size={13} />
          </button>
        </td>
      </tr>
    );
  };

  return (
    <div className="card">
      <div className="card-head">
        <h3 className="card-title">
          <span>{title}</span>
          <span className="cnt">{rows.length} / {totalCount}</span>
        </h3>
        <div className="card-tools">
          <SearchInput 
            placeholder="Фильтр…" 
            value={search} 
            onChange={onSearchChange} 
          />
          {hideEmptyToggle && (
            <label title="Скрыть строки, где код = описание">
              <input type="checkbox" checked={hideEmpty} onChange={onToggleHideEmpty} />
              скрыть
            </label>
          )}
        </div>
      </div>
      <div className="tbl-wrap">
        <table className="ws">
          <thead>
            <tr>
              <th style={{ width: 28, textAlign: 'center' }}>
                <input type="checkbox" checked={allSel} disabled={!rows.length}
                  onChange={e => onSelectAll(type, e.target.checked, rows)} />
              </th>
              <th>Код</th>
              <th>Описание</th>
              {showLinks && <th style={{ textAlign: 'center' }}>🔗</th>}
              <th style={{ textAlign: 'center' }}>•••</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} style={{ textAlign: 'center', padding: 30, color: '#94A3B8' }}>Загрузка…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} style={{ textAlign: 'center', padding: 30, color: '#94A3B8' }}>Ничего не найдено</td></tr>
            ) : rows.map(renderRow)}
          </tbody>
        </table>
      </div>
    </div>
  );
});

/* ============================= ГЛАВНЫЙ КОМПОНЕНТ ============================= */
export default function WorkshopUpdate() {
  /* ----- авторизация ----- */
  const [password, setPassword] = useState('');
  const [isAuth, setIsAuth] = useState(false);
  const [authErr, setAuthErr] = useState('');

  /* ----- данные ----- */
  const [original, setOriginal] = useState({ parts: [], incidents: [], positions: [], links: { partIncidents: [], partPositions: [] } });
  const [draft, setDraft] = useState({ parts: [], incidents: [], positions: [], links: { partIncidents: [], partPositions: [] } });

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);

  /* ----- поиски ----- */
  const [globalSearch, setGlobalSearch] = useState('');
  const [partSearch, setPartSearch] = useState('');
  const [incSearch, setIncSearch] = useState('');
  const [posSearch, setPosSearch] = useState('');
  const [hideEmptyParts, setHideEmptyParts] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [focusedRow, setFocusedRow] = useState(null);

  /* ----- выделение ----- */
  const [selParts, setSelParts] = useState(new Set());
  const [selIncidents, setSelIncidents] = useState(new Set());
  const [selPositions, setSelPositions] = useState(new Set());

  /* ----- модалки ----- */
  const [modal, setModal] = useState(null);
  const [modalForm, setModalForm] = useState({ code: '', desc: '', cloneWithLinks: true });
  const [modalErr, setModalErr] = useState('');
  const [linkFor, setLinkFor] = useState(null);

  /* ----- тосты ----- */
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);
  const showToast = useCallback((msg, type = '') => {
    const id = ++toastId.current;
    setToasts(t => [...t, { id, msg, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500);
  }, []);

  /* ----- dropzone ----- */
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);

  /* ============ вычисления ============ */
  const hasChanges = useMemo(() => {
    const normP = arr => JSON.stringify([...arr].sort((a, b) => a.code.localeCompare(b.code)).map(x => ({ c: x.code, d: x.desc_text, del: !!x.is_deleted })));
    const normI = arr => JSON.stringify([...arr].sort((a, b) => a.code.localeCompare(b.code)).map(x => ({ c: x.code, d: x.desc_text, del: !!x.is_deleted })));
    const normPo = arr => JSON.stringify([...arr].sort((a, b) => a.code.localeCompare(b.code)).map(x => ({ c: x.code, d: x.desc_text, del: !!x.is_deleted })));
    const normL = l => JSON.stringify({
      pi: [...(l.partIncidents || [])].sort((a, b) => `${a.part_code}|${a.problem_code}`.localeCompare(`${b.part_code}|${b.problem_code}`)),
      pp: [...(l.partPositions || [])].sort((a, b) => `${a.part_code}|${a.position_code}`.localeCompare(`${b.part_code}|${b.position_code}`)),
    });
    return normP(draft.parts) !== normP(original.parts)
      || normI(draft.incidents) !== normI(original.incidents)
      || normPo(draft.positions) !== normPo(original.positions)
      || normL(draft.links) !== normL(original.links);
  }, [draft, original]);

  const changeCount = useMemo(() => {
    let n = 0;
    draft.parts.forEach(p => {
      const o = original.parts.find(x => x.code === p.code);
      if (p.isNew || !o || (p.desc_text || '') !== (o.desc_text || '') || !!p.is_deleted !== !!o.is_deleted) n++;
    });
    draft.incidents.forEach(i => {
      const o = original.incidents.find(x => x.code === i.code);
      if (i.isNew || !o || (i.desc_text || '') !== (o.desc_text || '') || !!i.is_deleted !== !!o.is_deleted) n++;
    });
    draft.positions.forEach(p => {
      const o = original.positions.find(x => x.code === p.code);
      if (p.isNew || !o || (p.desc_text || '') !== (o.desc_text || '') || !!p.is_deleted !== !!o.is_deleted) n++;
    });
    const a1 = new Set(original.links.partIncidents.map(l => `${l.part_code}|${l.problem_code}`));
    const b1 = new Set(draft.links.partIncidents.map(l => `${l.part_code}|${l.problem_code}`));
    b1.forEach(k => { if (!a1.has(k)) n++; });
    a1.forEach(k => { if (!b1.has(k)) n++; });
    const a2 = new Set(original.links.partPositions.map(l => `${l.part_code}|${l.position_code}`));
    const b2 = new Set(draft.links.partPositions.map(l => `${l.part_code}|${l.position_code}`));
    b2.forEach(k => { if (!a2.has(k)) n++; });
    a2.forEach(k => { if (!b2.has(k)) n++; });
    return n;
  }, [draft, original]);

  const stats = useMemo(() => {
    const activePos = draft.positions.filter(p => !p.is_deleted);
    return {
      parts: draft.parts.filter(p => !p.is_deleted).length,
      incidents: draft.incidents.filter(i => !i.is_deleted).length,
      positions: activePos.length,
      links: draft.links.partPositions.length,
    };
  }, [draft]);

  /* ============ подсветка связей ============ */
  const anySelected = selParts.size > 0 || selIncidents.size > 0 || selPositions.size > 0;

  const hlParts = useMemo(() => {
    if (anySelected) return new Set();
    const s = new Set();
    if (focusedRow?.type === 'incident') {
      draft.links.partIncidents.forEach(li => { if (li.problem_code === focusedRow.code) s.add(li.part_code); });
    }
    if (focusedRow?.type === 'position') {
      draft.links.partPositions.forEach(lp => { if (lp.position_code === focusedRow.code) s.add(lp.part_code); });
    }
    return s;
  }, [focusedRow, draft.links, anySelected]);

  const hlIncidents = useMemo(() => {
    if (anySelected) return new Set();
    const s = new Set();
    if (focusedRow?.type === 'part') {
      draft.links.partIncidents.forEach(li => { if (li.part_code === focusedRow.code) s.add(li.problem_code); });
    }
    return s;
  }, [focusedRow, draft.links, anySelected]);

  const hlPositions = useMemo(() => {
    if (anySelected) return new Set();
    const s = new Set();
    if (focusedRow?.type === 'part') {
      draft.links.partPositions.forEach(lp => { if (lp.part_code === focusedRow.code) s.add(lp.position_code); });
    }
    return s;
  }, [focusedRow, draft.links, anySelected]);

  const onRowClick = useCallback((type, code) => {
    setSelParts(new Set()); setSelIncidents(new Set()); setSelPositions(new Set());
    setFocusedRow({ type, code });
  }, []);

  /* ============ колбэки для поиска (ВЫНЕСЕНЫ НАВЕРХ, ЧТОБЫ НЕ ЛОМАТЬ ХУКИ) ============ */
  const handlePartSearch = useCallback((val) => { setPartSearch(val); setGlobalSearch(''); }, []);
  const handleIncSearch = useCallback((val) => { setIncSearch(val); setGlobalSearch(''); }, []);
  const handlePosSearch = useCallback((val) => { setPosSearch(val); setGlobalSearch(''); }, []);

  /* ============ фильтры ============ */
  const filtered = useMemo(() => {
    let parts = draft.parts, incidents = draft.incidents, positions = draft.positions;

    if (hideEmptyParts) {
      parts = parts.filter(p => p.code.toLowerCase() !== (p.desc_text || '').toLowerCase());
    }

    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase().trim();
      const mp = new Set(draft.parts.filter(p => p.code.toLowerCase().includes(q) || (p.desc_text || '').toLowerCase().includes(q)).map(p => p.code));
      const mi = new Set(draft.incidents.filter(i => i.code.toLowerCase().includes(q) || (i.desc_text || '').toLowerCase().includes(q)).map(i => i.code));
      const mpo = new Set(draft.positions.filter(p => p.code.toLowerCase().includes(q) || (p.desc_text || '').toLowerCase().includes(q)).map(p => p.code));
      const addParts = draft.links.partIncidents.filter(li => mi.has(li.problem_code)).map(li => li.part_code);
      const addInc = draft.links.partIncidents.filter(li => mp.has(li.part_code)).map(li => li.problem_code);
      const addPos = draft.links.partPositions.filter(lp => mp.has(lp.part_code)).map(lp => lp.position_code);
      const fp = new Set([...mp, ...addParts]);
      const fi = new Set([...mi, ...addInc]);
      const fpo = new Set([...mpo, ...addPos]);
      parts = draft.parts.filter(p => fp.has(p.code));
      incidents = draft.incidents.filter(i => fi.has(i.code));
      positions = draft.positions.filter(p => fpo.has(p.code));
    }
    if (partSearch.trim()) {
      const q = partSearch.toLowerCase().trim();
      parts = parts.filter(p => p.code.toLowerCase().includes(q) || (p.desc_text || '').toLowerCase().includes(q));
    }
    if (incSearch.trim()) {
      const q = incSearch.toLowerCase().trim();
      incidents = incidents.filter(i => i.code.toLowerCase().includes(q) || (i.desc_text || '').toLowerCase().includes(q));
    }
    if (posSearch.trim()) {
      const q = posSearch.toLowerCase().trim();
      positions = positions.filter(p => p.code.toLowerCase().includes(q) || (p.desc_text || '').toLowerCase().includes(q));
    }

    const sortByFocus = (arr, hl, focusCode) => [...arr].sort((a, b) => {
      if (focusCode === a.code) return -1;
      if (focusCode === b.code) return 1;
      return (hl.has(b.code) ? 1 : 0) - (hl.has(a.code) ? 1 : 0);
    });

    return {
      parts: sortByFocus(parts, hlParts, focusedRow?.type === 'part' ? focusedRow.code : null),
      incidents: sortByFocus(incidents, hlIncidents, focusedRow?.type === 'incident' ? focusedRow.code : null),
      positions: sortByFocus(positions, hlPositions, focusedRow?.type === 'position' ? focusedRow.code : null),
    };
  }, [draft, globalSearch, partSearch, incSearch, posSearch, hideEmptyParts, hlParts, hlIncidents, hlPositions, focusedRow]);

  /* ============ загрузка/сохранение ============ */
  const normalize = d => ({
    parts: d.parts || [], incidents: d.incidents || [], positions: d.positions || [],
    links: d.links || { partIncidents: [], partPositions: [] },
  });

  const fetchOnly = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/workshop/data`);
      if (!res.ok) throw new Error((await res.json()).error || res.statusText);
      const data = normalize(await res.json());
      setOriginal(data); setDraft(data);
      setSelParts(new Set()); setSelIncidents(new Set()); setSelPositions(new Set()); setFocusedRow(null);
    } catch (e) { showToast('Ошибка загрузки: ' + e.message, 'err'); }
    finally { setLoading(false); }
  }, [showToast]);

  const syncIOT = async () => {
    if (hasChanges && !window.confirm('Есть несохранённые изменения. Синхронизация их перезапишет. Продолжить?')) return;
    setBusy('sync');
    try {
      const r = await fetch(`${API_BASE}/api/workshop/sync-iot`, { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.statusText);
      showToast(`Синхронизировано дефектов: ${j.synced}`, 'ok');
      await fetchOnly();
    } catch (e) { showToast('Ошибка синхронизации: ' + e.message, 'err'); }
    finally { setBusy(null); }
  };

  const saveChanges = async (silent = false) => {
    if (!silent && !window.confirm(`Сохранить ${changeCount} изменений в базу данных?`)) return false;
    setBusy('save');
    try {
      const r = await fetch(`${API_BASE}/api/workshop/save`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (!r.ok) throw new Error((await r.json()).error || r.statusText);
      await fetchOnly();
      if (!silent) showToast('Изменения сохранены', 'ok');
      return true;
    } catch (e) { showToast('Ошибка сохранения: ' + e.message, 'err'); return false; }
    finally { setBusy(null); }
  };

  const resetChanges = () => {
    if (!window.confirm('Отменить ВСЕ изменения?')) return;
    setDraft(JSON.parse(JSON.stringify(original)));
    setSelParts(new Set()); setSelIncidents(new Set()); setSelPositions(new Set()); setFocusedRow(null);
    showToast('Все изменения отменены', 'info');
  };

  /* ============ импорт/экспорт ============ */
  const exportZIP = async () => {
    if (hasChanges) {
      const ok = await saveChanges(true);
      if (!ok) return;
    }
    
    setBusy('export');
    try {
      const r = await fetch(`${API_BASE}/api/workshop/export`);
      if (!r.ok) throw new Error(`Сервер вернул ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'Workshop_Dictionaries.zip';
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      showToast('ZIP выгружен', 'ok');
    } catch (e) { showToast('Ошибка экспорта: ' + e.message, 'err'); }
    finally { setBusy(null); }
  };

  const importFile = async (file) => {
    if (!file) return;
    if (!/\.zip$/i.test(file.name)) { showToast('Нужен ZIP-архив', 'err'); return; }
    if (!window.confirm('Импорт перезапишет текущие справочники. Продолжить?')) return;
    setBusy('import');
    try {
      const b64 = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(',')[1]);
        fr.onerror = rej;
        fr.readAsDataURL(file);
      });
      const r = await fetch(`${API_BASE}/api/workshop/import`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: b64 }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.statusText);
      if (j.skippedPositionCodes?.length) {
        showToast(`Импорт завершён. Пропущено позиций: ${j.skippedPositionCodes.length}`, 'warn');
      } else showToast('Импорт завершён успешно', 'ok');
      await fetchOnly();
    } catch (e) { showToast('Ошибка импорта: ' + e.message, 'err'); }
    finally { setBusy(null); if (fileRef.current) fileRef.current.value = ''; }
  };

  /* ============ мутации draft ============ */
  const handleUpdateRow = useCallback((type, code, field, value) => {
    const listKey = type === 'part' ? 'parts' : type === 'incident' ? 'incidents' : 'positions';
    setDraft(d => ({ ...d, [listKey]: d[listKey].map(r => r.code === code ? { ...r, [field]: value } : r) }));
  }, []);

  const handleToggleDeleted = useCallback((type, code) => {
    const listKey = type === 'part' ? 'parts' : type === 'incident' ? 'incidents' : 'positions';
    setDraft(d => ({ ...d, [listKey]: d[listKey].map(r => r.code === code ? { ...r, is_deleted: !r.is_deleted } : r) }));
  }, []);

  /* ============ отмена конкретных изменений ============ */
  const handleRevertEntity = (type, code) => {
    const listKey = type === 'part' ? 'parts' : type === 'incident' ? 'incidents' : 'positions';
    const orig = original[listKey].find(x => x.code === code);
    if (!orig) {
      setDraft(d => ({ ...d, [listKey]: d[listKey].filter(x => x.code !== code) }));
    } else {
      setDraft(d => ({
        ...d,
        [listKey]: d[listKey].map(x => x.code === code ? { ...x, desc_text: orig.desc_text, is_deleted: orig.is_deleted } : x)
      }));
    }
    showToast('Изменение отменено', 'info');
  };

  const handleRevertLink = (linkType, partCode, subCode) => {
    const key = linkType === 'partIncidents' ? 'problem_code' : 'position_code';
    const origLinks = original.links[linkType];
    const draftLinks = draft.links[linkType];
    const isInOrig = origLinks.some(l => l.part_code === partCode && l[key] === subCode);
    const isInDraft = draftLinks.some(l => l.part_code === partCode && l[key] === subCode);

    if (isInOrig && !isInDraft) {
      setDraft(d => ({ ...d, links: { ...d.links, [linkType]: [...d.links[linkType], { part_code: partCode, [key]: subCode }] } }));
    } else if (!isInOrig && isInDraft) {
      setDraft(d => ({ ...d, links: { ...d.links, [linkType]: d.links[linkType].filter(l => !(l.part_code === partCode && l[key] === subCode)) } }));
    }
    showToast('Связь восстановлена', 'info');
  };

  /* ============ выделение ============ */
  const toggleSel = useCallback((type, code) => {
    setFocusedRow(null);
    if (type === 'part') {
      setSelParts(prev => { const n = new Set(prev); n.has(code) ? n.delete(code) : n.add(code); return n; });
    } else if (type === 'incident') {
      setSelIncidents(prev => { const n = new Set(prev); n.has(code) ? n.delete(code) : n.add(code); return n; });
    } else {
      setSelPositions(prev => { const n = new Set(prev); n.has(code) ? n.delete(code) : n.add(code); return n; });
    }
  }, []);

  const selectAll = useCallback((type, checked, visible) => {
    setFocusedRow(null);
    const apply = (prev) => {
      const n = new Set(prev);
      visible.forEach(r => checked ? n.add(r.code) : n.delete(r.code));
      return n;
    };
    if (type === 'part') setSelParts(apply);
    else if (type === 'incident') setSelIncidents(apply);
    else setSelPositions(apply);
  }, []);

  const clearSelection = () => {
    setSelParts(new Set()); setSelIncidents(new Set()); setSelPositions(new Set()); setFocusedRow(null);
    showToast('Выделение сброшено', 'info');
  };

  /* ============ массовые операции ============ */
  const bulkLink = () => {
    if (selParts.size === 0) return showToast('Выберите хотя бы один компонент', 'err');
    if (selIncidents.size === 0 && selPositions.size === 0) return showToast('Выберите дефекты или локации', 'err');
    const newInc = [], newPos = [];
    const exInc = new Set(draft.links.partIncidents.map(l => `${l.part_code}|${l.problem_code}`));
    const exPos = new Set(draft.links.partPositions.map(l => `${l.part_code}|${l.position_code}`));
    selParts.forEach(p => {
      selIncidents.forEach(i => { if (!exInc.has(`${p}|${i}`)) newInc.push({ part_code: p, problem_code: i }); });
      selPositions.forEach(pos => { if (!exPos.has(`${p}|${pos}`)) newPos.push({ part_code: p, position_code: pos }); });
    });
    if (!newInc.length && !newPos.length) return showToast('Все выбранные связи уже существуют', 'info');
    setDraft(d => ({ ...d, links: { partIncidents: [...d.links.partIncidents, ...newInc], partPositions: [...d.links.partPositions, ...newPos] } }));
    showToast(`Создано: дефекты (${newInc.length}), локации (${newPos.length})`, 'ok');
    clearSelection();
  };

  const bulkUnlink = () => {
    if (selParts.size === 0) return showToast('Выберите хотя бы один компонент', 'err');
    if (selIncidents.size === 0 && selPositions.size === 0) return showToast('Выберите хотя бы один дефект или локацию', 'err');
    let rInc = 0, rPos = 0;
    const uInc = draft.links.partIncidents.filter(li => {
      const rm = selParts.has(li.part_code) && selIncidents.has(li.problem_code);
      if (rm) rInc++;
      return !rm;
    });
    const uPos = draft.links.partPositions.filter(lp => {
      const rm = selParts.has(lp.part_code) && selPositions.has(lp.position_code);
      if (rm) rPos++;
      return !rm;
    });
    if (!rInc && !rPos) return showToast('Связей для отвязки нет', 'info');
    setDraft(d => ({ ...d, links: { partIncidents: uInc, partPositions: uPos } }));
    showToast(`Отвязано: дефекты (${rInc}), локации (${rPos})`, 'info');
    clearSelection();
  };

  const canClone = selParts.size === 1;

  /* ============ модалка add/edit/clone ============ */
  const validateCode = (code, list) => {
    const c = (code || '').trim();
    if (c.length < 2) return 'Код минимум 2 символа';
    if (c.length > 100) return 'Код слишком длинный';
    if (!/^[A-Za-z0-9\-_.]+$/.test(c)) return 'Только латиница, цифры, "-", "_", "."';
    if (list.some(x => x.code.toUpperCase() === c.toUpperCase())) return 'Такой код уже существует';
    return '';
  };
  const validateDesc = desc => {
    const d = (desc || '').trim();
    if (d.length < 2) return 'Описание минимум 2 символа';
    if (d.length > 255) return 'Описание слишком длинное';
    return '';
  };

  const openAdd = type => {
    setModal({ type, mode: 'add' });
    setModalForm({ code: '', desc: '', cloneWithLinks: true });
    setModalErr('');
  };
  const openEdit = (type, item) => {
    setModal({ type, mode: 'edit', original: item });
    setModalForm({ code: item.code, desc: item.desc_text, cloneWithLinks: true });
    setModalErr('');
  };
  const openClone = () => {
    if (!canClone) return showToast('Выберите ровно один компонент', 'err');
    const part = draft.parts.find(p => p.code === Array.from(selParts)[0]);
    if (!part) return;
    setModal({ type: 'part', mode: 'clone', original: part });
    setModalForm({ code: '', desc: part.desc_text, cloneWithLinks: true });
    setModalErr('');
  };

  const submitModal = () => {
    const { type, mode, original: orig } = modal;
    if (mode === 'add' || mode === 'clone') {
      const list = type === 'part' ? draft.parts : draft.incidents;
      const e = validateCode(modalForm.code, list);
      if (e) return setModalErr(e);
    }
    const de = validateDesc(modalForm.desc);
    if (de) return setModalErr(de);

    if (mode === 'add') {
      const item = type === 'part'
        ? { code: modalForm.code.trim(), desc_text: modalForm.desc.trim(), isNew: true }
        : { code: modalForm.code.trim(), desc_text: modalForm.desc.trim(), isNew: true };
      setDraft(d => ({ ...d, [type === 'part' ? 'parts' : 'incidents']: [...d[type === 'part' ? 'parts' : 'incidents'], item] }));
      showToast('Добавлено', 'ok');
    } else if (mode === 'edit') {
      setDraft(d => {
        const key = type === 'part' ? 'parts' : 'incidents';
        return { ...d, [key]: d[key].map(x => x.code === orig.code ? { ...x, desc_text: modalForm.desc.trim() } : x) };
      });
      showToast('Изменено', 'ok');
    } else if (mode === 'clone') {
      setDraft(d => {
        const newCode = modalForm.code.trim();
        const newItem = { code: newCode, desc_text: modalForm.desc.trim(), isNew: true };
        const srcInc = modalForm.cloneWithLinks ? d.links.partIncidents.filter(li => li.part_code === orig.code).map(li => ({ part_code: newCode, problem_code: li.problem_code })) : [];
        const srcPos = modalForm.cloneWithLinks ? d.links.partPositions.filter(lp => lp.part_code === orig.code).map(lp => ({ part_code: newCode, position_code: lp.position_code })) : [];
        return {
          ...d,
          parts: [...d.parts, newItem],
          links: { partIncidents: [...d.links.partIncidents, ...srcInc], partPositions: [...d.links.partPositions, ...srcPos] },
        };
      });
      showToast('Клонировано', 'ok');
    }
    setModal(null);
  };

  /* ============ login ============ */
  const handleLogin = async e => {
    e.preventDefault();
    const r = await checkPassword('main', password);
    if (r === 'ok') { setIsAuth(true); await fetchOnly(); }
    else setAuthErr(passwordErrorText(r));
  };

  /* ============ эффекты ============ */
  useEffect(() => {
    if (hasChanges) {
      const h = e => { e.preventDefault(); e.returnValue = ''; };
      window.addEventListener('beforeunload', h);
      return () => window.removeEventListener('beforeunload', h);
    }
  }, [hasChanges]);

  /* ============ хуки ДО раннего return ============ */
  const existingLinks = useMemo(() => {
    let n = 0;
    selParts.forEach(p => {
      selIncidents.forEach(i => { if (draft.links.partIncidents.some(l => l.part_code === p && l.problem_code === i)) n++; });
      selPositions.forEach(pos => { if (draft.links.partPositions.some(l => l.part_code === p && l.position_code === pos)) n++; });
    });
    return n;
  }, [selParts, selIncidents, selPositions, draft.links]);

  /* ============ рендер: логин ============ */
  if (!isAuth) {
    return (
      <div className="login-wrap ws-root" style={{ background: '#F1F5F9' }}>
        <style>{css}</style>
        <div className="login-card">
          <h2>Вход в Workshop Service</h2>
          <form onSubmit={handleLogin}>
            <div className="field">
              <input type="password" placeholder="Пароль" value={password} onChange={e => setPassword(e.target.value)} autoFocus />
            </div>
            {authErr && <div style={{ color: '#EF4444', fontSize: '.85rem', marginBottom: 8 }}>{authErr}</div>}
            <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}>Войти</button>
          </form>
        </div>
      </div>
    );
  }

  /* ============ рендер: основной ============ */
  const potentialLinks = selParts.size * selIncidents.size + selParts.size * selPositions.size;

  return (
    <div className="ws-root">
      <style>{css}</style>

      {/* Шапка */}
      <div className="ws-head">
        <div>
          <h1 className="ws-title">Workshop · Справочники</h1>
          <div className="ws-sub">
            Детали, дефекты и локации для выгрузки в Workshop
            {hasChanges && <span className="dirty-pill">● несохранено: {changeCount}</span>}
          </div>
        </div>
        <div className="ws-actions">
          <button className="btn btn-ghost" onClick={syncIOT} disabled={!!busy}>
            {busy === 'sync' ? <span className="spinner" style={{ borderTopColor: 'var(--ink)' }} /> : <Icon d={I.sync} />} Обновить из IOT
          </button>
          <button className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            {busy === 'import' ? <span className="spinner" style={{ borderTopColor: 'var(--ink)' }} /> : <Icon d={I.upload} />} Импорт
          </button>
          <button className="btn btn-violet" onClick={exportZIP} disabled={!!busy}>
            {busy === 'export' ? <span className="spinner" /> : <Icon d={I.download} />} Скачать ZIP
          </button>
          {hasChanges && (
            <button className="btn btn-warn" onClick={resetChanges}><Icon d={I.undo} /> Отменить все</button>
          )}
          <button className={`btn ${hasChanges ? 'btn-success' : 'btn-ghost'}`} onClick={() => saveChanges(false)} disabled={!!busy || !hasChanges}>
            {busy === 'save' ? <span className="spinner" /> : <Icon d={I.save} />} Применить {hasChanges && <span className="badge" style={{ background: 'rgba(255,255,255,.3)' }}>{changeCount}</span>}
          </button>
        </div>
      </div>

      <input ref={fileRef} type="file" accept=".zip" hidden onChange={e => importFile(e.target.files[0])} />

      {/* Баннер инструкции */}
      {showOnboarding && (
        <div className="onboarding">
          <Icon d={I.info} size={20} />
          <div>
            <b>Подсказка по работе:</b><br/>
            1. Кликните по любой <b>строке</b> в таблице — связанные с ней элементы в других таблицах подсветятся желтым.<br/>
            2. Поставьте <b>галочки</b> на нужных Компонентах, Дефектах или Локациях. Внизу появится панель действий.
          </div>
          <button onClick={() => setShowOnboarding(false)}>×</button>
        </div>
      )}

      {/* Dropzone */}
      <div className={`dropzone${dragOver ? ' over' : ''}`}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); importFile(e.dataTransfer.files[0]); }}>
        <Icon d={I.file} size={16} style={{ verticalAlign: '-3px', marginRight: 8 }} />
        Перетащите ZIP сюда или нажмите «Импорт»
      </div>

      {/* KPI */}
      <div className="kpis">
        <div className="kpi"><div className="n">{stats.parts}</div><div className="t">Компоненты</div></div>
        <div className="kpi"><div className="n">{stats.incidents}</div><div className="t">Дефекты</div></div>
        <div className="kpi"><div className="n">{stats.positions}</div><div className="t">Локации</div></div>
        <div className="kpi"><div className="n">{stats.links}</div><div className="t">Связи позиц.</div></div>
      </div>

      {/* Toolbar */}
      <div className="toolbar">
        <div className="search">
          <Icon d={I.search} />
          <SearchInput placeholder="Глобальный поиск по связям…" value={globalSearch} onChange={setGlobalSearch} />
        </div>

        <button className="btn btn-ghost" onClick={() => openAdd('part')}>
          <Icon d={I.plus} /> Компонент
        </button>
        <button className="btn btn-ghost" onClick={() => openAdd('incident')}>
          <Icon d={I.plus} /> Дефект
        </button>
        <button className="btn btn-ghost" onClick={openClone} disabled={!canClone} title={!canClone ? 'Выберите один компонент' : 'Клонировать'}>
          <Icon d={I.clone} /> Клонировать
        </button>
      </div>

      {/* 3 таблицы рядом */}
      <div className="grid-3">
        <DataTable
          type="part"
          title="Компоненты"
          rows={filtered.parts}
          totalCount={draft.parts.length}
          selection={selParts}
          onToggleSel={toggleSel}
          onSelectAll={selectAll}
          focusedRow={focusedRow}
          highlighted={hlParts}
          onRowClick={onRowClick}
          onEdit={openEdit}
          onToggleDeleted={handleToggleDeleted}
          onUpdateRow={handleUpdateRow}
          links={draft.links}
          showLinks
          onViewLinks={setLinkFor}
          search={partSearch}
          onSearchChange={handlePartSearch}
          hideEmptyToggle
          hideEmpty={hideEmptyParts}
          onToggleHideEmpty={() => setHideEmptyParts(v => !v)}
          loading={loading}
        />
        <DataTable
          type="incident"
          title="Дефекты"
          rows={filtered.incidents}
          totalCount={draft.incidents.length}
          selection={selIncidents}
          onToggleSel={toggleSel}
          onSelectAll={selectAll}
          focusedRow={focusedRow}
          highlighted={hlIncidents}
          onRowClick={onRowClick}
          onEdit={openEdit}
          onToggleDeleted={handleToggleDeleted}
          onUpdateRow={handleUpdateRow}
          search={incSearch}
          onSearchChange={handleIncSearch}
          loading={loading}
        />
        <DataTable
          type="position"
          title="Локации"
          rows={filtered.positions}
          totalCount={draft.positions.length}
          selection={selPositions}
          onToggleSel={toggleSel}
          onSelectAll={selectAll}
          focusedRow={focusedRow}
          highlighted={hlPositions}
          onRowClick={onRowClick}
          onEdit={openEdit}
          onToggleDeleted={handleToggleDeleted}
          onUpdateRow={handleUpdateRow}
          search={posSearch}
          onSearchChange={handlePosSearch}
          loading={loading}
        />
      </div>

      {/* Плавающая панель действий */}
      {anySelected && (
        <div className="floating-bar">
          <div className="counts">
            <span><b>{selParts.size}</b> Комп.</span>
            <span><b>{selIncidents.size}</b> Деф.</span>
            <span><b>{selPositions.size}</b> Лок.</span>
          </div>
          <div className="divider" />
          <button className="btn btn-violet" onClick={bulkLink} title="Привязать выбранные дефекты/локации к выбранным компонентам">
            <Icon d={I.link} /> Привязать {potentialLinks > 0 && `(${potentialLinks})`}
          </button>
          <button className="btn btn-danger" onClick={bulkUnlink} disabled={existingLinks === 0} title="Удалить связи между выбранными элементами">
            <Icon d={I.cut} /> Отвязать {existingLinks > 0 && `(${existingLinks})`}
          </button>
          <div className="divider" />
          <button className="btn btn-ghost" onClick={clearSelection} title="Сбросить все галочки">
            <Icon d={I.broom} /> Сбросить
          </button>
        </div>
      )}

      {/* Предпросмотр (Diff) */}
      {hasChanges && (
        <>
          <button className="preview-toggle" onClick={() => setShowPreview(v => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '.95rem', fontWeight: 900, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 8, padding: 0, margin: '20px 0 12px' }}>
            <Icon d={showPreview ? I.x : I.edit} size={18} />
            {showPreview ? 'Скрыть предпросмотр изменений' : `🔍 Показать предпросмотр изменений (${changeCount})`}
          </button>
          {showPreview && (
            <div className="diff-grid">
              <DiffSection title="Компоненты" items={draft.parts} origItems={original.parts} type="part" onRevert={handleRevertEntity} />
              <DiffSection title="Дефекты" items={draft.incidents} origItems={original.incidents} type="incident" onRevert={handleRevertEntity} />
              <DiffSection title="Локации" items={draft.positions} origItems={original.positions} type="position" onRevert={handleRevertEntity} />
              <LinkDiff draft={draft} original={original} onRevert={handleRevertLink} />
            </div>
          )}
        </>
      )}

      {/* Модалка add/edit/clone */}
      {modal && (
        <Modal
          title={modal.mode === 'add' ? (modal.type === 'part' ? 'Новый компонент' : 'Новый дефект')
            : modal.mode === 'edit' ? 'Редактировать'
            : 'Клонировать компонент'}
          onClose={() => setModal(null)}>
          {(modal.mode === 'add' || modal.mode === 'clone') && (
            <div className="field">
              <label>Код</label>
              <input 
                type="text" 
                className={modalErr ? 'error' : ''}
                value={modalForm.code} 
                onChange={e => { setModalForm({ ...modalForm, code: e.target.value }); setModalErr(''); }}
                placeholder="Например, B3020" 
                autoFocus 
              />
            </div>
          )}
          <div className="field">
            <label>Описание</label>
            <input 
              type="text" 
              className={modalErr && !modalForm.code.trim() ? 'error' : ''}
              value={modalForm.desc} 
              onChange={e => { setModalForm({ ...modalForm, desc: e.target.value }); setModalErr(''); }}
              placeholder="Например, Стойка А" 
            />
          </div>
          {modal.mode === 'clone' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: '.9rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={modalForm.cloneWithLinks} onChange={e => setModalForm({ ...modalForm, cloneWithLinks: e.target.checked })} />
              Скопировать дефекты и локации
            </label>
          )}
          {modalErr && <div style={{ color: '#EF4444', fontSize: '.85rem', marginBottom: 8, fontWeight: 600 }}>{modalErr}</div>}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn btn-ghost" onClick={() => setModal(null)}>Отмена</button>
            <button className="btn btn-primary" onClick={submitModal}>Сохранить</button>
          </div>
        </Modal>
      )}

      {/* Модалка связей */}
      {linkFor && (
        <LinkManagerModal partCode={linkFor} draftData={draft} onUpdateDraft={setDraft} onClose={() => setLinkFor(null)} />
      )}

      {/* Тосты */}
      <div className="toast-wrap">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}`}>
            <Icon d={t.type === 'err' ? I.x : t.type === 'warn' ? I.alert : t.type === 'info' ? I.help : I.check} />
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}