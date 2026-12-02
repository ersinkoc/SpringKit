import { useRef, useEffect, useState } from 'react'
import { type MotionValue, createMotionValue, type MotionValueOptions } from '@oxog/springkit'
import { useDestroyOnUnmount } from './useDestroyOnUnmount.js'

/**
 * Create a MotionValue that persists across renders
 *
 * Unlike useState, updating a MotionValue doesn't trigger re-renders.
 * This makes it perfect for high-frequency animations.
 *
 * @example
 * ```tsx
 * function DragBox() {
 *   const x = useMotionValue(0)
 *   const y = useMotionValue(0)
 *
 *   return (
 *     <div
 *       ref={(el) => {
 *         if (!el) return
 *         x.subscribe((v) => el.style.transform = `translateX(${v}px)`)
 *       }}
 *       onMouseMove={(e) => {
 *         x.set(e.clientX)
 *         y.set(e.clientY)
 *       }}
 *     />
 *   )
 * }
 * ```
 */
export function useMotionValue<T = number>(
  initialValue: T,
  options?: MotionValueOptions
): MotionValue<T> {
  const motionValueRef = useRef<MotionValue<T> | null>(null)

  // Create on first render only
  // Check isDestroyed() for React StrictMode compatibility
  if (motionValueRef.current === null || motionValueRef.current.isDestroyed()) {
    motionValueRef.current = createMotionValue(initialValue, options)
  }

  // Cleanup on unmount (deferred so StrictMode's simulated remount keeps it alive)
  useDestroyOnUnmount(() => {
    motionValueRef.current?.destroy()
  })

  return motionValueRef.current
}

/**
 * Subscribe to a MotionValue and trigger re-renders
 *
 * Use this when you need the value in render.
 * For most cases, prefer direct DOM updates via subscribe.
 *
 * Returns `T` for a `MotionValue<T>`, and `T | undefined` when the argument
 * may be `null` / `undefined` (no source: `undefined`).
 *
 * @example
 * ```tsx
 * function ValueDisplay({ motionValue }: { motionValue: MotionValue<number> }) {
 *   const value = useMotionValueState(motionValue) // number
 *   return <span>{value.toFixed(2)}</span>
 * }
 * ```
 */
export function useMotionValueState<T>(motionValue: MotionValue<T>): T
export function useMotionValueState<T>(
  motionValue: MotionValue<T> | null | undefined
): T | undefined
export function useMotionValueState<T>(
  motionValue: MotionValue<T> | null | undefined
): T | undefined {
  const [value, setValue] = useState<T | undefined>(() => motionValue?.get())

  useEffect(() => {
    if (!motionValue) {
      // No source (anymore): do not keep reporting the previous source's value
      setValue(undefined)
      return
    }

    // Sync initial value in case it changed between initial state and effect
    setValue(motionValue.get())

    const unsubscribe = motionValue.subscribe((newValue) => {
      setValue(newValue)
    })

    return unsubscribe
  }, [motionValue])

  return value
}

/**
 * Create a MotionValue that syncs with an external value
 *
 * Useful when you need a MotionValue that tracks a prop or state.
 *
 * @example
 * ```tsx
 * function AnimatedProgress({ progress }) {
 *   const motionProgress = useMotionValueSync(progress)
 *
 *   // motionProgress animates smoothly when progress prop changes
 *   return <ProgressBar motionValue={motionProgress} />
 * }
 * ```
 */
export function useMotionValueSync(
  externalValue: number,
  options?: MotionValueOptions
): MotionValue<number> {
  const motionValue = useMotionValue(externalValue, options)

  useEffect(() => {
    motionValue.set(externalValue)
  }, [externalValue, motionValue])

  return motionValue
}

/**
 * Create multiple MotionValues at once
 *
 * @example
 * ```tsx
 * function TransformBox() {
 *   const { x, y, scale, rotate } = useMotionValues({
 *     x: 0,
 *     y: 0,
 *     scale: 1,
 *     rotate: 0,
 *   })
 *
 *   // Each is an independent MotionValue
 *   x.set(100)
 *   scale.set(1.5)
 * }
 * ```
 */
export function useMotionValues<T extends Record<string, number>>(
  initialValues: T,
  options?: MotionValueOptions
): { [K in keyof T]: MotionValue<number> } {
  type ResultType = { [K in keyof T]: MotionValue<number> }
  const motionValuesRef = useRef<ResultType | null>(null)

  // Check for React StrictMode compatibility - recreate if any value is destroyed
  const needsRecreate =
    motionValuesRef.current === null ||
    Object.values(motionValuesRef.current).some((mv) => mv.isDestroyed())

  if (needsRecreate) {
    const values: Record<string, MotionValue<number>> = {}

    for (const key in initialValues) {
      if (Object.prototype.hasOwnProperty.call(initialValues, key)) {
        const value = initialValues[key]
        values[key] = createMotionValue(value as number, options)
      }
    }

    motionValuesRef.current = values as ResultType
  }

  useDestroyOnUnmount(() => {
    if (motionValuesRef.current) {
      const current = motionValuesRef.current
      for (const key in current) {
        if (Object.prototype.hasOwnProperty.call(current, key)) {
          current[key].destroy()
        }
      }
    }
  })

  // At this point, motionValuesRef.current is guaranteed to be non-null
  // because we recreate it in the if block above when it's null
  return motionValuesRef.current!
}
