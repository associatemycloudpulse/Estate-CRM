import { Link } from 'react-router-dom';
import './Breadcrumbs.css';

/**
 * Trail of links/buttons/text for the current page.
 * @param {{ items: Array<{ label: string, to?: string, onClick?: () => void }> }} props
 */
export function Breadcrumbs({ items = [], className = '' }) {
  if (!items.length) return null;

  return (
    <nav className={`crm-breadcrumbs ${className}`} aria-label="Breadcrumb">
      <ol className="crm-breadcrumbs__list">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          let content;

          if (isLast) {
            content = (
              <span aria-current="page" className="crm-breadcrumbs__current">
                {item.label}
              </span>
            );
          } else if (item.to) {
            content = (
              <Link to={item.to} className="crm-breadcrumbs__link">
                {item.label}
              </Link>
            );
          } else if (item.onClick) {
            content = (
              <button type="button" className="crm-breadcrumbs__link" onClick={item.onClick}>
                {item.label}
              </button>
            );
          } else {
            content = <span className="crm-breadcrumbs__text">{item.label}</span>;
          }

          return (
            <li key={`${item.label}-${index}`} className="crm-breadcrumbs__item">
              {content}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
