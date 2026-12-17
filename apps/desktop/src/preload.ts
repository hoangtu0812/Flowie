import { contextBridge, ipcRenderer } from 'electron';

const origin = process.argv
   .find((argument) => argument.startsWith('--flowie-origin='))
   ?.slice('--flowie-origin='.length);

// The same list is in workspace-pane.ts: a preload cannot load another file of the app.
// VI: Danh sách này cũng có trong workspace-pane.ts: preload không nạp được file khác của app.
const COLORS = [
   '--container',
   '--foreground',
   '--muted-foreground',
   '--border',
   '--accent',
   '--ring',
];

// Windows has no number badge, only a small picture over the taskbar icon, and only a page can draw.
// VI: Windows không có số trên biểu tượng, chỉ có hình nhỏ phủ lên taskbar, và chỉ trang mới vẽ được.
function drawBadge(count: number) {
   const canvas = document.createElement('canvas');
   canvas.width = canvas.height = 32;
   const context = canvas.getContext('2d');
   if (!context) return '';
   context.fillStyle = '#d92d20';
   context.arc(16, 16, 16, 0, 2 * Math.PI);
   context.fill();
   context.fillStyle = '#fff';
   context.font = `bold ${count > 9 ? 18 : 24}px sans-serif`;
   context.textAlign = 'center';
   context.textBaseline = 'middle';
   context.fillText(count > 99 ? '99+' : String(count), 16, 17, 28);
   return canvas.toDataURL();
}

// The workspace pane looks like the Flowie page beside it. The colours are read from the page as it is
// shown, so they are right for every theme, for the one a person made, and for a newer website.
// Nothing is sent before the page first sets them: until then it has the default language.
// VI: Pane workspace trông giống trang Flowie bên cạnh. Màu được đọc từ chính trang đang hiện, nên đúng với
// VI: mọi theme, theme tự tạo và cả website mới hơn app. Chưa gửi gì trước khi trang tự đặt lần đầu: lúc đó
// VI: trang còn ở ngôn ngữ mặc định.
function shareTheme() {
   const root = document.documentElement;
   new MutationObserver(() => {
      const style = getComputedStyle(root);
      const colors = Object.fromEntries(COLORS.map((name) => [name, style.getPropertyValue(name)]));
      ipcRenderer.send('theme', { lang: root.lang, scheme: style.colorScheme, colors });
   }).observe(root, { attributeFilter: ['class', 'style', 'data-app-theme', 'lang'] });
}

// The preload also runs on Microsoft's sign-in pages, which must not see the bridge. `version` is
// the bridge's own number: raise it when adding to the bridge, so the website can tell what an older
// installed app supports.
// VI: Preload cũng chạy trên trang đăng nhập Microsoft, nơi không được thấy bridge. `version` là số
// VI: của riêng bridge: tăng khi thêm chức năng vào bridge, để web biết app cũ hỗ trợ những gì.
if (location.origin === origin) {
   contextBridge.exposeInMainWorld('flowieDesktop', {
      version: 5,
      setUnreadCount: (count: number) => ipcRenderer.send('unread', count, drawBadge(count)),
      show: () => ipcRenderer.send('show'),
      openWorkspace: (task?: string) => ipcRenderer.send('open-workspace', task),
      // Read only: the tree has names, tasks, branches and states, never a folder. The page can only
      // show or hide a workspace, by the id it was given, and say where its content area is.
      // VI: Chỉ đọc: cây có tên, task, nhánh và trạng thái, không bao giờ có thư mục. Trang chỉ hiện
      // VI: hoặc ẩn được một workspace, theo id được cấp, và báo vùng nội dung của nó ở đâu.
      workspaces: {
         onChange(listener: (tree: unknown) => void) {
            const receive = (_event: unknown, tree: unknown) => listener(tree);
            ipcRenderer.on('workspaces', receive);
            void ipcRenderer.invoke('workspaces').then((tree) => tree && listener(tree));
            return () => void ipcRenderer.off('workspaces', receive);
         },
         show: (id: string) => ipcRenderer.send('workspace-show', id),
         hide: () => ipcRenderer.send('workspace-hide'),
         setBounds: (box: unknown) => ipcRenderer.send('workspace-bounds', box),
      },
      // Version 5: update answers shown by the page instead of a system dialog, while it listens, and the
      // restart into a downloaded version, which still asks about unsaved changes.
      // VI: Version 5: câu trả lời về cập nhật do trang hiện thay cho hộp thoại hệ thống, khi trang còn nghe, và
      // VI: việc khởi động lại lên bản đã tải, vẫn hỏi về thay đổi chưa lưu.
      updates: {
         onNotice(listener: (notice: unknown) => void) {
            const receive = (_event: unknown, notice: unknown) => listener(notice);
            ipcRenderer.on('update-notice', receive);
            ipcRenderer.send('updates-listen', true);
            return () => {
               ipcRenderer.off('update-notice', receive);
               ipcRenderer.send('updates-listen', false);
            };
         },
         restart: () => ipcRenderer.send('update-restart'),
      },
   });
   addEventListener('DOMContentLoaded', shareTheme);
}
