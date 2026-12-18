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

\`worktree rm\` refuses a worktree holding a worker, chat or terminal that is not yours.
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
