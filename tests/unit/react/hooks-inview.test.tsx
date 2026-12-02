/**
 * Regression tests for useInView hooks
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import {
  useInView,
  useInViewCallback,
  useInViewMultiple,
} from '../../../src/adapters/react/hooks/useInView'
import { Animated } from '../../../src/adapters/react/components/Animated'
import { installTestClock } from '../../../src/testing'
import { SpecIntersectionObserver, setIntersectionRatio } from '../../intersection-observer-mock'

// IntersectionObserver that reports every observed element as intersecting,
// synchronously (other test files may replace the global mock)
class SyncIntersectionObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.callback(
      [
        {
          isIntersecting: true,
          intersectionRatio: 1,
          target,
        } as unknown as IntersectionObserverEntry,
      ],
      this as unknown as IntersectionObserver
    )
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', SyncIntersectionObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useInViewMultiple', () => {
  it('does not loop / flicker with the documented inline ref callback', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    let renders = 0
    let api!: ReturnType<typeof useInViewMultiple>
    function List() {
      renders++
      api = useInViewMultiple()
      return (
        <ul>
          {['a', 'b'].map((id) => (
            <li key={id} ref={(el) => api.setRef(id, el)}>
              {id}
            </li>
          ))}
        </ul>
      )
    }

    let thrown: unknown = null
    try {
      render(<List />)
      await act(async () => {
        await Promise.resolve()
      })
    } catch (e) {
      thrown = e
    }
    errors.mockRestore()

    expect(thrown).toBeNull()
    expect(renders).toBeLessThan(10)
    expect(api.getInView('a')).toBe(true)
    expect(api.getInView('b')).toBe(true)
  })

  it('removes an element from the map when it is really unmounted', async () => {
    let api!: ReturnType<typeof useInViewMultiple>
    function List({ ids }: { ids: string[] }) {
      api = useInViewMultiple()
      return (
        <ul>
          {ids.map((id) => (
            <li key={id} ref={(el) => api.setRef(id, el)}>
              {id}
            </li>
          ))}
        </ul>
      )
    }
    const { rerender } = render(<List ids={['a', 'b']} />)
    await act(async () => {
      await Promise.resolve()
    })
    rerender(<List ids={['a']} />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(api.inViewMap.has('b')).toBe(false)
    expect(api.getInView('a')).toBe(true)
  })
})

describe('in-view amount (F4010)', () => {
  // Shared spec-following mock (tests/intersection-observer-mock.ts):
  // `isIntersecting` is true whenever any part is visible, also below the
  // threshold, and entries only arrive when a threshold is crossed
  const setRatio = (ratio: number) =>
    act(() => {
      setIntersectionRatio(ratio)
    })

  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', SpecIntersectionObserver)
  })

  it('is not in view below the amount, and leaves when dropping under it', async () => {
    setIntersectionRatio(0.1)
    const state = { hook: false, callbacks: 0, multi: false }
    function Probe() {
      const { ref, inView } = useInView<HTMLDivElement>({ amount: 0.5 })
      state.hook = inView
      const callbackRef = useInViewCallback<HTMLDivElement>(() => state.callbacks++, {
        amount: 0.5,
      })
      const multiple = useInViewMultiple({ amount: 0.5 })
      state.multi = multiple.getInView('a')
      return (
        <>
          <div ref={ref} />
          <div ref={callbackRef} />
          <div ref={(el) => multiple.setRef('a', el)} />
        </>
      )
    }
    const { unmount } = render(<Probe />)
    expect(state).toEqual({ hook: false, callbacks: 0, multi: false })
    setRatio(0.6)
    expect(state).toEqual({ hook: true, callbacks: 1, multi: true })
    setRatio(0.4)
    expect(state).toEqual({ hook: false, callbacks: 1, multi: false })
    unmount()
  })

  it('Animated whileInView waits for the default amount (0.5)', async () => {
    setIntersectionRatio(0.1)
    const clock = installTestClock({ startTime: 0 })
    try {
      const { getByTestId, unmount } = render(
        <Animated.div
          data-testid="el"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          config={{ stiffness: 1000, damping: 100 }}
        />
      )
      const settle = async () => {
        for (let i = 0; i < 30; i++) {
          await act(async () => {
            clock.advance(16)
          })
        }
      }
      await settle()
      expect(parseFloat(getByTestId('el').style.opacity || '0')).toBeLessThan(0.01)
      setRatio(0.6)
      await settle()
      expect(parseFloat(getByTestId('el').style.opacity)).toBeGreaterThan(0.99)
      unmount()
    } finally {
      clock.uninstall()
    }
  })
})

describe('in-view amount outside 0-1 (F4014)', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', SpecIntersectionObserver)
  })

  function trace(amount: number, ratios: number[]) {
    setIntersectionRatio(ratios[0]!)
    let inView = false
    function Probe() {
      const result = useInView<HTMLDivElement>({ amount })
      inView = result.inView
      return <div ref={result.ref} />
    }
    const { unmount } = render(<Probe />)
    const out = [inView]
    for (const ratio of ratios.slice(1)) {
      act(() => {
        setIntersectionRatio(ratio)
      })
      out.push(inView)
    }
    unmount()
    return out
  }

  it('clamps the amount instead of throwing (NaN uses the default)', () => {
    expect(trace(1.5, [0.9, 1])).toEqual([false, true])
    expect(trace(-0.2, [0.01, 0])).toEqual([true, false])
    expect(trace(NaN, [0.01, 0])).toEqual([true, false])
  })

  it('Animated whileInView accepts an out-of-range amount', () => {
    expect(() =>
      render(<Animated.div whileInView={{ opacity: 1 }} viewport={{ amount: 2 }} />)
    ).not.toThrow()
  })
})
