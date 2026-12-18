import assert from 'node:assert/strict'
import { it } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { readUpdateDraft, storeUpdateDraft } from '../src/client/update-draft.ts'
import { watchWorkspace } from '../src/client/workspace-watch.ts'

function desktop() {
  const initial = Promise.withResolvers<{ phase: string }>()
  let listener: ((state: { phase: string }) => void) | undefined
  return {
    status: () => initial.promise,
    resolve: (phase: string) => initial.resolve({ phase }),
    subscribe(fn: typeof listener) {
      listener = fn
      return () => { listener = undefined }
    },
    publish(phase: string) { listener?.({ phase }) },
  }
}

it('aborts active streams on install, ignores stale status and reconnects once on cancel or failure', async t => {
  const updates = desktop()
  const signals: AbortSignal[] = []
  const pauses: boolean[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const signal = init.signal!
    signals.push(signal)
    return new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.close(), { once: true })
      },
    }))
  })
  const dispose = watchWorkspace('session', true, updates, flag => pauses.push(flag), () => {})
  t.after(dispose)
  updates.publish('installing')
  updates.resolve('ready')
  await setImmediate()
  assert.equal(signals.length, 0)
  updates.publish('ready')
  updates.publish('checking')
  updates.publish('downloading')
  assert.equal(signals.length, 1)
  updates.publish('installing')
  assert.ok(signals[0].aborted)
  updates.publish('error')
  assert.equal(signals.length, 2)
  assert.deepEqual(pauses, [true, true])
  dispose()
  assert.ok(signals[1].aborted)
  updates.publish('ready')
  assert.equal(signals.length, 2)
})

it('a hidden tab can checkpoint on install without reconnecting on cancel', async t => {
  const updates = desktop()
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response())
  const pauses: boolean[] = []
  const dispose = watchWorkspace('session', false, updates, flag => pauses.push(flag), () => {})
  t.after(dispose)
  updates.resolve('ready')
  await setImmediate()
  updates.publish('installing')
  updates.publish('installing')
  updates.publish('ready')
  assert.deepEqual(pauses, [false, true, false])
  assert.equal(fetch.mock.callCount(), 0)
})

it('drops scheduled retries on install and on tab cleanup, including in a standalone browser', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  const updates = desktop()
  updates.resolve('ready')
  const dispose = watchWorkspace('session', true, updates, () => {}, () => {})
  await setImmediate()
  assert.equal(fetch.mock.callCount(), 1)
  updates.publish('installing')
  t.mock.timers.tick(10_000)
  assert.equal(fetch.mock.callCount(), 1)
  dispose()
  const closeTab = watchWorkspace('session', true, undefined, () => {}, () => {})
  await setImmediate()
  t.mock.timers.tick(2500)
  assert.equal(fetch.mock.callCount(), 3)
  await setImmediate()
  closeTab()
  t.mock.timers.tick(10_000)
  assert.equal(fetch.mock.callCount(), 3)
})

it('keeps installation drafts distinct by session and path and clears them on request', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const storage = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key),
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  const draft = { version: 'before', content: 'unsaved' }
  assert.ok(storeUpdateDraft('one', 'table.md', draft))
  assert.deepEqual(readUpdateDraft('one', 'table.md'), draft)
  assert.equal(readUpdateDraft('two', 'table.md'), undefined)
  assert.equal(readUpdateDraft('one', 'other.md'), undefined)
  assert.ok(storeUpdateDraft('one', 'table.md', undefined))
  assert.equal(readUpdateDraft('one', 'table.md'), undefined)
})
