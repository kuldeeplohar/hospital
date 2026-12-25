"use client";
import { useRouter } from "next/navigation";
import { emptyPatient, PatientForm } from "@/modules/patients/components/patient-form";
import { registerPatientAction } from "../actions";

export function NewPatientClient() {
  const router = useRouter();
  return <PatientForm mode="create" initial={emptyPatient} action={(v) => registerPatientAction(v as never)} onSaved={(d) => router.push(`/patients/${d.id}`)} />;
}
