import { installTestClock, type TestClock } from '../../../src/testing'
/**
 * Regression tests for useSprings / useTrail / useSpringState
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, renderHook, act, cleanup } from '@testing-library/react'
let clock: TestClock
beforeEach(() => {
  clock = installTestClock()
})
afterEach(async () => {
  cleanup()
  await Promise.resolve()
  clock.uninstall()
})
import { useSprings } from '../../../src/adapters/react/hooks/useSprings'
import { useTrail } from '../../../src/adapters/react/hooks/useTrail'
import { useSpringState } from '../../../src/adapters/react/hooks/usePhysics'

const wait = async (ms: number) => {
  for (let t = 0; t < ms; t += 16) await act(async () => clock.advance(Math.min(16, ms - t)))
}

describe('useSprings', () => {
  it('animates to the target when called without a defaultConfig (inline {} default must not restart springs every render)', async () => {
    let latest: Array<{ x: number }> = []
    function C() {
      latest = useSprings(1, () => ({
        values: { x: 100 },
        from: { x: 0 },
        config: { stiffness: 1000, damping: 100 },
      }))
      return null
    }
    render(<C />)
    await wait(400)
    expect(latest[0]!.x).toBeGreaterThan(90)
  })

  it('retargets (animates, not jumps) when the values returned by the items function change', async () => {
    let latest: Array<{ x: number }> = []
    const seen: number[] = []
    function C({ target }: { target: number }) {
      latest = useSprings(1, () => ({
        values: { x: target },
        config: { stiffness: 300, damping: 30 },
      }))
      seen.push(latest[0]!.x)
      return null
    }
    const { rerender } = render(<C target={0} />)
    await wait(50)
    expect(latest[0]!.x).toBe(0)
    rerender(<C target={100} />)
    // many short act() scopes so intermediate frames get rendered
    for (let i = 0; i < 20; i++) await wait(30)
    expect(latest[0]!.x).toBeGreaterThan(90)
    // intermediate frames prove the spring animated instead of being recreated at the target
    expect(seen.some((v) => v > 0 && v < 90)).toBe(true)
  })

  // F4008: a defaultConfig change rebuilt every spring from `from`, so
  // settled items dropped back and replayed their entrance
  it('a defaultConfig change continues from the current values instead of replaying the entrance', async () => {
    const { result, rerender } = renderHook(
      ({ stiffness }) => useSprings(2, () => ({ values: { o: 1 }, from: { o: 0 } }), { stiffness }),
      { initialProps: { stiffness: 100 } }
    )
    await wait(3000)
    expect(result.current.map((v) => v.o)).toEqual([1, 1])
    rerender({ stiffness: 300 })
    await wait(16)
    expect(result.current.map((v) => v.o)).toEqual([1, 1])

    // mid-flight: no drop back towards `from`
    const { result: moving, rerender: rerenderMoving } = renderHook(
      ({ stiffness }) =>
        useSprings(1, () => ({ values: { x: 100 }, from: { x: 0 } }), { stiffness, damping: 40 }),
      { initialProps: { stiffness: 100 } }
    )
    await wait(160)
    const mid = moving.current[0]!.x
    expect(mid).toBeGreaterThan(5)
    rerenderMoving({ stiffness: 400 })
    await wait(16)
    expect(moving.current[0]!.x).toBeGreaterThanOrEqual(mid)
    await wait(3000)
    expect(moving.current[0]!.x).toBeCloseTo(100, 1)
  })
})

// F4023: an item config key set to undefined replaced the defaultConfig value
describe('useSprings: an undefined item config key inherits defaultConfig', () => {
  it('follows the defaultConfig spring for stiffness/damping: undefined', async () => {
    const defaultConfig = { stiffness: 400, damping: 40 }
    const item = (config?: { stiffness?: number; damping?: number }) => () => ({
      values: { x: 100 },
      from: { x: 0 },
      ...(config ? { config } : {}),
    })
    // Run side by side on the same frames
    const { result } = renderHook(() => [
      useSprings(1, item(), defaultConfig)[0]!.x,
      useSprings(1, item({ stiffness: 100 }), defaultConfig)[0]!.x,
      useSprings(1, item({ stiffness: undefined, damping: undefined }), defaultConfig)[0]!.x,
    ])
    const traces: number[][] = [[], [], []]
    for (let i = 0; i < 6; i++) {
      await act(async () => clock.advance(16))
      result.current.forEach((x, t) => traces[t]!.push(Number(x.toFixed(6))))
    }
    const [control, other, undefinedKeys] = traces
    expect(other).not.toEqual(control)
    expect(undefinedKeys).toEqual(control)
  })
})

describe('useTrail', () => {
  it('returns exactly `count` items after count decreases', async () => {
    const { result, rerender } = renderHook(({ count }) => useTrail(count, { opacity: 1 }), {
      initialProps: { count: 3 },
    })
    expect(result.current).toHaveLength(3)
    rerender({ count: 1 })
    await wait(20)
    expect(result.current).toHaveLength(1)
  })

  it('returns exactly `count` items after count increases', async () => {
    const { result, rerender } = renderHook(({ count }) => useTrail(count, { opacity: 1 }), {
      initialProps: { count: 1 },
    })
    rerender({ count: 3 })
    await wait(20)
    expect(result.current).toHaveLength(3)
    expect(result.current[2]).toEqual({ opacity: 1 })
  })
})

describe('useSpringState', () => {
  it('calls the latest onChange callback (no stale closure)', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { result, rerender } = renderHook(
      ({ onChange }) => useSpringState(0, { stiffness: 1000, damping: 100, onChange }),
      { initialProps: { onChange: first } }
    )
    rerender({ onChange: second })
    act(() => result.current[1](10))
    await wait(100)
    expect(second).toHaveBeenCalled()
    expect(first).not.toHaveBeenCalled()
  })
})
