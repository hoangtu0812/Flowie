// The preload of the window's title bar (title-bar.html): its buttons tell the main process what to do,
// and it follows the page's light or dark theme and whether Back and Forward can go anywhere.
// VI: Preload của thanh tiêu đề cửa sổ (title-bar.html): các nút báo main process việc cần làm, và thanh tiêu đề theo
// VI: giao diện sáng/tối của trang cùng việc Back và Forward có đi được không.
import { ipcRenderer } from 'electron';

addEventListener('DOMContentLoaded', () => {
   const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
   if (process.platform === 'darwin') document.documentElement.classList.add('mac');
   for (const id of ['back', 'forward', 'workspace']) {
      button(id).addEventListener('click', () => ipcRenderer.send('title-bar', id));
   }
   // The menu opens below its button. VI: Menu mở ngay dưới nút của nó.
   button('menu').addEventListener('click', () => {
      const { left, bottom } = button('menu').getBoundingClientRect();
      ipcRenderer.send('title-bar', 'menu', Math.round(left), Math.round(bottom));
   });
   ipcRenderer.on('state', (_event, state: { dark?: boolean; back?: boolean; forward?: boolean; workspace?: boolean }) => {
      document.documentElement.classList.toggle('dark', !!state.dark);
      button('back').disabled = !state.back;
      button('forward').disabled = !state.forward;
      button('workspace').style.display = state.workspace ? '' : 'none';
   });
});
