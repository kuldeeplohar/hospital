import { ValidationError } from "@/shared/errors";
import { zodFieldErrors } from "@/shared/validation/fields";
import type { UnitOfWork } from "@/shared/uow";
import type { Actor } from "../domain/types";
import { settingDefaults, settingSchemas, type SettingKey, type SettingValue } from "../domain/settings";
import type { CoreRepositories } from "../repositories/core.repository";

export class SettingsService {
  constructor(
    private readonly repos: Pick<CoreRepositories, "settings">,
    private readonly uow: UnitOfWork<Pick<CoreRepositories, "settings" | "audit">>,
  ) {}

  /** Pass `via` (transaction repositories) when calling inside a unit of work, so no second connection is needed. */
  async get<K extends SettingKey>(key: K, via?: unknown): Promise<SettingValue<K> & { _version: number }> {
    const repo = (via as Pick<CoreRepositories, "settings"> | undefined)?.settings ?? this.repos.settings;
    const row = await repo.get<unknown>(key);
    if (!row) return { ...(settingDefaults[key] as object), _version: 0 } as SettingValue<K> & { _version: number };
    const parsed = settingSchemas[key].safeParse(row.value);
    // A stored value that no longer matches the schema falls back to defaults merged with what is valid.
    const value = parsed.success ? parsed.data : { ...(settingDefaults[key] as object), ...(row.value as object) };
    return { ...(value as object), _version: row.version } as SettingValue<K> & { _version: number };
  }

  async set<K extends SettingKey>(actor: Actor, key: K, input: unknown, expectedVersion: number, reason?: string): Promise<number> {
    const parsed = settingSchemas[key].safeParse(input);
    if (!parsed.success) throw new ValidationError(zodFieldErrors(parsed.error));
    return this.uow.run(async (r) => {
      const before = await r.settings.get<unknown>(key);
      const version = await r.settings.set(key, parsed.data, actor.id, expectedVersion);
      await r.audit.append(actor, { action: "setting.update", entity: "Setting", entityId: key, before: before?.value, after: parsed.data, reason: reason ?? null });
      return version;
    });
  }
}
