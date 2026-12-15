import React,{useEffect,useRef,useState} from 'react';
import './ShopDirectory.css';
import * as XLSX from 'xlsx';

export async function request(url,options){
  const res=await fetch(url,options);
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Не удалось загрузить отчёт');
  return data;
}
const codes=['AS','BS','PS','LS'];
export function TypeSelect({value,onChange}){
  return <label>Тип дефекта <select value={value} onChange={e=>onChange(e.target.value)}>
    <option value="all">Все</option><option value="online">Online</option><option value="offline">Offline</option>
  </select></label>;
}
function download(rows,header,file){
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows,{header}),'Данные');
  XLSX.writeFile(book,file+'.xlsx');
}
export function UnlinkedExport({models}){
  const dialog=useRef(null);
  const [weeks,W]=useState(10),[model,M]=useState('ALL'),[type,T]=useState('all');
  const [busy,B]=useState(false),[error,E]=useState('');
  async function submit(e){
    e.preventDefault();B(true);E('');
    try{
      const data=await request('/api/shop-unlinked-defects?'+new URLSearchParams({weeks,model,defectType:type}));
      download(data.unlinked.map(r=>({...r,reason:r.reason==='no_brigade'?'Бригада не найдена в справочнике':'Бригада не привязана к цеху'})),
        ['model','part_name','problem_type','brigade_name','reason','count'],'Непривязанные дефекты');
      dialog.current?.close();
    }catch(err){E(err.message);}finally{B(false);}
  }
  return <><button className="drr-button drr-secondary" onClick={()=>{E('');dialog.current.showModal();}}>Скачать непривязанные</button>
    <dialog ref={dialog} aria-label="Выгрузка непривязанных дефектов" className="drr-dialog">
      <form onSubmit={submit}><h3>Непривязанные дефекты</h3><fieldset disabled={busy} className="drr-dialog-fields">
        <label>Количество недель <input type="number" min="1" max="52" required value={weeks} onChange={e=>W(e.target.value)}/></label>
        <label>Модель <select value={model} onChange={e=>M(e.target.value)}>{models.map(m=><option key={m} value={m}>{m==='ALL'?'Все':m}</option>)}</select></label>
        <TypeSelect value={type} onChange={T}/><div className="drr-dialog-actions"><button className="drr-button drr-primary">{busy?'Подготовка…':'Скачать XLSX'}</button>
        <button type="button" className="drr-button drr-secondary" onClick={()=>dialog.current.close()}>Закрыть</button></div></fieldset>
        {error&&<p role="alert">{error}</p>}</form></dialog></>;
}
export function ShopDirectory(){
  const [data,setData]=useState(null),[query,Q]=useState(''),[filter,F]=useState('all');
  const [busy,B]=useState(false),[error,E]=useState('');
  const load=()=>request('/api/brigades-with-mapping');
  useEffect(()=>{let active=true;load().then(d=>active&&setData(d)).catch(e=>active&&E(e.message));return()=>{active=false;};},[]);
  async function assign(name,shop){
    B(true);E('');
    try{
      if(shop)await request('/api/brigade-shop-mapping',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({brigade_name:name,shop})});
      else await request('/api/brigade-shop-mapping/'+encodeURIComponent(name),{method:'DELETE'});
      setData(await load());
    }catch(err){E(err.message);}finally{B(false);}
  }
  const visible=(data?.brigades||[]).filter(b=>b.name.toLowerCase().includes(query.trim().toLowerCase())&&(filter==='all'||(b.shop||'none')===filter));
  return <section className="drr-panel drr-directory">
    <header className="drr-directory-head">
      <div><h2>Привязка бригад к цехам</h2>{data&&<p>Привязано {data.mapped} из {data.total}</p>}</div>
      {data&&<button className="drr-button drr-secondary" onClick={()=>download(data.brigades.map(b=>({brigade_name:b.name,shop:b.shop})),['brigade_name','shop'],'Бригады по цехам')}>Экспорт в Excel</button>}
    </header>
    {error&&<p role="alert">{error}</p>}
    {data?<><div className="drr-fields drr-directory-filters">
      <label>Поиск бригады<input type="search" placeholder="Название бригады" value={query} onChange={e=>Q(e.target.value)}/></label>
      <label>Цех<select value={filter} onChange={e=>F(e.target.value)}><option value="all">Все цеха</option><option value="none">Не привязаны</option>{codes.map(c=><option key={c}>{c}</option>)}</select></label>
    </div>
    {!visible.length?<p className="drr-empty">{data.total?'По выбранным условиям бригады не найдены.':'Нет бригад в системе. Добавьте их в бригадном отчёте.'}</p>:
      <table className="drr-directory-table"><thead><tr><th>Бригада</th><th>Цех</th><th>Действие</th></tr></thead><tbody>
        {visible.map(b=><tr key={b.id}><th scope="row">{b.name}</th><td>
          <select className="drr-assignment" data-shop={b.shop||''} disabled={busy} aria-label={'Цех бригады '+b.name} value={b.shop||''} onChange={e=>assign(b.name,e.target.value)}>
            <option value="">Не привязана</option>{codes.map(c=><option key={c}>{c}</option>)}
          </select></td>
          <td>{b.shop&&<button className="drr-unlink" disabled={busy} onClick={()=>assign(b.name,'')}>Отвязать</button>}</td></tr>)}
      </tbody></table>}
    </>:!error&&<p className="drr-empty">Загрузка бригад…</p>}
  </section>;
}
