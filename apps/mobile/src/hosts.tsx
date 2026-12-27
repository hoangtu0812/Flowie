// The paired computers: how each one is, the sheet to go to another, and a newer version of the app.
// VI: Các máy đã ghép: mỗi máy đang ra sao, bảng để sang máy khác, và bản app mới hơn.
import { View } from 'react-native';
import { dismissUpdate, hostName, installUpdate, navigate, showHost, useNeeds, useStore } from './store';
import { Text } from './text';
import { STATE, useColors } from './theme';
import { Button, Dot, Icon, IconButton, lastSeen, Sheet, SheetRow, type IconName } from './ui';
import { usageLine } from './usage';
import { t, w } from './words';

export const statusLine = (status?: string) =>
   status === 'online' ? t('Online') : status === 'connecting' ? t('Connecting…') : status === 'refused' ? t('Access revoked') : t('Offline');
export const statusColor = (status?: string) =>
   status === 'online' ? STATE.done : status === 'refused' ? STATE.failed : status === 'connecting' ? STATE.working : STATE.idle;

// A newer version of the app, until the person closes the card. VI: Bản app mới hơn, cho tới khi người dùng đóng thẻ.
export function UpdateCard() {
   const { colors } = useColors();
   const { found, dismissed } = useStore((state) => state.update);
   const fetching = useStore((state) => state.fetching);
   const isFetching = fetching !== undefined;
   if (!found || found.version === dismissed) return null;
   return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, paddingLeft: 14, paddingVertical: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
         <Text style={{ flex: 1, color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '600' }}>{t('Flowie AI {0} is available', found.version)}</Text>
         <Button small variant="secondary" label={isFetching ? `${fetching}%` : t('Update')} accessibilityLabel={isFetching ? t('Downloading… {0}%', fetching) : undefined} disabled={isFetching} onPress={() => void installUpdate()} style={{ borderRadius: 999 }} />
         <IconButton name="X" label={t('Hide this update')} size={18} quiet onPress={() => void dismissUpdate()} />
      </View>
   );
}

export function HostsSheet({ open, close, current }: { open: boolean; close: () => void; current: string }) {
   const { colors } = useColors();
   const hosts = useStore((state) => state.hosts);
   const status = useStore((state) => state.status);
   const usage = useStore((state) => state.usage[current]);
   const hasTasks = useStore((state) => !!state.homes[current]?.tasks);
   const needs = useNeeds();
   const go = (then: () => void) => () => {
      close();
      then();
   };
   const mark = (name: IconName) => (
      <View style={{ width: 24, alignItems: 'center' }}>
         <Icon name={name} color={colors.text} />
      </View>
   );
   return (
      <Sheet title={t('Computers')} open={open} close={close}>
         {hosts.map((host) => {
            const waiting = needs.filter(({ hostId }) => hostId === host.id).length;
            return (
               <SheetRow
                  key={host.id}
                  icon={<View style={{ width: 24, alignItems: 'center' }}><Dot color={statusColor(status[host.id])} size={10} /></View>}
                  label={hostName(host)}
                  about={[statusLine(status[host.id]), status[host.id] !== 'online' && host.lastSeen && lastSeen(host.lastSeen), waiting && t(waiting === 1 ? w('{0} needs you') : w('{0} need you'), waiting)].filter(Boolean).join(' · ')}
                  checked={host.id === current}
                  onPress={go(() => showHost(host.id))}
               />
            );
         })}
         <SheetRow icon={mark('Plus')} label={t('Pair a computer')} onPress={go(() => navigate({ name: 'pair' }))} />
         <View style={{ height: 1, marginHorizontal: 16, marginVertical: 4, backgroundColor: colors.border }} />
         <SheetRow icon={mark('Gauge')} label={t('Usage')} about={usageLine(usage) === t('Usage') ? undefined : usageLine(usage)} onPress={go(() => navigate({ name: 'usage', hostId: current }))} />
         {hasTasks && <SheetRow icon={mark('SquareKanban')} label={t('Tasks')} onPress={go(() => navigate({ name: 'tasks', hostId: current }))} />}
         <SheetRow icon={mark('Zap')} label={t('Automations')} onPress={go(() => navigate({ name: 'automations', hostId: current }))} />
         <SheetRow icon={mark('Settings')} label={t('Settings')} onPress={go(() => navigate({ name: 'settings' }))} />
      </Sheet>
   );
}
