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
  // Follows the IntersectionObserver spec: observe() delivers the current
  // state, later entries only when a threshold is crossed. `isIntersecting`
  // is true whenever any part is visible, also below the threshold.
  let ratio = 0
  const observers = new Set<SpecObserver>()
  class SpecObserver {
    thresholds: number[]
    targets = new Map<Element, number>()
    constructor(
      private callback: IntersectionObserverCallback,
      options: IntersectionObserverInit = {}
    ) {
      const t = options.threshold ?? 0
      this.thresholds = Array.isArray(t) ? t : [t]
      observers.add(this)
    }
    private index() {
      return this.thresholds.filter((t) => (t === 0 ? ratio > 0 : ratio >= t)).length
    }
    private deliver(target: Element) {
      this.callback(
        [
          {
            target,
            isIntersecting: ratio > 0,
            intersectionRatio: ratio,
          } as unknown as IntersectionObserverEntry,
        ],
        this as unknown as IntersectionObserver
      )
    }
    observe(target: Element) {
      this.targets.set(target, this.index())
      this.deliver(target)
    }
    notify() {
      for (const [target, last] of this.targets) {
        if (this.index() === last) continue
        this.targets.set(target, this.index())
        this.deliver(target)
      }
    }
    unobserve(target: Element) {
      this.targets.delete(target)
    }
    disconnect() {
      this.targets.clear()
      observers.delete(this)
    }
    takeRecords() {
      return []
    }
  }
  const setRatio = (next: number) =>
    act(() => {
      ratio = next
      for (const observer of [...observers]) observer.notify()
    })

  beforeEach(() => {
    observers.clear()
    vi.stubGlobal('IntersectionObserver', SpecObserver)
  })

  it('is not in view below the amount, and leaves when dropping under it', async () => {
    ratio = 0.1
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
    ratio = 0.1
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
