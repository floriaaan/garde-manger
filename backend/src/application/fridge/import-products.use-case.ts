import type { UseCase } from '#application/shared/use-case'
import type { ScanImportRepository } from '#domain/job/interfaces/scan-import-repository.interface'
import type { IdGenerator } from '#domain/shared/id-generator.interface'
import type { Clock } from '#domain/shared/clock.interface'
import { Product } from '#domain/fridge/product.entity'
import { Quantity } from '#domain/fridge/quantity.vo'
import { Location } from '#domain/fridge/location.vo'
import { Result } from '#domain/shared/result'
import type { Result as ResultType } from '#domain/shared/result'
import type { ValidationError } from '#domain/shared/validation-error'

export interface ImportProductsItemInput {
  name: string
  quantity: number
  unit: string
  category: string | null
  location: string
  expiresAt: Date | null
}

export interface ImportProductsInput {
  householdId: string
  /** The draft being imported: refused if it was already spent. */
  draftId?: string | null
  items: ImportProductsItemInput[]
}

export interface ImportProductsOutput {
  products: Product[]
}

/**
 * The fridge-scan counterpart of `ImportReceipt` — no receipt aggregate,
 * `receiptId`/`price` are always null (a photo of the fridge names no
 * ticket and no price).
 */
export class ImportProducts implements UseCase<
  ImportProductsInput,
  ResultType<ImportProductsOutput, ValidationError | 'draft_not_found'>
> {
  constructor(
    private readonly imports: ScanImportRepository,
    private readonly idGenerator: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(
    input: ImportProductsInput,
  ): Promise<ResultType<ImportProductsOutput, ValidationError | 'draft_not_found'>> {
    const now = this.clock.now()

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
          receiptId: null,
          name: item.name,
          quantity: quantity.value,
          location: location.value,
          category: item.category ?? 'Non catégorisé',
          expiresAt: item.expiresAt,
          price: null,
          createdAt: now,
        }),
      )
    }

    const saved = await this.imports.save({
      receipt: null,
      products,
      draftId: input.draftId ?? null,
    })
    if (!saved) return Result.err('draft_not_found')

    return Result.ok({ products })
  }
}
