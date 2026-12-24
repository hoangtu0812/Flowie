'use client';

import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { AttachmentImage } from '@/components/common/attachment-image';
import { useMessages } from '@/features/shared/use-messages';
import { attachmentPreviewUrl, isEmbeddableImage } from '@/lib/attachments';
import type { IntakeFile } from './intake-api';
import { messages } from './messages.vi';
import type { PublicText } from './triage-draft';

/**
 * What every participant of the portal reads about one item. Pictures start unchosen: the sender
 * gave them to the team, not to everyone.
 * VI: Những gì mọi người tham gia cổng đọc được về một việc. Ảnh mặc định chưa chọn: người gửi đưa ảnh
 * VI: cho team, không phải cho mọi người.
 */
export function PublicTextFields({
   value,
   onChange,
   files,
   isDisabled,
}: {
   value: PublicText;
   onChange: (value: PublicText) => void;
   files: IntakeFile[];
   isDisabled?: boolean;
}) {
   const tx = useMessages(messages);
   const pictures = files.filter((file) => isEmbeddableImage(file.mimeType));
   return (
      <VStack gap={3} className="min-w-0">
         <TextInput
            label={tx('Public title')}
            value={value.title}
            onChange={(title) => onChange({ ...value, title: title.slice(0, 200) })}
            isDisabled={isDisabled}
            isRequired
            width="100%"
         />
         <TextArea
            label={tx('Public description')}
            description={tx('Do not write names or internal information here.')}
            value={value.body}
            onChange={(body) => onChange({ ...value, body })}
            maxLength={10_000}
            isDisabled={isDisabled}
            width="100%"
         />
         {pictures.length > 0 && (
            <VStack gap={2}>
               <Text type="label">{tx('Pictures other departments may see')}</Text>
               <HStack gap={3} wrap="wrap" data-image-gallery>
                  {pictures.map((file) => (
                     <VStack key={file.id} gap={1} className="w-36 min-w-0">
                        <AttachmentImage
                           src={attachmentPreviewUrl(file.id)}
                           alt={file.filename}
                           className="h-24 w-36 object-cover"
                        />
                        <CheckboxInput
                           size="sm"
                           label={file.filename}
                           value={value.attachmentIds.includes(file.id)}
                           isDisabled={isDisabled}
                           onChange={(chosen) =>
                              onChange({
                                 ...value,
                                 attachmentIds: chosen
                                    ? [...value.attachmentIds, file.id]
                                    : value.attachmentIds.filter((id) => id !== file.id),
                              })
                           }
                        />
                     </VStack>
                  ))}
               </HStack>
            </VStack>
         )}
      </VStack>
   );
}
