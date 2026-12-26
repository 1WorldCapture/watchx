import { z } from "zod";

/**
 * Request header that asks login and register to return the session token in the body instead of
 * setting the cookie. Clients that cannot keep cookies, such as the mobile app, then send it as
 * `Authorization: Bearer <token>`.
 */
export const SESSION_TOKEN_HEADER = "X-WatchX-Session-Token";

export const RegisterRequestSchema = z.object({
  email: z.email().max(254).transform((v) => v.trim().toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  displayName: z.string().trim().min(1).max(80).optional(),
  inviteCode: z.string().trim().min(1).max(64).optional(),
});

export const LoginRequestSchema = z.object({
  email: z.email().max(254).transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1).max(128),
});

export const UserProfileSchema = z.object({
  id: z.string(),
  email: z.email(),
  displayName: z.string(),
  createdAt: z.string(),
  isAdmin: z.boolean(),
});

/** `invite_only` (the default) lets only invited people and admins register; everyone else joins the waitlist. */
export const RegistrationModeSchema = z.enum(["invite_only", "open"]);

export const WaitlistJoinRequestSchema = z.object({
  email: z.email().max(254).transform((v) => v.trim().toLowerCase()),
  note: z.string().trim().max(500).optional(),
});

export const CreateInviteRequestSchema = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.trim().toLowerCase())
    .optional(),
  note: z.string().trim().max(200).optional(),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type UserProfile = z.infer<typeof UserProfileSchema>;
export type RegistrationMode = z.infer<typeof RegistrationModeSchema>;
export type WaitlistJoinRequest = z.infer<typeof WaitlistJoinRequestSchema>;
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>;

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
