import type { ClientType } from "@/modules/registry";
import type { Actor } from "@/modules/core/domain/types";
import type { TenantContainer } from "@/shared/container";

/** Invented clinic data per client type. Extended module by module. */
export async function seedClinicDemoData(_tenant: TenantContainer, _type: ClientType, _actor: Actor): Promise<void> {
  // Phase 1 has no clinical data yet; later phases add doctors, patients, bills.
}
