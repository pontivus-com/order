import { request as httpsRequest } from "node:https";
import { startUatGateway, uatNetworkAddresses } from "../src/shell/uat-gateway.ts";

const requestGateway = (
  url: string,
  method = "GET",
  headers: Record<string, string> = {},
  body?: string,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> =>
  new Promise((resolve, reject) => {
    const request = httpsRequest(url, {
      method,
      headers,
      rejectUnauthorized: false, // Only the local generated self-signed certificate test is allowed to bypass trust.
    }, (response) => {
      let output = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => { output += chunk; });
      response.on("end", () => resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        body: output,
      }));
    });
    request.on("error", reject);
    request.end(body);
  });

const upstream = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  development: false,
  fetch(request) {
    if (new URL(request.url).pathname === "/connect") {
      return new Response(null, { status: 303, headers: {
        location: "/",
        "set-cookie": "pontivus_order_session=example; Path=/; HttpOnly; SameSite=Strict",
      } });
    }
    return Response.json({
      origin: request.headers.get("origin"),
      authorization: request.headers.get("authorization"),
      cookie: request.headers.get("cookie"),
    });
  },
});

const interfaces = uatNetworkAddresses();
let gateway: ReturnType<typeof startUatGateway> | null = null;
try {
  if (interfaces.length === 0) throw new Error("missing private IPv4 interface for VM gateway integration");
  const port = upstream.port;
  if (port === undefined) throw new Error("upstream did not acquire a port");
  const daemonOrigin = "http://127.0.0.1:" + port;
  gateway = startUatGateway(daemonOrigin, port, [interfaces[0]!]);
  const origin = gateway.origins[0]!;
  const connect = await requestGateway(origin + "/connect?token=test");
  const browser = await requestGateway(origin + "/api/work-items", "POST", {
    Origin: origin,
    Authorization: "Bearer must-be-stripped",
    Cookie: "pontivus_order_session=example",
    "Content-Type": "application/json",
  }, "{}");
  const browserBody: unknown = JSON.parse(browser.body);
  if (typeof browserBody !== "object" || browserBody === null ||
      !("origin" in browserBody) || !("authorization" in browserBody)) {
    throw new Error("invalid gateway integration response");
  }
  const rejected = await requestGateway(origin + "/api/work-items", "POST", { Origin: "https://evil.invalid" }, "{}");
  const cli = await requestGateway(origin + "/api/tick");
  process.stdout.write(JSON.stringify({
    connect: connect.status,
    secureCookie: String(connect.headers["set-cookie"]).includes("; Secure"),
    proxiedOrigin: browser.status === 200 && browserBody.origin === daemonOrigin,
    strippedBearer: browserBody.authorization === null,
    rejectedWrongOrigin: rejected.status,
    blockedCliApi: cli.status,
    tls: gateway.fingerprint.length > 10 && origin.startsWith("https://"),
  }) + "\n");
} finally {
  if (gateway !== null) await gateway.stop();
  await upstream.stop(true);
}
