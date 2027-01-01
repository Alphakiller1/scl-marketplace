/**
 * Resolve Supabase credentials from env. SCL uses explicit names in `.env.example`,
 * but the Supabase ↔ Vercel integration syncs different keys (`SUPABASE_SECRET_KEY`,
 * `POSTGRES_*`, etc.). Accept both so profile media and the database work without
 * manual renames in the Vercel dashboard.
 */

function trimmed(value: string | undefined): string | null {
  const next = value?.trim();
  return next ? next : null;
}

function withSclSchema(connectionUrl: string): string {
  try {
    const url = new URL(connectionUrl);
    if (!url.searchParams.has("schema")) {
      url.searchParams.set("schema", "scl");
    }
    return url.toString();
  } catch {
    return connectionUrl.includes("schema=")
      ? connectionUrl
      : `${connectionUrl}${connectionUrl.includes("?") ? "&" : "?"}schema=scl`;
  }
}

/** Supabase's pooler uses 6543 for transactions and 5432 for sessions. */
function sessionUrlFromPooled(connectionUrl: string): string | null {
  try {
    const url = new URL(connectionUrl);
    if (!url.hostname.endsWith(".pooler.supabase.com")) return null;
    url.port = "5432";
    url.searchParams.delete("pgbouncer");
    url.searchParams.set("schema", "scl");
    return url.toString();
  } catch {
    return null;
  }
}

/** Public Supabase project URL (Storage + API). */
export function supabaseProjectUrl(): string | null {
  return (
    trimmed(process.env.SUPABASE_URL) ??
    trimmed(process.env.NEXT_PUBLIC_SUPABASE_URL)
  );
}

/** Service-role key for server-side Storage uploads. Never expose to the client. */
export function supabaseServiceRoleKey(): string | null {
  return (
    trimmed(process.env.SUPABASE_SERVICE_ROLE_KEY) ??
    trimmed(process.env.SUPABASE_SECRET_KEY)
  );
}

export function supabaseProfileMediaBucket(): string {
  return (
    trimmed(process.env.SUPABASE_PROFILE_MEDIA_BUCKET) ?? "scl-profile-media"
  );
}

/**
 * Images an admin drops into an email. A separate bucket from profile media
 * because the retention rules differ: a capper's avatar can be replaced or
 * removed, while a picture already sitting in 136 inboxes must stay reachable
 * for as long as those emails exist.
 */
export function supabaseEmailMediaBucket(): string {
  return trimmed(process.env.SUPABASE_EMAIL_MEDIA_BUCKET) ?? "scl-email-media";
}

/**
 * Photos the owners attach to an ad-hoc social post. A separate bucket again,
 * and for the same reason: a post already on X keeps pointing at its image,
 * so these must outlive anything a capper or an admin may clear out.
 */
export function supabaseSocialMediaBucket(): string {
  return (
    trimmed(process.env.SUPABASE_SOCIAL_MEDIA_BUCKET) ?? "scl-social-media"
  );
}

/** New Supabase platform secret keys must not be sent as Bearer JWTs. */
export function usesSupabasePlatformSecretKey(key: string): boolean {
  return key.startsWith("sb_secret_");
}

/** `https://abcd.supabase.co` -> `abcd`. */
export function supabaseRefFromUrl(url: string): string | null {
  return /^https?:\/\/([a-z0-9]+)\.supabase\./i.exec(url.trim())?.[1] ?? null;
}

/**
 * Project ref carried inside a legacy `service_role` key.
 *
 * Those keys are JWTs whose payload names the project they belong to, so a key
 * pasted from the wrong project can be caught before it is ever sent. The newer
 * `sb_secret_...` keys are opaque and carry no ref - null means "can't tell",
 * never "mismatched".
 */
export function supabaseRefFromKey(key: string): string | null {
  if (usesSupabasePlatformSecretKey(key)) return null;
  const payload = key.split(".")[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    const ref =
      typeof claims === "object" && claims !== null
        ? (claims as { ref?: unknown }).ref
        : null;
    return typeof ref === "string" && ref ? ref : null;
  } catch {
    return null;
  }
}

/**
 * The URL and the key must name the same project.
 *
 * Pointing SUPABASE_URL at one project and the service-role key at another
 * fails as `Invalid JWT` / `Bucket not found` - indistinguishable from a
 * genuinely missing bucket, which is how one such mismatch was chased as a
 * storage problem while both projects had the bucket all along. Returns the two
 * refs only when both are known and they disagree.
 */
export function supabaseCredentialMismatch(): {
  urlRef: string;
  keyRef: string;
} | null {
  const url = supabaseProjectUrl();
  const key = supabaseServiceRoleKey();
  if (!url || !key) return null;

  const urlRef = supabaseRefFromUrl(url);
  const keyRef = supabaseRefFromKey(key);
  if (!urlRef || !keyRef || urlRef === keyRef) return null;

  return { urlRef, keyRef };
}

export function supabaseStorageConfigured(): boolean {
  return Boolean(supabaseProjectUrl() && supabaseServiceRoleKey());
}

export type SupabaseIntegrationStatus = {
  storage: boolean;
  url: boolean;
  serviceRole: boolean;
  bucket: string;
};

export function supabaseIntegrationStatus(): SupabaseIntegrationStatus {
  const url = supabaseProjectUrl();
  const serviceRole = supabaseServiceRoleKey();
  return {
    storage: Boolean(url && serviceRole),
    url: Boolean(url),
    serviceRole: Boolean(serviceRole),
    bucket: supabaseProfileMediaBucket(),
  };
}

/**
 * Normalize Prisma's runtime URL and derive its session URL from the same
 * Supabase pooler credential. Integration-provided aliases remain fallbacks.
 */
export function ensureSupabaseDatabaseEnvAliases(): void {
  const pooled =
    trimmed(process.env.DATABASE_URL) ??
    trimmed(process.env.POSTGRES_PRISMA_URL) ??
    trimmed(process.env.POSTGRES_URL);
  if (pooled) process.env.DATABASE_URL = withSclSchema(pooled);

  // Derive the migration/session connection from the validated runtime pooler.
  // This prevents a stale separately-stored DIRECT_URL from breaking builds
  // after a database credential rotation.
  const directFromPooler = pooled ? sessionUrlFromPooled(pooled) : null;
  const direct =
    directFromPooler ??
    trimmed(process.env.DIRECT_URL) ??
    trimmed(process.env.POSTGRES_URL_NON_POOLING);
  if (direct) process.env.DIRECT_URL = withSclSchema(direct);
}
