import { type Engine, expect, mock, test } from 'claude-code/testing'

import { bashCall, bashResult, files, PANE, quietSession, SEATS_JSON } from './fixtures'

const SEATS = '/home/someone/.config/capybara-onsen/seats.json'
const START = { cwd: '/work/project', surface: 'terminal', isInteractive: true } as const

/** Whether the pane, drawn now, shows a text matching `re`. */
async function shows($: Engine, re: RegExp): Promise<boolean> {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const found = (await ui.find({ type: 'Text', text: re })) !== undefined
  await ui.unmount()
  return found
}

test('a configured Bash call opens a seat, and its result closes it', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  files(on, { [SEATS]: SEATS_JSON })
  await $.session.start(START)

  await $.session.append(bashCall('t1', '~/bin/my-seat.sh "check the plan"'))
  await clock.advance(1_100)
  expect(await shows($, /AGENTS 1/)).toBe(true)
  expect(await shows($, /Second opinion {2,}/)).toBe(true)
  expect(await shows($, /0 finished/)).toBe(true)

  await $.session.append(bashResult('t1', 'The plan reads well.'))
  expect(await shows($, /1 finished/)).toBe(true)
  expect(await shows($, /seat · Ask for a second look/)).toBe(true)
})

test('a Bash call that matches no seat changes nothing', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  files(on, { [SEATS]: SEATS_JSON })
  await $.session.start(START)

  await $.session.append(bashCall('t2', 'ls -la'))
  await $.session.append(bashResult('t2', 'total 0'))
  expect(await shows($, /AGENTS 0/)).toBe(true)
  expect(await shows($, /No run has finished yet/)).toBe(true)
})

test('a background seat closes when its output file ends with its exit code', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  const out = '/tmp/tasks/b1.output'
  files(on, { [SEATS]: SEATS_JSON, [out]: 'reviewing...\nNo blockers.\n[exited with code 0]\n' })
  await $.session.start(START)

  await $.session.append(bashCall('t3', 'my-review.sh "the diff"', true))
  await $.session.append(bashResult('t3', `Command running in background with ID: b1. Output is being written to: ${out}`))
  expect(await shows($, /AGENTS 1/)).toBe(true)
  expect(await shows($, /0 finished/)).toBe(true)

  await clock.advance(6_000)
  expect(await shows($, /1 finished/)).toBe(true)
  expect(await shows($, /review seat · Ask for a second look/)).toBe(true)
})

test('a foreground seat that fails closes as failed', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  files(on, { [SEATS]: SEATS_JSON })
  await $.session.start(START)

  await $.session.append(bashCall('t4', 'my-seat.sh "x"'))
  const result = bashResult('t4', 'Exit code 1')
  await $.session.append({ ...result, message: { ...result.message, content: [{ ...result.message.content[0]!, is_error: true }] } })
  expect(await shows($, /1 finished/)).toBe(true)
  expect(await shows($, /✕/)).toBe(true)
})

test('a /clear starts the history over', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  files(on, { [SEATS]: SEATS_JSON })
  await $.session.start(START)
  await $.session.append(bashCall('t5', 'my-seat.sh "x"'))
  expect(await shows($, /AGENTS 1/)).toBe(true)

  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { sessionId: 's1' } } as never)
  expect(await shows($, /AGENTS 0/)).toBe(true)
})

test('a foreground seat that prints words about the background still closes', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  files(on, { [SEATS]: SEATS_JSON })
  await $.session.start(START)

  await $.session.append(bashCall('t6', 'my-seat.sh "x"'))
  const long = `${'Looked at the plan. '.repeat(20)}A job runs in the background; its log is written to /var/log/job.output`
  await $.session.append(bashResult('t6', long))
  expect(await shows($, /1 finished/)).toBe(true)
})

test('demo mode never shows the names in the real seats file', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { HOME: '/home/someone' })
  quietSession(on)
  files(on, { [SEATS]: JSON.stringify([{ name: 'Zeta Private Seat', match: 'zeta.sh', model: 'zeta-model', kind: 'seat' }]) })
  await $.session.start(START)
  await $.session.append(bashCall('t7', 'zeta.sh "x"'))
  await clock.advance(1_100)
  expect(await shows($, /Zeta Private Seat/)).toBe(true)

  await $.command.run({ command: 'onsen', args: 'demo' } as never)
  await clock.advance(100)
  expect(await shows($, /Zeta|zeta/)).toBe(false)
  await clock.advance(2_000)
  expect(await shows($, /Zeta|zeta/)).toBe(false)
  expect(await shows($, /Second opinion/)).toBe(true)
})
