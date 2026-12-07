import React, { useEffect, useState } from 'react';

const base = '/api/search-engine/';
async function request(path, method='GET', value) {
  const r = await fetch(base+path, {method, headers:{'Content-Type':'application/json'}, body:value ? JSON.stringify(value) : undefined});
  const data = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(typeof data.detail==='string' ? data.detail : data.error || 'Не удалось выполнить запрос');
  return data;
}

function Grid({data}) {
  if (!data) return null;
  return <article>{data.rows.length ? <table><thead><tr>{data.columns.map((c,i)=><th key={i}>{c}</th>)}</tr></thead>
    <tbody>{data.rows.map((r,i)=><tr key={i}>{data.columns.map((c,j)=><td key={j}>{String(r[c]??'')}</td>)}</tr>)}</tbody></table> : 'Строк не найдено'}</article>;
}

function Glossary() {
  const [terms,setTerms]=useState([]), [error,setError]=useState(''), [editing,edit]=useState(null);
  const refresh=()=>request('glossary').then(setTerms).catch(e=>setError(e.message));
  useEffect(()=>{refresh();},[]);
  async function save(e) {
    e.preventDefault();const f=e.currentTarget,fields=Object.fromEntries(new FormData(f));
    try {await request(editing?'glossary/'+editing.id:'glossary',editing?'PUT':'POST',fields);
      edit(null);f.reset();refresh();setError('');
    } catch(e){setError(e.message);}
  }
  return <><form key={editing?.id||0} onSubmit={save}><label>Термин<input name="name" required maxLength={160} defaultValue={editing?.name}/></label>
    <label>Определение<textarea name="description" required maxLength={4000} defaultValue={editing?.description}/></label><button>Сохранить термин</button></form>
    {error && <p role="alert">{error}</p>}{terms.map(t=><article key={t.id}><h2>{t.name}</h2><p>{t.description}</p><button onClick={()=>edit(t)}>Изменить</button></article>)}</>;
}

function DashboardCard({card}) {
  const [data,setData]=useState(),[error,setError]=useState('');
  useEffect(()=>{let active=true;request('query','POST',card.query).then(d=>active&&setData(d)).catch(e=>active&&setError(e.message));return()=>{active=false;};},[card]);
  return <section><h3>{card.title}</h3>{error || (data ? <Grid data={data}/> : 'Загрузка…')}</section>;
}
function Dashboards() {
  const [list,setList]=useState([]),[error,setError]=useState(''),[id,setId]=useState('');
  useEffect(()=>{request('dashboards').then(setList).catch(e=>setError(e.message));},[]);
  const board=list.find(b=>String(b.id)===id);
  return <><label>Дашборд<select aria-label="Дашборд" value={id} onChange={e=>setId(e.target.value)}><option value="">Выберите дашборд</option>
    {list.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    {error && <p role="alert">{error}</p>}{!list.length && !error && <p>Выполните вопрос или SQL-запрос и сохраните его на дашборд.</p>}
    {board?.cards.map((c,i)=><DashboardCard key={board.id+'-'+i} card={c}/>)}</>;
}

function Explorer({mode,sources}) {
  const [source,setSource]=useState(sources[0]?.key||''),[schema,setSchema]=useState({}),[table,setTable]=useState('');
  const [data,setData]=useState(null),[error,setError]=useState(''),[last,setLast]=useState(null),[url,setUrl]=useState('');
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  useEffect(()=>{
    let active=true;setData(null);setLast(null);setSchema({});setTable('');setError('');
    if(source)request('schema/'+source).then(value=>{if(active){setSchema(value);setTable(Object.keys(value)[0]||'');}}).catch(e=>active&&setError(e.message));
    return()=>{active=false;};
  },[source]);
  async function run(e) {
    e.preventDefault();setError('');setNotice('');setBusy(true);setLast(null);setData(null);
    const f=new FormData(e.currentTarget);
    try {
      if(mode==='Обзор таблиц'){
        const params=new URLSearchParams({table,phrase:f.get('phrase')||'',descending:String(f.has('desc'))});
        if(f.get('sort'))params.set('sort',f.get('sort'));
        const path='browse/'+source+'?'+params;setUrl(path);setData(await request(path));return;
      }
      const query=mode==='SQL' ? {connection:source,sql:f.get('sql')} :
        {connection:source,source:{table},aggregations:[{fn:f.get('fn'),...(f.get('fn')==='count'?{}:{ref:f.get('column')})}],
         breakouts:f.get('group')?[{ref:f.get('group')}]:[]};
      const value=await request('query','POST',query);setData(value);setLast(query);
    } catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function page(offset){
    setBusy(true);try{setData(await request(url+'&offset='+offset));}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function save(e) {
    e.preventDefault();const fields=new FormData(e.currentTarget);
    try {
      const title=String(fields.get('title')).trim(),name=String(fields.get('name')).trim();
      await request('dashboards/append','POST',{name,card:{title,query:last}});
      setNotice('Карточка сохранена на дашборде «'+name+'»');
    }catch(e){setError(e.message);}
  }
  const cols=schema[table]||[], options=cols.map(c=><option key={c}>{c}</option>);
  return <><form onSubmit={run}><label>Источник<select value={source} onChange={e=>setSource(e.target.value)}>{sources.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}</select></label>
    {mode==='SQL'?<label>SQL-запрос на чтение<textarea name="sql" required rows={5} placeholder="SELECT …"/></label>:<>
      <label>Таблица<select value={table} onChange={e=>{setTable(e.target.value);setData(null);setLast(null);}}>{Object.keys(schema).map(t=><option key={t}>{t}</option>)}</select></label>
      {mode==='Вопросы'?<div className="filters"><label>Расчёт<select name="fn"><option value="count">Количество строк</option><option value="sum">Сумма</option><option value="avg">Среднее</option><option value="min">Минимум</option><option value="max">Максимум</option></select></label>
      <label>Поле расчёта<select name="column">{options}</select></label><label>Группировка<select name="group"><option value="">Без группировки</option>{options}</select></label></div>:
      <div className="filters"><label>Фильтр<input name="phrase"/></label><label>Сортировка<select name="sort"><option value="">По умолчанию</option>{options}</select></label><label><input type="checkbox" name="desc"/>По убыванию</label></div>}</>}
    <button disabled={busy||!source||(mode!=='SQL'&&!table)}>Выполнить</button></form>
    {error&&<p role="alert">{error}</p>}<Grid data={data}/>
    {data && mode==='Обзор таблиц'&&<div className="filters"><button disabled={busy||!data.offset} onClick={()=>page(data.offset-50)}>Назад</button><button disabled={busy||!data.has_more} onClick={()=>page(data.offset+50)}>Далее</button><a href={base+url+'&csv=true'}>Скачать CSV</a></div>}
    {last&&<form onSubmit={save}><div className="filters"><label>Название дашборда<input name="name" required maxLength={160}/></label><label>Заголовок карточки<input name="title" required maxLength={160}/></label>
    <button>Добавить на дашборд</button></div></form>}{notice&&<p role="status">{notice}</p>}</>;
}

export default function AnalyticsPanels({mode,sources}) {
  if(mode==='Словарь')return <Glossary/>;
  if(mode==='Дашборды')return <Dashboards/>;
  return sources.length ? <Explorer key={mode} mode={mode} sources={sources}/> : <p>Источник данных недоступен.</p>;
}
