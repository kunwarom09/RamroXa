'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  DEFAULT_HOMEPAGE_CONFIG,
  loadHomepageConfig,
  fetchHomepageConfig
} from '../services/homepageCms';
import { parseVideoSource } from './admin/MediaPickerModal';
import { resolveMediaUrl } from '../services/formatters';
import UiIcon from './UiIcon';

// ─── Helpers ────────────────────────────────────────────────────────────────
const rs = (n) => 'रू ' + (n || 0).toLocaleString('en-US');

const COLOR_HEX_MAP = {
  black: '#111111',
  white: '#ffffff',
  red: '#dc2626',
  blue: '#2563eb',
  navy: '#1e3a8a',
  green: '#16a34a',
  olive: '#65a30d',
  yellow: '#facc15',
  orange: '#ea580c',
  brown: '#78350f',
  beige: '#d4b996',
  cream: '#fffdd0',
  grey: '#9ca3af',
  gray: '#9ca3af',
  charcoal: '#374151',
  pink: '#ec4899',
  purple: '#9333ea',
  maroon: '#800000',
  burgundy: '#800020',
  tan: '#d2b48c',
  khaki: '#c3b091',
  oatmeal: '#e3dac9',
  natural: '#f2eecb',
  indigo: '#2e4482',
  denim: '#466d98',
  sage: '#9caf88',
  'heather grey': '#9e9e9e'
};

// ─── SVG Icons ───────────────────────────────────────────────────────────────
function IconTruck() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="3" width="15" height="13" rx="1" />
      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
      <circle cx="5.5" cy="18.5" r="2.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
    </svg>
  );
}

function IconReturn() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  );
}

function IconSupport() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

// ─── PRODUCT CARD COMPONENT ──────────────────────────────────────────────────
function ProductCard({ product, onOpen, compact = false, onToggleWishlist, isWishlisted = false }) {
  const best = product.labels?.bestSelling;
  const featured = product.labels?.featured;
  const badgeText = best ? '★ Best Seller' : featured ? '✦ Featured' : product.labels?.newArrival ? '✦ New Arrival' : '✦ Latest Drop';
  const priceNpr = product.basePrice !== undefined ? Math.round(product.basePrice / 100) : (product.price || 0);
  const mrpNpr = product.mrp !== undefined ? Math.round(product.mrp / 100) : 0;
  const compare = mrpNpr || priceNpr;
  const featuredImg = (product.images || []).find(i => i.isFeatured) || (product.images || [])[0];
  const imgSrc = featuredImg?.url || product.img1 || '';

  const pColors = (Array.isArray(product.colors) && product.colors.length > 0)
    ? product.colors
    : (Array.isArray(product.options?.Colour || product.options?.Color || product.options?.colours || product.options?.colors)
      ? (product.options?.Colour || product.options?.Color || product.options?.colours || product.options?.colors)
      : (Array.isArray(product.variants)
        ? Array.from(new Set(product.variants.map(v => v.name || v.color || v.option).filter(Boolean)))
        : []));

  return (
    <div
      className={`hps-product-card ${compact ? 'hps-compact-card' : ''}`}
      onClick={() => onOpen(product)}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onOpen(product)}
    >
      <div className="hps-product-img-wrap" style={{ position: 'relative' }}>
        {imgSrc && (
          <img
            src={resolveMediaUrl(imgSrc, 600)}
            alt={product.name || 'Hipshade Product'}
            loading="lazy"
            decoding="async"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          />
        )}
        <span className={`hps-product-badge ${best ? 'best-seller' : ''}`} style={{ position: 'relative', zIndex: 1 }}>{badgeText}</span>
        {onToggleWishlist && (
          <button
            type="button"
            className={`hps-wishlist-heart-btn ${isWishlisted ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(product);
            }}
            aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
            title={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          >
            <svg className="hps-heart-svg" viewBox="0 0 24 24">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            </svg>
          </button>
        )}
      </div>
      <div className="hps-product-card-body">
        <div className="hps-product-meta-row">
          <span className="hps-product-brand">{product.brand || 'Hipshade'}</span>
          {pColors && pColors.length > 0 && (
            <div className="hps-product-color-swatches" title={`Available in: ${pColors.join(', ')}`}>
              {pColors.slice(0, 4).map(col => {
                const hex = COLOR_HEX_MAP[String(col).toLowerCase().trim()] || '#333333';
                return (
                  <span
                    key={col}
                    className="hps-color-dot"
                    style={{ backgroundColor: hex }}
                    title={String(col)}
                  />
                );
              })}
              {pColors.length > 4 && (
                <span className="hps-color-more">+{pColors.length - 4}</span>
              )}
            </div>
          )}
        </div>
        <span className="hps-product-name">{product.name}</span>
        <div className="hps-product-prices">
          <span className="hps-price">{rs(priceNpr)}</span>
          {compare > priceNpr && <span className="hps-compare">{rs(compare)}</span>}
        </div>
      </div>
    </div>
  );
}

// ─── 1. HERO BANNER WIDGETS ──────────────────────────────────────────────────
const formatBannerImg = (url, idx = 0) => {
  if (!url || typeof url !== 'string' || !url.trim()) {
    return (idx % 2 === 0 ? '/hero-slide-1.jpg' : '/hero-slide-2.jpg');
  }
  const s = url.trim();
  if (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('/') || s.startsWith('data:') || s.startsWith('blob:')) {
    return s;
  }
  if (/^[a-f0-9]{16}$/i.test(s)) {
    return `/assets/${s}.q.jpg`;
  }
  return `/${s}`;
};

function HeroSection({ section, onNav }) {
  const { widgetType = 'hero_overlay', config = {} } = section;

  const defaultSlides = [
    {
      id: 'slide-1',
      image: '/hero-slide-1.jpg',
      eyebrow: 'Footwear',
      heading: 'Premium wear\nfor modern living',
      description: 'Discover our new range of soft clothes made for your daily look and your best days with the finest fabrics.',
      primaryCta: 'See all collections',
      primaryCtaUrl: '/shop',
      secondaryCta: 'Contact us',
      secondaryCtaUrl: '/contact'
    },
    {
      id: 'slide-2',
      image: '/hero-slide-2.jpg',
      eyebrow: 'Footwear',
      heading: 'Premium wear\nfor modern living',
      description: 'Discover our new range of soft clothes made for your daily look and your best days with the finest fabrics.',
      primaryCta: 'See all collections',
      primaryCtaUrl: '/shop',
      secondaryCta: 'Contact us',
      secondaryCtaUrl: '/contact'
    }
  ];

  const rawSlides = config.slides || [];
  const activeSlides = rawSlides.filter(s => s.active !== false);
  const baseSlides = activeSlides.length > 0 ? activeSlides : (rawSlides.length > 0 ? rawSlides : defaultSlides);
  const slides = baseSlides.map((s, i) => ({
    ...s,
    image: formatBannerImg(s.image || s.url, i)
  }));

  const [current, setCurrent] = useState(0);
  const [transitioning, setTransitioning] = useState(false);

  const goTo = useCallback((idx) => {
    if (transitioning || !slides.length) return;
    setTransitioning(true);
    setCurrent((idx + slides.length) % slides.length);
    setTimeout(() => {
      setTransitioning(false);
    }, 400);
  }, [transitioning, slides.length]);

  useEffect(() => {
    if (config.autoplay === false || slides.length <= 1) return;
    const interval = setInterval(() => {
      setCurrent((prev) => (prev + 1) % slides.length);
    }, config.slideDuration || 6000);
    return () => clearInterval(interval);
  }, [slides.length, config.autoplay, config.slideDuration]);

  if (!slides.length) return null;
  const slide = slides[current] || slides[0];

  const handleCta = (url) => {
    if (!url) return;
    if (url.includes('category=')) {
      const match = url.match(/category=([a-zA-Z0-9_-]+)/);
      if (match) {
        const cat = match[1].toLowerCase() === 'footwear' || match[1].toLowerCase() === 'shoes' ? 'c_footwear' : match[1];
        onNav('collections', { filterCategory: cat, colFilter: 'all' });
        return;
      }
    }
    if (url.includes('footwear') || url.includes('shoes')) {
      onNav('collections', { filterCategory: 'c_footwear', colFilter: 'all' });
      return;
    }
    if (url.includes('/shop')) onNav('collections', { colFilter: 'all' });
    else if (url === '/contact') onNav('contact');
    else if (url.startsWith('http')) window.open(url, '_blank');
    else onNav('collections', { colFilter: 'all' });
  };

  // Widget Layout 1: Split Hero (Side-by-side text & image)
  if (widgetType === 'hero_split') {
    return (
      <section className="hps-hero hps-hero-split-layout" style={{ position: 'relative' }}>
        <div className="hps-hero-split-grid">
          <div className="hps-hero-split-content">
            {slide.eyebrow && <span className="hps-hero-eyebrow">{slide.eyebrow}</span>}
            <h1 className="hps-hero-heading">{slide.heading}</h1>
            {slide.description && <p className="hps-hero-desc">{slide.description}</p>}
            <div className="hps-hero-actions">
              {slide.primaryCta && (
                <button className="hps-hero-btn-primary" onClick={() => handleCta(slide.primaryCtaUrl)}>
                  {slide.primaryCta}
                </button>
              )}
              {slide.secondaryCta && (
                <button className="hps-hero-btn-secondary" onClick={() => handleCta(slide.secondaryCtaUrl)}>
                  {slide.secondaryCta}
                </button>
              )}
            </div>
          </div>
          <div className="hps-hero-split-img" style={{ backgroundImage: `url('${resolveMediaUrl(slide.image)}')` }} />
        </div>
        {slides.length > 1 && (
          <>
            <button type="button" className="hps-hero-arrow prev" onClick={() => goTo(current - 1)} aria-label="Previous slide">‹</button>
            <button type="button" className="hps-hero-arrow next" onClick={() => goTo(current + 1)} aria-label="Next slide">›</button>
            <div className="hps-hero-dots" role="tablist">
              {slides.map((_, i) => (
                <button key={i} className={`hps-hero-dot ${i === current ? 'active' : ''}`} onClick={() => goTo(i)} aria-label={`Go to slide ${i + 1}`} role="tab" />
              ))}
            </div>
          </>
        )}
      </section>
    );
  }

  // Widget Layout 2: Full-width Centered Hero
  if (widgetType === 'hero_fullwidth') {
    return (
      <section className="hps-hero hps-hero-fullwidth-layout" style={{ backgroundImage: `url('${resolveMediaUrl(slide.image)}')`, position: 'relative' }}>
        <div className="hps-hero-center-overlay" />
        <div className="hps-hero-center-content">
          {slide.eyebrow && <span className="hps-hero-eyebrow">{slide.eyebrow}</span>}
          <h1 className="hps-hero-heading" style={{ textAlign: 'center' }}>{slide.heading}</h1>
          {slide.description && <p className="hps-hero-desc" style={{ textAlign: 'center', maxWidth: '580px' }}>{slide.description}</p>}
          <div className="hps-hero-actions" style={{ justifyContent: 'center', marginTop: '24px' }}>
            {slide.primaryCta && (
              <button className="hps-hero-btn-primary" onClick={() => handleCta(slide.primaryCtaUrl)}>
                {slide.primaryCta}
              </button>
            )}
            {slide.secondaryCta && (
              <button className="hps-hero-btn-secondary" onClick={() => handleCta(slide.secondaryCtaUrl)}>
                {slide.secondaryCta}
              </button>
            )}
          </div>
        </div>
        {slides.length > 1 && (
          <>
            <button type="button" className="hps-hero-arrow prev" onClick={() => goTo(current - 1)} aria-label="Previous slide">‹</button>
            <button type="button" className="hps-hero-arrow next" onClick={() => goTo(current + 1)} aria-label="Next slide">›</button>
            <div className="hps-hero-dots" role="tablist">
              {slides.map((_, i) => (
                <button key={i} className={`hps-hero-dot ${i === current ? 'active' : ''}`} onClick={() => goTo(i)} aria-label={`Go to slide ${i + 1}`} role="tab" />
              ))}
            </div>
          </>
        )}
      </section>
    );
  }

  // Widget Layout 3: Image-Only Banner
  if (widgetType === 'hero_image_only') {
    return (
      <section
        className="hps-hero hps-hero-image-only"
        style={{ backgroundImage: `url('${resolveMediaUrl(slide.image)}')`, cursor: 'pointer', position: 'relative' }}
        onClick={() => handleCta(slide.primaryCtaUrl || '/shop')}
      >
        {slides.length > 1 && (
          <>
            <button type="button" className="hps-hero-arrow prev" onClick={(e) => { e.stopPropagation(); goTo(current - 1); }} aria-label="Previous slide">‹</button>
            <button type="button" className="hps-hero-arrow next" onClick={(e) => { e.stopPropagation(); goTo(current + 1); }} aria-label="Next slide">›</button>
            <div className="hps-hero-dots" role="tablist" onClick={(e) => e.stopPropagation()}>
              {slides.map((_, i) => (
                <button key={i} className={`hps-hero-dot ${i === current ? 'active' : ''}`} onClick={() => goTo(i)} aria-label={`Go to slide ${i + 1}`} role="tab" />
              ))}
            </div>
          </>
        )}
      </section>
    );
  }

  // Widget Layout 4 (Default / Carousel / Overlay): Pixel-Matched Reference Split-Bottom Overlay
  return (
    <section className="hps-hero" aria-label="Hero slider">
      <div className="hps-hero-track">
        {slides.map((s, i) => (
          <div
            key={s.id || i}
            className={`hps-hero-slide ${i === current ? 'active' : ''}`}
          >
            <img
              src={resolveMediaUrl(s.image)}
              alt={s.heading || 'Hipshade'}
              fetchPriority={i === 0 ? 'high' : 'auto'}
              loading={i === 0 ? 'eager' : 'lazy'}
              decoding="async"
              style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center', display: 'block' }}
            />
          </div>
        ))}
      </div>
      <div className="hps-hero-overlay" />

      <div className="hps-hero-inner">
        <div className="hps-hero-left">
          {slide.eyebrow && <span className="hps-hero-eyebrow">{slide.eyebrow}</span>}
          <h1 className="hps-hero-heading">{slide.heading}</h1>
        </div>

        <div className="hps-hero-right">
          {slide.description && <p className="hps-hero-desc">{slide.description}</p>}
          <div className="hps-hero-actions">
            {slide.primaryCta && (
              <button className="hps-hero-btn-primary" onClick={() => handleCta(slide.primaryCtaUrl)}>
                {slide.primaryCta}
              </button>
            )}
            {slide.secondaryCta && (
              <button className="hps-hero-btn-secondary" onClick={() => handleCta(slide.secondaryCtaUrl)}>
                {slide.secondaryCta}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Arrows */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            className="hps-hero-arrow prev"
            onClick={() => goTo(current - 1)}
            aria-label="Previous slide"
          >
            ‹
          </button>
          <button
            type="button"
            className="hps-hero-arrow next"
            onClick={() => goTo(current + 1)}
            aria-label="Next slide"
          >
            ›
          </button>
        </>
      )}

      {/* Thumbnail / Dot indicators */}
      {slides.length > 1 && (
        <div className="hps-hero-dots" role="tablist">
          {slides.map((_, i) => (
            <button
              key={i}
              className={`hps-hero-dot ${i === current ? 'active' : ''}`}
              onClick={() => goTo(i)}
              aria-label={`Go to slide ${i + 1}`}
              role="tab"
            />
          ))}
        </div>
      )}
    </section>
  );
}

// ─── 2. PRODUCTS GRID / SLIDER / CAROUSEL WIDGETS ─────────────────────────────
function ProductsSection({ section, catalog, onOpenProduct, onNav, onToggleWishlist, isWishlisted = () => false }) {
  const { widgetType = 'grid_3', config = {} } = section;
  const isBestSellerSection = section.type === 'bestsellers';
  const tagRule = config.tag || (isBestSellerSection ? 'bestSelling' : 'featured');
  const limit = config.limit || (widgetType === 'grid_3' ? 3 : 8);

  const isMatching = (p) => {
    if (tagRule === 'bestSelling') {
      if (p.labels?.bestSelling) return true;
      const tags = Array.isArray(p.tags) ? p.tags.join(' ') : String(p.tags || '');
      return /best[\s-]?selling|bestseller|top[\s-]?pick/i.test(tags);
    }
    if (tagRule === 'featured') {
      if (p.labels?.featured) return true;
      const tags = Array.isArray(p.tags) ? p.tags.join(' ') : String(p.tags || '');
      return /featured|hand[\s-]?picked/i.test(tags);
    }
    const tags = Array.isArray(p.tags) ? p.tags.join(' ') : String(p.tags || '');
    return new RegExp(tagRule, 'i').test(tags) || p.labels?.[tagRule];
  };

  let products = catalog.filter(isMatching).slice(0, limit);
  if (!products.length && catalog.length > 0) {
    products = catalog.slice(0, limit);
  }
  if (!products.length) return null;

  const title = config.title || (isBestSellerSection ? 'Best Sellers' : 'Featured');
  const eyebrow = config.eyebrow || (isBestSellerSection ? 'Top Picks' : 'Hand-picked');
  const cta = config.cta || 'View All';
  const ctaUrl = config.ctaUrl || '/shop';

  // Large Featured layout (1 large card + rest)
  if (widgetType === 'large_featured' && products.length > 1) {
    const lead = products[0];
    const rest = products.slice(1, 5);
    return (
      <section className="hps-section">
        <div className="hps-section-inner">
          <div className="hps-section-head">
            <div>
              <span className="hps-section-eyebrow">{eyebrow}</span>
              <h2 className="hps-section-title">{title}</h2>
            </div>
            <button className="hps-link-btn" onClick={() => onNav('collections', { colFilter: 'all' })}>
              {cta} →
            </button>
          </div>
          <div className="hps-large-featured-grid">
            <div className="hps-large-lead-card" onClick={() => onOpenProduct(lead)} style={{ position: 'relative' }}>
              <div className="hps-large-lead-img" style={{ backgroundImage: `url('${resolveMediaUrl((lead.images || [])[0]?.url || lead.img1)}')`, position: 'relative' }}>
                {onToggleWishlist && (
                  <button
                    type="button"
                    className={`hps-wishlist-heart-btn ${isWishlisted(lead) ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleWishlist(lead);
                    }}
                    aria-label={isWishlisted(lead) ? 'Remove from wishlist' : 'Add to wishlist'}
                    title={isWishlisted(lead) ? 'Remove from wishlist' : 'Add to wishlist'}
                  >
                    <svg className="hps-heart-svg" viewBox="0 0 24 24">
                      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                    </svg>
                  </button>
                )}
              </div>
              <div className="hps-large-lead-body">
                <span className="hps-hero-eyebrow">Spotlight Item</span>
                <h3>{lead.name}</h3>
                <span className="hps-price">{rs(lead.basePrice ? Math.round(lead.basePrice / 100) : lead.price)}</span>
                <button className="hps-btn-primary" style={{ marginTop: '12px' }}>View Details</button>
              </div>
            </div>
            <div className="hps-products-3col">
              {rest.map((p, idx) => (
                <ProductCard
                  key={p.id || idx}
                  product={p}
                  onOpen={() => onOpenProduct(p)}
                  onToggleWishlist={onToggleWishlist}
                  isWishlisted={isWishlisted(p)}
                />
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Slider / Horizontal Carousel
  if (widgetType === 'slider' || widgetType === 'carousel') {
    return (
      <section className="hps-section">
        <div className="hps-section-inner">
          <div className="hps-section-head">
            <div>
              <span className="hps-section-eyebrow">{eyebrow}</span>
              <h2 className="hps-section-title">{title}</h2>
            </div>
            <button className="hps-link-btn" onClick={() => onNav('collections', { colFilter: 'all' })}>
              {cta} →
            </button>
          </div>
          <div className="hps-products-slider-row">
            {products.map((p, idx) => (
              <div key={p.id || idx} className="hps-slider-item">
                <ProductCard
                  product={p}
                  onOpen={() => onOpenProduct(p)}
                  onToggleWishlist={onToggleWishlist}
                  isWishlisted={isWishlisted(p)}
                />
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Compact layout
  if (widgetType === 'compact') {
    return (
      <section className="hps-section">
        <div className="hps-section-inner">
          <div className="hps-section-head">
            <div>
              <span className="hps-section-eyebrow">{eyebrow}</span>
              <h2 className="hps-section-title">{title}</h2>
            </div>
            <button className="hps-link-btn" onClick={() => onNav('collections', { colFilter: 'all' })}>
              {cta} →
            </button>
          </div>
          <div className="hps-products-compact-grid">
            {products.map((p, idx) => (
              <ProductCard
                key={p.id || idx}
                product={p}
                onOpen={() => onOpenProduct(p)}
                compact
                onToggleWishlist={onToggleWishlist}
                isWishlisted={isWishlisted(p)}
              />
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Standard Grids (3-col or 4-col)
  const gridClass = widgetType === 'grid_4' ? 'hps-products-grid' : 'hps-products-3col';

  return (
    <section className="hps-section">
      <div className="hps-section-inner">
        <div className="hps-section-head">
          <div>
            <span className="hps-section-eyebrow">{eyebrow}</span>
            <h2 className="hps-section-title">{title}</h2>
          </div>
          <button className="hps-link-btn" onClick={() => onNav('collections', { colFilter: 'all' })}>
            {cta} →
          </button>
        </div>
        <div className={gridClass}>
          {products.map((p, idx) => (
            <ProductCard
              key={p.id || idx}
              product={p}
              onOpen={() => onOpenProduct(p)}
              onToggleWishlist={onToggleWishlist}
              isWishlisted={isWishlisted(p)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── 3. CATEGORY SPOTLIGHT WIDGETS ───────────────────────────────────────────
function CategoriesSection({ section, onNav }) {
  const { widgetType = 'bento_3', config = {} } = section;
  const items = config.items || [];
  const men = items[0] || { title: 'MEN', heading: 'Built for Daily\nConfidence', image: '/assets/44312e50fe56c782.q.jpg', cta: 'Shop Men', url: '/shop?gender=men' };
  const women = items[1] || { title: 'WOMEN', heading: 'Designed For\nModern Living', image: '/assets/7f7ad2764f25606b.q.jpg', cta: 'Shop Women', url: '/shop?gender=women' };
  const kids = items[2] || { title: 'KIDS', heading: 'Comfort For\nEvery Adventure', image: '/assets/0ffbe14d4cba1d4a.q.jpg', cta: 'Shop Kids', url: '/shop?gender=kids' };

  const handleCatClick = (url) => {
    if (!url) return;
    if (url.includes('category=')) {
      const match = url.match(/category=([a-zA-Z0-9_-]+)/);
      if (match) {
        const cat = match[1].toLowerCase() === 'footwear' || match[1].toLowerCase() === 'shoes' ? 'c_footwear' : match[1];
        onNav('collections', { filterCategory: cat, colFilter: 'all' });
        return;
      }
    }
    if (url.includes('footwear') || url.includes('shoes')) {
      onNav('collections', { filterCategory: 'c_footwear', colFilter: 'all' });
      return;
    }
    if (url.includes('gender=men')) onNav('collections', { colFilter: 'men' });
    else if (url.includes('gender=women')) onNav('collections', { colFilter: 'women' });
    else if (url.includes('gender=kids')) onNav('collections', { colFilter: 'kids' });
    else onNav('collections', { colFilter: 'all' });
  };

  const title = config.title || 'Shop by Categories';
  const eyebrow = config.eyebrow || 'Collections';

  // Widget Layout 2: 3-Card Equal Grid
  if (widgetType === 'grid_3') {
    return (
      <section className="hps-section hps-categories">
        <div className="hps-section-inner">
          <div className="hps-section-head">
            <div>
              <span className="hps-section-eyebrow">{eyebrow}</span>
              <h2 className="hps-section-title">{title}</h2>
            </div>
          </div>
          <div className="hps-cat-equal-grid">
            {[men, women, kids].map((cat, idx) => (
              <div key={idx} className="hps-cat-equal-card" onClick={() => handleCatClick(cat.url)}>
                <div className="hps-cat-equal-img" style={{ backgroundImage: `url('${cat.image}')` }} />
                <div className="hps-cat-overlay" />
                <div className="hps-cat-content">
                  <span className="hps-bento-tag">{cat.title}</span>
                  <h3 className="hps-bento-heading">{cat.heading}</h3>
                  <button className="hps-bento-btn">{cat.cta}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Widget Layout 3: Split 2-Card Layout
  if (widgetType === 'split') {
    return (
      <section className="hps-section hps-categories">
        <div className="hps-section-inner">
          <div className="hps-section-head">
            <div>
              <span className="hps-section-eyebrow">{eyebrow}</span>
              <h2 className="hps-section-title">{title}</h2>
            </div>
          </div>
          <div className="hps-cat-split-grid">
            {[men, women].map((cat, idx) => (
              <div key={idx} className="hps-bento-card" style={{ minHeight: '380px' }} onClick={() => handleCatClick(cat.url)}>
                <div className="hps-bento-img" style={{ backgroundImage: `url('${cat.image}')` }} />
                <div className="hps-bento-overlay" />
                <div className="hps-bento-content">
                  <span className="hps-bento-tag">{cat.title}</span>
                  <h3 className="hps-bento-heading">{cat.heading}</h3>
                  <button className="hps-bento-btn">{cat.cta}</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Widget Layout 4 (Default): Bento 3-Card Grid (Reference match)
  return (
    <section className="hps-section hps-categories">
      <div className="hps-section-inner">
        <div className="hps-section-head">
          <div>
            <span className="hps-section-eyebrow">{eyebrow}</span>
            <h2 className="hps-section-title">{title}</h2>
          </div>
        </div>

        <div className="hps-bento-grid">
          {/* Left Column: Tall Men Card */}
          <div
            className="hps-bento-card hps-bento-men"
            onClick={() => handleCatClick(men.url)}
            role="button"
            tabIndex={0}
            onKeyDown={e => e.key === 'Enter' && handleCatClick(men.url)}
          >
            <div className="hps-bento-img" style={{ backgroundImage: `url('${men.image}')` }} />
            <div className="hps-bento-overlay" />
            <div className="hps-bento-content">
              <span className="hps-bento-tag">{men.title || 'MEN'}</span>
              <h3 className="hps-bento-heading">{men.heading || 'Built for Daily\nConfidence'}</h3>
              <button className="hps-bento-btn" onClick={(e) => { e.stopPropagation(); handleCatClick(men.url); }}>
                {men.cta || 'Shop Men'}
              </button>
            </div>
          </div>

          {/* Right Column: Stack of Women and Kids */}
          <div className="hps-bento-stack">
            {/* Top Right: Women */}
            <div
              className="hps-bento-card hps-bento-women"
              onClick={() => handleCatClick(women.url)}
              role="button"
              tabIndex={0}
              onKeyDown={e => e.key === 'Enter' && handleCatClick(women.url)}
            >
              <div className="hps-bento-img" style={{ backgroundImage: `url('${women.image}')` }} />
              <div className="hps-bento-overlay" />
              <div className="hps-bento-content">
                <span className="hps-bento-tag">{women.title || 'WOMEN'}</span>
                <h3 className="hps-bento-heading">{women.heading || 'Designed For\nModern Living'}</h3>
                <button className="hps-bento-btn" onClick={(e) => { e.stopPropagation(); handleCatClick(women.url); }}>
                  {women.cta || 'Shop Women'}
                </button>
              </div>
            </div>

            {/* Bottom Right: Kids */}
            <div
              className="hps-bento-card hps-bento-kids"
              onClick={() => handleCatClick(kids.url)}
              role="button"
              tabIndex={0}
              onKeyDown={e => e.key === 'Enter' && handleCatClick(kids.url)}
            >
              <div className="hps-bento-img" style={{ backgroundImage: `url('${kids.image}')` }} />
              <div className="hps-bento-overlay" />
              <div className="hps-bento-content">
                <span className="hps-bento-tag">{kids.title || 'KIDS'}</span>
                <h3 className="hps-bento-heading">{kids.heading || 'Comfort For\nEvery Adventure'}</h3>
                <button className="hps-bento-btn" onClick={(e) => { e.stopPropagation(); handleCatClick(kids.url); }}>
                  {kids.cta || 'Shop Kids'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── 4. VIDEO SECTION WIDGETS ────────────────────────────────────────────────
function VideoSection({ section, onNav }) {
  const { widgetType = 'video_bg', config = {} } = section;
  const videoRef = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(config.muted !== false);
  const [videoError, setVideoError] = useState(false);

  // ONLY play video if explicitly uploaded or configured in the Brand video narrative
  const hasUploadedVideo = !!(config.videoUrl && config.videoUrl.trim());
  const activeVideoUrl = hasUploadedVideo ? config.videoUrl.trim() : '';
  const activePoster = config.posterImage || '/assets/59a3737ee018272f.q.jpg';
  const videoSource = parseVideoSource(activeVideoUrl);
  const isEmbed = videoSource.type === 'youtube' || videoSource.type === 'vimeo';

  useEffect(() => {
    setVideoError(false);
    if (videoRef.current && hasUploadedVideo && !isEmbed) {
      try {
        videoRef.current.load();
      } catch (e) {}

      if (config.autoplay !== false) {
        videoRef.current.defaultMuted = true;
        videoRef.current.muted = true;
        const p = videoRef.current.play();
        if (p !== undefined) {
          p.then(() => setPlaying(true)).catch(() => {
            if (videoRef.current) {
              videoRef.current.muted = true;
              videoRef.current.play().catch(() => {});
            }
          });
        }
      }
    }
  }, [activeVideoUrl, hasUploadedVideo, isEmbed, config.autoplay]);

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (playing) {
      videoRef.current.pause();
      setPlaying(false);
    } else {
      videoRef.current.play().then(() => setPlaying(true)).catch(() => {});
    }
  };

  const toggleMute = () => {
    if (!videoRef.current) return;
    videoRef.current.muted = !muted;
    setMuted(!muted);
  };

  const handleCta = (url) => {
    if (!url) return;
    if (url.includes('/shop')) onNav('collections', { colFilter: 'all' });
    else if (url === '/contact') onNav('contact');
    else if (url.startsWith('http')) window.open(url, '_blank');
  };

  if (widgetType === 'video_split') {
    return (
      <section className="hps-section">
        <div className="hps-section-inner">
          <div className="hps-video-split-grid">
            <div className="hps-video-split-media">
              {hasUploadedVideo && !videoError ? (
                isEmbed ? (
                  <iframe
                    key={activeVideoUrl}
                    src={videoSource.embedUrl}
                    className="hps-video-el"
                    style={{ width: '100%', height: '100%', minHeight: '340px', border: 'none' }}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <video
                    ref={videoRef}
                    key={activeVideoUrl}
                    poster={activePoster}
                    autoPlay={config.autoplay !== false}
                    muted={muted}
                    loop={config.loop !== false}
                    playsInline
                    preload="auto"
                    controls
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onError={() => setVideoError(true)}
                    className="hps-video-el"
                  >
                    <source src={activeVideoUrl} />
                  </video>
                )
              ) : (
                <div
                  className="hps-video-placeholder"
                  style={{ backgroundImage: `url('${activePoster}')` }}
                />
              )}
            </div>
            <div className="hps-video-split-text">
              {config.eyebrow && <span className="hps-hero-eyebrow">{config.eyebrow}</span>}
              <h2 className="hps-section-title" style={{ fontSize: '32px', margin: '8px 0 16px' }}>{config.heading || 'Move with Hipshade'}</h2>
              <p className="hps-hero-desc" style={{ color: '#555', marginBottom: '24px' }}>{config.description || 'Step into style that moves with you. Engineered for comfort, designed for everyday elevation.'}</p>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <button className="hps-btn-primary" onClick={() => handleCta(config.ctaUrl)}>
                  {config.cta || 'Explore Collection'}
                </button>
                {hasUploadedVideo && !isEmbed && !videoError && (
                  <button className="hps-btn-outline" onClick={togglePlay}>
                    {playing ? 'Pause' : 'Play'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Full-width background video with overlay
  return (
    <section className="hps-video-section">
      <div className="hps-video-wrap">
        {hasUploadedVideo && !videoError ? (
          isEmbed ? (
            <iframe
              key={activeVideoUrl}
              src={videoSource.embedUrl}
              className="hps-video-el"
              style={{ width: '100%', height: '100%', border: 'none', pointerEvents: 'none', transform: 'scale(1.25)', transformOrigin: 'center center' }}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            />
          ) : (
            <video
              ref={videoRef}
              key={activeVideoUrl}
              poster={activePoster}
              autoPlay={config.autoplay !== false}
              muted={muted}
              loop={config.loop !== false}
              playsInline
              preload="auto"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setVideoError(true)}
              className="hps-video-el"
            >
              <source src={activeVideoUrl} />
            </video>
          )
        ) : (
          <div
            className="hps-video-placeholder"
            style={{ backgroundImage: `url('${activePoster}')` }}
          />
        )}
        <div className="hps-video-overlay" />
        <div className="hps-video-content">
          {config.eyebrow && <span className="hps-hero-eyebrow">{config.eyebrow}</span>}
          <h2 className="hps-video-heading">{config.heading || 'Move with Hipshade'}</h2>
          <p className="hps-hero-desc">{config.description || 'Step into style that moves with you. Engineered for comfort, designed for everyday elevation.'}</p>
          <div className="hps-hero-actions" style={{ marginTop: '24px', display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="hps-btn-primary" onClick={() => handleCta(config.ctaUrl)}>
              {config.cta || 'Explore Collection'}
            </button>
            {hasUploadedVideo && !isEmbed && !videoError && (
              <>
                <button className="hps-btn-outline" onClick={togglePlay} style={{ minWidth: '100px' }}>
                  {playing ? '⏸ Pause' : '▶ Play'}
                </button>
                <button className="hps-btn-outline" onClick={toggleMute} style={{ minWidth: '100px' }}>
                  {muted ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><UiIcon name="mute" size={14} /> Unmute</span>
                  ) : (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><UiIcon name="volume" size={14} /> Mute</span>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── 5. SERVICE BENEFITS WIDGETS ─────────────────────────────────────────────
function ServiceBenefits({ section }) {
  const { widgetType = 'benefits_row', config = {} } = section;
  const items = config.items || [];
  const icons = { truck: <IconTruck />, return: <IconReturn />, support: <IconSupport /> };

  if (widgetType === 'benefits_grid') {
    return (
      <section className="hps-section" style={{ background: '#f8f8f8' }}>
        <div className="hps-section-inner">
          <div className="hps-benefits-grid">
            {items.map((b) => (
              <div key={b.id} className="hps-benefit-card">
                <div className="hps-benefit-icon">{icons[b.icon] || <IconSupport />}</div>
                <h4 className="hps-benefit-title">{b.title}</h4>
                <p className="hps-benefit-desc">{b.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Row with dividers (Default)
  return (
    <section className="hps-benefits">
      <div className="hps-benefits-inner">
        {items.map((b) => (
          <div key={b.id} className="hps-benefit-item">
            <div className="hps-benefit-icon">{icons[b.icon] || <IconSupport />}</div>
            <div className="hps-benefit-text">
              <span className="hps-benefit-title">{b.title}</span>
              <span className="hps-benefit-desc">{b.desc}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── 6. EDITORIAL BLOCKS WIDGETS ─────────────────────────────────────────────
function EditorialBlocks({ section, onNav }) {
  const { widgetType = 'editorial_split', config = {} } = section;
  const items = config.items || [];

  const handleCta = (url) => {
    if (!url) return;
    if (url.includes('category=')) {
      const match = url.match(/category=([a-zA-Z0-9_-]+)/);
      if (match) {
        const cat = match[1].toLowerCase() === 'footwear' || match[1].toLowerCase() === 'shoes' ? 'c_footwear' : match[1];
        onNav('collections', { filterCategory: cat, colFilter: 'all' });
        return;
      }
    }
    if (url.includes('footwear') || url.includes('shoes')) {
      onNav('collections', { filterCategory: 'c_footwear', colFilter: 'all' });
      return;
    }
    if (url.includes('gender=men')) onNav('collections', { colFilter: 'men' });
    else if (url.includes('gender=women')) onNav('collections', { colFilter: 'women' });
    else if (url.includes('gender=kids')) onNav('collections', { colFilter: 'kids' });
    else onNav('collections', { colFilter: 'all' });
  };

  if (widgetType === 'editorial_cards') {
    return (
      <section className="hps-section">
        <div className="hps-section-inner">
          <div className="hps-editorial-cards-grid">
            {items.map((b) => (
              <div key={b.id} className="hps-editorial-card">
                <div className="hps-editorial-card-img" style={{ backgroundImage: `url('${b.image}')` }} />
                <div className="hps-editorial-card-body">
                  <span className="hps-hero-eyebrow" style={{ color: '#888' }}>{b.eyebrow}</span>
                  <h3>{b.heading}</h3>
                  <p>{b.description}</p>
                  <button className="hps-btn-primary" onClick={() => handleCta(b.primaryCtaUrl)}>
                    {b.primaryCta}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // Alternating Split (Default)
  return (
    <section className="hps-editorial">
      {items.map((b) => (
        <div key={b.id} className={`hps-editorial-block ${b.layout === 'image-right' ? 'image-right' : ''}`}>
          <div className="hps-editorial-img" style={{ backgroundImage: `url('${b.image}')` }} />
          <div className="hps-editorial-content" style={b.bgColor ? { background: b.bgColor } : undefined}>
            {b.eyebrow && <span className="hps-editorial-eyebrow">{b.eyebrow}</span>}
            <h2 className="hps-editorial-heading">{b.heading}</h2>
            {b.description && <p className="hps-editorial-desc">{b.description}</p>}
            <div className="hps-editorial-actions">
              {b.primaryCta && (
                <button className="hps-btn-primary" onClick={() => handleCta(b.primaryCtaUrl)}>
                  {b.primaryCta}
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}

// ─── 7. NEWSLETTER / COMMUNITY WIDGETS ───────────────────────────────────────
function CommunityNewsletterSection({ section, onNav }) {
  const { widgetType = 'community_gallery', config = {} } = section;
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email) return;
    setSubmitted(true);
  };

  // Newsletter Centered Widget
  if (widgetType === 'newsletter_centered') {
    return (
      <section className="hps-section hps-newsletter-centered-section">
        <div className="hps-section-inner" style={{ maxWidth: '680px', textAlign: 'center' }}>
          <span className="hps-hero-eyebrow" style={{ color: '#000' }}>Stay in the loop</span>
          <h2 className="hps-section-title" style={{ fontSize: '32px', margin: '8px 0 12px' }}>{config.heading || 'Join the Hipshade Club'}</h2>
          <p className="hps-hero-desc" style={{ color: '#666', margin: '0 auto 24px' }}>
            {config.description || 'Subscribe for early access to drops, private sales and exclusive footwear previews.'}
          </p>
          {submitted ? (
            <div className="hps-newsletter-success">✓ Thank you for subscribing! Check your inbox soon.</div>
          ) : (
            <form onSubmit={handleSubmit} className="hps-newsletter-form-inline">
              <input
                type="email"
                placeholder="Enter your email address..."
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <button type="submit" className="hps-btn-primary">{config.cta || 'Subscribe'}</button>
            </form>
          )}
        </div>
      </section>
    );
  }

  // Newsletter Banner Widget (Dark Full-Width Strip)
  if (widgetType === 'newsletter_banner') {
    return (
      <section className="hps-newsletter-dark-banner">
        <div className="hps-section-inner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '20px' }}>
          <div>
            <h3 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 6px', color: '#fff' }}>{config.heading || 'Get 10% Off Your First Order'}</h3>
            <p style={{ color: '#aaa', margin: 0, fontSize: '13px' }}>{config.description || 'Be the first to know about new arrivals and exclusive store drops.'}</p>
          </div>
          {submitted ? (
            <span style={{ color: '#22c55e', fontWeight: 600 }}>✓ Subscribed!</span>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '8px' }}>
              <input
                type="email"
                placeholder="Your email..."
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ padding: '10px 16px', borderRadius: '999px', border: '1px solid #444', background: '#222', color: '#fff', fontSize: '13px', outline: 'none' }}
                required
              />
              <button type="submit" className="hps-btn-primary" style={{ background: '#fff', color: '#000' }}>{config.cta || 'Join'}</button>
            </form>
          )}
        </div>
      </section>
    );
  }

  // Community Gallery Widget (Default)
  const images = config.images || [];
  return (
    <section className="hps-community">
      <div className="hps-community-header">
        <div className="hps-community-title-wrap">
          <h2 className="hps-community-heading">{config.heading || 'See our community'}</h2>
          <span className="hps-community-subheading">{config.subheading || 'in modern silhouettes'}</span>
        </div>
        {config.description && <p className="hps-community-desc">{config.description}</p>}
        {config.cta && (
          <a href={config.ctaUrl || 'https://instagram.com'} target="_blank" rel="noopener noreferrer" className="hps-community-btn">
            {config.cta}
          </a>
        )}
      </div>

      <div className="hps-community-gallery" aria-label="Community Gallery">
        {[0, 1, 2, 3].map((groupIndex) => (
          <div
            key={groupIndex}
            className="hps-community-track"
            aria-hidden={groupIndex > 0 ? "true" : undefined}
          >
            {images.map((imgItem, idx) => {
              const src = typeof imgItem === 'string' ? imgItem : (imgItem?.src || imgItem?.url || '');
              return (
                <div
                  key={`${groupIndex}-${imgItem?.id || idx}`}
                  className="hps-community-img"
                  style={{ backgroundImage: `url('${src}')` }}
                  onClick={() => onNav('collections', { colFilter: 'all' })}
                  role="button"
                  tabIndex={0}
                />
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── MAIN HOMEPAGE COMPONENT ──────────────────────────────────────────────────
export default function HipshadeHomepage({
  catalog = [],
  onOpenProduct = () => { },
  onNav = () => { },
  wishlist = [],
  onToggleWishlist = () => { },
  isWishlisted = () => false,
  initialCmsConfig = null
}) {
  const [cmsConfig, setCmsConfig] = useState(() => {
    if (initialCmsConfig && Array.isArray(initialCmsConfig.sections) && initialCmsConfig.sections.length > 0) {
      return initialCmsConfig;
    }
    if (typeof window !== 'undefined') {
      return loadHomepageConfig();
    }
    return DEFAULT_HOMEPAGE_CONFIG;
  });

  useEffect(() => {
    let mounted = true;
    const refresh = (e) => {
      const latest = (e && e.detail && e.detail.sections) ? e.detail : loadHomepageConfig();
      if (mounted) setCmsConfig(latest);
    };

    // Initial load from local storage
    refresh();

    // Fetch authoritative server CMS config
    fetchHomepageConfig().then(serverCfg => {
      if (mounted && serverCfg && Array.isArray(serverCfg.sections) && serverCfg.sections.length > 0) {
        setCmsConfig(serverCfg);
      }
    });

    // Listen to live CMS updates from Admin
    window.addEventListener('hps-homepage-updated', refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);

    return () => {
      mounted = false;
      window.removeEventListener('hps-homepage-updated', refresh);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const sections = cmsConfig.sections || DEFAULT_HOMEPAGE_CONFIG.sections;

  return (
    <div className="hps-homepage">
      {sections.map((section) => {
        if (!section.enabled) return null;

        switch (section.type) {
          case 'hero':
            return <HeroSection key={section.id} section={section} onNav={onNav} />;

          case 'bestsellers':
          case 'featured':
            return (
              <ProductsSection
                key={section.id}
                section={section}
                catalog={catalog}
                onOpenProduct={onOpenProduct}
                onNav={onNav}
                onToggleWishlist={onToggleWishlist}
                isWishlisted={isWishlisted}
              />
            );

          case 'categories':
            return <CategoriesSection key={section.id} section={section} onNav={onNav} />;

          case 'video':
            return <VideoSection key={section.id} section={section} onNav={onNav} />;

          case 'benefits':
            return <ServiceBenefits key={section.id} section={section} />;

          case 'editorial':
            return <EditorialBlocks key={section.id} section={section} onNav={onNav} />;

          case 'community':
            return <CommunityNewsletterSection key={section.id} section={section} onNav={onNav} />;

          default:
            return null;
        }
      })}
    </div>
  );
}
