/**
 * Shared Sandbox contracts. RPC schemas and envelopes live in sandbox-rpc.ts,
 * while browser and accessibility DTOs live in sandbox-browser-types.ts.
 * Re-export both so @muse/shared keeps one stable public surface.
 */
export * from "./sandbox-browser-types.js";
export * from "./sandbox-rpc.js";
