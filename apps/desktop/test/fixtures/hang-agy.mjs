// A stand-in for an `agy` that hangs: it starts a process of its own that shares its output, writes both
// process ids to HANG_PIDS ("<agy> <child>"), and never answers or exits.
// VI: Bản giả của một `agy` bị treo: nó mở một tiến trình riêng dùng chung đầu ra với nó, ghi id của cả hai tiến trình
// VI: vào HANG_PIDS ("<agy> <con>"), rồi không bao giờ trả lời hay thoát.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
writeFileSync(process.env.HANG_PIDS, `${process.pid} ${child.pid}`);
setInterval(() => {}, 1000);
