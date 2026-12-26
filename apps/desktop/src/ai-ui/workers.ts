// The workers that chats and terminals started (`flowie worker start`), from the records the daemon already keeps.
// A chat's state says when to read them again: a worker starts, reports and ends in a chat.
// VI: Các worker mà chat và terminal đã mở (`flowie worker start`), lấy từ bản ghi daemon đã giữ.
// VI: Trạng thái chat cho biết khi nào đọc lại: worker mở, báo cáo và kết thúc đều ở trong một chat.
import { create } from 'zustand';
import type { Worker } from '../ai/orchestration';
import type { Tab } from '../ai/types';
import { api } from './api';
import { frontTab, openContentTab, showFailure, useApp } from './store';
import { coordinatorOf } from './worker-tree';

// `from` is the chat or terminal the dialog gives work from; `answering` the workers' chats whose requests a Workers tile shows.
// VI: `from` là chat hay terminal mà hộp thoại giao việc từ đó; `answering` là chat của các worker có yêu cầu đang hiện trong một ô Workers.
export const useWorkers = create<{ workers: Worker[]; from?: Tab; answering: string[] }>(() => ({ workers: [], answering: [] }));

let timer: ReturnType<typeof setTimeout> | undefined;
export function refreshWorkers() {
   timer ??= setTimeout(() => {
      timer = undefined;
      void api.workers().then((workers) => useWorkers.setState({ workers }), () => {});
   }, 300);
}

export function listenToWorkers() {
   api.chat.onState(refreshWorkers);
   refreshWorkers();
}

export const startWorker = (from: Tab) => useWorkers.setState({ from });
// From the palette: for the chat or terminal in front, which the worker then reports to. VI: Từ bảng lệnh: cho chat hoặc terminal đang ở trước, và worker sẽ báo lại cho nó.
export function startWorkerHere() {
   const tab = frontTab();
   if (tab && coordinatorOf(tab, useApp.getState().ptyIdByTabId)) return startWorker(tab);
   showFailure({ vi: 'Hãy chọn một chat hoặc terminal trước: worker báo lại cho nơi đó.', en: 'Go to a chat or terminal first: that is where the worker reports.' });
}
// The Workers tile, about one chat or terminal, or about them all. VI: Ô Workers, về một chat hay terminal, hoặc về tất cả.
export function openWorkers(place: string, of?: Tab) {
   openContentTab(place, { contentType: 'workers', label: 'Workers', path: of && coordinatorOf(of, useApp.getState().ptyIdByTabId) });
}
