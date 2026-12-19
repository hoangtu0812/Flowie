// What agents are told about Flowie's orchestration, after Orca's skill
// (src/cli/skills/guides/orchestration.md): a one-line hint in every agent's instructions, the full
// guide `flowie skills get orchestration` prints, and the preamble a dispatched worker starts with.
// The guide ships with the CLI, so it always matches the version that runs.
// VI: Những gì agent được cho biết về điều phối của Flowie, theo skill của Orca: một dòng gợi ý trong chỉ dẫn
// VI: của mọi agent, hướng dẫn đầy đủ mà `flowie skills get orchestration` in ra, và phần mở đầu của một worker
// VI: được giao việc. Hướng dẫn đi kèm CLI nên luôn khớp với phiên bản đang chạy.

export const ORCHESTRATION_HINT =
   'This Flowie workspace can run work in other agents and worktrees with the `flowie` CLI. Before you split, parallelize or hand off work to another agent (for example "have Codex do the SQL part"), or when a prompt calls you a dispatched worker, run `flowie skills get orchestration` and follow it.';

export const ORCHESTRATION_GUIDE = `---
name: orchestration
description: Run work in separate Flowie worker agents, each in its own worktree, and get their results back.
---

# Flowie orchestration

Use this when the user asks to split work across agents or branches, to have another agent (Claude
Code, Codex, Antigravity) do part of it, or to report back when work is done. Searches and reading
in your own worktree stay with you.

## Start workers

    flowie worker start --worktree new-child --name <short-name> --agent <claude|codex|antigravity> --task "<task>" --request-id <id>

- \`--worktree new-child\` makes a worktree under yours; \`current\` shares yours; or pass a worktree id
  from \`flowie worktree list\`.
- Start independent workers together, then **end your turn**. Flowie wakes you with each worker's
  update; never poll and never run watch scripts.
- A task or message with quotes, \`%\` or \`!\` goes safest from a file: write it, then pass
  \`--task-file <path>\` (any option takes \`--<option>-file\`).
- Pick a fresh \`--request-id\` for each start. If a start fails, do not retry with a new id: rerun
  with the same id or tell the user.
- Add \`--keep-open\` when the user wants to keep working in the worker's chat afterwards.
- A worker runs with your chat's permission mode (Full access gives Full access). Pass
  \`--permission default|acceptEdits|bypassPermissions|plan\` to narrow it; it is never wider than yours.

## Talk to workers

    flowie send --to <worker-id> --type question|status|handoff "<message>"
    flowie inbox
    flowie worker stop <worker-id>

Mail to a worker from anyone but its coordinator waits in its inbox and starts nothing.
\`worker stop\` cancels one of your workers at once, also one waiting for an approval; a message sent to it later
starts it again.

## When Flowie wakes you

Each update arrives as a message from a worker ("Update from worker …"). Act on it: answer a
question with \`flowie send --to <worker-id> --type status "<answer>"\`, or report to the user when
all workers are done.

Flowie also writes for a worker that goes quiet, so you never wait on one that stopped:

- \`[turn_ended]\`: the worker ended its turn without \`worker done\` and without writing to you. Read its
  last words: tell it what to do next with \`flowie send\`, or \`flowie worker stop\` it.
- \`[failed]\`: its agent failed (the process died, a usage limit). Send it a message to retry, or stop it.
- \`[stalled]\`: its turn has shown nothing new for a long time. It may be running a long command; stop
  it only if it is clearly stuck.

## If you are a dispatched worker

Your first message says so and gives your worker id. Do the task in your worktree. Ask your
coordinator with \`flowie send --to coordinator --type question "<question>"\`, then end your turn;
the answer wakes you. When done, run \`flowie worker done --summary "<what you did, branch, PR>"\`.
Ending your turn without either tells your coordinator you stopped. Work you leave running in the
background (tests, builds) is waited for: when it ends, Flowie wakes you to carry on if you have not.

## Worktrees

    flowie worktree list
    flowie worktree create --name <name> [--parent current|--no-parent] [--agent <agent> --prompt "<brief>"]
    flowie worktree show <id>
    flowie worktree rm <id>
    flowie worktree prune --merged [--dry-run]

\`worktree rm\` refuses a worktree holding a worker, chat or terminal that is not yours. \`worktree prune --merged\`
removes worktrees Flowie made whose HEAD and branch are already in origin/<default branch> (freshly fetched),
with no changed, untracked or ignored files other than build output such as node_modules or dist and no
nested repository, through \`git worktree remove\` without --force, skipping
the primary worktree, your own, any a worker runs in and any holding someone else's chat or terminal;
\`--dry-run\` only lists them. Anything in doubt is kept.
`;

// The first message a worker gets. VI: Tin nhắn đầu tiên một worker nhận.
export function workerPreamble(workerId: string, coordinator: string, task: string) {
   return [
      `You are a dispatched worker in Flowie (worker id ${workerId}), started by ${coordinator}.`,
      'Do the task below in your current worktree.',
      'To ask your coordinator: `flowie send --to coordinator --type question "<question>"`, then end your turn; the answer wakes you.',
      'When you are done: `flowie worker done --summary "<what you did, branch, PR>"`.',
      'For the full guide: `flowie skills get orchestration`.',
      '',
      'Task:',
      task,
   ].join('\n');
}

// What agents are told about AI Workspace themes (DTD-1783): one line in every chat's instructions and the guide
// `flowie skills get theme` prints, so a bot asked for "a calm dark theme with a green accent" can write, check and
// apply one. The token names match theme-format.ts; the CLI refuses anything else with the reasons.
// VI: Những gì agent được cho biết về theme của AI Workspace (DTD-1783): một dòng trong chỉ dẫn của mọi chat và hướng
// VI: dẫn `flowie skills get theme` in ra, để bot được nhờ "theme tối dịu nhấn xanh lá" viết, kiểm tra và áp dụng được.
// VI: Tên token khớp theme-format.ts; CLI từ chối mọi thứ khác kèm lý do.
export const THEME_HINT =
   'When the user asks to change how Flowie Desktop looks (theme, colours, fonts, terminal colours, falling snow or rain, a frosted chat box), run `flowie skills get theme` and follow it.';

export const THEME_GUIDE = `---
name: theme
description: Create, apply and reset AI Workspace themes in Flowie Desktop with the flowie CLI.
---

# Flowie Desktop themes

Use this when the user asks to change how Flowie Desktop (AI Workspace) looks: a colour theme, fonts,
text size, terminal colours, corner radius, density, a chat wallpaper, or effects: falling snow or rain
behind the chat and a frosted chat box ("a winter theme", "make it snow").

## Commands

    flowie theme list                         # * marks the theme in use
    flowie theme show [<id>]                  # a theme's JSON; no id = the theme in use
    flowie theme set <id> --file theme.json [--apply]
    flowie theme apply <id>
    flowie theme reset                        # back to following the Flowie page (light/dark)
    flowie theme remove <id>                  # custom themes only

Built-in ids: light, dark, nord, dracula, tokyo-night, gruvbox-dark, solarized-light, one-light,
high-contrast, flowie-winter (light, snow and a frosted chat box). A change shows at once; nothing restarts.

## Making a theme

1. Start from the closest built-in: \`flowie theme show nord\` (or \`one-light\` for a light theme,
   \`flowie-winter\` for a theme with snow).
2. Write theme.json with only the fields below; leave out what you do not change (it comes from \`base\`).
3. \`flowie theme set <id> --file theme.json\`. If it is refused, the reply lists every problem: fix them
   all and run it again.
4. Apply it when the user asked for it (\`--apply\` or \`flowie theme apply <id>\`), and tell them they can
   go back with \`flowie theme reset\` or Settings › Appearance › Default.

## Format (JSON, at most 64 KiB; unknown fields and bad values are refused, never ignored)

    {
      "id": "calm-green",                 // a-z, 0-9, "-" (1-40), not a built-in id
      "label": "Calm Green",
      "base": "dark",                     // "dark" or "light": where every missing value comes from
      "colors": { "background": "#1b2120", "foreground": "#dfe7e2", "primary": "#5fb87f" },
      "terminal": { "green": "#5fb87f", "brightGreen": "#7fd39b" },
      "fonts": { "ui": "Inter, 'Segoe UI', sans-serif", "mono": "'JetBrains Mono', Consolas, monospace",
                 "size": 13, "terminalSize": 13 },
      "radius": 8,
      "density": "default",
      "wallpaper": { "file": "leaves.png", "opacity": 0.2 },
      "effects": { "background": "snow", "composer": "frost", "intensity": 0.6 }
    }

(Comments above are for you; JSON files cannot hold comments.)

- Colours are hex only: #rgb, #rrggbb or #rrggbbaa.
- colors: background, foreground, card, popover, primary, primaryForeground, muted, mutedForeground,
  accent, border, ring, destructive, shellFrame (the frame around the work), sidebarAccent (selected
  row), tabActive, agentWorking, agentQuestion, agentDone, unread (also links), added, removed.
- terminal: background, foreground, cursor, cursorAccent, selectionBackground, black, red, green,
  yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue,
  brightMagenta, brightCyan, brightWhite.
- fonts: ui and mono are font lists (letters, digits, spaces, commas, quotes, "-"); size 11-18 px
  (interface text), terminalSize 9-24 px.
- radius 0-16 px; density compact, default or comfortable.
- wallpaper: a .png, .jpg or .webp of at most 4 MiB, copied into the themes folder (~/.flowie/themes),
  named without a path; opacity above 0 up to 1. It shows behind chats.
- effects: background "snow", "rain" or "none" (falls behind chats); composer "frost" or "none" (the
  chat box turns frosted glass with snow on its edge); intensity 0.1-1 (how many flakes or drops,
  default 0.6). Flowie draws them itself; a theme cannot bring CSS or script. They stop when the
  system asks for reduced motion or the window is hidden, and the user can turn them off in
  Settings › Appearance › Theme effects whatever the theme says. Frost stays off when the theme's
  foreground or mutedForeground would fall below 4.5:1 on the glass (the background at 90% with a
  pale frost in the corners): keep both at least 5:1 on background to be safe.

## A winter theme

When asked for a winter or snowy look, start from \`flowie theme show flowie-winter\`, keep its effects and
change what the user asked (a dark winter: base "dark" with deep blue colours and the same effects).
For a lighter snowfall lower intensity to 0.3; for rain use "background": "rain".

## Good themes

- Keep text readable: foreground on background and card at least 4.5:1, primaryForeground on primary
  at least 4.5:1, accents and agent colours at least 3:1.
- Keep agentWorking, agentQuestion and agentDone clearly different (working, needs you, done).
- Only the AI Workspace changes; the Flowie web page and the window's title bar keep their own light
  or dark look.
`;
