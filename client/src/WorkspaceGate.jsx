import React, { useEffect, useState } from 'react';
import './workspaces/screens.css';

export default function WorkspaceGate({ title, children }) {
  const [state, setState] = useState('checking');
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const response = await fetch('/api/workspace/session', {cache:'no-store'});
        const data = await response.json();
        if (active) setState(data.authorized ? 'open' : 'locked');
      } catch {
        if (active) {setState('locked'); setError('Не удалось проверить доступ.');}
      }
    }
    check();
    const timer = setInterval(check, 30000);
    window.addEventListener('focus', check);
    return () => {active = false; clearInterval(timer); window.removeEventListener('focus', check);};
  }, []);
  async function unlock(e) {
    e.preventDefault();
    setError('');
    try {
      const response = await fetch('/api/workspace/session', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({password})});
      if (!response.ok) throw new Error((await response.json()).error);
      setPassword(''); setState('open');
    } catch (e) {setError(e.message);}
  }
  if (state === 'checking') return <p role="status">Проверяем доступ…</p>;
  if (state === 'open') return <><div className="mbs-lockbar"><button onClick={async () => {
    try {
      const r = await fetch('/api/workspace/session', {method:'DELETE'});
      if (!r.ok) throw new Error();
      setState('locked');
    } catch {setError('Не удалось завершить сеанс');}
  }}>Закрыть доступ</button>{error && <span role="alert">{error}</span>}</div>{children}</>;
  return <section className="mbs-lock"><form onSubmit={unlock}>
    <h1>{title}</h1><label>Пароль сервиса<input autoFocus type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    {error && <p role="alert">{error}</p>}<button>Открыть сервис</button>
  </form></section>;
}
