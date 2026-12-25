import type { ReceiptRepository } from '#domain/receipt/interfaces/receipt-repository.interface'
import type { StorageService } from '#domain/shared/interfaces/storage.interface'

/** Deletes scan photos, except the ones an imported receipt still shows. Returns how many went. */
export async function deleteUnusedPhotos(
  keys: string[],
  receipts: ReceiptRepository,
  storage: StorageService,
): Promise<number> {
  if (keys.length === 0) return 0
  const used = await receipts.findUsedImageKeys(keys)
  const unused = keys.filter((key) => !used.has(key))
  for (const key of unused) await storage.delete(key)
  return unused.length
}
