import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { router } from 'expo-router'
import { MutationQueue, type QueuedMutation, type SyncScope } from '../../application/sync/mutation-queue.js'
import { MutationQueueProvider } from '../../application/sync/mutation-queue-context.js'
import { ConnectorProvider } from '../../application/shared/connector-context.js'
import { FakeFridgeConnector } from '../../infrastructure/fake/fake-fridge-connector.js'
import { createFakeMutationQueueStorage } from '../../infrastructure/fake/fake-mutation-queue.js'
import type { ApiError } from '../../domain/shared/api-error.js'
import { Result } from '../../domain/shared/result.js'
import { fakeShoppingItems } from '../../infrastructure/fake/fixtures/shopping-item.fixture.js'
import { fakeSession } from '../../infrastructure/fake/fixtures/session.fixture.js'
import { fakeHousehold } from '../../infrastructure/fake/fixtures/household.fixture.js'
import { ThemeProvider } from './theme-provider.js'
import { PendingActionsScreen } from './pending-actions-screen.js'

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: () => true }, useFocusEffect: jest.fn(),
}))
jest.mock('../../application/shared/server-config.js', () => ({ getServerUrl: () => 'https://server.example', onServerUrlChange: () => () => {} }))
// Like the real one, it re-renders the screen when the connection changes.
let mockOnline: boolean | undefined = true
const mockConnectivityListeners = new Set<() => void>()
jest.mock('../../application/shared/use-connectivity.js', () => ({
  useConnectivity: () => jest.requireActual('react').useSyncExternalStore(
    (changed: () => void) => { mockConnectivityListeners.add(changed); return () => mockConnectivityListeners.delete(changed) },
    () => mockOnline,
  ),
}))
async function setOnline(online: boolean | undefined) {
  await act(async () => { mockOnline = online; mockConnectivityListeners.forEach((changed) => changed()) })
}
beforeEach(() => { mockOnline = true })

async function setup(demo = false, unavailable = false, mountNow = true) {
  let disk: QueuedMutation[] = []
  let scope: SyncScope = { server: 'https://server.example', userId: fakeSession.user.id, householdId: fakeHousehold.id }
  const storage = demo ? createFakeMutationQueueStorage(scope.server) : { read: async () => disk, write: async (entries: QueuedMutation[]) => { disk = entries } }
  if (unavailable) storage.read = async () => { throw new Error('Storage unavailable') }
  const send = jest.fn(async (_entry: QueuedMutation): Promise<Result<unknown, ApiError>> => Result.ok(undefined))
  const queue = new MutationQueue(storage,
    () => scope, send, () => {}, () => {}, undefined, undefined, undefined, async (entry) => ({ ...entry.base, updatedAt: 'reviewed-version' }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  client.setQueryData(['session'], fakeSession)
  client.setQueryData(['household'], fakeHousehold)
  const connector = new FakeFridgeConnector()
  const getSession = jest.spyOn(connector, 'getSession')
  const getHousehold = jest.spyOn(connector, 'getHousehold')
  const mount = () => render(<ThemeProvider><QueryClientProvider client={client}>
    <ConnectorProvider connector={connector}>
    <MutationQueueProvider queue={queue}><PendingActionsScreen /></MutationQueueProvider>
    </ConnectorProvider>
  </QueryClientProvider></ThemeProvider>)
  if (mountNow) await mount()
  return { queue, send, client, getSession, getHousehold, mount, changeHousehold: () => {
    scope = { ...scope, householdId: 'other' }
    client.setQueryData(['household'], { ...fakeHousehold, id: 'other' })
  } }
}

test('shows saved values then a completion state as the local queue drains', async () => {
  const s = await setup()
  await waitFor(() => expect(screen.getByText('Aucune action en attente')).toBeTruthy())
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { quantity: { amount: 3, unit: 'L' } }) })
  await waitFor(() => expect(screen.getByLabelText('Quantité : 2 L, puis 3 L.')).toBeTruthy())
  expect(screen.getAllByText('À envoyer')).toHaveLength(1)
  await act(async () => { await s.queue.flush() })
  await waitFor(() => expect(screen.getByText('Tout est réglé')).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'Fermer' }))
  expect(router.back).toHaveBeenCalled()
})

test('opening the modal observes identity cache without missing-queryFn errors or network reads', async () => {
  const errors = jest.spyOn(console, 'error')
  try {
    const s = await setup()
    await waitFor(() => expect(screen.getByText('Aucune action en attente')).toBeTruthy())
    expect(screen.queryByText('Tout est réglé')).toBeNull()
    expect(s.getSession).not.toHaveBeenCalled()
    expect(s.getHousehold).not.toHaveBeenCalled()
    expect(errors.mock.calls.filter((args) => args.some((arg) => String(arg).includes('No queryFn')))).toEqual([])
  } finally {
    errors.mockRestore()
  }
})

test('changing households hides the previous household queue', async () => {
  const s = await setup()
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[0], null) })
  await waitFor(() => expect(screen.getByText('Retirer cet article de la liste de courses.')).toBeTruthy())
  await act(() => s.changeHousehold())
  await waitFor(() => expect(screen.getByText('Aucune action en attente')).toBeTruthy())
  expect(screen.queryByText(fakeShoppingItems[0].name)).toBeNull()
  expect(screen.queryByText('Tout est réglé')).toBeNull()
})

test('fake mode previews waiting, retrying, deletion and blocked actions', async () => {
  const s = await setup(true)
  await waitFor(() => expect(screen.getByLabelText('Quantité : 1 L, puis 2 L.')).toBeTruthy())
  expect(screen.getByText('12 actions enregistrées')).toBeTruthy()
  expect(screen.getByText('Tes changements sont conservés')).toBeTruthy()
  expect(screen.getAllByText('Avant').length).toBeGreaterThan(1)
  expect(screen.getAllByText('Ta modification').length).toBeGreaterThan(1)
  expect(within(screen.getByTestId('queued-action-4')).getByLabelText('Emplacement : Frigo, puis Congélateur.')).toBeTruthy()
  expect(screen.getAllByText('Date d’ouverture').length).toBeGreaterThan(0)
  expect(screen.getAllByText('À envoyer').length).toBeGreaterThan(0)
  expect(screen.getAllByText(/Nouvelle tentative prévue/).length).toBeGreaterThan(0)
  expect(screen.getByText('Retirer cet article de la liste de courses.')).toBeTruthy()
  expect(await s.queue.pending()).toHaveLength(9)
  expect(await s.queue.failures()).toHaveLength(3)
  expect(screen.queryByText(/démo/i)).toBeNull()
})

test('retained failures stay separate after pending work drains, without promising automatic delivery', async () => {
  const s = await setup(true)
  await waitFor(() => expect(screen.getByLabelText('Quantité : 1 L, puis 2 L.')).toBeTruthy())
  await act(async () => { await s.queue.flush(true) })
  await waitFor(() => expect(screen.getByText('Tes modifications sont conservées. Certaines actions nécessitent une vérification.')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'À vérifier 3' })).toBeTruthy()
  expect(screen.queryByText('Tout est réglé')).toBeNull()
  expect(screen.getByLabelText('Emplacement : Frigo, puis Congélateur.')).toBeTruthy()
  expect(screen.queryByText('Les actions en attente seront envoyées dès que le serveur sera disponible.')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'À envoyer 0' }))
  expect(screen.getByText('Aucune action à envoyer')).toBeTruthy()
  expect(screen.queryByTestId('queued-action-4')).toBeNull()
})

test('status filters retain counts and show every assignment without expanding a row', async () => {
  await setup(true)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tout 12' })).toBeTruthy())
  await fireEvent.press(screen.getByRole('button', { name: 'À vérifier 3' }))
  expect(screen.getByTestId('queued-filter-failed').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }))
  await waitFor(() => expect(screen.queryByText('Lait demi-écrémé')).toBeNull())
  expect(screen.getByRole('button', { name: 'À envoyer 9' })).toBeTruthy()
  expect(screen.getByLabelText('Emplacement : Frigo, puis Congélateur.')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'À envoyer 9' }))
  await waitFor(() => expect(screen.queryByTestId('queued-action-4')).toBeNull())
})

test('cancelling a change requires confirmation and updates scoped counts live', async () => {
  const s = await setup(true)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tout 12' })).toBeTruthy())
  await fireEvent.press(screen.getByTestId('queued-cancel-1'))
  expect(await s.queue.pending()).toHaveLength(9)
  await fireEvent.press(screen.getByTestId('action-sheet-cancel'))
  expect(await s.queue.pending()).toHaveLength(9)
  await fireEvent.press(screen.getByTestId('queued-cancel-1'))
  await fireEvent.press(screen.getByTestId('queued-cancel-confirm'))
  await waitFor(() => expect(screen.queryByTestId('queued-action-1')).toBeNull())
  expect(screen.getByRole('button', { name: 'Tout 11' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'À envoyer 8' })).toBeTruthy()
  expect(await s.queue.failures()).toHaveLength(3)
})

test('retry sends the saved action and remains disabled during an outage', async () => {
  const s = await setup()
  s.send.mockResolvedValueOnce(Result.err({ type: 'forbidden', message: 'Denied' }))
  await act(async () => {
    await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true })
    await s.queue.flush()
  })
  const entry = (await s.queue.failures())[0]
  await waitFor(() => expect(screen.getByTestId(`queued-retry-${entry.id}`)).toBeTruthy())
  await setOnline(false)
  await act(async () => { await s.queue.flush() })
  expect(screen.getByTestId(`queued-retry-${entry.id}`)).toBeDisabled()
  await fireEvent.press(screen.getByTestId(`queued-retry-${entry.id}`))
  expect(s.send).toHaveBeenCalledTimes(1)
  await setOnline(true)
  await act(async () => { await s.queue.flush() })
  await fireEvent.press(screen.getByTestId(`queued-retry-${entry.id}`))
  await waitFor(() => expect(screen.getByText('Tout est réglé')).toBeTruthy())
  expect(s.send).toHaveBeenCalledTimes(2)
})


test('conflict overwrite is hidden offline or while connectivity is unknown and enabled after reconnection', async () => {
  await setOnline(true)
  const s = await setup(true)
  const overwrite = jest.spyOn(s.queue, 'overwrite').mockResolvedValue(undefined)
  await waitFor(() => expect(screen.getByTestId('queued-overwrite-4')).toBeTruthy())
  expect(screen.getByTestId('queued-cancel-4')).toBeTruthy()
  expect(screen.getByTestId('queued-overwrite-4')).toBeEnabled()
  expect(overwrite).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByTestId('queued-overwrite-4'))
  await waitFor(() => expect(screen.getByTestId('queued-overwrite-confirm')).toBeEnabled())
  expect(overwrite).not.toHaveBeenCalled()
  expect(screen.getByText('Dans le foyer maintenant : Frigo')).toBeTruthy()
  await fireEvent.press(screen.getByTestId('queued-overwrite-confirm'))
  await waitFor(() => expect(overwrite).toHaveBeenCalledWith(4, 'reviewed-version'))
  await setOnline(false)
  await act(async () => { await s.queue.flush(true) })
  expect(screen.queryByTestId('queued-overwrite-4')).toBeNull()
  expect(screen.getByTestId('queued-cancel-4')).toBeTruthy()
  await setOnline(undefined)
  await act(async () => { await s.queue.flush(true) })
  expect(screen.queryByTestId('queued-overwrite-4')).toBeNull()
  await setOnline(true)
  await act(async () => { await s.queue.flush(true) })
  await waitFor(() => expect(screen.getByTestId('queued-overwrite-4')).toBeEnabled())
  overwrite.mockRestore()
})


test('global progress advances after delivery and only the sending item has a progress bar', async () => {
  await setOnline(true)
  const s = await setup()
  let finish!: () => void
  let started!: () => void
  const sending = new Promise<void>((resolve) => { started = resolve })
  s.send.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => { finish = resolve; started() })
    return Result.ok(undefined)
  }).mockResolvedValueOnce(Result.err({ type: 'sync_conflict', message: 'Changed elsewhere' }))
  await act(async () => {
    await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true })
    await s.queue.enqueue('shopping-items', { ...fakeShoppingItems[1], id: 'bread' }, { checked: true })
  })
  const [first, second] = await s.queue.pending()
  await waitFor(() => expect(screen.getByTestId('queued-global-progress')).toHaveAccessibilityValue({ min: 0, max: 2, now: 0 }))
  await waitFor(() => expect(screen.getByTestId(`queued-action-${second.id}`)).toBeTruthy())
  expect(screen.queryByTestId(`queued-progress-${first.id}`)).toBeNull()
  expect(screen.queryByTestId(`queued-progress-${second.id}`)).toBeNull()
  let replay!: Promise<void>
  await act(async () => { replay = s.queue.flush(); await sending })
  expect(screen.getByTestId(`queued-progress-${first.id}`).props.accessibilityValue).toBeUndefined()
  expect(screen.getByTestId(`queued-cancel-${first.id}`)).toBeDisabled()
  expect(screen.queryByTestId(`queued-progress-${second.id}`)).toBeNull()
  await act(async () => { finish(); await replay })
  await waitFor(() => expect(screen.getByTestId('queued-global-progress')).toHaveAccessibilityValue({ min: 0, max: 2, now: 1 }))
  expect(screen.getByText('1 sur 2 actions synchronisées')).toBeTruthy()
  expect(screen.queryByTestId(`queued-progress-${second.id}`)).toBeNull()
})


test('overwrite shows item progress during fresh-row preparation as well as delivery', async () => {
  await setOnline(true)
  const s = await setup(true)
  let finish!: () => void
  const preparation = new Promise<void>((resolve) => { finish = resolve })
  const overwrite = jest.spyOn(s.queue, 'overwrite').mockReturnValueOnce(preparation)
  await waitFor(() => expect(screen.getByTestId('queued-overwrite-4')).toBeEnabled())
  expect(screen.queryByTestId('queued-progress-4')).toBeNull()
  await fireEvent.press(screen.getByTestId('queued-overwrite-4'))
  await waitFor(() => expect(screen.getByTestId('queued-overwrite-confirm')).toBeEnabled())
  expect(screen.queryByTestId('queued-progress-4')).toBeNull()
  await fireEvent.press(screen.getByTestId('queued-overwrite-confirm'))
  await waitFor(() => expect(screen.getByTestId('queued-progress-4')).toBeTruthy())
  expect(s.queue.status().sendingId).toBeNull()
  expect(screen.queryByTestId('queued-progress-11')).toBeNull()
  await act(async () => { finish(); await preparation })
  await waitFor(() => expect(screen.queryByTestId('queued-progress-4')).toBeNull())
  overwrite.mockRestore()
})


test('new actions interrupt the completion state instead of dismissing pending work', async () => {
  const s = await setup()
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true }) })
  await waitFor(() => expect(screen.getByTestId('queued-action-' + s.queue.status().entries[0].id)).toBeTruthy())
  await act(async () => { await s.queue.flush() })
  await waitFor(() => expect(screen.getByText('Tout est réglé')).toBeTruthy())
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[1], { checked: true }) })
  await waitFor(() => expect(screen.queryByText('Tout est réglé')).toBeNull())
  expect(screen.getByTestId('queued-global-progress')).toBeTruthy()
})


test('retrying a dependent action shows only its predecessor progress while that predecessor is being sent', async () => {
  await setOnline(true)
  const s = await setup()
  s.send.mockResolvedValueOnce(Result.err({ type: 'forbidden', message: 'Denied' }))
  await act(async () => {
    await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { quantity: { amount: 3, unit: 'L' } })
    await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true })
    await s.queue.flush()
  })
  const [first, selected] = await s.queue.failures()
  await waitFor(() => expect(screen.getByTestId(`queued-retry-${selected.id}`)).toBeEnabled())
  let finish!: () => void
  let started!: () => void
  const sending = new Promise<void>((resolve) => { started = resolve })
  s.send.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => { finish = resolve; started() })
    return Result.ok(undefined)
  })
  await act(async () => {
    await fireEvent.press(screen.getByTestId(`queued-retry-${selected.id}`))
    await sending
  })
  expect(screen.getByTestId(`queued-progress-${first.id}`)).toBeTruthy()
  expect(screen.queryByTestId(`queued-progress-${selected.id}`)).toBeNull()
  await act(async () => { finish() })
  await waitFor(() => expect(screen.getByText('Tout est réglé')).toBeTruthy())
})

test('delivery status updates do not refetch the local action list when its entries are unchanged', async () => {
  const s = await setup()
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true }) })
  await waitFor(() => expect(screen.getByTestId('queued-action-' + s.queue.status().entries[0].id)).toBeTruthy())
  const invalidate = jest.spyOn(s.client, 'invalidateQueries')
  let finish!: () => void
  let started!: () => void
  const sending = new Promise<void>((resolve) => { started = resolve })
  s.send.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => { finish = resolve; started() })
    return Result.ok(undefined)
  })
  let replay!: Promise<void>
  await act(async () => { replay = s.queue.flush(); await sending })
  expect(invalidate).not.toHaveBeenCalled()
  await act(async () => { finish(); await replay })
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sync-actions'] })
  invalidate.mockRestore()
})

test('canceling the last saved change reports cancellation instead of synchronization', async () => {
  await setOnline(true)
  const s = await setup()
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true }) })
  const [entry] = await s.queue.pending()
  await waitFor(() => expect(screen.getByTestId(`queued-cancel-${entry.id}`)).toBeEnabled())
  await fireEvent.press(screen.getByTestId(`queued-cancel-${entry.id}`))
  await fireEvent.press(screen.getByTestId('queued-cancel-confirm'))
  await waitFor(() => expect(screen.getByText('Modifications annulées')).toBeTruthy())
  expect(screen.getByText('1 modification annulée')).toBeTruthy()
  expect(screen.queryByText('Tout est réglé')).toBeNull()
  expect(s.send).not.toHaveBeenCalled()
})

test('unavailable storage explains reopening the app instead of offering an ineffective local reload', async () => {
  await setup(false, true)
  await waitFor(() => expect(screen.getByTestId('queued-recovery-guidance')).toHaveTextContent(
    'La file locale est indisponible. Les données conservées n’ont pas été effacées. Réessayez en rouvrant l’application.'))
  expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
  expect(screen.queryByText('Tout est réglé')).toBeNull()
})

test('an expired session has explicit recovery and rechecks identity before retrying', async () => {
  await setOnline(true)
  const s = await setup()
  s.send.mockResolvedValueOnce(Result.err({ type: 'unauthenticated', message: 'Expired' }))
  await act(async () => {
    await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true })
    await s.queue.flush()
  })
  await waitFor(() => expect(screen.getByText(/Ta session a expiré/)).toBeTruthy())
  expect(s.getSession).not.toHaveBeenCalled()
  s.getSession.mockResolvedValueOnce(fakeSession)
  await fireEvent.press(screen.getByRole('button', { name: 'Se reconnecter' }))
  await waitFor(() => expect(screen.getByText('Tout est réglé')).toBeTruthy())
  expect(s.getSession).toHaveBeenCalledTimes(1)
  expect(s.send).toHaveBeenCalledTimes(2)
})

test('reopening the resolved queue keeps its outcome readable without another timed completion', async () => {
  const s = await setup(false, false, false)
  await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true })
  await s.queue.flush()
  await s.mount()
  await waitFor(() => expect(screen.getByText('1 modification synchronisée')).toBeTruthy())
  expect(screen.queryByTestId('sync-completion')).toBeNull()
  expect(screen.getByText('Aucune action en attente')).toBeTruthy()
})

test('an open cancellation confirmation becomes unavailable when automatic sending starts', async () => {
  const s = await setup()
  await act(async () => { await s.queue.enqueue('shopping-items', fakeShoppingItems[0], { checked: true }) })
  const [entry] = await s.queue.pending()
  await waitFor(() => expect(screen.getByTestId(`queued-cancel-${entry.id}`)).toBeEnabled())
  await fireEvent.press(screen.getByTestId(`queued-cancel-${entry.id}`))
  expect(screen.getByTestId('queued-cancel-confirm')).toBeEnabled()
  let finish!: () => void
  let started!: () => void
  const sending = new Promise<void>((resolve) => { started = resolve })
  s.send.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => { finish = resolve; started() })
    return Result.ok(undefined)
  })
  let replay!: Promise<void>
  await act(async () => { replay = s.queue.flush(); await sending })
  expect(screen.getByTestId('queued-cancel-confirm')).toBeDisabled()
  await act(async () => { finish(); await replay })
  await waitFor(() => expect(screen.getByText('Cette action n’est plus dans la file.')).toBeTruthy())
  expect(screen.getByTestId('queued-cancel-confirm')).toBeDisabled()
  expect(s.queue.status().cancelled).toBe(0)
})
