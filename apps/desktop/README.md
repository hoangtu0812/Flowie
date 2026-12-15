# Flowie Desktop

An Electron window around the live Flowie website. The interface comes from the server, so it always
matches the web and a web deploy needs no new desktop build.

VI: Một cửa sổ Electron bọc trang Flowie đang chạy. Giao diện lấy từ server nên luôn giống web, và
deploy web không cần build lại bản desktop.

## Run / Chạy

Needs Node 22.12 or newer. The first run downloads the Electron binary (about 120 MB).

VI: Cần Node 22.12 trở lên. Lần chạy đầu tải file chạy của Electron (khoảng 120 MB).

```bash
pnpm --filter @flowie/desktop dev
```

Development runs can open another server; installed copies ignore this variable.

VI: Khi phát triển có thể mở server khác; bản đã cài bỏ qua biến này.

```bash
FLOWIE_DESKTOP_URL=http://localhost:3000 pnpm --filter @flowie/desktop dev
```

## Test / Kiểm thử

```bash
pnpm --filter @flowie/desktop test
```
