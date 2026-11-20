import './PageHeader.css';

/**
 * Title area at the top of every page.
 *
 * @param {{ eyebrow?: string, title: string, subtitle?: import('react').ReactNode, titleExtra?: import('react').ReactNode, actions?: import('react').ReactNode, footer?: import('react').ReactNode }} props
 * `titleExtra` sits beside the title (e.g. a StatusBadge), `actions` are the
 * page's buttons, `footer` goes under the header (e.g. tabs).
 */
export function PageHeader({ title, titleExtra, actions, footer, eyebrow, className = '' }) {
  return (
    <header className={`crm-page-header ${className}`}>
      <div className="crm-page-header__main">
        <div className="crm-page-header__lead">
          <div className="crm-page-header__titles">
            {eyebrow ? <span className="crm-page-header__eyebrow">{eyebrow}</span> : null}
            <div className="crm-page-header__title-row">
              <h1 className="crm-page-header__title">{title}</h1>
              {titleExtra}
            </div>
            {/* The line of text under the main heading is not shown; `subtitle` is accepted so pages need no change. */}
          </div>
        </div>
        {actions ? <div className="crm-page-header__actions">{actions}</div> : null}
      </div>
      {footer}
    </header>
  );
}
