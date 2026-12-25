"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/shared/i18n/client";
import { Button } from "@/shared/ui/button";
import { Alert, Section } from "@/shared/ui/display";
import { Checkbox, Field, Input } from "@/shared/ui/form-controls";
import { saveRoleAction } from "../actions";

type Role = { id: string; key: string; name: string; permissions: string[]; version: number };
type Group = { key: string; nameKey: string; permissions: string[] };

export function RoleEditor({ roles, groups }: { roles: Role[]; groups: Group[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [selected, setSelected] = useState<string>(roles[0]?.id ?? "new");
  const current = roles.find((r) => r.id === selected);
  const [name, setName] = useState(current?.name ?? "");
  const [perms, setPerms] = useState<string[]>(current?.permissions ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const locked = current?.key === "owner";

  const choose = (id: string) => {
    const r = roles.find((x) => x.id === id);
    setSelected(id);
    setName(r?.name ?? "");
    setPerms(r?.permissions ?? []);
    setError(null);
    setSaved(false);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
      <Section>
        <ul className="space-y-1">
          {roles.map((r) => (
            <li key={r.id}><Button variant={r.id === selected ? "primary" : "ghost"} className="w-full justify-start" onClick={() => choose(r.id)}>{r.name}</Button></li>
          ))}
          <li><Button variant={selected === "new" ? "primary" : "secondary"} className="w-full" onClick={() => choose("new")}>{t("settings.newRole")}</Button></li>
        </ul>
      </Section>
      <Section>
        {error ? <Alert tone="danger" className="mb-3">{error}</Alert> : null}
        {saved ? <Alert tone="success" className="mb-3">{t("settings.saved")}</Alert> : null}
        <Field id="role-name" label={t("common.name")} required>
          <Input id="role-name" value={name} disabled={locked} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <div className="mt-4 space-y-4">
          {groups.map((g) => (
            <fieldset key={g.key}>
              <legend className="font-semibold">{t(g.nameKey)}</legend>
              <div className="mt-1 flex flex-wrap gap-x-4">
                {g.permissions.map((p) => (
                  <label key={p} className="inline-flex min-h-11 items-center gap-2 font-mono text-sm">
                    <Checkbox disabled={locked} checked={perms.includes(p)} onChange={(e) => setPerms((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
                    {p}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        {!locked ? (
          <Button
            className="mt-4" disabled={pending}
            onClick={() => start(async () => {
              setError(null);
              const r = await saveRoleAction({ roleId: current?.id, version: current?.version, name, permissions: perms });
              if (!r.ok) setError(t(r.error.message, r.error.params));
              else { setSaved(true); router.refresh(); }
            })}
          >
            {pending ? t("common.saving") : t("common.save")}
          </Button>
        ) : null}
      </Section>
    </div>
  );
}
