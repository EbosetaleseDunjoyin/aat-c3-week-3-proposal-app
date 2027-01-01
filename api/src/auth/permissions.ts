/** 'removed' is for people who have left: no access, but their name stays on what they did. */
export const ROLES = ['salesperson', 'approver', 'admin', 'removed'] as const;
export type Role = (typeof ROLES)[number];
export type Permission = 'proposal.write' | 'proposal.review' | 'user.manage' | 'report.view';

export const PERMISSIONS: Record<Role, readonly Permission[]> = {
  salesperson: ['proposal.write'],
  approver: ['proposal.review'],
  admin: ['proposal.write', 'proposal.review', 'user.manage', 'report.view'],
  removed: [],
};

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: Role;
}
