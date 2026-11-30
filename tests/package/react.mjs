// React adapter smoke test: SSR render and one shared core instance.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import * as React from 'react'
import { renderToString } from 'react-dom/server'
import * as core from '@oxog/springkit'
import * as adapter from '@oxog/springkit/react'

const require = createRequire(import.meta.url)
assert.equal(adapter.MotionValue, core.MotionValue)
assert.equal(require('@oxog/springkit/react').MotionValue, require('@oxog/springkit').MotionValue)
const html = renderToString(
  React.createElement(adapter.Animated.div, { initial: { opacity: 0 }, animate: { opacity: 1 } }, 'server')
)
assert.match(html, /server/)
console.log('react smoke ok')
