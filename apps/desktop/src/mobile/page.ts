// Which web pages of this computer each phone may see (DTD-2415): the person allows one port at a time on the phone. The list is kept only in
// memory, so it ends with this process, and what listens on a port after a restart is asked about again. Flowie's own ports are refused when
// they are allowed and again when they are read, as one may become Flowie's after it was allowed.
// VI: Mỗi điện thoại được xem trang web nào của máy này (DTD-2415): người dùng cho phép từng cổng một trên điện thoại. Danh sách chỉ nằm trong bộ
// VI: nhớ nên mất cùng tiến trình này, và thứ nghe ở cổng đó sau khi khởi động lại sẽ được hỏi lại. Cổng của chính Flowie bị từ chối khi cho phép
// VI: và cả khi đọc ra, vì một cổng có thể trở thành của Flowie sau khi đã được cho phép.
import { Problem } from '../ai/git';

// Below 1024 are the system's own services. Only a whole number is a port, so nothing else a phone sends is kept or logged.
// VI: Dưới 1024 là các dịch vụ của hệ thống. Chỉ số nguyên mới là cổng, nên không thứ gì khác điện thoại gửi được giữ lại hay ghi nhật ký.
export const pagePort = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 1024 && value <= 65535 ? value : undefined);

export class PageAccess {
   private readonly allowed = new Map<string, Set<number>>();

   constructor(private readonly own: () => number[]) {}

   ports(deviceId: string) {
      const own = this.own();
      return [...(this.allowed.get(deviceId) ?? [])].filter((port) => !own.includes(port)).sort((x, y) => x - y);
   }

   allow(deviceId: string, value: unknown) {
      const port = pagePort(value);
      if (!port) throw new Problem('Cổng phải là số từ 1024 đến 65535.', 'A port is a number from 1024 to 65535.');
      if (this.own().includes(port)) throw new Problem('Cổng này là của Flowie nên điện thoại không xem được.', 'This port is Flowie’s own, so a phone cannot see it.');
      this.allowed.set(deviceId, (this.allowed.get(deviceId) ?? new Set()).add(port));
   }

   forbid(deviceId: string, value: unknown) {
      this.allowed.get(deviceId)?.delete(Number(value));
   }

   // One phone's, or everyone's. VI: Của một điện thoại, hoặc của tất cả.
   forget(deviceId?: string) {
      if (deviceId === undefined) this.allowed.clear();
      else this.allowed.delete(deviceId);
   }
}
