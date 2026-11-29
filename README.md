# Capybara Onsen

A Claude Code plugin. It opens a pane beside the chat. The pane shows the agents of your
session as capybaras that soak in a hot spring (an onsen), or as fruit on a tree.

## Install

Type these two lines at the prompt of a Claude Code session in a terminal:

```
/plugin marketplace add tensorgroup/capybara-onsen
/plugin install capybara-onsen@capybara-onsen
```

Then restart Claude Code. The pane opens by itself at the start of each session. Type `/onsen`
to open it by hand, and `/onsen auto off` to stop it from opening by itself.

From a shell, the same install is:

```sh
claude plugin marketplace add tensorgroup/capybara-onsen
claude plugin install capybara-onsen@capybara-onsen
```

No other setup is necessary. The seats file and Balancewheel are optional (see Configuration).

![The onsen theme in demo mode](docs/screenshot.png)

![The orchard theme in demo mode](docs/screenshot-orchard.png)

Both pictures come from demo mode (`/onsen demo`). The agents, seats and costs in them are
made up.

## Commands

| Command | What it does |
| --- | --- |
| `/onsen` | Opens the pane. |
| `/onsen demo` | Turns demo mode on or off. Demo mode shows made-up agents, seats, history and costs. Use it for screenshots. |
| `/onsen theme onsen` | Draws the hot spring. |
| `/onsen theme orchard` | Draws the fruit tree. |
| `/onsen auto off` | The pane no longer opens by itself. It opens only when you type `/onsen`. |
| `/onsen auto on` | From the next session, the pane opens at the start, and the other agent visualizers do not. |

The auto-open setting is the `/config` row "Open at session start" (`agentVisualizerAutoOpen`).
It stays for later sessions.

## One agent visualizer at a time

Capybara Onsen is an *agent visualizer*: a plugin that shows the agents of the session. If you
install more than one, they show the same agents, so only one opens at the start of a session:

- **Install.** The first session after an install turns auto-open off in the other agent
  visualizers, and a toast names them. `/onsen auto off` stops the onsen from opening at
  start; to have another one open at start again, use its own `auto on`. An update from a
  version before 0.2.0 claims once too. If two installs claim in the same session, the one
  whose name sorts first opens at start.
- **Safety.** If another agent visualizer opens while the onsen is open, the onsen closes and a
  toast says why. `/onsen` opens it again, and the other one closes.
- **`/config`.** Turning "Open at session start" on in `/config` does not turn the others off.
  `/onsen auto on` does.

### The agent visualizer protocol

Any plugin can join. No plugin names another; each keeps its own copy of
[`hooks/agent-visualizer.ts`](hooks/agent-visualizer.ts), which has the code for the rules
below. A plugin is an agent visualizer when it has all of these:

1. The keyword `agent-visualizer` in `plugin.json` `keywords`.
2. The `userConfig` field `agentVisualizerAutoOpen`: a boolean, default `true`. True means
   "open the view at the start of each session".
3. The `userConfig` field `agentVisualizerClaimed`: a boolean, default `false`. A
   `config.describe` hook hides it from `/config`. An uninstall clears both fields.
4. Two state keys of its own:
   - `agentVisualizer`, shape `agent-visualizer-1`, value `{ title, command, openedAt, isAuto }`.
     The plugin writes it each time its view opens and the engine places the view.
   - `agentVisualizerClaim`, shape `agent-visualizer-claim-1`, value `{ at }`. The plugin
     writes it when it claims.
5. Two `state.set` hooks with the matchers `{ key: 'agentVisualizer' }` and
   `{ key: 'agentVisualizerClaim' }`. A matcher that names the key alone hears every plugin's
   write of that key; a `{ plugin: '*' }` matcher does not.

What the plugin does:

- **At the start of an interactive session** (not in `claude -p`), from a timer, because the
  `/config` rows come a moment after `session.start`. The steps go through one start-up record
  in the plugin's own `$.state`, and each step is a compare-and-set (`ifVersion`). Writing a
  plugin's own `/config` row reloads it, and the old copy and the new copy can both run, so
  only one of them may win each step.
  1. A claimed install reads its own `agentVisualizerAutoOpen` row and decides.
  2. An install with `agentVisualizerClaimed` false claims: it writes `agentVisualizerClaim`,
     sets every other `*.agentVisualizerAutoOpen` row that is true to false, and writes its own
     `agentVisualizerClaimed` last.
  3. A moment later (1 s) it settles. If some row still opens at start, the rows stand. If none
     does, the claimer whose name sorts first among the claimers it heard turns itself on.
     Then it shows a toast that names the plugins it turned off.
  4. The record keeps the decision, and one copy alone opens the view.
  5. Once the start-up is over, a reload in the same session neither runs it again nor opens
     the view.
- **`/<command> auto on|off`**: it sets its own row. `on` sets the others to false first. The
  own row comes last because writing it reloads the plugin.
- **When another plugin writes `agentVisualizer`**: if the other `openedAt` is later than its
  own (at the same moment: if the other plugin's name sorts first) and its view is open, it
  closes the view, stops work it does only for the view, and shows a toast. It reads "open"
  from `$.ui.panes()`, which the person's own close and a reload keep right. An announce that
  comes while its own open is still on its way closes the view once the open lands.

## What the pane shows

- **Header.** Session time, cost, agents started, agents at work, and the use of the rate
  limits (`5H USED`, `7D USED`) when Claude Code reports them. The cost has the mark `≈`. It
  is the estimate that `/cost` shows, not a bill.
- **The scene.** Each agent of the session is a runner in the scene:
  - The main agent is a capybara with a yuzu on its head (in the orchard: a golden apple).
  - A subagent is a capybara that wears the headwear of its model family, in the family
    color:
    - Haiku: a sprig of cherry blossom (a haiku is a short spring poem).
    - Sonnet: a ruff collar and a quill behind the ear (Shakespeare's sonnets).
    - Opus: a horned opera helmet (an opus is a grand work).
    - Fable: a pointed wizard hat with stars (fables and fairy tales).
    - Other families: a folded onsen towel in a neutral color.

    In the orchard, each family is a fruit: Haiku a cherry, Sonnet a plum, Opus a
    pomegranate, Fable a peach, other families a pear.
  - A review seat (`"kind": "review"` in the seats file) is a capybara with reading glasses.
    When its model is of a known family, it also wears that family's headwear.
  - Another seat (a command-line tool of another vendor) is a floating fruit. Each seat has
    its own fruit: yuzu, cherry, grapes, blueberries, orange, strawberry or peach.
- **Size, speed and color.** These rules apply in both themes:
  - Size grows with context, in four steps, from small (just started) to about twice as
    large (near a full context window).
  - Speed falls as context fills: slower = fuller context. A full context is heavy: slower,
    dearer, and near compaction. A fresh run moves briskly; a capybara near a full context
    barely paddles. In the orchard, a heavy fruit sways slowly. A seat with no known context
    window moves at the middle speed.
  - Color grows with run time. A new run is pale. It has full color after about ten
    minutes, and a slightly deeper color after thirty minutes.
- **Motion.** Capybaras blink, and they turn to face where they swim. A finished agent
  climbs out onto the bench and leaves a moment later. In the orchard, a new run grows from
  a bud to a blossom to a fruit. Heavier fruit pull their branch down. A finished fruit
  falls into the basket and leaves a moment later.
- **Key.** In a wide pane, the key is beside the scene. In a narrow pane, the key is short
  lines below the scene. The main agent comes first, then the families from least to most
  powerful, then the other seats in alphabetical order, then the review seats. Each family
  shows the newest model version seen in the session. Before the session sees a version,
  the key shows the family name only.
- **LIVE.** One line for each agent at work: name, model, a context bar, and age.
- **MAIN CONTEXT.** The context of the main agent on a fixed scale from 0 to 100%. The
  chart is stacked by what fills the context, with the parts that `/context` reports:
  system prompt, tools, MCP tools, memory, skills, and messages.
- **AGENTS AT WORK.** A timeline with one colored block for each agent at work in each time
  column.
- **HISTORY.** The finished runs: name, model, run time, peak context, cost when it is
  known, and a few words about what the run did.

## Pictures and text

In Ghostty, kitty and iTerm2 (3.5 or later), the pane draws the scene with small pictures.
The pictures (sprites) are made in code. The only image files in the repository are the
icon and the screenshots.

In other terminals, the pane draws the scene with text characters and emoji. The option
`pictures` changes this:

- `auto` (the default) draws pictures in Ghostty, kitty and iTerm2, and text in other
  terminals.
- `on` always tries to draw pictures. If the terminal cannot draw a picture, Claude Code
  shows the text in its place.
- `off` always draws text.

## Configuration

Claude Code asks for these options when you install the plugin. To change them later, open
`/config`.

| Option | Default | What it does |
| --- | --- | --- |
| `theme` | `onsen` | `onsen` or `orchard`. `/onsen theme` sets the theme for the session. |
| `pictures` | `auto` | `auto`, `on` or `off`. See Pictures and text. |
| `seatsPath` | `~/.config/capybara-onsen/seats.json` | The path of the seats file. |
| `bwPath` | `bw` | The Balancewheel command. Keep `bw` to find it on your PATH. |
| `agentVisualizerAutoOpen` | `true` | Opens the pane at the start of each session. `/onsen auto on` also turns it off in the other agent visualizers. See One agent visualizer at a time. |

### The seats file

A seat is a command-line tool that you run through Bash, for example a review script or
the tool of another vendor. Write the seats file to show these tools in the pane. The file
is a JSON list:

```json
[
  { "name": "Second opinion", "match": "my-seat.sh", "model": "my-model", "kind": "seat", "fruit": "cherry" },
  { "name": "Fresh eyes", "match": "my-review.sh", "model": "my-review-model", "kind": "review" }
]
```

[`examples/seats.json`](examples/seats.json) has a longer example.

| Field | Necessary | What it does |
| --- | --- | --- |
| `name` | yes | The name that the pane shows. |
| `match` | yes | Plain text. When the first 4 KB of a Bash command contain this text, the call shows as this seat while it runs. An empty `match` is not used. |
| `model` | no | The model label that the pane shows. |
| `kind` | no | `seat` (a floating fruit, the default) or `review` (a capybara with glasses). |
| `fruit` | no | `yuzu`, `cherry`, `grapes`, `blueberries`, `orange`, `strawberry` or `peach`. If you do not give a fruit, the plugin selects one from the name. |
| `color` | no | A color such as `#e5414e`, for the lists and charts. |
| `runtime` | no | `codex`, `claude`, `pi` or `kimi`: the tool whose session files tell the context of the seat. |
| `home` | no | The folder of that tool's session files. The plugin reads session files only when an entry gives both `runtime` and `home`. |
| `window` | no | The context window of the seat model in tokens, when the session files do not tell it. |

A seat run starts when the model makes a Bash call that matches. A seat run ends:

- when the result of the call comes back (a call in the foreground);
- when the output file of the call ends with `[exited with code N]` (a call in the
  background);
- when `bw live` reports that the run ended; or
- after two hours, as "end not known".

## How the plugin reads data

- **Every second**, from Claude Code itself: the list of agents (`$.agent.list()`), the
  usage of the session (`$.session.usage()`), and the model (`$.session.model()`). About
  once a minute it also gets a local estimate of what fills the context. This estimate
  sends no request.
- **Seats**: The plugin reads the rows that the conversation stores. When an assistant row
  holds a Bash call that matches the seats file, the seat opens. The result row with the
  same call id closes it. The plugin does not hook the Bash tool itself, so you can still
  move a Bash call to the background (ctrl+b).
- **Balancewheel (optional)**: When [Balancewheel](https://github.com/tensorgroup/balancewheel)
  is installed, the plugin runs `bw live --json` every 5 seconds, with a limit of 10 seconds
  and at most one call at a time. The header shows the age of the data. When `bw` is not
  installed or fails, the plugin tries again after one minute and shows nothing for it.
- **Seat session files (optional)**: For a seats-file entry with `runtime` and `home`, the
  plugin reads the end of that tool's own session files every 5 seconds:
  - Codex CLI: the `token_count` events.
  - Claude Code transcripts: the usage of each message, with each message id counted once.
  - pi sessions: `usage`, with `cost.total`.
  - Kimi Code: `token_counting.measured`, found through its `session_index.jsonl`.

## Privacy

The plugin reads only local files and the APIs of Claude Code. It sends nothing to any
place. It runs no network requests. The only program it starts is `bw`, and only when `bw`
is installed. It writes no files. It keeps its state in the state of the Claude Code
session.

## Development

```sh
claude --plugin-dir .                          # run a session with the plugin loaded from this folder
claude plugin validate .                       # check the manifest and the hooks module
claude plugin test .                           # run the tests in tests/
node --import ./scripts/lib/load.mjs scripts/screenshot.mjs onsen      # docs/screenshot.png
node --import ./scripts/lib/load.mjs scripts/screenshot.mjs orchard    # docs/screenshot-orchard.png
node --import ./scripts/lib/load.mjs scripts/sprites.mjs               # print the sprites as text art
```

The scripts need Node 22.18 or later (Node strips the TypeScript types). The screenshot
script uses the same layout code as the pane, a bitmap font made in code, and the zlib
module of Node to write the PNG.

To type-check, make a `tsconfig.json` as the header of the plugin API types says, and run
`tsc -p` on it. When Claude Code loads the plugin from this folder, it writes the types to
`.claude-plugin/types/`. Git ignores that folder.

## Credits

The sprites, the bitmap font and the code are original work of Tensor Group, made for this
plugin. They contain no characters, names or art from any game or brand.

## License

MIT. See [LICENSE](LICENSE).
