import { asRecord, asString, type GoogleTransport } from "./google-transport.js";
import {
  buildGmailRawMessage,
  normalizeGmailDetail,
  normalizeGmailSummary,
  type GmailMessageDetail,
  type GmailMessagePayloadInput,
  type GmailMessageSummary,
} from "./google-mime.js";

export class GmailApi {
  constructor(private readonly transport: GoogleTransport) {}

  private path(path: string): string {
    return this.transport.baseUrl(
      this.transport.endpoints.gmailBaseUrl,
      path,
    );
  }

  async listMessages(
    accessToken: string,
    input: { query?: string; maxResults: number },
    signal?: AbortSignal,
  ): Promise<GmailMessageSummary[]> {
    const params = new URLSearchParams({
      maxResults: String(input.maxResults),
    });
    if (input.query?.trim()) params.set("q", input.query.trim());
    const list = await this.transport.request<Record<string, unknown>>({
      url: this.path(`/messages?${params.toString()}`),
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Gmail list messages",
      signal,
    });
    const messages = Array.isArray(list.messages) ? list.messages : [];
    const ids = messages
      .map((entry) => asString(asRecord(entry).id))
      .filter((id): id is string => Boolean(id))
      .slice(0, input.maxResults);
    return Promise.all(
      ids.map(async (id) => {
        const detail = await this.transport.request<Record<string, unknown>>({
          url: this.path(
            `/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
          ),
          headers: { authorization: `Bearer ${accessToken}` },
          context: "Gmail message metadata",
          signal,
        });
        return normalizeGmailSummary(detail);
      }),
    );
  }

  async getMessage(
    accessToken: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<GmailMessageDetail> {
    const payload = await this.transport.request<Record<string, unknown>>({
      url: this.path(
        `/messages/${encodeURIComponent(messageId)}?format=full`,
      ),
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Gmail get message",
      signal,
    });
    return normalizeGmailDetail(payload);
  }

  async createDraft(
    accessToken: string,
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const raw = buildGmailRawMessage(input);
    return this.transport.request<Record<string, unknown>>({
      url: this.path("/drafts"),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ message: { raw } }),
      context: "Gmail create draft",
      signal,
    });
  }

  async sendMessage(
    accessToken: string,
    input: GmailMessagePayloadInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const raw = buildGmailRawMessage(input);
    return this.transport.request<Record<string, unknown>>({
      url: this.path("/messages/send"),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ raw }),
      context: "Gmail send message",
      signal,
    });
  }

  async modifyMessage(
    accessToken: string,
    input: {
      messageId: string;
      addLabelIds?: string[];
      removeLabelIds?: string[];
    },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    return this.transport.request<Record<string, unknown>>({
      url: this.path(
        `/messages/${encodeURIComponent(input.messageId)}/modify`,
      ),
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        ...(input.addLabelIds ? { addLabelIds: input.addLabelIds } : {}),
        ...(input.removeLabelIds
          ? { removeLabelIds: input.removeLabelIds }
          : {}),
      }),
      context: "Gmail modify message",
      signal,
    });
  }

  async deleteMessage(
    accessToken: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.transport.request<Record<string, unknown>>({
      url: this.path(`/messages/${encodeURIComponent(messageId)}`),
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}` },
      context: "Gmail delete message",
      signal,
    });
  }
}
