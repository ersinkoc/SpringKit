import { useRef, useCallback, useEffect } from 'react'
import { createSpringValue, delay as animationDelay } from '@oxog/springkit'
import type { SpringConfig } from '@oxog/springkit'
import type { ElementRefObject } from '../utils/refs.js'

const TRANSFORM_DEFAULTS: Record<string, number> = {
  x: 0,
  y: 0,
  z: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  rotate: 0,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0,
}

/**
 * Starting value for a property that hasn't been animated yet: the identity
 * for transform shorthands (scale starts at 1, not 0) and the element's
 * computed style for everything else (e.g. its current opacity or width).
 */
function readInitialValue(element: HTMLElement | null, property: string): number {
  const transformDefault = TRANSFORM_DEFAULTS[property]
  if (transformDefault !== undefined) return transformDefault
  if (element && typeof getComputedStyle === 'function') {
    const computed = parseFloat(
      getComputedStyle(element).getPropertyValue(
        property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
      )
    )
    if (Number.isFinite(computed)) return computed
  }
  return property === 'opacity' ? 1 : 0
}

/**
 * Animation target - either a CSS property object or a keyframe array
 */
export interface AnimationTarget {
  [property: string]: number | number[]
}

/**
 * Animation options for useAnimate
 */
export interface AnimateOptions {
  /** Spring configuration */
  config?: SpringConfig
  /** Delay before animation starts (ms) */
  delay?: number
  /** Callback when animation completes */
  onComplete?: () => void
}

/**
 * Animate function returned by useAnimate
 */
export type AnimateFunction = (target: AnimationTarget, options?: AnimateOptions) => Promise<void>

/**
 * Animation controls for managing animations
 */
export interface AnimationControls {
  /** Stop all running animations */
  stop: () => void
  /** Get current value of a property */
  get: (property: string) => number | undefined
  /** Check if any animation is running */
  isAnimating: () => boolean
}

/**
 * Return type of useAnimate hook
 */
export type UseAnimateReturn<T extends HTMLElement = HTMLElement> = [
  ElementRefObject<T>,
  AnimateFunction,
  AnimationControls,
]

/**
 * Imperative animation hook for programmatic control.
 * Returns a ref to attach to elements and an animate function.
 *
 * @example Basic usage
 * ```tsx
 * function Component() {
 *   const [scope, animate, controls] = useAnimate<HTMLDivElement>()
 *
 *   const handleClick = async () => {
 *     await animate({ opacity: 1, x: 100 })
 *     await animate({ scale: 1.2 })
 *     await animate({ scale: 1, opacity: 0.5 })
 *   }
 *
 *   return (
 *     <div ref={scope} onClick={handleClick}>
 *       Animate me
 *     </div>
 *   )
 * }
 * ```
 *
 * @example With options
 * ```tsx
 * const [scope, animate] = useAnimate()
 *
 * await animate(
 *   { x: 200, rotation: 45 },
 *   { config: { stiffness: 300, damping: 20 }, delay: 100 }
 * )
 * ```
 *
 * @example Element type (for the `ref` prop of a specific element)
 * ```tsx
 * const [scope, animate] = useAnimate<HTMLButtonElement>()
 * return <button ref={scope} onClick={() => animate({ scale: 1.1 })} />
 * ```
 *
 * @example Keyframe animation
 * ```tsx
 * const [scope, animate] = useAnimate()
 *
 * // Animate through multiple values
 * await animate({ opacity: [0, 1, 0.5, 1] })
 * ```
 */
export function useAnimate<T extends HTMLElement = HTMLElement>(): UseAnimateReturn<T> {
  const scopeRef = useRef<T | null>(null)
  const springsRef = useRef<Map<string, ReturnType<typeof createSpringValue>>>(new Map())
  const valuesRef = useRef<Map<string, number>>(new Map())
  const isAnimatingRef = useRef(false)
  // Number of animate() calls currently running (isAnimating = any running)
  const activeRunsRef = useRef(0)
  // Bumped by controls.stop(): runs started before it must not continue
  // with their remaining keyframes or report completion
  const stopGenRef = useRef(0)
  const cleanupRef = useRef<(() => void)[]>([])
  // Track RAF IDs and timeouts for proper cleanup
  const rafIdsRef = useRef<Set<number>>(new Set())
  // Pending `delay`s (cancel functions); they run in animation time
  const timeoutIdsRef = useRef<Set<() => void>>(new Set())
  const isDestroyedRef = useRef(false)
  // Resolvers of pending animate() promises; settled on unmount, otherwise
  // cancelling their RAF/timeouts would leave `await animate()` hanging forever
  const pendingResolversRef = useRef<Set<() => void>>(new Set())

  // Create a promise whose resolver is tracked for unmount
  const trackedPromise = useCallback((executor: (done: () => void) => void) => {
    return new Promise<void>((resolve) => {
      const done = () => {
        pendingResolversRef.current.delete(done)
        resolve()
      }
      pendingResolversRef.current.add(done)
      executor(done)
    })
  }, [])

  // Reset destroyed flag on mount (handles React StrictMode remount)
  useEffect(() => {
    isDestroyedRef.current = false
  }, [])

  // Map CSS property names to transform functions (reserved for future use)
  const _getPropertyStyle = useCallback((_property: string, _value: number): string | null => {
    return null // Direct style property
  }, [])

  const applyStyles = useCallback(() => {
    const element = scopeRef.current
    if (!element) return

    const transforms: string[] = []
    const styles: Record<string, string> = {}

    valuesRef.current.forEach((value, property) => {
      switch (property) {
        case 'x':
          transforms.push(`translateX(${value}px)`)
          break
        case 'y':
          transforms.push(`translateY(${value}px)`)
          break
        case 'z':
          transforms.push(`translateZ(${value}px)`)
          break
        case 'scale':
          transforms.push(`scale(${value})`)
          break
        case 'scaleX':
          transforms.push(`scaleX(${value})`)
          break
        case 'scaleY':
          transforms.push(`scaleY(${value})`)
          break
        case 'rotate':
        case 'rotateZ':
          transforms.push(`rotate(${value}deg)`)
          break
        case 'rotateX':
          transforms.push(`rotateX(${value}deg)`)
          break
        case 'rotateY':
          transforms.push(`rotateY(${value}deg)`)
          break
        case 'opacity':
          styles.opacity = String(value)
          break
        default:
          // Assume pixel values for other properties
          styles[property] = `${value}px`
      }
    })

    if (transforms.length > 0) {
      element.style.transform = transforms.join(' ')
    }

    Object.entries(styles).forEach(([prop, val]) => {
      element.style.setProperty(prop, val)
    })
  }, [])

  const animate: AnimateFunction = useCallback(
    async (target, options = {}) => {
      const { config = {}, delay = 0, onComplete } = options
      let running = false
      // Captured before the delay: a controls.stop() during it cancels this run
      const stopGen = stopGenRef.current

      try {
        if (delay > 0) {
          await trackedPromise((resolve) => {
            const cancel = animationDelay(delay, () => {
              timeoutIdsRef.current.delete(cancel)
              resolve()
            })
            timeoutIdsRef.current.add(cancel)
          })
        }

        // Check if destroyed or stopped during delay
        if (isDestroyedRef.current || stopGenRef.current !== stopGen) return

        activeRunsRef.current++
        running = true
        isAnimatingRef.current = true

        const promises: Promise<void>[] = []

        for (const [property, value] of Object.entries(target)) {
          const targetValues = Array.isArray(value) ? value : [value]

          // Animate through each value in sequence
          let animationPromise = Promise.resolve()

          for (const targetValue of targetValues) {
            animationPromise = animationPromise.then(() => {
              return trackedPromise((resolve) => {
                // Early exit if destroyed or stopped by controls.stop()
                if (isDestroyedRef.current || stopGenRef.current !== stopGen) {
                  resolve()
                  return
                }

                try {
                  // Get or create spring for this property
                  let spring = springsRef.current.get(property)

                  if (!spring) {
                    spring = createSpringValue(
                      valuesRef.current.get(property) ??
                        readInitialValue(scopeRef.current, property),
                      config
                    )
                    springsRef.current.set(property, spring)

                    const unsubscribe = spring.subscribe((v) => {
                      if (!isDestroyedRef.current) {
                        valuesRef.current.set(property, v)
                        applyStyles()
                      }
                    })

                    cleanupRef.current.push(unsubscribe)
                  }

                  // Update config if provided
                  if (config.stiffness || config.damping || config.mass) {
                    spring.setConfig(config)
                  }

                  spring.set(targetValue)

                  // Wait for animation to complete with tracked RAF
                  let rafId: number | null = null
                  const checkComplete = () => {
                    // Clear previous RAF ID from tracking
                    if (rafId !== null) {
                      rafIdsRef.current.delete(rafId)
                    }

                    // If destroyed or animation complete, resolve
                    if (isDestroyedRef.current || !spring || !spring.isAnimating()) {
                      resolve()
                    } else {
                      rafId = requestAnimationFrame(checkComplete)
                      rafIdsRef.current.add(rafId)
                    }
                  }

                  // Initial check after one frame
                  rafId = requestAnimationFrame(checkComplete)
                  rafIdsRef.current.add(rafId)
                } catch (error) {
                  // If animation fails, log error and resolve anyway to prevent hanging
                  console.error('[SpringKit] Animation failed:', error)
                  resolve()
                }
              })
            })
          }

          promises.push(animationPromise)
        }

        await Promise.all(promises)

        running = false
        activeRunsRef.current--
        isAnimatingRef.current = activeRunsRef.current > 0

        if (!isDestroyedRef.current && stopGenRef.current === stopGen) {
          onComplete?.()
        }
      } catch (error) {
        // Log error and ensure animating flag is reset
        console.error('[SpringKit] animate() error:', error)
        if (running) {
          activeRunsRef.current--
        }
        isAnimatingRef.current = activeRunsRef.current > 0
      }
    },
    [applyStyles, trackedPromise]
  )

  const controls: AnimationControls = {
    stop: useCallback(() => {
      stopGenRef.current++
      springsRef.current.forEach((spring) => {
        spring.stop()
      })
      isAnimatingRef.current = false
    }, []),

    get: useCallback((property: string) => {
      return valuesRef.current.get(property)
    }, []),

    isAnimating: useCallback(() => {
      return isAnimatingRef.current
    }, []),
  }

  // Cleanup on unmount: destroy springs to prevent memory leaks
  useEffect(() => {
    const rafIds = rafIdsRef.current
    const timeoutIds = timeoutIdsRef.current
    const cleanup = cleanupRef.current
    const springs = springsRef.current
    const pendingResolvers = pendingResolversRef.current

    return () => {
      // Mark as destroyed to prevent further updates
      isDestroyedRef.current = true

      // Cancel all pending RAF callbacks
      rafIds.forEach((id) => cancelAnimationFrame(id))
      rafIds.clear()

      // Clear all pending timeouts
      timeoutIds.forEach((cancel) => cancel())
      timeoutIds.clear()

      // Run cleanup functions
      cleanup.forEach((c) => c())

      // Destroy springs to prevent memory leaks
      springs.forEach((spring) => spring.destroy())
      springs.clear()

      // Settle pending animate() promises (their RAF/timeouts were cancelled)
      Array.from(pendingResolvers).forEach((resolve) => resolve())
      pendingResolvers.clear()
    }
  }, [])

  return [scopeRef as ElementRefObject<T>, animate, controls]
}
