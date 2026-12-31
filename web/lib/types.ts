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
export type Stage = Status | 'archived';
export const STATUS: Record<Stage, string> = {
  draft: 'Draft',
  pending_approval: 'Waiting for approval',
  changes_requested: 'Changes requested',
  approved: 'Approved, not sent',
  sending: 'Sending',
  sent: 'Sent',
  archived: 'Archived',
};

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
  has_error: boolean;
}

export interface Proposal extends Intake {
  id: string;
  owner_id: string;
  owner_name: string;
  status: Status;
  version: number;
  content: Content | null;
  materials_used: { name: string; how: string }[];
  /** Other proposals for this client. The id is null when you may not open it. */
  same_client: { id: string | null; owner_name: string; company_name: string; status: Status; archived_at: string | null; updated_at: string }[];
  materials: { id: string; name: string; kind: 'text' | 'pdf'; size_bytes: number }[];
  review_comment: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  sent_at: string | null;
  archived_at: string | null;
  link_closed_at: string | null;
  share_token: string;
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
  email: { to: string; replyTo: string; subject: string; text: string };
  checks: {
    /** at: the section or call detail to fix. Null when there is no proposal text yet. */
    blockers: { at: SectionKey | keyof Intake | null; message: string }[];
    open_gaps: { section: SectionKey; question: string }[];
    unmatched_figures: { section: SectionKey; figure: string }[];
    unsourced_timeline: boolean;
    unchecked_files: string[];
  };
}
