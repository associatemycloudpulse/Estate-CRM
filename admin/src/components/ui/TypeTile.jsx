import {
  ArrowLeftRight,
  CashStack,
  Envelope,
  FileEarmark,
  GeoAlt,
  HouseDoor,
  ListUl,
  PencilSquare,
  PersonFill,
  PersonPlus,
  PlusCircle,
  Telephone,
  Whatsapp,
} from 'react-bootstrap-icons';
import './TypeTile.css';

/**
 * Colored icon tile used in list rows (follow-ups, visits, activity).
 * Same look project-wide so type/channel is scannable at a glance.
 */
const TILES = {
  call: { Icon: Telephone, tone: 'call' },
  whatsapp: { Icon: Whatsapp, tone: 'whatsapp' },
  email: { Icon: Envelope, tone: 'email' },
  meeting: { Icon: PersonFill, tone: 'meeting' },
  site_visit: { Icon: GeoAlt, tone: 'site_visit' },
  task: { Icon: ListUl, tone: 'task' },
  note: { Icon: PencilSquare, tone: 'task' },
  assigned: { Icon: PersonPlus, tone: 'meeting' },
  booking: { Icon: HouseDoor, tone: 'meeting' },
  payment: { Icon: CashStack, tone: 'email' },
  message: { Icon: Whatsapp, tone: 'whatsapp' },
  attachment: { Icon: FileEarmark, tone: 'task' },
  created: { Icon: PlusCircle, tone: 'call' },
  stage_changed: { Icon: ArrowLeftRight, tone: 'task' },
  follow_up: { Icon: Telephone, tone: 'call' },
};

export function TypeTile({ type = 'task', size = 'md', className = '', title }) {
  const { Icon, tone } = TILES[type] ?? TILES.task;
  return (
    <span
      className={`crm-type-tile crm-type-tile--${tone} crm-type-tile--${size}${className ? ` ${className}` : ''}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      title={title}
    >
      <Icon />
    </span>
  );
}
