export type SlashCommandName =
  | "status"
  | "compact"
  | "clear"
  | "usage"
  | "stop"
  | "latest"
  | "activity";

export type SlashCommandCategory = "Session" | "View";

export interface SlashCommandDefinition {
  name: SlashCommandName;
  command: `/${SlashCommandName}`;
  argsHint: string | null;
  category: SlashCommandCategory;
  description: string;
}

/**
 * The seven Muse-compatible chat composer slash commands, in menu order.
 */
export const SLASH_COMMANDS: readonly SlashCommandDefinition[] = [
  {
    name: "status",
    command: "/status",
    argsHint: null,
    category: "Session",
    description: "Show current session status",
  },
  {
    name: "compact",
    command: "/compact",
    argsHint: null,
    category: "Session",
    description: "Compact conversation context",
  },
  {
    name: "clear",
    command: "/clear",
    argsHint: null,
    category: "Session",
    description: "Start a fresh context on the next message",
  },
  {
    name: "usage",
    command: "/usage",
    argsHint: "on | off",
    category: "Session",
    description: "Toggle usage display",
  },
  {
    name: "stop",
    command: "/stop",
    argsHint: null,
    category: "Session",
    description: "Stop the current response",
  },
  {
    name: "latest",
    command: "/latest",
    argsHint: null,
    category: "Session",
    description: "Jump back to the latest transcript view",
  },
  {
    name: "activity",
    command: "/activity",
    argsHint: null,
    category: "View",
    description: "Open the Activity panel",
  },
];

const DEFINITIONS_BY_NAME = new Map(
  SLASH_COMMANDS.map((definition) => [definition.name, definition]),
);

/**
 * Returns matching commands while the composer holds a bare slash prefix
 * (`/`, `/co`, `/status`). Once arguments or non-prefix text appear the menu
 * closes.
 */
export function matchSlashCommands(input: string): SlashCommandDefinition[] {
  const match = /^\/([a-zA-Z-]*)$/.exec(input);
  if (!match) return [];
  const query = (match[1] ?? "").toLowerCase();
  return SLASH_COMMANDS.filter((definition) =>
    definition.name.startsWith(query),
  );
}

export type ParsedSlashInput =
  | { type: "message" }
  | {
      type: "command";
      name: Exclude<SlashCommandName, "usage">;
      command: string;
    }
  | { type: "usage"; enabled: boolean }
  | { type: "invalid-usage"; raw: string }
  | { type: "invalid-args"; command: string; raw: string }
  | { type: "unknown"; name: string; raw: string };

/**
 * Classifies composer input for submission. Non-slash input is a normal chat
 * message; slash input never falls through to the LLM.
 */
export function parseSlashInput(input: string): ParsedSlashInput {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return { type: "message" };
  const withoutSlash = trimmed.slice(1);
  const match = /^([^\s]+)(?:\s+([\s\S]*))?$/.exec(withoutSlash);
  const name = (match?.[1] ?? "").toLowerCase();
  const args = (match?.[2] ?? "").trim();
  const definition = DEFINITIONS_BY_NAME.get(name as SlashCommandName);
  if (!definition) {
    return { type: "unknown", name, raw: trimmed };
  }
  if (definition.name === "usage") {
    if (!args) return { type: "invalid-usage", raw: trimmed };
    const normalized = args.toLowerCase();
    if (normalized === "on" || normalized === "off") {
      return { type: "usage", enabled: normalized === "on" };
    }
    return { type: "invalid-usage", raw: trimmed };
  }
  if (args.length > 0) {
    return { type: "invalid-args", command: definition.command, raw: trimmed };
  }
  return {
    type: "command",
    name: definition.name as Exclude<SlashCommandName, "usage">,
    command: definition.command,
  };
}

export function slashCommandDescriptionKey(name: SlashCommandName): string {
  switch (name) {
    case "status":
      return "Show current session status";
    case "compact":
      return "Compact conversation context";
    case "clear":
      return "Start a fresh context on the next message";
    case "usage":
      return "Toggle usage display";
    case "stop":
      return "Stop the current response";
    case "latest":
      return "Jump back to the latest transcript view";
    case "activity":
      return "Open the Activity panel";
  }
}

export function slashCommandCategoryKey(name: SlashCommandName): string {
  if (name === "activity") {
    return "View";
  }
  return "Session";
}
