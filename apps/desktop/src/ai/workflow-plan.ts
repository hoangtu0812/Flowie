// The jobs a GitHub Actions workflow file names and what each waits for. GitHub tells of a run's jobs, but not which one waits for
// which, so that is read from the file the run was started from.
// VI: Các job mà một file workflow GitHub Actions khai báo, và mỗi job chờ những gì. GitHub cho biết các job của một lượt chạy nhưng
// VI: không cho biết job nào chờ job nào, nên phần đó đọc từ chính file đã khởi chạy lượt đó.
import type { PlannedJob } from './types';

const { load } = require('js-yaml') as { load: (text: string) => unknown };

export function jobsOf(file: string): PlannedJob[] {
   const jobs = (load(file) as { jobs?: Record<string, { name?: unknown; needs?: unknown } | null> } | null)?.jobs;
   if (!jobs || typeof jobs !== 'object') return [];
   return Object.entries(jobs).map(([key, job]) => ({
      key,
      name: job?.name === undefined ? key : String(job.name),
      needs: [job?.needs ?? []].flat().map(String).filter((need) => need !== key && need in jobs),
   }));
}
