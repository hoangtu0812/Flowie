// The Linux a folder is in, for a project opened through \\wsl.localhost\<name>\… or \\wsl$\<name>\…; undefined for any other folder.
// VI: Bản Linux chứa thư mục, với dự án mở qua \\wsl.localhost\<tên>\… hoặc \\wsl$\<tên>\…; thư mục khác thì undefined.
export const linuxOf = (folder: string) => /^[\\/]{2}(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)/i.exec(folder)?.[1];
