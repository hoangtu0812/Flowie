// The phone's side of the DTD-2415 trial on Android: listens on the page's own ports on loopback, lets in only requests with
// the token of this view, and carries each TCP stream over the sealed link. The same steps are in ios/main.swift.
// VI: Phía điện thoại của bản thử DTD-2415 trên Android: nghe trên loopback ở đúng cổng của trang, chỉ cho vào yêu cầu có token
// VI: của khung xem này, và chở từng luồng TCP qua kết nối đã niêm. Các bước giống hệt có trong ios/main.swift.
package trial.page;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebView;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.Cipher;
import javax.crypto.spec.*;
import okhttp3.*;
import okio.ByteString;
import org.json.*;

public class Trial extends Activity {
   static final int OPEN = 1, OPENED = 2, DATA = 3, WINDOW = 4, CLOSE = 5, PART = 65536, CREDIT = 262144;
   static final String COMPUTER = "ws://10.0.2.2:16780";
   final OkHttpClient http = new OkHttpClient();
   volatile String token = "";
   volatile boolean strict;
   volatile Link link;
   WebSocket main;
   final BlockingQueue<JSONObject> heard = new LinkedBlockingQueue<>();
   final List<ServerSocket> doors = new CopyOnWriteArrayList<>();
   final Set<Socket> inside = ConcurrentHashMap.newKeySet();
   final Map<String, Integer> counts = new ConcurrentHashMap<>();

   static boolean started;
   @Override protected void onCreate(Bundle state) {
      super.onCreate(state);
      if (started) return;
      started = true;
      new Thread(() -> {
         try { run(); } catch (Throwable cause) { android.util.Log.e("trial", "failed", cause); log("failed", String.valueOf(cause)); }
      }).start();
   }

   void log(String name, Object value) {
      try { main.send(new JSONObject().put("log", new JSONObject().put("app", name).put("value", value)).toString()); }
      catch (Exception cause) { android.util.Log.e("trial", name, cause); }
   }

   void run() throws Exception {
      // The emulator's network may come after the app. VI: Mạng của máy ảo có thể tới sau app.
      for (int tries = 0; tries < 60; tries++) {
         BlockingQueue<Boolean> met = new LinkedBlockingQueue<>();
         main = http.newWebSocket(new Request.Builder().url(COMPUTER + "/main").build(), new WebSocketListener() {
            @Override public void onOpen(WebSocket socket, Response response) { met.add(true); }
            @Override public void onFailure(WebSocket socket, Throwable cause, Response response) { met.add(false); }
            @Override public void onMessage(WebSocket socket, String text) {
               try { heard.add(new JSONObject(text)); } catch (JSONException ignored) {}
            }
         });
         if (Boolean.TRUE.equals(met.poll(5, TimeUnit.SECONDS))) break;
         main.cancel();
         Thread.sleep(1000);
      }
      log("system", "Android " + android.os.Build.VERSION.RELEASE + ", " + WebView.getCurrentWebViewPackage().versionName);
      test("observe", "localhost", false, "127.0.0.1", "::1");
      test("strict", "localhost", true, "127.0.0.1", "::1");
      test("only IPv4", "localhost", true, "127.0.0.1");
      test("only IPv6", "localhost", true, "::1");
      test("127.0.0.1", "127.0.0.1", true, "127.0.0.1", "::1");
      test("[::1]", "[::1]", true, "127.0.0.1", "::1");
      crypto();
      log("typing alone", typing(50));
      begin(true, "127.0.0.1", "::1");
      show("http://localhost:3123/speed", null);
      log("typing under load", typing(0));
      show("http://10.0.2.2:13123/speed", null);
      log("typing under load, page not through the link", typing(0));
      log("open for outsiders", token);
   }

   void test(String name, String host, boolean check, String... families) throws Exception {
      begin(check, families);
      heard.clear();
      show("http://" + host + ":3123/page?case=" + URLEncoder.encode(name, "UTF-8") + "&token=" + token, "http://" + host + ":3123");
      JSONObject end = heard.poll(45, TimeUnit.SECONDS);
      log(name, new JSONObject(counts).put("finished", end != null));
   }

   void begin(boolean check, String... families) throws Exception {
      for (ServerSocket door : doors) door.close();
      for (Socket one : inside) one.close();
      doors.clear();
      counts.clear();
      if (link != null) link.socket.close(1000, null);
      byte[] random = new byte[32];
      new SecureRandom().nextBytes(random);
      StringBuilder hex = new StringBuilder();
      for (byte one : random) hex.append(String.format("%02x", one));
      token = hex.toString();
      strict = check;
      link = new Link();
      link.socket = http.newWebSocket(new Request.Builder().url(COMPUTER + "/link").build(), link);
      for (String family : families) for (int port : new int[] {3123, 8123}) {
         try {
            ServerSocket door = null;
            // The port of the last case may still be on its way out. VI: Cổng của ca trước có thể chưa kịp nhả.
            for (int tries = 1; door == null; tries++) try {
               ServerSocket made = new ServerSocket();
               made.setReuseAddress(true);
               made.bind(new InetSocketAddress(InetAddress.getByName(family), port), 64);
               door = made;
               if (tries > 1) log("listened at try", family + " " + port + " " + tries);
            } catch (BindException busy) {
               if (tries == 25) throw busy;
               Thread.sleep(200);
            }
            final ServerSocket own = door;
            doors.add(door);
            new Thread(() -> { try { while (true) { Socket one = own.accept(); new Thread(() -> serve(one, port, family)).start(); } } catch (IOException closed) {} }).start();
         } catch (IOException cause) { log("cannot listen", family + " " + port + " " + cause.getMessage()); }
      }
   }

   void show(String address, String cookies) throws Exception {
      CountDownLatch shown = new CountDownLatch(1);
      runOnUiThread(() -> {
         WebView view = new WebView(this);
         view.getSettings().setJavaScriptEnabled(true);
         view.getSettings().setUserAgentString(view.getSettings().getUserAgentString() + " FlowiePage/" + token);
         if (cookies != null) CookieManager.getInstance().setCookie(cookies, "pass=" + token + "; Path=/; HttpOnly; SameSite=Lax");
         setContentView(view);
         view.loadUrl(address);
         shown.countDown();
      });
      shown.await();
   }

   // The head of a connection's first request decides about the whole connection. VI: Phần đầu yêu cầu đầu tiên quyết định cho cả kết nối.
   void serve(Socket one, int port, String family) {
      inside.add(one);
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
         String text = head.toString("ISO-8859-1").split("\r\n\r\n")[0] + "\r\n";
         String agent = "", host = "", cookie = "";
         for (String line : text.split("\r\n")) {
            String low = line.toLowerCase(Locale.ROOT);
            if (low.startsWith("user-agent:")) agent = line;
            if (low.startsWith("cookie:")) cookie = line;
            if (low.startsWith("host:")) host = low.substring(5).trim();
         }
         boolean known = agent.contains(token) || cookie.contains(token);
         boolean here = Arrays.asList("localhost:" + port, "127.0.0.1:" + port, "[::1]:" + port).contains(host);
         counts.merge(family + (agent.contains(token) ? " token in agent" : known ? " token only in cookie" : " without token"), 1, Integer::sum);
         if (strict && !(known && here)) { log("turned away", text.split("\r\n")[0].replace(token, "TOKEN")); return; }
         one.setSoTimeout(0);
         stream = link.open(one, port);
         byte[] first = head.toByteArray();
         for (int at = 0; at < first.length; at += PART) stream.carry(first, at, Math.min(PART, first.length - at));
         for (int got; (got = in.read(part)) >= 0; ) stream.carry(part, 0, got);
      } catch (Exception ended) {
      } finally {
         if (stream != null) stream.end();
         inside.remove(one);
         try { one.close(); } catch (IOException ignored) {}
      }
   }

   static byte[] number(int value) { return ByteBuffer.allocate(4).putInt(value).array(); }
   static GCMParameterSpec nonce(long count) { return new GCMParameterSpec(128, ByteBuffer.allocate(12).putInt(0).putLong(count).array()); }
   static SecretKeySpec key(int fill) { byte[] key = new byte[32]; Arrays.fill(key, (byte) fill); return new SecretKeySpec(key, "AES"); }

   class Link extends WebSocketListener {
      WebSocket socket;
      long sent, received;
      int next = 1;
      final CountDownLatch ready = new CountDownLatch(1);
      final Map<Integer, Stream> streams = new ConcurrentHashMap<>();
      final SecretKeySpec up = key(1), down = key(2);

      @Override public void onOpen(WebSocket socket, Response response) { ready.countDown(); }

      synchronized void send(int kind, int id, byte[] data, int from, int size) throws Exception {
         Cipher seal = Cipher.getInstance("AES/GCM/NoPadding");
         seal.init(Cipher.ENCRYPT_MODE, up, nonce(sent++));
         byte[] plain = ByteBuffer.allocate(5 + size).put((byte) kind).putInt(id).put(data, from, size).array();
         socket.send(ByteString.of(seal.doFinal(plain)));
      }

      Stream open(Socket one, int port) throws Exception {
         ready.await(5, TimeUnit.SECONDS);
         Stream made = new Stream(this, one);
         synchronized (this) { made.id = next++; streams.put(made.id, made); }
         send(OPEN, made.id, new byte[] {(byte) (port >> 8), (byte) port}, 0, 2);
         if (!made.opened.await(5, TimeUnit.SECONDS)) throw new IOException("not opened");
         new Thread(made::write).start();
         return made;
      }

      @Override public void onMessage(WebSocket socket, ByteString frame) {
         try {
            Cipher open = Cipher.getInstance("AES/GCM/NoPadding");
            open.init(Cipher.DECRYPT_MODE, down, nonce(received++));
            ByteBuffer plain = ByteBuffer.wrap(open.doFinal(frame.toByteArray()));
            int kind = plain.get();
            Stream stream = streams.get(plain.getInt());
            if (stream == null) return;
            byte[] data = new byte[plain.remaining()];
            plain.get(data);
            if (kind == OPENED) stream.opened.countDown();
            else if (kind == DATA) stream.waiting.add(data);
            else if (kind == WINDOW) stream.more(ByteBuffer.wrap(data).getInt());
            else if (kind == CLOSE) stream.waiting.add(new byte[0]);
         } catch (Exception cause) { log("bad frame", String.valueOf(cause)); socket.cancel(); }
      }
   }

   class Stream {
      final Link link;
      final Socket socket;
      final CountDownLatch opened = new CountDownLatch(1);
      final BlockingQueue<byte[]> waiting = new LinkedBlockingQueue<>();
      int id, credit = CREDIT;
      Stream(Link link, Socket socket) { this.link = link; this.socket = socket; }

      synchronized void more(int size) { credit += size; notifyAll(); }
      void carry(byte[] data, int from, int size) throws Exception {
         synchronized (this) { while (credit < size && !socket.isClosed()) wait(1000); credit -= size; }
         link.send(DATA, id, data, from, size);
      }
      void write() {
         try {
            OutputStream out = socket.getOutputStream();
            for (byte[] data; (data = waiting.take()).length > 0; ) {
               out.write(data);
               link.send(WINDOW, id, number(data.length), 0, 4);
            }
         } catch (Exception ended) {}
         try { socket.close(); } catch (IOException ignored) {}
      }
      void end() {
         waiting.add(new byte[0]);
         if (link.streams.remove(id) != null) try { link.send(CLOSE, id, new byte[0], 0, 0); } catch (Exception ignored) {}
      }
   }

   void crypto() throws Exception {
      byte[] data = new byte[PART];
      Cipher seal = Cipher.getInstance("AES/GCM/NoPadding");
      seal.init(Cipher.ENCRYPT_MODE, key(1), nonce(0));
      byte[] sealed = seal.doFinal(data);
      long began = System.nanoTime();
      int done = 0;
      while (System.nanoTime() - began < 2_000_000_000L) {
         Cipher open = Cipher.getInstance("AES/GCM/NoPadding");
         open.init(Cipher.DECRYPT_MODE, key(1), nonce(0));
         open.doFinal(sealed);
         done++;
      }
      log("opening MB/s", done / 16.0 / ((System.nanoTime() - began) / 1e9));
   }

   // The time for a letter to come back over the other connection; with `most` 0 it goes on until the page says it is done.
   // VI: Thời gian một chữ quay về qua kết nối kia; `most` bằng 0 thì đo tới khi trang báo xong.
   JSONObject typing(int most) throws Exception {
      heard.clear();
      List<Double> times = new ArrayList<>();
      boolean finished = false;
      for (int at = 0; !finished && at < (most > 0 ? most : 1200); at++) {
         long began = System.nanoTime();
         main.send(new JSONObject().put("letter", at).toString());
         while (true) {
            JSONObject back = heard.poll(10, TimeUnit.SECONDS);
            if (back == null) break;
            if (back.has("done")) { finished = true; continue; }
            if (back.optInt("letter", -1) == at) { times.add((System.nanoTime() - began) / 1e6); break; }
         }
         Thread.sleep(50);
      }
      Collections.sort(times);
      int count = times.size();
      return new JSONObject().put("letters", count).put("finished", finished)
         .put("middle ms", count > 0 ? times.get(count / 2) : -1).put("95% ms", count > 0 ? times.get(count * 95 / 100) : -1).put("worst ms", count > 0 ? times.get(count - 1) : -1);
   }
}
