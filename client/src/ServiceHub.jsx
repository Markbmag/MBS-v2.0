import React from 'react';
import { Link } from 'react-router-dom';
import './service-hub.css';

const services = [
  {
    name: 'MBS QUALITY',
    path: '/',
    icon: 'quality',
    description: 'Дашборды производства, отчёты качества и сервисы цехов.',
  },
  {
    name: 'MBS IDMS',
    path: '/idms',
    icon: 'claims',
    description: 'Рекламации, результаты согласования, вложения и история сбора.',
  },
  { name: 'MBS KANBAN', path: '/kanban', icon: 'kanban', description: 'Доски команды, этапы работ и задачи.' },
  { name: 'MBS SEARCH ENGINE', path: '/search-engine', icon: 'search', description: 'Поиск по значениям в производственных базах.' },
  { name: 'MBS CPA', path: '/cpa', icon: 'cpa', description: 'В разработке' },
];

export function ServiceHub() {
  return (
    <section className="mbs-hub">
      <header>
        <h1>Сервисы MBS</h1>
        <p>Выберите рабочее пространство</p>
      </header>
      <nav aria-label="Рабочие пространства">
        {services.map((s) => (
          <Link className={'mbs-service mbs-' + s.icon} key={s.path} to={s.path}>
            <span className="mbs-symbol" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <h2>{s.name}</h2>
            <p>{s.description}</p>
            {s.description !== 'В разработке' && <span className="mbs-open">
              {['/idms', '/kanban', '/search-engine'].includes(s.path) ? 'Вход по паролю' : 'Открыть'} <b aria-hidden="true">→</b>
            </span>}
          </Link>
        ))}
      </nav>
    </section>
  );
}

export function DevelopmentPage({ name }) {
  return (
    <section className="mbs-hub">
      <header>
        <h1>{name}</h1>
        <p>В разработке</p>
        <Link to="/services">Все сервисы MBS</Link>
      </header>
    </section>
  );
}
