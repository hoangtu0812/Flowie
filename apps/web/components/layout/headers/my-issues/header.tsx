'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/navigation/messages.vi';

import {
   MY_ISSUES_TAB_ITEMS,
   scopeMyIssues,
   useCurrentUserId,
   useMyIssuesTab,
} from '@/features/my-issues/use-my-issues';
import { IssueListActions } from '@/features/issues/issue-list-actions';
import { IssueFilterTrigger } from '@/features/issues/issue-filter-trigger';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { useActiveTabInView } from '@/hooks/use-active-tab-in-view';
import { cn } from '@/lib/utils';
import { useIssuesStore } from '@/store/issues-store';
import { useRightPanelStore } from '@/store/right-panel-store';
import { useSearchStore } from '@/store/search-store';
import { BarChart3, PanelRight, SearchIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { DisplayOptions } from '../display-options';
import Notifications from '../issues/notifications';

function HeaderNav() {
   const tx = useMessages(messages);

   const { isSearchOpen, toggleSearch, closeSearch, setSearchQuery, searchQuery } =
      useSearchStore();
   const searchInputRef = useRef<HTMLInputElement>(null);
   const searchContainerRef = useRef<HTMLDivElement>(null);

   useEffect(() => {
      if (isSearchOpen && searchInputRef.current) {
         searchInputRef.current.focus();
      }
   }, [isSearchOpen]);

   useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
         if (
            searchContainerRef.current &&
            !searchContainerRef.current.contains(event.target as Node) &&
            isSearchOpen &&
            searchQuery.trim() === ''
         ) {
            closeSearch();
         }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
   }, [isSearchOpen, closeSearch, searchQuery]);

   return (
      <div className="w-full flex justify-between items-center border-b py-1.5 px-6 h-10">
         <div className="flex items-center gap-2">
            <SidebarTrigger />
            <span className="text-sm font-medium">{tx('My issues')}</span>
         </div>
         <div className="flex items-center gap-2">
            {isSearchOpen ? (
               <div ref={searchContainerRef} className="relative flex items-center w-64">
                  <SearchIcon className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                  <Input
                     type="search"
                     ref={searchInputRef}
                     value={searchQuery}
                     onChange={(event) => setSearchQuery(event.target.value)}
                     placeholder={tx('Search issues...')}
                     className="pl-8 h-7 text-sm"
                     onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                           if (searchQuery.trim() === '') closeSearch();
                           else setSearchQuery('');
                        }
                     }}
                  />
               </div>
            ) : (
               <>
                  <Button
                     variant="ghost"
                     size="icon"
                     onClick={toggleSearch}
                     className="h-8 w-8"
                     aria-label={tx('Search')}
                  >
                     <SearchIcon className="h-4 w-4" />
                  </Button>
                  <Notifications />
               </>
            )}
         </div>
      </div>
   );
}

function HeaderOptions() {
   const tx = useMessages(messages);

   const [tab, setTab] = useMyIssuesTab();
   const tabsRef = useActiveTabInView(tab);
   const { issues } = useIssuesStore();
   const currentUserId = useCurrentUserId();
   const { openPanel, togglePanel } = useRightPanelStore();

   const count = scopeMyIssues(issues, tab, currentUserId).length;

   return (
      <div className="w-full flex justify-between items-center gap-2 border-b py-1.5 px-6 max-sm:px-4 h-10">
         <div className="flex min-w-0 items-center gap-3">
            <div ref={tabsRef} className="flex min-w-0 items-center gap-1 overflow-x-auto">
               {MY_ISSUES_TAB_ITEMS.map((item) => (
                  <button
                     key={item.value}
                     type="button"
                     aria-current={tab === item.value ? 'page' : undefined}
                     onClick={() => void setTab(item.value === 'assigned' ? null : item.value)}
                     className={cn(
                        'shrink-0 px-2.5 h-7 inline-flex items-center rounded-full border text-xs font-medium transition-colors',
                        tab === item.value
                           ? 'bg-accent text-foreground border-border'
                           : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/50'
                     )}
                  >
                     {tx(item.label)}
                  </button>
               ))}
            </div>
            <span className="text-sm text-muted-foreground hidden shrink-0 sm:inline">
               {count} {count === 1 ? tx('issue') : tx('issues')}
            </span>
         </div>
         <div className="flex shrink-0 items-center gap-1">
            <IssueFilterTrigger />
            <Button
               size="xs"
               variant={openPanel === 'insights' ? 'secondary' : 'ghost'}
               onClick={() => togglePanel('insights')}
               aria-label={tx('Toggle insights panel')}
            >
               <BarChart3 className="size-4" />
            </Button>
            <Button
               size="xs"
               variant={openPanel === 'breakdown' ? 'secondary' : 'ghost'}
               onClick={() => togglePanel('breakdown')}
               aria-label={tx('Toggle breakdown panel')}
            >
               <PanelRight className="size-4" />
            </Button>
            <DisplayOptions />
            <IssueListActions />
         </div>
      </div>
   );
}

export default function Header() {
   return (
      <>
         <HeaderNav />
         <HeaderOptions />
      </>
   );
}
