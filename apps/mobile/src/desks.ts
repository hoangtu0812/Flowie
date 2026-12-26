// The desks of a computer as the screens read them (places.ts), worked out once for each answer of the computer.
// VI: Các bàn của một máy theo cách các màn đọc (places.ts), tính một lần cho mỗi câu trả lời của máy.
import { desksOf, lastWords, spotOf, type Desk } from './places';
import type { HomeView, ResultItem } from './protocol';
import { useStore, type Route } from './store';

const NONE: Desk[] = [];
const made = new Map<string, { view: HomeView; earlier?: ResultItem[]; desks: Desk[] }>();
export function useDesks(hostId: string) {
   const view = useStore((state) => state.homes[hostId]);
   const earlier = useStore((state) => state.activity[hostId]?.earlier);
   if (!view) return NONE;
   const held = made.get(hostId);
   if (held?.view === view && held.earlier === earlier) return held.desks;
   const desks = desksOf(hostId, view, lastWords(earlier));
   made.set(hostId, { view, earlier, desks });
   return desks;
}

// Where a screen stands among them. VI: Một màn đứng ở đâu trong đó.
export function useSpot(route?: Route) {
   const hostId = route && 'hostId' in route ? route.hostId : '';
   const desks = useDesks(hostId);
   const view = useStore((state) => state.homes[hostId]);
   return route && spotOf(desks, route, view);
}
