// Making a bot, after Orca's (bots.new.*, bots.templates.*, bots.import.*):
// - the "+" beside Bots opens New bot ▸ Start from scratch, Browse templates, From a link…, Import from
//   another app…, and New group (not here yet);
// - the New bot dialog: a picture (mascot, background color or the person's own image), a name, who it
//   is, the host, the agent with its model, effort and permissions, a project, and Create (Ctrl+Enter);
// - the template gallery, a template's link, and bringing a bot over from OpenClaw or Hermes, which all
//   end in the same dialog, filled in.
// VI: Tạo bot, theo Orca (bots.new.*, bots.templates.*, bots.import.*):
// VI: - nút "+" cạnh Bots mở New bot ▸ Start from scratch, Browse templates, From a link…, Import from another app…, và
// VI:   New group (chưa có);
// VI: - hộp thoại New bot: ảnh (mascot, màu nền hoặc ảnh riêng), tên, bot là ai, host, agent cùng model, effort và quyền,
// VI:   project, và Create (Ctrl+Enter);
// VI: - thư viện template, link của template, và mang bot từ OpenClaw hay Hermes sang, tất cả kết thúc ở cùng hộp thoại,
// VI:   đã điền sẵn.
import {
   Bot,
   Check,
   ChevronDown,
   ChevronLeft,
   ChevronRight,
   Download,
   FolderOpen,
   LayoutTemplate,
   Link2,
   Monitor,
   Pencil,
   Plus,
   Search,
   ShieldAlert,
   Upload,
   Users,
   X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BotTemplate } from '../ai/bot-templates';
import { isCustom } from '../ai/custom-agent';
import type { AgentId, ChatModel, ChatPermissionMode } from '../ai/types';
import { api } from './api';
import { refreshBots, showBot } from './bot-store';
import { BotPictureView, MASCOT_NAMES, PICTURE_COLORS } from './mascots';
import { AGENT_NAMES, showFailure, showProblem, useApp, useSay, isOff } from './store';
import { AgentLogo, cn, Dialog, MenuItem, Popover } from './ui';

const MASCOT_COUNT = MASCOT_NAMES.length;
const TEMPLATE_LINK = 'flowie://bot-template?d=';

// What a way into the dialog fills in. VI: Những gì một lối vào hộp thoại điền sẵn.
export type BotPreset = {
   name?: string;
   identity?: string;
   picture?: { mascot: number; color: string };
   agent?: AgentId;
   template?: string;
   importFrom?: { app: string; path: string };
   // A bot another bot offered, being edited before its owner makes it. VI: Bot do bot khác đề xuất, đang được sửa trước khi chủ tạo.
   offer?: { id: string; by: string };
   model?: string;
   effort?: string;
   permission?: ChatPermissionMode;
   project?: string;
};
export type NewBotState = { step: 'form' | 'templates' | 'link' | 'import'; preset?: BotPreset };

export const openNewBot = (state: NewBotState) => useApp.setState({ newBot: state });
const closeNewBot = () => useApp.setState({ newBot: undefined });

// A template as a link, and back. VI: Template thành link, và ngược lại.
export const linkOf = (preset: BotPreset) =>
   `${TEMPLATE_LINK}${btoa(unescape(encodeURIComponent(JSON.stringify(preset)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

export function presetOfLink(link: string): BotPreset | undefined {
   const text = link.trim();
   if (!text.startsWith(TEMPLATE_LINK)) return undefined;
   try {
      const raw = text.slice(TEMPLATE_LINK.length).replace(/-/g, '+').replace(/_/g, '/');
      const given = JSON.parse(decodeURIComponent(escape(atob(raw)))) as Record<string, unknown>;
      const words = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : undefined);
      const picture = given.picture as { mascot?: unknown; color?: unknown } | undefined;
      // Only these fields, and only their plain shapes, come from a link. VI: Chỉ các trường này, đúng dạng đơn giản, được lấy từ link.
      return {
         name: words(given.name, 60),
         identity: words(given.identity, 4000),
         template: words(given.template, 60),
         agent: given.agent === 'claude' || given.agent === 'codex' || given.agent === 'antigravity' ? given.agent : undefined,
         picture:
            picture && Number.isInteger(picture.mascot) && typeof picture.color === 'string' && /^#[0-9a-f]{6}$/i.test(picture.color)
               ? { mascot: Math.abs(picture.mascot as number) % MASCOT_COUNT, color: picture.color }
               : undefined,
      };
   } catch {
      return undefined;
   }
}

// The "+" beside Bots. VI: Nút "+" cạnh Bots.
export function NewBotMenu({ onClose }: { onClose: () => void }) {
   const say = useSay();
   const [more, setMore] = useState(false);
   const go = (state: NewBotState) => {
      onClose();
      openNewBot(state);
   };
   return (
      <div className="flex" onMouseLeave={() => setMore(false)}>
         <div className="w-48 py-1">
            <button
               type="button"
               onMouseEnter={() => setMore(true)}
               onClick={() => setMore(true)}
               className={cn(
                  'flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] hover:bg-foreground/6',
                  more && 'bg-foreground/6'
               )}
            >
               <Bot className="size-4 text-muted-foreground" />
               <span className="flex-1">{say({ vi: 'Bot mới', en: 'New bot' })}</span>
               <ChevronRight className="size-3.5 text-muted-foreground" />
            </button>
            <MenuItem
               onClick={() => {
                  onClose();
                  useApp.setState({ newRoom: true });
               }}
            >
               <Users />
               {say({ vi: 'Group chat mới', en: 'New group chat' })}
            </MenuItem>
         </div>
         {more && (
            <div data-new-bot-menu className="ml-1 w-60 border-l border-border py-1 pl-1">
               <MenuItem onClick={() => go({ step: 'form' })}>
                  <Plus />
                  {say({ vi: 'Bắt đầu từ đầu', en: 'Start from scratch' })}
               </MenuItem>
               <div className="my-1 border-t border-border" />
               <MenuItem onClick={() => go({ step: 'templates' })}>
                  <LayoutTemplate />
                  {say({ vi: 'Xem template', en: 'Browse templates' })}
               </MenuItem>
               <MenuItem onClick={() => go({ step: 'link' })}>
                  <Link2 />
                  {say({ vi: 'Từ một link…', en: 'From a link…' })}
               </MenuItem>
               <MenuItem onClick={() => go({ step: 'import' })}>
                  <Download />
                  {say({ vi: 'Nhập từ app khác…', en: 'Import from another app…' })}
               </MenuItem>
            </div>
         )}
      </div>
   );
}

// Every way of making a bot, by its step. VI: Mọi cách tạo bot, theo bước.
export function NewBotFlow() {
   const state = useApp((app) => app.newBot);
   if (!state) return null;
   if (state.step === 'templates') return <TemplateGallery />;
   if (state.step === 'link') return <FromLink />;
   if (state.step === 'import') return <ImportBot />;
   return <NewBotDialog preset={state.preset} />;
}

// An uploaded image, cut to a 256 px square PNG. VI: Ảnh tải lên, cắt thành PNG vuông 256 px.
export function squareImage(file: File) {
   return new Promise<string>((resolve, reject) => {
      if (!/^image\/(png|jpeg)$/.test(file.type)) return reject(new Error('type'));
      if (file.size > 10 * 1024 * 1024) return reject(new Error('big'));
      const reader = new FileReader();
      reader.onload = () => {
         const image = new Image();
         image.onload = () => {
            if (image.width < 128 || image.height < 128) return reject(new Error('small'));
            const side = Math.min(image.width, image.height);
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 256;
            canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256);
            resolve(canvas.toDataURL('image/png'));
         };
         image.onerror = () => reject(new Error('type'));
         image.src = String(reader.result);
      };
      reader.readAsDataURL(file);
   });
}

function NewBotDialog({ preset }: { preset?: BotPreset }) {
   const say = useSay();
   const settings = useApp((app) => app.settings);
   const listings = useApp((app) => app.listings);
   const repos = listings.map(({ repo }) => repo);
   const [name, setName] = useState(preset?.name ?? '');
   const [identity, setIdentity] = useState(preset?.identity ?? '');
   const [picture, setPicture] = useState(preset?.picture ?? { mascot: Math.floor(Math.random() * MASCOT_COUNT), color: PICTURE_COLORS[0].value });
   const [image, setImage] = useState<string>();
   const [agent, setAgent] = useState<AgentId | undefined>(preset?.agent);
   const [model, setModel] = useState<string | undefined>(preset?.model);
   const [modelLabel, setModelLabel] = useState<string>();
   const [effort, setEffort] = useState<string | undefined>(preset?.effort);
   const [permission, setPermission] = useState<ChatPermissionMode>(preset?.permission ?? 'default');
   const [project, setProject] = useState<string | undefined>(preset?.project);
   const [menu, setMenu] = useState<'picture' | 'agent' | 'project' | null>(null);
   const [busy, setBusy] = useState(false);
   // Where the agent menu opens and how tall it may be. VI: Menu agent mở về phía nào và cao tối đa bao nhiêu.
   const [place, setPlace] = useState({ upward: false, room: 400, right: false });
   const template = preset?.template;
   const host = navigator.userAgent.includes('Mac') ? 'macOS' : 'Windows';

   const create = () => {
      if (!name.trim() || busy) return;
      setBusy(true);
      void api.bots
         .create({
            name,
            purpose: identity,
            agent: agent ?? (isCustom(settings?.defaultAgent) ? undefined : settings?.defaultAgent) ?? 'claude',
            ...(model ? { model } : {}),
            ...(effort ? { effort } : {}),
            permissionMode: permission,
            lang: useApp.getState().lang,
            ...(project ? { project } : {}),
            picture,
            ...(image ? { image } : {}),
            ...(template ? { template } : {}),
            ...(preset?.importFrom ? { importFrom: preset.importFrom } : {}),
            ...(preset?.offer ? { offer: preset.offer.id } : {}),
         })
         .then((bot) => {
            closeNewBot();
            refreshBots();
            setTimeout(() => showBot(bot.id, bot.homeChatId), 350);
         }, showProblem)
         .finally(() => setBusy(false));
   };
   // Ctrl+Enter makes the bot, and an image pasted anywhere becomes its picture.
   // VI: Ctrl+Enter tạo bot, và ảnh dán ở bất cứ đâu trong hộp thoại thành ảnh của nó.
   const keys = (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
         event.preventDefault();
         create();
      }
   };
   const paste = (event: React.ClipboardEvent) => {
      const file = [...event.clipboardData.files].find((one) => one.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      void squareImage(file).then(setImage, () => {});
   };
   const linked = repos.find((repo) => repo.path === project);
   const agentLabel = agent
      ? `${AGENT_NAMES[agent]}${model && model !== 'default' ? ` · ${modelLabel ?? model}` : ''}`
      : say({ vi: 'Mặc định của chat', en: 'Chat default' });

   return (
      <Dialog open onClose={closeNewBot} width="w-[560px]" bare>
         <div onKeyDown={keys} onPaste={paste} data-new-bot>
            <div className="rounded-t-xl bg-gradient-to-b from-[#dbeafe]/70 to-transparent px-6 pt-5 pb-2 dark:from-[#1e3a5f]/50">
               <div className="flex items-center justify-between">
                  <h2 className="m-0 text-[15px] font-semibold">{say({ vi: 'Bot mới', en: 'New bot' })}</h2>
                  <button type="button" aria-label={say({ vi: 'Đóng', en: 'Close' })} onClick={closeNewBot} className="rounded-md p-1 text-muted-foreground hover:bg-foreground/6">
                     <X className="size-4" />
                  </button>
               </div>
               {(template || preset?.importFrom || preset?.offer) && (
                  <p className="m-0 mt-1 text-[12.5px] text-muted-foreground">
                     {preset?.importFrom
                        ? say({ vi: `Nhập từ ${preset.importFrom.app}: bot mới đọc bot cũ và tự thiết lập.`, en: `From ${preset.importFrom.app}: your new bot reads the old one and sets itself up.` })
                        : preset?.offer
                          ? say({ vi: `${preset.offer.by} đề xuất. Sửa rồi bấm Tạo.`, en: `Offered by ${preset.offer.by}. Edit it, then press Create.` })
                          : say({ vi: 'Từ template', en: 'From a template' })}
                  </p>
               )}
               <div className="mt-4 flex items-center gap-3">
                  <div className="relative">
                     <button
                        type="button"
                        aria-label={say({ vi: 'Đổi ảnh', en: 'Change picture' })}
                        onClick={() => setMenu('picture')}
                        className="relative block rounded-[28%] ring-offset-2 hover:ring-2 hover:ring-border"
                     >
                        <BotPictureView picture={picture} url={image} className="size-[68px]" />
                        <span className="absolute -right-1 -bottom-1 inline-flex size-6 items-center justify-center rounded-full border border-border bg-card shadow-sm">
                           <Pencil className="size-3" />
                        </span>
                     </button>
                     <Popover open={menu === 'picture'} onClose={() => setMenu(null)} className="top-[76px] left-0 w-[340px]">
                        <PicturePicker picture={picture} image={image} onPicture={(next) => (setPicture(next), setImage(undefined))} onImage={setImage} />
                     </Popover>
                  </div>
                  <input
                     autoFocus
                     value={name}
                     aria-label={say({ vi: 'Tên', en: 'Name' })}
                     placeholder={say({ vi: 'Tên', en: 'Name' })}
                     onChange={(event) => setName(event.target.value)}
                     className="min-w-0 flex-1 bg-transparent text-2xl font-semibold outline-none placeholder:text-muted-foreground/60"
                  />
               </div>
            </div>
            <div className="flex flex-col gap-4 px-6 pt-2 pb-5">
               <textarea
                  value={identity}
                  aria-label="Identity"
                  maxLength={4000}
                  onChange={(event) => setIdentity(event.target.value)}
                  placeholder={say({ vi: 'Bot là ai và làm gì', en: 'Who it is and what it does' })}
                  className="min-h-[112px] rounded-lg border border-border bg-transparent p-3 text-[13.5px] outline-none focus:border-foreground/30"
               />
               <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1.5 text-[12.5px] text-muted-foreground">
                     Host
                     <span className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-[13.5px] text-foreground">
                        <Monitor className="size-4" />
                        <span className="flex-1">{say({ vi: `Máy này (${host})`, en: `This computer (${host})` })}</span>
                     </span>
                  </label>
                  <div className="relative flex flex-col gap-1.5 text-[12.5px] text-muted-foreground">
                     Agent
                     <button
                        type="button"
                        data-agent-picker
                        onClick={(event) => {
                           // It opens upward when there is no room below for it and more above, lines up with the
                           // picker's right edge when the window has no room on the right, and scrolls inside the room
                           // it has, so a small window never puts its buttons off screen.
                           // VI: Mở lên trên khi phía dưới không đủ chỗ và phía trên rộng hơn, canh theo mép phải của
                           // VI: nút chọn khi cửa sổ không đủ chỗ bên phải, và cuộn trong khoảng nó có, để cửa sổ nhỏ
                           // VI: không bao giờ đẩy nút của menu ra ngoài màn hình.
                           const box = event.currentTarget.getBoundingClientRect();
                           const below = innerHeight - box.bottom - 12;
                           const above = box.top - 12;
                           const upward = below < 400 && above > below;
                           setPlace({ upward, room: Math.max(160, upward ? above : below), right: box.left + 540 > innerWidth - 8 });
                           setMenu('agent');
                        }}
                        className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-left text-[13.5px] text-foreground hover:bg-foreground/4"
                     >
                        {agent ? <AgentLogo agent={agent} /> : <span className="size-2 rounded-full bg-muted-foreground/60" />}
                        <span className="min-w-0 flex-1 truncate">{agentLabel}</span>
                        {permission === 'bypassPermissions' && <ShieldAlert className="size-3.5 text-amber-600" />}
                        <ChevronDown className="size-3.5 text-muted-foreground" />
                     </button>
                     <Popover open={menu === 'agent'} onClose={() => setMenu(null)} className={cn('w-[540px] max-w-[calc(100vw-16px)]', place.right ? 'right-0' : 'left-0', place.upward ? 'bottom-[44px]' : 'top-[64px]')}>
                        <div className="overflow-y-auto" style={{ maxHeight: place.room }}>
                           <AgentPicker
                              agent={agent}
                              model={model}
                              effort={effort}
                              permission={permission}
                              onAgent={(next, nextModel, nextLabel) => {
                                 setAgent(next);
                                 setModel(nextModel);
                                 setModelLabel(nextLabel);
                                 setEffort(undefined);
                              }}
                              onEffort={setEffort}
                              onPermission={setPermission}
                           />
                        </div>
                     </Popover>
                  </div>
               </div>
               <div className="relative">
                  {linked ? (
                     <span className="inline-flex h-8 items-center gap-2 rounded-full border border-border px-3 text-[12.5px]">
                        <FolderOpen className="size-3.5" />
                        {linked.displayName}
                        <button type="button" aria-label={say({ vi: 'Bỏ project', en: 'Remove project' })} onClick={() => setProject(undefined)}>
                           <X className="size-3.5 text-muted-foreground" />
                        </button>
                     </span>
                  ) : (
                     <button
                        type="button"
                        onClick={() => setMenu('project')}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border px-3 text-[12.5px] text-muted-foreground hover:bg-foreground/4"
                     >
                        <Plus className="size-3.5" />
                        {say({ vi: 'Gắn với một project', en: 'Link to a project' })}
                     </button>
                  )}
                  <Popover open={menu === 'project'} onClose={() => setMenu(null)} className="top-9 left-0 w-72">
                     <MenuItem onClick={() => (setProject(undefined), setMenu(null))}>
                        {say({ vi: 'Không (độc lập)', en: 'None (standalone)' })}
                     </MenuItem>
                     {repos.map((repo) => (
                        <MenuItem key={repo.id} onClick={() => (setProject(repo.path), setMenu(null))}>
                           <FolderOpen />
                           {repo.displayName}
                        </MenuItem>
                     ))}
                  </Popover>
               </div>
               <div className="flex items-center justify-end gap-2">
                  <button
                     type="button"
                     onClick={() => openNewBot({ step: 'templates' })}
                     className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] hover:bg-foreground/6"
                  >
                     <LayoutTemplate className="size-4" />
                     Template
                  </button>
                  <button
                     type="button"
                     disabled={!name.trim() || busy}
                     onClick={create}
                     className="inline-flex h-9 items-center gap-2 rounded-lg bg-foreground px-4 text-[13px] font-medium text-background disabled:opacity-50"
                  >
                     {busy ? say({ vi: 'Đang tạo…', en: 'Creating…' }) : say({ vi: 'Tạo', en: 'Create' })}
                     <kbd className="rounded border border-background/30 px-1 text-[11px] opacity-80">Ctrl ↵</kbd>
                  </button>
               </div>
            </div>
         </div>
      </Dialog>
   );
}

export function PicturePicker({
   picture,
   image,
   onPicture,
   onImage,
}: {
   picture: { mascot: number; color: string };
   image?: string;
   onPicture: (picture: { mascot: number; color: string }) => void;
   onImage: (image: string) => void;
}) {
   const say = useSay();
   const file = useRef<HTMLInputElement>(null);
   const turn = (step: number) => onPicture({ ...picture, mascot: (picture.mascot + step + MASCOT_COUNT) % MASCOT_COUNT });
   return (
      <div className="flex flex-col items-center gap-3 p-3" data-picture-picker>
         <div className="flex items-center gap-2">
            <button type="button" aria-label={say({ vi: 'Ảnh trước', en: 'Previous picture' })} onClick={() => turn(-1)} className="rounded-md p-1 hover:bg-foreground/6">
               <ChevronLeft className="size-4" />
            </button>
            <BotPictureView picture={{ ...picture, mascot: (picture.mascot + MASCOT_COUNT - 1) % MASCOT_COUNT }} className="size-12 opacity-60" />
            <BotPictureView
               picture={picture}
               url={image}
               label={say({ vi: `Mascot ${picture.mascot + 1}/${MASCOT_COUNT}`, en: `Mascot ${picture.mascot + 1} of ${MASCOT_COUNT}` })}
               className="size-[112px]"
            />
            <BotPictureView picture={{ ...picture, mascot: (picture.mascot + 1) % MASCOT_COUNT }} className="size-12 opacity-60" />
            <button type="button" aria-label={say({ vi: 'Ảnh sau', en: 'Next picture' })} onClick={() => turn(1)} className="rounded-md p-1 hover:bg-foreground/6">
               <ChevronRight className="size-4" />
            </button>
         </div>
         <div className="flex flex-wrap justify-center gap-1.5">
            {PICTURE_COLORS.map((color) => (
               <button
                  key={color.value}
                  type="button"
                  aria-label={say(color)}
                  title={say(color)}
                  onClick={() => onPicture({ ...picture, color: color.value })}
                  className={cn(
                     'size-5 rounded-full border border-border',
                     picture.color === color.value && 'ring-2 ring-foreground ring-offset-1'
                  )}
                  style={{ background: color.value }}
               />
            ))}
            <label
               title={say({ vi: 'Màu tuỳ chọn', en: 'Custom color' })}
               className="relative inline-flex size-5 cursor-pointer items-center justify-center rounded-full border border-border text-muted-foreground"
            >
               <Plus className="size-3" />
               <input
                  type="color"
                  aria-label={say({ vi: 'Màu tuỳ chọn', en: 'Custom color' })}
                  value={picture.color}
                  onChange={(event) => onPicture({ ...picture, color: event.target.value })}
                  className="absolute inset-0 cursor-pointer opacity-0"
               />
            </label>
         </div>
         <button type="button" onClick={() => file.current?.click()} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-muted-foreground hover:bg-foreground/6">
            <Upload className="size-3.5" />
            {say({ vi: 'Tải ảnh lên', en: 'Upload' })}
         </button>
         <span className="text-[11.5px] text-muted-foreground">{say({ vi: 'Hoặc dán ảnh bằng Ctrl+V', en: 'Or paste an image with Ctrl+V' })}</span>
         <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg"
            aria-label={say({ vi: 'Ảnh của bot', en: 'Bot picture' })}
            className="hidden"
            onChange={(event) => {
               const chosen = event.target.files?.[0];
               event.target.value = '';
               if (!chosen) return;
               squareImage(chosen).then(onImage, (cause: Error) =>
                  showFailure(
                     (
                        cause.message === 'big'
                           ? { vi: 'Ảnh lớn hơn 10 MB.', en: 'That image is over 10 MB.' }
                           : cause.message === 'small'
                             ? { vi: 'Ảnh quá nhỏ. Hãy dùng ảnh ít nhất 128 px.', en: 'Too small. Use an image at least 128 px.' }
                             : { vi: 'Không đọc được ảnh này. Hãy thử PNG hoặc JPEG.', en: "Can't read that image. Try PNG or JPEG." }
                     )
                  )
               );
            }}
         />
      </div>
   );
}

export const EFFORT_NAMES: Record<string, { vi: string; en: string }> = {
   low: { vi: 'Thấp', en: 'Low' },
   medium: { vi: 'Vừa', en: 'Medium' },
   high: { vi: 'Cao', en: 'High' },
   xhigh: { vi: 'Rất cao', en: 'Extra high' },
   max: { vi: 'Tối đa', en: 'Max' },
   minimal: { vi: 'Tối thiểu', en: 'Minimal' },
};

// Orca's agent picker: Chat default, a search, the agents down the side, their models, the effort, and
// the permissions. VI: Bộ chọn agent của Orca: Chat default, ô tìm, cột agent, model của agent, effort, và quyền.
function AgentPicker({
   agent,
   model,
   effort,
   permission,
   onAgent,
   onEffort,
   onPermission,
}: {
   agent?: AgentId;
   model?: string;
   effort?: string;
   permission: ChatPermissionMode;
   onAgent: (agent: AgentId | undefined, model?: string, label?: string) => void;
   onEffort: (effort: string | undefined) => void;
   onPermission: (permission: ChatPermissionMode) => void;
}) {
   const say = useSay();
   const installed = useApp((app) => app.agents);
   const [lists, setLists] = useState<{ agent: AgentId; models: ChatModel[]; effort: string }[]>([]);
   const [shown, setShown] = useState<AgentId>(agent ?? 'claude');
   const [query, setQuery] = useState('');
   // Every list known now comes at once; then each agent is asked on its own and its list replaces the shown one
   // when it comes, so a slow agent (agy can take seconds) neither holds the others back nor stays on "Default".
   // VI: Mọi danh sách đang biết tới ngay; sau đó từng agent được hỏi riêng và danh sách của nó thay bản đang hiện khi
   // VI: tới, nên agent chậm (agy có thể mất vài giây) không giữ chân agent khác cũng không kẹt ở "Default".
   useEffect(() => {
      let open = true;
      const merge = (got: typeof lists) =>
         open && setLists((now) => now.map((one) => got.find(({ agent: id }) => id === one.agent) ?? one));
      void api.bots.models().then((all) => {
         if (!open) return;
         setLists(all);
         for (const { agent: id } of all) void api.bots.models(id).then(merge, () => {});
      }, () => {});
      return () => void (open = false);
   }, []);
   const settings = useApp((app) => app.settings);
   const usable = (id: AgentId) => installed.find((one) => one.id === id)?.installed !== false && !isOff({ settings }, id);
   const all = lists.filter(({ agent: id }) => usable(id));
   const found = query.trim()
      ? all.flatMap(({ agent: id, models }) =>
           models.filter(({ label, value }) => `${AGENT_NAMES[id]} ${label} ${value}`.toLowerCase().includes(query.toLowerCase())).map((one) => ({ id, one }))
        )
      : (all.find(({ agent: id }) => id === shown)?.models ?? []).map((one) => ({ id: shown, one }));
   const picked = lists.find(({ agent: id }) => id === agent)?.models.find(({ value }) => value === (model ?? 'default'));
   const efforts = agent ? (picked?.efforts ?? []) : [];
   return (
      <div data-agent-menu className="flex flex-col text-[13px]">
         <button
            type="button"
            onClick={() => onAgent(undefined)}
            className="flex h-9 items-center gap-2 px-3 text-left hover:bg-foreground/4"
         >
            <span className="size-2 rounded-full bg-muted-foreground/60" />
            <span className="flex-1">{say({ vi: 'Mặc định của chat', en: 'Chat default' })}</span>
            {!agent && <Check className="size-4" />}
         </button>
         <div className="border-t border-border p-2">
            <label className="flex h-8 items-center gap-2 rounded-lg border border-border px-2.5">
               <Search className="size-3.5 text-muted-foreground" />
               <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={say({ vi: 'Tìm agent và model…', en: 'Search all agents & models…' })}
                  className="flex-1 bg-transparent outline-none"
               />
            </label>
         </div>
         <div className="flex h-[260px] gap-2 px-2 pb-2">
            <div className="flex w-9 flex-col gap-1 rounded-lg bg-foreground/4 p-1">
               {all.map(({ agent: id }) => (
                  <button
                     key={id}
                     type="button"
                     title={AGENT_NAMES[id]}
                     aria-label={AGENT_NAMES[id]}
                     onClick={() => (setShown(id), setQuery(''))}
                     className={cn('inline-flex size-7 items-center justify-center rounded-md', shown === id && !query && 'bg-card shadow-sm')}
                  >
                     <AgentLogo agent={id} />
                  </button>
               ))}
            </div>
            <div className="min-w-0 flex-1 overflow-auto rounded-lg bg-foreground/4 p-1">
               {!lists.length && <p className="m-2 text-muted-foreground">{say({ vi: 'Đang tìm agent…', en: 'Finding agents…' })}</p>}
               {found.map(({ id, one }) => (
                  <button
                     key={`${id}:${one.value}`}
                     type="button"
                     data-model={`${id}:${one.value}`}
                     onClick={() => onAgent(id, one.value, one.label)}
                     className={cn(
                        'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-card',
                        agent === id && (model ?? 'default') === one.value && 'bg-card shadow-sm'
                     )}
                  >
                     {query && <AgentLogo agent={id} />}
                     <span className="min-w-0 flex-1 truncate">{one.label}</span>
                     {agent === id && (model ?? 'default') === one.value && <Check className="size-3.5" />}
                  </button>
               ))}
            </div>
            <div className="w-36 overflow-auto rounded-lg bg-foreground/4 p-1">
               <div className="px-2 py-1 text-[11.5px] text-muted-foreground">Effort</div>
               {[undefined, ...efforts].map((value) => (
                  <button
                     key={value ?? 'default'}
                     type="button"
                     disabled={!agent}
                     onClick={() => onEffort(value)}
                     className={cn(
                        'flex h-7 w-full items-center justify-between rounded-md px-2 text-left hover:bg-card disabled:opacity-50',
                        effort === value && 'bg-card shadow-sm'
                     )}
                  >
                     {value ? say(EFFORT_NAMES[value] ?? { vi: value, en: value }) : say({ vi: 'Mặc định', en: 'Default' })}
                     {effort === value && <Check className="size-3.5" />}
                  </button>
               ))}
            </div>
         </div>
         <div className="flex items-center justify-between border-t border-border px-3 py-2">
            <span className="text-muted-foreground">{say({ vi: 'Quyền', en: 'Permissions' })}</span>
            <div className="flex rounded-lg border border-border p-0.5">
               {(['default', 'bypassPermissions'] as const).map((value) => (
                  <button
                     key={value}
                     type="button"
                     onClick={() => onPermission(value)}
                     className={cn(
                        'inline-flex h-6 items-center gap-1 rounded-md px-2 text-[12px]',
                        permission === value ? 'bg-foreground/8 font-medium' : 'text-muted-foreground',
                        value === 'bypassPermissions' && 'text-amber-700 dark:text-amber-400'
                     )}
                  >
                     {value === 'bypassPermissions' && <ShieldAlert className="size-3" />}
                     {value === 'default' ? say({ vi: 'Mặc định', en: 'Default' }) : 'Full access'}
                  </button>
               ))}
            </div>
         </div>
      </div>
   );
}

const CATEGORIES: { id: BotTemplate['category'] | 'all'; vi: string; en: string }[] = [
   { id: 'all', vi: 'Tất cả', en: 'All' },
   { id: 'coding', vi: 'Lập trình', en: 'Coding' },
   { id: 'releases', vi: 'Phát hành & CI', en: 'Releases & CI' },
   { id: 'planning', vi: 'Kế hoạch & tài liệu', en: 'Planning & docs' },
   { id: 'ops', vi: 'Vận hành', en: 'Ops' },
];

// Orca's template gallery. VI: Thư viện template của Orca.
function TemplateGallery() {
   const say = useSay();
   const [templates, setTemplates] = useState<BotTemplate[]>([]);
   const [query, setQuery] = useState('');
   const [category, setCategory] = useState<(typeof CATEGORIES)[number]['id']>('all');
   const [chosen, setChosen] = useState<string>();
   const [copied, setCopied] = useState(false);
   useEffect(() => {
      void api.bots.templates().then((all) => {
         setTemplates(all);
         setChosen(all[0]?.id);
      }, showProblem);
   }, []);
   const shown = useMemo(
      () =>
         templates.filter(
            (one) =>
               (category === 'all' || one.category === category) &&
               `${one.name.vi} ${one.name.en} ${one.line.vi} ${one.line.en}`.toLowerCase().includes(query.trim().toLowerCase())
         ),
      [templates, query, category]
   );
   const current = templates.find(({ id }) => id === chosen);
   const presetOf = (one: BotTemplate): BotPreset => ({
      name: say(one.name),
      identity: one.identity,
      picture: { mascot: one.mascot, color: one.color },
      template: one.id,
   });
   return (
      <Dialog open onClose={closeNewBot} width="w-[860px]">
         <div className="flex items-center gap-3" data-templates>
            <h2 className="m-0 flex-1 text-[15px] font-semibold">{say({ vi: 'Template bot', en: 'Bot templates' })}</h2>
            <label className="flex h-8 w-64 items-center gap-2 rounded-lg border border-border px-2.5 text-[13px]">
               <Search className="size-3.5 text-muted-foreground" />
               <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={say({ vi: 'Tìm template', en: 'Search templates' })} className="flex-1 bg-transparent outline-none" />
            </label>
            <button type="button" aria-label={say({ vi: 'Đóng', en: 'Close' })} onClick={closeNewBot} className="rounded-md p-1 text-muted-foreground hover:bg-foreground/6">
               <X className="size-4" />
            </button>
         </div>
         <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((one) => (
               <button
                  key={one.id}
                  type="button"
                  onClick={() => setCategory(one.id)}
                  className={cn('h-7 rounded-full border border-border px-3 text-[12.5px]', category === one.id ? 'bg-foreground text-background' : 'hover:bg-foreground/6')}
               >
                  {say(one)}
               </button>
            ))}
         </div>
         <div className="grid min-h-[420px] grid-cols-[300px_1fr] gap-4">
            <div className="flex flex-col gap-1 overflow-auto">
               <button
                  type="button"
                  onClick={() => openNewBot({ step: 'form', preset: query.trim() ? { identity: query.trim() } : undefined })}
                  className="flex items-center gap-3 rounded-lg border border-dashed border-border p-2.5 text-left hover:bg-foreground/4"
               >
                  <span className="inline-flex size-10 items-center justify-center rounded-[28%] bg-foreground/6">
                     <Plus className="size-4" />
                  </span>
                  <span className="text-[13px] font-medium">
                     {query.trim() ? say({ vi: `Bot trống cho “${query.trim()}”`, en: `Blank bot for “${query.trim()}”` }) : say({ vi: 'Bot trống', en: 'Blank bot' })}
                  </span>
               </button>
               {shown.map((one) => (
                  <button
                     key={one.id}
                     type="button"
                     data-template={one.id}
                     onClick={() => setChosen(one.id)}
                     className={cn('flex items-center gap-3 rounded-lg p-2.5 text-left hover:bg-foreground/4', chosen === one.id && 'bg-foreground/6')}
                  >
                     <BotPictureView picture={{ mascot: one.mascot, color: one.color }} className="size-10" />
                     <span className="flex min-w-0 flex-col">
                        <span className="text-[13px] font-medium">{say(one.name)}</span>
                        <span className="line-clamp-2 text-[12px] text-muted-foreground">{say(one.line)}</span>
                     </span>
                  </button>
               ))}
               {!shown.length && (
                  <p className="m-2 text-[12.5px] text-muted-foreground">
                     {say({ vi: 'Không có template nào khớp. Tạo bot trống rồi nói cho nó biết nó dùng để làm gì trong chat đầu tiên.', en: 'No templates match. Start a blank bot and tell it what it’s for in its first chat.' })}
                  </p>
               )}
            </div>
            {current && (
               <div className="flex flex-col gap-3 rounded-xl border border-border p-4 text-[13px]" data-template-detail>
                  <div className="flex items-center gap-3">
                     <BotPictureView picture={{ mascot: current.mascot, color: current.color }} className="size-14" />
                     <div className="flex flex-col">
                        <b className="text-[15px]">{say(current.name)}</b>
                        <span className="text-muted-foreground">{say({ vi: 'của Flowie', en: 'by Flowie' })}</span>
                     </div>
                  </div>
                  <p className="m-0">{say(current.line)}</p>
                  {(
                     [
                        [{ vi: 'Theo dõi', en: 'Watches' }, current.watches],
                        [{ vi: 'Làm', en: 'Does' }, current.does],
                        [{ vi: 'Báo cáo', en: 'Reports' }, current.reports],
                     ] as const
                  ).map(([label, value]) => (
                     <div key={label.en} className="grid grid-cols-[96px_1fr] gap-2">
                        <span className="text-muted-foreground">{say(label)}</span>
                        <span>{say(value)}</span>
                     </div>
                  ))}
                  {!!current.schedules.length && (
                     <div className="flex flex-col gap-1.5">
                        <span className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">{say({ vi: 'Đi kèm', en: 'Comes with' })}</span>
                        {current.schedules.map((schedule) => (
                           <div key={schedule.name} className="flex items-center gap-2 rounded-lg bg-foreground/4 px-2.5 py-1.5">
                              <span className="flex-1">
                                 {schedule.name} · <span className="text-muted-foreground">{say(schedule.when)}</span>
                              </span>
                              <span className="rounded-full bg-foreground/8 px-2 text-[11.5px]">{say({ vi: 'Tắt', en: 'Off' })}</span>
                           </div>
                        ))}
                        <span className="text-[12px] text-muted-foreground">
                           {say({ vi: 'Lịch chạy bắt đầu ở trạng thái tắt; bot bật chúng sau khi bạn chọn repo trong chat đầu tiên.', en: 'Schedules start turned off; the bot turns them on once you pick the repo in its first chat.' })}
                        </span>
                     </div>
                  )}
                  <div className="mt-auto flex justify-end gap-2">
                     <button
                        type="button"
                        onClick={() => {
                           void navigator.clipboard.writeText(linkOf({ template: current.id, name: say(current.name) }));
                           setCopied(true);
                           setTimeout(() => setCopied(false), 1500);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 hover:bg-foreground/6"
                     >
                        <Link2 className="size-4" />
                        {copied ? say({ vi: 'Đã chép', en: 'Copied' }) : say({ vi: 'Chép link', en: 'Copy link' })}
                     </button>
                     <button
                        type="button"
                        onClick={() => openNewBot({ step: 'form', preset: presetOf(current) })}
                        className="inline-flex h-9 items-center rounded-lg bg-foreground px-4 font-medium text-background"
                     >
                        {say({ vi: 'Dùng template…', en: 'Use template…' })}
                     </button>
                  </div>
               </div>
            )}
         </div>
      </Dialog>
   );
}

// "From a link": a template link someone shared. VI: "From a link": link template ai đó chia sẻ.
function FromLink() {
   const say = useSay();
   const [link, setLink] = useState('');
   const preset = presetOfLink(link);
   return (
      <Dialog open onClose={closeNewBot}>
         <h2 className="m-0 text-[15px] font-semibold">{say({ vi: 'Tạo bot từ một link', en: 'New bot from a link' })}</h2>
         <input
            autoFocus
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="flowie://bot-template?d=…"
            aria-label="Link"
            className="h-10 rounded-lg border border-border bg-transparent px-3 text-[13px] outline-none"
         />
         {link.trim() && !preset && (
            <p className="m-0 text-[12.5px] text-destructive">{say({ vi: 'Đây không phải link template bot của Flowie.', en: 'This is not a Flowie bot template link.' })}</p>
         )}
         <div className="flex justify-end gap-2">
            <button type="button" onClick={closeNewBot} className="h-9 rounded-lg px-3 text-[13px] hover:bg-foreground/6">
               {say({ vi: 'Huỷ', en: 'Cancel' })}
            </button>
            <button
               type="button"
               disabled={!preset}
               onClick={() => {
                  if (!preset) return;
                  // A link naming a template brings that template's own identity and picture.
                  // VI: Link nêu tên template thì mang theo identity và ảnh của chính template đó.
                  if (preset.template) {
                     void api.bots.templates().then((all) => {
                        const one = all.find(({ id }) => id === preset.template);
                        openNewBot({
                           step: 'form',
                           preset: one
                              ? { ...preset, identity: preset.identity ?? one.identity, picture: preset.picture ?? { mascot: one.mascot, color: one.color } }
                              : { ...preset, template: undefined },
                        });
                     }, showProblem);
                  } else openNewBot({ step: 'form', preset });
               }}
               className="h-9 rounded-lg bg-foreground px-4 text-[13px] font-medium text-background disabled:opacity-50"
            >
               {say({ vi: 'Tiếp', en: 'Continue' })}
            </button>
         </div>
      </Dialog>
   );
}

// "Import from another app": a bot OpenClaw or Hermes keeps here, or a folder the person picks.
// VI: "Import from another app": bot mà OpenClaw hay Hermes giữ trên máy này, hoặc thư mục người dùng chọn.
function ImportBot() {
   const say = useSay();
   const [found, setFound] = useState<{ app: string; name: string; path: string }[]>();
   const [chosen, setChosen] = useState<{ app: string; name: string; path: string }>();
   useEffect(() => {
      void api.bots.importable().then((all) => {
         setFound(all);
         setChosen(all[0]);
      }, showProblem);
   }, []);
   const pick = () =>
      void api.bots.pickFolder().then((path) => {
         if (!path) return;
         const one = { app: say({ vi: 'thư mục', en: 'a folder' }), name: path.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Bot', path };
         setFound((before) => [...(before ?? []), one]);
         setChosen(one);
      }, showProblem);
   return (
      <Dialog open onClose={closeNewBot}>
         <div data-import>
            <h2 className="m-0 text-[15px] font-semibold">{say({ vi: 'Nhập từ app khác', en: 'Import from another app' })}</h2>
            <p className="m-0 mt-1 text-[13px] text-muted-foreground">
               {say({ vi: 'Bot mới đọc bot cũ và tự thiết lập.', en: 'Your new bot reads the old one and sets itself up.' })}
            </p>
         </div>
         <div className="flex flex-col gap-1">
            {found?.map((one) => (
               <button
                  key={one.path}
                  type="button"
                  data-importable={one.path}
                  onClick={() => setChosen(one)}
                  className={cn('flex items-center gap-3 rounded-lg border border-border p-2.5 text-left text-[13px]', chosen?.path === one.path && 'border-foreground/40 bg-foreground/4')}
               >
                  <FolderOpen className="size-4 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col">
                     <span className="font-medium">
                        {one.name} <span className="font-normal text-muted-foreground">· {one.app}</span>
                     </span>
                     <span className="truncate text-[12px] text-muted-foreground">{one.path}</span>
                  </span>
               </button>
            ))}
            {found && !found.length && (
               <p className="m-0 text-[12.5px] text-muted-foreground">
                  {say({ vi: 'Không thấy bot nào trong OpenClaw (~/.openclaw) hay Hermes (~/.hermes).', en: 'No bots found in OpenClaw (~/.openclaw) or Hermes (~/.hermes).' })}
               </p>
            )}
            <button type="button" onClick={pick} className="self-start text-[13px] text-muted-foreground underline-offset-2 hover:underline">
               {say({ vi: 'Chọn một thư mục…', en: 'Choose a folder…' })}
            </button>
         </div>
         <div className="flex justify-end gap-2">
            <button type="button" onClick={closeNewBot} className="h-9 rounded-lg px-3 text-[13px] hover:bg-foreground/6">
               {say({ vi: 'Huỷ', en: 'Cancel' })}
            </button>
            <button
               type="button"
               disabled={!chosen}
               onClick={() =>
                  chosen &&
                  openNewBot({
                     step: 'form',
                     preset: {
                        name: chosen.name,
                        identity: say({ vi: `Mang sang từ ${chosen.app}.`, en: `Brought over from ${chosen.app}.` }),
                        importFrom: { app: chosen.app, path: chosen.path },
                     },
                  })
               }
               className="h-9 rounded-lg bg-foreground px-4 text-[13px] font-medium text-background disabled:opacity-50"
            >
               {say({ vi: 'Tiếp', en: 'Continue' })}
            </button>
         </div>
      </Dialog>
   );
}
