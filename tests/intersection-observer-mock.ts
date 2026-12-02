/**
 * IntersectionObserver test double that follows the spec's notification rules
 * (installed globally by tests/setup.ts).
 *
 * - Every target has a visible ratio (0-1). By default it is 1: fully visible.
 * - `observe()` delivers one entry with the target's current state, like the
 *   initial notification of a real observer. (Real observers deliver it
 *   asynchronously; it is synchronous here so tests don't need to flush.)
 * - `setIntersectionRatio()` changes the ratio and delivers an entry to every
 *   observer whose threshold index changed, i.e. only when a threshold is
 *   crossed (threshold 0 counts as crossed between 0 and any visible part).
 * - `isIntersecting` is true whenever any part is visible, also below the
 *   observer's threshold, as in browsers.
 */

let defaultRatio = 1
const ratios = new WeakMap<Element, number>()
const observers = new Set<SpecIntersectionObserver>()

const ratioOf = (target: Element): number => ratios.get(target) ?? defaultRatio

const rect = (height: number): DOMRectReadOnly =>
  ({
    top: 0,
    left: 0,
    bottom: height,
    right: 100,
    width: 100,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }) as DOMRectReadOnly

export class SpecIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null
  readonly rootMargin: string
  readonly thresholds: ReadonlyArray<number>
  private readonly callback: IntersectionObserverCallback
  /** Observed targets and the threshold index of their last notification */
  private readonly targets = new Map<Element, number>()

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.callback = callback
    this.root = options.root ?? null
    this.rootMargin = options.rootMargin ?? '0px'
    const threshold = options.threshold ?? 0
    const list = Array.isArray(threshold) ? [...threshold] : [threshold]
    for (const value of list) {
      if (!(value >= 0 && value <= 1)) {
        throw new RangeError('Threshold values must be numbers between 0 and 1')
      }
    }
    this.thresholds = list.sort((a, b) => a - b)
  }

  private thresholdIndex(ratio: number): number {
    return this.thresholds.filter((t) => (t === 0 ? ratio > 0 : ratio >= t)).length
  }

  private deliver(target: Element): void {
    const ratio = ratioOf(target)
    const entry = {
      isIntersecting: ratio > 0,
      intersectionRatio: ratio,
      boundingClientRect: rect(100),
      intersectionRect: rect(100 * ratio),
      rootBounds: null,
      target,
      time: performance.now(),
    } as IntersectionObserverEntry
    this.callback([entry], this)
  }

  observe(target: Element): void {
    if (this.targets.has(target)) return
    observers.add(this)
    this.targets.set(target, this.thresholdIndex(ratioOf(target)))
    this.deliver(target)
  }

  /** Deliver entries for targets that crossed a threshold */
  notify(): void {
    for (const [target, last] of [...this.targets]) {
      const index = this.thresholdIndex(ratioOf(target))
      if (index === last || !this.targets.has(target)) continue
      this.targets.set(target, index)
      this.deliver(target)
    }
  }

  unobserve(target: Element): void {
    this.targets.delete(target)
    if (this.targets.size === 0) observers.delete(this)
  }

  disconnect(): void {
    this.targets.clear()
    observers.delete(this)
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

/**
 * Set the visible ratio (0-1) of one target, or of every target without its
 * own ratio, and notify observers whose threshold was crossed. Wrap in
 * `act()` when React state updates follow.
 */
export function setIntersectionRatio(ratio: number, target?: Element): void {
  if (target) ratios.set(target, ratio)
  else defaultRatio = ratio
  for (const observer of [...observers]) observer.notify()
}

/** Back to the defaults: every target fully visible, no live observers */
export function resetIntersectionObserverMock(): void {
  defaultRatio = 1
  observers.clear()
}
