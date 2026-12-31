// Measures on a real phone what the DTD-2415 design needs to know: how fast a page of the computer arrives over the sealed connection, how long a
// typed letter takes meanwhile, and whether the page's port on this phone turns away whoever has no token. One button, and the result is text on
// the screen for a screenshot: it is sent nowhere, and names no address. The other side is may-tinh.mjs.
// VI: Đo trên điện thoại thật những điều thiết kế DTD-2415 cần biết: trang của máy tính về nhanh tới đâu qua kết nối đã mã hoá, một chữ gõ mất bao
// VI: lâu trong lúc đó, và cổng của trang trên điện thoại có từ chối bên không có token không. Chỉ một nút, kết quả là chữ trên màn hình để chụp
// VI: lại: không gửi đi đâu, và không ghi địa chỉ nào. Phía bên kia là may-tinh.mjs.
package trial.flowie.dothu;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.webkit.CookieManager;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.*;

public class Measure extends Activity {
   static final int HELLO = 0, OPEN = 1, OPENED = 2, DATA = 3, WINDOW = 4, CLOSE = 5, ECHO = 6;
   static final int PART = 65536, CREDIT = 262144, PORT = 16780, PAGE = 3123, OTHER = 8123;
   static final byte[] NONE = new byte[0];
   static final Locale VI = new Locale("vi", "VN");
   // Told to the computer, whose code serves one phone only. VI: Báo cho máy tính, vì mã chỉ phục vụ một điện thoại.
   final byte[] self = random(16);
   final BlockingQueue<String> titles = new LinkedBlockingQueue<>();
   final List<ServerSocket> doors = new CopyOnWriteArrayList<>();
   volatile String token = "";
   volatile Link pages;
   EditText address, code;
   Button start;
   TextView result;
   FrameLayout stage;

   @Override protected void onCreate(Bundle state) {
      super.onCreate(state);
      getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      LinearLayout all = new LinearLayout(this);
      all.setOrientation(LinearLayout.VERTICAL);
      all.setFitsSystemWindows(true);
      int edge = (int) (12 * getResources().getDisplayMetrics().density);
      all.setPadding(edge, edge, edge, edge);
      address = field("Địa chỉ máy tính, ví dụ 192.168.1.5", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
      code = field("Mã trên màn hình máy tính", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
      start = new Button(this);
      start.setText("Đo");
      start.setOnClickListener((view) -> begin());
      result = new TextView(this);
      result.setTextIsSelectable(true);
      ScrollView scroll = new ScrollView(this);
      scroll.addView(result);
      stage = new FrameLayout(this);
      all.addView(address);
      all.addView(code);
      all.addView(start);
      all.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
      // The page must be on the screen, or the system slows it down. VI: Trang phải nằm trên màn hình, nếu không hệ thống sẽ làm nó chậm lại.
      all.addView(stage, new LinearLayout.LayoutParams(-1, edge * 4));
      setContentView(all);
   }

   EditText field(String hint, int type) {
      EditText made = new EditText(this);
      made.setHint(hint);
      made.setSingleLine(true);
      made.setInputType(type);
      return made;
   }

   void fields(int how) { address.setVisibility(how); code.setVisibility(how); }

   void say(String line) { runOnUiThread(() -> result.append(line + "\n")); }

   void begin() {
      if (address.getVisibility() == View.GONE) {
         fields(View.VISIBLE);
         result.setText("");
         start.setText("Đo");
         return;
      }
      String host = address.getText().toString().trim();
      String secret = code.getText().toString().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
      start.setEnabled(false);
      result.setText("");
      new Thread(() -> {
         try {
            run(host, secret);
            // Only now, so a screenshot shows no address. VI: Chỉ ẩn khi xong, để ảnh chụp không có địa chỉ.
            runOnUiThread(() -> fields(View.GONE));
            say("XONG. Hãy chụp màn hình này.");
         } catch (Exception cause) {
            say("CHƯA ĐO ĐƯỢC: " + why(cause));
         } finally {
            shut();
            runOnUiThread(() -> {
               stage.removeAllViews();
               CookieManager.getInstance().removeAllCookies(null);
               WebStorage.getInstance().deleteAllData();
               start.setEnabled(true);
               start.setText("Đo lại");
            });
         }
      }).start();
   }

   static String why(Exception cause) {
      if (cause instanceof WrongCode) return "máy tính từ chối. Kiểm tra lại mã; mỗi lần chạy script có mã mới.";
      if (cause instanceof SocketTimeoutException || cause instanceof ConnectException || cause instanceof NoRouteToHostException)
         return "không tới được máy tính. Kiểm tra địa chỉ, cùng mạng, script đang chạy, và tường lửa.";
      return cause.getClass().getSimpleName() + (cause.getMessage() == null ? "" : ", " + cause.getMessage().replaceAll("\\d+\\.\\d+\\.\\d+\\.\\d+", "…"));
   }
   static class WrongCode extends IOException {}

   static String network(String host) {
      if (host.startsWith("127.")) return "cáp USB";
      String[] part = host.split("\\.");
      try { if (part[0].equals("100") && Integer.parseInt(part[1]) >= 64 && Integer.parseInt(part[1]) < 128) return "Tailscale"; } catch (RuntimeException not) {}
      return "mạng nội bộ";
   }

   void run(String host, String secret) throws Exception {
      say(Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE);
      say("WebView " + (WebView.getCurrentWebViewPackage() == null ? "?" : WebView.getCurrentWebViewPackage().versionName));
      say("Đường: " + network(host));
      Link typing = new Link(host, secret);
      say(String.format(VI, "Giải mã trên máy: %.0f MB/s", crypto()));
      say("Độ trễ gõ khi rảnh: " + typing(typing, null));
      pages = new Link(host, secret);
      say("Tải qua kết nối, cửa sổ 256 KB: " + download(0));
      say("Tải qua kết nối, cửa sổ 1 MB: " + download(3 * CREDIT));
      open();
      say("");
      String[] rate = new String[1];
      show("/speed");
      String letters = typing(typing, rate);
      say("Trang tải 50 MB trong WebView: " + (rate[0] == null ? "không xong" : String.format(VI, "%.1f MB/s", Double.parseDouble(rate[0]))));
      say("Độ trễ gõ khi trang đang tải: " + letters);
      say("");
      show("/checks");
      String failed = titles.poll(100, TimeUnit.SECONDS);
      say("Yêu cầu của trang không chạy: " + (failed == null ? "trang không xong" : failed));
      say("Gọi vào cổng của trang:");
      outsider("  không token, IPv4", "127.0.0.1", "localhost:" + PAGE, "", false);
      outsider("  không token, IPv6", "::1", "localhost:" + PAGE, "", false);
      outsider("  có token, tên miền lạ", "127.0.0.1", "example.com:" + PAGE, token, false);
      outsider("  có token, đúng địa chỉ", "127.0.0.1", "localhost:" + PAGE, token, true);
      typing.socket.close();
   }

   void shut() {
      for (ServerSocket door : doors) try { door.close(); } catch (IOException ignored) {}
      doors.clear();
      if (pages != null) try { pages.socket.close(); } catch (IOException ignored) {}
      token = "";
   }

   // The ports of the page on this phone's own loopback, open only while it is measured. VI: Các cổng của trang trên loopback của điện thoại này, chỉ mở trong lúc đo.
   void open() throws Exception {
      StringBuilder hex = new StringBuilder();
      for (byte one : random(32)) hex.append(String.format("%02x", one));
      token = hex.toString();
      for (String family : new String[] {"127.0.0.1", "::1"}) for (int port : new int[] {PAGE, OTHER}) {
         ServerSocket door = null;
         for (int tries = 1; door == null; tries++) try {
            ServerSocket made = new ServerSocket();
            made.setReuseAddress(true);
            made.bind(new InetSocketAddress(InetAddress.getByName(family), port), 64);
            door = made;
         } catch (BindException busy) {
            if (tries == 25) throw busy;
            Thread.sleep(200);
         }
         final ServerSocket own = door;
         doors.add(own);
         new Thread(() -> { try { while (true) { Socket one = own.accept(); new Thread(() -> serve(one, port)).start(); } } catch (IOException closed) {} }).start();
      }
   }

   void show(String path) throws Exception {
      titles.clear();
      CountDownLatch shown = new CountDownLatch(1);
      runOnUiThread(() -> {
         WebView view = new WebView(this);
         view.getSettings().setJavaScriptEnabled(true);
         view.getSettings().setUserAgentString(view.getSettings().getUserAgentString() + " FlowiePage/" + token);
         view.setWebViewClient(new WebViewClient());
         // The page tells what it found in its title: no bridge into this app. VI: Trang báo kết quả bằng tiêu đề của nó: không có cầu nối vào app.
         view.setWebChromeClient(new WebChromeClient() {
            @Override public void onReceivedTitle(WebView from, String title) { if (title.startsWith("done ")) titles.add(title.substring(5)); }
         });
         CookieManager.getInstance().setCookie("http://localhost:" + PAGE, "pass=" + token + "; Path=/; HttpOnly; SameSite=Lax");
         stage.removeAllViews();
         stage.addView(view, new FrameLayout.LayoutParams(-1, -1));
         view.loadUrl("http://localhost:" + PAGE + path);
         shown.countDown();
      });
      shown.await();
   }

   // The head of a connection's first request decides about the whole connection. VI: Phần đầu yêu cầu đầu tiên quyết định cho cả kết nối.
   void serve(Socket one, int port) {
      Stream stream = null;
      try {
         one.setSoTimeout(5000);
         InputStream in = one.getInputStream();
         byte[] part = new byte[PART];
         ByteArrayOutputStream head = new ByteArrayOutputStream();
         while (!head.toString("ISO-8859-1").contains("\r\n\r\n")) {
            int got = in.read(part);
            if (got < 0 || head.size() > 16384) return;
            head.write(part, 0, got);
         }
         boolean known = false, here = false;
         for (String line : head.toString("ISO-8859-1").split("\r\n\r\n")[0].split("\r\n")) {
            String low = line.toLowerCase(Locale.ROOT);
            if (low.startsWith("user-agent:") || low.startsWith("cookie:")) known |= !token.isEmpty() && line.contains(token);
            if (low.startsWith("host:")) here = Arrays.asList("localhost:" + port, "127.0.0.1:" + port, "[::1]:" + port).contains(low.substring(5).trim());
         }
         if (!known || !here) return;
         one.setSoTimeout(0);
         stream = pages.open(one.getOutputStream(), one, 0);
         byte[] first = head.toByteArray();
         for (int at = 0; at < first.length; at += PART) stream.carry(first, at, Math.min(PART, first.length - at));
         for (int got; (got = in.read(part)) >= 0; ) stream.carry(part, 0, got);
      } catch (Exception ended) {
      } finally {
         if (stream != null) stream.end();
         try { one.close(); } catch (IOException ignored) {}
      }
   }

   // Any program on this phone reaches loopback the same way as this. VI: Mọi chương trình trên điện thoại này tới loopback theo đúng cách như ở đây.
   void outsider(String name, String family, String host, String agent, boolean pass) {
      String got;
      try (Socket one = new Socket()) {
         one.connect(new InetSocketAddress(InetAddress.getByName(family), PAGE), 3000);
         one.setSoTimeout(8000);
         one.getOutputStream().write(("GET /data HTTP/1.1\r\nHost: " + host + "\r\nUser-Agent: x " + agent + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
         got = new BufferedReader(new InputStreamReader(one.getInputStream())).readLine();
      } catch (IOException cause) { got = cause instanceof SocketException && !(cause instanceof ConnectException) ? null : cause.getClass().getSimpleName(); }
      boolean through = got != null && got.contains(" 200");
      say(name + ": " + (through ? "vào được" : got == null ? "bị đóng" : got) + (through == pass && (pass || got == null) ? "" : "  << KHÔNG ĐÚNG"));
   }

   static byte[] random(int size) { byte[] made = new byte[size]; new SecureRandom().nextBytes(made); return made; }
   static byte[] number(int value) { return ByteBuffer.allocate(4).putInt(value).array(); }
   static GCMParameterSpec nonce(long count) { return new GCMParameterSpec(128, ByteBuffer.allocate(12).putInt(0).putLong(count).array()); }

   // One sealed connection to the computer; both sides are described in may-tinh.mjs. VI: Một kết nối đã mã hoá tới máy tính; cách hoạt động của hai phía ghi ở may-tinh.mjs.
   class Link {
      final Socket socket = new Socket();
      final DataInputStream in;
      final OutputStream out;
      final SecretKeySpec up, down;
      long sent, received;
      int next = 1;
      final BlockingQueue<Integer> echoes = new LinkedBlockingQueue<>();
      final Map<Integer, Stream> streams = new ConcurrentHashMap<>();

      Link(String host, String secret) throws Exception {
         String[] parts = host.split(":");
         socket.connect(new InetSocketAddress(parts[0], parts.length > 1 ? Integer.parseInt(parts[1]) : PORT), 6000);
         socket.setTcpNoDelay(true);
         socket.setSoTimeout(8000);
         in = new DataInputStream(new BufferedInputStream(socket.getInputStream(), 4 * PART));
         out = socket.getOutputStream();
         byte[] mine = random(32), theirs = new byte[32];
         out.write(mine);
         in.readFully(theirs);
         up = key(secret, mine, theirs, "up");
         down = key(secret, mine, theirs, "down");
         send(HELLO, 0, self, 0, self.length);
         try { if (read().get() != HELLO) throw new WrongCode(); } catch (EOFException | SocketException closed) { throw new WrongCode(); }
         socket.setSoTimeout(0);
         new Thread(this::listen).start();
      }

      SecretKeySpec key(String secret, byte[] mine, byte[] theirs, String way) throws Exception {
         Mac mac = Mac.getInstance("HmacSHA256");
         mac.init(new SecretKeySpec(secret.isEmpty() ? new byte[1] : secret.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
         mac.update(mine);
         mac.update(theirs);
         return new SecretKeySpec(mac.doFinal(way.getBytes(StandardCharsets.US_ASCII)), "AES");
      }

      synchronized void send(int kind, int id, byte[] data, int from, int size) throws Exception {
         Cipher seal = Cipher.getInstance("AES/GCM/NoPadding");
         seal.init(Cipher.ENCRYPT_MODE, up, nonce(sent++));
         byte[] sealed = seal.doFinal(ByteBuffer.allocate(5 + size).put((byte) kind).putInt(id).put(data, from, size).array());
         out.write(ByteBuffer.allocate(4 + sealed.length).putInt(sealed.length).put(sealed).array());
      }

      ByteBuffer read() throws Exception {
         int size = in.readInt();
         if (size < 21 || size > PART + 21) throw new IOException("khung không hợp lệ");
         byte[] sealed = new byte[size];
         in.readFully(sealed);
         Cipher open = Cipher.getInstance("AES/GCM/NoPadding");
         open.init(Cipher.DECRYPT_MODE, down, nonce(received++));
         return ByteBuffer.wrap(open.doFinal(sealed));
      }

      void listen() {
         try {
            while (true) {
               ByteBuffer plain = read();
               int kind = plain.get(), id = plain.getInt();
               if (kind == ECHO) echoes.add(id);
               Stream stream = streams.get(id);
               if (stream == null) continue;
               byte[] data = new byte[plain.remaining()];
               plain.get(data);
               if (kind == OPENED) stream.opened.countDown();
               else if (kind == DATA) stream.waiting.add(data);
               else if (kind == WINDOW) stream.more(ByteBuffer.wrap(data).getInt());
               else if (kind == CLOSE) stream.waiting.add(NONE);
            }
         } catch (Exception ended) {
            for (Stream stream : streams.values()) stream.waiting.add(NONE);
            try { socket.close(); } catch (IOException ignored) {}
         }
      }

      // `extra`: how much more than CREDIT the computer may have on its way. VI: `extra`: máy tính được gửi trước thêm bao nhiêu ngoài CREDIT.
      Stream open(OutputStream sink, Closeable owner, int extra) throws Exception {
         Stream made = new Stream(this, sink, owner);
         synchronized (this) { made.id = next++; }
         streams.put(made.id, made);
         send(OPEN, made.id, NONE, 0, 0);
         if (!made.opened.await(5, TimeUnit.SECONDS)) throw new IOException("luồng không mở được");
         if (extra > 0) send(WINDOW, made.id, number(extra), 0, 4);
         new Thread(made::write).start();
         return made;
      }
   }

   class Stream {
      final Link link;
      final OutputStream sink;
      final Closeable owner;
      final CountDownLatch opened = new CountDownLatch(1), over = new CountDownLatch(1);
      final BlockingQueue<byte[]> waiting = new LinkedBlockingQueue<>();
      int id, credit = CREDIT;
      Stream(Link link, OutputStream sink, Closeable owner) { this.link = link; this.sink = sink; this.owner = owner; }

      synchronized void more(int size) { credit += size; notifyAll(); }
      void carry(byte[] data, int from, int size) throws Exception {
         synchronized (this) {
            while (credit < size) { if (over.getCount() == 0) throw new IOException(); wait(1000); }
            credit -= size;
         }
         link.send(DATA, id, data, from, size);
      }
      void write() {
         try {
            for (byte[] data; (data = waiting.take()).length > 0; ) {
               sink.write(data);
               link.send(WINDOW, id, number(data.length), 0, 4);
            }
         } catch (Exception ended) {}
         over.countDown();
         try { owner.close(); } catch (IOException ignored) {}
      }
      void end() {
         waiting.add(NONE);
         if (link.streams.remove(id) != null) try { link.send(CLOSE, id, NONE, 0, 0); } catch (Exception ignored) {}
      }
   }

   // 50 MB, or what arrives in 15 seconds, without a page. VI: 50 MB, hoặc phần nhận được trong 15 giây, không qua trang.
   String download(int extra) throws Exception {
      long began = System.nanoTime();
      long[] size = {0, began};
      Stream stream = pages.open(new OutputStream() {
         @Override public void write(int one) {}
         @Override public void write(byte[] data) throws IOException {
            size[0] += data.length;
            size[1] = System.nanoTime();
            if (size[1] - began > 15_000_000_000L) throw new IOException();
         }
      }, () -> {}, extra);
      byte[] ask = ("GET /big HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
      stream.carry(ask, 0, ask.length);
      stream.over.await(40, TimeUnit.SECONDS);
      stream.end();
      return size[0] == 0 ? "không nhận được gì" : String.format(VI, "%.1f MB/s", size[0] / 1048576.0 / ((size[1] - began) / 1e9));
   }

   static double crypto() throws Exception {
      SecretKeySpec key = new SecretKeySpec(random(32), "AES");
      Cipher seal = Cipher.getInstance("AES/GCM/NoPadding");
      seal.init(Cipher.ENCRYPT_MODE, key, nonce(0));
      byte[] sealed = seal.doFinal(new byte[PART]);
      long began = System.nanoTime();
      int done = 0;
      for (; System.nanoTime() - began < 1_500_000_000L; done++) {
         Cipher open = Cipher.getInstance("AES/GCM/NoPadding");
         open.init(Cipher.DECRYPT_MODE, key, nonce(0));
         open.doFinal(sealed);
      }
      return done / 16.0 / ((System.nanoTime() - began) / 1e9);
   }

   // How long a letter takes to come back over its own connection: 50 of them, or as long as the page in `until` still loads.
   // VI: Một chữ mất bao lâu để quay về qua kết nối riêng của nó: 50 chữ, hoặc trong suốt lúc trang ở `until` còn tải.
   String typing(Link link, String[] until) throws Exception {
      List<Double> times = new ArrayList<>();
      long began = System.nanoTime();
      for (int at = 1; until == null ? at <= 50 : System.nanoTime() - began < 40_000_000_000L; at++) {
         if (until != null && (until[0] = titles.poll()) != null) break;
         long sent = System.nanoTime();
         link.send(ECHO, at, NONE, 0, 0);
         Integer back = link.echoes.poll(10, TimeUnit.SECONDS);
         if (back == null) throw new IOException("mất kết nối với máy tính");
         times.add((System.nanoTime() - sent) / 1e6);
         Thread.sleep(50);
      }
      if (times.isEmpty()) return "tải xong quá nhanh để đo";
      Collections.sort(times);
      int count = times.size();
      return String.format(VI, "giữa %.0f ms, 95%% %.0f ms, chậm nhất %.0f ms (%d chữ)", times.get(count / 2), times.get(count * 95 / 100), times.get(count - 1), count);
   }
}
