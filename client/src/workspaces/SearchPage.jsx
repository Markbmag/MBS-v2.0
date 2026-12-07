import React, { useEffect, useState } from 'react';

import AnalyticsPanels from './AnalyticsPanels';

async function api(path, options) {
  const r = await fetch('/api/search-engine/' + path, options);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || (typeof data.detail === 'string' ? data.detail : 'Ошибка запроса'));
  return data;
}

export default function SearchPage() {
  const [mode,setMode] = useState('Поиск');
  const [sources, setSources] = useState([]);
  const [task, setTask] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const running = task && ['pending','running'].includes(task.status);
  useEffect(() => {api('sources').then(setSources).catch(e=>setError(e.message));}, []);
  useEffect(() => {
    if (!running) return;
    let active=true, timer;
    async function poll() {
      try {
        const next = await api('tasks/' + task.task_id);
        if (active) {setTask(next); setError('');}
      } catch(e) {if (active) setError(e.message);}
      if(active) timer=setTimeout(poll,1200);
    }
    poll();
    return () => {active=false;clearTimeout(timer);};
  }, [task?.task_id, running]);
  async function start(e) {
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    setError(''); setStarting(true);
    try {
      setTask(await api('tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        connection:f.get('source'), phrase:f.get('phrase'), mode:f.get('mode'), numeric:f.has('numeric'),
        dates:f.has('dates'), case_sensitive:f.has('cs'), limit:Number(f.get('limit')),
        tables:String(f.get('tables')).split(',').map(s=>s.trim()).filter(Boolean),
      })}));
    } catch(e) {setError(e.message);} finally {setStarting(false);}
  }
  const groups = new Map();
  for(const item of task?.results || []) {
    if (!groups.has(item.table)) groups.set(item.table, []);
    groups.get(item.table).push(item);
  }
  return <section className="mbs-engine"><h1>MBS Search Engine</h1>
    <nav aria-label="Разделы поиска">{['Поиск','Обзор таблиц','Словарь','Вопросы','SQL','Дашборды'].map(name=><button key={name} aria-pressed={name===mode} onClick={()=>setMode(name)}>{name}</button>)}</nav>
    {mode!=='Поиск' ? <AnalyticsPanels mode={mode} sources={sources}/> : <>
    <form onSubmit={start}><div className="filters"><label>Источник<select name="source">{sources.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}</select></label>
    <label>Совпадение<select name="mode"><option value="contains">Содержит</option><option value="exact">Точное</option><option value="starts_with">Начинается с</option></select></label></div>
    <label>Поиск по значениям<input name="phrase" type="search" required maxLength={256} placeholder="VIN, номер детали или другое значение"/></label>
    <details><summary>Параметры поиска</summary><div className="filters">
    <label>Таблицы через запятую<input name="tables" placeholder="Все таблицы"/></label>
    <label>Строк на таблицу<input name="limit" type="number" defaultValue="10" min="1" max="100"/></label>
    <label><input type="checkbox" name="numeric"/>Числа</label><label><input type="checkbox" name="dates"/>Даты</label>
    <label><input type="checkbox" name="cs"/>Учитывать регистр</label></div></details>
    <div><button disabled={starting||running||!sources.length}>Найти</button> {running && <button type="button" onClick={()=>api('tasks/'+task.task_id,{method:'DELETE'}).catch(e=>setError(e.message))}>Остановить</button>}</div></form>
    {error && <p role="alert">{error}</p>}
    {task && <p role="status">Таблиц проверено {task.processed} из {task.total} · Найдено строк {task.found} {task.status==='cancelled' && '· Поиск остановлен'} {task.message}</p>}
    {task?.errors?.map(e=><p key={e.table}>{e.table} — {e.error}</p>)}
    {[...groups].map(([table,rows])=><article key={table}><h2>{table}</h2><table><thead><tr>{Object.keys(rows[0].row).map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>
    {rows.map((r,i)=><tr key={i}>{Object.entries(r.row).map(([k,v])=><td key={k}>{r.matched_columns.includes(k)?<mark>{String(v)}</mark>:String(v??'')}</td>)}</tr>)}</tbody></table></article>)}
  </>}</section>;
}
