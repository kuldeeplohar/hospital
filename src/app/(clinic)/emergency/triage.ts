export const triageTone = (l: string | null) =>
  (l === "RED" ? "danger" : l === "ORANGE" || l === "YELLOW" ? "warning" : l === "GREEN" ? "success" : l === "BLUE" ? "info" : "neutral") as "danger" | "warning" | "success" | "info" | "neutral";
