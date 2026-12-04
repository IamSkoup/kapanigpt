type FirebaseClaims = { aud: string; iss: string; sub: string; exp: number; iat: number; firebase?: { sign_in_provider?: string } };
type SigningKey = JsonWebKey & { kid?: string };
let keySet: { keys: SigningKey[]; expiresAt: number } | undefined;
let pendingKeys: Promise<SigningKey[]> | undefined;
const importedKeys = new WeakMap<SigningKey, Promise<CryptoKey>>();
async function signingKeys(): Promise<SigningKey[]> {
  if (keySet && keySet.expiresAt > Date.now()) return keySet.keys;
  if (!pendingKeys) pendingKeys = (async () => {
    const res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
      { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error("Не удалось подтвердить сессию Firebase.");
    const body = await res.json() as { keys?: SigningKey[] };
    if (!Array.isArray(body.keys)) throw new Error("Не удалось загрузить ключи Firebase.");
    const maxAge = Number(res.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] || 300);
    keySet = { keys: body.keys, expiresAt: Date.now() + Math.min(maxAge, 3600) * 1000 };
    return body.keys;
  })().finally(() => { pendingKeys = undefined; });
  return pendingKeys;
}
function decodeJwt(part: string) {
  const value = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(value.padEnd(Math.ceil(value.length / 4) * 4, "=")));
}

export async function verifyFirebase(jwt: string): Promise<string> {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new Error("Требуется авторизация Firebase.");
  const header = decodeJwt(parts[0]);
  const claims = decodeJwt(parts[1]) as FirebaseClaims;
  const now = Date.now() / 1000;
  if (header.alg !== "RS256" || claims.aud !== "kapanigpt" || claims.iss !== "https://securetoken.google.com/kapanigpt" ||
      typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128 ||
      typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= now ||
      typeof claims.iat !== "number" || !Number.isFinite(claims.iat) || claims.iat > now + 60) throw new Error("Сессия Firebase истекла.");
  if (!claims.firebase?.sign_in_provider || claims.firebase.sign_in_provider === "anonymous")
    throw new Error("Для FedyaGPT нужна регистрация или вход в аккаунт.");
  const publicKey = (await signingKeys()).find(x => x.kid === header.kid);
  if (!publicKey) throw new Error("Неизвестный ключ авторизации Firebase.");
  let imported = importedKeys.get(publicKey);
  if (!imported) {
    imported = crypto.subtle.importKey("jwk", publicKey, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    importedKeys.set(publicKey, imported);
  }
  const key = await imported;
  const verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key,
    Uint8Array.from(atob(parts[2].replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(parts[2].length / 4) * 4, "=")), c => c.charCodeAt(0)),
    new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!verified) throw new Error("Неподлинная сессия Firebase.");
  return "fb:" + claims.sub;
}

