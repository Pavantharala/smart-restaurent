import { useMemo, useState } from "react";
import { X } from "lucide-react";

import { useSettings } from "../../context/SettingsContext";
import { DEFAULT_GALLERY_CONFIG } from "../../types/Gallery";

import "./GalleryPage.css";

export default function GalleryPage() {
  const { settings } = useSettings();
  const restaurantName = settings.restaurantName?.trim() || "Aroma Bakery";

  const galleryConfig = settings.galleryConfig ?? DEFAULT_GALLERY_CONFIG;
  const visibleCategories = useMemo(
    () => galleryConfig.categories.filter((c) => c.isVisible !== false),
    [galleryConfig.categories],
  );
  const visibleCategoryIds = useMemo(
    () => new Set(visibleCategories.map((c) => c.id)),
    [visibleCategories],
  );

  const [activeCategoryId, setActiveCategoryId] = useState<string>("all");
  const [lightboxImage, setLightboxImage] = useState<{
    image: string;
    title?: string;
  } | null>(null);

  const visibleGalleryItems = useMemo(() => {
    return galleryConfig.items.filter((item) => {
      if (item.isVisible === false) return false;
      if (!visibleCategoryIds.has(item.categoryId)) return false;
      if (activeCategoryId !== "all" && item.categoryId !== activeCategoryId) {
        return false;
      }
      return true;
    });
  }, [galleryConfig.items, visibleCategoryIds, activeCategoryId]);

  return (
    <main className="gallery-page">
      <section className="gallery-section-head">
        <div>
          <span
            style={{
              display: "block",
              fontSize: "0.75rem",
              fontWeight: 800,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#6b1028",
              marginBottom: "4px",
            }}
          >
            {restaurantName.toUpperCase()}
          </span>
          <h1>Photo Gallery</h1>
        </div>
      </section>

      {visibleCategories.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button
            type="button"
            onClick={() => setActiveCategoryId("all")}
            style={{
              padding: "8px 16px",
              borderRadius: "999px",
              border:
                activeCategoryId === "all"
                  ? "1px solid #6b1028"
                  : "1px solid #d6d3d1",
              background: activeCategoryId === "all" ? "#6b1028" : "#ffffff",
              color: activeCategoryId === "all" ? "#ffffff" : "#292524",
              fontSize: "0.85rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            All Photos
          </button>
          {visibleCategories.map((cat) => {
            const isSelected = activeCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategoryId(cat.id)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "999px",
                  border: isSelected
                    ? "1px solid #6b1028"
                    : "1px solid #d6d3d1",
                  background: isSelected ? "#6b1028" : "#ffffff",
                  color: isSelected ? "#ffffff" : "#292524",
                  fontSize: "0.85rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      )}

      {visibleGalleryItems.length === 0 ? (
        <div
          style={{
            padding: "48px 20px",
            borderRadius: "16px",
            border: "1px dashed #d6d3d1",
            background: "#fafaf9",
            textAlign: "center",
            color: "#78716c",
            fontSize: "0.95rem",
          }}
        >
          No photos uploaded in this category yet.
        </div>
      ) : (
        <div className="gallery-grid">
          {visibleGalleryItems.map((card) => {
            const cat = visibleCategories.find((c) => c.id === card.categoryId);
            return (
              <article
                key={card.id}
                className="gallery-card"
                style={{ cursor: "pointer" }}
                onClick={() =>
                  setLightboxImage({
                    image: card.image,
                    title: card.title || cat?.name,
                  })
                }
              >
                <div className="gallery-card-media" style={{ height: "240px" }}>
                  <img
                    src={card.image}
                    alt={card.title || cat?.name || restaurantName}
                    loading="lazy"
                  />
                  {cat && <span className="gallery-card-tag">{cat.name}</span>}
                </div>
                {card.title && (
                  <div className="gallery-card-body" style={{ padding: "12px 14px" }}>
                    <h3 style={{ margin: 0, fontSize: "0.96rem" }}>{card.title}</h3>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxImage(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.86)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
            zIndex: 90,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "relative",
              maxWidth: "920px",
              width: "100%",
              background: "#ffffff",
              borderRadius: "16px",
              overflow: "hidden",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
            }}
          >
            <button
              type="button"
              aria-label="Close preview"
              onClick={() => setLightboxImage(null)}
              style={{
                position: "absolute",
                top: "12px",
                right: "12px",
                width: "36px",
                height: "36px",
                borderRadius: "999px",
                border: "none",
                background: "rgba(15, 23, 42, 0.78)",
                color: "#ffffff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
              }}
            >
              <X size={18} />
            </button>
            <img
              src={lightboxImage.image}
              alt={lightboxImage.title || "Gallery photo preview"}
              style={{
                display: "block",
                width: "100%",
                maxHeight: "78vh",
                objectFit: "contain",
                background: "#0f172a",
              }}
            />
            {lightboxImage.title && (
              <div
                style={{
                  padding: "12px 18px",
                  fontWeight: 700,
                  color: "#0f172a",
                  fontSize: "0.95rem",
                }}
              >
                {lightboxImage.title}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
