import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import './home-page.css';
import { recentPages } from './recentPages';
import { ALL_CARDS, SECTIONS, favKeyOf, searchScore } from './pagesCatalog';

// Главная страница: «Недавно открытые» (для этого компьютера), поиск по-русски и
// по-английски с ключевыми словами (Enter — открыть первый результат), избранное,
// разделы с карточками страниц. Каталог страниц — в pagesCatalog.js.

const FAVORITES_KEY = 'home_favorites';

function timeAgo(ms) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  return d === 1 ? 'вчера' : `${d} дн назад`;
}

const TABS = [
  { id: 'all', label: 'Все' },
  { id: 'reports', label: '📊 Отчеты' },
  { id: 'services', label: '🛠️ Сервисы' },
  { id: 'drr', label: '⚙️ Отчеты DRR' },
];

// ---------------------------------------------------------------- части страницы
function RecentBlock() {
  const items = useMemo(() => recentPages()
    .map((r) => ({ ...r, card: ALL_CARDS.find((c) => c.to === r.path) }))
    .filter((r) => r.card)
    .slice(0, 6), []);
  if (!items.length) return null;
  return (
    <section className="hn-panel">
      <h2 className="hn-h2">
        <span className="ic" style={{ background: '#F3F4F6' }}>🕘</span>
        Недавно открытые
        <span className="hint">на этом компьютере</span>
      </h2>
      <div className="hn-recent">
        {items.map(({ card, at }) => (
          <Link key={card.to} to={card.to} className="hn-rc" style={{ '--accent': card.accent }} title={card.ru || card.caption}>
            <img src={card.img} alt="" loading="lazy" />
            <div className="tx">
              <div className="nm">{card.caption}</div>
              <div className="ago">{timeAgo(at)}</div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Card({ card, isFavorite, onToggleFavorite }) {
  const external = card.to.startsWith('http');
  const caption = <><div className="hn-thumb"><img src={card.img} alt="" loading="lazy" /></div>
    <div className="hn-cap">{card.caption}</div></>;
  return (
    <div className="hn-card" style={{ '--accent': card.accent }}>
      {external
        ? <a href={card.to} target="_blank" rel="noopener noreferrer" title={card.ru}>{caption}</a>
        : <Link to={card.to} title={card.ru}>{caption}</Link>}
      <button className={`hn-star${isFavorite ? ' on' : ''}`} aria-pressed={isFavorite}
        title={isFavorite ? 'Убрать из избранного' : 'В избранное'}
        aria-label={`${isFavorite ? 'Убрать из избранного' : 'В избранное'} — ${card.caption}`}
        onClick={() => onToggleFavorite(favKeyOf(card))}>★</button>
    </div>
  );
}

function Section({ title, icon, iconBg, cards, favorites, onToggleFavorite }) {
  return (
    <section className="hn-panel">
      <h2 className="hn-h2"><span className="ic" style={{ background: iconBg }}>{icon}</span>{title}</h2>
      <div className="hn-grid">
        {cards.map((c) => <Card key={c.to} card={c} isFavorite={favorites.includes(favKeyOf(c))} onToggleFavorite={onToggleFavorite} />)}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- страница
export default function HomePage() {
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [favorites, setFavorites] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const searchRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites)); } catch { /* недоступно */ }
  }, [favorites]);

  // «/» — перейти к поиску; Esc — очистить поиск
  useEffect(() => {
    const onKey = (e) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement && document.activeElement.tagName);
      if (e.key === '/' && !typing) { e.preventDefault(); searchRef.current && searchRef.current.focus(); }
      if (e.key === 'Escape' && document.activeElement === searchRef.current) { setSearch(''); searchRef.current.blur(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleFavorite = useCallback((key) => {
    setFavorites((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  }, []);

  const q = search.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const visibleSections = SECTIONS.filter(s => tab === 'all' || tab === s.id);
  const searchResults = words.length
    ? visibleSections.flatMap(s => s.cards)
      .map(card => ({ card, score: searchScore(card, words) }))
      .filter(match => match.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(match => match.card)
    : [];
  const favoriteCards = useMemo(
    () => ALL_CARDS.filter((c) => favorites.includes(favKeyOf(c))),
    [favorites],
  );
  const openCard = (c) => { if (c.to.startsWith('http')) window.open(c.to, '_blank', 'noopener'); else navigate(c.to); };

  return (
    <div className="hn" aria-label="Панель качества">
      <div className="hn-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={`hn-tab${tab === t.id ? ' on' : ''}`} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <div className="hn-search">
        <span className="lens">🔍</span>
        <input
          ref={searchRef} type="text" aria-label="Поиск отчёта или сервиса" placeholder="Поиск отчёта или сервиса..." value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && searchResults[0]) openCard(searchResults[0]); }}
        />
        {search && <button className="clr" onClick={() => setSearch('')} title="Очистить">✕</button>}
      </div>

      {words.length > 0 ? (
        searchResults.length > 0
          ? <Section title={`Найдено: ${searchResults.length}`} icon="🔍" iconBg="#EEF2FF" cards={searchResults} favorites={favorites} onToggleFavorite={toggleFavorite} />
          : <div className="hn-panel hn-empty">Ничего не найдено по запросу «{search}»</div>
      ) : (
        <>
          {favoriteCards.length > 0 && (
            <Section title="Избранное" icon="⭐" iconBg="#FEF3C7" cards={favoriteCards} favorites={favorites} onToggleFavorite={toggleFavorite} />
          )}
          {visibleSections.map((s) => (
            <Section key={s.id} {...s} favorites={favorites} onToggleFavorite={toggleFavorite} />
          ))}
          <RecentBlock />
        </>
      )}
    </div>
  );
}
