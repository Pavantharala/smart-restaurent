import { useState, type ChangeEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";

import PromoBannerCarousel from "../customer/PromoBannerCarousel";
import type {
  CafeSettings,
  PromoBanner,
  PromoBannerLayoutStyle,
  PromoBannerTheme,
  PromoBannerTransitionStyle,
} from "../../types/Settings";

interface AdminPromoBannersCardProps {
  settings: CafeSettings;
  onSavePromoSettings: (updates: Partial<CafeSettings>) => Promise<boolean>;
}

function compressBannerImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 960;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Image compression unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = () => reject(new Error("Invalid image file."));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Unable to read image file."));
    reader.readAsDataURL(file);
  });
}

const THEME_OPTIONS: { id: PromoBannerTheme; label: string }[] = [
  { id: "espresso", label: "Espresso Dark" },
  { id: "terracotta", label: "Terracotta Warm" },
  { id: "amber", label: "Cream & Saffron" },
  { id: "emerald", label: "Fresh Herbal Green" },
  { id: "plum", label: "Evening Plum" },
];

const STYLE_OPTIONS: { id: PromoBannerLayoutStyle; label: string; desc: string }[] = [
  {
    id: "editorial-split",
    label: "Editorial Split",
    desc: "Text on left + framed visual on right",
  },
  {
    id: "full-bleed",
    label: "Full-Bleed Hero",
    desc: "Full background photo with dark gradient scrim",
  },
  {
    id: "compact-strip",
    label: "Compact Strip",
    desc: "Slim operational announcement / offer bar",
  },
];

const CTA_PRESETS = [
  { label: "Explore Menu", value: "/menu" },
  { label: "Reserve a Table", value: "/reserve" },
  { label: "Lucky Draw", value: "/lucky-draw" },
  { label: "Gallery", value: "/gallery" },
  { label: "Waiting Lounge", value: "/waiting-lounge" },
  { label: "Cafe Games", value: "/games" },
];

export default function AdminPromoBannersCard({
  settings,
  onSavePromoSettings,
}: AdminPromoBannersCardProps) {
  const banners = settings.promoBanners ?? [];
  const enabled = settings.promoBannersEnabled ?? true;
  const autoSlide = settings.promoBannerAutoSlide ?? true;
  const intervalSeconds = settings.promoBannerIntervalSeconds ?? 5;
  const defaultStyle = settings.promoBannerDefaultStyle ?? "editorial-split";
  const transitionStyle: PromoBannerTransitionStyle =
    settings.promoBannerTransition ?? "slide";

  const [editingId, setEditingId] = useState<string | null>(null);
  const [badge, setBadge] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [ctaLabel, setCtaLabel] = useState("Explore Menu");
  const [ctaLink, setCtaLink] = useState("/menu");
  const [imageUrl, setImageUrl] = useState("");
  const [theme, setTheme] = useState<PromoBannerTheme>("espresso");
  const [textColor, setTextColor] = useState("");
  const [layoutStyle, setLayoutStyle] =
    useState<PromoBannerLayoutStyle>("editorial-split");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  function resetForm() {
    setEditingId(null);
    setBadge("");
    setTitle("");
    setSubtitle("");
    setPromoCode("");
    setCtaLabel("Explore Menu");
    setCtaLink("/menu");
    setImageUrl("");
    setTheme("espresso");
    setTextColor("");
    setLayoutStyle(defaultStyle);
    setActive(true);
  }

  function startEdit(banner: PromoBanner) {
    setEditingId(banner.id);
    setBadge(banner.badge ?? "");
    setTitle(banner.title);
    setSubtitle(banner.subtitle ?? "");
    setPromoCode(banner.promoCode ?? "");
    setCtaLabel(banner.ctaLabel ?? "Explore Now");
    setCtaLink(banner.ctaLink ?? "/menu");
    setImageUrl(banner.imageUrl ?? "");
    setTheme(banner.theme ?? "espresso");
    setTextColor(banner.textColor ?? "");
    setLayoutStyle(banner.layoutStyle ?? defaultStyle);
    setActive(banner.active);
    setErrorMsg("");
    setStatusMsg("");
  }

  async function persistBanners(nextList: PromoBanner[], message: string): Promise<boolean> {
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const normalizedOrder = nextList.map((item, idx) => ({
        ...item,
        sortOrder: idx,
      }));
      const ok = await onSavePromoSettings({ promoBanners: normalizedOrder });
      if (ok) {
        setStatusMsg(message);
        return true;
      }
      setErrorMsg(
        "Could not save promotional banners right now. Ensure you are signed in as Admin and the image size is compact.",
      );
      return false;
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not save promotional banners right now.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setErrorMsg("");
    try {
      const dataUrl = await compressBannerImage(file);
      setImageUrl(dataUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load selected image.",
      );
    }
  }

  async function handleSubmitBanner() {
    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setErrorMsg("Banner headline is required.");
      return;
    }

    const cleanedBadge = badge.trim();
    const cleanedSubtitle = subtitle.trim();
    const cleanedPromoCode = promoCode.trim().toUpperCase();
    const cleanedCtaLabel = ctaLabel.trim();
    const cleanedCtaLink = ctaLink.trim() || "/menu";
    const cleanedImage = imageUrl.trim();
    const cleanedTextColor = /^#[0-9a-fA-F]{6}$/.test(textColor.trim())
      ? textColor.trim().toLowerCase()
      : "";

    const nextBanner: PromoBanner = {
      id:
        editingId ??
        `promo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      ...(cleanedBadge ? { badge: cleanedBadge } : {}),
      title: cleanedTitle,
      ...(cleanedSubtitle ? { subtitle: cleanedSubtitle } : {}),
      ...(cleanedPromoCode ? { promoCode: cleanedPromoCode } : {}),
      ...(cleanedCtaLabel ? { ctaLabel: cleanedCtaLabel } : {}),
      ctaLink: cleanedCtaLink,
      ...(cleanedImage ? { imageUrl: cleanedImage } : {}),
      theme,
      ...(cleanedTextColor ? { textColor: cleanedTextColor } : {}),
      layoutStyle,
      active,
      sortOrder: editingId
        ? banners.findIndex((b) => b.id === editingId)
        : banners.length,
    };

    const nextList = editingId
      ? banners.map((b) => (b.id === editingId ? nextBanner : b))
      : [...banners, nextBanner];

    const saved = await persistBanners(
      nextList,
      editingId
        ? "Promotional banner updated!"
        : "New promotional banner published!",
    );
    if (saved) {
      resetForm();
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= banners.length) return;
    const copy = [...banners];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    await persistBanners(copy, "Banner order updated.");
  }

  async function handleToggleBanner(id: string) {
    const nextList = banners.map((b) =>
      b.id === id ? { ...b, active: !b.active } : b,
    );
    await persistBanners(nextList, "Banner visibility updated.");
  }

  async function handleDeleteBanner(id: string) {
    const nextList = banners.filter((b) => b.id !== id);
    if (editingId === id) {
      resetForm();
    }
    await persistBanners(nextList, "Promotional banner removed.");
  }

  return (
    <section className="admin-settings-card">
      <div className="admin-settings-card-header">
        <h2>Promotional Banners &amp; Sliding Carousel</h2>
        <p>
          Configure sliding promotional banners shown on the Customer Home and Menu pages.
          Choose operational layout styles, themes, slide timing, promo codes, and call-to-action links.
        </p>
      </div>

      {/* Global Operational Controls */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "12px",
          padding: "14px",
          borderRadius: "14px",
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          marginBottom: "16px",
        }}
      >
        <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) =>
              void onSavePromoSettings({ promoBannersEnabled: e.target.checked })
            }
          />
          Show Promotional Carousel to Customers
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={autoSlide}
            onChange={(e) =>
              void onSavePromoSettings({ promoBannerAutoSlide: e.target.checked })
            }
          />
          Auto-Slide Banners
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
          Slide Interval (Seconds)
          <select
            value={intervalSeconds}
            onChange={(e) =>
              void onSavePromoSettings({
                promoBannerIntervalSeconds: Number(e.target.value),
              })
            }
            style={{
              padding: "7px 10px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              background: "#fff",
            }}
          >
            <option value={3}>Every 3 seconds (Fast)</option>
            <option value={5}>Every 5 seconds (Balanced)</option>
            <option value={8}>Every 8 seconds (Relaxed)</option>
            <option value={12}>Every 12 seconds (Showcase)</option>
          </select>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
          Default Operational Style
          <select
            value={defaultStyle}
            onChange={(e) =>
              void onSavePromoSettings({
                promoBannerDefaultStyle: e.target.value as PromoBannerLayoutStyle,
              })
            }
            style={{
              padding: "7px 10px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              background: "#fff",
            }}
          >
            {STYLE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
          Transition Effect
          <select
            value={transitionStyle}
            onChange={(e) =>
              void onSavePromoSettings({
                promoBannerTransition: e.target.value as PromoBannerTransitionStyle,
              })
            }
            style={{
              padding: "7px 10px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              background: "#fff",
            }}
          >
            <option value="slide">Smooth Horizontal Slide</option>
            <option value="fade">Soft Crossfade</option>
            <option value="zoom">Zoom Reveal</option>
          </select>
        </label>
      </div>

      {/* Live Customer Preview */}
      {banners.some((b) => b.active) && (
        <div style={{ marginBottom: "18px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              fontWeight: 700,
              color: "#64748b",
              marginBottom: "8px",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            <Sparkles size={14} />
            Live Customer Preview
          </div>
          <PromoBannerCarousel
            banners={banners}
            enabled={enabled}
            autoSlide={autoSlide}
            intervalSeconds={intervalSeconds}
            defaultLayoutStyle={defaultStyle}
            transitionStyle={transitionStyle}
          />
        </div>
      )}

      {/* Existing Banners List */}
      <div style={{ display: "grid", gap: "10px", marginBottom: "18px" }}>
        {banners.length === 0 ? (
          <div
            style={{
              padding: "16px",
              borderRadius: "12px",
              border: "1px dashed #cbd5e1",
              color: "#64748b",
              fontSize: "13px",
            }}
          >
            No promotional banners configured yet. Use the form below to create your first banner.
          </div>
        ) : (
          banners.map((banner, idx) => (
            <div
              key={banner.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1px solid #e2e8f0",
                background: banner.active ? "#ffffff" : "#f8fafc",
                opacity: banner.active ? 1 : 0.72,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: "1 1 260px" }}>
                {banner.imageUrl && (
                  <img
                    src={banner.imageUrl}
                    alt={banner.title}
                    style={{
                      width: "56px",
                      height: "42px",
                      borderRadius: "8px",
                      objectFit: "cover",
                      border: "1px solid #e2e8f0",
                    }}
                  />
                )}
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "14px", color: "#0f172a" }}>
                      {banner.title}
                    </strong>
                    {banner.badge && (
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: 700,
                          padding: "2px 7px",
                          borderRadius: "999px",
                          background: "#fef3c7",
                          color: "#92400e",
                        }}
                      >
                        {banner.badge}
                      </span>
                    )}
                    <span
                      style={{
                        fontSize: "10px",
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: "999px",
                        background: "#e2e8f0",
                        color: "#334155",
                      }}
                    >
                      {banner.layoutStyle ?? defaultStyle} · {banner.theme ?? "espresso"}
                    </span>
                  </div>
                  {banner.subtitle && (
                    <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                      {banner.subtitle}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <button
                  type="button"
                  disabled={idx === 0 || saving}
                  onClick={() => void handleMove(idx, -1)}
                  title="Move Up"
                  className="admin-settings-button admin-settings-button-secondary"
                  style={{ padding: "6px 8px" }}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  disabled={idx === banners.length - 1 || saving}
                  onClick={() => void handleMove(idx, 1)}
                  title="Move Down"
                  className="admin-settings-button admin-settings-button-secondary"
                  style={{ padding: "6px 8px" }}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleToggleBanner(banner.id)}
                  title={banner.active ? "Pause Banner" : "Activate Banner"}
                  className="admin-settings-button admin-settings-button-secondary"
                  style={{ padding: "6px 10px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  {banner.active ? <Eye size={14} /> : <EyeOff size={14} />}
                  {banner.active ? "Active" : "Paused"}
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(banner)}
                  className="admin-settings-button admin-settings-button-secondary"
                  style={{ padding: "6px 10px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  <Edit3 size={14} />
                  Edit
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDeleteBanner(banner.id)}
                  title="Delete Banner"
                  className="admin-settings-button admin-settings-button-danger"
                  style={{ padding: "6px 8px" }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add / Edit Banner Form */}
      <div
        style={{
          padding: "16px",
          borderRadius: "14px",
          border: "1px solid #cbd5e1",
          background: "#ffffff",
          display: "grid",
          gap: "12px",
        }}
      >
        <strong style={{ fontSize: "14px", color: "#0f172a" }}>
          {editingId ? "Edit Promotional Banner" : "Add New Promotional Banner"}
        </strong>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "10px",
          }}
        >
          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Headline *</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Fresh Wood-Fired Pizzas & Weekend Combos"
            />
          </label>

          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Badge / Eyebrow Tag</span>
            <input
              type="text"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              placeholder="e.g., WEEKEND SPECIAL, NEW LAUNCH"
            />
          </label>

          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Promo / Highlight Code (Optional)</span>
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
              placeholder="e.g., AROMA20 or HAPPYHOUR"
            />
          </label>
        </div>

        <label className="admin-settings-field" style={{ margin: 0 }}>
          <span>Subtitle / Offer Description</span>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Describe what guests get or when the offer is active"
          />
        </label>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "10px",
          }}
        >
          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Operational Style</span>
            <select
              value={layoutStyle}
              onChange={(e) =>
                setLayoutStyle(e.target.value as PromoBannerLayoutStyle)
              }
            >
              {STYLE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} — {opt.desc}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Color Theme</span>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as PromoBannerTheme)}
            >
              {THEME_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="admin-settings-field" style={{ margin: 0 }}>
            <span>Text Color (Optional)</span>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", paddingTop: "4px" }}>
              {[
                { label: "Auto", value: "" },
                { label: "White", value: "#ffffff" },
                { label: "Cream", value: "#ffede6" },
                { label: "Gold", value: "#fd934c" },
                { label: "Espresso", value: "#231a15" },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setTextColor(preset.value)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "5px 9px",
                    borderRadius: "999px",
                    border:
                      textColor === preset.value
                        ? "2px solid #0f172a"
                        : "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#0f172a",
                    fontSize: "11px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {preset.value && (
                    <span
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "50%",
                        background: preset.value,
                        border: "1px solid #94a3b8",
                      }}
                    />
                  )}
                  {preset.label}
                </button>
              ))}
              <input
                type="color"
                aria-label="Custom banner text color"
                value={textColor || (theme === "amber" ? "#231a15" : "#ffffff")}
                onChange={(e) => setTextColor(e.target.value)}
                style={{
                  width: "34px",
                  height: "28px",
                  padding: "2px",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  cursor: "pointer",
                }}
              />
            </div>
          </div>

          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Button Label</span>
            <input
              type="text"
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              placeholder="e.g., Order Now"
            />
          </label>

          <label className="admin-settings-field" style={{ margin: 0 }}>
            <span>Destination Link</span>
            <select
              value={
                CTA_PRESETS.some((p) => p.value === ctaLink) ? ctaLink : "custom"
              }
              onChange={(e) => {
                if (e.target.value !== "custom") {
                  setCtaLink(e.target.value);
                }
              }}
            >
              {CTA_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label} ({p.value})
                </option>
              ))}
              <option value="custom">Custom URL / Route</option>
            </select>
            <input
              type="text"
              value={ctaLink}
              onChange={(e) => setCtaLink(e.target.value)}
              placeholder="/menu or https://..."
              style={{ marginTop: "4px" }}
            />
          </label>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: "10px", flexWrap: "wrap" }}>
          <label className="admin-settings-field" style={{ margin: 0, flex: "1 1 240px" }}>
            <span>Banner Image URL or Upload Photo</span>
            <input
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="Paste image URL or upload below..."
            />
          </label>

          <label
            className="admin-settings-button admin-settings-button-secondary"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              cursor: "pointer",
            }}
          >
            <ImagePlus size={15} />
            Upload Photo
            <input
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={handleImageUpload}
            />
          </label>

          {imageUrl && (
            <button
              type="button"
              className="admin-settings-button admin-settings-button-secondary"
              onClick={() => setImageUrl("")}
            >
              Clear Image
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="admin-settings-error" role="alert">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="admin-settings-success" role="status">
            {statusMsg}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
          {editingId && (
            <button
              type="button"
              className="admin-settings-button admin-settings-button-secondary"
              onClick={resetForm}
            >
              Cancel Edit
            </button>
          )}

          <button
            type="button"
            disabled={saving}
            className="admin-settings-button admin-settings-button-primary"
            onClick={() => void handleSubmitBanner()}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <Plus size={15} />
            {saving
              ? "Saving Banner..."
              : editingId
                ? "Update Banner"
                : "Add Promotional Banner"}
          </button>
        </div>
      </div>
    </section>
  );
}
