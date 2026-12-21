import test from 'node:test'
import assert from 'node:assert/strict'
import { createLazyLoader } from '../src/services/core/lazyRouteLoader.ts'

test('createLazyLoader deduplicates concurrent and repeat preload calls', async () => {
  let calls = 0
  const Dummy = () => null
  const loader = createLazyLoader(async () => {
    calls += 1
    await new Promise((r) => setTimeout(r, 15))
    return { default: Dummy }
  })

  const [a, b] = await Promise.all([loader.preload(), loader.preload()])
  const c = await loader.preload()

  assert.equal(calls, 1)
  assert.equal(a.default, Dummy)
  assert.equal(b.default, Dummy)
  assert.equal(c.default, Dummy)
})

test('createLazyLoader clears failed promise so transient chunk errors retry cleanly', async () => {
  let attempts = 0
  const Recovered = () => null
  const loader = createLazyLoader(async () => {
    attempts += 1
    if (attempts === 1) {
      throw new Error('Transient chunk network error')
    }
    return { default: Recovered }
  })

  await assert.rejects(() => loader.preload(), /Transient chunk network error/)
  const recovered = await loader.preload()

  assert.equal(attempts, 2)
  assert.equal(recovered.default, Recovered)
})
