import type { Receipt } from '../receipt.entity.js'

export interface ReceiptRepository {
  findById(id: string): Promise<Receipt | null>
  findByHousehold(householdId: string): Promise<Receipt[]>
  /** Among these storage keys, the ones a receipt shows. */
  findUsedImageKeys(keys: string[]): Promise<Set<string>>
  save(receipt: Receipt): Promise<void>
}
