import { CreateInviteRequestSchema, RegistrationModeSchema } from "@watchx/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../auth/middleware.js";
import type { AppVariables, Env } from "../env.js";
import { D1RegistrationService } from "../services/registration-service.js";

const UpdateSettingsBodySchema = z.object({
  registrationMode: RegistrationModeSchema,
});

export const adminRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

adminRoutes.use("*", requireAuth, requireAdmin);

adminRoutes.get("/settings", async (c) => {
  const registrationMode = await new D1RegistrationService(c.env.DB).getMode();
  return c.json({ registrationMode });
});

adminRoutes.patch("/settings", async (c) => {
  const parsed = UpdateSettingsBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid input", details: parsed.error.flatten() }, 400);
  }
  await new D1RegistrationService(c.env.DB).setMode(parsed.data.registrationMode);
  return c.json({ registrationMode: parsed.data.registrationMode });
});

adminRoutes.get("/invites", async (c) => {
  const invites = await new D1RegistrationService(c.env.DB).listInvites();
  return c.json({ invites });
});

adminRoutes.post("/invites", async (c) => {
  const parsed = CreateInviteRequestSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "Invalid input", details: parsed.error.flatten() }, 400);
  }
  const invite = await new D1RegistrationService(c.env.DB).createInvite({
    ...parsed.data,
    createdByUserId: c.get("user").id,
  });
  return c.json({ invite }, 201);
});

adminRoutes.delete("/invites/:inviteId", async (c) => {
  const revoked = await new D1RegistrationService(c.env.DB).revokeInvite(c.req.param("inviteId"));
  if (!revoked) {
    return c.json({ error: "Invite not found, already used, or already revoked" }, 404);
  }
  return c.json({ ok: true });
});

adminRoutes.get("/waitlist", async (c) => {
  const entries = await new D1RegistrationService(c.env.DB).listWaitlist();
  return c.json({ entries });
});
