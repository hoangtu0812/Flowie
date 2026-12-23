'use client';
import { Selector } from '@astryxdesign/core/Selector';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import { useMessages } from '@/features/shared/use-messages';
import { resolvedTimezone } from '@/features/shared/account-time';
import { SettingsCard, SettingsRow, SettingsSection } from '@/features/settings/shared';
import { preferenceMessages } from './preference-messages';
import { canonicalTimezone } from './timezone-options';
import { TimezoneSelect } from './timezone-select';

/**
 * Width of every trailing select or input on the Preferences page, so the controls line up.
 * VI: Độ rộng chung của mọi select/ô nhập bên phải trang Preferences để các control thẳng hàng.
 */
export const PREFERENCE_CONTROL_WIDTH = 200;

export function TimePreferences() {
   const state = useUiPreferencesStore(),
      tx = useMessages(preferenceMessages);
   return (
      <SettingsSection title={tx('Time')}>
         <SettingsCard>
            <SettingsRow
               title={tx('Week starts on')}
               trailing={
                  <Selector
                     label={tx('Week starts on')}
                     isLabelHidden
                     size="sm"
                     width={PREFERENCE_CONTROL_WIDTH}
                     value={String(state.weekStart)}
                     options={[
                        { value: '1', label: tx('Monday') },
                        { value: '0', label: tx('Sunday') },
                        { value: '6', label: tx('Saturday') },
                     ]}
                     onChange={(value) => state.setWeekStart(Number(value) as 0 | 1 | 6)}
                  />
               }
            />
            <SettingsRow
               title={tx('Account timezone')}
               description={canonicalTimezone(resolvedTimezone(state.timezone))}
               trailing={
                  <TimezoneSelect
                     width={PREFERENCE_CONTROL_WIDTH}
                     value={state.timezone}
                     onChange={state.setTimezone}
                  />
               }
            />
         </SettingsCard>
      </SettingsSection>
   );
}
