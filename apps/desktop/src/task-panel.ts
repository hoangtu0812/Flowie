import { ipcRenderer } from 'electron';
import { find } from './pane-page';

let open = false;

// The task page is another view, which the app lays over #task-slot. The pane only says where the slot
// is, or nothing while a dialog is open: a view lies above every part of the page, dialogs included.
// VI: Trang task là một view khác, được app đặt đè lên #task-slot. Pane chỉ báo vị trí ô đó, hoặc báo
// VI: trống khi đang mở hộp thoại: view nằm trên mọi phần của trang, kể cả hộp thoại.
function report() {
   const covered = [...document.querySelectorAll('dialog')].some((dialog) => dialog.open);
   if (!open || covered) return ipcRenderer.send('task-bounds', null);
   const { x, y, width, height } = find('#task-slot').getBoundingClientRect();
   ipcRenderer.send('task-bounds', { x, y, width, height });
}

function show(value: boolean) {
   open = value;
   find('#task-panel').hidden = !value;
   report();
}

export function prepareTaskPanel() {
   // The slot moves when the window is resized, and changes size when its divider is dragged.
   // VI: Ô thay đổi vị trí khi đổi kích thước cửa sổ, và đổi kích thước khi kéo đường chia của nó.
   const watch = new ResizeObserver(report);
   watch.observe(document.body);
   watch.observe(find('#task-slot'));
   new MutationObserver(report).observe(document.body, {
      subtree: true,
      attributeFilter: ['open'],
   });
   ipcRenderer.on('task-panel', (_event, code: string) => {
      find('#task-panel-code').textContent = code;
      show(true);
   });
   ipcRenderer.on('task-closed', () => show(false));
   find('#task-panel-close').addEventListener('click', () => {
      show(false);
      ipcRenderer.send('task-close');
   });
   find('#task-panel-out').addEventListener('click', () => ipcRenderer.send('task-out'));
}
