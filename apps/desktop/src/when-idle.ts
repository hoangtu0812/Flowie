// "Update when agents finish" (DTD-2043): waits until no agent is in a turn, then goes on. A queued message starts
// its turn right after the last one ends, so the quiet has to last a moment before it counts.
// VI: "Cập nhật khi agent xong" (DTD-2043): chờ tới khi không agent nào đang trong lượt rồi mới tiếp tục. Tin đang xếp hàng mở
// VI: lượt ngay sau khi lượt trước xong, nên phải yên một lúc mới tính.
export function whenIdle(busy: () => number, done: () => void, quiet = 3000, every = 500) {
   let since: number | undefined;
   const timer = setInterval(() => {
      if (busy() > 0) return void (since = undefined);
      since ??= Date.now();
      if (Date.now() - since < quiet) return;
      clearInterval(timer);
      done();
   }, every);
   return () => clearInterval(timer);
}
