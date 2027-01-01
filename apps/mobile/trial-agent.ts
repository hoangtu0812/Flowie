// For trials only: a made-up computer with one chat, out of reach. VI: Chỉ để chạy thử: một máy tính bịa có một chat, không kết nối được.
import type { HomeView } from './src/protocol';
import { getState, navigate } from './src/store';

export function openAgentChat() {
   const { hosts, homes } = getState();
   if (!hosts.some(({ id }) => id === 'trial')) hosts.push({ id: 'trial', name: 'Máy thử', endpoints: [], desktopKey: '', secret: '', public: '', pairedAt: Date.now() });
   const home: HomeView = { host: 'Máy thử', needs: [], automations: [], sessions: 1, images: true, worktrees: [{ id: 'w', name: 'main', repo: 'Shop', branch: 'main', tabs: [{ id: 't', kind: 'chat', label: 'Chat thử', agent: 'claude', chatId: 'c', status: 'idle' }] }] };
   homes.trial = home;
   navigate({ name: 'session', hostId: 'trial', worktreeId: 'w', tabId: 'c' });
}
export const draftPhotos = () => getState().drafts['trial:c']?.images.length ?? 0;
