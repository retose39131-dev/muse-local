import { describe, expect, it } from "vitest";
import {
  extractRichCards,
  parseRichMessage,
  parseRichCard,
  threadUpdateRequestSchema,
} from "../src/index.js";

describe("rich message cards", () => {
  it("parses text and all three structured card types in order", () => {
    const content = [
      "Here is the comparison:",
      "```muse-card",
      JSON.stringify({
        type: "comparison_table",
        title: "Flights",
        columns: ["Airline", "Price"],
        rows: [
          ["ANA", 820],
          ["JAL", "$790"],
        ],
      }),
      "```",
      "Next steps:",
      "```muse-card",
      JSON.stringify({
        type: "checklist",
        title: "Booking",
        items: [
          { label: "Pick dates", detail: "Compare weekday fares" },
          { label: "Confirm seat", done: true },
        ],
      }),
      "```",
      "```muse-card",
      JSON.stringify({
        type: "progress",
        title: "Trip readiness",
        progress: 65,
        note: "Flights shortlisted",
      }),
      "```",
    ].join("\n");

    const segments = parseRichMessage(content);
    expect(segments.map((segment) => segment.kind)).toEqual([
      "text",
      "card",
      "text",
      "card",
      "text",
      "card",
    ]);
    const cards = extractRichCards(content);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toMatchObject({
      type: "comparison_table",
      rows: [
        ["ANA", "820"],
        ["JAL", "$790"],
      ],
    });
    expect(cards[1]).toMatchObject({
      type: "checklist",
      items: [{ label: "Pick dates" }, { label: "Confirm seat", done: true }],
    });
    expect(cards[2]).toMatchObject({
      type: "progress",
      title: "Trip readiness",
      progress: 65,
    });
  });

  it("keeps malformed or incomplete card blocks as readable text", () => {
    const broken = "Intro\n```muse-card\n{not json}\n```";
    const segments = parseRichMessage(broken);
    expect(segments).toEqual([{ kind: "text", text: broken }]);

    const streaming = "Intro\n```muse-card\n{\"type\":\"progress\"";
    expect(parseRichMessage(streaming)).toEqual([
      { kind: "text", text: streaming },
    ]);
    expect(extractRichCards(streaming)).toEqual([]);
  });

  it("normalizes common card type aliases and rejects invalid payloads", () => {
    expect(
      parseRichCard({
        type: "table",
        columns: ["A"],
        rows: [["1"]],
      }),
    ).toMatchObject({ type: "comparison_table" });
    expect(
      parseRichCard({ type: "progress", title: "Done", progress: 140 }),
    ).toBeNull();
    expect(parseRichCard({ type: "unknown" })).toBeNull();
  });

  it("validates Side Chat update payloads", () => {
    expect(threadUpdateRequestSchema.safeParse({ title: "Trip" }).success).toBe(
      true,
    );
    expect(threadUpdateRequestSchema.safeParse({ pinned: true }).success).toBe(
      true,
    );
    expect(threadUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(
      threadUpdateRequestSchema.safeParse({ title: "   " }).success,
    ).toBe(false);
  });
});
