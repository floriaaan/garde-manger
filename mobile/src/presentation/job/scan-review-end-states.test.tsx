import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'
import { FridgeScanReviewScreen } from '../fridge/fridge-scan-review-screen.js'
import { ReceiptReviewScreen } from '../receipt/receipt-review-screen.js'
import { makeJob, renderWithJobs } from './test-utils.js'

// The jobs poll runs every 2s, longer than `waitFor`'s default.
configure({ asyncUtilTimeout: 6000 })
jest.setTimeout(20_000)

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), back: jest.fn(), canGoBack: () => true, setParams: jest.fn() },
  useFocusEffect: jest.fn(),
}))

const receiptDraft = {
  id: 'draft-1',
  jobId: 'job-1',
  kind: 'receipt' as const,
  draft: {
    storeName: 'Épicerie',
    scannedAt: '2026-09-20T00:00:00.000Z',
    totalAmount: 3,
    items: [{ name: 'Lait', quantity: 1, unit: 'L', price: 1, category: null, expiresInDays: null }],
  },
  expiresAt: '2026-09-22T10:00:00.000Z',
  createdAt: '2026-09-20T10:00:00.000Z',
}

beforeEach(() => jest.clearAllMocks())

test.each([
  ['receipt', ReceiptReviewScreen],
  ['fridge', FridgeScanReviewScreen],
])('a %s scan whose draft is gone ends the wait and leads to the pantry', async (_, Screen) => {
  const job = makeJob({ status: 'succeeded', result: { draftId: 'already-imported' } })
  await renderWithJobs(<Screen jobId="job-1" />, [job])

  await waitFor(() => expect(screen.getByTestId('scan-unavailable')).toBeTruthy())
  await fireEvent.press(screen.getByTestId('scan-unavailable-open-fridge'))
  expect(router.replace).toHaveBeenCalledWith('/(tabs)/fridge')
})

test('looking again finds a draft that a dropped connection had hidden', async () => {
  const job = makeJob({ status: 'succeeded', result: { draftId: 'draft-1' } })
  const { connector } = await renderWithJobs(<ReceiptReviewScreen jobId="job-1" />, [job])

  await waitFor(() => expect(screen.getByTestId('scan-unavailable')).toBeTruthy())
  jest.spyOn(connector, 'getScanDraft').mockResolvedValue(receiptDraft)
  await act(async () => {
    await fireEvent.press(screen.getByTestId('scan-unavailable-retry'))
  })

  await waitFor(() => expect(screen.getByTestId('receipt-review-store-name').props.value).toBe('Épicerie'))
})

test('one failed poll does not stop the wait for a running scan', async () => {
  const { connector } = await renderWithJobs(<ReceiptReviewScreen jobId="job-1" />, [])
  jest.spyOn(connector, 'getScanDraft').mockResolvedValue(receiptDraft)
  await waitFor(() => expect(connector.getJobs).toHaveBeenCalledTimes(1))
  expect(screen.queryByTestId('scan-unavailable')).toBeNull()

  // The connector turns a failed request into an empty list; the next poll must still happen.
  jest.spyOn(connector, 'getJobs').mockResolvedValue([makeJob({ status: 'succeeded', result: { draftId: 'draft-1' } })])

  await waitFor(() => expect(screen.getByTestId('receipt-review-store-name').props.value).toBe('Épicerie'))
})

test('a scan the server no longer lists ends the wait after a few polls', async () => {
  await renderWithJobs(<FridgeScanReviewScreen jobId="purged" />, [])

  await waitFor(() => expect(screen.getByTestId('scan-unavailable')).toBeTruthy(), { timeout: 14_000 })
})
