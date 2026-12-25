import type { ExportRepository } from "../repositories/core.repository";

/**
 * Full client data export: one JSON-lines file per table plus a manifest.
 * Export always works, including in read-only mode.
 */
export class ExportService {
  constructor(private readonly repo: ExportRepository) {}

  async write(add: (name: string, content: string) => Promise<void>, meta: { clientSlug: string; schemaVersion: string | null }) {
    const tables = await this.repo.tables();
    const manifest: { table: string; rows: number }[] = [];
    for (const table of tables) {
      const lines: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const rows = await this.repo.page(table, offset, 1000);
        for (const r of rows) lines.push(JSON.stringify(r, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
        if (rows.length < 1000) break;
      }
      await add(`data/${table}.jsonl`, lines.join("\n"));
      manifest.push({ table, rows: lines.length });
    }
    await add("manifest.json", JSON.stringify({ ...meta, exportedAt: new Date().toISOString(), format: "jsonl-per-table/v1", tables: manifest }, null, 2));
    return manifest;
  }
}
