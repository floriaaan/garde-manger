import db from '@adonisjs/lucid/services/db'
import { LucidProductRepository } from '#infrastructure/database/fridge/product.repository'
import { LucidReceiptRepository } from '#infrastructure/database/receipt/receipt.repository'
import type {
  ScanImport,
  ScanImportRepository,
} from '#domain/job/interfaces/scan-import-repository.interface'

export class LucidScanImportRepository implements ScanImportRepository {
  async save({ receipt, products, draftId }: ScanImport): Promise<boolean> {
    return db.transaction(async (trx) => {
      if (draftId) {
        // The condition is the lock: a concurrent import waits here, then matches no row.
        const claimed = await trx
          .from('scan_draft')
          .where('id', draftId)
          .where('status', 'pending')
          .update({ status: 'imported' })
        if (Number(claimed) === 0) return false
      }
      if (receipt) await new LucidReceiptRepository(trx).save(receipt)
      const productRepository = new LucidProductRepository(trx)
      for (const product of products) await productRepository.save(product)
      return true
    })
  }
}
