export const ROLES = ['salesperson', 'approver', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type Permission = 'proposal.write' | 'proposal.review' | 'user.manage';

export const PERMISSIONS: Record<Role, readonly Permission[]> = {
  salesperson: ['proposal.write'],
  approver: ['proposal.review'],
  admin: ['proposal.write', 'proposal.review', 'user.manage'],
};

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: Role;
}
