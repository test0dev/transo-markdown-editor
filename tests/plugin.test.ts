import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { apply, name } from '../src/host/index.ts'

test('host apply mounts and registers a cleanup effect', () => {
  const logs: string[] = []
  let disposed = false

  apply(
    {
      effect(fn) {
        const cleanup = fn()
        if (typeof cleanup === 'function') {
          cleanup()
          disposed = true
        }
      },
      logger() {
        return {
          info(message) {
            logs.push(message)
          },
          warn(message) {
            logs.push(message)
          },
        }
      },
    },
    { enabled: true },
  )

  assert.equal(name, 'transo-plugin-template')
  assert.equal(disposed, true)
  assert.equal(logs.length > 0, true)
})

test('prebuilt lib/index.js and lib/client.js exist when built', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    main: string
    name: string
  }
  assert.equal(pkg.main, 'lib/index.js')
  assert.equal(existsSync(new URL('../lib/index.js', import.meta.url)), true)
  assert.equal(existsSync(new URL('../lib/client.js', import.meta.url)), true)

  const clientCode = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.equal(clientCode.includes(`id: ${JSON.stringify(pkg.name)}`), true)
})
