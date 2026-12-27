import type { AgentTool } from "../agent/tools.js";
import type { GoogleWorkspaceConnectorService } from "./service.js";
import {
  GOOGLE_CONNECTOR_TOOL_NAMES,
  type GoogleConnectorToolsOptions,
} from "./google-tool-shared.js";
import { createGmailConnectorTools } from "./gmail-tools.js";
import { createCalendarConnectorTools } from "./calendar-tools.js";

export { GOOGLE_CONNECTOR_TOOL_NAMES, type GoogleConnectorToolsOptions };
export { aggregateEmailRedactions as aggregateRedactions } from "../sentinel/email-filter.js";

export function createGoogleConnectorTools(
  connectors: GoogleWorkspaceConnectorService,
  options: GoogleConnectorToolsOptions = {},
): AgentTool[] {
  return [
    ...createGmailConnectorTools(connectors, options),
    ...createCalendarConnectorTools(connectors, options),
  ];
}
