import { randomUUID } from "node:crypto";
import {
  MAX_SPACE_ACTION_INPUT_BYTES,
  SPACE_ACTION_NAME_RE,
  type SpaceActionInvokeResponse,
} from "@muse/shared";
import { spacesActions } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  SpaceActionExecutionError,
  runSpaceAction,
} from "./space-action-runner.js";
import type {
  InvokeSpaceActionInput,
  SpaceRuntimeContext,
} from "./space-runtime-contract.js";
import { findSpaceDefinitionRow } from "./space-runtime-definition.js";
import {
  formatActionError,
  isHtmlSpace,
  isRecord,
  mergeEmittedEvents,
  parseStoredActions,
  safeSerializeResult,
} from "./space-runtime-dto.js";

const BUILTIN_STATE_ACTIONS = new Set([
  "get_state",
  "set_state",
  "patch_state",
]);

async function runBuiltinStateAction(
  context: SpaceRuntimeContext,
  artifactId: string,
  actionName: string,
  input: Record<string, unknown>,
): Promise<{
  result: unknown;
  state: Record<string, unknown>;
  stateMutated: boolean;
  stateUpdatedAt: string | null;
}> {
  if (actionName === "get_state") {
    const current = await context.spaceStates.read(artifactId);
    return {
      result: current.state,
      state: current.state,
      stateMutated: false,
      stateUpdatedAt: current.updatedAt,
    };
  }

  if (actionName === "set_state") {
    let nextState: Record<string, unknown>;
    if ("state" in input) {
      if (!isRecord(input.state)) {
        throw new SpaceActionExecutionError(
          "INVALID_SPACE_STATE",
          "INVALID_SPACE_STATE: set_state requires input.state to be a plain JSON object",
        );
      }
      nextState = input.state;
    } else {
      nextState = input;
    }
    const written = await context.spaceStates.write(artifactId, nextState);
    return {
      result: written.state,
      state: written.state,
      stateMutated: true,
      stateUpdatedAt: written.updatedAt,
    };
  }

  // patch_state
  let patch: Record<string, unknown>;
  if ("patch" in input) {
    if (!isRecord(input.patch)) {
      throw new SpaceActionExecutionError(
        "INVALID_SPACE_STATE",
        "INVALID_SPACE_STATE: patch_state requires input.patch to be a plain JSON object",
      );
    }
    patch = input.patch;
  } else {
    patch = input;
  }
  const written = await context.spaceStates.patch(artifactId, patch);
  return {
    result: written.state,
    state: written.state,
    stateMutated: true,
    stateUpdatedAt: written.updatedAt,
  };
}

export async function invokeRuntimeAction(
  context: SpaceRuntimeContext,
  input: InvokeSpaceActionInput,
): Promise<SpaceActionInvokeResponse> {
  const artifact = context.artifacts.get(input.artifactId);
  const actionName = typeof input.action === "string" ? input.action.trim() : "";
  if (!actionName || !SPACE_ACTION_NAME_RE.test(actionName)) {
    throw new AppError(
      400,
      "INVALID_ACTION_NAME",
      `Invalid Space action name "${actionName}"`,
    );
  }

  const actionInput = input.input ?? {};
  if (!isRecord(actionInput)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Action input must be a plain JSON object",
    );
  }
  const inputJson = JSON.stringify(actionInput);
  if (Buffer.byteLength(inputJson, "utf8") > MAX_SPACE_ACTION_INPUT_BYTES) {
    throw new AppError(
      413,
      "SPACE_ACTION_INPUT_TOO_LARGE",
      `Action input exceeds maximum size of ${MAX_SPACE_ACTION_INPUT_BYTES} bytes`,
    );
  }

  const defRow = findSpaceDefinitionRow(context.db, artifact.id);
  const declaredActions = defRow ? parseStoredActions(defRow.actionsJson) : [];
  const customAction = declaredActions.find((item) => item.name === actionName);
  const isBuiltinFallback =
    !customAction && BUILTIN_STATE_ACTIONS.has(actionName);

  if (!customAction && !isBuiltinFallback) {
    throw new AppError(
      404,
      "SPACE_ACTION_NOT_FOUND",
      `Space action "${actionName}" was not found on Artifact ${artifact.id}`,
    );
  }
  if (isBuiltinFallback && !isHtmlSpace(artifact)) {
    throw new AppError(
      400,
      "SPACE_ACTION_NOT_SUPPORTED",
      `Built-in state action "${actionName}" is only supported on HTML Spaces`,
    );
  }

  const invocationId = randomUUID();
  const startedAt = Date.now();

  try {
    let finalResult: unknown;
    let finalState: Record<string, unknown> | undefined;

    if (customAction) {
      const outcome = await runSpaceAction({
        artifact,
        code: customAction.code,
        input: actionInput,
        spaceDb: context.spaceDb,
        spaceStates: context.spaceStates,
        sentinel: context.sentinel,
        tools: context.tools,
        llmGateway: context.llmGateway,
        models: context.models,
        usage: context.usage,
        threadId: input.threadId ?? artifact.threadId,
        runId: input.runId ?? null,
        timeoutMs: context.actionTimeoutMs,
        signal: input.signal,
      });
      finalResult = mergeEmittedEvents(outcome.result, outcome.emittedEvents);
      finalState = outcome.state;
    } else {
      const outcome = await runBuiltinStateAction(
        context,
        artifact.id,
        actionName,
        actionInput,
      );
      finalResult = outcome.result;
      finalState = outcome.state;
    }

    const durationMs = Math.max(0, Date.now() - startedAt);
    const createdAt = context.clock().getTime();
    const invokedAt = new Date(createdAt).toISOString();

    context.db
      .insert(spacesActions)
      .values({
        id: invocationId,
        artifactId: artifact.id,
        action: actionName,
        caller: input.caller,
        runId: input.runId ?? null,
        threadId: input.threadId ?? artifact.threadId,
        inputJson,
        resultJson: safeSerializeResult(finalResult),
        status: "ok",
        error: null,
        durationMs,
        createdAt,
      })
      .run();

    context.realtime?.broadcast({
      type: "space.action.invoked",
      artifactId: artifact.id,
      action: actionName,
      caller: input.caller,
      invocationId,
      input: actionInput,
      result: finalResult,
      ...(finalState !== undefined ? { state: finalState } : {}),
      invokedAt,
    });

    return {
      ok: true,
      artifactId: artifact.id,
      action: actionName,
      invocationId,
      result: finalResult,
      ...(finalState !== undefined ? { state: finalState } : {}),
      durationMs,
      invokedAt,
    };
  } catch (error) {
    const durationMs = Math.max(0, Date.now() - startedAt);
    const createdAt = context.clock().getTime();
    const invokedAt = new Date(createdAt).toISOString();
    const errorText = formatActionError(error);

    context.db
      .insert(spacesActions)
      .values({
        id: invocationId,
        artifactId: artifact.id,
        action: actionName,
        caller: input.caller,
        runId: input.runId ?? null,
        threadId: input.threadId ?? artifact.threadId,
        inputJson,
        resultJson: null,
        status: "error",
        error: errorText,
        durationMs,
        createdAt,
      })
      .run();

    if (
      error instanceof SpaceActionExecutionError &&
      error.stateMutated &&
      error.state !== undefined
    ) {
      context.realtime?.broadcast({
        type: "space.state.updated",
        artifactId: artifact.id,
        state: error.state,
        updatedAt: error.stateUpdatedAt ?? invokedAt,
      });
    }

    return {
      ok: false,
      artifactId: artifact.id,
      action: actionName,
      invocationId,
      result: null,
      error: errorText,
      durationMs,
      invokedAt,
    };
  }
}
