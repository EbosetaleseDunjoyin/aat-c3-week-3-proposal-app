import { dateTime } from '@/lib/format';
import type { Proposal } from '@/lib/types';
import { Panel } from './panel';

const SAID: Record<string, string> = {
  create: 'Created',
  edit: 'Edited',
  attach: 'Attached',
  detach: 'Removed attachment',
  generate: 'Proposal written',
  regenerate: 'Section rewritten',
  submit: 'Submitted for approval',
  alert: 'Approvers told by email',
  request_changes: 'Changes requested',
  approve: 'Approved',
  accept: 'Approved by the client',
  ask_change: 'Change requested by the client',
  reject: 'Rejected by the client',
  alert_owner: 'Salesperson told by email',
  reopen: 'Reopened',
  archive: 'Archived',
  restore: 'Restored',
  close_link: 'Client link closed',
  open_link: 'Client link opened again',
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
  alert: 'Telling the approvers by email failed',
  alert_owner: 'Telling the salesperson by email failed',
  send: 'Send refused',
  'send pdf': 'Creating the PDF failed',
  'send storage': 'Storing the PDF failed',
  'send email': 'Sending the email failed',
  'send record': 'Recording the result failed',
};

export function Activity({ events }: { events: Proposal['events'] }) {
  return (
    <Panel id="activity" title="Activity" className="max-lg:order-1">
      <ol className="grid">
        {events.map((e) => {
          const key = e.step ? `${e.action} ${e.step}` : e.action;
          const words = e.outcome === 'ok' ? SAID[key] : (FAILED[key] ?? FAILED[e.action]);
          return (
            <li key={e.id} data-ok={e.outcome === 'ok'} className="group relative grid border-l-2 pb-4 pl-4 last:border-transparent last:pb-0">
              <span aria-hidden className="absolute top-1 -left-[0.4375rem] size-3 rounded-full border-2 border-card bg-destructive group-data-[ok=true]:bg-primary" />
              <strong className="font-medium text-destructive group-data-[ok=true]:text-foreground">{words ?? key}</strong>
              {e.detail && <span>{e.detail}</span>}
              <span className="text-muted-foreground">{e.actor_name ?? 'The client’s page'}, {dateTime(e.created_at)}</span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
