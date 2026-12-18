import { Link } from 'react-router-dom';
import { latestReport } from '../lib/report';
import { useSettings } from '../lib/settings';
import { useAllData } from '../lib/useData';
import { startOfWeek } from '../lib/analytics';
import { Icon } from './Icon';

/** Shown when a report is ready until you open it. */
export function ReportBanner() {
  const data = useAllData();
  const { reportSeen } = useSettings();
  if (!data) return null;
  const r = latestReport(data);
  if (!r || r.weekStart <= (reportSeen ?? 0) || r.weekStart < startOfWeek(Date.now()) - 7 * 86400000) return null;
  const good = r.gains.length + r.prs.length;
  return (
    <Link to={`/report?w=${r.weekStart}`} className="card report-banner">
      <span className="report-icon">
        <Icon name="chart" size={22} />
      </span>
      <span className="report-banner-text">
        <strong>Your weekly report is ready</strong>
        <span className="muted small">
          {good ? `${good} improvement${good > 1 ? 's' : ''}` : 'Last week summary'}
          {r.lacking.length ? ` · ${r.lacking.map((m) => m.muscle).join(', ')} fell short` : ' · every muscle hit'}
        </span>
      </span>
      <span className="report-chev" aria-hidden>›</span>
    </Link>
  );
}
