/** Every scanned photo of a household lives in this one storage folder. */
export function householdScanFolder(householdId: string): string {
  return `scan/${householdId}`
}

export function scanPhotoKey(householdId: string, jobId: string, index: number): string {
  return `${householdScanFolder(householdId)}/${jobId}/${index}`
}
