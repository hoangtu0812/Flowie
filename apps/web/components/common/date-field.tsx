'use client';

import { useId, type ComponentProps } from 'react';
import { Field, type FieldProps } from '@astryxdesign/core/Field';
import { DateInput } from './date-input';

/**
 * `DateInput` with the label and description of an Astryx field, to sit beside `TextInput` and
 * `Selector` in a form built from them.
 * VI: `DateInput` có nhãn và mô tả của field Astryx, để đứng cạnh `TextInput` và `Selector` trong
 * VI: form dựng từ chúng.
 */
export function DateField({
   label,
   description,
   width,
   ...input
}: Pick<FieldProps, 'label' | 'description' | 'width'> & ComponentProps<typeof DateInput>) {
   const id = useId();
   return (
      <Field
         label={label}
         description={description}
         width={width}
         inputID={id}
         descriptionID={`${id}-description`}
         isDisabled={input.disabled}
      >
         <DateInput
            {...input}
            id={id}
            aria-describedby={description ? `${id}-description` : undefined}
            compact
         />
      </Field>
   );
}
