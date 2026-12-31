// Adds `density` to what the app's activity handles itself. The two screens of a phone that folds may differ in it, and Android would then make the
// activity anew at every fold: the place in a chat and the keyboard were lost, and the app stood still for about a second.
// VI: Thêm `density` vào những thay đổi mà activity của app tự xử lý. Hai màn của điện thoại gập có thể khác nhau ở điểm này, và khi đó Android tạo
// VI: lại activity mỗi lần gập: mất chỗ đang đọc trong chat và bàn phím, còn app đứng khoảng một giây.
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

module.exports = (config) =>
   withAndroidManifest(config, (current) => {
      const activity = AndroidConfig.Manifest.getMainActivityOrThrow(current.modResults);
      const own = (activity.$['android:configChanges'] ?? '').split('|').filter(Boolean);
      activity.$['android:configChanges'] = [...new Set([...own, 'density'])].join('|');
      return current;
   });
