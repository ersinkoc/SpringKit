/**
 * The options that were given a value: one passed as `undefined` (a wrapper
 * forwarding its own optional prop) keeps its default / inherited value
 * instead of replacing it
 */
export function definedOptions<T extends object>(options: T): Partial<T> {
  const defined: Partial<T> = {}
  for (const key of Object.keys(options) as (keyof T)[]) {
    if (options[key] !== undefined) defined[key] = options[key]
  }
  return defined
}
