import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { REPORT_CARDS, DRR_CARDS, SERVICE_CARDS, favKeyOf } from './pagesCatalog';

// ====== СТИЛИ ======
const sectionStyle = {
  backgroundColor: '#FFFFFF',
  borderRadius: 20,
  padding: 32,
  marginBottom: 32,
  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.04), 0 8px 10px -6px rgba(0, 0, 0, 0.02)',
  border: '1px solid #F0F0F5',
  transition: 'opacity 0.4s ease, transform 0.4s ease, max-height 0.5s ease, margin-bottom 0.4s ease, padding 0.4s ease',
  overflow: 'hidden',
};

const headingStyle = {
  color: '#1F2937',
  fontSize: 24,
  fontWeight: 700,
  marginBottom: 28,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
};

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(4, 1fr)',
  gap: 24,
};

const tabBarStyle = {
  display: 'flex',
  gap: 6,
  marginBottom: 24,
  backgroundColor: '#E5E7EB',
  borderRadius: 14,
  padding: 6,
  width: 'fit-content',
};

const tabStyle = (active) => ({
  padding: '10px 28px',
  borderRadius: 10,
  border: 'none',
  fontWeight: 600,
  fontSize: 15,
  background: active ? '#FFFFFF' : 'transparent',
  color: active ? '#111827' : '#6B7280',
  cursor: 'pointer',
  boxShadow: active ? '0 2px 8px rgba(0,0,0,0.08)' : 'none',
  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
  whiteSpace: 'nowrap',
});

const searchContainerStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  marginBottom: 28,
  width: '100%',
  maxWidth: 600,
  position: 'relative',
};

const searchInputStyle = {
  width: '100%',
  padding: '14px 20px 14px 48px',
  borderRadius: 14,
  border: '1px solid #E5E7EB',
  fontSize: 15,
  background: '#FFFFFF',
  outline: 'none',
  transition: 'border-color 0.2s, box-shadow 0.2s',
  boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
};

const searchIconStyle = {
  position: 'absolute',
  left: 16,
  top: '50%',
  transform: 'translateY(-50%)',
  fontSize: 18,
  color: '#9CA3AF',
  pointerEvents: 'none',
};

const clearButtonStyle = {
  position: 'absolute',
  right: 12,
  top: '50%',
  transform: 'translateY(-50%)',
  border: 'none',
  background: 'transparent',
  color: '#9CA3AF',
  fontSize: 18,
  cursor: 'pointer',
  padding: '4px',
  borderRadius: '50%',
  transition: 'background 0.2s, color 0.2s',
};

const getCardStyle = (isHovered, accentColor) => ({
  position: 'relative',
  width: '100%',
  borderRadius: 16,
  overflow: 'hidden',
  boxShadow: isHovered
    ? '0 20px 30px -10px rgba(0,0,0,0.12)'
    : '0 4px 10px rgba(0,0,0,0.04)',
  transition: 'transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1.2), box-shadow 0.3s ease',
  transform: isHovered ? 'translateY(-8px)' : 'translateY(0)',
  backgroundColor: '#FFFFFF',
  textDecoration: 'none',
  color: 'inherit',
  display: 'block',
  border: `1px solid ${isHovered ? accentColor : '#F3F4F6'}`,
});

const thumbnailStyle = {
  backgroundColor: '#F9FAFB',
  height: 150,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderBottom: '1px solid #F3F4F6',
};

const getCaptionStyle = (isHovered, accentColor) => ({
  backgroundColor: isHovered ? accentColor : '#374151',
  height: 50,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#FFFFFF',
  fontSize: 16,
  fontWeight: 600,
  letterSpacing: '0.3px',
  transition: 'background-color 0.3s ease',
});

const favoriteButtonStyle = (isFavorite, isHovered) => ({
  position: 'absolute',
  top: 10,
  right: 10,
  width: 32,
  height: 32,
  borderRadius: '50%',
  border: 'none',
  background: isFavorite ? '#FBBF24' : 'rgba(255,255,255,0.9)',
  color: isFavorite ? '#FFFFFF' : '#9CA3AF',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 16,
  fontWeight: 700,
  boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
  transition: 'all 0.2s ease',
  zIndex: 5,
  opacity: isFavorite || isHovered ? 1 : 0,
  transform: isFavorite || isHovered ? 'scale(1)' : 'scale(0.8)',
});

// ====== КОМПОНЕНТ КАРТОЧКИ ======
function ReportCard({ to, imgSrc, caption, accentColor = '#2563EB', isFavorite, onToggleFavorite }) {
  const [isHovered, setIsHovered] = useState(false);
  const cardStyle = getCardStyle(isHovered, accentColor);
  const captionStyle = getCaptionStyle(isHovered, accentColor);

  const isExternal = to.startsWith('http');

  const content = (
    <div style={thumbnailStyle}>
      <img
        src={imgSrc}
        alt={caption}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transition: 'transform 0.4s ease',
          transform: isHovered ? 'scale(1.04)' : 'scale(1)',
        }}
      />
    </div>
  );

  const captionBlock = <div style={captionStyle}>{caption}</div>;

  const favoriteButton = (
    <button
      style={favoriteButtonStyle(isFavorite, isHovered)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggleFavorite(to);
      }}
      title={isFavorite ? 'Убрать из избранного' : 'В избранное'}
    >
      ★
    </button>
  );

  const innerContent = (
    <>
      {favoriteButton}
      {content}
      {captionBlock}
    </>
  );

  if (isExternal) {
    return (
      <a
        href={to}
        target="_blank"
        rel="noopener noreferrer"
        style={cardStyle}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {innerContent}
      </a>
    );
  }

  return (
    <Link
      to={to}
      style={cardStyle}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {innerContent}
    </Link>
  );
}

// ====== АНИМИРОВАННАЯ СЕКЦИЯ ======
function AnimatedSection({ title, icon, iconBg, iconColor, children, visible }) {
  const [shouldRender, setShouldRender] = useState(visible);
  const [isAnimating, setIsAnimating] = useState(visible);

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      const timer = setTimeout(() => {
        setIsAnimating(true);
      }, 50);
      return () => clearTimeout(timer);
    } else {
      setIsAnimating(false);
      const timer = setTimeout(() => {
        setShouldRender(false);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  if (!shouldRender) return null;

  return (
    <div style={{
      ...sectionStyle,
      opacity: isAnimating ? 1 : 0,
      transform: isAnimating ? 'translateY(0)' : 'translateY(20px)',
      maxHeight: isAnimating ? '3000px' : '0',
      marginBottom: isAnimating ? 32 : 0,
      padding: isAnimating ? 32 : '0 32px',
    }}>
      <h2 style={headingStyle}>
        <span style={{
          background: iconBg,
          padding: '8px 14px',
          borderRadius: 8,
          color: iconColor,
          fontSize: 18,
        }}>
          {icon}
        </span>
        {title}
      </h2>
      {children}
    </div>
  );
}

// ====== ОСНОВНОЙ КОМПОНЕНТ ======
export default function HomePage() {
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [favorites, setFavorites] = useState(() => {
    const saved = localStorage.getItem('home_favorites');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    localStorage.setItem('home_favorites', JSON.stringify(favorites));
  }, [favorites]);

  const toggleFavorite = (to) => {
    setFavorites(prev => prev.includes(to) ? prev.filter(item => item !== to) : [...prev, to]);
  };

  const showReports = activeTab === 'all' || activeTab === 'reports';
  const showServices = activeTab === 'all' || activeTab === 'services';
  const showDrr = activeTab === 'all' || activeTab === 'drr';

  const filterCards = (cards) => {
    return cards.filter(card => card.caption.toLowerCase().includes(searchTerm.trim().toLowerCase()));
  };

  // Общие "Отчёты" без DRR-карточек (чтобы не было дублирования)
  const filteredReportCards = filterCards(REPORT_CARDS);
  const filteredServiceCards = filterCards(SERVICE_CARDS);
  const filteredDrrCards = filterCards(DRR_CARDS);

  const favoriteReportCards = filteredReportCards.filter(card => favorites.includes(favKeyOf(card)));
  const favoriteServiceCards = filteredServiceCards.filter(card => favorites.includes(favKeyOf(card)));
  const favoriteDrrCards = filteredDrrCards.filter(card => favorites.includes(favKeyOf(card)));

  return (
    <div style={{ padding: 40, fontFamily: 'Inter, Segoe UI, Arial, sans-serif', maxWidth: 1300, margin: '0 auto' }}>

      {/* Табы */}
      <div style={tabBarStyle}>
        <button onClick={() => setActiveTab('all')} style={tabStyle(activeTab === 'all')}>
          Все
        </button>
        <button onClick={() => setActiveTab('reports')} style={tabStyle(activeTab === 'reports')}>
          📊 Отчеты
        </button>
        <button onClick={() => setActiveTab('services')} style={tabStyle(activeTab === 'services')}>
          🛠️ Сервисы
        </button>
        <button onClick={() => setActiveTab('drr')} style={tabStyle(activeTab === 'drr')}>
          ⚙️ Отчеты DRR
        </button>
      </div>

      {/* Поиск */}
      <div style={searchContainerStyle}>
        <span style={searchIconStyle}>🔍</span>
        <input
          type="text"
          placeholder="Поиск отчёта или сервиса..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={searchInputStyle}
        />
        {searchTerm && (
          <button
            style={clearButtonStyle}
            onClick={() => setSearchTerm('')}
          >
            ✕
          </button>
        )}
      </div>

      {/* Избранное */}
      {(favoriteReportCards.length > 0 || favoriteServiceCards.length > 0 || favoriteDrrCards.length > 0) && (
        <AnimatedSection
          title="Избранное"
          icon="⭐"
          iconBg="#FEF3C7"
          iconColor="#D97706"
          visible={true}
        >
          <div style={gridStyle}>
            {favoriteDrrCards.map(card => (
              <ReportCard
                key={card.to}
                {...card} imgSrc={card.img} accentColor={card.accent}
                isFavorite={true}
                onToggleFavorite={() => toggleFavorite(favKeyOf(card))}
              />
            ))}
            {favoriteReportCards.map(card => (
              <ReportCard
                key={card.to}
                {...card} imgSrc={card.img} accentColor={card.accent}
                isFavorite={true}
                onToggleFavorite={() => toggleFavorite(favKeyOf(card))}
              />
            ))}
            {favoriteServiceCards.map(card => (
              <ReportCard
                key={card.to}
                {...card} imgSrc={card.img} accentColor={card.accent}
                isFavorite={true}
                onToggleFavorite={() => toggleFavorite(favKeyOf(card))}
              />
            ))}
          </div>
        </AnimatedSection>
      )}

      {/* Секция "Отчёты" (без DRR) */}
      <AnimatedSection
        title="Отчёты"
        icon="📊"
        iconBg="#EEF2FF"
        iconColor="#2563EB"
        visible={showReports && filteredReportCards.length > 0}
      >
        <div style={gridStyle}>
          {filteredReportCards.map(card => (
            <ReportCard
              key={card.to}
              {...card} imgSrc={card.img} accentColor={card.accent}
              isFavorite={favorites.includes(favKeyOf(card))}
              onToggleFavorite={() => toggleFavorite(favKeyOf(card))}
            />
          ))}
        </div>
        {filteredReportCards.length === 0 && (
          <p style={{ textAlign: 'center', color: '#6B7280', margin: '20px 0' }}>
            Ничего не найдено
          </p>
        )}
      </AnimatedSection>

      {/* Секция "Отчеты DRR" */}
      <AnimatedSection
        title="Отчеты DRR"
        icon="⚙️"
        iconBg="#EDE9FE"
        iconColor="#7C3AED"
        visible={showDrr && filteredDrrCards.length > 0}
      >
        <div style={gridStyle}>
          {filteredDrrCards.map(card => (
            <ReportCard
              key={card.to}
              {...card} imgSrc={card.img} accentColor={card.accent}
              isFavorite={favorites.includes(favKeyOf(card))}
              onToggleFavorite={() => toggleFavorite(favKeyOf(card))}
            />
          ))}
        </div>
        {filteredDrrCards.length === 0 && (
          <p style={{ textAlign: 'center', color: '#6B7280', margin: '20px 0' }}>
            Ничего не найдено
          </p>
        )}
      </AnimatedSection>

      {/* Секция "Сервисы" */}
      <AnimatedSection
        title="Сервисы"
        icon="🛠️"
        iconBg="#F0FDF4"
        iconColor="#16A34A"
        visible={showServices && filteredServiceCards.length > 0}
      >
        <div style={gridStyle}>
          {filteredServiceCards.map(card => (
            <ReportCard
              key={card.to}
              {...card} imgSrc={card.img} accentColor={card.accent}
              isFavorite={favorites.includes(favKeyOf(card))}
              onToggleFavorite={() => toggleFavorite(favKeyOf(card))}
            />
          ))}
        </div>
        {filteredServiceCards.length === 0 && (
          <p style={{ textAlign: 'center', color: '#6B7280', margin: '20px 0' }}>
            Ничего не найдено
          </p>
        )}
      </AnimatedSection>
    </div>
  );
}