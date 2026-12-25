import { DurableObject } from "cloudflare:workers";
import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { PiHarness } from "agents/harness/pi";
import { Lifecycle } from "agents/lifecycle";
import type { Env } from "../env.js";

/**
 * Per-user Durable Object hosting the WatchX PiHarness runtime.
 *
 * - 1 User = 1 Durable Object (`env.USER_WORKSPACE.getByName(userId)`).
 * - Root session ("1") serves the Master Coordinator Agent (continuous user chat).
 * - Dedicated Topic sessions + durable sleepUntil alarms execute autonomous topic monitoring.
 * - Hibernates automatically with zero compute duration cost when idle.
 */
export class UserWorkspace extends DurableObject<Env> {
  registry = createRegistry();

  harness = new PiHarness({
    harness: ({ storage, context, instrument }) => {
      const models = createModels();
      // M3 wires our platform-managed OpenAI-compatible provider & Master/Topic extensions here.
      return Harness.open(
        storage,
        instrument({
          models,
          registry: this.registry,
        }),
        context,
      );
    },
  });

  lifecycle = Lifecycle.install(this).use(this.harness);

  async getStatus(): Promise<{ ok: true; sessionCount: number }> {
    const sessions = await this.harness.sessions.list();
    return {
      ok: true,
      sessionCount: sessions.length,
    };
  }
}
