import type { TenantDbOrTx } from "@/shared/db/tenant";
import type { ExportRepository } from "./core.repository";

export class PrismaExportRepository implements ExportRepository {
  constructor(private readonly db: TenantDbOrTx) {}

  async tables(): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT LIKE '\\_%'
      ORDER BY table_name`;
    return rows.map((r) => r.table_name);
  }

  async page(table: string, offset: number, limit: number) {
    const known = await this.tables();
    if (!known.includes(table)) throw new Error("Unknown table");
    // Identifier comes from information_schema (checked above), never from user input.
    const quoted = `"${table.replace(/"/g, '""')}"`;
    return this.db.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT * FROM ${quoted} ORDER BY 1 LIMIT $1 OFFSET $2`, limit, offset,
    );
  }

  async counts() {
    const out: Record<string, number> = {};
    for (const t of await this.tables()) {
      const rows = await this.db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM "${t.replace(/"/g, '""')}"`);
      out[t] = Number(rows[0]?.n ?? 0);
    }
    return out;
  }
}
