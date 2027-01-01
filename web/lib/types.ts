export const SECTIONS = {
  introduction: 'Introduction',
  project_scope: 'Project scope',
  recommended_approach: 'Recommended approach',
  deliverables: 'Deliverables',
  timeline: 'Timeline',
  pricing: 'Pricing',
  next_steps: 'Next steps',
} as const;
export type SectionKey = keyof typeof SECTIONS;
export const SECTION_KEYS = Object.keys(SECTIONS) as SectionKey[];
export type Content = Record<SectionKey, string>;

export type Status = 'draft' | 'pending_approval' | 'changes_requested' | 'approved' | 'sending' | 'sent';
/** Where a proposal is listed. An archived one keeps its status, so it can go back to it. */
export type Stage = Status | 'client_changes' | 'accepted' | 'rejected' | 'archived';
export const STATUS: Record<Stage, string> = {
  draft: 'Draft',
  pending_approval: 'Waiting for approval',
  changes_requested: 'Changes requested',
  approved: 'Approved, not sent',
  sending: 'Sending',
  sent: 'Sent, no answer yet',
  client_changes: 'Client wants changes',
  accepted: 'Approved by the client',
  rejected: 'Rejected by the client',
  archived: 'Archived',
};

/** What the client said counts for more than how far delivery got. While the next version is being made, it is a draft like any other. */
export function stageOf(p: Pick<ProposalRow, 'status' | 'accepted_at' | 'client_asked_at' | 'client_rejected'>): Stage {
  if (p.accepted_at) return 'accepted';
  if (!p.client_asked_at || !['approved', 'sending', 'sent'].includes(p.status)) return p.status;
  return p.client_rejected ? 'rejected' : 'client_changes';
}

export type Role = 'salesperson' | 'approver' | 'admin' | 'removed';
export interface User {
  id: string;
  full_name: string;
  email: string;
  role: Role;
}
export interface Me extends User {
  permissions: string[];
}

export interface Intake {
  client_name: string;
  client_email: string;
  company_name: string;
  date_of_call: string | null;
  salesperson_name: string;
  client_needs_summary: string;
  project_scope: string;
  goals_and_objectives: string;
  recommended_services: string;
  proposed_timeline: string;
  estimated_pricing: string;
}

export interface ProposalRow {
  id: string;
  owner_id: string;
  owner_name: string;
  client_name: string;
  company_name: string;
  salesperson_name: string;
  date_of_call: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  accepted_at: string | null;
  client_asked_at: string | null;
  client_rejected: boolean;
  has_error: boolean;
}

/** What the client's private page gets. */
export type ClientView = Pick<Proposal, 'client_name' | 'company_name' | 'salesperson_name' | 'date_of_call' | 'accepted_at' | 'accepted_by' | 'client_asked_at' | 'client_request' | 'client_rejected'> & {
  /** Null while the next version is being made. */
  content: Content | null;
  /** Which version this is. An answer says which one it is about. */
  edition: string;
  can_answer: boolean;
};

export interface Proposal extends Intake {
  id: string;
  owner_id: string;
  owner_name: string;
  status: Status;
  version: number;
  content: Content | null;
  materials_used: { name: string; how: string }[];
  /** Other proposals for this client. The id is null when you may not open it. */
  same_client: { id: string | null; owner_name: string; company_name: string; status: Status; archived_at: string | null; accepted_at: string | null; client_asked_at: string | null; client_rejected: boolean; updated_at: string }[];
  materials: { id: string; name: string; kind: 'text' | 'pdf'; size_bytes: number }[];
  review_comment: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  sent_at: string | null;
  archived_at: string | null;
  link_closed_at: string | null;
  share_token: string;
  /** Null until it is first submitted, and on links from before there were passwords. */
  share_password: string | null;
  /** The client's own approval, on their page. */
  accepted_at: string | null;
  accepted_by: string | null;
  /** Or that they asked for a change or said no, until the next version is approved. */
  client_asked_at: string | null;
  client_asked_by: string | null;
  /** What should change, or why not. Empty when they gave no reason. */
  client_request: string | null;
  client_rejected: boolean;
  last_error: { step: string; message: string; maybe_sent: boolean } | null;
  events: {
    id: number;
    action: string;
    step: string | null;
    outcome: 'ok' | 'failed' | 'refused';
    detail: string;
    created_at: string;
    actor_name: string | null;
  }[];
  /** attached: the name of the PDF. */
  email: { to: string; replyTo: string; subject: string; text: string; attached: string };
  checks: {
    /** at: the section or call detail to fix. Null when there is no proposal text yet. */
    blockers: { at: SectionKey | keyof Intake | null; message: string }[];
    open_gaps: { section: SectionKey; question: string }[];
    unmatched_figures: { section: SectionKey; figure: string }[];
    unsourced_timeline: boolean;
    unchecked_files: string[];
  };
}

export interface StaffNotice {
  id: string;
  kind: 'submit' | 'request_changes' | 'sent' | 'accept' | 'ask_change' | 'reject' | 'send failed' | 'problem' | 'report';
  proposal_id: string | null;
  company_name: string | null;
  actor_name: string | null;
  detail: string;
  created_at: string;
  /** Came in after this person last looked. */
  fresh: boolean;
}

/** Something that went wrong, or that a colleague reported. */
export interface ProblemRow {
  id: string;
  /** What the person saw with the error. Null for a report about something that gave none. */
  reference: string | null;
  step: string;
  message: string;
  route: string;
  note: string | null;
  noted_at: string | null;
  solved_at: string | null;
  solved_by: string | null;
  created_at: string;
  user_name: string | null;
  proposal_id: string | null;
  company_name: string | null;
}

interface Tally {
  created: number;
  approved: number;
  accepted: number;
  changes: number;
  rejected: number;
  waiting: number;
}
export interface ProposalReport extends Tally {
  days_to_answer: number | null;
  people: (Tally & { name: string })[];
  rejections: { proposal_id: string; company_name: string; detail: string; created_at: string }[];
}
interface Used {
  name: string;
  uses: number;
  cost: number;
}
export interface ClaudeReport {
  uses: number;
  cost: number;
  /** Uses of a model whose price the API does not know. */
  unpriced: number;
  input_tokens: number;
  output_tokens: number;
  people: Used[];
  kinds: Used[];
}
