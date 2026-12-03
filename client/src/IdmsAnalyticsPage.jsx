import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import './idms-analytics.css';

const metrics = [
  ['total', 'Всего заявок'], ['approved', 'Согласовано'],
  ['returned', 'На доработку'], ['rejected', 'Отклонено'],
];
const periods = [['7', '7 дней'], ['30', '30 дней'], ['all', 'Всё время']];
const runStatus = { ok: 'завершён', error: 'ошибка', running: 'выполняется' };
const fmt = new Intl.NumberFormat('ru-RU');

export default function IdmsAnalyticsPage() {
  const [period, setPeriod] = useState('30');
  const [attempt, setAttempt] = useState(0);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 10000);
    setError(false);
    setReport(null);
    async function load() {
      try {
        const response = await fetch('/api/idms/analytics?period=' + period, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.applicants)) throw new Error();
        if (active) setReport(data);
      } catch {
        if (active) setError(true);
      } finally {
        clearTimeout(timeout);
      }
    }
    load();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [period, attempt]);

  const rows = report?.applicants || [];
  const totals = Object.fromEntries(metrics.map(([key]) => [key, rows.reduce((sum, r) => sum + r[key], 0)]));
  const run = report?.lastRun;
  return (
    <article className="idms-page">
      <Link to="/" className="idms-back">← На главную MBS</Link>
      <header className="idms-heading">
        <div><h1>Аналитика IDMS</h1><p>Рекламации по дате создания заявки</p></div>
        <div className="idms-period" role="group" aria-label="Период отчёта">
          {periods.map(([value, name]) => <button key={value} aria-pressed={period === value} onClick={() => setPeriod(value)}>{name}</button>)}
        </div>
      </header>
      {error ? <section className="idms-panel" role="alert">
        <h2>Не удалось загрузить аналитику IDMS</h2>
        <p>Проверьте соединение или откройте другой отчёт MBS.</p>
        <button className="idms-retry" onClick={() => setAttempt(n => n + 1)}>Повторить</button>
      </section> : !report ? <p role="status">Загрузка отчёта…</p> : <>
        <div className="idms-metrics">{metrics.map(([key, title]) =>
          <div className={'idms-metric idms-' + key} key={key}><span>{title}</span><strong>{fmt.format(totals[key])}</strong></div>
        )}</div>
        <section className="idms-panel"><h2>По заявителям</h2>
          {rows.length ? <div className="idms-scroll"><table><thead><tr>
            <th>Заявитель</th><th>Заявок</th><th>Согласовано</th><th>На доработку</th><th>Отклонено</th><th>Доля согласованных</th>
          </tr></thead><tbody>{rows.map(r => {
            const percent = r.total ? Math.round(100 * r.approved / r.total) : 0;
            return <tr key={JSON.stringify(r.name)}><th scope="row">{r.name || 'Не указан'}</th><td>{fmt.format(r.total)}</td><td>{fmt.format(r.approved)}</td><td>{fmt.format(r.returned)}</td><td>{fmt.format(r.rejected)}</td>
              <td><span className="idms-share"><progress value={percent} max="100" aria-label="Доля согласованных" />{percent}%</span></td></tr>;
          })}</tbody></table></div> : <p>За выбранный период заявок нет.</p>}
        </section>
        <footer className="idms-run">Последний запуск сбора · {run ? (runStatus[run.status] || run.status) + ' · ' + (run.finished_at || run.started_at) + ' UTC' : 'сбор ещё не запускался'}</footer>
      </>}
    </article>
  );
}
