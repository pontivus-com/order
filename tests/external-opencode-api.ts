import { spyOn } from "bun:test";

export const mockExternalOpenCodeApi = (sdkTmp: string, model: () => string, reply: (turn: number, context: { workspace: string; prompt: string }) => unknown | Promise<unknown>) => {
  let session = 0;
  const sessions = new Map<string, { permissions: unknown[]; promptId: string; prompt: string; workspace: string; turn: number }>();
  const mock = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init), path = new URL(request.url).pathname, method = request.method;
    const route = `${method} ${path.replace(/\/api\/session\/[^/]+/, "/api/session/:id")}`;
    const state = sessions.get(path.split("/")[3] ?? "");
    switch (route) {
      case "GET /api/info": return Response.json({ version: "2.4.4", pid: 1, urls: [], paths: { tmp: sdkTmp } });
      case "GET /api/integration": return Response.json({ data: [{ id: "opencode", name: "OpenCode" }] });
      case "GET /api/integration/opencode": return Response.json({ data: { id: "opencode", name: "OpenCode", methods: [], connections: [{ type: "credential", id: "fixture-account", label: "Fixture", method: "oauth" }] } });
      case "GET /api/plugin": return Response.json({ data: [{ source: { type: "builtin" }, features: {}, state: { status: "active" } }] });
      case "GET /api/model": return Response.json({ data: ["old-model", "new-model"].map(id => ({ id, modelID: id, providerID: "fixture", name: id, capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 }, cost: [], status: "active", enabled: true, limit: { context: 1024, output: 128 } })) });
      case "GET /api/skill": case "GET /api/mcp": return Response.json({ data: [] });
      case "GET /api/event": return new Response("", { headers: { "content-type": "text/event-stream" } });
      case "POST /api/session": { const body = await request.json().catch(() => ({})) as { location?: { directory?: string }; directory?: string };
        const id = `fixture-session-${++session}`; sessions.set(id, { workspace: new URL(request.url).searchParams.get("directory") ?? body.location?.directory ?? body.directory ?? "", permissions: [], promptId: "", prompt: "", turn: 0 }); return Response.json({ data: { id } }); }
      case "POST /api/session/:id/model": return new Response(null, { status: 204 });
      case "PATCH /api/session/:id": state!.permissions = (await request.json()).permissions; return new Response(null, { status: 204 });
      case "GET /api/session/:id": return Response.json({ data: { id: path.split("/")[3], model: { providerID: "fixture", id: model() }, permissions: state!.permissions, time: { idle: state!.turn }, ...(state!.turn > 0 ? { outcome: "succeeded" } : {}) } });
      case "POST /api/session/:id/prompt": { const body = await request.json(); state!.promptId = body.id; state!.prompt = body.text; state!.turn++; return Response.json({ data: { id: state!.promptId } }); }
      case "GET /api/session/:id/context": return Response.json({ data: [{ type: "user", id: state!.promptId }, { type: "assistant", id: `reply-${state!.turn}`, model: { providerID: "fixture", id: model() }, content: [{ type: "text", text: JSON.stringify(await reply(state!.turn, { workspace: state!.workspace, prompt: state!.prompt })) }] }] });
      case "POST /api/session/:id/interrupt": return new Response(null, { status: 204 });
      default: throw new Error(`Unexpected external request: ${route}`);
    }
  }, { preconnect: () => { throw new Error("Unexpected external preconnect"); } }));
  return () => mock.mockRestore();
};
