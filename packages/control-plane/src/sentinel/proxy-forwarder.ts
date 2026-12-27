import http, { type ServerResponse } from "node:http";
import https from "node:https";
import net from "node:net";
import { normalizeHost } from "./host-match.js";
import type { SentinelClientKind } from "./policy.js";
import {
  filterResponseHeaders,
  normalizeOutgoingHeaders,
  sendJsonResponse,
  type HeaderMap,
} from "./proxy-headers.js";

export interface SentinelProxyUpstreamTlsOptions {
  ca?: string | Buffer | Array<string | Buffer>;
  rejectUnauthorized?: boolean;
}

export interface EffectiveProxyRequest {
  url: URL;
  method: string;
  headers: HeaderMap;
  body: Buffer;
  client: SentinelClientKind;
}

export interface ProxyForwarderOptions {
  upstreamTls: SentinelProxyUpstreamTlsOptions;
  isClosing: () => boolean;
}

export class ProxyForwarder {
  private readonly upstreamTls: SentinelProxyUpstreamTlsOptions;
  private readonly isClosing: () => boolean;

  constructor(options: ProxyForwarderOptions) {
    this.upstreamTls = options.upstreamTls;
    this.isClosing = options.isClosing;
  }

  async forwardHttp(input: {
    res: ServerResponse;
    request: EffectiveProxyRequest;
    headers: HeaderMap;
  }): Promise<void> {
    const { res } = input;
    if (this.isClosing()) {
      sendJsonResponse(res, 503, {
        error: {
          code: "SENTINEL_CLOSING",
          message: "Sentinel proxy is shutting down",
        },
      });
      return;
    }
    const url = input.request.url;
    const method = input.request.method.toUpperCase();
    const host = normalizeHost(url.hostname);
    const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
    const headers = normalizeOutgoingHeaders(
      input.headers,
      method,
      input.request.body.length,
      url,
    );
    const requestOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: host,
      port,
      method,
      path: `${url.pathname}${url.search}`,
      headers,
      ...(url.protocol === "https:"
        ? {
            ...(this.upstreamTls.ca !== undefined
              ? { ca: this.upstreamTls.ca }
              : {}),
            rejectUnauthorized: this.upstreamTls.rejectUnauthorized ?? true,
            ...(net.isIP(host) === 0 ? { servername: host } : {}),
          }
        : {}),
    };
    const requestFn = url.protocol === "https:" ? https.request : http.request;
    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      const upstreamRequest = requestFn(requestOptions, (upstreamResponse) => {
        const statusCode = upstreamResponse.statusCode ?? 502;
        try {
          res.statusCode = statusCode;
          const responseHeaders = filterResponseHeaders(
            upstreamResponse.headers,
          );
          for (const [key, value] of Object.entries(responseHeaders)) {
            if (value !== undefined) res.setHeader(key, value);
          }
          upstreamResponse.on("error", () => {
            if (!res.writableEnded) res.destroy();
            finish();
          });
          upstreamResponse.on("end", finish);
          upstreamResponse.pipe(res);
        } catch {
          if (!res.writableEnded) res.destroy();
          finish();
        }
      });
      upstreamRequest.setTimeout(30_000, () => {
        upstreamRequest.destroy(new Error("Upstream request timed out"));
      });
      upstreamRequest.on("error", (error) => {
        if (!res.headersSent) {
          sendJsonResponse(res, 502, {
            error: {
              code: "SENTINEL_UPSTREAM_ERROR",
              message: error.message,
            },
          });
        } else if (!res.writableEnded) {
          res.destroy();
        }
        finish();
      });
      res.on("close", finish);
      upstreamRequest.end(input.request.body);
    });
  }
}
