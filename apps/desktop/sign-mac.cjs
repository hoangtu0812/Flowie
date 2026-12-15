const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

// macOS installs an update only if it is, by the signature of the running app, the same app. An app
// without a certificate names its exact build there, so no other build would ever do: this names the
// app instead. The download is still checked against the SHA-512 of the release.
// VI: macOS chỉ cài bản cập nhật khi, theo chữ ký của app đang chạy, đó vẫn là cùng một app. App không có
// VI: chứng chỉ thì chữ ký ghi đúng bản build đó, nên không bản nào khác được nhận: ở đây ghi tên app
// VI: thay vào. File tải về vẫn được kiểm bằng mã SHA-512 của bản phát hành.
exports.default = ({ electronPlatformName, appOutDir, packager }) => {
   if (electronPlatformName !== 'darwin') return;
   const { id, productFilename } = packager.appInfo;
   execFileSync('codesign', [
      '--force',
      '--sign=-',
      '--preserve-metadata=entitlements,flags,runtime',
      `-r=designated => identifier "${id}"`,
      join(appOutDir, `${productFilename}.app`),
   ]);
};
