import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Tag,
} from "lucide-react";

import type { PromoBanner, PromoBannerLayoutStyle } from "../../types/Settings";
import "./PromoBannerCarousel.css";

interface PromoBannerCarouselProps {
  banners: PromoBanner[];
  enabled?: boolean;
  autoSlide?: boolean;
  intervalSeconds?: number;
  defaultLayoutStyle?: PromoBannerLayoutStyle;
  compactMode?: boolean;
}

function isExternalUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export default function PromoBannerCarousel({
  banners,
  enabled = true,
  autoSlide = true,
  intervalSeconds = 5,
  defaultLayoutStyle = "editorial-split",
  compactMode = false,
}: PromoBannerCarouselProps) {
  const activeBanners = useMemo(
    () =>
      [...banners]
        .filter((banner) => banner.active && banner.title.trim().length > 0)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [banners],
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const count = activeBanners.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;

  useEffect(() => {
    if (!enabled || !autoSlide || paused || count <= 1) {
      return undefined;
    }

    const delayMs = Math.max(2000, Math.min(30000, (intervalSeconds || 5) * 1000));
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, delayMs);

    return () => window.clearInterval(timer);
  }, [enabled, autoSlide, paused, count, intervalSeconds]);

  if (!enabled || count === 0) {
    return null;
  }

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + count) % count);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % count);
  }

  function handleTouchStart(x: number) {
    touchStartX.current = x;
    setPaused(true);
  }

  function handleTouchEnd(x: number) {
    if (touchStartX.current !== null) {
      const delta = x - touchStartX.current;
      if (Math.abs(delta) > 42) {
        if (delta < 0) goNext();
        else goPrev();
      }
    }
    touchStartX.current = null;
    setPaused(false);
  }

  return (
    <section
      className={`promo-carousel-section ${compactMode ? "is-compact-wrapper" : ""}`}
      aria-label="Promotional Offers"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => handleTouchStart(e.touches[0].clientX)}
      onTouchEnd={(e) => handleTouchEnd(e.changedTouches[0].clientX)}
    >
      <div className="promo-carousel-viewport">
        <div
          className="promo-carousel-track"
          style={{ transform: `translate3d(-${safeIndex * 100}%, 0, 0)` }}
        >
          {activeBanners.map((banner) => {
            const theme = banner.theme ?? "espresso";
            const layoutStyle = compactMode
              ? "compact-strip"
              : (banner.layoutStyle ?? defaultLayoutStyle);
            const hasImage = Boolean(banner.imageUrl?.trim());
            const ctaHref = banner.ctaLink?.trim() || "/menu";
            const ctaLabel = banner.ctaLabel?.trim() || "Explore Now";

            return (
              <div key={banner.id} className="promo-carousel-slide">
                <article
                  className={`promo-banner-card theme-${theme} style-${layoutStyle} ${
                    hasImage ? "has-image" : "no-image"
                  }`}
                >
                  {hasImage && layoutStyle === "full-bleed" && (
                    <div className="promo-banner-bleed-bg">
                      <img src={banner.imageUrl} alt={banner.title} />
                      <span className="promo-banner-bleed-scrim" />
                    </div>
                  )}

                  <div className="promo-banner-copy">
                    <div className="promo-banner-top-pills">
                      {banner.badge && (
                        <span className="promo-banner-badge">
                          <Sparkles size={12} />
                          {banner.badge}
                        </span>
                      )}

                      {banner.promoCode && (
                        <span className="promo-banner-code">
                          <Tag size={11} />
                          CODE: {banner.promoCode}
                        </span>
                      )}
                    </div>

                    <h2 className="promo-banner-title">{banner.title}</h2>

                    {banner.subtitle && layoutStyle !== "compact-strip" && (
                      <p className="promo-banner-subtitle">{banner.subtitle}</p>
                    )}

                    {banner.subtitle && layoutStyle === "compact-strip" && (
                      <p className="promo-banner-subtitle is-compact">
                        {banner.subtitle}
                      </p>
                    )}

                    <div className="promo-banner-actions">
                      {isExternalUrl(ctaHref) ? (
                        <a
                          href={ctaHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="promo-banner-cta"
                        >
                          {ctaLabel}
                          <ArrowRight size={15} />
                        </a>
                      ) : (
                        <Link to={ctaHref} className="promo-banner-cta">
                          {ctaLabel}
                          <ArrowRight size={15} />
                        </Link>
                      )}
                    </div>
                  </div>

                  {hasImage && layoutStyle === "editorial-split" && (
                    <div className="promo-banner-media">
                      <img src={banner.imageUrl} alt={banner.title} />
                    </div>
                  )}
                </article>
              </div>
            );
          })}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              className="promo-carousel-arrow prev"
              onClick={goPrev}
              aria-label="Previous promotional banner"
            >
              <ChevronLeft size={18} />
            </button>

            <button
              type="button"
              className="promo-carousel-arrow next"
              onClick={goNext}
              aria-label="Next promotional banner"
            >
              <ChevronRight size={18} />
            </button>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="promo-carousel-dots" role="tablist" aria-label="Banner slides">
          {activeBanners.map((banner, index) => (
            <button
              key={`dot-${banner.id}`}
              type="button"
              role="tab"
              aria-selected={index === safeIndex}
              aria-label={`Slide ${index + 1}: ${banner.title}`}
              className={`promo-carousel-dot ${index === safeIndex ? "is-active" : ""}`}
              onClick={() => setActiveIndex(index)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
