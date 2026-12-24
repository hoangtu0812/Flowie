// Which pages the browser tab opens, and which of them an agent may see (DTD-2016): only one this computer serves itself.
// The daemon, the main process and the pane all decide with this.
// VI: Tab trình duyệt mở được trang nào, và agent được xem trang nào trong số đó (DTD-2016): chỉ trang do chính máy này phục vụ.
// VI: Daemon, tiến trình chính và pane đều quyết định bằng file này.

// The request the chat shows for it; only a person may allow it. VI: Yêu cầu mà chat hiện cho việc này; chỉ người dùng cho phép được.
export const BROWSER_TOOL = 'FlowieBrowser';

export type BrowserAccess = { chatId: string; worktreeId: string; origin: string; state: 'asking' | 'allowed' | 'denied' };
// What the tab's bar shows of its page. VI: Những gì thanh của tab hiện về trang.
export type BrowserPage = { url: string; title: string; loading: boolean; canGoBack: boolean; failed?: string };
export type BrowserStep = { worktreeId: string; chatId: string; agent: string; kind: 'open' | 'read' | 'click' | 'type' | 'shot'; x?: number; y?: number };

const LOCAL = /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:[a-z\d-]+\.)+localhost)$/;

// The origin of a page on this computer, else undefined. VI: Origin của trang trên máy này, không phải thì undefined.
export function localOrigin(address: string) {
   const url = URL.parse(address);
   return url && /^https?:$/.test(url.protocol) && LOCAL.test(url.hostname) ? url.origin : undefined;
}

// What was typed as a web address: http for this computer, https elsewhere; undefined for anything that is not a web page.
// VI: Chữ đã gõ thành địa chỉ web: http cho máy này, https cho nơi khác; undefined với thứ không phải trang web.
export function webAddress(typed: string) {
   const text = typed.trim();
   if (!text || /\s/.test(text)) return undefined;
   const whole = /^https?:\/\//i.test(text) ? text : /^(?:[a-z][a-z\d+.-]*:(?!\d)|\/)/i.test(text) ? undefined : (localOrigin(`http://${text}`) ? 'http://' : 'https://') + text;
   const url = whole ? URL.parse(whole) : null;
   return url && (localOrigin(url.href) || /[.:]/.test(url.hostname)) ? url.href : undefined;
}

export const hostOf = (address: string) => URL.parse(address)?.host ?? address;

// One plain `flowie browser` step, which needs no permission of its own as a command: the gate in the daemon asks about the
// page. Quoted words hold nothing a shell expands, on Windows too, and no option but --json is taken, so --text-file still asks.
// VI: Đúng một bước `flowie browser` thường, không cần xin quyền riêng như một lệnh: cổng ở daemon hỏi về trang. Chữ trong dấu nháy
// VI: không chứa gì shell sẽ khai triển, kể cả trên Windows, và không nhận tuỳ chọn nào ngoài --json, nên --text-file vẫn hỏi.
const STEP = /^flowie browser (open|read|click|type|shot)(?: (?:--json|(?!-)[\p{L}\p{N}:/._-]+|"(?!-)[^"$`\\%!\r\n\u2018-\u201e]*"))*$/u;
export const browserStep = (toolName: string, command: string) =>
   /^(?:Bash|PowerShell)$/.test(toolName) ? (STEP.exec(command.trim())?.[1] as BrowserStep['kind'] | undefined) : undefined;
