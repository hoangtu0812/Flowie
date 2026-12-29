// The pictures of the team's bots (DTD-2329): one sheet, a row for each bot and a column for each thing it can be doing.
// VI: Hình các bot của đội (DTD-2329): một tờ hình, mỗi hàng một bot và mỗi cột một việc nó có thể đang làm.
import { pictureAt, type Member, type Pose } from './team-room';
import { cn } from './ui';

// The picture is a third larger than its box and stands on the app's own background. VI: Hình lớn hơn khung một phần ba và đứng thẳng trên nền của app.
export const Bot = ({ steps, id, pose = 'wait', className = 'size-9', whole }: { steps: Member[]; id: string; pose?: Pose; className?: string; whole?: boolean }) => (
   <span aria-hidden data-bot-picture={pose} className={cn('block shrink-0', className)}>
      <i className={cn('team-bot', whole && 'whole')} style={{ backgroundPosition: pictureAt(steps, id, pose) }} />
   </span>
);
export const Dots = () => <span aria-hidden className="team-dots"><i /><i /><i /></span>;
