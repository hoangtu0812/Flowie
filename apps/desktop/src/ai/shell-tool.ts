// The tools an agent runs a command with: Claude Code has PowerShell beside Bash on Windows. For what the person is shown; the checks that hold a bot back
// (read-only.ts, flowie-command.ts) name the tools themselves.
// VI: Các công cụ mà agent dùng để chạy lệnh: trên Windows, Claude Code có PowerShell bên cạnh Bash. Dùng cho phần hiện ra với người dùng; các chốt giữ bot
// VI: lại (read-only.ts, flowie-command.ts) tự nêu tên công cụ.
export const isShell = (tool: string) => tool === 'Bash' || tool === 'PowerShell';

// Whether a command runs tests and nothing else: it begins with a runner, and no other command is joined to it. A file or a branch named "test" is none.
// VI: Một lệnh có phải chỉ chạy bài thử không: nó bắt đầu bằng trình chạy thử, và không nối thêm lệnh nào. File hay nhánh tên "test" thì không tính.
const RUNNER = /^(?:(?:npm|pnpm|yarn)(?: run)? test|(?:npx|pnpm exec) (?:vitest|jest|playwright test)|(?:go|cargo|dotnet) test|pytest|node --test)(?=\s|$)/;
export const runsTests = (command: string) => RUNNER.test(command.trim()) && !/[;&|<>`\r\n]|\$\(/.test(command.trim());
