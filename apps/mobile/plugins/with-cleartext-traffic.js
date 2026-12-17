// Puts android:usesCleartextTraffic="true" on <application> of the app's main AndroidManifest.xml.
// The phone talks to the computer over ws:// on the local network or Tailscale; the content is already
// encrypted by Flowie itself, but Android treats the socket as cleartext and blocks it in a release
// build unless the manifest allows it. `expo prebuild` ignores `android.usesCleartextTraffic` in
// app.json (only the debug template turns it on), so the attribute is written here.
// VI: Đặt android:usesCleartextTraffic="true" lên <application> của AndroidManifest.xml chính của app. Điện thoại nối
// VI: tới máy tính bằng ws:// qua mạng nội bộ hoặc Tailscale; nội dung đã được Flowie tự mã hóa, nhưng Android coi
// VI: socket là cleartext và chặn ở bản release nếu manifest không cho phép. `expo prebuild` bỏ qua khóa
// VI: `android.usesCleartextTraffic` trong app.json (chỉ template debug mới bật), nên thuộc tính được ghi ở đây.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withCleartextTraffic(config) {
   return withAndroidManifest(config, (current) => {
      const application = current.modResults.manifest.application?.[0];
      if (!application) throw new Error('AndroidManifest.xml has no <application>');
      application.$['android:usesCleartextTraffic'] = 'true';
      return current;
   });
};
