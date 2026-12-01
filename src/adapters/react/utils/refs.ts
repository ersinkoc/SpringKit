import type { RefObject } from 'react'

/**
 * The ref object `useRef<T>(null)` returns, under both React 18 and React 19
 * types, so it can be passed to the `ref` prop of a `T` element.
 *
 * React 18's `RefObject<T>` already includes `null` in `current`, and
 * `RefObject<T | null>` is not accepted by its `ref` prop; React 19's
 * `RefObject<T>` does not include `null`, and its `ref` prop expects
 * `RefObject<T | null>`.
 */
export type ElementRefObject<T> = null extends RefObject<T>['current']
  ? RefObject<T>
  : RefObject<T | null>
