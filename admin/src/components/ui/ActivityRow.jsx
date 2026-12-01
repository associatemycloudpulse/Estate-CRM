import './ActivityCards.css';

/**
 * One fact on an activity or history card: name on the left, value on the right. `kind="next"` is the highlighted
 * next-step block; `kind="meta"` marks who and when. Place inside `<dl className="crm-activity__facts">`.
 */
export function ActivityRow({ label, kind, children }) {
  return (
    <div className={'crm-activity__row' + (kind ? ' crm-activity__row--' + kind : '')}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
