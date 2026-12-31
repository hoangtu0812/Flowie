// Opens a link someone else wrote: an agent or a file. VI: Mở một link do người khác viết: agent hay một file.
import { Linking } from 'react-native';
import { fileAt, isLocalAddress, safeLink } from './places';
import { question } from './question';
import { navigate, toast } from './store';
import { t } from './words';

export function openLink(link: string) {
   const safe = safeLink(link);
   if (!safe) return toast(t('This link was not opened: only web and email links open from here.'));
   Linking.openURL(safe).catch(() => toast(t('Nothing on this phone opens this link.')));
}

// Opens what a press on an agent's words names. With `files`, a path opens the page of that file, which says so when the computer has no such file
// or does not let the phone read it. An address opens at once only when the words are that address; otherwise it is shown first, as the words are
// not to be trusted.
// VI: Mở thứ được nêu khi chạm vào chữ của agent. Có `files` thì đường dẫn mở trang của file đó; trang báo rõ khi máy tính không có file hoặc không
// VI: cho điện thoại đọc. Địa chỉ chỉ mở ngay khi chữ chính là địa chỉ đó; nếu không thì được hiện ra trước, vì chữ không đáng tin.
export function openWritten(to: string, words: string, files?: { hostId: string; worktreeId: string }) {
   const file = files && fileAt(files.worktreeId, to);
   if (files && file) return navigate({ name: 'file', ...files, ...file });
   const link = safeLink(to);
   if (link && isLocalAddress(link)) return question(t('Address on the computer'), `${link}\n\n${t('This address lives on the computer, so the phone cannot open it.')}`, [{ text: t('Close'), style: 'cancel' }]);
   if (!link || words.replace(/[`*]/g, '') === link) return openLink(to);
   question(t('Open this link?'), link, [{ text: t('Cancel'), style: 'cancel' }, { text: t('Open'), onPress: () => openLink(link) }]);
}
