import { NotFoundError } from "@/shared/errors";
export interface Actor {
  /** Staff id in the tenant DB, or a system actor such as "system:worker". */
  id: string;
  userId: string | null;
  name: string;
  branchId: string;
  permissions: ReadonlySet<string>;
  ip: string | null;
  requestId: string;
  /** True when a platform support user acts under an approved grant. */
  isSupport?: boolean;
  /** Role keys of the staff member (e.g. "doctor"); some rules need a role, not just a permission. */
  roleKeys?: string[];
  /** Multi-branch on: records of other branches are refused. */
  branchScoped?: boolean;
}

/** Refuses a record that belongs to another branch (as "not found", so ids of other branches reveal nothing). */
export function sameBranchOrNotFound(actor: Pick<Actor, "branchId" | "branchScoped">, recordBranchId: string, entity: string): void {
  if (actor.branchScoped && recordBranchId !== actor.branchId) throw new BranchMismatchError(entity);
}

export class BranchMismatchError extends NotFoundError {}

export function systemActor(name: string, branchId: string, requestId = `sys-${Date.now()}`): Actor {
  return { id: `system:${name}`, userId: null, name: `System (${name})`, branchId, permissions: new Set(["*"]), ip: null, requestId };
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  stateCode: string | null;
  isDefault: boolean;
  active: boolean;
}

export interface Department {
  id: string;
  branchId: string;
  name: string;
  active: boolean;
  isDefault: boolean;
}

export interface AuditEntry {
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

export interface AuditRecord extends AuditEntry {
  id: string;
  actorId: string | null;
  actorName: string | null;
  ip: string | null;
  requestId: string | null;
  createdAt: Date;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
