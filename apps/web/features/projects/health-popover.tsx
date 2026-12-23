'use client';

import { useDayFormatter } from '@/features/shared/account-time';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { health as healthOptions } from '@/lib/project-presentations';
import { CircleCheck, CircleX, AlertCircle, HelpCircle, Bell } from 'lucide-react';
import type { Project } from '@/types/projects';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';

interface HealthPopoverProps {
   project: Project;
   onHealthChange?: (healthId: string) => void;
}

export function HealthPopover({ project, onHealthChange }: HealthPopoverProps) {
   const formatDay = useDayFormatter();
   const getHealthIcon = (healthId: string) => {
      switch (healthId) {
         case 'on-track':
            return <CircleCheck className="size-4 text-green-500" />;
         case 'off-track':
            return <CircleX className="size-4 text-red-500" />;
         case 'at-risk':
            return <AlertCircle className="size-4 text-amber-500" />;
         case 'no-update':
         default:
            return <HelpCircle className="size-4 text-muted-foreground" />;
      }
   };

   const isMobile = useIsMobile();

   return (
      <Popover>
         <PopoverTrigger asChild>
            <Button
               className="flex items-center justify-center gap-1 h-7 px-2"
               size="sm"
               variant="ghost"
            >
               {getHealthIcon(project.health.id)}
               <span className="text-xs mt-[1px] ml-0.5 hidden xl:inline">
                  {project.health.name}
               </span>
            </Button>
         </PopoverTrigger>
         <PopoverContent
            side={isMobile ? 'bottom' : 'left'}
            className={cn('p-0 w-[480px]', isMobile ? 'w-full' : '')}
         >
            <div className="flex items-center justify-between border-b p-3">
               <div className="flex items-center gap-2">
                  {project.icon && (
                     <project.icon className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <h4 className="font-medium text-sm">{project.name}</h4>
               </div>
               <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                     Subscribe
                  </Button>
                  <Button
                     variant="outline"
                     size="sm"
                     className="h-7 px-2 text-xs flex items-center gap-1"
                  >
                     <Bell className="size-3" />
                     New update
                  </Button>
               </div>
            </div>
            <div className="p-3 space-y-3">
               <div className="flex items-center justify-start gap-3">
                  <div className="flex items-center gap-2">
                     {getHealthIcon(project.health.id)}
                     <span className="text-sm">{project.health.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                     <Avatar className="size-5">
                        <AvatarImage src={project.lead.avatarUrl} alt={project.lead.name} />
                        <AvatarFallback>{project.lead.name.charAt(0)}</AvatarFallback>
                     </Avatar>
                     <span className="text-xs text-muted-foreground">{project.lead.name}</span>
                     <span className="text-xs text-muted-foreground">·</span>
                     <span className="text-xs text-muted-foreground">
                        {formatDay(project.startDate)}
                     </span>
                  </div>
               </div>

               <div>
                  <p className="text-sm text-muted-foreground">{project.health.description}</p>
               </div>
               {onHealthChange && (
                  <div className="grid grid-cols-2 gap-1 pt-1">
                     {healthOptions.map((health) => (
                        <Button
                           key={health.id}
                           type="button"
                           size="sm"
                           variant={health.id === project.health.id ? 'secondary' : 'ghost'}
                           className="justify-start text-xs"
                           onClick={() => onHealthChange(health.id)}
                        >
                           <span
                              className="mr-1.5 size-2 rounded-full"
                              style={{ backgroundColor: health.color }}
                           />
                           {health.name}
                        </Button>
                     ))}
                  </div>
               )}
            </div>
         </PopoverContent>
      </Popover>
   );
}
