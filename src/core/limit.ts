// A small fixed-window limiter, kept in memory. On serverless hosting each instance has its own
// memory, so this is a best-effort brake on runaway use, not a hard quota.

export type Limiter = { take: (key: string, now?: number) => { ok: boolean; retryAfter: number } };

export function limiter(max: number, windowMs: number, maxKeys = 5000): Limiter {
  const hits = new Map<string, { start: number; count: number }>();
  return {
    take(key, now = Date.now()) {
      const h = hits.get(key);
      if (!h || now - h.start >= windowMs) {
        if (hits.size >= maxKeys) hits.clear(); // never grow without bound
        hits.set(key, { start: now, count: 1 });
        return { ok: true, retryAfter: 0 };
      }
      if (h.count >= max) return { ok: false, retryAfter: Math.ceil((h.start + windowMs - now) / 1000) };
      h.count++;
      return { ok: true, retryAfter: 0 };
    },
  };
}

export function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
