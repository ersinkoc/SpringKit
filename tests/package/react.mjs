// React adapter smoke test: SSR render and one shared core instance.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import * as React from 'react'

// scripts/check-package.mjs installs the peers (react) only; the renderer must
// share that React copy, so add the matching react-dom next to it.
const npmCli = process.env.npm_execpath
execFileSync(
  npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm',
  [
    ...(npmCli ? [npmCli] : []),
    'install',
    '--prefer-offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--no-package-lock',
    '--no-save',
    `react-dom@${React.version}`,
  ],
  { stdio: 'inherit', shell: !npmCli && process.platform === 'win32' }
)
const { renderToString } = await import('react-dom/server')
import * as core from '@oxog/springkit'
import * as adapter from '@oxog/springkit/react'

const require = createRequire(import.meta.url)
assert.equal(adapter.MotionValue, core.MotionValue)
assert.equal(require('@oxog/springkit/react').MotionValue, require('@oxog/springkit').MotionValue)
const html = renderToString(
  React.createElement(
    adapter.Animated.div,
    { initial: { opacity: 0 }, animate: { opacity: 1 } },
    'server'
  )
)
assert.match(html, /server/)
console.log('react smoke ok')
