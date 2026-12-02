import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createParallax, createScrollTrigger } from '@oxog/springkit'
import { installTestClock, type TestClock } from '../../../src/testing'

describe('createParallax audit regressions (F501, F503)', () => {
  let clock: TestClock
  let ioCallback: IntersectionObserverCallback | null = null
  const RealIO = globalThis.IntersectionObserver
  const realHeight = window.innerHeight

  beforeEach(() => {
    clock = installTestClock()
    ioCallback = null
    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    } as unknown as typeof IntersectionObserver
  })

  afterEach(() => {
    clock.uninstall()
    globalThis.IntersectionObserver = RealIO
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: realHeight })
    document.body.textContent = ''
  })

  const entry = (isIntersecting: boolean) => ({ isIntersecting }) as IntersectionObserverEntry

  const makeElement = () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    el.getBoundingClientRect = () =>
      ({
        top: 100,
        bottom: 200,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 100,
        toJSON() {},
      }) as DOMRect
    return el
  }

  it('F501: applies the latest entry of a batched IntersectionObserver delivery', () => {
    const el = makeElement()
    const parallax = createParallax(el)

    // The element entered and left the viewport before the callback ran
    ioCallback!([entry(true), entry(false)], {} as IntersectionObserver)
    expect(parallax.getOffset()).toBe(0)

    // Scroll-driven updates stay off while the latest state is "out of view"
    window.dispatchEvent(new Event('scroll'))
    clock.advance(100)
    expect(parallax.getOffset()).toBe(0)

    // Left then entered: in view
    ioCallback!([entry(false), entry(true)], {} as IntersectionObserver)
    expect(parallax.getOffset()).not.toBe(0)
    parallax.destroy()
  })

  it('F503: keeps the offset finite when the viewport has no height', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 0 })
    const el = makeElement()
    const parallax = createParallax(el)
    ioCallback!([entry(true)], {} as IntersectionObserver)

    expect(parallax.getOffset()).toBe(0)
    expect(el.style.transform).not.toMatch(/NaN|Infinity/)
    parallax.destroy()
  })
})

describe('createScrollTrigger range boundaries (F4011)', () => {
  let clock: TestClock

  beforeEach(() => {
    clock = installTestClock({ startTime: 0 })
  })

  afterEach(() => {
    clock.uninstall()
    document.body.textContent = ''
  })

  function setup() {
    const wh = window.innerHeight
    const element = document.createElement('div')
    document.body.appendChild(element)
    let top = wh + 100 // below the viewport: progress 0
    element.getBoundingClientRect = () =>
      ({
        top,
        bottom: top + 200,
        left: 0,
        right: 100,
        width: 100,
        height: 200,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect
    const log: string[] = []
    const progress: number[] = []
    const trigger = createScrollTrigger(element, {
      onEnter: () => log.push('enter'),
      onLeave: () => log.push('leave'),
      onProgress: (info) => progress.push(info.progress),
    })
    clock.nextFrame()
    const scrollTo = (t: number) => {
      top = t
      window.dispatchEvent(new Event('scroll'))
      clock.nextFrame()
    }
    // progress 0.5: halfway through the (wh + 200)px range
    const middle = wh - (wh + 200) / 2
    return { wh, middle, scrollTo, log, progress, trigger }
  }

  it('reports the end of the range when leaving it (without scrub)', () => {
    const s = setup()
    s.scrollTo(s.middle)
    s.scrollTo(-500)
    expect(s.progress.at(-1)).toBe(1)
    s.scrollTo(s.middle)
    s.scrollTo(s.wh + 100)
    expect(s.progress.at(-1)).toBe(0)
    expect(s.log).toEqual(['enter', 'leave', 'enter', 'leave'])
    s.trigger.destroy()
  })

  it('enters and leaves when one frame jumps over the whole range', () => {
    const s = setup()
    s.scrollTo(-500)
    expect(s.log).toEqual(['enter', 'leave'])
    expect(s.progress).toEqual([1])
    s.scrollTo(s.wh + 100)
    expect(s.log).toEqual(['enter', 'leave', 'enter', 'leave'])
    expect(s.progress).toEqual([1, 0])
    s.trigger.destroy()
  })
})
