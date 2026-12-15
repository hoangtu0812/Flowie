export type Failure = { vi?: string; en?: string; detail?: string };

export const find = <T extends HTMLElement>(selector: string) =>
   document.querySelector<T>(selector)!;
export const nameOf = (path: string) => path.split(/[\\/]/).pop()!;
export const language = () => (document.documentElement.lang === 'en' ? 'en' : 'vi');

// The folder is named after the task, with a number when it is not the first.
// VI: Thư mục mang tên task, thêm số nếu không phải cái đầu tiên.
export const taskOf = (path: string) => /^[A-Z0-9]{1,12}-\d{1,9}/.exec(nameOf(path))?.[0];

export function showFailure(selector: string, error?: Failure) {
   const problem = find(selector);
   problem.hidden = !error;
   problem.textContent = error?.detail ?? error?.[language()] ?? '';
}
