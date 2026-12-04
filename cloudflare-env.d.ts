declare namespace Cloudflare {
  interface Env {
    ASSETS: Fetcher;
    HYPERDRIVE?: Hyperdrive;
    DATABASE_URL?: string;
    FEDYA_SITE_URL?: string;
    BRAVE_SEARCH_API_KEY?: string;
    KILO_API_KEY?: string;
    YOOKASSA_SHOP_ID?: string;
    YOOKASSA_SECRET_KEY?: string;
    YOOKASSA_MODE?: "test" | "live";
  }
}
