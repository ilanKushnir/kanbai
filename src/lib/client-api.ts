"use client";

/** Thin fetch wrapper for the internal API: throws on non-2xx with the server message. */
export async function api<T = unknown>(
  path: string,
  options?: { method?: string; body?: unknown },
): Promise<T> {
  const res = await fetch(path, {
    method: options?.method ?? (options?.body ? "POST" : "GET"),
    headers: options?.body ? { "content-type": "application/json" } : undefined,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  }).catch(() => {
    throw new Error("Can't reach KanbAi. Check your connection and try again.");
  });
  const text = await res.text();
  let data: { error?: { message?: string } } = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // An HTML page from something in front of the app, not an answer from it.
    throw new Error(`KanbAi isn't answering right now (${res.status}). Try again in a moment.`);
  }
  if (!res.ok) {
    throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}
