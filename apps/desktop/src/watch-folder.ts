// Calls `heard` when something in `folder` changes, until the folder is gone; `gone` is then called once. On Windows a watch of a deleted
// folder reports a change tens of thousands of times a second and never an error (DTD-2216), so it has to be closed here. A folder made
// again under the same name is another folder, which this watch does not see. Throws when there is no folder to watch.
// VI: Gọi `heard` khi có gì trong `folder` thay đổi, tới khi thư mục mất; lúc đó `gone` được gọi một lần. Trên Windows, theo dõi một thư mục
// VI: đã bị xoá sẽ báo thay đổi hàng chục nghìn lần mỗi giây mà không bao giờ báo lỗi (DTD-2216), nên phải đóng ở đây. Thư mục tạo lại cùng
// VI: tên là một thư mục khác, lần theo dõi này không thấy nó. Ném lỗi khi không có thư mục để theo dõi.
import { realpathSync, statSync, watch } from 'node:fs';

export function watchFolder(folder: string, heard: (name: string | null) => void, gone = () => {}) {
   const which = () => {
      try {
         const { dev, ino } = statSync(folder, { bigint: true });
         return `${dev} ${ino}`;
      } catch {
         return undefined;
      }
   };
   let open = true;
   const end = () => {
      if (!open) return;
      open = false;
      watcher.close();
      gone();
   };
   // By its full name: with a short one in it (C:\Users\NAME~1) Windows ends the whole process on some changes.
   // VI: Theo tên đầy đủ: có tên rút gọn bên trong (C:\Users\NAME~1) thì Windows làm sập cả tiến trình ở một số thay đổi.
   const watcher = watch(realpathSync.native(folder), { persistent: false }, (event, name) => {
      if (!open) return;
      // Only a rename can be the end of the folder. VI: Chỉ sự kiện rename mới có thể là lúc thư mục mất.
      if (event === 'rename' && which() !== first) return end();
      heard(name);
   });
   const first = which();
   watcher.on('error', end);
}
