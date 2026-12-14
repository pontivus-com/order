import { spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";

export const isPrivateUatAddress = (address: string): boolean => {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [first, second] = octets;
  return (
    first === 10 ||
    (first === 172 && second! >= 16 && second! <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  );
};

export const uatNetworkAddresses = (): readonly string[] => {
  const result = new Set<string>();
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal && isPrivateUatAddress(entry.address)) result.add(entry.address);
    }
  }
  return [...result].sort();
};

const proxyUatRequest = async (
  request: Request,
  address: string,
  port: number,
  daemonOrigin: string,
): Promise<Response> => {
  const externalOrigin = "https://" + address + ":" + port;
  const incoming = new URL(request.url);
  if (incoming.origin !== externalOrigin) return new Response("Unknown UAT host", { status: 421 });
  if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    return new Response("Unsupported method", { status: 405 });
  }
  if (incoming.pathname === "/api/auth/connect-token" || incoming.pathname === "/api/tick") {
    return new Response("CLI-only endpoint", { status: 403 });
  }
  const browserOrigin = request.headers.get("origin");
  if (browserOrigin !== null && browserOrigin !== externalOrigin) {
    return new Response("UAT Origin rejected", { status: 403 });
  }
  if (!["GET", "HEAD"].includes(request.method) && browserOrigin !== externalOrigin) {
    return new Response("UAT Origin required", { status: 403 });
  }
  const headers = new Headers(request.headers);
  for (const name of [
    "host",
    "authorization",
    "origin",
    "referer",
    "connection",
    "transfer-encoding",
    "content-length",
    "forwarded",
    "proxy-authorization",
    "x-forwarded-host",
    "x-forwarded-for",
    "x-forwarded-proto",
  ])
    headers.delete(name);
  if (!["GET", "HEAD"].includes(request.method)) headers.set("Origin", daemonOrigin);
  try {
    const body = ["GET", "HEAD"].includes(request.method) ? undefined : new Uint8Array(await request.arrayBuffer());
    const upstream = await fetch(daemonOrigin + incoming.pathname + incoming.search, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
    });
    const outgoing = new Headers(upstream.headers);
    for (const name of ["connection", "transfer-encoding", "content-length", "content-encoding"]) outgoing.delete(name);
    const cookie = outgoing.get("set-cookie");
    if (cookie !== null && !/(?:^|;)\s*secure(?:;|$)/i.test(cookie)) outgoing.set("set-cookie", cookie + "; Secure");
    outgoing.set("Referrer-Policy", "no-referrer");
    if (incoming.pathname === "/connect") outgoing.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers: outgoing });
  } catch {
    return new Response("Order daemon unavailable", { status: 502 });
  }
};

export const startUatGateway = (daemonOrigin: string, port: number, addresses: readonly string[]) => {
  if (addresses.length === 0 || addresses.some((address) => !isPrivateUatAddress(address))) {
    throw new TypeError("Order remote UAT requires a non-loopback private IPv4 interface");
  }
  const temporaryRoot = mkdtempSync(join(tmpdir(), "pontivus-order-uat-"));
  const certificatePath = join(temporaryRoot, "certificate.pem");
  const keyPath = join(temporaryRoot, "private-key.pem");
  const servers: Bun.Server<unknown>[] = [];
  try {
    const generated = spawnSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:P-256",
        "-nodes",
        "-sha256",
        "-days",
        "1",
        "-keyout",
        keyPath,
        "-out",
        certificatePath,
        "-subj",
        "/CN=Order UAT",
        "-addext",
        "subjectAltName=" + addresses.map((address) => "IP:" + address).join(","),
      ],
      { encoding: "utf8", timeout: 15_000, stdio: ["ignore", "ignore", "pipe"] },
    );
    if (generated.error || generated.status !== 0) {
      throw new TypeError(
        "Order remote UAT requires OpenSSL certificate generation: " +
          (generated.error?.message ?? generated.stderr.trim() ?? "failed"),
      );
    }
    const certificate = readFileSync(certificatePath);
    const key = readFileSync(keyPath);
    const fingerprint = new X509Certificate(certificate).fingerprint256;
    for (const address of addresses) {
      servers.push(
        Bun.serve({
          hostname: address,
          port,
          development: false,
          tls: { key, cert: certificate, minVersion: "TLSv1.2" },
          fetch: (request) => proxyUatRequest(request, address, port, daemonOrigin),
        }),
      );
    }
    return {
      origins: addresses.map((address) => "https://" + address + ":" + port),
      fingerprint,
      stop: async (): Promise<void> => {
        try {
          await Promise.all(servers.map((server) => server.stop(true)));
        } finally {
          rmSync(temporaryRoot, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    for (const server of servers) server.stop(true);
    rmSync(temporaryRoot, { recursive: true, force: true });
    throw error;
  }
};
