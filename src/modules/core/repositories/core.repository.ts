import type { Actor, AuditEntry, AuditRecord, Branch, Department, Page } from "../domain/types";

export interface BranchRepository {
  defaultBranch(): Promise<Branch>;
  list(): Promise<Branch[]>;
  findById(id: string): Promise<Branch | null>;
  create(data: Omit<Branch, "id">, actorId: string): Promise<Branch>;
  departments(branchId?: string): Promise<Department[]>;
  createDepartment(data: { branchId: string; name: string; isDefault?: boolean }, actorId: string): Promise<Department>;
  /** Extra branches a staff member may work in (besides the home branch). */
  staffBranchIds(staffId: string): Promise<string[]>;
  setStaffBranches(staffId: string, branchIds: string[], actorId: string): Promise<void>;
}

export interface SettingRepository {
  get<T>(key: string): Promise<{ value: T; version: number } | null>;
  set(key: string, value: unknown, actorId: string, expectedVersion?: number): Promise<number>;
  all(): Promise<Record<string, unknown>>;
}

export interface CounterRepository {
  /** Atomically increments and returns the next value. Never max + 1. */
  next(key: string, scope: string): Promise<number>;
}

export interface AuditRepository {
  append(actor: Actor, entry: AuditEntry): Promise<void>;
  list(params: { entity?: string; entityId?: string; actorId?: string; cursor?: string; limit: number }): Promise<Page<AuditRecord>>;
}

export interface IdempotencyRepository {
  /** Returns the stored result for (scope,key), or null if this is the first time (and reserves it). */
  claim(scope: string, key: string, actorId: string): Promise<{ firstTime: true } | { firstTime: false; result: unknown }>;
  complete(scope: string, key: string, result: unknown): Promise<void>;
  deleteOlderThan(cutoff: Date): Promise<number>;
}

export interface CoreRepositories {
  branches: BranchRepository;
  settings: SettingRepository;
  counters: CounterRepository;
  audit: AuditRepository;
  idempotency: IdempotencyRepository;
}

export interface ExportRepository {
  tables(): Promise<string[]>;
  /** Reads a table in pages ordered by its primary key text. */
  page(table: string, offset: number, limit: number): Promise<Record<string, unknown>[]>;
  counts(): Promise<Record<string, number>>;
}
