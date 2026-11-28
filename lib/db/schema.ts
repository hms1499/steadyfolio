import { doublePrecision, index, integer, jsonb, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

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
  lastRebalanceAt: ts("last_rebalance_at"),
  nextAttemptAt: ts("next_attempt_at"),
  failCount: integer("fail_count").notNull().default(0),
  lockedUntil: ts("locked_until"),
  createdAt: createdAt(),
});

export const sessionKeys = pgTable("session_keys", {
  id: id(),
  portfolioId: uuid("portfolio_id").references(() => portfolios.id), // null while pending (no portfolio yet)
  walletAddress: text("wallet_address").notNull(),
  address: text("address").notNull(),
  secretEnc: text("secret_enc"),
  expiresAt: ts("expires_at"),
  caps: jsonb("caps"),
  status: text("status", { enum: ["pending", "active", "invalid", "revoked"] }).notNull().default("pending"),
  createdAt: createdAt(),
}, (t) => [index("session_keys_wallet_idx").on(t.walletAddress)]);

export const trades = pgTable("trades", {
  id: id(),
  portfolioId: uuid("portfolio_id").notNull().references(() => portfolios.id),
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
