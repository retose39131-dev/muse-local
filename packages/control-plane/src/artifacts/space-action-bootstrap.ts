import { SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT } from "./space-action-bootstrap-rpc.js";
import { SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT } from "./space-action-bootstrap-sandbox.js";

/**
 * Hardened child-process bootstrap executed under:
 *   `node --permission --no-addons --disable-proto=throw --max-old-space-size=64 -e`
 *
 * Captures all JS intrinsics and stdio IPC handles up front, neutralizes
 * network/module/process escape primitives, blocks BOTH ESM dynamic `import()`
 * (`Module.registerHooks`) and CJS `require()` (`Module._load`), deletes
 * sensitive globals, and exposes only the structured `ctx` RPC bridge.
 * The script is assembled from cohesive sandbox and RPC fragments so each
 * hardened section stays isolated while the runtime contract remains identical.
 */
export const SPACE_ACTION_BOOTSTRAP_SCRIPT = `${SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT}${SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT}`;
