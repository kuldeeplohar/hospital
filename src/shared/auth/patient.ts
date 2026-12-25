import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { PATIENT_SESSION_COOKIE } from "@/modules/patient-app/domain/types";
import { createTenantContainer } from "@/shared/container";
import { currentTenant, requestMeta } from "./context";

/**
 * Patient app context: the clinic from the hostname and the phone number of
 * a valid patient-app session. Completely separate from staff sign-in; a
 * patient session never grants any staff permission.
 */
export const loadPatientContext = cache(async () => {
  const tenant = await currentTenant();
  if (!tenant) return null;
  const meta = await requestMeta();
  const services = createTenantContainer(tenant.db);
  const token = (await cookies()).get(PATIENT_SESSION_COOKIE)?.value;
  const session = await services.patientApp.session(token);
  return { tenant, meta, services, session, family: session ? await services.patientApp.family(session.phone) : [] };
});
