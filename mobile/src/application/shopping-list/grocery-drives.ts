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
]
