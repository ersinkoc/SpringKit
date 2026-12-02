/**
 * SVG Morphing - Smooth path shape interpolation with spring physics
 *
 * Enables morphing between SVG paths with automatic path normalization
 * and spring-based animation.
 */

import { createSpringValue } from '../core/spring-value.js'
import type { SpringConfig } from '../core/config.js'
import { lerp, clamp } from '../utils/math.js'

// ============ Types ============

/**
 * SVG path command types
 */
type CommandType = 'M' | 'L' | 'C' | 'Q' | 'A' | 'Z' | 'H' | 'V' | 'S' | 'T'

/**
 * Parsed path command
 */
interface PathCommand {
  type: CommandType
  values: number[]
  /** Lowercase (relative) command in the source path */
  relative?: boolean
}

/**
 * Number of parameters each command takes (used to split implicit repeats,
 * e.g. `L 0 0 10 10` is two line-to commands)
 */
const PARAM_COUNTS: Record<CommandType, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
}

/**
 * Matches SVG path numbers, including compact forms like `10-5` and `.5.5`
 */
const PATH_NUMBER_REGEX = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi

/** One number / one arc flag at a position (sticky), skipping separators */
const STICKY_NUMBER_REGEX = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy
const STICKY_FLAG_REGEX = /[\s,]*([01])/y

/**
 * Parse arc parameters. The large-arc and sweep flags are single `0`/`1`
 * characters that may be written without separators (`a10 10 0 0120 20`
 * is `a 10 10 0 0 1 20 20`), so they can't be read as ordinary numbers.
 */
function parseArcValues(valuesStr: string): number[] {
  const values: number[] = []
  let index = 0
  for (;;) {
    const position = values.length % 7
    const regex = position === 3 || position === 4 ? STICKY_FLAG_REGEX : STICKY_NUMBER_REGEX
    regex.lastIndex = index
    const match = regex.exec(valuesStr)
    if (!match) break
    values.push(parseFloat(match[1]!))
    index = regex.lastIndex
  }
  return values
}

/**
 * Normalized point with control points
 */
interface NormalizedPoint {
  x: number
  y: number
  cp1x?: number
  cp1y?: number
  cp2x?: number
  cp2y?: number
}

/**
 * Morph configuration
 */
export interface MorphConfig {
  /** Spring configuration */
  spring?: SpringConfig
  /** Number of samples for path normalization (higher = smoother) */
  samples?: number
  /** Callback on progress update */
  onProgress?: (progress: number) => void
  /** Callback when morph completes */
  onComplete?: () => void
}

/**
 * Morph controller interface
 */
export interface MorphController {
  /** Get current morphed path */
  getPath(): string
  /** Get current progress (0-1) */
  getProgress(): number
  /** Morph to a new path */
  morphTo(path: string): void
  /** Set progress directly (0-1) */
  setProgress(progress: number): void
  /** Subscribe to path changes */
  subscribe(callback: (path: string) => void): () => void
  /** Destroy and cleanup */
  destroy(): void
}

// ============ Path Parsing ============

/**
 * Parse SVG path string into commands
 */
function parsePath(d: string): PathCommand[] {
  const commands: PathCommand[] = []
  const regex = /([MLCQAZHVST])([^MLCQAZHVST]*)/gi

  // Use matchAll instead of regex.exec for safer iteration
  const matches = d.matchAll(regex)

  for (const matchItem of matches) {
    const typeChar = matchItem[1]
    const valuesStr = matchItem[2]
    if (!typeChar || valuesStr === undefined) continue

    const type = typeChar.toUpperCase() as CommandType
    const relative = typeChar !== type
    const values =
      type === 'A'
        ? parseArcValues(valuesStr)
        : (valuesStr.match(PATH_NUMBER_REGEX) ?? []).map(parseFloat).filter((v) => !isNaN(v))

    const count = PARAM_COUNTS[type]
    if (count === 0 || values.length <= count) {
      commands.push({ type, values, relative })
      continue
    }

    // Split implicit repeated parameter sets into separate commands.
    // Extra coordinate pairs after a moveto are implicit linetos.
    for (let i = 0; i + count <= values.length; i += count) {
      commands.push({
        type: type === 'M' && i > 0 ? 'L' : type,
        values: values.slice(i, i + count),
        relative,
      })
    }
  }

  return commands
}

/**
 * Convert path commands to absolute coordinates
 */
function toAbsolute(commands: PathCommand[]): PathCommand[] {
  let currentX = 0
  let currentY = 0
  let startX = 0
  let startY = 0

  return commands.map((cmd) => {
    const { type, values, relative } = cmd
    const absValues = [...values]

    // Resolve relative (lowercase) commands against the current point
    if (relative) {
      const offsetPair = (i: number) => {
        const x = absValues[i]
        const y = absValues[i + 1]
        if (x !== undefined) absValues[i] = x + currentX
        if (y !== undefined) absValues[i + 1] = y + currentY
      }
      switch (type) {
        case 'H':
          if (absValues[0] !== undefined) absValues[0] += currentX
          break
        case 'V':
          if (absValues[0] !== undefined) absValues[0] += currentY
          break
        case 'A':
          offsetPair(5)
          break
        case 'Z':
          break
        default:
          // M, L, T, C, S, Q: every value is part of an x/y pair
          for (let i = 0; i < absValues.length; i += 2) offsetPair(i)
      }
    }

    switch (type) {
      case 'M':
        currentX = absValues[0] ?? 0
        currentY = absValues[1] ?? 0
        startX = currentX
        startY = currentY
        break

      case 'L':
        currentX = absValues[0] ?? 0
        currentY = absValues[1] ?? 0
        break

      case 'H':
        absValues[0] = absValues[0] ?? 0
        currentX = absValues[0]
        break

      case 'V':
        absValues[0] = absValues[0] ?? 0
        currentY = absValues[0]
        break

      case 'C':
        currentX = absValues[4] ?? 0
        currentY = absValues[5] ?? 0
        break

      case 'Q':
        currentX = absValues[2] ?? 0
        currentY = absValues[3] ?? 0
        break

      case 'A':
        currentX = absValues[5] ?? 0
        currentY = absValues[6] ?? 0
        break

      case 'S': // Smooth cubic Bezier
        currentX = absValues[2] ?? 0
        currentY = absValues[3] ?? 0
        break

      case 'T': // Smooth quadratic Bezier
        currentX = absValues[0] ?? 0
        currentY = absValues[1] ?? 0
        break

      case 'Z':
        currentX = startX
        currentY = startY
        break

      default:
        // Unknown command - keep current position
        break
    }

    return { type, values: absValues }
  })
}

/**
 * Check if SVG path methods are available (real browser, not JSDOM)
 */
function hasSvgPathSupport(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const svgNS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(svgNS, 'svg')
    const path = document.createElementNS(svgNS, 'path')
    path.setAttribute('d', 'M0,0 L10,10')
    svg.appendChild(path)
    document.body.appendChild(svg)
    const hasSupport = typeof path.getTotalLength === 'function'
    let works = false
    if (hasSupport) {
      try {
        path.getTotalLength()
        works = true
      } catch {
        works = false
      }
    }
    document.body.removeChild(svg)
    return works
  } catch {
    return false
  }
}

/**
 * Simple linear sampling fallback for non-browser environments
 */
function samplePathFallback(commands: PathCommand[], samples: number): NormalizedPoint[] {
  const points: NormalizedPoint[] = []

  for (const cmd of commands) {
    if (cmd.type === 'M' || cmd.type === 'L') {
      points.push({ x: cmd.values[0] ?? 0, y: cmd.values[1] ?? 0 })
    } else if (cmd.type === 'C') {
      points.push({
        x: cmd.values[4] ?? 0,
        y: cmd.values[5] ?? 0,
        cp1x: cmd.values[0] ?? 0,
        cp1y: cmd.values[1] ?? 0,
        cp2x: cmd.values[2] ?? 0,
        cp2y: cmd.values[3] ?? 0,
      })
    } else if (cmd.type === 'Q') {
      points.push({
        x: cmd.values[2] ?? 0,
        y: cmd.values[3] ?? 0,
        cp1x: cmd.values[0] ?? 0,
        cp1y: cmd.values[1] ?? 0,
      })
    } else if (cmd.type === 'S') {
      points.push({ x: cmd.values[2] ?? 0, y: cmd.values[3] ?? 0 })
    } else if (cmd.type === 'T') {
      points.push({ x: cmd.values[0] ?? 0, y: cmd.values[1] ?? 0 })
    } else if (cmd.type === 'A') {
      points.push({ x: cmd.values[5] ?? 0, y: cmd.values[6] ?? 0 })
    } else if (cmd.type === 'H') {
      const lastPoint = points[points.length - 1]
      points.push({ x: cmd.values[0] ?? 0, y: lastPoint?.y ?? 0 })
    } else if (cmd.type === 'V') {
      const lastPoint = points[points.length - 1]
      points.push({ x: lastPoint?.x ?? 0, y: cmd.values[0] ?? 0 })
    }
  }

  // Interpolate to reach desired sample count
  if (points.length > 0 && points.length < samples) {
    const interpolated: NormalizedPoint[] = []
    const step = (points.length - 1) / (samples - 1)

    for (let i = 0; i < samples; i++) {
      const t = i * step
      const index = Math.floor(t)
      const frac = t - index

      if (index >= points.length - 1) {
        interpolated.push(points[points.length - 1]!)
      } else {
        const p1 = points[index]!
        const p2 = points[index + 1]!
        interpolated.push({
          x: lerp(p1.x, p2.x, frac),
          y: lerp(p1.y, p2.y, frac),
        })
      }
    }
    return interpolated
  }

  return points
}

/**
 * Sample points along a path at regular intervals
 */
function samplePath(commands: PathCommand[], samples: number): NormalizedPoint[] {
  // Use fallback for non-browser or JSDOM environments
  if (!hasSvgPathSupport()) {
    return samplePathFallback(commands, samples)
  }

  const points: NormalizedPoint[] = []
  const svgNS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNS, 'svg')
  const path = document.createElementNS(svgNS, 'path')

  // Build path string
  let d = ''
  for (const cmd of commands) {
    d += cmd.type + cmd.values.join(' ')
  }
  path.setAttribute('d', d)
  svg.appendChild(path)
  document.body.appendChild(svg)

  try {
    const totalLength = path.getTotalLength()
    // Guard against division by zero for a single sample
    const step = samples > 1 ? totalLength / (samples - 1) : 0

    for (let i = 0; i < samples; i++) {
      const point = path.getPointAtLength(i * step)
      points.push({ x: point.x, y: point.y })
    }
  } finally {
    document.body.removeChild(svg)
  }

  return points
}

/**
 * Interpolate between two points
 */
function interpolatePoint(p1: NormalizedPoint, p2: NormalizedPoint, t: number): NormalizedPoint {
  return {
    x: lerp(p1.x, p2.x, t),
    y: lerp(p1.y, p2.y, t),
  }
}

/**
 * Convert normalized points back to path string
 */
function pointsToPath(points: NormalizedPoint[]): string {
  if (points.length === 0) return ''

  const firstPoint = points[0]!
  let d = `M ${firstPoint.x} ${firstPoint.y}`

  for (let i = 1; i < points.length; i++) {
    const point = points[i]!
    d += ` L ${point.x} ${point.y}`
  }

  return d
}

// ============ Morph Implementation ============

/**
 * Create SVG path morph controller
 *
 * @example
 * ```ts
 * const morph = createMorph(circlePath, {
 *   spring: { stiffness: 120, damping: 14 },
 *   onProgress: (p) => console.log('Progress:', p),
 * })
 *
 * morph.subscribe((path) => {
 *   element.setAttribute('d', path)
 * })
 *
 * morph.morphTo(starPath)
 * ```
 */
export function createMorph(initialPath: string, config: MorphConfig = {}): MorphController {
  const {
    spring: springConfig = { stiffness: 120, damping: 14 },
    samples = 100,
    onProgress,
    onComplete,
  } = config

  let currentPath = initialPath
  let fromPoints: NormalizedPoint[] = []
  let toPoints: NormalizedPoint[] = []
  let currentPoints: NormalizedPoint[] = []

  const subscribers = new Set<(path: string) => void>()
  // onComplete fires once per morph, even if the spring overshoots around 1
  let completed = false
  // Counts progress notifications, so setProgress can tell whether its
  // jump() already notified (it doesn't when called from a subscriber)
  let notifications = 0
  // True while the progress spring is notifying us. Its jump() is ignored
  // then, so a morphTo() made from a callback can't reset the progress and
  // has to wait until the notification is over (F1501)
  let dispatching = false
  // Target of a morphTo() made from inside a notification
  let deferredPath: string | undefined
  // A destroyed controller is inert (F3101)
  let destroyed = false

  // Parse initial path
  const initialCommands = parsePath(initialPath)
  fromPoints = samplePath(toAbsolute(initialCommands), samples)
  currentPoints = [...fromPoints]
  toPoints = [...fromPoints]

  // Create spring for progress
  const progressSpring = createSpringValue(0, springConfig)
  // subscribe() calls back once synchronously with the initial progress;
  // that is not a progress update, so onProgress skips it
  let initialized = false

  const update = () => {
    notifications++
    const progress = progressSpring.get()
    if (initialized) {
      // A throwing user callback must not stop the path from updating (F1502)
      try {
        onProgress?.(progress)
      } catch (e) {
        console.error('[SpringKit] Morph onProgress error:', e)
      }
    }

    // Interpolate points
    currentPoints = fromPoints.map((from, i) =>
      interpolatePoint(from, toPoints[i] ?? from, progress)
    )

    currentPath = pointsToPath(currentPoints)
    subscribers.forEach((cb) => {
      try {
        cb(currentPath)
      } catch (e) {
        console.error('[SpringKit] Morph subscriber error:', e)
      }
    })

    // destroy() may have been called from a callback above (F3101)
    if (progress >= 0.999 && !completed && !destroyed) {
      completed = true
      onComplete?.()
    }
  }
  progressSpring.subscribe(() => {
    dispatching = true
    try {
      update()
    } finally {
      dispatching = false
    }
  })
  initialized = true

  // Starts the morphTo() that was made from inside a notification
  const startDeferred = () => {
    const path = deferredPath
    deferredPath = undefined
    if (path === undefined || progressSpring.isDestroyed()) return
    controller.morphTo(path)
  }

  const controller: MorphController = {
    getPath: () => currentPath,
    getProgress: () => progressSpring.get(),

    morphTo(path: string) {
      if (destroyed) return
      if (dispatching) {
        // Latest call wins; it starts right after the current notification
        if (deferredPath === undefined) void Promise.resolve().then(startDeferred)
        deferredPath = path
        return
      }
      deferredPath = undefined

      // Normalize paths
      const targetCommands = parsePath(path)
      const targetPoints = samplePath(toAbsolute(targetCommands), samples)

      fromPoints = [...currentPoints]
      toPoints = targetPoints

      // Ensure same number of points
      while (fromPoints.length < toPoints.length) {
        fromPoints.push(fromPoints[fromPoints.length - 1] || { x: 0, y: 0 })
      }
      while (toPoints.length < fromPoints.length) {
        toPoints.push(toPoints[toPoints.length - 1] || { x: 0, y: 0 })
      }

      // Reset and animate
      completed = false
      progressSpring.jump(0)
      progressSpring.set(1)
    },

    setProgress(progress: number) {
      if (destroyed) return
      const p = clamp(progress, 0, 1)
      const before = notifications
      progressSpring.jump(p)
      // jump() normally notifies the subscribers itself; only a re-entrant
      // call (from inside a subscriber) is ignored by the spring
      if (notifications !== before) return

      currentPoints = fromPoints.map((from, i) => interpolatePoint(from, toPoints[i] ?? from, p))

      currentPath = pointsToPath(currentPoints)
      subscribers.forEach((cb) => {
        try {
          cb(currentPath)
        } catch (e) {
          console.error('[SpringKit] Morph subscriber error:', e)
        }
      })
    },

    subscribe(callback) {
      // One entry per registration (F3102): subscribing the same function
      // twice gives two registrations, and an unsubscribe handle only removes
      // its own, like SpringValue.subscribe. A destroyed controller doesn't
      // retain subscribers (F3101); it still reports the current path once.
      const entry = (path: string): void => callback(path)
      if (!destroyed) subscribers.add(entry)
      try {
        callback(currentPath)
      } catch (e) {
        console.error('[SpringKit] Morph subscriber error:', e)
      }
      return () => {
        subscribers.delete(entry)
      }
    },

    destroy() {
      destroyed = true
      deferredPath = undefined
      progressSpring.destroy()
      subscribers.clear()
    },
  }

  return controller
}

/**
 * Create a morph between multiple paths (morphing sequence)
 *
 * @example
 * ```ts
 * const sequence = createMorphSequence([
 *   circlePath,
 *   squarePath,
 *   starPath,
 * ])
 *
 * sequence.subscribe((path) => {
 *   element.setAttribute('d', path)
 * })
 *
 * sequence.morphToIndex(2) // Morph to star
 * ```
 */
export function createMorphSequence(
  paths: string[],
  config: MorphConfig = {}
): {
  getPath(): string
  getCurrentIndex(): number
  morphToIndex(index: number): void
  morphToNext(): void
  morphToPrevious(): void
  subscribe(callback: (path: string) => void): () => void
  destroy(): void
} {
  if (paths.length === 0) {
    throw new Error('At least one path is required')
  }

  let currentIndex = 0
  const firstPath = paths[0]!
  const morph = createMorph(firstPath, config)

  const sequence = {
    getPath: () => morph.getPath(),
    getCurrentIndex: () => currentIndex,

    morphToIndex(index: number) {
      const targetIndex = clamp(index, 0, paths.length - 1)
      if (targetIndex !== currentIndex) {
        currentIndex = targetIndex
        const targetPath = paths[targetIndex]!
        morph.morphTo(targetPath)
      }
    },

    // Use the local object instead of `this` so detached calls work
    // (e.g. passing sequence.morphToNext directly as an event handler)
    morphToNext() {
      sequence.morphToIndex((currentIndex + 1) % paths.length)
    },

    morphToPrevious() {
      sequence.morphToIndex((currentIndex - 1 + paths.length) % paths.length)
    },

    subscribe: (callback: (path: string) => void) => morph.subscribe(callback),
    destroy: () => morph.destroy(),
  }

  return sequence
}

// ============ Preset Shapes ============

/**
 * Generate common SVG shape paths
 */
export const shapes = {
  /**
   * Generate circle path
   */
  circle(cx: number, cy: number, r: number): string {
    return `M ${cx - r} ${cy}
            A ${r} ${r} 0 1 1 ${cx + r} ${cy}
            A ${r} ${r} 0 1 1 ${cx - r} ${cy}`
  },

  /**
   * Generate rectangle path
   */
  rect(x: number, y: number, width: number, height: number, rx = 0): string {
    if (rx === 0) {
      return `M ${x} ${y}
              L ${x + width} ${y}
              L ${x + width} ${y + height}
              L ${x} ${y + height}
              Z`
    }

    return `M ${x + rx} ${y}
            L ${x + width - rx} ${y}
            Q ${x + width} ${y} ${x + width} ${y + rx}
            L ${x + width} ${y + height - rx}
            Q ${x + width} ${y + height} ${x + width - rx} ${y + height}
            L ${x + rx} ${y + height}
            Q ${x} ${y + height} ${x} ${y + height - rx}
            L ${x} ${y + rx}
            Q ${x} ${y} ${x + rx} ${y}
            Z`
  },

  /**
   * Generate polygon path
   */
  polygon(cx: number, cy: number, r: number, sides: number): string {
    const points: string[] = []

    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2 - Math.PI / 2
      const x = cx + r * Math.cos(angle)
      const y = cy + r * Math.sin(angle)
      points.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`)
    }

    return points.join(' ') + ' Z'
  },

  /**
   * Generate star path
   */
  star(cx: number, cy: number, outerR: number, innerR: number, points: number): string {
    const path: string[] = []
    const step = Math.PI / points

    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR
      const angle = i * step - Math.PI / 2
      const x = cx + r * Math.cos(angle)
      const y = cy + r * Math.sin(angle)
      path.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`)
    }

    return path.join(' ') + ' Z'
  },

  /**
   * Generate heart path
   */
  heart(cx: number, cy: number, size: number): string {
    const d = size / 4
    return `M ${cx} ${cy + d}
            C ${cx} ${cy} ${cx - 2 * d} ${cy} ${cx - 2 * d} ${cy - d}
            C ${cx - 2 * d} ${cy - 2 * d} ${cx} ${cy - 2 * d} ${cx} ${cy - d}
            C ${cx} ${cy - 2 * d} ${cx + 2 * d} ${cy - 2 * d} ${cx + 2 * d} ${cy - d}
            C ${cx + 2 * d} ${cy} ${cx} ${cy} ${cx} ${cy + d}
            Z`
  },

  /**
   * Generate arrow path
   */
  arrow(
    x: number,
    y: number,
    width: number,
    height: number,
    direction: 'up' | 'down' | 'left' | 'right' = 'right'
  ): string {
    const hw = width / 2
    const hh = height / 2

    switch (direction) {
      case 'right':
        return `M ${x} ${y - hh} L ${x + width} ${y} L ${x} ${y + hh} Z`
      case 'left':
        return `M ${x + width} ${y - hh} L ${x} ${y} L ${x + width} ${y + hh} Z`
      case 'up':
        return `M ${x - hw} ${y + height} L ${x} ${y} L ${x + hw} ${y + height} Z`
      case 'down':
        return `M ${x - hw} ${y} L ${x} ${y + height} L ${x + hw} ${y} Z`
    }
  },
}
