/**
 * ABHA / ABDM gateway interface. The real adapter must be written against the
 * official ABDM sandbox documentation and credentials issued to this
 * facility; endpoints, fields and signing are not guessed here. Until the
 * official approval process is complete the integration must not be
 * described as ready.
 */
export type AbdmStatus = { connected: false; reason: "NOT_CONFIGURED" | "SANDBOX_ONLY" } | { connected: true; environment: "sandbox" | "production" };

export interface AbdmGateway {
  status(): AbdmStatus;
  /** Verify that an ABHA number exists and belongs to the person (consent flow handled by ABDM). */
  verifyAbha(input: { abhaNumber: string; patientId: string }): Promise<{ verified: boolean; name?: string }>;
}

export class AbdmNotConfiguredError extends Error {
  readonly code = "ABDM_NOT_CONFIGURED";
  constructor() {
    super("ABDM sandbox is not configured for this facility");
  }
}

/** Default: nothing is sent anywhere. The ABHA number can still be recorded (format check only). */
export class NotConfiguredAbdmGateway implements AbdmGateway {
  status(): AbdmStatus {
    return { connected: false, reason: "NOT_CONFIGURED" };
  }
  async verifyAbha(): Promise<{ verified: boolean }> {
    throw new AbdmNotConfiguredError();
  }
}
