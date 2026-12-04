import { verifiedKapaniBank } from "@/lib/kapani";
import { getFirebaseUserId } from "@/lib/usage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await getFirebaseUserId(request);
    const token = request.headers.get("x-kapani-token") || "";
    const bank = await verifiedKapaniBank(token);
    return Response.json({ nickname: bank.nickname, balance: bank.balance, plan: bank.plan, expiresAt: bank.expiresAt },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Не удалось проверить счёт Капаней." },
      { status: 401, headers: { "Cache-Control": "no-store" } });
  }
}
