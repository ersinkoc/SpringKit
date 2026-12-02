// Smoke test against the installed package (run by scripts/check-package.mjs).
import assert from 'node:assert/strict'
import { spring, animate, globalLoop, createMotionValue } from '@oxog/springkit'
import { readStyle, writeStyle } from '@oxog/springkit/dom'
import { installTestClock } from '@oxog/springkit/testing'

// Minimal style target: the transform shorthand never touches the DOM API
const element = () => ({ style: { transform: '', setProperty() {}, getPropertyValue: () => '' } })

const clock = installTestClock()
try {
  // A spring settles exactly on its target and leaves the loop
  const values = []
  const animation = spring(0, 100, { onUpdate: (v) => values.push(v) }).start()
  clock.runAll()
  assert.equal(animation.getValue(), 100)
  assert.ok(values.length > 2 && values.every(Number.isFinite))
  assert.equal(globalLoop.size, 0)
  animation.destroy()

  // A huge frame gap (background tab) cannot blow the simulation up
  const jump = spring(0, 1, { stiffness: 1000, damping: 40 }).start()
  clock.advance(16)
  clock.advance(60_000)
  assert.ok(Number.isFinite(jump.getValue()))
  jump.destroy()

  // The core entry and the DOM entry share one transform state per element:
  // a transform animated by animate() survives a write through the DOM entry
  const el = element()
  const controls = animate(el, { x: 100 }, { duration: 100 })
  clock.runAll()
  await controls.finished
  assert.equal(readStyle(el, 'x'), 100)
  writeStyle(el, 'scale', 2)
  assert.equal(el.style.transform, 'translate3d(100px, 0px, 0px) scale(2)')

  const mv = createMotionValue(0)
  mv.set(10)
  clock.runAll()
  assert.equal(mv.get(), 10)
  mv.destroy()
} finally {
  clock.uninstall()
}
console.log('core smoke ok')
