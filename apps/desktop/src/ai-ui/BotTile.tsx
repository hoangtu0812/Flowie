import type { BotPicture } from '../ai/bot-types';
import { tileOf } from './bot-store';
import { MOOD_WORDS, type BotMood } from './bot-mood';
import { BotPictureView } from './mascots';
import { useSay } from './store';
import { cn } from './ui';

// A bot's picture, or the first letter of its name on a color when it has none (older bots). `mood` and
// `motion` are the picture's state, as bot-mood.ts reads it from the chat.
// VI: Ảnh của bot, hoặc chữ cái đầu của tên trên nền màu khi bot chưa có ảnh (bot cũ). `mood` và `motion` là trạng thái
// VI: của ảnh, do bot-mood.ts đọc từ chat.
export function BotTile({
   name,
   size = 'size-5',
   picture,
   url,
   mood = 'idle',
   motion,
}: {
   name: string;
   size?: string;
   picture?: BotPicture;
   url?: string;
   mood?: BotMood;
   motion?: 'live' | 'once';
}) {
   const say = useSay();
   if (picture || url)
      return (
         <BotPictureView
            picture={picture}
            url={url}
            label={name}
            className={size}
            mood={mood}
            motion={motion}
            moodLabel={mood === 'idle' ? undefined : say(MOOD_WORDS[mood])}
         />
      );
   return (
      <span
         className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-md bg-gradient-to-br text-[11px] font-bold text-white',
            size,
            tileOf(name)
         )}
      >
         {name.slice(0, 1).toUpperCase()}
      </span>
   );
}
