import { dateTime } from '@/lib/format';
import type { Proposal } from '@/lib/types';

const SAID: Record<string, string> = {
  create: 'Created',
  edit: 'Edited',
  attach: 'Attached',
  detach: 'Removed attachment',
  generate: 'Proposal written',
  regenerate: 'Section rewritten',
  submit: 'Submitted for approval',
  request_changes: 'Changes requested',
  approve: 'Approved',
  reopen: 'Reopened',
  sent: 'Marked as sent',
  resolve_delivery: 'Delivery settled',
  'send started': 'Delivery started',
  'send pdf': 'PDF created',
  'send storage': 'PDF stored',
  'send email': 'Email sent',
};
const FAILED: Record<string, string> = {
  generate: 'Writing the proposal failed',
  regenerate: 'Rewriting a section failed',
  send: 'Send refused',
  'send pdf': 'Creating the PDF failed',
  'send storage': 'Storing the PDF failed',
  'send email': 'Sending the email failed',
  'send record': 'Recording the result failed',
};

export function Activity({ events }: { events: Proposal['events'] }) {
  return (
    <section aria-labelledby="activity-title">
      <h2 id="activity-title">Activity</h2>
      <ol className="activity">
        {events.map((e) => {
          const key = e.step ? `${e.action} ${e.step}` : e.action;
          const words = e.outcome === 'ok' ? SAID[key] : (FAILED[key] ?? FAILED[e.action]);
          return (
            <li key={e.id} className={e.outcome}>
              <strong>{words ?? key}</strong>
              {e.detail && <span className="detail">{e.detail}</span>}
              <span className="muted">{e.actor_name}, {dateTime(e.created_at)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
