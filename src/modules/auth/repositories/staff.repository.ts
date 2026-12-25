import type { Page } from "@/modules/core/domain/types";
import type { RoleRecord, StaffRecord, StaffWithPermissions } from "../domain/types";

export interface StaffRepository {
  findByUserId(userId: string): Promise<StaffWithPermissions | null>;
  findById(id: string): Promise<StaffRecord | null>;
  list(params: { q?: string; cursor?: string; limit: number; activeOnly?: boolean }): Promise<Page<StaffRecord>>;
  create(data: { userId: string; name: string; email: string; phone: string | null; branchId: string; departmentId: string | null; roleIds: string[] }, actorId: string): Promise<StaffRecord>;
  update(id: string, expectedVersion: number, patch: Partial<{ name: string; phone: string | null; departmentId: string | null; active: boolean }>): Promise<StaffRecord>;
  setRoles(id: string, roleIds: string[]): Promise<void>;
}

export interface RoleRepository {
  list(): Promise<RoleRecord[]>;
  findById(id: string): Promise<RoleRecord | null>;
  findByKeys(keys: string[]): Promise<RoleRecord[]>;
  create(data: { key: string; name: string; permissions: string[]; isSystem: boolean }): Promise<RoleRecord>;
  update(id: string, expectedVersion: number, patch: { name?: string; permissions?: string[] }): Promise<RoleRecord>;
}
