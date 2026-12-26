export function campaignTone(status: string): "success" | "danger" | "warning" | "info" {
  if (status === "DONE" || status === "SENT") return "success";
  if (status === "CANCELLED" || status === "FAILED") return "danger";
  if (status === "UNCERTAIN" || status === "DRAFT" || status === "SKIPPED") return "warning";
  return "info";
}
