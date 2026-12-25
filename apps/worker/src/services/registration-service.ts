import { RegistrationModeSchema, type RegistrationMode } from "@watchx/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { generateOpaqueToken } from "../auth/crypto.js";
import { appSettings, invites, users, waitlistEntries } from "../db/schema.js";

const REGISTRATION_MODE_KEY = "registration_mode";
const DEFAULT_REGISTRATION_MODE: RegistrationMode = "invite_only";

export type InviteCheck =
  | { ok: true; inviteId: string }
  | { ok: false; reason: "invite_invalid" | "invite_email_mismatch" };

export interface InviteItem {
  id: string;
  code: string;
  email: string | null;
  note: string;
  createdAt: string;
  usedAt: string | null;
  usedByEmail: string | null;
  revokedAt: string | null;
}

export interface WaitlistItem {
  id: string;
  email: string;
  note: string;
  createdAt: string;
  status: "waiting" | "invited" | "registered";
  /** Code of the newest unused invite for this email, so the admin can copy its link again. */
  inviteCode: string | null;
}

/**
 * Registration gate: admin-controlled mode, single-use invite codes, and the waitlist.
 */
export class D1RegistrationService {
  private readonly db;

  constructor(d1: D1Database) {
    this.db = drizzle(d1);
  }

  async getMode(): Promise<RegistrationMode> {
    const rows = await this.db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, REGISTRATION_MODE_KEY))
      .limit(1);
    const parsed = RegistrationModeSchema.safeParse(rows[0]?.value);
    return parsed.success ? parsed.data : DEFAULT_REGISTRATION_MODE;
  }

  async setMode(mode: RegistrationMode): Promise<void> {
    const updatedAt = new Date().toISOString();
    await this.db
      .insert(appSettings)
      .values({ key: REGISTRATION_MODE_KEY, value: mode, updatedAt })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: mode, updatedAt } });
  }

  /** Checks that an invite is unused, not revoked, and, when bound to an email, issued for this one. */
  async checkInvite(code: string, email: string): Promise<InviteCheck> {
    const rows = await this.db
      .select({ id: invites.id, email: invites.email })
      .from(invites)
      .where(and(eq(invites.code, code), isNull(invites.usedAt), isNull(invites.revokedAt)))
      .limit(1);
    const invite = rows[0];
    if (!invite) return { ok: false, reason: "invite_invalid" };
    if (invite.email && invite.email !== email) return { ok: false, reason: "invite_email_mismatch" };
    return { ok: true, inviteId: invite.id };
  }

  /** Marks the invite used; returns false when a concurrent registration claimed it first. */
  async claimInvite(inviteId: string, userId: string): Promise<boolean> {
    const claimed = await this.db
      .update(invites)
      .set({ usedAt: new Date().toISOString(), usedByUserId: userId })
      .where(and(eq(invites.id, inviteId), isNull(invites.usedAt), isNull(invites.revokedAt)))
      .returning({ id: invites.id });
    return claimed.length > 0;
  }

  async joinWaitlist(email: string, note: string | undefined): Promise<void> {
    await this.db
      .insert(waitlistEntries)
      .values({
        id: crypto.randomUUID(),
        email,
        note: note ?? "",
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing({ target: waitlistEntries.email });
  }

  async createInvite(input: {
    email?: string;
    note?: string;
    createdByUserId: string;
  }): Promise<InviteItem> {
    const invite = {
      id: crypto.randomUUID(),
      code: generateOpaqueToken(12),
      email: input.email ?? null,
      note: input.note ?? "",
      createdByUserId: input.createdByUserId,
      createdAt: new Date().toISOString(),
    };
    await this.db.insert(invites).values(invite);
    return {
      id: invite.id,
      code: invite.code,
      email: invite.email,
      note: invite.note,
      createdAt: invite.createdAt,
      usedAt: null,
      usedByEmail: null,
      revokedAt: null,
    };
  }

  /** Revokes an unused invite; returns false when it does not exist or was already used or revoked. */
  async revokeInvite(inviteId: string): Promise<boolean> {
    const revoked = await this.db
      .update(invites)
      .set({ revokedAt: new Date().toISOString() })
      .where(and(eq(invites.id, inviteId), isNull(invites.usedAt), isNull(invites.revokedAt)))
      .returning({ id: invites.id });
    return revoked.length > 0;
  }

  async listInvites(limit = 200): Promise<InviteItem[]> {
    return this.db
      .select({
        id: invites.id,
        code: invites.code,
        email: invites.email,
        note: invites.note,
        createdAt: invites.createdAt,
        usedAt: invites.usedAt,
        usedByEmail: users.email,
        revokedAt: invites.revokedAt,
      })
      .from(invites)
      .leftJoin(users, eq(invites.usedByUserId, users.id))
      .orderBy(desc(invites.createdAt))
      .limit(limit);
  }

  async listWaitlist(limit = 500): Promise<WaitlistItem[]> {
    const rows = await this.db
      .select({
        id: waitlistEntries.id,
        email: waitlistEntries.email,
        note: waitlistEntries.note,
        createdAt: waitlistEntries.createdAt,
        // Literal, aliased SQL: drizzle drops table prefixes in single-table selects,
        // which would turn `u.email = waitlist_entries.email` into `email = email`.
        registered: sql<number>`exists (select 1 from users u where u.email = waitlist_entries.email)`,
        inviteCode: sql<string | null>`(
          select i.code from invites i
          where i.email = waitlist_entries.email and i.used_at is null and i.revoked_at is null
          order by i.created_at desc limit 1
        )`,
      })
      .from(waitlistEntries)
      .orderBy(desc(waitlistEntries.createdAt))
      .limit(limit);

    return rows.map(({ registered, inviteCode, ...row }) => ({
      ...row,
      status: registered ? "registered" : inviteCode ? "invited" : "waiting",
      inviteCode: registered ? null : inviteCode,
    }));
  }
}
