import type { Product } from '#domain/fridge/product.entity'
import type { Receipt } from '#domain/receipt/receipt.entity'

export interface ScanImport {
  /** `null` for a fridge scan: a photo of the fridge names no ticket. */
  receipt: Receipt | null
  products: Product[]
  /** The reviewed draft this import spends, if it comes from one. */
  draftId: string | null
}

export interface ScanImportRepository {
  /**
   * Receipt, products and spent draft are written together or not at all.
   * `false` = the draft was already imported or discarded, nothing written: two
   * taps, or two members, must not fill the fridge twice.
   */
  save(scanImport: ScanImport): Promise<boolean>
}
