// Folders of a Linux inside WSL, as Windows names them: \\wsl.localhost\Ubuntu\home\me and the older \\wsl$\Ubuntu\home\me.
// VI: Thư mục của một bản Linux trong WSL, theo cách Windows gọi: \\wsl.localhost\Ubuntu\home\me và kiểu cũ \\wsl$\Ubuntu\home\me.
const PLACE = /^([\\/]{2}(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+))(.*)$/is;

// The Linux a folder is in, by the name wsl.exe knows it by. VI: Bản Linux chứa thư mục, theo tên mà wsl.exe gọi nó.
export const linuxOf = (folder: string) => PLACE.exec(folder)?.[2];

// The same place as Linux names it; any other path as it is. VI: Cùng nơi đó theo cách Linux gọi; đường dẫn khác thì giữ nguyên.
export function linuxPath(path: string) {
   const place = PLACE.exec(path);
   return place ? place[3].replaceAll('\\', '/') || '/' : path;
}

// A path git in Linux answered with, as Windows opens it, written the way `folder` is, so a worktree keeps its id. A worktree made by
// Windows' git is written down as `C:/…`, which git in Linux takes for a folder inside its own record of that worktree.
// VI: Đường dẫn mà git trong Linux trả lời, theo cách Windows mở được, viết giống `folder` để worktree giữ nguyên id. Worktree do git của
// VI: Windows tạo được ghi là `C:/…`, và git trong Linux hiểu nhầm đó là thư mục nằm trong bản ghi của chính nó về worktree.
export function windowsPath(folder: string, path: string) {
   const place = PLACE.exec(folder)?.[1].replaceAll('\\', '/');
   if (!place || !path.startsWith('/') || path.startsWith('//')) return path;
   return /\/worktrees\/[^/]+\/([a-z]:\/.*)$/i.exec(path)?.[1] ?? place + path;
}
