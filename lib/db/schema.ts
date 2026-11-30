import type { PresetId } from "@/lib/config";
import type { Hex } from "viem";
import { sql } from "drizzle-orm";
import { doublePrecision, index, uniqueIndex, integer, jsonb, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (n: string) => timestamp(n, { withTimezone: true });

export const users = pgTable("users", {
  id: id(),
  walletAddress: text("wallet_address").notNull().unique(), // lowercase
  createdAt: createdAt(),
});

export const portfolios = pgTable("portfolios", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  preset: text("preset").notNull(),
  targets: jsonb("targets").notNull(),
  status: text("status", { enum: ["active", "paused", "revoked"] }).notNull().default("active"),
  lastCheckedAt: ts("last_checked_at"),
  lastRebalanceAt: ts("last_rebalance_at"),
  nextAttemptAt: ts("next_attempt_at"),
  failCount: integer("fail_count").notNull().default(0),
  lockedUntil: ts("locked_until"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("portfolios_one_live_per_user").on(t.userId).where(sql`${t.status} in ('active','paused')`)]);

export const sessionKeys = pgTable("session_keys", {
  id: id(),
  // Pending and older sessions can lack this link. Wallet joins also cover those rows.
  portfolioId: uuid("portfolio_id").references(() => portfolios.id),
  walletAddress: text("wallet_address").notNull(),
  address: text("address").notNull(),
  publicKey: text("public_key"), // public; the owner's revokeSession needs it after the secret is gone
  secretEnc: text("secret_enc"),
  setup: jsonb("setup").$type<{ preset: PresetId; guard: Hex; maxNotionalPerDayUsdt: string; closing?: boolean }>(),
  expiresAt: ts("expires_at"),
  caps: jsonb("caps"),
  status: text("status", { enum: ["pending", "active", "invalid", "revoked"] }).notNull().default("pending"),
  createdAt: createdAt(),
}, (t) => [index("session_keys_wallet_idx").on(t.walletAddress), uniqueIndex("session_keys_one_active_per_wallet").on(t.walletAddress).where(sql`${t.status} = 'active'`)]);

export const trades = pgTable("trades", {
  id: id(),
  portfolioId: uuid("portfolio_id").notNull().references(() => portfolios.id),
  attemptId: uuid("attempt_id"),
  legIndex: integer("leg_index"),
  callsId: text("calls_id"),
  txHash: text("tx_hash"),
  asset: text("asset").notNull(),
  side: text("side", { enum: ["buy", "sell"] }).notNull(),
  amountIn: numeric("amount_in", { precision: 78, scale: 0 }).notNull(),
  amountOut: numeric("amount_out", { precision: 78, scale: 0 }),
  usd: doublePrecision("usd").notNull(),
  feeUsd: doublePrecision("fee_usd"),
  reason: text("reason").notNull(),
  status: text("status", { enum: ["pending", "ok", "failed"] }).notNull().default("pending"),
  error: text("error"),
  createdAt: createdAt(),
}, (t) => [index("trades_portfolio_status_idx").on(t.portfolioId, t.status)]);

export const notifications = pgTable("notifications", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
});
