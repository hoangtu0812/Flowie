// Opens a link someone else wrote: an agent, a bot or a file. VI: Mở một link do người khác viết: agent, bot hay một file.
import { Linking } from 'react-native';
import { safeLink } from './places';
import { toast } from './store';
import { t } from './words';

export function openLink(link: string) {
   const safe = safeLink(link);
   if (!safe) return toast(t('This link was not opened: only web and email links open from here.'));
   Linking.openURL(safe).catch(() => toast(t('Nothing on this phone opens this link.')));
}
