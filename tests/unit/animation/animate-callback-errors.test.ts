import { describe, it, expect, vi, afterEach } from 'vitest'
import { animate } from '@oxog/springkit'
import { installTestClock, type TestClock } from '@oxog/springkit/testing'

// animate() isolates a throwing onComplete so `finished` still settles, but it
// used to discard the error without reporting it anywhere (every other
// SpringKit callback is logged with console.error), so a bug in user code
// disappeared silently.
describe('animate onComplete errors are reported, not swallowed', () => {
  let clock: TestClock | null = null

  afterEach(() => {
    clock?.uninstall()
    clock = null
    vi.restoreAllMocks()
    document.body.textContent = ''
  })

  it('logs an error thrown by onComplete after the animation settles', async () => {
    clock = installTestClock()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const element = document.body.appendChild(document.createElement('div'))
    const error = new Error('user onComplete failed')

    const controls = animate(
      element,
      { x: 10 },
      {
        stiffness: 1000,
        damping: 100,
        onComplete: () => {
          throw error
        },
      }
    )
    clock.runAll()
    await controls.finished
    // The keyframe chain settles over a few microtasks
    for (let i = 0; i < 10; i++) await Promise.resolve()

    expect(controls.isAnimating()).toBe(false)
    expect(consoleError).toHaveBeenCalledWith('[SpringKit] animate onComplete error:', error)
  })

  it('logs an error thrown by onComplete for an empty target', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const element = document.body.appendChild(document.createElement('div'))
    const error = new Error('user onComplete failed')

    const controls = animate(
      element,
      {},
      {
        onComplete: () => {
          throw error
        },
      }
    )
    await controls.finished

    expect(consoleError).toHaveBeenCalledWith('[SpringKit] animate onComplete error:', error)
  })
})
