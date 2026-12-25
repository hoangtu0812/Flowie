// Lets other Android apps share images with this one: MainActivity takes SEND and SEND_MULTIPLE of image/*, and hands them on
// as a link, `flowie://share?at=…&uri=content://…`, because React Native's Linking reports only VIEW intents.
// Two rules keep another app from using this one as its reader. Only MainActivity makes such a link: one that arrives from
// outside, from a web page or an app, loses its address here. And an image must be a content:// address of another app, so nobody
// can name a private file of Flowie; what stands before an @ in the address does not count, as Android ignores it too.
// An app reopened from the recent apps, or drawn anew by Android, gets its first intent again: that one is left alone, so nothing
// is shared twice.
// VI: Cho app Android khác chia sẻ ảnh vào app này: MainActivity nhận SEND và SEND_MULTIPLE của image/*, rồi chuyển tiếp dưới
// VI: dạng link `flowie://share?at=…&uri=content://…`, vì Linking của React Native chỉ báo intent VIEW.
// VI: Hai quy tắc ngăn app khác mượn app này để đọc file. Chỉ MainActivity tạo được link đó: link như vậy đến từ bên ngoài, từ
// VI: trang web hay app khác, bị bỏ địa chỉ tại đây. Và ảnh phải là địa chỉ content:// của app khác, nên không ai nêu được file
// VI: riêng của Flowie; phần đứng trước dấu @ trong địa chỉ không được tính, vì Android cũng bỏ qua nó.
// VI: App mở lại từ danh sách gần đây, hoặc được Android dựng lại, nhận lại intent đầu tiên: intent đó được để nguyên, nên không
// VI: có gì bị chia sẻ hai lần.
const { withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const CREATED = 'super.onCreate(null)';
const CODE = `
  override fun onNewIntent(intent: Intent) {
    val given = received(intent)
    // Kept as well as told: the app may still be starting, and then asks for the first link.
    // VI: Vừa báo vừa giữ lại: app có thể còn đang khởi động, khi đó nó sẽ hỏi link đầu tiên.
    if (given !== intent) setIntent(given)
    super.onNewIntent(given)
  }

  private fun received(intent: Intent, again: Boolean = false): Intent {
    if (intent.data?.toString()?.startsWith("flowie://share") == true) return Intent(intent).setData(null)
    val isShare = intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE
    if (!isShare || again || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return intent
    // Another app may pack a class this one does not have, and then reading any of the extras throws.
    // VI: App khác có thể gửi kèm một lớp mà app này không có, khi đó đọc bất kỳ phần nào của extras cũng gây lỗi.
    @Suppress("DEPRECATION")
    val stream = try { intent.extras?.get(Intent.EXTRA_STREAM) } catch (_: RuntimeException) { null }
    val link = Uri.parse("flowie://share").buildUpon().appendQueryParameter("at", System.nanoTime().toString())
    (stream as? List<*> ?: listOf(stream)).filterIsInstance<Uri>()
      .filter { it.scheme == "content" && !it.authority.orEmpty().substringAfterLast('@').startsWith(packageName) }
      .take(6) // One more than a message takes, so the app can say that some were left out. VI: Hơn số ảnh một tin nhận một ảnh, để app nói được là đã bỏ bớt.
      .forEach { link.appendQueryParameter("uri", it.toString()) }
    return Intent(intent).setAction(Intent.ACTION_VIEW).setData(link.build()).replaceExtras(Bundle())
  }
`;

module.exports = function withSharedImages(config) {
   config = withAndroidManifest(config, (current) => {
      const activity = current.modResults.manifest.application?.[0].activity?.find(({ $ }) => $['android:name'] === '.MainActivity');
      if (!activity) throw new Error('AndroidManifest.xml has no .MainActivity');
      const isShare = (filter) => filter.action?.some(({ $ }) => $['android:name'] === 'android.intent.action.SEND');
      activity['intent-filter'] = [
         ...(activity['intent-filter'] ?? []).filter((filter) => !isShare(filter)),
         {
            action: ['SEND', 'SEND_MULTIPLE'].map((name) => ({ $: { 'android:name': `android.intent.action.${name}` } })),
            category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
            data: [{ $: { 'android:mimeType': 'image/*' } }],
         },
      ];
      return current;
   });
   return withMainActivity(config, (current) => {
      let { contents } = current.modResults;
      if (contents.includes('fun received(')) return current;
      const last = contents.lastIndexOf('}');
      if (current.modResults.language !== 'kt' || !contents.includes(CREATED) || contents.includes('fun onNewIntent')) throw new Error('MainActivity is not the one this plugin knows');
      contents = contents.slice(0, last) + CODE + contents.slice(last);
      contents = contents.replace(CREATED, `setIntent(received(intent, savedInstanceState != null))\n    ${CREATED}`);
      current.modResults.contents = contents.replace('import android.os.Build\n', 'import android.content.Intent\nimport android.net.Uri\nimport android.os.Build\n');
      if (!current.modResults.contents.includes('import android.net.Uri')) throw new Error('MainActivity is not the one this plugin knows');
      return current;
   });
};
