import * as React from 'react'
import { useMemo, useCallback, useRef, useEffect } from 'react'
import { PresenceContext, type PresenceContextValue } from '../context/PresenceContext.js'
import { PopChild } from './PopChild.js'

/** Default timeout for exit animations (10 seconds) */
export const DEFAULT_EXIT_TIMEOUT = 10000

/** Longest delay setTimeout supports; longer ones (and NaN) fire after ~1 ms */
const MAX_TIMER_DELAY_MS = 2147483647

/**
 * Tracks the exit animations running inside one presence child, so that it is
 * only removed once all of them have finished (several `Animated` elements can
 * live in one child: nested, or siblings in a custom component).
 * @internal
 */
export interface PresenceExitScope {
  /** An element started exiting; the child must wait for it */
  add(token: object): void
  /** The element's exit finished: remove the child once none are pending */
  done(token: object): void
  /** The element stopped exiting without finishing (re-entered or unmounted) */
  cancel(token: object): void
}

/** @internal */
export const PresenceExitScopeContext = React.createContext<PresenceExitScope | null>(null)

export interface PresenceChildProps {
  /** Unique identifier for this child */
  id: string
  /** The child element to render */
  children: React.ReactElement
  /** Whether this child is currently present in the tree */
  isPresent: boolean
  /** Callback when exit animation is complete and child can be removed */
  onExitComplete: (id: string) => void
  /** Custom data to pass to the child via context */
  custom?: unknown
  /** Maximum time to wait for exit animation before forcing removal (ms). Set to 0 or Infinity to disable. Default: 10000 */
  exitTimeout?: number
  /** Set to false to tell children to skip their initial (mount) animation */
  initial?: boolean
  /** Pop the child out of the layout flow while it exits (AnimatePresence mode="popLayout") */
  popLayout?: boolean
}

/**
 * Wrapper component that provides presence context to a child in AnimatePresence
 *
 * This component is internal and used by AnimatePresence to manage
 * the lifecycle of exiting children.
 */
export function PresenceChild({
  id,
  children,
  isPresent,
  onExitComplete,
  custom,
  exitTimeout = DEFAULT_EXIT_TIMEOUT,
  initial,
  popLayout = false,
}: PresenceChildProps) {
  const presenceIdRef = useRef(id)
  const onExitCompleteRef = useRef(onExitComplete)

  // Keep refs current (id shouldn't change, but be safe)
  presenceIdRef.current = id
  onExitCompleteRef.current = onExitComplete

  // Stable safeToRemove: an unstable onExitComplete prop must not re-create the
  // context value or reset the fallback exit timer on every render
  const safeToRemove = useCallback(() => {
    // A present (or re-entered) child is not exiting: a late call from an
    // interrupted exit must not remove it
    if (isPresentRef.current) return
    onExitCompleteRef.current(presenceIdRef.current)
  }, [])

  const isPresentRef = useRef(isPresent)
  isPresentRef.current = isPresent

  // Exit animations that are still running in the subtree (see PresenceExitScope)
  const pendingExitsRef = useRef(new Set<object>())
  const exitScope = useMemo<PresenceExitScope>(() => {
    const pending = pendingExitsRef.current
    return {
      add: (token) => {
        pending.add(token)
      },
      done: (token) => {
        pending.delete(token)
        if (pending.size === 0) safeToRemove()
      },
      cancel: (token) => {
        // A token that finished (or never registered) has nothing to release
        if (!pending.delete(token) || pending.size > 0) return
        // The last running exit went away (its element unmounted): nothing will
        // complete the exit anymore. Checked after the commit, so an effect that
        // is merely re-run (it re-registers right away) or a re-entered child
        // does not trigger removal.
        void Promise.resolve().then(() => {
          if (!isPresentRef.current && pending.size === 0) safeToRemove()
        })
      },
    }
  }, [safeToRemove])

  // Whether anything in the subtree has read `safeToRemove` (usePresence(),
  // Animated, or a direct PresenceContext consumer). Only such children can
  // animate out; anything else is removed as soon as it starts exiting.
  const hasExitHandlerRef = useRef(false)

  // Create stable context value
  const contextValue = useMemo<PresenceContextValue>(
    () => ({
      id,
      isPresent,
      get safeToRemove() {
        hasExitHandlerRef.current = true
        return safeToRemove
      },
      custom,
      initial,
    }),
    [id, isPresent, safeToRemove, custom, initial]
  )

  // Auto-call safeToRemove after a timeout if exit animation doesn't complete.
  // This prevents "zombie" children from staying in the tree forever.
  // The timer is (re)armed every time this effect runs while exiting, so it also
  // survives React StrictMode's mount/unmount/mount effect cycle.
  useEffect(() => {
    if (isPresent) return

    // Nothing will ever call safeToRemove (e.g. a plain DOM child): remove it
    // now instead of after the fallback timeout. Consumers re-render with the
    // new context value before this effect runs, so they have registered.
    if (!hasExitHandlerRef.current) {
      safeToRemove()
      return
    }

    // If exitTimeout is 0 or negative, or longer than a timer can wait
    // (Infinity), don't set a timeout (rely on the exit animation to call
    // safeToRemove). NaN uses the default.
    if (exitTimeout <= 0 || exitTimeout > MAX_TIMER_DELAY_MS) return

    const timeout = setTimeout(
      safeToRemove,
      Number.isNaN(exitTimeout) ? DEFAULT_EXIT_TIMEOUT : exitTimeout
    )
    return () => clearTimeout(timeout)
  }, [isPresent, safeToRemove, exitTimeout])

  return (
    <PresenceContext.Provider value={contextValue}>
      <PresenceExitScopeContext.Provider value={exitScope}>
        {popLayout ? <PopChild isPresent={isPresent}>{children}</PopChild> : children}
      </PresenceExitScopeContext.Provider>
    </PresenceContext.Provider>
  )
}
