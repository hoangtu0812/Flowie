import { contextBridge, ipcRenderer } from 'electron';

const origin = process.argv
   .find((argument) => argument.startsWith('--flowie-origin='))
   ?.slice('--flowie-origin='.length);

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

// The preload also runs on Microsoft's sign-in pages, which must not see the bridge. `version` is
// the bridge's own number: raise it when adding to the bridge, so the website can tell what an older
// installed app supports.
// VI: Preload cũng chạy trên trang đăng nhập Microsoft, nơi không được thấy bridge. `version` là số
// VI: của riêng bridge: tăng khi thêm chức năng vào bridge, để web biết app cũ hỗ trợ những gì.
if (location.origin === origin) {
   contextBridge.exposeInMainWorld('flowieDesktop', {
      version: 2,
      setUnreadCount: (count: number) => ipcRenderer.send('unread', count, drawBadge(count)),
      show: () => ipcRenderer.send('show'),
   });
}
