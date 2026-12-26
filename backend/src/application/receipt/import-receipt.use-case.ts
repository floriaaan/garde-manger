import type { UseCase } from '#application/shared/use-case'
import type { ScanImportRepository } from '#domain/job/interfaces/scan-import-repository.interface'
import type { IdGenerator } from '#domain/shared/id-generator.interface'
import type { Clock } from '#domain/shared/clock.interface'
import { Receipt } from '#domain/receipt/receipt.entity'
import { Product } from '#domain/fridge/product.entity'
import { Quantity } from '#domain/fridge/quantity.vo'
import { Location } from '#domain/fridge/location.vo'
import { Result } from '#domain/shared/result'
import type { Result as ResultType } from '#domain/shared/result'
import type { ValidationError } from '#domain/shared/validation-error'

export interface ImportReceiptItemInput {
  name: string
  quantity: number
  unit: string
  category: string | null
  price: number | null
  location: string
  expiresAt: Date | null
}

export interface ImportReceiptInput {
  householdId: string
  storeName: string
  scannedAt: Date
  totalAmount: number
  imageKey: string | null
  /** The draft being imported: refused if it was already spent. */
  draftId?: string | null
  items: ImportReceiptItemInput[]
}

export interface ImportReceiptOutput {
  receipt: Receipt
  products: Product[]
}

/** The reviewed scan becomes a receipt and its products, all of them or none. */
export class ImportReceipt implements UseCase<
  ImportReceiptInput,
  ResultType<ImportReceiptOutput, ValidationError | 'draft_not_found'>
> {
  constructor(
    private readonly imports: ScanImportRepository,
    private readonly idGenerator: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(
    input: ImportReceiptInput,
  ): Promise<ResultType<ImportReceiptOutput, ValidationError | 'draft_not_found'>> {
    const now = this.clock.now()
    const receipt = Receipt.create({
      id: this.idGenerator.next(),
      householdId: input.householdId,
      storeName: input.storeName,
      scannedAt: input.scannedAt,
      totalAmount: input.totalAmount,
      itemsCount: input.items.length,
      imageKey: input.imageKey,
      createdAt: now,
    })

    const products: Product[] = []
    for (const item of input.items) {
      const quantity = Quantity.create(item.quantity, item.unit)
      if (!quantity.ok) return quantity

      const location = Location.create(item.location)
      if (!location.ok) return location

      products.push(
        Product.create({
          id: this.idGenerator.next(),
          householdId: input.householdId,
          receiptId: receipt.id,
          name: item.name,
          quantity: quantity.value,
          location: location.value,
          category: item.category ?? 'Non catégorisé',
          expiresAt: item.expiresAt,
          price: item.price,
          createdAt: now,
        }),
      )
    }

    const saved = await this.imports.save({ receipt, products, draftId: input.draftId ?? null })
    if (!saved) return Result.err('draft_not_found')

    return Result.ok({ receipt, products })
  }
}
