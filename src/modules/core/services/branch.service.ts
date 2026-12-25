import type { Actor, Branch } from "@/modules/core/domain/types";
import type { CoreRepositories } from "@/modules/core/repositories/core.repository";
import { BlockedError, NotFoundError } from "@/shared/errors";
import type { UnitOfWork } from "@/shared/uow";

type Repos = Pick<CoreRepositories, "audit" | "branches">;

/** Who may manage branches (and therefore work in every branch). */
export const BRANCH_MANAGE = "branch.manage";

/**
 * Branches. A staff member works in the home branch plus any branches given
 * to them; people with branch.manage may work in all active branches. The
 * branch a request acts in is always checked against that list on the server.
 */
export class BranchService {
  constructor(
    private readonly repos: Repos,
    private readonly uow: UnitOfWork<Repos & Record<string, unknown>>,
  ) {}

  list() {
    return this.repos.branches.list();
  }

  async create(actor: Actor, input: { code: string; name: string; address?: string; phone?: string; gstin?: string; stateCode?: string }) {
    if ((await this.repos.branches.list()).some((b) => b.code === input.code)) throw new BlockedError("BRANCH_EXISTS", "v.branch.exists", "code");
    return this.uow.run(async (r) => {
      const b = await r.branches.create({ code: input.code, name: input.name, address: input.address ?? null, phone: input.phone ?? null, gstin: input.gstin ?? null, stateCode: input.stateCode ?? null, isDefault: false, active: true }, actor.id);
      await r.branches.createDepartment({ branchId: b.id, name: "General", isDefault: true }, actor.id);
      await r.audit.append(actor, { action: "branch.create", entity: "Branch", entityId: b.id, after: { code: b.code } });
      return b;
    });
  }

  staffBranchIds(staffId: string) {
    return this.repos.branches.staffBranchIds(staffId);
  }

  async setStaffBranches(actor: Actor, input: { staffId: string; homeBranchId: string; branchIds: string[] }) {
    const all = await this.repos.branches.list();
    const valid = new Set(all.filter((b) => b.active).map((b) => b.id));
    const extra = [...new Set(input.branchIds)].filter((id) => id !== input.homeBranchId);
    if (extra.some((id) => !valid.has(id))) throw new NotFoundError("branch");
    await this.uow.run(async (r) => {
      await r.branches.setStaffBranches(input.staffId, extra, actor.id);
      await r.audit.append(actor, { action: "staff.branches", entity: "Staff", entityId: input.staffId, after: { branches: extra.length + 1 } });
    });
  }

  /** Branches this person may work in (active only). */
  async allowedFor(input: { staffId: string; homeBranchId: string; permissions: ReadonlySet<string> }): Promise<Branch[]> {
    const all = (await this.repos.branches.list()).filter((b) => b.active);
    if (input.permissions.has(BRANCH_MANAGE)) return all;
    const extra = new Set(await this.repos.branches.staffBranchIds(input.staffId));
    return all.filter((b) => b.id === input.homeBranchId || extra.has(b.id));
  }

  /** The requested branch if allowed, otherwise the home branch (never a branch the person may not use). */
  static pick(requested: string | undefined, allowed: Branch[], homeBranchId: string): string {
    if (requested && allowed.some((b) => b.id === requested)) return requested;
    return allowed.some((b) => b.id === homeBranchId) ? homeBranchId : (allowed[0]?.id ?? homeBranchId);
  }
}
