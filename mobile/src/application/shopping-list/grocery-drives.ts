import type { GroceryDriveConnector } from "../../domain/shopping-list/grocery-drive.js"

export const groceryDrives: readonly GroceryDriveConnector[] = [
  {
    id: "carrefour",
    name: "Carrefour Drive",
    storefront: "https://www.carrefour.fr/services/drive",
    capabilities: { availability: false, prices: false },
  },
  {
    id: "leclerc",
    name: "E.Leclerc Drive",
    storefront: "https://www.leclercdrive.fr/",
    capabilities: { availability: false, prices: false },
  },
  {
    id: "auchan",
    name: "Auchan Drive",
    storefront: "https://www.auchan.fr/courses",
    capabilities: { availability: false, prices: false },
  },
  {
    id: "intermarche",
    name: "Intermarché Drive",
    storefront: "https://www.intermarche.com/enseigne/services/drive",
    capabilities: { availability: false, prices: false },
  },
  {
    id: "courses-u",
    name: "Courses U Drive",
    storefront: "https://www.coursesu.com/drive/home",
    capabilities: { availability: false, prices: false },
  },
]
