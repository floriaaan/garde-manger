import type { JobRepository } from '#domain/job/interfaces/job-repository.interface'
import type { ScanDraftRepository } from '#domain/job/interfaces/scan-draft-repository.interface'
import type { StorageService } from '#domain/shared/interfaces/storage.interface'
import type { IdGenerator } from '#domain/shared/id-generator.interface'
import type { Clock } from '#domain/shared/clock.interface'
import type { RecipeRepository } from '#domain/recipe/interfaces/recipe-repository.interface'
import type { ProductRepository } from '#domain/fridge/interfaces/product-repository.interface'
import type { ReceiptExtractionPort } from '#domain/receipt/interfaces/receipt-extraction-port.interface'
import type { FridgeScanExtractionPort } from '#domain/fridge/interfaces/fridge-scan-extraction-port.interface'
import type { RecipeGenerationPort } from '#domain/recipe/interfaces/recipe-generation-port.interface'
import type { Job } from '#domain/job/job.aggregate'
import type { ScanDraft } from '#domain/job/scan-draft'
import type { ReceiptDraft } from '#domain/receipt/receipt-draft'
import type { FridgeScanDraft, FridgeScanDraftItem } from '#domain/fridge/fridge-scan-draft'
import { mergeScanItems } from '#domain/fridge/fridge-scan-merge'
import { isFatal, MAX_ATTEMPTS } from '#domain/job/retry-policy'
import { AiQuotaExceededError } from '#domain/settings/ai-quota-exceeded.error'
import { Result } from '#domain/shared/result'
import type { Result as ResultType } from '#domain/shared/result'
import { ScanReceipt } from '#application/receipt/scan-receipt.use-case'
import { ScanFridge } from '#application/fridge/scan-fridge.use-case'
import { GenerateRecipes } from '#application/recipe/generate-recipes.use-case'

export interface RunJobDeps {
  jobs: JobRepository
  drafts: ScanDraftRepository
  storage: StorageService
  recipes: RecipeRepository
  products: ProductRepository
  idGenerator: IdGenerator
  clock: Clock
  // A task is counted on its first usable answer, never again on a retry.
  resolveReceiptExtraction: (
    householdId: string,
    usageAlreadyRecorded?: boolean,
  ) => Promise<ReceiptExtractionPort>
  resolveFridgeScanExtraction: (
    householdId: string,
    usageAlreadyRecorded?: boolean,
  ) => Promise<FridgeScanExtractionPort>
  resolveRecipeGeneration: (
    householdId: string,
    usageAlreadyRecorded?: boolean,
  ) => Promise<RecipeGenerationPort>
  /** Failures that no use case turns into a business refusal: without this they would leave no trace. */
  reportFailure: (error: unknown, attributes: Record<string, unknown>) => void
  unitTimeoutMs: number
  draftTtlHours: number
}

class UnitTimeoutError extends Error {}

/** Runs one claimed job to a terminal (or re-queued) state. Never throws for a business failure. */
export class RunJob {
  constructor(private readonly deps: RunJobDeps) {}

  async execute(job: Job): Promise<void> {
    const failureType = job.kind === 'recipe_generation' ? 'generation_failed' : 'extraction_failed'
    try {
      if (job.kind === 'recipe_generation') await this.generate(job)
      else await this.scan(job)
    } catch (error) {
      // Unexpected (bug, DB hiccup): same retry budget as any other failure.
      this.deps.reportFailure(error, { 'error.code': failureType, 'job.attempt': job.attempts })
      job.fail(failureType, this.deps.clock.now())
      await this.deps.jobs.save(job)
    }
  }

  private async generate(job: Job): Promise<void> {
    job.beginRun()
    const result = await this.attempt(async () => {
      const generation = await this.deps.resolveRecipeGeneration(
        job.householdId,
        job.input.aiUsageRecorded === true,
      )
      return new GenerateRecipes(
        this.deps.recipes,
        this.deps.products,
        {
          generate: (context) =>
            this.answer(job, (signal) => generation.generate({ ...context, signal })),
        },
        this.deps.idGenerator,
        this.deps.clock,
      ).execute({
        householdId: job.householdId,
        createdBy: job.createdBy,
        prompt: job.input.prompt,
        language: job.input.language ?? 'fr',
      })
    })

    if (!result.ok) {
      job.recordUnit(0, false)
      job.fail(result.error, this.deps.clock.now())
    } else {
      job.recordUnit(0, true)
      job.succeed({ recipeIds: result.value.map((recipe) => recipe.id) }, this.deps.clock.now())
    }
    await this.deps.jobs.save(job)
  }

  private async scan(job: Job): Promise<void> {
    const keys = job.input.imageKeys ?? []
    const existing = job.result?.draftId
      ? await this.deps.drafts.findById(job.result.draftId)
      : null
    // Its draft was never saved, or is gone: only reading every photo again can rebuild it.
    if (!existing) job.forgetResult()
    job.beginRun()

    let receiptDraft: ReceiptDraft | null = null
    const fridgeItems: FridgeScanDraftItem[] = []
    let lastError = 'extraction_failed'
    const lastAttempt = job.attempts >= MAX_ATTEMPTS

    for (const index of job.pendingUnits()) {
      const outcome =
        job.kind === 'receipt_scan'
          ? await this.scanReceiptUnit(job, keys[index])
          : await this.scanFridgeUnit(job, keys[index], lastAttempt)

      if (!outcome.ok) {
        // Worth another run of the whole scan while some remain; the last one keeps what was read.
        if (outcome.error === 'provider_busy' && !lastAttempt) {
          job.fail(outcome.error, this.deps.clock.now())
          await this.deps.jobs.save(job)
          return
        }
        job.recordUnit(index, false)
        job.renewLease(this.deps.clock.now())
        lastError = outcome.error
        await this.deps.jobs.save(job)
        // Guaranteed to repeat on every remaining unit — don't spend them.
        if (isFatal(outcome.error)) break
        continue
      }
      job.recordUnit(index, true)
      job.renewLease(this.deps.clock.now())
      if (job.kind === 'receipt_scan') receiptDraft = outcome.value as ReceiptDraft
      else fridgeItems.push(...(outcome.value as FridgeScanDraft).items)
      await this.deps.jobs.save(job)
    }

    const gotSomething = receiptDraft !== null || fridgeItems.length > 0 || job.progress.done > 0
    if (!gotSomething && !existing) {
      job.fail(lastError, this.deps.clock.now())
      await this.deps.jobs.save(job)
      return
    }

    const now = this.deps.clock.now()
    const previous =
      existing && existing.kind === 'fridge' ? (existing.payload as FridgeScanDraft).items : []
    const draft: ScanDraft = {
      id: existing?.id ?? this.deps.idGenerator.next(),
      householdId: job.householdId,
      jobId: job.id,
      kind: job.kind === 'receipt_scan' ? 'receipt' : 'fridge',
      payload: receiptDraft ?? { items: mergeScanItems([...previous, ...fridgeItems]) },
      imageKeys: keys,
      status: 'pending',
      expiresAt: new Date(now.getTime() + this.deps.draftTtlHours * 3_600_000),
      createdAt: existing?.createdAt ?? now,
    }
    job.succeed({ draftId: draft.id }, now)
    await this.deps.jobs.saveWithDraft(job, draft)
  }

  private async scanReceiptUnit(job: Job, key: string | undefined) {
    const image = key ? await this.deps.storage.read(key) : null
    if (!image) return Result.err('extraction_failed')
    return this.attempt(async () => {
      const extraction = await this.deps.resolveReceiptExtraction(
        job.householdId,
        job.input.aiUsageRecorded === true,
      )
      return new ScanReceipt({
        extract: (file, language) =>
          this.answer(job, (signal) => extraction.extract(file, language, signal)),
      }).execute({
        image: { buffer: image.buffer, contentType: image.contentType },
        language: job.input.language ?? 'fr',
      })
    })
  }

  private async scanFridgeUnit(
    job: Job,
    key: string | undefined,
    lastAttempt: boolean,
  ): Promise<ResultType<FridgeScanDraft, string>> {
    try {
      return await this.readFridgePhoto(job, key)
    } catch (error) {
      if (!lastAttempt) throw error
      // One photo must not cost the member those already read, once no run is left to replay them.
      this.deps.reportFailure(error, {
        'error.code': 'extraction_failed',
        'job.attempt': job.attempts,
      })
      return Result.err('extraction_failed')
    }
  }

  private async readFridgePhoto(job: Job, key: string | undefined) {
    const image = key ? await this.deps.storage.read(key) : null
    if (!image) return Result.err('extraction_failed')
    return this.attempt(async () => {
      const extraction = await this.deps.resolveFridgeScanExtraction(
        job.householdId,
        job.input.aiUsageRecorded === true || job.progress.done > 0,
      )
      return new ScanFridge({
        extract: (photo, language) =>
          this.answer(job, (signal) => extraction.extract(photo, language, signal)),
      }).execute({
        image: image.buffer,
        language: job.input.language ?? 'fr',
      })
    })
  }

  /** Quota and timeout become plain error types instead of exceptions. */
  private async attempt<T>(
    fn: () => Promise<ResultType<T, string>>,
  ): Promise<ResultType<T, string>> {
    try {
      return await fn()
    } catch (error) {
      if (error instanceof AiQuotaExceededError) return Result.err('ai_quota_exceeded')
      if (error instanceof UnitTimeoutError) {
        this.deps.reportFailure(error, { 'error.code': 'ai_timeout' })
        return Result.err('ai_timeout')
      }
      throw error
    }
  }

  /**
   * One provider call, bounded in time. Past the limit the call is given up, not
   * just ignored: a late answer would otherwise be counted, and its recipes saved,
   * next to those of the retry. Only the call is bounded, never what is saved after.
   */
  private async answer<T>(job: Job, call: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new UnitTimeoutError())
        controller.abort()
      }, this.deps.unitTimeoutMs)
    })
    try {
      const value = await Promise.race([call(controller.signal), timeout])
      job.input.aiUsageRecorded = true
      return value
    } finally {
      clearTimeout(timer)
    }
  }
}
