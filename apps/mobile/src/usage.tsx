// A computer's plan usage, agent by agent: its page, and the one line of it in the sheet of computers.
// VI: Mức dùng gói trên một máy, theo từng agent: trang của nó, và một dòng trong bảng các máy tính.
import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';
import type { PhoneUsage } from './protocol';
import { loadUsage, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { AgentIcon, ago, Connection, Empty, Group, Heading, IconButton, Meter, Screen, Skeleton, until, usePull } from './ui';
import { t, w } from './words';

const AGENT_TITLES: Record<string, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };
const PROBLEMS: Record<string, string> = {
   'not-signed-in': w('Not signed in'),
   expired: w('Sign-in expired'),
   network: w('Could not reach the service'),
   'rate-limited': w('Checked too often, trying later'),
   unavailable: w('Usage unavailable'),
};
// Desktop's window names as Orca's short ones: "5 hours" is 5h, "Weekly" 7d, a model's week its model.
// VI: Tên cửa sổ của Desktop thành tên ngắn như Orca: "5 hours" là 5h, "Weekly" là 7d, tuần của model là tên model.
const shortWindow = (label: string) => label.replace(/^5 hours?$/i, '5h').replace(/^Weekly$/i, '7d').replace(/^Weekly · /i, '');

// The fullest window of all, the one that stops work first: "Claude 5h: 42%".
// VI: Cửa sổ đã dùng nhiều nhất, thứ sẽ chặn công việc trước tiên: "Claude 5h: 42%".
export function usageLine(usage?: PhoneUsage[] | 'old') {
   if (!usage || usage === 'old') return t('Usage');
   const [most] = usage.flatMap(({ agent, windows }) => windows.map((window) => ({ agent, ...window }))).sort((a, b) => b.usedPercent - a.usedPercent);
   return most ? `${AGENT_TITLES[most.agent] ?? most.agent} ${shortWindow(most.label)}: ${Math.round(most.usedPercent)}%` : t('Usage');
}

export function Usage({ hostId }: { hostId: string }) {
   const { colors } = useColors();
   const list = useStore((state) => state.usage[hostId]);
   const online = useStore((state) => state.status[hostId] === 'online');
   const pull = usePull(() => loadUsage(hostId, true));
   useEffect(() => {
      if (online) void loadUsage(hostId);
   }, [online]);
   return (
      <Screen right={<IconButton name="RefreshCw" label={t('Refresh usage')} disabled={!online} onPress={() => void loadUsage(hostId, true)} />}>
         <Connection hostId={hostId} />
         <ScrollView refreshControl={pull} contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 10 }}>
            {list === 'old' ? (
               <Empty title={t('Update Flowie Desktop')}>{t("This computer's Flowie Desktop is too old to show usage on the phone.")}</Empty>
            ) : !list ? (
               online && <Skeleton rows={2} />
            ) : !list.length ? (
               <Empty title={t('No agents to show')}>{t("Turn on usage for an agent in Flowie Desktop's Usage settings.")}</Empty>
            ) : (
               list.map((one) => (
                  <View key={one.agent} style={{ gap: 6 }}>
                     <Heading
                        title={AGENT_TITLES[one.agent] ?? one.agent}
                        right={
                           <Text style={{ color: colors.muted, fontSize: 14 }}>{!one.checkedAt ? t('Not checked') : Date.now() - one.checkedAt < 60_000 ? t('Updated just now') : t('Updated {0} ago', ago(one.checkedAt))}</Text>
                        }
                     />
                     <Group>
                        <View style={{ padding: 16, gap: 14 }}>
                           <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                              <View style={{ width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.subtle }}>
                                 <AgentIcon agent={one.agent} size={22} />
                              </View>
                              <View style={{ flex: 1 }}>
                                 <Text style={{ color: colors.text, fontSize: 16 }}>{one.plan ?? t('System default')}</Text>
                                 <Text style={{ color: colors.muted, fontSize: 14 }}>
                                    {one.problem ? t(PROBLEMS[one.problem] ?? one.problem) : t("Use the agent's own login")}
                                 </Text>
                              </View>
                              {!one.problem && (
                                 <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.subtle }}>
                                    <Text style={{ color: colors.link, fontSize: 14 }}>{t('Active')}</Text>
                                 </View>
                              )}
                           </View>
                           {one.windows.map((window) => {
                              const label = shortWindow(window.label);
                              // A name too long for the column goes above its bar, so two windows never read the same.
                              // VI: Tên dài hơn cột thì đặt trên thanh, để hai cửa sổ không bao giờ đọc giống nhau.
                              const long = label.length > 7;
                              return (
                                 <View key={window.key} style={{ gap: 4 }}>
                                    {long && <Text style={{ color: colors.text, fontSize: 15 }}>{label}</Text>}
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                       {!long && (
                                          <Text numberOfLines={1} style={{ width: 64, color: colors.text, fontSize: 15 }}>
                                             {label}
                                          </Text>
                                       )}
                                       <Meter percent={window.usedPercent} />
                                       <Text style={{ width: 48, textAlign: 'right', color: colors.text, fontSize: 15 }}>{Math.round(window.usedPercent)}%</Text>
                                    </View>
                                    {!!window.resetsAt && <Text style={{ marginLeft: long ? 0 : 76, color: colors.muted, fontSize: 13 }}>{t('Resets in {0}', until(window.resetsAt))}</Text>}
                                 </View>
                              );
                           })}
                           {!one.windows.length && !one.problem && <Text style={{ color: colors.muted, fontSize: 13 }}>{t('Reading usage…')}</Text>}
                        </View>
                     </Group>
                  </View>
               ))
            )}
         </ScrollView>
      </Screen>
   );
}
