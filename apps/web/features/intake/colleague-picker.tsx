'use client';

import { useEffect, useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import {
   Typeahead,
   TypeaheadItem,
   type SearchableItem,
   type SearchSource,
} from '@astryxdesign/core/Typeahead';
import { useMessages } from '@/features/shared/use-messages';
import { findPeople } from './intake-api';
import { messages } from './messages.vi';

export interface ColleagueItem extends SearchableItem {
   email: string;
}

/** Chooses one person of the company directory; typed text alone never counts. VI: Chọn một người trong danh bạ công ty; chữ tự gõ không được tính. */
export function ColleaguePicker({
   portalId,
   value,
   onChange,
}: {
   portalId: string;
   value: ColleagueItem | null;
   onChange: (person: ColleagueItem | null) => void;
}) {
   const tx = useMessages(messages);
   const [error, setError] = useState<string>();
   const source = useMemo(() => {
      let controller: AbortController | undefined;
      return {
         search: async (words: string): Promise<ColleagueItem[]> => {
            controller?.abort();
            const pending = new AbortController();
            controller = pending;
            if (words.trim().length < 2) return [];
            try {
               const people = await findPeople(
                  portalId,
                  words.trim().slice(0, 100),
                  pending.signal
               );
               if (pending.signal.aborted) return [];
               setError(undefined);
               return people.map(({ id, name, email }) => ({ id, label: name, email }));
            } catch (caught) {
               if (!pending.signal.aborted) setError((caught as Error).message);
               return [];
            }
         },
         bootstrap: () => [],
         cancel: () => controller?.abort(),
      } satisfies SearchSource<ColleagueItem>;
   }, [portalId]);
   useEffect(() => () => source.cancel(), [source]);
   return (
      <>
         <Typeahead
            label={tx('Who is it for?')}
            placeholder={tx('Name or email, from 2 characters')}
            description={
               value
                  ? value.email
                  : tx('They get the emails too, and can read, answer and withdraw this request.')
            }
            searchSource={source}
            value={value}
            onChange={onChange}
            onChangeQuery={() => onChange(null)}
            debounceMs={300}
            isRequired
            emptySearchResultsText={tx('Nobody found')}
            renderItem={(item: ColleagueItem) => (
               <TypeaheadItem item={item} description={item.email} />
            )}
         />
         {error && <Banner status="warning" title={tx(error as keyof typeof messages)} />}
      </>
   );
}
