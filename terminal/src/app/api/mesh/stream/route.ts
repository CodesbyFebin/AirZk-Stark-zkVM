import { mesh } from "@/lib/server/mesh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const encoder = new TextEncoder();
  let closed = false;
  let timer: ReturnType<typeof setInterval>;
  let expiry: ReturnType<typeof setTimeout>;
  const cleanup = () => {
    closed = true;
    clearInterval(timer);
    clearTimeout(expiry);
  };
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: any) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      send("snapshot", mesh.snapshot());
      timer = setInterval(() => send("tick", mesh.snapshot()), 2400);
      const stop = () => {
        if (closed) return;
        cleanup();
        try { controller.close(); } catch {}
      };
      // close after 10 minutes; the client EventSource reconnects
      expiry = setTimeout(stop, 600_000);
    },
    cancel: cleanup,
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-data-source": "simulated",
      connection: "keep-alive",
    },
  });
}
