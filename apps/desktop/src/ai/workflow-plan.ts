// The parts of a run that wait for each other, as its YAML file names them: the jobs of a GitHub Actions workflow, the stages of an
// Azure pipeline. Neither service says of a run which part waits for which, so that is read from the file the run was started from.
// VI: Các phần chờ nhau của một lượt chạy, như file YAML khai báo: các job của workflow GitHub Actions, các stage của pipeline Azure. Cả
// VI: hai dịch vụ đều không cho biết trong một lượt phần nào chờ phần nào, nên phần đó đọc từ chính file đã khởi chạy lượt đó.
import type { PlannedJob } from './types';

const { load } = require('js-yaml') as { load: (text: string) => unknown };
type Part = { key: string; name?: unknown; needs?: unknown };

const planned = (kind: PlannedJob['kind'], parts: Part[]): PlannedJob[] =>
   parts.map(({ key, name, needs }) => ({
      kind,
      key,
      name: String(name ?? key),
      needs: [needs ?? []].flat().map(String).filter((need) => need !== key && parts.some((other) => other.key === need)),
   }));

export function jobsOf(file: string): PlannedJob[] {
   const jobs = (load(file) as { jobs?: Record<string, Omit<Part, 'key'> | null> } | null)?.jobs;
   return planned('job', Object.entries(jobs ?? {}).map(([key, job]) => ({ key, name: job?.name, needs: job?.needs })));
}

// A stage that names nothing waits for the one written before it, a job for none. The jobs are the parts when there is one stage.
// VI: Stage không nêu gì thì chờ stage viết ngay trước nó, còn job thì không chờ gì. Khi chỉ có một stage thì các phần là các job của nó.
export function stagesOf(file: string): PlannedJob[] {
   type Named = { displayName?: string; dependsOn?: unknown };
   type Job = Named & { job?: string; deployment?: string };
   const pipeline = load(file) as { stages?: (Named & { stage: string; jobs?: Job[] })[]; jobs?: Job[] } | null;
   const stages = pipeline?.stages ?? [];
   if (stages.length > 1) {
      return planned('stage', stages.map(({ stage, displayName, dependsOn }, index) => ({ key: stage, name: displayName, needs: dependsOn ?? stages[index - 1]?.stage })));
   }
   const jobs = stages[0]?.jobs ?? pipeline?.jobs ?? [];
   return planned('job', jobs.flatMap(({ job, deployment, displayName, dependsOn }) => (job ?? deployment ? [{ key: (job ?? deployment)!, name: displayName, needs: dependsOn }] : [])));
}
