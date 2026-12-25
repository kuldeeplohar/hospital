export interface RoleRecord {
  id: string;
  key: string;
  name: string;
  permissions: string[];
  isSystem: boolean;
  version: number;
}

export interface StaffRecord {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  branchId: string;
  departmentId: string | null;
  active: boolean;
  version: number;
  roles: Pick<RoleRecord, "id" | "key" | "name">[];
}

export interface StaffWithPermissions extends StaffRecord {
  permissions: string[];
}

/** Roles whose holders must use two-step verification. */
export const TWO_FACTOR_ROLE_KEYS = ["owner", "admin"] as const;
