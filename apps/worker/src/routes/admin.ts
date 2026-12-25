import {
  CreateInviteRequestSchema,
  RegistrationModeSchema,
  TestLlmConfigRequestSchema,
  UpdateRuntimeConfigRequestSchema,
} from "@watchx/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../auth/middleware.js";
import type { AppVariables, Env } from "../env.js";
import { D1RegistrationService } from "../services/registration-service.js";
import {
  D1RuntimeConfigService,
  RuntimeConfigValidationError,
} from "../services/runtime-config-service.js";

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

adminRoutes.get("/runtime-config", async (c) => {
  const config = await new D1RuntimeConfigService(c.env).getAdminView();
  return c.json(config);
});

adminRoutes.patch("/runtime-config", async (c) => {
  const parsed = UpdateRuntimeConfigRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid input", details: parsed.error.flatten() }, 400);
  }
  try {
    const config = await new D1RuntimeConfigService(c.env).updateOverrides(parsed.data, {
      currentAdminEmail: c.get("user").email,
    });
    return c.json(config);
  } catch (err) {
    if (err instanceof RuntimeConfigValidationError) {
      return c.json({ error: err.message }, 400);
    }
    throw err;
  }
});

adminRoutes.post("/runtime-config/test-llm", async (c) => {
  const parsed = TestLlmConfigRequestSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "Invalid input", details: parsed.error.flatten() }, 400);
  }
  try {
    const result = await new D1RuntimeConfigService(c.env).testLlmConnection(parsed.data);
    return c.json(result);
  } catch (err) {
    if (err instanceof RuntimeConfigValidationError) {
      return c.json({ error: err.message }, 400);
    }
    throw err;
  }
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
