// Type-level regression tests (compiled, not run). `npm run typecheck` checks this
// file against the sources with React 19 types; `npm run test:consumers` copies it
// into packed-package projects and checks it with React 18 and React 19 types.
// Only import from 'react' and the public '@oxog/springkit' entries here.
import * as React from 'react'
import {
  createMotionValue,
  createVariantPreset,
  variantPresets,
  type MotionValue,
  type Variants,
} from '@oxog/springkit'
import {
  createMotionComponent,
  useAnimate,
  useFocus,
  useGestureAnimation,
  useGestureState,
  useHover,
  useInView,
  useInViewCallback,
  useInteractionState,
  useMagnetic,
  useMotionValue,
  useMotionValueState,
  useParallax,
  usePointer,
  useScrollProgress,
  useScrollTrigger,
  useTap,
  useVariants,
} from '@oxog/springkit/react'

// ---- Hook refs take the element type and attach to that element's `ref` ----

export function ElementRefs() {
  const inView = useInView<HTMLDivElement>({ once: true })
  const callbackRef = useInViewCallback<HTMLSpanElement>(() => {})
  const svgInView = useInView<SVGSVGElement>()
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const hover = useHover<HTMLButtonElement>()
  const tap = useTap<HTMLAnchorElement>()
  const focus = useFocus<HTMLInputElement>()
  const gesture = useGestureState<HTMLButtonElement>({ hover: true })
  const interaction = useInteractionState<HTMLLIElement>()
  const gestureAnimation = useGestureAnimation<{ scale: number }, HTMLButtonElement>({
    default: { scale: 1 },
  })
  const parallax = useParallax<HTMLImageElement>({ speed: 0.5 })
  const trigger = useScrollTrigger<HTMLElement>()
  const section = useScrollTrigger<HTMLDivElement>()
  const magnetic = useMagnetic<HTMLButtonElement>()

  // The element type flows into `current`
  const width: number | undefined = inView.ref.current?.clientWidth
  const value: string | undefined = focus.ref.current?.value
  void width
  void value

  return (
    <div ref={inView.ref} onClick={() => void animate({ opacity: 1 })}>
      <span ref={callbackRef} />
      <svg ref={svgInView.ref} />
      <div ref={scope} />
      <button ref={hover.ref} {...hover.handlers} />
      <a ref={tap.ref} {...tap.handlers} />
      <input ref={focus.ref} {...focus.handlers} />
      <button ref={gesture.ref} {...gesture.handlers} />
      <ul>
        <li ref={interaction.ref} {...interaction.handlers} />
      </ul>
      <button ref={gestureAnimation.ref} style={{ scale: gestureAnimation.scale }} />
      <img ref={parallax.ref} alt="" />
      <section ref={trigger.ref} />
      <div ref={section.ref} />
      <button ref={magnetic.ref} />
    </div>
  )
}

// ---- Defaults keep the 2.1.6 types ----

export function DefaultRefs() {
  const inView: React.RefObject<HTMLElement | null> = useInView().ref
  const [scope]: [React.RefObject<HTMLElement | null>, ...unknown[]] = useAnimate()
  const hover: React.RefObject<HTMLElement | null> = useHover().ref
  const parallax: React.RefObject<HTMLElement> = useParallax().ref
  const element: HTMLElement | null =
    inView.current ?? scope.current ?? hover.current ?? parallax.current
  void element
  // An HTMLElement ref still attaches to an element typed as HTMLElement
  return React.createElement('div', { ref: useHover().ref as React.Ref<HTMLElement> })
}

// ---- Target refs accept a useRef<HTMLDivElement>(null) ----

export function TargetRefs() {
  const container = React.useRef<HTMLDivElement>(null)
  usePointer({ target: container })
  useScrollProgress({ target: container })
  return <div ref={container} />
}

// ---- Variant presets are Variants ----

const preset: Variants = variantPresets.fadeIn
const custom: Variants = createVariantPreset({ opacity: 0 }, { opacity: 1 })
void preset
void custom

const MotionDiv = createMotionComponent('div', { variants: variantPresets.scaleIn })

export function PresetVariants() {
  const { values } = useVariants({
    variants: variantPresets.fadeInUp,
    initial: 'initial',
    animate: 'animate',
  })
  return (
    <MotionDiv initial="initial" animate="animate" style={{ opacity: values.opacity as number }} />
  )
}

// ---- useMotionValueState is T for a MotionValue<T> ----

export function MotionValueState({ maybe }: { maybe: MotionValue<number> | null }) {
  const x = useMotionValue(0)
  const label = useMotionValue('a')
  const n: number = useMotionValueState(x)
  const s: string = useMotionValueState(label)
  const created: number = useMotionValueState(createMotionValue(1))
  const optional = useMotionValueState(maybe)
  // @ts-expect-error a nullable source can still produce undefined
  const strict: number = optional
  void strict
  return (
    <span>
      {n.toFixed(2)}
      {s}
      {created}
    </span>
  )
}
