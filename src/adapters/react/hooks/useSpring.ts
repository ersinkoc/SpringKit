import { useEffect, useMemo, useReducer, useRef, useState, useCallback } from 'react'
import { createSpringGroup } from '@oxog/springkit'
import type { SpringConfig, SpringGroup } from '@oxog/springkit'
import { useDestroyOnUnmount } from './useDestroyOnUnmount.js'

/**
 * Animated values type
 */
export type AnimatedValues<T extends Record<string, number>> = {
  [K in keyof T]: number
}

/**
 * Deep equality check for objects
 */
function shallowEqual<T extends Record<string, number>>(a: T, b: T): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (a[key] !== b[key]) return false
  }
  return true
}

/**
 * Hook for animating multiple values with springs
 *
 * @param values - Target values object
 * @param config - Spring configuration
 * @returns Current animated values
 *
 * @example
 * ```tsx
 * function Box() {
 *   const [isOpen, setIsOpen] = useState(false)
 *
 *   const style = useSpring({
 *     width: isOpen ? 300 : 100,
 *     height: isOpen ? 200 : 100,
 *     opacity: isOpen ? 1 : 0.5,
 *   }, {
 *     stiffness: 100,
 *     damping: 10,
 *   })
 *
 *   return (
 *     <div
 *       onClick={() => setIsOpen(!isOpen)}
 *       style={{
 *         width: style.width,
 *         height: style.height,
 *         opacity: style.opacity,
 *       }}
 *     />
 *   )
 * }
 * ```
 */
export function useSpring<T extends Record<string, number>>(
  values: T,
  config: Partial<SpringConfig> = {}
): AnimatedValues<T> {
  const springRef = useRef<SpringGroup<T> | null>(null)
  const isMounted = useRef(false)
  const configRef = useRef(config)
  const prevValuesRef = useRef<T>(values)
  const [, forceRender] = useReducer((n: number) => n + 1, 0)

  // Keep config ref updated
  configRef.current = config

  // Initialize spring group with ACTUAL initial values (not 0)
  // Check isDestroyed() for React StrictMode compatibility
  if (!springRef.current || springRef.current.isDestroyed()) {
    springRef.current = createSpringGroup(values, config)
    prevValuesRef.current = values
  }

  // Get initial values from spring (not from props)
  // This ensures we sync with spring's actual current state
  const getSpringValues = useCallback(() => {
    const spring = springRef.current
    if (!spring) return values

    // Get all current values from spring
    return spring.get()
    // Intentionally excludes 'values' from deps - we want to capture initial value only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Initialize state from spring's actual values
  const [currentValues, setCurrentValues] = useState<T>(getSpringValues)

  // Subscribe to spring updates and sync with React state (again when the
  // group is recreated, e.g. after a hidden <Activity> destroyed it)
  const springGroup = springRef.current
  useEffect(() => {
    isMounted.current = true
    const spring = springGroup
    if (!spring) return

    // Subscribe to spring updates
    const unsubscribe = spring.subscribe((newValues) => {
      if (isMounted.current) {
        setCurrentValues(newValues)
      }
    })

    return () => {
      isMounted.current = false
      unsubscribe()
    }
  }, [springGroup])

  // Update spring when values actually change (not just reference)
  useEffect(() => {
    const spring = springRef.current
    if (!spring) return

    // Only update if values actually changed
    if (!shallowEqual(values, prevValuesRef.current)) {
      prevValuesRef.current = values
      const current = spring.get() as Record<string, number>
      const added = Object.keys(values).filter((key) => !(key in current))
      if (added.length > 0) {
        // A group has a fixed key set: continue from where the existing keys
        // are, start the new keys at their target, and re-subscribe (render)
        const start: Record<string, number> = { ...current }
        for (const key of added) start[key] = values[key] as number
        spring.destroy()
        const next = createSpringGroup(start as T, configRef.current)
        springRef.current = next
        next.set(values, configRef.current)
        forceRender()
        return
      }
      spring.set(values, configRef.current)
    }
  })

  // Cleanup on unmount: destroy spring to prevent memory leaks
  // (deferred so StrictMode's simulated remount keeps the same live instance)
  useDestroyOnUnmount(() => {
    springRef.current?.destroy()
    springRef.current = null
  })

  // The group keeps keys that are no longer passed (its key set is fixed):
  // return only the current keys
  const keysSignature = Object.keys(values).join('\u0000')
  return useMemo(() => {
    const keys = keysSignature === '' ? [] : keysSignature.split('\u0000')
    if (Object.keys(currentValues).every((key) => keys.includes(key))) return currentValues
    const visible: Record<string, number> = {}
    for (const key of keys) {
      if (key in currentValues) visible[key] = currentValues[key] as number
    }
    return visible as T
  }, [currentValues, keysSignature])
}
