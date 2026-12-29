'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Button } from '@astryxdesign/core/Button';
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { PRESETS } from '@flowie/themes';
import { LightString, SantaHat } from '@flowie/themes/seasonal';
import { DesignSurface } from '@/components/common/design-surface';
import { TetLantern } from '@/components/layout/tet-decorations';
import { isTetSeason, TET_THEMES } from '@/lib/tet-theme';
import { withBasePath } from '@/lib/base-path';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import { APP_VERSION, releaseAnnouncement } from '@/lib/release';
import { ReleaseNotes } from './release-notes';
import { recordSeenRelease } from './account-preferences';
import { isEmbedded } from '@/lib/embed';

/**
 * Tells the account, once, that Flowie reached a new release.
 *
 * What counts as "seen" is `lastSeenReleaseVersion` in the account's UI
 * preferences, which live on the server, so closing the dialog silences it on
 * every browser and device the person signs in from. The decision itself is
 * `releaseAnnouncement` in lib/release; this component only owns the effects.
 *
 * Mounted inside the workspace layout next to PreferenceSync, so it never runs
 * on sign-in or recovery screens, where there is no account to record against.
 *
 * `settled` makes the decision at most once per page load, so a write that
 * fails cannot pop the dialog a second time while the person is working.
 * Writing is fire-and-forget through recordSeenRelease, which sends its own
 * request rather than riding the shared preference autosave: this is
 * bookkeeping triggered by merely opening the app, and a failure of it must
 * leave both the person and the rest of the preference UI alone. The cost is
 * that the announcement returns on a later visit, which is far better than
 * blocking someone behind a modal or disabling controls they were using.
 *
 * VI: Thông báo cho tài khoản, đúng một lần, rằng Flowie đã lên bản mới.
 *
 * Trạng thái "đã xem" là khoá `lastSeenReleaseVersion` trong UI preferences của
 * tài khoản, lưu ở server, nên đóng dialog là tắt nó trên mọi trình duyệt và
 * thiết bị mà người dùng đăng nhập. Luật quyết định nằm ở `releaseAnnouncement`
 * trong lib/release; component này chỉ chịu trách nhiệm phần tác động.
 *
 * Component được mount trong layout workspace cạnh PreferenceSync, nên không
 * bao giờ chạy ở trang đăng nhập hay khôi phục mật khẩu, nơi chưa có tài khoản
 * để ghi nhận.
 *
 * `settled` bảo đảm chỉ quyết định một lần cho mỗi lần tải trang, nên một lệnh
 * ghi hỏng không thể làm dialog bật lên lần thứ hai giữa lúc người dùng đang
 * làm việc. Việc ghi là fire-and-forget qua recordSeenRelease, hàm này gửi
 * request riêng chứ không đi nhờ autosave preferences dùng chung: đây là ghi
 * chép nền chỉ do mở ứng dụng mà có, nên khi hỏng nó phải để yên cả người dùng
 * lẫn phần giao diện preferences còn lại. Cái giá là thông báo sẽ quay lại ở
 * lần truy cập sau, vẫn tốt hơn nhiều so với việc chặn người dùng sau một modal
 * hoặc khoá mất những control họ đang dùng.
 */
// The announcement always wears Christmas, whatever theme the account picked, as the owner asked (DTD-1821).
// VI: Thông báo luôn mặc theme Giáng sinh, bất kể tài khoản chọn theme nào, theo yêu cầu của chủ dự án (DTD-1821).
// Through the Tet season it wears Tet instead (DTD-2200). VI: Trong mùa Tết thì mặc theme Tết (DTD-2200).
const CHRISTMAS = PRESETS.find((preset) => preset.id === 'flowie-christmas');
// The red band carries its own text colours: the theme's secondary green-grey is unreadable on red.
// VI: Dải đỏ dùng màu chữ riêng: màu phụ xanh xám của theme không đọc được trên nền đỏ.
const BAND = {
   'background': 'linear-gradient(160deg, #b3202d, #7a1420)',
   '--color-text-primary': '#fff8ee',
   '--color-text-secondary': '#ffe3d6',
   '--color-icon-primary': '#fff8ee',
   '--color-icon-secondary': '#ffe3d6',
} as CSSProperties;

export function ReleaseAnnouncement() {
   const locale = useUiPreferencesStore((state) => state.locale);
   const lastSeen = useUiPreferencesStore((state) => state.lastSeenReleaseVersion);
   const syncStatus = useUiPreferencesStore((state) => state.syncStatus);
   const accountId = useUiPreferencesStore((state) => state.accountId);
   const [isOpen, setIsOpen] = useState(false);
   const settled = useRef(false);
   // Read when the dialog opens, so the server's render never disagrees with the browser's clock.
   // VI: Đọc lúc mở dialog, để bản server render không lệch với giờ của trình duyệt.
   const [tet, setTet] = useState(false);

   const record = useCallback(() => {
      if (accountId) void recordSeenRelease(accountId, APP_VERSION).catch(() => {});
   }, [accountId]);

   useEffect(() => {
      // Inside another app the news waits for the web. VI: Nằm trong app khác thì tin này chờ tới khi mở web.
      if (settled.current || isEmbedded()) return;
      const decision = releaseAnnouncement(APP_VERSION, lastSeen, syncStatus);
      if (decision === 'idle' || decision === 'wait') return;
      settled.current = true;
      if (decision === 'adopt') record();
      else {
         setTet(isTetSeason());
         setIsOpen(true);
      }
   }, [lastSeen, syncStatus, record]);

   const copy = (en: string, vi: string) => (locale === 'vi' ? vi : en);
   const dismiss = () => {
      setIsOpen(false);
      record();
   };
   return (
      <DesignSurface preset={tet ? TET_THEMES[0] : CHRISTMAS}>
         <Dialog
            isOpen={isOpen}
            onOpenChange={(value) => {
               if (!value) dismiss();
            }}
            purpose="info"
            width={640}
         >
            {/* A release can hold more entries than fit on one screen, so the
                body scrolls while the header and its close button stay put.
                Without a scrolling layout the dialog grows to its maximum
                height and clips the rest, with no way to reach it — which is
                what 0.14.0 shipped, an eleven-entry release nobody could read
                past the fifth bullet of.
                VI: Một bản phát hành có thể nhiều mục hơn một màn hình, nên phần
                thân cuộn được còn header và nút đóng đứng yên. Không có layout
                cuộn thì dialog giãn tới chiều cao tối đa rồi cắt cụt phần còn
                lại, không cách nào xem tiếp — đúng điều bản 0.14.0 đã phát hành,
                một bản mười một mục mà không ai đọc quá được mục thứ năm. */}
            <Layout
               header={
                  <section className="relative shrink-0 overflow-hidden pt-8" style={BAND}>
                     <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 pointer-events-none"
                     >
                        {tet ? (
                           // Lanterns hang beside the close button. VI: Đèn lồng treo cạnh nút đóng.
                           isOpen && (
                              <>
                                 <TetLantern
                                    name="lantern-a"
                                    right={70}
                                    top={-8}
                                    width={40}
                                    delay={0}
                                 />
                                 <TetLantern
                                    name="lantern-b"
                                    right={124}
                                    top={-12}
                                    width={30}
                                    delay={-2}
                                 />
                              </>
                           )
                        ) : (
                           <LightString />
                        )}
                     </span>
                     <DialogHeader
                        title={copy("What's new in Flowie", 'Flowie có gì mới')}
                        subtitle={
                           tet
                              ? copy(
                                   'Happy New Year! Flowie was updated. Here is what changed in this release.',
                                   'Chúc mừng năm mới! Flowie vừa được cập nhật. Dưới đây là những thay đổi của bản này.'
                                )
                              : copy(
                                   'Merry Christmas! Flowie was updated. Here is what changed in this release.',
                                   'Giáng sinh an lành! Flowie vừa được cập nhật. Dưới đây là những thay đổi của bản này.'
                                )
                        }
                        startContent={
                           <span className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-[#fff8ee]">
                              {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG icon */}
                              <img
                                 src={withBasePath('/flowie-icon.svg')}
                                 alt=""
                                 className="size-7"
                              />
                              {!tet && (
                                 <SantaHat className="absolute -top-5 -start-3 w-10 h-auto -rotate-[16deg]" />
                              )}
                           </span>
                        }
                        onOpenChange={(value) => {
                           if (!value) dismiss();
                        }}
                     />
                  </section>
               }
               content={
                  <LayoutContent>
                     {/* A closed dialog still renders its children, so building the notes
                   unconditionally left every changelog sentence of the running
                   release in the document of every workspace page: invisible, but
                   reachable by find-in-page, by assistive technology walking the
                   tree, and by anything matching on text. Only the notes are
                   withheld. The header stays, because it is two fixed sentences
                   rather than the release's content, and because it is what gives
                   the dialog its accessible name — withholding it too leaves the
                   opened dialog unlabelled.
                   VI: Dialog đang đóng vẫn render phần con, nên dựng nội dung vô
                   điều kiện đã để lại mọi câu changelog của bản đang chạy trong
                   tài liệu của mọi trang workspace: không nhìn thấy, nhưng tìm
                   trong trang, công nghệ trợ giúp duyệt cây và mọi thứ khớp theo
                   văn bản đều chạm tới được. Chỉ phần nội dung bị giữ lại. Header
                   vẫn render, vì nó là hai câu cố định chứ không phải nội dung bản
                   phát hành, và vì chính nó tạo tên khả truy cập cho dialog — giữ
                   lại cả nó thì dialog khi mở sẽ không có tên. */}
                     {isOpen && <ReleaseNotes locale={locale} />}
                  </LayoutContent>
               }
               footer={
                  <LayoutFooter>
                     <HStack hAlign="end">
                        <Button
                           label={copy('Got it', 'Đã hiểu')}
                           variant="primary"
                           onClick={dismiss}
                        />
                     </HStack>
                  </LayoutFooter>
               }
            />
         </Dialog>
      </DesignSurface>
   );
}
