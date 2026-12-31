/**
 * Hardened Space action child-process sandbox preamble: intrinsic capture,
 * network/module/process neutralization, global cleanup, and IPC sanitization.
 */
export const SPACE_ACTION_BOOTSTRAP_SANDBOX_SCRIPT = String.raw`
"use strict";
(() => {
  const jsonStringify = JSON.stringify;
  const jsonParse = JSON.parse;
  const objectAssign = Object.assign;
  const objectCreate = Object.create;
  const objectFreeze = Object.freeze;
  const objectDefineProperty = Object.defineProperty;
  const objectKeys = Object.keys;
  const objectGetOwnPropertyNames = Object.getOwnPropertyNames;
  const arrayIsArray = Array.isArray;
  const PromiseCtor = Promise;
  const promiseAllSettled = Promise.allSettled.bind(Promise);
  const promiseThen = Promise.prototype.then;
  const MapCtor = Map;
  const mapGet = Map.prototype.get;
  const mapSet = Map.prototype.set;
  const mapDelete = Map.prototype.delete;
  const SetCtor = Set;
  const setHas = Set.prototype.has;
  const setAdd = Set.prototype.add;
  const setDelete = Set.prototype.delete;
  const setForEach = Set.prototype.forEach;
  const setSizeGet = Object.getOwnPropertyDescriptor(Set.prototype, "size").get;
  const numberIsFinite = Number.isFinite;
  const DateCtor = Date;
  const dateToISOString = Date.prototype.toISOString;
  const ErrorCtor = Error;
  const SyntaxErrorCtor = SyntaxError;
  const FunctionCtor = Function;
  const StringCtor = String;

  const stdinStream = process.stdin;
  const stdoutWrite = process.stdout.write.bind(process.stdout);
  const stderrWrite = process.stderr.write.bind(process.stderr);
  const stdinPause = stdinStream.pause.bind(stdinStream);
  const stdinDestroy = stdinStream.destroy.bind(stdinStream);
  const processOn = process.on.bind(process);

  const Module = require("node:module");

  const blockedNetwork = () => {
    const err = new ErrorCtor("NETWORK_DISABLED: Direct network access is blocked inside Space actions");
    err.code = "NETWORK_DISABLED";
    throw err;
  };
  const blockedCjs = () => {
    const err = new ErrorCtor("BLOCKED_CJS: require is disabled inside Space actions");
    err.code = "BLOCKED_CJS";
    throw err;
  };

  const neutralizeProtoMethods = (proto) => {
    if (!proto) return;
    for (const key of objectGetOwnPropertyNames(proto)) {
      if (key === "constructor") continue;
      try {
        if (typeof proto[key] === "function") {
          objectDefineProperty(proto, key, {
            value: blockedNetwork,
            writable: false,
            configurable: false,
          });
        }
      } catch {}
    }
  };

  // Neutralize network primitives on built-in modules before locking module loaders.
  try {
    const net = require("node:net");
    net.connect = net.createConnection = net.createServer = blockedNetwork;
    if (net.Socket && net.Socket.prototype) {
      net.Socket.prototype.connect = blockedNetwork;
    }
    if (net.Server && net.Server.prototype) {
      net.Server.prototype.listen = blockedNetwork;
    }
  } catch {}
  try {
    const tls = require("node:tls");
    tls.connect = tls.createServer = blockedNetwork;
    if (tls.TLSSocket && tls.TLSSocket.prototype) {
      tls.TLSSocket.prototype.connect = blockedNetwork;
    }
    if (tls.Server && tls.Server.prototype) {
      tls.Server.prototype.listen = blockedNetwork;
    }
  } catch {}
  try {
    const http = require("node:http");
    http.request = http.get = http.createServer = blockedNetwork;
    if (http.Server && http.Server.prototype) {
      http.Server.prototype.listen = blockedNetwork;
    }
  } catch {}
  try {
    const https = require("node:https");
    https.request = https.get = https.createServer = blockedNetwork;
    if (https.Server && https.Server.prototype) {
      https.Server.prototype.listen = blockedNetwork;
    }
  } catch {}
  try {
    const http2 = require("node:http2");
    http2.connect = http2.createServer = http2.createSecureServer = blockedNetwork;
  } catch {}
  try {
    const dgram = require("node:dgram");
    dgram.createSocket = blockedNetwork;
    if (dgram.Socket && dgram.Socket.prototype) {
      neutralizeProtoMethods(dgram.Socket.prototype);
    }
    try {
      objectDefineProperty(dgram, "Socket", {
        value: blockedNetwork,
        writable: false,
        configurable: false,
      });
    } catch {
      dgram.Socket = blockedNetwork;
    }
  } catch {}
  try {
    const dns = require("node:dns");
    for (const k of objectKeys(dns)) {
      if (typeof dns[k] === "function" && k !== "Resolver") {
        try { dns[k] = blockedNetwork; } catch {}
      }
    }
    if (dns.Resolver && dns.Resolver.prototype) {
      neutralizeProtoMethods(dns.Resolver.prototype);
    }
    try { dns.Resolver = blockedNetwork; } catch {}
    if (dns.promises) {
      for (const k of objectKeys(dns.promises)) {
        if (typeof dns.promises[k] === "function" && k !== "Resolver") {
          try { dns.promises[k] = blockedNetwork; } catch {}
        }
      }
      if (dns.promises.Resolver && dns.promises.Resolver.prototype) {
        neutralizeProtoMethods(dns.promises.Resolver.prototype);
      }
      try { dns.promises.Resolver = blockedNetwork; } catch {}
    }
  } catch {}

  // Block BOTH ESM dynamic import() AND CJS require() for EVERY module.
  if (typeof Module.registerHooks === "function") {
    Module.registerHooks({
      resolve(specifier) {
        const err = new ErrorCtor("BLOCKED_MODULE:" + StringCtor(specifier));
        err.code = "BLOCKED_MODULE";
        throw err;
      },
    });
  }
  Module._load = () => {
    const err = new ErrorCtor("BLOCKED_CJS");
    err.code = "BLOCKED_CJS";
    throw err;
  };
  try {
    objectDefineProperty(Module, "registerHooks", {
      value: () => {
        const err = new ErrorCtor("BLOCKED_MODULE:registerHooks");
        err.code = "BLOCKED_MODULE";
        throw err;
      },
      writable: false,
      configurable: false,
    });
  } catch {}
  try { objectFreeze(Module); } catch {}

  for (const procKey of [
    "getBuiltinModule", "binding", "_linkedBinding", "dlopen",
    "kill", "abort", "exit", "reallyExit", "chdir",
  ]) {
    try {
      objectDefineProperty(process, procKey, {
        value: () => {
          const err = new ErrorCtor("PROCESS_API_BLOCKED: process." + procKey + " is disabled inside Space actions");
          err.code = "PROCESS_API_BLOCKED";
          throw err;
        },
        writable: false,
        configurable: false,
      });
    } catch {}
  }

  // Keep stdout strictly reserved for JSON-RPC frames.
  const formatLogArgs = (args) => {
    let out = "";
    for (let i = 0; i < args.length; i += 1) {
      if (i > 0) out += " ";
      const arg = args[i];
      if (typeof arg === "string") {
        out += arg;
      } else {
        try {
          out += jsonStringify(sanitizeForIpc(arg, new SetCtor(), 0));
        } catch {
          out += StringCtor(arg);
        }
      }
    }
    return out + "\n";
  };

  const writeStderrLog = (...args) => {
    try { stderrWrite(formatLogArgs(args)); } catch {}
  };
  const safeConsole = objectFreeze({
    log: writeStderrLog,
    info: writeStderrLog,
    debug: writeStderrLog,
    warn: writeStderrLog,
    error: writeStderrLog,
    dir: writeStderrLog,
    table: writeStderrLog,
  });
  try {
    objectDefineProperty(globalThis, "console", {
      value: safeConsole,
      writable: false,
      configurable: false,
    });
  } catch {}
  try {
    process.stdout.write = (...args) => {
      writeStderrLog(...args);
      return true;
    };
  } catch {}

  // Delete / undefine dangerous globals before executing Space action code.
  for (const globalKey of [
    "process", "fetch", "WebSocket", "XMLHttpRequest", "EventSource", "require",
  ]) {
    try {
      delete globalThis[globalKey];
    } catch {}
    if (globalKey in globalThis && globalThis[globalKey] !== undefined) {
      try {
        objectDefineProperty(globalThis, globalKey, {
          value: undefined,
          writable: false,
          configurable: false,
        });
      } catch {}
    }
  }

  const MAX_SANITIZE_DEPTH = 64;
  function sanitizeForIpc(value, seen, depth) {
    if (depth > MAX_SANITIZE_DEPTH) {
      const err = new ErrorCtor("SPACE_ACTION_RESULT_UNSERIALIZABLE: Maximum nesting depth exceeded");
      err.code = "SPACE_ACTION_RESULT_UNSERIALIZABLE";
      throw err;
    }
    if (value === null || value === undefined) return value;
    const t = typeof value;
    if (t === "string" || t === "boolean") return value;
    if (t === "number") return numberIsFinite(value) ? value : null;
    if (t === "bigint" || t === "function" || t === "symbol") {
      const err = new ErrorCtor("SPACE_ACTION_RESULT_UNSERIALIZABLE: Action values must be JSON-serializable");
      err.code = "SPACE_ACTION_RESULT_UNSERIALIZABLE";
      throw err;
    }
    if (value instanceof DateCtor) {
      return dateToISOString.call(value);
    }
    if (setHas.call(seen, value)) {
      const err = new ErrorCtor("SPACE_ACTION_RESULT_UNSERIALIZABLE: Circular reference detected");
      err.code = "SPACE_ACTION_RESULT_UNSERIALIZABLE";
      throw err;
    }
    setAdd.call(seen, value);
    try {
      if (arrayIsArray(value)) {
        const len = value.length;
        const out = new Array(len);
        for (let i = 0; i < len; i += 1) {
          const item = sanitizeForIpc(value[i], seen, depth + 1);
          out[i] = item === undefined ? null : item;
        }
        objectDefineProperty(out, "toJSON", { value: undefined, enumerable: false });
        return out;
      }
      const out = objectCreate(null);
      const keys = objectKeys(value);
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        if (k === "toJSON" || k === "__proto__") continue;
        const rawProp = value[k];
        if (rawProp === undefined || typeof rawProp === "function" || typeof rawProp === "symbol") {
          continue;
        }
        out[k] = sanitizeForIpc(rawProp, seen, depth + 1);
      }
      return out;
    } finally {
      setDelete.call(seen, value);
    }
  }
`;
