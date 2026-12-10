"use client";
// Client API helper — matches the uploaded terminal's `api(action, args)` contract,
// pointed at the real Next.js backend on the same origin.
export async function api<T = any>(action: string, args: any = {}): Promise<T> {
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json.error || `Request failed (${res.status})`);
  return json.data as T;
}

export const hex = (n: number) => {
  let s = "";
  const c = "0123456789abcdef";
  for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * 16)];
  return s;
};
