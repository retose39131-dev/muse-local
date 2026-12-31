/**
 * Space action child-process JSON-RPC bridge: frame channel, action compiler,
 * ctx RPC methods, init lifecycle, and stdin message loop.
 */
export const SPACE_ACTION_BOOTSTRAP_RPC_SCRIPT = String.raw`
  let channelToken = null;
  let nextRpcId = 1;
  const pending = new MapCtor();
  const inFlight = new SetCtor();
  let unhandledError = null;
  let started = false;

  processOn("unhandledRejection", (reason) => {
    if (!unhandledError) unhandledError = reason;
  });

  function sendFrame(payload) {
    const safePayload = sanitizeForIpc(payload, new SetCtor(), 0);
    const frame = objectCreate(null);
    frame.__muse_rpc = channelToken;
    objectAssign(frame, safePayload);
    stdoutWrite(jsonStringify(frame) + "\n");
  }

  function callRpc(method, args) {
    const id = nextRpcId++;
    const promise = new PromiseCtor((resolve, reject) => {
      mapSet.call(pending, id, { resolve, reject });
    });
    setAdd.call(inFlight, promise);
    const cleanup = () => { setDelete.call(inFlight, promise); };
    promiseThen.call(promise, cleanup, cleanup);
    sendFrame({ type: "rpc", id, method, args });
    return promise;
  }

  function compileAction(code) {
    const outerParams = [
      "fetch", "http", "https", "net", "tls", "dgram", "dns",
      "process", "require", "console",
    ];
    const outerArgs = [
      blockedNetwork,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      blockedCjs,
      safeConsole,
    ];
    const buildInner = (body) => {
      const factory = new FunctionCtor(
        ...outerParams,
        "\"use strict\";\nreturn async function (ctx, input) {\n" + body + "\n};",
      );
      return factory(...outerArgs);
    };
    const trimmed = StringCtor(code).trim();
    const exprCandidate = trimmed.replace(/;+\s*$/, "");
    if (exprCandidate.length > 0) {
      try {
        return buildInner("return (\n" + exprCandidate + "\n);");
      } catch (err) {
        if (!(err instanceof SyntaxErrorCtor)) throw err;
      }
    }
    return buildInner(StringCtor(code));
  }

  async function runInit(msg) {
    channelToken = msg.token;
    const artifactMeta = objectCreate(null);
    if (msg.artifact && typeof msg.artifact === "object") {
      objectAssign(artifactMeta, msg.artifact);
    }
    const ctx = objectFreeze({
      artifact: objectFreeze(artifactMeta),
      db: objectFreeze({
        query: (sql, params) => callRpc("db.query", { sql, params }),
        get: (sql, params) => callRpc("db.get", { sql, params }),
        run: (sql, params) => callRpc("db.run", { sql, params }),
        exec: (sql) => callRpc("db.exec", { sql }),
      }),
      state: objectFreeze({
        get: () => callRpc("state.get", {}),
        set: (state) => callRpc("state.set", { state }),
        patch: (patch) => callRpc("state.patch", { patch }),
      }),
      emit: (event, payload) => callRpc("emit", { event, payload }),
      tool: (name, params) => callRpc("tool", { name, params }),
      inference: (prompt, opts) => callRpc("inference", { prompt, opts }),
    });

    try {
      const fn = compileAction(msg.code);
      const inputObj = msg.input && typeof msg.input === "object" ? msg.input : {};
      let result = await fn(ctx, inputObj);
      if (typeof result === "function") {
        result = await result(ctx, inputObj);
      }
      while (setSizeGet.call(inFlight) > 0) {
        const snapshot = [];
        setForEach.call(inFlight, (p) => { snapshot[snapshot.length] = p; });
        await promiseAllSettled(snapshot);
      }
      if (unhandledError) {
        throw unhandledError;
      }
      const serializedResult =
        result === undefined ? null : sanitizeForIpc(result, new SetCtor(), 0);
      sendFrame({ type: "done", result: serializedResult });
    } catch (err) {
      let code = "SPACE_ACTION_ERROR";
      let message = "Space action failed";
      try {
        if (err && typeof err === "object" && typeof err.code === "string") {
          code = err.code;
        } else if (err && typeof err === "object" && typeof err.name === "string") {
          code = err.name;
        }
        message = err instanceof ErrorCtor ? (err.message || err.name) : StringCtor(err);
      } catch {}
      sendFrame({ type: "error", code, message });
    } finally {
      stdinPause();
      stdinDestroy();
    }
  }

  let stdinBuf = "";
  stdinStream.setEncoding("utf8");
  stdinStream.on("data", (chunk) => {
    stdinBuf += chunk;
    let nl = stdinBuf.indexOf("\n");
    while (nl !== -1) {
      const line = stdinBuf.slice(0, nl);
      stdinBuf = stdinBuf.slice(nl + 1);
      nl = stdinBuf.indexOf("\n");
      if (!line.trim()) continue;
      let msg;
      try {
        msg = jsonParse(line);
      } catch {
        continue;
      }
      if (msg.type === "init" && !started) {
        started = true;
        void runInit(msg);
      } else if (msg.type === "rpc_result") {
        const entry = mapGet.call(pending, msg.id);
        if (!entry) continue;
        mapDelete.call(pending, msg.id);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          const err = new ErrorCtor(msg.error || "RPC failed");
          if (typeof msg.code === "string") err.code = msg.code;
          entry.reject(err);
        }
      }
    }
  });
})();
`;
