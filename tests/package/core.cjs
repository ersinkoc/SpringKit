// CommonJS smoke test against the installed package.
const assert = require('node:assert/strict')
const { spring, animate } = require('@oxog/springkit')
const { readStyle, writeStyle } = require('@oxog/springkit/dom')
const { installTestClock } = require('@oxog/springkit/testing')

const clock = installTestClock()
try {
  const animation = spring(0, 50).start()
  clock.runAll()
  assert.equal(animation.getValue(), 50)
  animation.destroy()

  // Shared transform state between require('@oxog/springkit') and '/dom'
  const el = { style: { transform: '', setProperty() {}, getPropertyValue: () => '' } }
  animate(el, { y: 20 }, { duration: 50 })
  clock.runAll()
  assert.equal(readStyle(el, 'y'), 20)
  writeStyle(el, 'rotate', 45)
  assert.equal(el.style.transform, 'translate3d(0px, 20px, 0px) rotate(45deg)')
} finally {
  clock.uninstall()
}
console.log('core CJS smoke ok')
