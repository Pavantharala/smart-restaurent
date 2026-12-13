export interface GalleryCategory {
  id: string;
  name: string;
  isVisible: boolean;
}

export interface GalleryCardItem {
  id: string;
  categoryId: string;
  title?: string;
  image: string;
  isVisible: boolean;
}

export interface GalleryConfig {
  categories: GalleryCategory[];
  items: GalleryCardItem[];
}

export const DEFAULT_GALLERY_CONFIG: GalleryConfig = {
  categories: [
    {
      id: "ambience",
      name: "Ambience",
      isVisible: true,
    },
    {
      id: "bakery",
      name: "Bakery & Food",
      isVisible: true,
    },
    {
      id: "beverages",
      name: "Drinks & Desserts",
      isVisible: true,
    },
  ],
  items: [],
};
