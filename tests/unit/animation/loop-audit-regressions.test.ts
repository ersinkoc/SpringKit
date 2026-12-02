import { describe, it, expect, afterEach, vi } from 'vitest'
import { installTestClock, type TestClock } from '../../../src/testing'
import { globalLoop, type Animatable } from '../../../src/animation/loop'

describe('AnimationLoop audit regressions', () => {
  let clock: TestClock | null = null
  const added: Animatable[] = []

  afterEach(() => {
    for (const a of added.splice(0)) globalLoop.remove(a)
    clock?.uninstall()
    clock = null
    vi.restoreAllMocks()
  })

  const add = (a: Animatable) => {
    added.push(a)
    globalLoop.add(a)
  }

  // F401: isComplete() throwing escaped tick(), leaving the loop "running"
  // with no frame scheduled (every animation frozen, new ones never started)
  it('isolates an animation whose isComplete() throws', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    clock = installTestClock()

    let good = 0
    const bad: Animatable = {
      update: () => {},
      isComplete: () => {
        throw new Error('isComplete boom')
      },
    }
    const ok: Animatable = { update: () => void good++, isComplete: () => false }

    expect(() => add(bad)).not.toThrow()
    add(ok)
    clock.advance(100)

    expect(good).toBeGreaterThanOrEqual(3)
    expect(clock.pendingFrames).toBe(1)
    expect(errSpy).toHaveBeenCalled()

    globalLoop.remove(bad)
    globalLoop.remove(ok)
    expect(clock.pendingFrames).toBe(0)

    // The loop restarts cleanly afterwards
    let late = 0
    let lateDone = false
    add({
      update: () => {
        if (++late >= 3) lateDone = true
      },
      isComplete: () => lateDone,
    })
    clock.advance(100)
    expect(lateDone).toBe(true)
    expect(globalLoop.size).toBe(0)
  })

  // F4001: with no requestAnimationFrame (Node / SSR), the first start threw
  // but left the loop "running" with no frame scheduled: every later
  // animation was added but never driven, even once a clock existed
  it('restarts on a new clock after an animation was added without requestAnimationFrame', () => {
    vi.stubGlobal('requestAnimationFrame', undefined)
    let first = 0
    const firstAnim: Animatable = { update: () => void first++, isComplete: () => first >= 3 }
    try {
      expect(() => add(firstAnim)).toThrow()
    } finally {
      vi.unstubAllGlobals()
    }

    clock = installTestClock()
    let second = 0
    add({ update: () => void second++, isComplete: () => second >= 3 })
    clock.advance(100)

    expect(second).toBe(3)
    expect(first).toBe(3)
    expect(globalLoop.size).toBe(0)
    expect(clock.pendingFrames).toBe(0)
  })
})
