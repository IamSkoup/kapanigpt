import { getDb } from "@/db";
import { subscriptionCheckouts, subscriptions, tokenCheckouts } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { PLANS, kapaniRpc, verifiedKapaniBank } from "@/lib/kapani";
import { getFirebaseUserId } from "@/lib/usage";

export const runtime = "nodejs";
const PAYMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BANK_PLANS = new Set(["plus", "pro", "max"]);

type Plan = "plus" | "pro" | "max";
type Receipt = { success?: boolean; balance?: number; expiresAt?: string; transactionId?: string; plan?: string };
const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  try {
    // Firebase owns the KapaniGPT entitlement; the separate Kapani token is
    // only the source-of-funds credential. Never trust a browser-supplied price.
    const userId = await getFirebaseUserId(request);
    const body = await request.json() as { plan?: unknown; purchaseId?: unknown };
    const plan = body.plan;
    const paymentId = String(body.purchaseId || "").toLowerCase();
    if (typeof plan !== "string" || !BANK_PLANS.has(plan) || !PAYMENT_ID.test(paymentId))
      throw new Error("Неверный тариф или номер покупки.");

    const token = request.headers.get("x-kapani-token") || "";
    const bank = await verifiedKapaniBank(token);
    const db = getDb();

    const [tokenPurchase] = await db.select({ paymentId: tokenCheckouts.paymentId }).from(tokenCheckouts)
      .where(eq(tokenCheckouts.paymentId, paymentId)).limit(1);
    if (tokenPurchase) throw new Error("Этот номер уже использован для другой операции. Повторное списание недопустимо.");

    const selectCheckout = async () => (await db.select().from(subscriptionCheckouts)
      .where(eq(subscriptionCheckouts.userId, userId)).limit(1))[0];
    let checkout = await selectCheckout();
    const now = Date.now();

    // Do not create a pending checkout for an obviously unaffordable purchase.
    // An existing UUID remains retryable after a debit whose response was lost.
    if ((!checkout || checkout.status === "completed" && checkout.paymentId !== paymentId) &&
        bank.balance < PLANS[plan as Plan].price)
      throw new Error("На счёте Капаней недостаточно рублей для этой подписки.");

    if (!checkout) {
      await db.insert(subscriptionCheckouts).values({ userId, paymentId, plan, payerUid: bank.payerUid,
        status: "pending", createdAt: now }).onConflictDoNothing();
      checkout = await selectCheckout();
    } else if (checkout.status === "completed" && checkout.paymentId !== paymentId) {
      await db.update(subscriptionCheckouts).set({ paymentId, plan, payerUid: bank.payerUid,
        status: "pending", createdAt: now, completedAt: null, balanceAfter: null, expiresAt: null })
        .where(and(eq(subscriptionCheckouts.userId, userId),
          eq(subscriptionCheckouts.paymentId, checkout.paymentId),
          eq(subscriptionCheckouts.status, "completed")));
      checkout = await selectCheckout();
    }

    if (!checkout || checkout.paymentId !== paymentId || checkout.plan !== plan || checkout.payerUid !== bank.payerUid)
      throw new Error("Есть незавершённая другая покупка. Повтори её с тем же аккаунтом Капани.");

    if (checkout.status === "completed") {
      return Response.json({ success: true, plan, balance: checkout.balanceAfter,
        expiresAt: checkout.expiresAt ? new Date(checkout.expiresAt).toISOString() : null,
        nickname: bank.nickname }, { headers: noStore });
    }

    // The authenticated Supabase RPC is authoritative: it debits the wallet,
    // writes the Kapani-site notification and returns the same receipt on retry.
    const receipt = await kapaniRpc<Receipt>(token, "kp_ai_buy", { p_plan: plan, p_id: paymentId });
    const remoteExpiry = receipt.expiresAt ? new Date(receipt.expiresAt).getTime() : NaN;
    if (receipt.success !== true || receipt.plan !== plan ||
        !Number.isSafeInteger(receipt.balance) || !Number.isFinite(remoteExpiry) ||
        remoteExpiry <= Date.now() ||
        (receipt.transactionId && receipt.transactionId.toLowerCase() !== paymentId))
      throw new Error("Банк Капаней не подтвердил платёж. Повтори его с тем же номером.");

    const dbNow = Date.now();
    // The remote expiry is authoritative. Preserve a later legacy local expiry
    // only when the old and new plan names represent the same tier.
    await db.transaction(async tx => {
      const current = await tx.execute(sql`SELECT payment_id, status FROM ai_subscription_checkouts
        WHERE user_id=${userId} FOR UPDATE`);
      if (current.rows[0]?.payment_id !== paymentId || current.rows[0]?.status !== "pending") return;
      await tx.execute(sql`INSERT INTO ai_subscriptions (user_id, plan, expires_at, updated_at)
        VALUES (${userId}, 'free', 0, 0) ON CONFLICT (user_id) DO NOTHING`);
      await tx.execute(sql`UPDATE ai_subscriptions SET plan=${plan},
        expires_at=CASE
          WHEN ((plan=${plan}) OR (${plan}='pro' AND plan='ultra') OR (${plan}='max' AND plan='prime'))
            AND expires_at>${dbNow}
          THEN GREATEST(expires_at,${remoteExpiry})
          ELSE ${remoteExpiry}
        END,
        updated_at=${dbNow} WHERE user_id=${userId}`);
      await tx.execute(sql`UPDATE ai_subscription_checkouts SET status='completed',
        completed_at=${dbNow}, balance_after=${receipt.balance}, expires_at=${remoteExpiry}
        WHERE user_id=${userId} AND payment_id=${paymentId} AND status='pending'`);
    });

    const [finished] = await db.select().from(subscriptionCheckouts)
      .where(eq(subscriptionCheckouts.userId, userId)).limit(1);
    const [entitlement] = await db.select().from(subscriptions)
      .where(eq(subscriptions.userId, userId)).limit(1);
    if (finished?.paymentId !== paymentId || finished.status !== "completed" || !entitlement?.expiresAt)
      throw new Error("Платёж проведён, но подписка ещё не подтверждена. Повтори с тем же номером покупки.");

    return Response.json({ success: true, plan: entitlement.plan, balance: finished.balanceAfter,
      expiresAt: new Date(entitlement.expiresAt).toISOString(), nickname: bank.nickname },
      { headers: noStore });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Ошибка оплаты подписки." },
      { status: 400, headers: noStore });
  }
}
