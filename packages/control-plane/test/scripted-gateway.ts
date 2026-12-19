import type {
  LlmEmbedRequest,
  LlmEmbedResult,
  LlmGateway,
  LlmStreamEvent,
  LlmStreamRequest,
  LlmToolCall,
  LlmUsage,
} from "../src/llm/gateway.js";

export type ScriptedStream = (
  request: LlmStreamRequest,
) => AsyncIterable<LlmStreamEvent>;

export function toolCallEvent(
  toolCallId: string,
  toolName: string,
  input: unknown,
): LlmStreamEvent {
  return { type: "tool-call", toolCallId, toolName, input };
}

export function streamToolCalls(
  calls: Array<{ id: string; name: string; input: unknown }>,
  options: {
    text?: string;
    usage?: LlmUsage;
    finishReason?: string;
  } = {},
): ScriptedStream {
  return async function* (request) {
    if (request.signal?.aborted) throw createAbortError();
    if (options.text) {
      yield { type: "text-delta", text: options.text };
    }
    for (const call of calls) {
      if (request.signal?.aborted) throw createAbortError();
      yield {
        type: "tool-call",
        toolCallId: call.id,
        toolName: call.name,
        input: call.input,
      };
    }
    yield {
      type: "done",
      usage: options.usage ?? { inputTokens: 10, outputTokens: 4 },
      finishReason: options.finishReason ?? "tool-calls",
    };
  };
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export async function waitWithAbort(
  promise: Promise<unknown>,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (!signal) {
    await promise;
    return;
  }
  if (signal.aborted) throw createAbortError();
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export function streamText(
  chunks: string[],
  options: {
    usage?: LlmUsage;
    onFinish?: () => void;
    waitBeforeFinish?: Promise<unknown>;
  } = {},
): ScriptedStream {
  return async function* (request) {
    for (const chunk of chunks) {
      if (request.signal?.aborted) throw createAbortError();
      yield { type: "text-delta", text: chunk };
    }
    if (options.waitBeforeFinish) {
      await waitWithAbort(options.waitBeforeFinish, request.signal);
    }
    if (request.signal?.aborted) throw createAbortError();
    options.onFinish?.();
    yield {
      type: "done",
      usage: options.usage ?? { inputTokens: 12, outputTokens: 8 },
      finishReason: "stop",
    };
  };
}

export function hangingStream(
  initialChunks: string[],
  onStarted?: () => void,
): ScriptedStream {
  return async function* (request) {
    for (const chunk of initialChunks) {
      if (request.signal?.aborted) throw createAbortError();
      yield { type: "text-delta", text: chunk };
    }
    onStarted?.();
    await new Promise<void>((_, reject) => {
      if (request.signal?.aborted) {
        reject(createAbortError());
        return;
      }
      request.signal?.addEventListener(
        "abort",
        () => reject(createAbortError()),
        { once: true },
      );
    });
  };
}

export class ScriptedLlmGateway implements LlmGateway {
  /** Primary reasoning/vision stream requests (excludes background memory calls). */
  readonly requests: LlmStreamRequest[] = [];
  /** Background Memory distillation stream requests. */
  readonly memoryRequests: LlmStreamRequest[] = [];
  /** Background Activity summary/title stream requests. */
  readonly summaryRequests: LlmStreamRequest[] = [];
  /** Optional cloud embedding requests. */
  readonly embedRequests: LlmEmbedRequest[] = [];
  private readonly queue: ScriptedStream[] = [];
  private readonly memoryQueue: ScriptedStream[] = [];
  private readonly summaryQueue: ScriptedStream[] = [];
  private readonly defaultStream: ScriptedStream;
  private readonly defaultMemoryStream: ScriptedStream = streamText(["[]"]);
  private readonly defaultSummaryStream: ScriptedStream = async function* () {
    // Empty summary stream keeps deterministic heuristic fallbacks in tests.
  };
  private embedHandler:
    | ((
        request: LlmEmbedRequest,
      ) => Promise<number[] | LlmEmbedResult> | number[] | LlmEmbedResult)
    | null = null;

  constructor(defaultStream?: ScriptedStream) {
    this.defaultStream =
      defaultStream ?? streamText(["Hello", " from", " Muse."]);
  }

  enqueue(stream: ScriptedStream): void {
    this.queue.push(stream);
  }

  enqueueMemory(stream: ScriptedStream): void {
    this.memoryQueue.push(stream);
  }

  enqueueSummary(stream: ScriptedStream): void {
    this.summaryQueue.push(stream);
  }

  setEmbedHandler(
    handler: (
      request: LlmEmbedRequest,
    ) => Promise<number[] | LlmEmbedResult> | number[] | LlmEmbedResult,
  ): void {
    this.embedHandler = handler;
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent> {
    const isSummaryRequest =
      request.purpose === "activity_summary" ||
      request.messages.some(
        (message) =>
          message.role === "system" &&
          message.content.includes("Activity summary"),
      );
    if (isSummaryRequest) {
      this.summaryRequests.push(request);
      const handler = this.summaryQueue.shift() ?? this.defaultSummaryStream;
      yield* handler(request);
      return;
    }
    if (request.role === "memory") {
      this.memoryRequests.push(request);
      const handler = this.memoryQueue.shift() ?? this.defaultMemoryStream;
      yield* handler(request);
      return;
    }
    this.requests.push(request);
    const handler = this.queue.shift() ?? this.defaultStream;
    yield* handler(request);
  }

  async embed(request: LlmEmbedRequest): Promise<number[] | LlmEmbedResult> {
    this.embedRequests.push(request);
    if (!this.embedHandler) {
      throw new Error("No embedding handler configured on ScriptedLlmGateway");
    }
    return await this.embedHandler(request);
  }
}


export function toolCallStream(
  calls: LlmToolCall[],
  options: {
    chunks?: string[];
    usage?: LlmUsage;
  } = {},
): ScriptedStream {
  return async function* (request) {
    for (const chunk of options.chunks ?? []) {
      if (request.signal?.aborted) throw createAbortError();
      if (chunk.length > 0) yield { type: "text-delta", text: chunk };
    }
    for (const call of calls) {
      if (request.signal?.aborted) throw createAbortError();
      yield {
        type: "tool-call",
        toolCallId: call.id,
        toolName: call.name,
        input: call.arguments,
      };
    }
    if (request.signal?.aborted) throw createAbortError();
    yield {
      type: "done",
      usage: options.usage ?? { inputTokens: 10, outputTokens: 5 },
      finishReason: "tool-calls",
    };
  };
}
