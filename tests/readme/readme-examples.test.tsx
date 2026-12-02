/**
 * README examples, verbatim. Every ```typescript / ```tsx block of README.md is
 * reproduced below between `README` markers (imports omitted: they are hoisted
 * to the top of this file and checked against the package entries) and run in
 * jsdom on a virtual clock (`@oxog/springkit/testing`). Names a block uses
 * without defining (`element`, `card`, `slider`, `items`, ...) are declared just
 * before it.
 *
 * The drift guard at the bottom fails when a README block changes without this
 * file being updated.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useRef, useState } from 'react'
import * as React from 'react'
import { render, act, fireEvent, cleanup } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import * as core from '../../src/index'
import * as reactEntry from '../../src/adapters/react/index'
import * as testing from '../../src/testing/index'
import {
  spring,
  springPresets,
  animateNative,
  springTransition,
  defineSpring,
  solveSpring,
  createPathAnimation,
  keyframes,
  flip,
  physicsPresets,
  getPhysicsPreset,
  createFeeling,
  adjustSpeed,
  adjustBounce,
  createMorph,
  shapes,
  globalLoop,
} from '../../src/index'
import { installTestClock, type TestClock } from '../../src/testing/index'
import {
  useSpring,
  Animated,
  AnimatePresence,
  useVariants,
  createMotionComponent,
  VariantProvider,
  useMomentum,
  useDrag,
} from '../../src/adapters/react/index'

// vitest runs from the package root
const readmePath = resolve(process.cwd(), 'README.md')
const thisFile = resolve(process.cwd(), 'tests/readme/readme-examples.test.tsx')

let clock: TestClock | undefined

function useClock(): TestClock {
  clock = installTestClock({ timers: true })
  return clock
}

/** Runs the virtual clock until `promise` settles (it may chain several animations). */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false
  void promise.then(
    () => (done = true),
    () => (done = true)
  )
  for (let i = 0; i < 50 && !done; i++) {
    clock?.runAll()
    await Promise.resolve()
    await Promise.resolve()
  }
  expect(done, 'the example finished on the virtual clock').toBe(true)
  return promise
}

/**
 * Advances the virtual clock by 5 s in frame-sized steps inside act(), enough for
 * every example to come to rest. (runAll() would also run React's own scheduler
 * timers, which never run out.)
 */
async function runAll(): Promise<void> {
  for (let t = 0; t < 5000; t += 100) {
    await act(async () => {
      clock?.advance(100)
      await Promise.resolve()
    })
  }
  expect(clock?.pendingFrames, 'animations at rest').toBe(0)
}

afterEach(async () => {
  cleanup()
  await Promise.resolve()
  clock?.uninstall()
  clock = undefined
  globalLoop.setTimeScale(1)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('README examples (core)', () => {
  it('Quick Start', () => {
    useClock()
    const element = document.createElement('div')
    // README:begin
    const anim = spring(0, 100, {
      ...springPresets.bounce,
      onUpdate: (value) => {
        element.style.transform = `translateX(${value}px)`
      },
    })

    anim.start()
    // README:end
    clock!.advance(50)
    expect(element.style.transform).toMatch(/^translateX\(\d+(\.\d+)?px\)$/)
    expect(anim.getValue()).toBeGreaterThan(0)
    clock!.runAll()
    expect(element.style.transform).toBe('translateX(100px)')
  })

  it('Compositor springs', async () => {
    useClock()
    vi.stubGlobal('CSS', { supports: () => true }) // jsdom has no CSS.supports; browsers with linear()
    const card = document.createElement('div')
    const button = document.createElement('button')
    const animate = vi.fn((_keyframes: unknown, timing: KeyframeAnimationOptions) => {
      const animation = { finished: Promise.resolve(), cancel: vi.fn(), timing } as unknown
      return animation as Animation
    })
    card.animate = animate as unknown as typeof card.animate
    const run = async () => {
      // README:begin
      const pop = defineSpring({ duration: 450, bounce: 0.3 })

      // Web Animations API, played by the browser
      await animateNative(card, {
        transform: ['scale(0.9) translateY(20px)', 'none'],
        opacity: [0, 1],
      }, pop).finished

      // Or as a plain CSS transition
      button.style.transition = springTransition(['transform', 'box-shadow'], pop)
      // README:end
    }
    await settle(run())
    expect(animate).toHaveBeenCalledTimes(1)
    const [frames, timing] = animate.mock.calls[0]!
    expect(frames).toEqual({ transform: ['scale(0.9) translateY(20px)', 'none'], opacity: [0, 1] })
    expect(timing.easing).toMatch(/^linear\(/)
    expect(button.style.transition).toMatch(/^transform \d+ms linear\(.*\), box-shadow \d+ms linear\(/)
  })

  it('Compositor springs in React style', () => {
    const open = false
    const markup = renderToString(
      // README:begin
      <div style={{
        transform: open ? 'none' : 'translateX(-100%)',
        transition: springTransition('transform', defineSpring({ bounce: 0.2 })),
      }} />
      // README:end
    )
    expect(markup).toMatch(/^<div style="transform:translateX\(-100%\);transition:transform \d+ms linear\(/)
  })

  it('Seekable springs', () => {
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.min = '0'
    slider.max = '1'
    slider.step = 'any'
    const el = document.createElement('div')
    // README:begin
    const s = solveSpring({ stiffness: 260, damping: 18 }, 0, 300)
    slider.oninput = () => {
      const { value } = s.at(slider.valueAsNumber * s.duration)
      el.style.transform = `translateX(${value}px)`
    }
    // README:end
    slider.value = '0'
    slider.dispatchEvent(new Event('input'))
    expect(el.style.transform).toBe('translateX(0px)')
    slider.value = '0.25'
    slider.dispatchEvent(new Event('input'))
    expect(el.style.transform).toBe(`translateX(${s.at(0.25 * s.duration).value}px)`)
    slider.value = '1'
    slider.dispatchEvent(new Event('input'))
    expect(Math.abs(s.at(s.duration).value - 300)).toBeLessThan(1)
  })

  it('Testing animations', () => {
    // README:begin
    const clock = installTestClock()          // virtual rAF + performance.now
    const anim = spring(0, 100).start()
    clock.advance(100)                        // exactly 6 frames at 60fps
    clock.runAll()                            // until everything is at rest
    expect(anim.getValue()).toBe(100)
    clock.uninstall()
    // README:end
  })

  it('Testing animations: advance(100) runs exactly 6 frames at 60fps', () => {
    const clock = installTestClock()
    let frames = 0
    const tick = () => {
      frames++
      id = requestAnimationFrame(tick)
    }
    let id = requestAnimationFrame(tick)
    clock.advance(100)
    expect(frames).toBe(6)
    cancelAnimationFrame(id)
    clock.uninstall()
  })

  it('SVG Path Animation', async () => {
    useClock()
    const pathElement = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    Object.assign(pathElement, { getTotalLength: () => 200 })
    const offsets: string[] = []
    const run = async () => {
      // README:begin
      const pathAnim = createPathAnimation(pathElement, {
        config: { stiffness: 100, damping: 15 },
      })

      // Draw the path
      await pathAnim.play()
      offsets.push(pathElement.style.strokeDashoffset) // (test)

      // Reverse (erase)
      await pathAnim.reverse()
      // README:end
    }
    await settle(run())
    expect(pathElement.style.strokeDasharray).toBe('200')
    expect(offsets).toEqual(['0'])
    expect(pathElement.style.strokeDashoffset).toBe('200')
  })

  it('Keyframes Animation', async () => {
    useClock()
    const element = document.createElement('div')
    const seen: string[] = []
    const run = async () => {
      // README:begin
      const anim = keyframes([0, 100, 50, 100], {
        config: { stiffness: 200, damping: 20 },
        onUpdate: (value) => {
          element.style.opacity = String(value / 100)
          seen.push(element.style.opacity) // (test)
        },
      })

      await anim.play()
      // README:end
    }
    await settle(run())
    expect(element.style.opacity).toBe('1')
    const values = seen.map(Number)
    expect(Math.max(...values)).toBeGreaterThan(0.9)
    // it passes through 0.5 between the 100 and the last 100
    expect(values.slice(values.indexOf(Math.max(...values))).some((v) => v < 0.6)).toBe(true)
  })

  it('FLIP Layout Animation', async () => {
    useClock()
    const element = document.createElement('div')
    document.body.appendChild(element)
    const rect = (width: number) =>
      ({ x: 0, y: 0, left: 0, top: 0, width, height: 100, right: width, bottom: 100 }) as DOMRect
    element.getBoundingClientRect = () => rect(element.classList.contains('expanded') ? 200 : 100)
    const transforms: string[] = []
    new MutationObserver(() => transforms.push(element.style.transform)).observe(element, {
      attributes: true,
      attributeFilter: ['style'],
    })
    const run = async () => {
      // README:begin
      // Animate layout change
      await flip(element, () => {
        element.classList.toggle('expanded')
      }, {
        config: { stiffness: 300, damping: 25 }
      })
      // README:end
    }
    await settle(run())
    await Promise.resolve()
    expect(element.classList.contains('expanded')).toBe(true)
    // inverted to the old size (scaleX 0.5), then played back to no transform
    expect(transforms.some((t) => /scale\(0\.5, 1\)|scaleX\(0\.5\)/.test(t))).toBe(true)
    expect(element.style.transform).toBe('')
  })

  it('Physics Presets', () => {
    useClock()
    const element = document.createElement('div')
    // README:begin
    // Use semantic presets directly
    const anim = spring(0, 100, {
      ...physicsPresets.button, // Quick, responsive
      onUpdate: (v) => element.style.transform = `scale(${1 + v * 0.1})`
    })

    // Or use "feelings" for quick configuration
    const config = createFeeling('bouncy') // snappy, smooth, bouncy, heavy, light, elastic

    // Adjust presets
    // adjustSpeed scales stiffness by `speed`; the motion speeds up by √speed (4 → 2× faster)
    const faster = adjustSpeed(physicsPresets.modalEnter, 4)
    const bouncier = adjustBounce(physicsPresets.button, 0.8)
    // README:end
    anim.start()
    clock!.runAll()
    expect(element.style.transform).toBe('scale(11)')
    expect(config).toEqual(expect.objectContaining({ stiffness: expect.any(Number) }))
    expect(faster.stiffness).toBeCloseTo(physicsPresets.modalEnter.stiffness * 4)
    expect(faster.damping).toBeCloseTo(physicsPresets.modalEnter.damping * 2)
    expect(bouncier.damping).toBeLessThan(physicsPresets.button.damping)
    expect(getPhysicsPreset('button')).toEqual(physicsPresets.button)
  })

  it('SVG Morphing', () => {
    useClock()
    const pathElement = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    const paths: string[] = []
    // README:begin
    const circle = shapes.circle(50, 50, 40)
    const star = shapes.star(50, 50, 40, 20, 5)

    const morph = createMorph(circle, {
      spring: { stiffness: 120, damping: 14 },
    })

    // Render every intermediate path
    morph.subscribe((d) => pathElement.setAttribute('d', d))

    morph.morphTo(star)   // Morph from circle to star

    // Calling morphTo() again retargets from the current shape, e.g. on click:
    pathElement.addEventListener('click', () => morph.morphTo(circle)) // Morph back
    // README:end
    morph.subscribe((d) => paths.push(d))
    clock!.runAll()
    expect(new Set(paths).size).toBeGreaterThan(5)
    expect(morph.getProgress()).toBe(1)
    const atStar = morph.getPath()
    expect(pathElement.getAttribute('d')).toBe(atStar)

    paths.length = 0
    pathElement.dispatchEvent(new Event('click'))
    clock!.runAll()
    expect(new Set(paths).size).toBeGreaterThan(5)
    expect(pathElement.getAttribute('d')).toBe(morph.getPath())
    expect(morph.getPath()).not.toBe(atStar)
  })

  it('Slow-motion debugging', () => {
    // README:begin
    globalLoop.setTimeScale(0.1) // every animation at 10% speed
    expect(globalLoop.getTimeScale()).toBe(0.1) // (test)
    globalLoop.setTimeScale(1)   // back to normal
    // README:end
    expect(globalLoop.getTimeScale()).toBe(1)
  })
})

describe('README examples (React)', () => {
  it('Basic Spring Animation', async () => {
    useClock()
    // README:begin
    function Box() {
      const [isOpen, setIsOpen] = useState(false)
      const style = useSpring({
        scale: isOpen ? 1.2 : 1,
        opacity: isOpen ? 1 : 0.5,
      })

      return (
        <Animated.div
          onClick={() => setIsOpen(!isOpen)}
          style={{ transform: `scale(${style.scale})`, opacity: style.opacity }}
        />
      )
    }
    // README:end
    const { container } = render(<Box />)
    const box = container.firstElementChild as HTMLElement
    expect(box.style.transform).toBe('scale(1)')
    expect(box.style.opacity).toBe('0.5')
    fireEvent.click(box)
    await runAll()
    expect(box.style.transform).toBe('scale(1.2)')
    expect(box.style.opacity).toBe('1')
  })

  it('Gesture Props', async () => {
    useClock()
    // README:begin
    function InteractiveButton() {
      return (
        <Animated.button
          whileHover={{ scale: 1.05, backgroundColor: '#3b82f6' }}
          whileTap={{ scale: 0.95 }}
          whileFocus={{ boxShadow: '0 0 0 3px rgba(59, 130, 246, 0.5)' }}
        >
          Click Me
        </Animated.button>
      )
    }
    // README:end
    const { getByText } = render(<InteractiveButton />)
    const button = getByText('Click Me')
    expect(button.tagName).toBe('BUTTON')
    fireEvent.pointerEnter(button, { pointerType: 'mouse' })
    fireEvent.mouseEnter(button)
    await runAll()
    expect(button.style.transform).toContain('scale(1.05)')
    expect(button.style.backgroundColor).toBe('rgb(59, 130, 246)')
  })

  it('Exit Animations', async () => {
    useClock()
    // README:begin
    function Modal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
      return (
        <AnimatePresence>
          {isOpen && (
            <Animated.div
              key="modal"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              onClick={onClose}
            >
              Modal Content
            </Animated.div>
          )}
        </AnimatePresence>
      )
    }
    // README:end
    const onClose = vi.fn()
    const view = render(<Modal isOpen onClose={onClose} />)
    await runAll()
    const modal = view.getByText('Modal Content')
    expect(modal.style.opacity).toBe('1')
    fireEvent.click(modal)
    expect(onClose).toHaveBeenCalledTimes(1)
    view.rerender(<Modal isOpen={false} onClose={onClose} />)
    expect(view.queryByText('Modal Content')).not.toBeNull() // still exiting
    await runAll()
    expect(view.queryByText('Modal Content')).toBeNull()
  })

  it('Variants System', async () => {
    useClock()
    // README:begin
    const cardVariants = {
      hidden: { opacity: 0, y: 20 },
      visible: { opacity: 1, y: 0, scale: 1 },
      hover: { opacity: 1, y: 0, scale: 1.05 },
    }

    function Card() {
      const { values, setVariant } = useVariants({
        variants: cardVariants,
        initial: 'hidden',
        animate: 'visible',
      })

      return (
        <div
          style={{
            opacity: values.opacity as number,
            transform: `translateY(${values.y}px) scale(${values.scale})`,
          }}
          onMouseEnter={() => setVariant('hover')}
          onMouseLeave={() => setVariant('visible')}
        />
      )
    }
    // README:end
    const { container } = render(<Card />)
    const card = container.firstElementChild as HTMLElement
    await runAll()
    expect(card.style.opacity).toBe('1')
    expect(card.style.transform).toBe('translateY(0px) scale(1)')
    fireEvent.mouseEnter(card)
    await runAll()
    expect(card.style.transform).toBe('translateY(0px) scale(1.05)')
  })

  it('Staggered lists with variants', async () => {
    useClock()
    // README:begin
    const MotionLi = createMotionComponent('li', {
      variants: { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } },
    })

    function List({ items }: { items: { id: string; label: string }[] }) {
      return (
        <ul>
          <VariantProvider variant="visible" transition={{ staggerChildren: 60 }}>
            {items.map((item) => <MotionLi key={item.id} initial="hidden">{item.label}</MotionLi>)}
          </VariantProvider>
        </ul>
      )
    }
    // README:end
    const items = [
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'Beta' },
      { id: 'c', label: 'Gamma' },
    ]
    const { getByText } = render(<List items={items} />)
    const [alpha, beta, gamma] = items.map((item) => getByText(item.label))
    expect(alpha!.style.opacity).toBe('0')
    await act(async () => clock!.advance(70))
    // staggered: the first item has started, the last has not
    expect(Number(alpha!.style.opacity)).toBeGreaterThan(0)
    expect(gamma!.style.opacity).toBe('0')
    await runAll()
    for (const li of [alpha, beta, gamma]) expect(li!.style.opacity).toBe('1')
  })

  it('Draggable with momentum and constraints', () => {
    const logs: unknown[] = []
    vi.spyOn(console, 'log').mockImplementation((value: unknown) => logs.push(value))
    // README:begin
    function Sheet() {
      const bounds = useRef<HTMLDivElement>(null)
      return (
        <div ref={bounds} className="area">
          <Animated.div
            drag
            dragConstraints={bounds}
            dragElastic={0.2}
            whileDrag={{ scale: 1.05 }}
            onDragEnd={(_e, info) => console.log(info.velocity)} // px/s
          />
        </div>
      )
    }
    // README:end
    const { container } = render(<Sheet />)
    const area = container.querySelector('.area')!
    expect(area.firstElementChild).toBeInstanceOf(HTMLDivElement)
    // Drag behaviour itself is covered by the React drag suites and the browser tests
    expect(logs).toEqual([])
  })

  it('Inertia with useMomentum', async () => {
    useClock()
    // README:begin
    function Flick() {
      const { value, push } = useMomentum({ friction: 0.95, bounds: { min: 0, max: 400 } })
      // push() takes px per 60fps frame, not px/s: 1200 px/s → push(1200 / 60)
      return <Animated.div style={{ x: value }} onClick={() => push(1200 / 60)} />
    }
    // README:end
    const { container } = render(<Flick />)
    const el = container.firstElementChild as HTMLElement
    fireEvent.click(el)
    await runAll()
    // 20 px/frame with friction 0.95 travels 20 * 0.95 / 0.05 = 380 px (inside the 0..400 bounds)
    const x = Number(/translateX\(([\d.]+)px\)/.exec(el.style.transform)?.[1])
    expect(x).toBeGreaterThan(370)
    expect(x).toBeLessThanOrEqual(400)
  })

  it('Drag with Snap Points', () => {
    // README:begin
    function DraggableCard() {
      const [pos, api] = useDrag({
        bounds: { left: -100, right: 100, top: -50, bottom: 50 },
        snap: {
          grid: { x: 50, y: 50 }, // Snap to grid
          snapOnRelease: true,
        },
      })

      return <div ref={api.ref} style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }} />
    }
    // README:end
    const { container } = render(<DraggableCard />)
    expect((container.firstElementChild as HTMLElement).style.transform).toBe('translate(0px, 0px)')
  })
})

/** README import specifier -> the source module the test aliases it to. */
const entries: Record<string, Record<string, unknown>> = {
  react: React,
  '@oxog/springkit': core,
  '@oxog/springkit/react': reactEntry,
  '@oxog/springkit/testing': testing,
}

function readmeBlocks(): string[] {
  const readme = readFileSync(readmePath, 'utf8')
  return [...readme.matchAll(/```(?:ts|typescript|js|javascript|tsx|jsx)\n([\s\S]*?)```/g)].map(
    (m) => m[1] as string
  )
}

describe('README imports', () => {
  it('every name a README block imports is exported by that entry', () => {
    let checked = 0
    for (const block of readmeBlocks()) {
      for (const m of block.matchAll(/^import \{([^}]*)\} from '([^']+)'$/gm)) {
        const entry = entries[m[2] as string]
        expect(entry, m[2]).toBeDefined()
        for (const name of (m[1] as string).split(',').map((n) => n.trim())) {
          expect(entry?.[name], `${name} from ${m[2]}`).toBeDefined()
          checked++
        }
      }
    }
    expect(checked).toBe(34)
  })

  it('a block with imports imports every package export and hook it uses', () => {
    const exported = new Set([...Object.keys(core), ...Object.keys(reactEntry), ...Object.keys(testing)])
    for (const block of readmeBlocks()) {
      if (!block.startsWith('import ')) continue
      const imported = new Set(
        [...block.matchAll(/^import \{([^}]*)\} from '[^']+'$/gm)].flatMap((m) =>
          (m[1] as string).split(',').map((n) => n.trim())
        )
      )
      const defined = new Set(
        [...block.matchAll(/function (\w+)|const (\w+) =/g)].map((m) => m[1] ?? m[2])
      )
      const used = [
        ...block.matchAll(/(?<![.\w])(\w+)\(/g),
        ...block.matchAll(/<([A-Z]\w*)/g),
      ].map((m) => m[1] as string)
      for (const name of used) {
        if ((exported.has(name) || /^use[A-Z]/.test(name)) && !defined.has(name)) {
          expect(imported.has(name), `${name} is used but not imported:\n${block}`).toBe(true)
        }
      }
    }
  })
})

describe('README drift guard', () => {
  it('every README example is reproduced verbatim in this file', () => {
    const source = readFileSync(thisFile, 'utf8')
    const normalize = (code: string) => code.replace(/\s+/g, ' ').trim()
    // lines marked "(test)" record or check state inside an example; they are not part of it
    const reproduced = [...source.matchAll(/\/\/ README:begin\n([\s\S]*?)\/\/ README:end/g)].map(
      (m) => normalize((m[1] as string).replace(/^.*\/\/ \(test\)\n/gm, ''))
    )
    const blocks = readmeBlocks()
    for (const block of blocks) {
      // imports (also one in the middle of a block) are hoisted to the top of this file
      const code = normalize(block.replace(/^import [\s\S]*?from '[^']+'\n/gm, ''))
      expect(reproduced, code.slice(0, 60)).toContain(code)
    }
    expect(blocks).toHaveLength(19)
    expect(reproduced).toHaveLength(19)
  })
})
