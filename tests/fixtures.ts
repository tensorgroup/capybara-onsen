// Shared test fixtures: the pane instance, and what a quiet session's engine answers.
import type { On } from 'claude-code'

export const PANE = {
  plugin: 'capybara-onsen',
  component: 'Pane',
  requestId: 'capybara-onsen',
  props: {
    title: 'Capybara Onsen',
    isFocused: false,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 70 },
    view: {},
  },
} as const

export const SEATS_JSON = JSON.stringify([
  { name: 'Second opinion', match: 'my-seat.sh', model: 'seat-model-a', kind: 'seat', fruit: 'cherry' },
  { name: 'Fresh eyes', match: 'my-review.sh', model: 'my-review-model', kind: 'review' },
])

/** Files the session can read, by path; any other read fails as a missing file does. */
export function files(on: On, byPath: Record<string, string>): void {
  on('fs.read', (_, e) => {
    const text = byPath[e.path]
    if (text === undefined) throw new Error(`ENOENT: no such file, open '${e.path}'`)
    return { value: text }
  })
  on('fs.stat', (_, e) => {
    const text = byPath[e.path]
    if (text === undefined) throw new Error(`ENOENT: no such file, stat '${e.path}'`)
    return { value: { kind: 'file' as const, size: text.length, mtimeMs: 0, isLink: false } }
  })
}

/** A quiet session: no agents, no usage yet, no bw. */
export function quietSession(on: On): void {
  on('command.register', () => ({ value: { command: 'onsen' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('agent.list', () => ({ value: [] }))
  on('session.model', () => ({ value: 'claude-opus-9-3' }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] },
  }))
  on('process.run', () => {
    throw new Error('spawn bw ENOENT')
  })
}

/** The model's Bash call, as the conversation stores it. */
export function bashCall(id: string, command: string, isBackground = false) {
  return {
    message: {
      type: 'assistant' as const,
      role: 'assistant' as const,
      content: [{ type: 'tool_use' as const, id, name: 'Bash', input: { command, description: 'Ask for a second look', run_in_background: isBackground } }],
    },
    door: 'response' as const,
    origin: { kind: 'model' as const, model: 'claude-opus-9-3' },
    uuid: `row-${id}`,
  }
}

/** That call's result, as the conversation stores it. */
export function bashResult(id: string, text: string) {
  return {
    message: {
      type: 'user' as const,
      role: 'user' as const,
      content: [{ type: 'tool_result' as const, tool_use_id: id, content: text }],
    },
    door: 'tool-result' as const,
    origin: { kind: 'tool' as const, tool: 'Bash' },
    uuid: `row-result-${id}`,
  }
}
