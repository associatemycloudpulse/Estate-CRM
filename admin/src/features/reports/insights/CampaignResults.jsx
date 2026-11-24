import { Link } from 'react-router-dom';
import { StackedWhen } from '@/components/ui';
import { campaignDetailPath } from '@/constants/routePaths';
import { CHANNEL_LABELS, percent } from '@/features/campaigns/campaignFormat';
import { formatMoney } from '@/lib/utils/money';

const dash = '—';
const money = (minor, currency) => (minor == null ? dash : formatMoney(minor, currency));

/**
 * What each campaign led to in the period: how many leads it messaged, what the provider reported, and the replies,
 * bookings and money received afterwards. Figures the viewer may not see (visits, bookings, payments) show a dash.
 */
export function CampaignResults({ title, data, currency, delay = 0.4 }) {
  const rows = data?.campaigns ?? [];
  const totals = data?.totals;
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <h2 className="ins-title">{title}</h2>
      <p className="ins-sub" style={{ marginBottom: '0.75rem' }}>Campaigns that started in this period. Revenue is money received on the bookings of the leads they messaged, minus refunds.</p>
      {rows.length === 0 ? (
        <p className="ins-empty">No campaign started in this period.</p>
      ) : (
        <div className="ins-table-wrap ins-scroll" tabIndex={0} role="region" aria-label={`${title} table`}>
          <table className="ins-table">
            <thead>
              <tr>
                <th scope="col">Campaign</th>
                <th scope="col">Started</th>
                <th scope="col" className="ins-end">Messaged</th>
                <th scope="col" className="ins-end">Delivered</th>
                <th scope="col" className="ins-end">Failed</th>
                <th scope="col" className="ins-end">Replied</th>
                <th scope="col" className="ins-end">Bookings</th>
                <th scope="col" className="ins-end">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <Link to={campaignDetailPath(r.id)} className="crm-link">
                      {r.name}
                    </Link>
                    <span className="ins-sub"> {CHANNEL_LABELS[r.channel]}</span>
                  </th>
                  <td><StackedWhen value={r.startedAt} /></td>
                  <td className="ins-end">{r.messaged}</td>
                  <td className="ins-end">
                    {r.delivered} <span className="ins-sub">({percent(r.delivered, r.messaged)}%)</span>
                  </td>
                  <td className="ins-end">{r.failed}</td>
                  <td className="ins-end">
                    {r.replied} <span className="ins-sub">({percent(r.replied, r.messaged)}%)</span>
                  </td>
                  <td className="ins-end">{r.bookingLeads ?? dash}</td>
                  <td className="ins-end">{money(r.revenueMinor, currency)}</td>
                </tr>
              ))}
            </tbody>
            {totals ? (
              <tfoot>
                <tr>
                  <th scope="row">All campaigns</th>
                  <td />
                  <td className="ins-end">{totals.messaged}</td>
                  <td className="ins-end">{totals.delivered}</td>
                  <td className="ins-end">{totals.failed}</td>
                  <td className="ins-end">{totals.replied}</td>
                  <td className="ins-end">{dash}</td>
                  <td className="ins-end">{money(totals.revenueMinor, currency)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      )}
    </section>
  );
}
