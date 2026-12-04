import { getFirebaseUserId } from "@/lib/usage";
import { settleCheckout } from "@/lib/yookassa";

export const runtime = "nodejs";

// New subscriptions are paid only from the Kapani wallet. Keep GET for
// settlement of old, already-created YooKassa orders.
export async function POST() {
  return Response.json({ error: "Новые подписки KapaniGPT оплачиваются капанёвскими рублями." },
    { status: 410, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  try {
    const userId = await getFirebaseUserId(request);
    const result = await settleCheckout(userId);
    return Response.json({ ...result, configured: !!(process.env.YOOKASSA_SHOP_ID &&
      process.env.YOOKASSA_SECRET_KEY && process.env.FEDYA_SITE_URL) },
    { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Не удалось проверить старый платёж." },
      { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
