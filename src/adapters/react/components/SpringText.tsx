/**
 * SpringText - Animated Text Components
 *
 * Unique SpringKit components for text animations.
 */

import * as React from 'react'
import { useRef, useEffect, useState, useMemo, memo } from 'react'
import { createSpringValue, delay } from '@oxog/springkit'
import type { SpringConfig } from '@oxog/springkit'
import { useStableSpringConfig } from '../utils/config.js'
import { useShouldReduceMotion } from '../utils/reducedMotion.js'

// ============ Text splitting ============

interface GraphemeSegmenter {
  segment(input: string): Iterable<{ segment: string }>
}

type GraphemeSegmenterConstructor = new (
  locales?: string,
  options?: { granularity: 'grapheme' }
) => GraphemeSegmenter

let graphemeSegmenter: GraphemeSegmenter | null | undefined

/**
 * Split a string into user-perceived characters (grapheme clusters), so emoji,
 * surrogate pairs and combining marks are never cut in half.
 * Falls back to code points when Intl.Segmenter is unavailable.
 */
function splitCharacters(text: string): string[] {
  if (graphemeSegmenter === undefined) {
    const Segmenter =
      typeof Intl !== 'undefined'
        ? (Intl as unknown as { Segmenter?: GraphemeSegmenterConstructor }).Segmenter
        : undefined
    graphemeSegmenter =
      typeof Segmenter === 'function' ? new Segmenter(undefined, { granularity: 'grapheme' }) : null
  }
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (part) => part.segment)
  }
  return Array.from(text)
}

function splitText(text: string, mode: 'characters' | 'words' | 'lines'): string[] {
  switch (mode) {
    case 'words':
      return text.split(/(\s+)/)
    case 'lines':
      return text.split('\n')
    case 'characters':
    default:
      return splitCharacters(text)
  }
}

const DEFAULT_TEXT_CONFIG: SpringConfig = { stiffness: 200, damping: 20 }

// ============ SpringText ============

export interface SpringTextProps {
  /** The text to display */
  children: string
  /** Animation mode */
  mode?: 'characters' | 'words' | 'lines'
  /** Stagger delay between elements (ms) */
  stagger?: number
  /** Animation direction */
  from?: 'left' | 'right' | 'top' | 'bottom' | 'center'
  /** Spring configuration */
  config?: SpringConfig
  /** Initial opacity */
  initialOpacity?: number
  /** Initial offset (px) */
  initialOffset?: number
  /** Whether to animate on mount */
  animateOnMount?: boolean
  /** Trigger animation (change to replay) */
  trigger?: unknown
  /** Callback when animation completes */
  onComplete?: () => void
  /** CSS class name */
  className?: string
  /** Inline styles */
  style?: React.CSSProperties
}

/**
 * Animated text with staggered character/word/line animations
 *
 * @example Character animation
 * ```tsx
 * <SpringText mode="characters" stagger={30}>
 *   Hello World
 * </SpringText>
 * ```
 *
 * @example Word animation from bottom
 * ```tsx
 * <SpringText
 *   mode="words"
 *   from="bottom"
 *   stagger={100}
 *   config={{ stiffness: 200, damping: 20 }}
 * >
 *   Welcome to SpringKit
 * </SpringText>
 * ```
 *
 * @example Trigger on state change
 * ```tsx
 * const [key, setKey] = useState(0)
 *
 * <SpringText trigger={key} mode="characters">
 *   {message}
 * </SpringText>
 *
 * <button onClick={() => setKey(k => k + 1)}>Replay</button>
 * ```
 */
export const SpringText = memo(function SpringText({
  children,
  mode = 'characters',
  stagger = 30,
  from = 'bottom',
  config: configProp,
  initialOpacity = 0,
  initialOffset = 20,
  animateOnMount = true,
  trigger,
  onComplete,
  className,
  style,
}: SpringTextProps) {
  const config = useStableSpringConfig(configProp, DEFAULT_TEXT_CONFIG)
  const reducedMotion = useShouldReduceMotion()

  // Split text during render so the text is present on first paint / SSR
  // (empty tokens, e.g. around leading/trailing whitespace in "words" mode,
  // have no content: they must not be animated nor delay the completion)
  const elements = useMemo(
    () => splitText(children, mode).filter((part) => part !== ''),
    [children, mode]
  )

  // Progress per element, tagged with the elements / trigger it belongs to: after
  // a text or trigger change the first render must not show the previous
  // progress (or a missing entry) before the effect below resets it
  const [progressState, setProgress] = useState<{
    source: string[]
    trigger: unknown
    values: number[]
  }>(() => ({
    source: elements,
    trigger,
    values: new Array<number>(elements.length).fill(animateOnMount ? 0 : 1),
  }))
  const triggerChangedSinceProgress = !Object.is(progressState.trigger, trigger)
  const animatedValues = reducedMotion
    ? new Array<number>(elements.length).fill(1)
    : progressState.source === elements && !triggerChangedSinceProgress
      ? progressState.values
      : new Array<number>(elements.length).fill(
          animateOnMount || triggerChangedSinceProgress ? 0 : 1
        )

  // Latest onComplete (an inline callback must not restart the animation)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  // Previous trigger value, to detect replay requests
  const prevTriggerRef = useRef(trigger)

  // Create and run animations
  useEffect(() => {
    const triggerChanged = !Object.is(prevTriggerRef.current, trigger)
    prevTriggerRef.current = trigger
    const shouldAnimate = animateOnMount || triggerChanged

    if (elements.length === 0) return

    // Without animation, show the text in its final state
    if (!shouldAnimate || reducedMotion) {
      setProgress({ source: elements, trigger, values: new Array<number>(elements.length).fill(1) })
      if (shouldAnimate && reducedMotion) {
        try {
          onCompleteRef.current?.()
        } catch (error) {
          console.error('[SpringKit]', error)
        }
      }
      return
    }

    let cancelled = false
    const cancelDelays = new Set<() => void>()
    let completed = 0

    setProgress({ source: elements, trigger, values: new Array<number>(elements.length).fill(0) })

    // Create new springs (each completes once: it is set to 1 a single time)
    const springs = elements.map((_, index) =>
      createSpringValue(0, {
        ...config,
        onUpdate: (value) => {
          if (cancelled) return
          setProgress((prev) => {
            if (prev.source !== elements) return prev
            const values = [...prev.values]
            values[index] = value
            return { ...prev, values }
          })
        },
        onComplete: () => {
          if (cancelled) return
          completed++
          if (completed === springs.length) {
            onCompleteRef.current?.()
          }
        },
      })
    )

    // Animate with stagger, in animation time (follows the time scale and
    // the test clock)
    springs.forEach((spring, index) => {
      const ms = index * stagger
      if (!(ms > 0)) {
        spring.set(1)
        return
      }
      const cancel = delay(ms, () => {
        cancelDelays.delete(cancel)
        if (cancelled) return
        spring.set(1)
      })
      cancelDelays.add(cancel)
    })

    return () => {
      cancelled = true
      cancelDelays.forEach((cancel) => cancel())
      springs.forEach((s) => s.destroy())
    }
  }, [elements, stagger, config, animateOnMount, trigger, reducedMotion])

  // Calculate transform based on direction
  const getTransform = (progress: number) => {
    const offset = (1 - progress) * initialOffset
    switch (from) {
      case 'left':
        return `translateX(${-offset}px)`
      case 'right':
        return `translateX(${offset}px)`
      case 'top':
        return `translateY(${-offset}px)`
      case 'bottom':
        return `translateY(${offset}px)`
      case 'center':
        return `scale(${0.5 + progress * 0.5})`
      default:
        return `translateY(${offset}px)`
    }
  }

  return (
    <span className={className} style={style}>
      {elements.map((element, index) => {
        const progress = animatedValues[index] ?? 0
        const opacity = initialOpacity + (1 - initialOpacity) * progress

        // Preserve whitespace
        if (element.match(/^\s+$/)) {
          return <span key={index}>{element}</span>
        }

        return (
          <span
            key={index}
            style={{
              display: 'inline-block',
              opacity,
              transform: getTransform(progress),
              whiteSpace: mode === 'lines' ? 'pre' : undefined,
            }}
          >
            {element}
          </span>
        )
      })}
    </span>
  )
})

// ============ SpringNumber ============

export interface SpringNumberProps {
  /** The number to display */
  value: number
  /** Number of decimal places */
  decimals?: number
  /** Format function */
  format?: (value: number) => string
  /** Spring configuration */
  config?: SpringConfig
  /** Prefix (e.g., "$") */
  prefix?: string
  /** Suffix (e.g., "%") */
  suffix?: string
  /** CSS class name */
  className?: string
  /** Inline styles */
  style?: React.CSSProperties
}

/**
 * Animated number counter with spring physics
 *
 * @example Basic counter
 * ```tsx
 * <SpringNumber value={1000} />
 * ```
 *
 * @example Currency
 * ```tsx
 * <SpringNumber
 *   value={99.99}
 *   prefix="$"
 *   decimals={2}
 * />
 * ```
 *
 * @example Percentage with format
 * ```tsx
 * <SpringNumber
 *   value={0.75}
 *   format={(v) => `${(v * 100).toFixed(1)}%`}
 * />
 * ```
 *
 * @example Custom config
 * ```tsx
 * <SpringNumber
 *   value={score}
 *   config={{ stiffness: 50, damping: 10 }}
 *   suffix=" points"
 * />
 * ```
 */
export const SpringNumber = memo(function SpringNumber({
  value,
  decimals = 0,
  format,
  config = { stiffness: 100, damping: 20 },
  prefix = '',
  suffix = '',
  className,
  style,
}: SpringNumberProps) {
  const reducedMotion = useShouldReduceMotion()
  const [displayValue, setDisplayValue] = useState(value)
  const springRef = useRef<ReturnType<typeof createSpringValue> | null>(null)
  const lastValueRef = useRef(value)

  // Initialize spring once
  useEffect(() => {
    springRef.current = createSpringValue(value, {
      ...config,
      onUpdate: setDisplayValue,
    })
    return () => {
      springRef.current?.destroy()
      springRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Only run on mount

  // Update spring when value changes
  useEffect(() => {
    if (springRef.current && (value !== lastValueRef.current || reducedMotion)) {
      if (reducedMotion) {
        springRef.current.jump(value)
        setDisplayValue(value)
      } else springRef.current.set(value)
      lastValueRef.current = value
    }
  }, [value, reducedMotion])

  const formattedValue = useMemo(() => {
    const current = reducedMotion ? value : displayValue
    if (format) {
      return format(current)
    }
    return current.toFixed(decimals)
  }, [displayValue, decimals, format, value, reducedMotion])

  return (
    <span className={className} style={style}>
      {prefix}
      {formattedValue}
      {suffix}
    </span>
  )
})

// ============ TypeWriter ============

export interface TypeWriterProps {
  /** Text to type */
  children: string
  /** Typing speed (ms per character) */
  speed?: number
  /** Delay before starting (ms) */
  delay?: number
  /** Show cursor */
  cursor?: boolean
  /** Cursor character */
  cursorChar?: string
  /** Loop the animation */
  loop?: boolean
  /** Pause at end before looping (ms) */
  pauseAtEnd?: number
  /** Delete speed when looping (ms) */
  deleteSpeed?: number
  /** Callback when typing completes */
  onComplete?: () => void
  /** CSS class name */
  className?: string
  /** Inline styles */
  style?: React.CSSProperties
}

/**
 * Typewriter effect with optional cursor and looping
 *
 * @example Basic typewriter
 * ```tsx
 * <TypeWriter speed={50}>
 *   Hello, I'm a typewriter effect!
 * </TypeWriter>
 * ```
 *
 * @example With cursor and loop
 * ```tsx
 * <TypeWriter
 *   speed={100}
 *   cursor
 *   cursorChar="|"
 *   loop
 *   pauseAtEnd={2000}
 * >
 *   Welcome to SpringKit
 * </TypeWriter>
 * ```
 */
export const TypeWriter = memo(function TypeWriter({
  children,
  speed = 50,
  delay = 0,
  cursor = true,
  cursorChar = '|',
  loop = false,
  pauseAtEnd = 1000,
  deleteSpeed = 30,
  onComplete,
  className,
  style,
}: TypeWriterProps) {
  const reducedMotion = useShouldReduceMotion()
  const [displayText, setDisplayText] = useState('')
  const [showCursor, setShowCursor] = useState(cursor)
  const [_isDeleting, setIsDeleting] = useState(false)
  const timeoutRef = useRef<number | null>(null)

  // Latest onComplete (an inline callback must not restart typing)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete

  useEffect(() => {
    if (reducedMotion) {
      setDisplayText(children)
      try {
        onCompleteRef.current?.()
      } catch (error) {
        console.error('[SpringKit]', error)
      }
      return
    }
    // Type by user-perceived characters so emoji are never cut in half
    const characters = splitCharacters(children)
    let currentIndex = 0
    let isDeleteMode = false

    const tick = () => {
      if (!isDeleteMode) {
        // Typing
        if (currentIndex <= characters.length) {
          setDisplayText(characters.slice(0, currentIndex).join(''))
          currentIndex++
          timeoutRef.current = window.setTimeout(tick, speed)
        } else {
          // Finished typing
          onCompleteRef.current?.()
          if (loop) {
            timeoutRef.current = window.setTimeout(() => {
              isDeleteMode = true
              setIsDeleting(true)
              tick()
            }, pauseAtEnd)
          }
        }
      } else {
        // Deleting
        if (currentIndex > 0) {
          currentIndex--
          setDisplayText(characters.slice(0, currentIndex).join(''))
          timeoutRef.current = window.setTimeout(tick, deleteSpeed)
        } else {
          // Finished deleting, start over
          isDeleteMode = false
          setIsDeleting(false)
          timeoutRef.current = window.setTimeout(tick, speed)
        }
      }
    }

    // Start after delay
    timeoutRef.current = window.setTimeout(tick, delay)

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [children, speed, delay, loop, pauseAtEnd, deleteSpeed, reducedMotion])

  // Cursor blinking
  useEffect(() => {
    if (!cursor || reducedMotion) return

    const blink = setInterval(() => {
      setShowCursor((prev) => !prev)
    }, 500)

    return () => clearInterval(blink)
  }, [cursor, reducedMotion])

  return (
    <span className={className} style={style}>
      {reducedMotion ? children : displayText}
      {cursor && !reducedMotion && (
        <span aria-hidden="true" style={{ opacity: showCursor ? 1 : 0 }}>
          {cursorChar}
        </span>
      )}
    </span>
  )
})

// ============ SplitText ============

export interface SplitTextProps {
  /** Text to split */
  children: string
  /** Split mode */
  mode?: 'characters' | 'words' | 'lines'
  /** Render function for each element */
  render: (element: string, index: number, total: number) => React.ReactNode
  /** CSS class name for wrapper */
  className?: string
  /** Inline styles for wrapper */
  style?: React.CSSProperties
}

/**
 * Split text into individual elements for custom animations
 *
 * @example Custom character animation
 * ```tsx
 * <SplitText mode="characters">
 *   {(char, index, total) => (
 *     <motion.span
 *       initial={{ opacity: 0, y: 20 }}
 *       animate={{ opacity: 1, y: 0 }}
 *       transition={{ delay: index * 0.05 }}
 *     >
 *       {char}
 *     </motion.span>
 *   )}
 * </SplitText>
 * ```
 *
 * @example Word wave animation
 * ```tsx
 * const { scrollY } = useScroll()
 *
 * <SplitText mode="words">
 *   {(word, index) => {
 *     const y = useTransform(scrollY, [0, 500], [0, index * 10])
 *     return <span style={{ y: y.get() }}>{word} </span>
 *   }}
 * </SplitText>
 * ```
 */
export const SplitText = memo(function SplitText({
  children,
  mode = 'characters',
  render,
  className,
  style,
}: SplitTextProps) {
  const elements = useMemo(() => splitText(children, mode), [children, mode])

  return (
    <span className={className} style={style}>
      {elements.map((element, index) => (
        <React.Fragment key={index}>{render(element, index, elements.length)}</React.Fragment>
      ))}
    </span>
  )
})
