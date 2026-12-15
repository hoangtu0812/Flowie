import { contextBridge } from 'electron';

const origin = process.argv
   .find((argument) => argument.startsWith('--flowie-origin='))
   ?.slice('--flowie-origin='.length);

// The preload also runs on Microsoft's sign-in pages, which must not see the bridge. `version` is
// the bridge's own number: raise it when adding to the bridge, so the website can tell what an older
// installed app supports.
// VI: Preload cũng chạy trên trang đăng nhập Microsoft, nơi không được thấy bridge. `version` là số
// VI: của riêng bridge: tăng khi thêm chức năng vào bridge, để web biết app cũ hỗ trợ những gì.
if (location.origin === origin) {
   contextBridge.exposeInMainWorld('flowieDesktop', { version: 1 });
}
