"use server";
import { revalidatePath } from "next/cache";
import { createClientSchema, setModuleSchema, updateClientSchema } from "@/modules/platform/schemas/client.schemas";
import { platformAction } from "@/shared/auth/platform";
import { controlContainer } from "@/shared/control-container";

export const createClientAction = platformAction("client.create", createClientSchema, async (input, actor) => {
  const client = await controlContainer().clients.create(actor, input);
  revalidatePath("/admin");
  return { id: client.id };
});

export const updateClientAction = platformAction("client.update", updateClientSchema, async (input, actor) => {
  const client = await controlContainer().clients.update(actor, input);
  revalidatePath(`/admin/clients/${input.clientId}`);
  return { version: client.version };
});

export const setModuleAction = platformAction("client.module", setModuleSchema, async (input, actor) => {
  const enabled = await controlContainer().clients.setModule(actor, input);
  revalidatePath(`/admin/clients/${input.clientId}`);
  return { enabled };
});

import { supportRequestSchema } from "@/modules/platform/schemas/client.schemas";

export const requestSupportAction = platformAction("support.request", supportRequestSchema, async (input, actor) => {
  const g = await controlContainer().support.request(actor.userId, input.clientId, input.reason, { ip: actor.ip, requestId: actor.requestId });
  revalidatePath(`/admin/clients/${input.clientId}`);
  return { id: g.id };
});
