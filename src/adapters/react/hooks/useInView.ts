import { useState, useRef, useEffect, useCallback, type RefObject } from 'react'
import { isBrowser } from '../utils/ssr.js'
import type { ElementRefObject } from '../utils/refs.js'
import { useElementEffect } from './useElementEffect.js'

function hasIntersectionObserver(): boolean {
  return typeof IntersectionObserver !== 'undefined'
}

/**
 * IntersectionObserver threshold for an `amount`. Numbers are clamped to 0-1
 * (the observer throws a RangeError outside that range, which would unmount
 * the whole tree from inside an effect); NaN / non-numbers use `fallback`.
 */
export function amountToThreshold(amount: unknown, fallback: number): number {
  if (amount === 'some') return 0
  if (amount === 'all') return 1
  if (typeof amount !== 'number' || Number.isNaN(amount)) return fallback
  return Math.min(1, Math.max(0, amount))
}

/**
 * Whether an entry shows at least `threshold` of the element. The browser
 * sets `isIntersecting` whenever the element touches the root, also below the
 * threshold (the first notification after observe(), and when the visible
 * part drops back under the threshold), so the ratio has to be checked too.
 */
export function meetsInViewAmount(entry: IntersectionObserverEntry, threshold: number): boolean {
  return entry.isIntersecting && entry.intersectionRatio >= threshold
}

/**
 * Entries are batched oldest-first, so the LAST one is the current state.
 * `preferIntersecting` (used with `once` / enter callbacks) picks the latest
 * entry that was in view instead: the element did enter in this batch.
 */
function pickEntry(
  entries: IntersectionObserverEntry[],
  preferIntersecting: boolean,
  threshold: number
): IntersectionObserverEntry | undefined {
  if (preferIntersecting) {
    for (let i = entries.length - 1; i >= 0; i--) {
      const candidate = entries[i]
      if (candidate && meetsInViewAmount(candidate, threshold)) return candidate
    }
  }
  return entries[entries.length - 1]
}

export interface UseInViewOptions {
  /**
   * Only trigger once when element enters viewport
   * @default false
   */
  once?: boolean

  /**
   * How much of the element should be visible
   * - 'some': Any part visible (default)
   * - 'all': Entire element visible
   * - number: Percentage (0-1)
   * @default 'some'
   */
  amount?: 'some' | 'all' | number

  /**
   * Margin around the root (viewport)
   * Same format as CSS margin: "10px" or "10px 20px" etc.
   * @default "0px"
   */
  margin?: string

  /**
   * Root element for intersection (null = viewport)
   */
  root?: RefObject<Element | null>
}

export interface UseInViewReturn<T extends Element = HTMLElement> {
  /** Ref to attach to the target element */
  ref: ElementRefObject<T>
  /** Whether the element is currently in view */
  inView: boolean
  /** IntersectionObserverEntry for advanced usage */
  entry?: IntersectionObserverEntry
}

/**
 * Detect when an element enters/exits the viewport
 *
 * SSR-safe: Returns false on server, activates on client.
 *
 * @example Basic usage
 * ```tsx
 * function AnimatedBox() {
 *   const { ref, inView } = useInView<HTMLDivElement>()
 *
 *   return (
 *     <div
 *       ref={ref}
 *       style={{ opacity: inView ? 1 : 0 }}
 *     >
 *       I fade in when visible
 *     </div>
 *   )
 * }
 * ```
 *
 * @example Trigger once
 * ```tsx
 * function LazyLoad() {
 *   const { ref, inView } = useInView<HTMLDivElement>({ once: true })
 *
 *   return (
 *     <div ref={ref}>
 *       {inView && <ExpensiveComponent />}
 *     </div>
 *   )
 * }
 * ```
 *
 * @example Element type (for the `ref` prop of a specific element)
 * ```tsx
 * const { ref, inView } = useInView<HTMLDivElement>()
 * return <div ref={ref} />
 * ```
 *
 * @example With amount threshold
 * ```tsx
 * function FullyVisible() {
 *   const { ref, inView } = useInView({ amount: 'all' })
 *   // or amount: 0.5 for 50% visible
 * }
 * ```
 */
export function useInView<T extends Element = HTMLElement>(
  options: UseInViewOptions = {}
): UseInViewReturn<T> {
  const { once = false, amount = 'some', margin = '0px', root } = options

  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(false)
  const [entry, setEntry] = useState<IntersectionObserverEntry | undefined>()
  const hasTriggered = useRef(false)

  // Re-attaches when the observed element (or root) changes - including an
  // element that mounts after the hook first ran (conditional rendering)
  useElementEffect(
    () => {
      // SSR safety
      if (!isBrowser) return

      const element = ref.current
      if (!element) return

      // Skip if already triggered with once option
      if (once && hasTriggered.current) return

      // No IntersectionObserver (old browsers / some WebViews): treat the element
      // as visible rather than throwing, so in-view gated content still appears
      if (!hasIntersectionObserver()) {
        hasTriggered.current = true
        setInView(true)
        return
      }

      const threshold = amountToThreshold(amount, 0)

      const observer = new IntersectionObserver(
        (entries) => {
          const observerEntry = pickEntry(entries, once, threshold)

          if (observerEntry) {
            const isIntersecting = meetsInViewAmount(observerEntry, threshold)

            setEntry(observerEntry)
            setInView(isIntersecting)

            if (isIntersecting && once) {
              hasTriggered.current = true
              observer.disconnect()
            }
          }
        },
        {
          root: root?.current ?? null,
          rootMargin: margin,
          threshold,
        }
      )

      observer.observe(element)

      return () => {
        observer.disconnect()
      }
    },
    () => [ref.current, root?.current ?? null, once, amount, margin]
  )

  return { ref: ref as ElementRefObject<T>, inView, entry }
}

/**
 * Create an InView trigger with a callback
 *
 * @example
 * ```tsx
 * function LazyImage({ src }) {
 *   const [loaded, setLoaded] = useState(false)
 *   const ref = useInViewCallback<HTMLDivElement>(() => setLoaded(true), { once: true })
 *
 *   return (
 *     <div ref={ref}>
 *       {loaded ? <img src={src} /> : <Placeholder />}
 *     </div>
 *   )
 * }
 * ```
 */
export function useInViewCallback<T extends Element = HTMLElement>(
  callback: (entry: IntersectionObserverEntry) => void,
  options: UseInViewOptions = {}
): ElementRefObject<T> {
  const ref = useRef<T | null>(null)
  const callbackRef = useRef(callback)
  const hasTriggered = useRef(false)

  // Keep callback ref updated
  callbackRef.current = callback

  const { once = false, amount = 'some', margin = '0px', root } = options

  // Re-attaches when the observed element (or root) changes - including an
  // element that mounts after the hook first ran (conditional rendering)
  useElementEffect(
    () => {
      if (!isBrowser) return

      const element = ref.current
      if (!element) return

      if (once && hasTriggered.current) return
      if (!hasIntersectionObserver()) return

      const threshold = amountToThreshold(amount, 0)

      const observer = new IntersectionObserver(
        (entries) => {
          const entry = pickEntry(entries, true, threshold)

          if (entry && meetsInViewAmount(entry, threshold)) {
            callbackRef.current(entry)

            if (once) {
              hasTriggered.current = true
              observer.disconnect()
            }
          }
        },
        {
          root: root?.current ?? null,
          rootMargin: margin,
          threshold,
        }
      )

      observer.observe(element)

      return () => observer.disconnect()
    },
    () => [ref.current, root?.current ?? null, once, amount, margin]
  )

  return ref as ElementRefObject<T>
}

/**
 * Track multiple elements' visibility
 *
 * @example
 * ```tsx
 * function AnimatedList({ items }) {
 *   const { setRef, getInView } = useInViewMultiple({ stagger: 100 })
 *
 *   return (
 *     <ul>
 *       {items.map((item, i) => (
 *         <li
 *           key={item.id}
 *           ref={(el) => setRef(item.id, el)}
 *           style={{ opacity: getInView(item.id) ? 1 : 0 }}
 *         >
 *           {item.text}
 *         </li>
 *       ))}
 *     </ul>
 *   )
 * }
 * ```
 */
export function useInViewMultiple(options: UseInViewOptions = {}) {
  const elementsRef = useRef<Map<string, HTMLElement>>(new Map())
  const [inViewMap, setInViewMap] = useState<Map<string, boolean>>(new Map())
  const observerRef = useRef<IntersectionObserver | null>(null)
  // Elements whose ref was detached; removed for real in a microtask unless the
  // same id is re-attached first (inline ref callbacks detach/attach every render)
  const detachedRef = useRef<Map<string, HTMLElement>>(new Map())
  // Ids that already entered the viewport while `once` is enabled
  const triggeredRef = useRef<Set<string>>(new Set())

  const { once = false, amount = 'some', margin = '0px', root } = options
  const onceRef = useRef(once)
  onceRef.current = once

  useEffect(() => {
    if (!isBrowser || !hasIntersectionObserver()) return

    const threshold = amountToThreshold(amount, 0)

    const observer = new IntersectionObserver(
      (entries) => {
        const updates: Array<[string, boolean]> = []

        entries.forEach((entry) => {
          const id = (entry.target as HTMLElement).dataset.inviewId
          if (!id) return
          const isInView = meetsInViewAmount(entry, threshold)
          // With `once`, a later "left" entry of the same batch must not undo the enter
          if (once && !isInView && triggeredRef.current.has(id)) return
          updates.push([id, isInView])

          if (isInView && once) {
            triggeredRef.current.add(id)
            observer.unobserve(entry.target)
          }
        })

        if (updates.length === 0) return

        setInViewMap((prev) => {
          // Keep the same Map when nothing changed to avoid needless re-renders
          if (updates.every(([id, value]) => prev.get(id) === value)) return prev
          const next = new Map(prev)
          updates.forEach(([id, value]) => next.set(id, value))
          return next
        })
      },
      {
        root: root?.current ?? null,
        rootMargin: margin,
        threshold,
      }
    )
    observerRef.current = observer

    // Observe all registered elements
    elementsRef.current.forEach((element, id) => {
      if (once && triggeredRef.current.has(id)) return
      observer.observe(element)
    })

    return () => {
      observer.disconnect()
      if (observerRef.current === observer) {
        observerRef.current = null
      }
    }
  }, [once, amount, margin, root])

  const setRef = useCallback((id: string, element: HTMLElement | null) => {
    const elements = elementsRef.current
    const detached = detachedRef.current

    if (element) {
      // Re-attached within the same commit: keep the existing observation
      const pending = detached.get(id)
      if (pending !== undefined) {
        detached.delete(id)
        if (pending === element) {
          elements.set(id, element)
          return
        }
        observerRef.current?.unobserve(pending)
      }

      const existing = elements.get(id)
      if (existing === element) return
      if (existing) observerRef.current?.unobserve(existing)

      element.dataset.inviewId = id
      elements.set(id, element)
      if (!(onceRef.current && triggeredRef.current.has(id))) {
        observerRef.current?.observe(element)
      }
      return
    }

    const existing = elements.get(id)
    if (!existing) return
    elements.delete(id)
    detached.set(id, existing)

    queueMicrotask(() => {
      // Re-attached (or replaced) in the meantime
      if (detached.get(id) !== existing) return
      detached.delete(id)
      observerRef.current?.unobserve(existing)
      // Also remove from inViewMap to prevent memory leak
      setInViewMap((prev) => {
        if (!prev.has(id)) return prev
        const next = new Map(prev)
        next.delete(id)
        return next
      })
    })
  }, [])

  const getInView = (id: string): boolean => {
    return inViewMap.get(id) ?? false
  }

  return { setRef, getInView, inViewMap }
}
