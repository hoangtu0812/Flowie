export type CycleStatus = 'planned' | 'upcoming' | 'current' | 'completed';

export interface CycleBurnupPoint {
   date: string;
   scope: number;
   started: number;
   completed: number;
   ideal: number;
}

/** UI shape computed from persisted Cycle and Issue records. */
export interface Cycle {
   id: string;
   number: number;
   name: string;
   description?: string;
   teamId: string;
   status: CycleStatus;
   startDate: string;
   endDate: string;
   scheduleStartDate?: string;
   scheduleEndDate?: string;
   capacity: number;
   scope: number;
   scopeDelta: number;
   started: number;
   completed: number;
   successRate?: number;
   burnup?: CycleBurnupPoint[];
}

export const cycleStatusLabel: Record<CycleStatus, string> = {
   planned: 'Planned',
   upcoming: 'Upcoming',
   current: 'Current',
   completed: 'Completed',
};
