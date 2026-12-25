import { defineExtension, defineSignal, defineTask } from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import type { TopicRepositoryPort } from "../ports.js";

export const SCHEDULER_EXTENSION_NAME = "watchx.scheduler";
export const USER_TOPIC_SCHEDULER_TASK_NAME = "watchx.user_topic_scheduler";

export const ScheduleWakeSignal = defineSignal({
  name: "watchx.schedule_wake",
  version: 1,
  schema: obj({
    reason: str(),
  }),
});

export interface SchedulerTaskInput {
  userId: string;
}

export type SchedulerTaskCheckpoint = {
  phase: "tick";
  seq: number;
};

export interface SchedulerExtensionDeps {
  repo: TopicRepositoryPort;
  executeTopicCheck: (userId: string, topicId: string) => Promise<void>;
}

/**
 * Single durable per-user scheduling loop powered by Pi Durable's `sleepUntil` + `ScheduleWakeSignal`.
 *
 * - On Cloudflare Durable Objects (`PiHarness`), sleeping commits an exact DO Alarm and lets the
 *   object hibernate at $0 compute duration cost until the next topic is due.
 * - When a user has zero active topics, it parks purely on `ScheduleWakeSignal` with no alarm.
 * - Whenever a topic is created, resumed, paused, or rescheduled, delivering `ScheduleWakeSignal`
 *   immediately recalculates the next alarm deadline.
 */
export function createSchedulerExtension(deps: SchedulerExtensionDeps) {
  const UserTopicSchedulerTask = defineTask<
    SchedulerTaskInput,
    SchedulerTaskCheckpoint,
    null
  >({
    name: USER_TOPIC_SCHEDULER_TASK_NAME,
    version: 1,
    initial: () => ({ phase: "tick", seq: 0 }),
    phases: {
      tick: async (task, runtime, context) => {
        const userId = task.input.userId;
        const nowMs = Date.now();
        const dueTopics = await deps.repo.listDueActiveTopics(userId, new Date(nowMs).toISOString());

        for (const topic of dueTopics) {
          if (runtime.signal.aborted) break;
          try {
            await deps.executeTopicCheck(userId, topic.id);
          } catch (err) {
            console.error(
              `[watchx/scheduler] topic run failed for user=${userId} topic=${topic.id}:`,
              err,
            );
          }
        }

        const nextRunAtIso = await deps.repo.getNextScheduledRunAt(userId);
        const nextSeq = task.state.checkpoint.seq + 1;
        const wakeKey = ScheduleWakeSignal.key(`reschedule:${nextSeq}`);

        if (nextRunAtIso) {
          const targetMs = Math.max(Date.now() + 5_000, Date.parse(nextRunAtIso));
          await runtime.commit(
            () => ({
              status: "sleeping",
              until: targetMs,
              signals: [wakeKey],
              checkpoint: { phase: "tick", seq: nextSeq },
            }),
            context,
          );
        } else {
          // No active topics: park purely on signal with zero alarms / zero idle wakeups.
          await runtime.commit(
            () => ({
              status: "sleeping",
              signals: [wakeKey],
              checkpoint: { phase: "tick", seq: nextSeq },
            }),
            context,
          );
        }
      },
    },
    abort: async (_task, runtime, context) => {
      await runtime.commit(
        () => ({
          status: "terminal",
          outcome: { status: "aborted" },
        }),
        context,
      );
    },
  });

  const extension = defineExtension({
    name: SCHEDULER_EXTENSION_NAME,
    tasks: [UserTopicSchedulerTask],
  });

  return {
    extension,
    UserTopicSchedulerTask,
  };
}
