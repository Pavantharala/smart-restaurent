import { useMemo, useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import {
  Eye,
  EyeOff,
  FolderPlus,
  ImagePlus,
  LayoutDashboard,
  Plus,
  Trash2,
} from "lucide-react";

import { useSettings } from "../../context/SettingsContext";
import {
  DEFAULT_GALLERY_CONFIG,
  type GalleryCardItem,
  type GalleryCategory,
  type GalleryConfig,
} from "../../types/Gallery";

import "./AdminGalleryPage.css";

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1000;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Image processing unsupported in this browser."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      };
      img.onerror = () => reject(new Error("Could not read selected image."));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Could not load file."));
    reader.readAsDataURL(file);
  });
}

function slugifyId(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export default function AdminGalleryPage() {
  const { settings, updateSettings } = useSettings();

  const galleryConfig: GalleryConfig = useMemo(() => {
    const base = settings.galleryConfig;
    if (!base) return DEFAULT_GALLERY_CONFIG;
    return {
      categories:
        base.categories && base.categories.length > 0
          ? base.categories
          : DEFAULT_GALLERY_CONFIG.categories,
      items: Array.isArray(base.items) ? base.items : [],
    };
  }, [settings.galleryConfig]);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // New Category Form
  const [newCatName, setNewCatName] = useState("");

  // New Photo Upload Form
  const [newItemCatId, setNewItemCatId] = useState(
    galleryConfig.categories[0]?.id || "ambience",
  );
  const [newItemTitle, setNewItemTitle] = useState("");
  const [newItemImage, setNewItemImage] = useState("");

  async function saveConfig(next: GalleryConfig, feedback: string) {
    setSaving(true);
    setErrorMsg("");
    setNotice("");
    const ok = await updateSettings({ galleryConfig: next });
    setSaving(false);
    if (ok) {
      setNotice(feedback);
    } else {
      setErrorMsg("Could not save gallery changes. Please try again.");
    }
  }

  async function handleAddCategory() {
    const cleaned = newCatName.trim().slice(0, 40);
    if (!cleaned) {
      setErrorMsg("Enter a gallery category name first.");
      return;
    }
    const id = slugifyId(cleaned) || `cat-${Date.now()}`;
    if (
      galleryConfig.categories.some(
        (c) => c.id === id || c.name.toLowerCase() === cleaned.toLowerCase(),
      )
    ) {
      setErrorMsg(`Category "${cleaned}" already exists.`);
      return;
    }

    const nextCategory: GalleryCategory = {
      id,
      name: cleaned,
      isVisible: true,
    };

    const next: GalleryConfig = {
      ...galleryConfig,
      categories: [...galleryConfig.categories, nextCategory],
    };
    setNewCatName("");
    setNewItemCatId(id);
    await saveConfig(next, `Created gallery category "${cleaned}".`);
  }

  async function handleToggleCategory(catId: string) {
    const next: GalleryConfig = {
      ...galleryConfig,
      categories: galleryConfig.categories.map((cat) =>
        cat.id === catId ? { ...cat, isVisible: !cat.isVisible } : cat,
      ),
    };
    await saveConfig(next, "Updated category visibility.");
  }

  async function handleDeleteCategory(cat: GalleryCategory) {
    if (galleryConfig.categories.length <= 1) {
      setErrorMsg("Keep at least one gallery category.");
      return;
    }
    const fallbackCatId =
      galleryConfig.categories.find((c) => c.id !== cat.id)?.id || "ambience";
    const next: GalleryConfig = {
      ...galleryConfig,
      categories: galleryConfig.categories.filter((c) => c.id !== cat.id),
      items: galleryConfig.items.map((item) =>
        item.categoryId === cat.id
          ? { ...item, categoryId: fallbackCatId }
          : item,
      ),
    };
    await saveConfig(
      next,
      `Deleted category "${cat.name}" (photos moved to remaining category).`,
    );
  }

  async function handleUploadImage(event: ChangeEvent<HTMLInputElement>) {
    const files = event.currentTarget.files;
    if (!files || files.length === 0) return;

    setSaving(true);
    setErrorMsg("");
    setNotice("");
    try {
      const catObj =
        galleryConfig.categories.find((c) => c.id === newItemCatId) ??
        galleryConfig.categories[0];
      const uploadedItems: GalleryCardItem[] = [];

      for (let i = 0; i < files.length; i += 1) {
        const compressed = await compressImageToDataUrl(files[i]);
        uploadedItems.push({
          id: `img-${Date.now()}-${i}`,
          categoryId: catObj?.id || "ambience",
          title: newItemTitle.trim() || undefined,
          image: compressed,
          isVisible: true,
        });
      }

      event.currentTarget.value = "";
      const next: GalleryConfig = {
        ...galleryConfig,
        items: [...uploadedItems, ...galleryConfig.items],
      };
      setNewItemTitle("");
      setNewItemImage("");
      await saveConfig(
        next,
        `Uploaded ${uploadedItems.length} photo${uploadedItems.length > 1 ? "s" : ""} to Customer Gallery.`,
      );
    } catch (err) {
      setSaving(false);
      setErrorMsg(
        err instanceof Error ? err.message : "Could not process image file.",
      );
    }
  }

  async function handleAddImageByUrl() {
    const image = newItemImage.trim();
    if (!image) {
      setErrorMsg("Upload a photo or enter an image URL.");
      return;
    }

    const catObj =
      galleryConfig.categories.find((c) => c.id === newItemCatId) ??
      galleryConfig.categories[0];

    const newItem: GalleryCardItem = {
      id: `img-${Date.now()}`,
      categoryId: catObj?.id || "ambience",
      title: newItemTitle.trim() || undefined,
      image,
      isVisible: true,
    };

    const next: GalleryConfig = {
      ...galleryConfig,
      items: [newItem, ...galleryConfig.items],
    };
    setNewItemTitle("");
    setNewItemImage("");
    await saveConfig(next, "Added image to Customer Gallery.");
  }

  async function handleToggleItemVisibility(itemId: string) {
    const next: GalleryConfig = {
      ...galleryConfig,
      items: galleryConfig.items.map((it) =>
        it.id === itemId ? { ...it, isVisible: !it.isVisible } : it,
      ),
    };
    await saveConfig(next, "Updated photo visibility.");
  }

  async function handleDeleteItem(itemId: string) {
    const next: GalleryConfig = {
      ...galleryConfig,
      items: galleryConfig.items.filter((it) => it.id !== itemId),
    };
    await saveConfig(next, "Deleted photo from Gallery.");
  }

  return (
    <div className="agal-page">
      <header className="agal-header">
        <div>
          <p className="agal-eyebrow">ADMIN PHOTO GALLERY</p>
          <h1>Photo Gallery &amp; Categories</h1>
          <p>
            Create categories and upload photos. Only your uploaded images and categories appear in Customer Gallery.
          </p>
        </div>

        <div className="agal-actions">
          <Link to="/gallery" target="_blank" rel="noreferrer" className="agal-btn-primary">
            <Eye size={15} />
            View Live Gallery
          </Link>
          <Link to="/admin" className="agal-btn">
            <LayoutDashboard size={15} />
            Dashboard
          </Link>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          style={{
            padding: "11px 15px",
            borderRadius: "12px",
            background: "#ecfdf5",
            border: "1px solid #86efac",
            color: "#065f46",
            fontWeight: 700,
            fontSize: "0.86rem",
          }}
        >
          ✓ {notice}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: "11px 15px",
            borderRadius: "12px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontWeight: 700,
            fontSize: "0.86rem",
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* GALLERY CATEGORIES */}
      <section className="agal-panel">
        <h2>Gallery Categories ({galleryConfig.categories.length})</h2>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <input
            type="text"
            className="agal-input"
            style={{ flex: "1 1 240px", maxWidth: "360px" }}
            placeholder="New Category (e.g. Interiors, Cakes, Events)"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleAddCategory();
              }
            }}
          />
          <button
            type="button"
            disabled={saving}
            className="agal-btn-primary"
            onClick={() => void handleAddCategory()}
          >
            <FolderPlus size={15} />
            Create Category
          </button>
        </div>

        <div className="agal-cats-grid">
          {galleryConfig.categories.map((cat) => (
            <div key={cat.id} className="agal-cat-card">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <strong>{cat.name}</strong>
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 800,
                    padding: "2px 8px",
                    borderRadius: "999px",
                    background: cat.isVisible ? "#dcfce7" : "#f1f5f9",
                    color: cat.isVisible ? "#166534" : "#64748b",
                  }}
                >
                  {cat.isVisible ? "Visible" : "Hidden"}
                </span>
              </div>
              <div style={{ display: "flex", gap: "8px", marginTop: "auto" }}>
                <button
                  type="button"
                  className="agal-btn"
                  style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                  onClick={() => void handleToggleCategory(cat.id)}
                >
                  {cat.isVisible ? "Hide" : "Show"}
                </button>
                <button
                  type="button"
                  className="agal-btn-danger"
                  style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                  onClick={() => void handleDeleteCategory(cat)}
                >
                  <Trash2 size={13} />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* UPLOAD IMAGES */}
      <section className="agal-panel">
        <h2>Upload Gallery Images ({galleryConfig.items.length})</h2>
        <div className="agal-form-grid">
          <select
            className="agal-select"
            value={newItemCatId}
            onChange={(e) => setNewItemCatId(e.target.value)}
          >
            {galleryConfig.categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                Category: {cat.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="agal-input"
            placeholder="Short photo caption (optional)"
            value={newItemTitle}
            onChange={(e) => setNewItemTitle(e.target.value)}
          />
          <input
            type="text"
            className="agal-input"
            placeholder="Or paste Image URL"
            value={newItemImage}
            onChange={(e) => setNewItemImage(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <label className="agal-btn-primary" style={{ cursor: "pointer" }}>
            <ImagePlus size={15} />
            Upload Photo(s) from Device
            <input
              type="file"
              accept="image/*"
              multiple
              style={{ display: "none" }}
              onChange={(e) => void handleUploadImage(e)}
            />
          </label>
          {newItemImage.trim() && (
            <button
              type="button"
              disabled={saving}
              className="agal-btn"
              onClick={() => void handleAddImageByUrl()}
            >
              <Plus size={15} />
              Add from Image URL
            </button>
          )}
        </div>

        {galleryConfig.items.length === 0 ? (
          <p style={{ margin: 0, color: "#64748b", fontSize: "0.88rem" }}>
            No photos uploaded yet. Choose a category above and click &ldquo;Upload Photo(s) from Device&rdquo;.
          </p>
        ) : (
          <div className="agal-items-grid">
            {galleryConfig.items.map((item) => {
              const cat = galleryConfig.categories.find(
                (c) => c.id === item.categoryId,
              );
              return (
                <article
                  key={item.id}
                  className={`agal-item-card ${item.isVisible ? "" : "is-hidden"}`}
                >
                  <img
                    src={item.image}
                    alt={item.title || cat?.name || "Gallery photo"}
                  />
                  <div className="agal-item-body">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "8px",
                        fontSize: "0.75rem",
                        fontWeight: 700,
                        color: "#6b1028",
                      }}
                    >
                      <span>{cat?.name || "Gallery"}</span>
                      <span>{item.isVisible ? "Visible" : "Hidden"}</span>
                    </div>
                    {item.title && (
                      <strong style={{ fontSize: "0.9rem", color: "#0f172a" }}>
                        {item.title}
                      </strong>
                    )}
                    <div style={{ display: "flex", gap: "8px", marginTop: "auto" }}>
                      <button
                        type="button"
                        className="agal-btn"
                        style={{ flex: 1, justifyContent: "center", padding: "6px" }}
                        onClick={() => void handleToggleItemVisibility(item.id)}
                      >
                        {item.isVisible ? <EyeOff size={14} /> : <Eye size={14} />}
                        {item.isVisible ? "Hide" : "Show"}
                      </button>
                      <button
                        type="button"
                        className="agal-btn-danger"
                        style={{ padding: "6px 10px" }}
                        onClick={() => void handleDeleteItem(item.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
