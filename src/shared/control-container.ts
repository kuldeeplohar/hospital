import "server-only";
import { createControlRepositories } from "@/modules/platform/repositories/control.prisma.repository";
import { ClientService } from "@/modules/platform/services/client.service";
import { SupportAccessService } from "@/modules/platform/services/support.service";
import { identityService } from "@/shared/auth/identity";
import { controlDb } from "@/shared/db/control";
import { createProvisioner } from "@/shared/tenancy/provisioner";

export function controlContainer() {
  const repos = createControlRepositories(controlDb());
  return {
    repos,
    clients: new ClientService(repos, createProvisioner(), identityService),
    support: new SupportAccessService(repos),
  };
}
