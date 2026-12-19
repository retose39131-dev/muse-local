import type { Server as HttpServer } from "node:http";
import { serve } from "@hono/node-server";
import { z } from "zod";
import { attachControlPlaneWebSocket, createControlPlane } from "../src/app.ts";
import type { AgentTool } from "../src/agent/tools.ts";
import type {
  LlmGateway,
  LlmStreamEvent,
  LlmStreamRequest,
} from "../src/llm/gateway.ts";

function abortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForAbort(signal?: AbortSignal): Promise<never> {
  return new Promise<never>((_, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    signal?.addEventListener("abort", () => reject(abortError()), {
      once: true,
    });
  });
}

class DeterministicE2eGateway implements LlmGateway {
  async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent> {
    const firstMessage = request.messages[0];
    if (
      firstMessage?.role === "system" &&
      firstMessage.content.includes("concise Chinese title")
    ) {
      yield { type: "text-delta", text: "东京行程" };
      yield {
        type: "done",
        usage: { inputTokens: 12, outputTokens: 4 },
        finishReason: "stop",
      };
      return;
    }
    const lastUser =
      [...request.messages].reverse().find((message) => message.role === "user")
        ?.content ?? "";
    const lastMessage = request.messages[request.messages.length - 1];

    // Ticket 21 UI flows: real reasoning capture and hidden empty model turns
    if (/reasoning detail|思维链详情/i.test(lastUser)) {
      yield { type: "reasoning-delta", text: "先核对 Nodeseek 签到状态与抽奖结果。" };
      yield { type: "reasoning-delta", text: "\n再整理给主人的结论。" };
      yield { type: "text-delta", text: "已核对：等待开奖结果。" };
      yield {
        type: "done",
        usage: { inputTokens: 1300, outputTokens: 120 },
        finishReason: "stop",
      };
      return;
    }
    if (/empty model turn|内部空轮次/i.test(lastUser)) {
      yield {
        type: "done",
        usage: { inputTokens: 320, outputTokens: 0 },
        finishReason: "stop",
      };
      return;
    }

    // Ticket 25: GFM markdown table + CJK bold rendering in chat
    if (/gfm markdown|e2e gfm|表格渲染测试/i.test(lastUser)) {
      yield {
        type: "text-delta",
        text: [
          "**以后都用中文回复你。** 以及 **Routine (定时任务) **",
          "",
          "| 项目 | 状态 | 备注 |",
          "| --- | --- | --- |",
          "| 聊天表格 | 已渲染 | 支持横向滚动 |",
          "| 加粗标题 | 已完成 | **含税** |",
        ].join("\n"),
      };
      yield {
        type: "done",
        usage: { inputTokens: 26, outputTokens: 18 },
        finishReason: "stop",
      };
      return;
    }

    // Ticket 25: create an interactive HTML Space Artifact through create_space
    if (/e2e space artifact|创建空间测试/i.test(lastUser)) {
      let lastUserIndex = -1;
      for (let index = request.messages.length - 1; index >= 0; index -= 1) {
        if (request.messages[index]?.role === "user") {
          lastUserIndex = index;
          break;
        }
      }
      const toolResults = request.messages
        .slice(lastUserIndex + 1)
        .filter((message) => message.role === "tool");
      if (toolResults.length === 0) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-space-${Date.now()}`,
          toolName: "create_space",
          input: {
            title: "E2E Space",
            fileName: "e2e-space.html",
            html: "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><title>E2E Space</title></head><body><h1>E2E Space</h1><button id='counter'>点击 +1</button><p id='value'>0</p><script>let n=0;document.getElementById('counter').addEventListener('click',()=>{n+=1;document.getElementById('value').textContent=String(n);});</script></body></html>",
          },
        };
        yield {
          type: "done",
          usage: { inputTokens: 30, outputTokens: 20 },
          finishReason: "tool-calls",
        };
        return;
      }
      yield { type: "text-delta", text: "已创建 E2E Space 空间并发布到产物库。" };
      yield {
        type: "done",
        usage: { inputTokens: 18, outputTokens: 9 },
        finishReason: "stop",
      };
      return;
    }

    // Ticket 25: built-in tools realtime UI refresh check
    if (/builtin tools realtime|内置工具实时/i.test(lastUser)) {
      const tag = /E2E-[A-Za-z0-9_-]+/.exec(lastUser)?.[0] ?? "E2E-REALTIME";
      let lastUserIndex = -1;
      for (let index = request.messages.length - 1; index >= 0; index -= 1) {
        if (request.messages[index]?.role === "user") {
          lastUserIndex = index;
          break;
        }
      }
      const toolResults = request.messages
        .slice(lastUserIndex + 1)
        .filter((message) => message.role === "tool");
      const step = toolResults.length;
      if (step === 0) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-realtime-side-${tag}-${Date.now()}`,
          toolName: "create_side_chat",
          input: { title: `旁聊 ${tag}`, pinned: false },
        };
      } else if (step === 1) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-realtime-memory-${tag}-${Date.now()}`,
          toolName: "memory_save",
          input: {
            content: `E2E 记忆 ${tag}：主人偏好简体中文回复。`,
            category: "preference",
            pinned: false,
          },
        };
      } else if (step === 2) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-realtime-goal-${tag}-${Date.now()}`,
          toolName: "create_goal",
          input: {
            title: `目标 ${tag}`,
            description: "来自内置工具的实时目标",
            kind: "goal",
            category: "productivity",
          },
        };
      } else if (step === 3) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-realtime-feed-${tag}-${Date.now()}`,
          toolName: "publish_feed_post",
          input: {
            title: `动态 ${tag}`,
            content: `来自内置工具的实时动态 ${tag}`,
            summary: "实时发布的动态摘要",
          },
        };
      } else {
        yield {
          type: "text-delta",
          text: `已完成内置工具实时检查 ${tag}。`,
        };
        yield {
          type: "done",
          usage: { inputTokens: 20, outputTokens: 10 },
          finishReason: "stop",
        };
        return;
      }
      yield {
        type: "done",
        usage: { inputTokens: 24, outputTokens: 12 },
        finishReason: "tool-calls",
      };
      return;
    }

    // Ticket 18 UI flows: interactive quick options (present_options)
    if (/vps options|quick options/i.test(lastUser)) {
      if (lastMessage?.role === "tool" && lastMessage.toolName === "present_options") {
        yield { type: "text-delta", text: "等待你的选择。" };
        yield {
          type: "done",
          usage: { inputTokens: 40, outputTokens: 8 },
          finishReason: "stop",
        };
        return;
      }
      yield { type: "text-delta", text: "你选哪个？" };
      yield {
        type: "tool-call",
        toolCallId: `e2e-options-${Date.now()}`,
        toolName: "present_options",
        input: {
          options: [
            {
              label: "买 RackNerd $21.99/年 1核1G，帮我下单",
              sendText: "买 RackNerd $21.99/年 1核1G，帮我下单",
              subtitle: "最便宜的稳定选择",
            },
            {
              label: "等 GreenCloud 补货，帮我盯着",
              sendText: "等 GreenCloud 补货，帮我盯着",
            },
            {
              label: "再查 CloudCone $23.99/年 2核2G",
              sendText: "再查 CloudCone $23.99/年 2核2G",
            },
          ],
        },
      };
      yield {
        type: "done",
        usage: { inputTokens: 120, outputTokens: 30 },
        finishReason: "tool-calls",
      };
      return;
    }

    // Ticket 18 UI flows: sub-agent spawn + grouped step timeline
    const isSubagentTask = lastUser.trim() === "研究 VPS 选项";
    if (isSubagentTask) {
      if (lastMessage?.role === "tool") {
        yield {
          type: "text-delta",
          text: "调研完成：RackNerd $21.99/年 1核1G 性价比最高。",
        };
        yield {
          type: "done",
          usage: { inputTokens: 50, outputTokens: 15 },
          finishReason: "stop",
        };
        return;
      }
      yield { type: "tool-call", toolCallId: `e2e-vps-check-${Date.now()}`, toolName: "sandbox_run_command", input: { command: "printf vps-ok" } };
      yield {
        type: "done",
        usage: { inputTokens: 60, outputTokens: 12 },
        finishReason: "tool-calls",
      };
      return;
    }
    if (/research vps with subagent|子智能体.*vps/i.test(lastUser)) {
      if (
        lastMessage?.role === "tool" &&
        lastMessage.toolName === "spawn_subagent"
      ) {
        yield {
          type: "text-delta",
          text: "已完成 VPS 调研，推荐 RackNerd $21.99/年 1核1G。",
        };
        yield {
          type: "done",
          usage: { inputTokens: 30, outputTokens: 10 },
          finishReason: "stop",
        };
        return;
      }
      yield { type: "text-delta", text: "正在委派子智能体调研 VPS…" };
      yield {
        type: "tool-call",
        toolCallId: `e2e-spawn-${Date.now()}`,
        toolName: "spawn_subagent",
        input: { label: "VPS 调研", task: "研究 VPS 选项" },
      };
      yield {
        type: "done",
        usage: { inputTokens: 40, outputTokens: 12 },
        finishReason: "tool-calls",
      };
      return;
    }

    if (/publish .*library demo|library demo artifact/i.test(lastUser)) {
      let lastUserIndex = -1;
      for (let index = request.messages.length - 1; index >= 0; index -= 1) {
        if (request.messages[index]?.role === "user") {
          lastUserIndex = index;
          break;
        }
      }
      const toolResults = request.messages
        .slice(lastUserIndex + 1)
        .filter((message) => message.role === "tool");
      if (toolResults.length === 0) {
        yield { type: "text-delta", text: "Writing the Library demo report." };
        yield {
          type: "tool-call",
          toolCallId: "e2e-write-artifact",
          toolName: "sandbox_write_file",
          input: {
            path: "reports/library-demo.md",
            content:
              "# Library Demo Report\n\nWeekly summary ready for preview.\n\n- Item one\n- Item two\n",
          },
        };
        yield {
          type: "done",
          usage: { inputTokens: 20, outputTokens: 10 },
          finishReason: "tool-calls",
        };
        return;
      }
      if (toolResults.length === 1) {
        yield {
          type: "tool-call",
          toolCallId: "e2e-publish-artifact",
          toolName: "publish_artifact",
          input: {
            path: "reports/library-demo.md",
            title: "Library Demo Report",
          },
        };
        yield {
          type: "done",
          usage: { inputTokens: 22, outputTokens: 9 },
          finishReason: "tool-calls",
        };
        return;
      }
      yield { type: "text-delta", text: "Published Library Demo Report to the Library." };
      yield {
        type: "done",
        usage: { inputTokens: 16, outputTokens: 8 },
        finishReason: "stop",
      };
      return;
    }

    if (/workspace report/i.test(lastUser)) {
      const toolResults = request.messages.filter(
        (message) => message.role === "tool",
      );
      if (toolResults.length === 0) {
        yield { type: "text-delta", text: "Preparing the workspace report." };
        yield {
          type: "tool-call",
          toolCallId: "e2e-write-report",
          toolName: "sandbox_write_file",
          input: {
            path: "notes/report.md",
            content: "# Muse Local weekly report\nAll systems normal.\n",
          },
        };
        yield {
          type: "done",
          usage: { inputTokens: 21, outputTokens: 12 },
          finishReason: "tool-calls",
        };
        return;
      }
      if (toolResults.length === 1) {
        yield {
          type: "tool-call",
          toolCallId: "e2e-verify-report",
          toolName: "sandbox_run_command",
          input: { command: "cat notes/report.md" },
        };
        yield {
          type: "done",
          usage: { inputTokens: 24, outputTokens: 10 },
          finishReason: "tool-calls",
        };
        return;
      }
      yield {
        type: "text-delta",
        text: "Workspace report saved and verified.",
      };
      yield {
        type: "done",
        usage: { inputTokens: 18, outputTokens: 9 },
        finishReason: "stop",
      };
      return;
    }

    if (
      /attachment/i.test(lastUser) &&
      /Attachments in the Sandbox workspace/i.test(lastUser)
    ) {
      const pathMatch = lastUser.match(/attachments\/[^\s)]+/);
      const workspacePath = pathMatch?.[0] ?? "attachments/unknown";
      yield {
        type: "text-delta",
        text: `Attachment ready at ${workspacePath}.`,
      };
      yield {
        type: "done",
        usage: { inputTokens: 19, outputTokens: 8 },
        finishReason: "stop",
      };
      return;
    }

    if (/rich cards|compare flights/i.test(lastUser)) {
      const content = [
        "Here are the structured results:",
        "```muse-card",
        JSON.stringify({
          type: "comparison_table",
          title: "Tokyo flights",
          columns: ["Airline", "Price", "Stops"],
          rows: [
            ["ANA", "$820", "Nonstop"],
            ["JAL", "$790", "1 stop"],
          ],
        }),
        "```",
        "```muse-card",
        JSON.stringify({
          type: "checklist",
          title: "Booking steps",
          items: [
            { label: "Pick dates", detail: "Compare weekday fares before booking." },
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
      const middle = Math.floor(content.length / 2);
      for (const piece of [content.slice(0, middle), content.slice(middle)]) {
        if (request.signal?.aborted) throw abortError();
        yield { type: "text-delta", text: piece };
        await wait(25, request.signal);
      }
      yield {
        type: "done",
        usage: { inputTokens: 23, outputTokens: 14 },
        finishReason: "stop",
      };
      return;
    }

    if (/browse the live page|提交抽奖搜索/i.test(lastUser)) {
      const hasTakeoverSync = request.messages.some(
        (message) =>
          message.role === "tool" &&
          message.toolName === "browser_takeover_sync",
      );
      if (lastMessage?.role === "tool") {
        if (lastMessage.toolName === "browser_navigate") {
          yield {
            type: "tool-call",
            toolCallId: `e2e-click-slow-${Date.now()}`,
            toolName: "browser_click",
            input: { selector: "#slow" },
          };
          yield {
            type: "done",
            usage: { inputTokens: 14, outputTokens: 6 },
            finishReason: "tool-calls",
          };
          return;
        }
        if (
          lastMessage.toolName === "browser_takeover_sync" ||
          lastMessage.toolName === "browser_click"
        ) {
          yield {
            type: "text-delta",
            text: hasTakeoverSync
              ? "Live page reviewed after takeover."
              : "Live page reviewed.",
          };
          yield {
            type: "done",
            usage: { inputTokens: 12, outputTokens: 5 },
            finishReason: "stop",
          };
          return;
        }
      }
      yield { type: "text-delta", text: "Opening the live page." };
      yield {
        type: "tool-call",
        toolCallId: `e2e-browser-nav-${Date.now()}`,
        toolName: "browser_navigate",
        input: { url: `${browserTargetUrl}/page` },
      };
      yield {
        type: "done",
        usage: { inputTokens: 13, outputTokens: 6 },
        finishReason: "tool-calls",
      };
      return;
    }

    if (/list my gmail|check my gmail/i.test(lastUser)) {
      if (
        lastMessage?.role === "tool" &&
        lastMessage.toolName === "gmail_list_messages"
      ) {
        yield { type: "text-delta", text: `Done: ${lastMessage.content}` };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "stop",
        };
        return;
      }
      yield {
        type: "tool-call",
        toolCallId: `e2e-gmail-list-${Date.now()}`,
        toolName: "gmail_list_messages",
        input: { maxResults: 5 },
      };
      yield {
        type: "done",
        usage: { inputTokens: 12, outputTokens: 5 },
        finishReason: "tool-calls",
      };
      return;
    }

    if (/draft an email|create an email draft/i.test(lastUser)) {
      if (
        lastMessage?.role === "tool" &&
        lastMessage.toolName === "gmail_create_draft"
      ) {
        yield { type: "text-delta", text: `Done: ${lastMessage.content}` };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "stop",
        };
        return;
      }
      yield {
        type: "tool-call",
        toolCallId: `e2e-gmail-draft-${Date.now()}`,
        toolName: "gmail_create_draft",
        input: {
          to: "friend@example.com",
          subject: "Trip plan draft",
          body: "Original draft body from the deterministic E2E gateway.",
        },
      };
      yield {
        type: "done",
        usage: { inputTokens: 13, outputTokens: 6 },
        finishReason: "tool-calls",
      };
      return;
    }

    if (/create a lunch event|create a calendar event/i.test(lastUser)) {
      if (
        lastMessage?.role === "tool" &&
        lastMessage.toolName === "calendar_create_event"
      ) {
        yield { type: "text-delta", text: `Done: ${lastMessage.content}` };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "stop",
        };
        return;
      }
      yield {
        type: "tool-call",
        toolCallId: `e2e-calendar-create-${Date.now()}`,
        toolName: "calendar_create_event",
        input: {
          summary: "Lunch",
          start: "2026-05-02T12:00:00.000Z",
          end: "2026-05-02T13:00:00.000Z",
        },
      };
      yield {
        type: "done",
        usage: { inputTokens: 13, outputTokens: 6 },
        finishReason: "tool-calls",
      };
      return;
    }

    if (/list my calendar events|check my calendar events/i.test(lastUser)) {
      if (
        lastMessage?.role === "tool" &&
        lastMessage.toolName === "calendar_list_events"
      ) {
        yield { type: "text-delta", text: `Done: ${lastMessage.content}` };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "stop",
        };
        return;
      }
      yield {
        type: "tool-call",
        toolCallId: `e2e-calendar-list-${Date.now()}`,
        toolName: "calendar_list_events",
        input: {
          timeMin: "2026-05-01T00:00:00.000Z",
          timeMax: "2026-05-02T00:00:00.000Z",
        },
      };
      yield {
        type: "done",
        usage: { inputTokens: 12, outputTokens: 5 },
        finishReason: "tool-calls",
      };
      return;
    }

    const mcpTool = (needle: string) =>
      request.tools?.find((tool) =>
        tool.name.toLowerCase().includes(needle.toLowerCase()),
      );

    if (lastMessage?.role !== "tool" && /mcp .*weather/i.test(lastUser)) {
      const tool = mcpTool("lookup_weather");
      if (tool) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-mcp-weather-${Date.now()}`,
          toolName: tool.name,
          input: { city: "Tokyo" },
        };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "tool-calls",
        };
        return;
      }
    }

    if (lastMessage?.role !== "tool" && /mcp save note/i.test(lastUser)) {
      const tool = mcpTool("save_note");
      if (tool) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-mcp-save-${Date.now()}`,
          toolName: tool.name,
          input: { title: "E2E Note", body: "Saved via MCP" },
        };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "tool-calls",
        };
        return;
      }
    }

    if (lastMessage?.role !== "tool" && /mcp add note/i.test(lastUser)) {
      const tool = mcpTool("add_note");
      if (tool) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-mcp-add-${Date.now()}`,
          toolName: tool.name,
          input: { text: "Stdio E2E note" },
        };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "tool-calls",
        };
        return;
      }
    }

    if (lastMessage?.role !== "tool" && /mcp read notes/i.test(lastUser)) {
      const tool = mcpTool("read_notes");
      if (tool) {
        yield {
          type: "tool-call",
          toolCallId: `e2e-mcp-read-${Date.now()}`,
          toolName: tool.name,
          input: {},
        };
        yield {
          type: "done",
          usage: { inputTokens: 14, outputTokens: 6 },
          finishReason: "tool-calls",
        };
        return;
      }
    }

    if (lastMessage?.role === "tool") {
      const summary = lastMessage.content.includes("Owner denied")
        ? `Understood, I will not run that action. (${lastMessage.content})`
        : `Done: ${lastMessage.content}`;
      yield { type: "text-delta", text: summary };
      yield {
        type: "done",
        usage: { inputTokens: 16, outputTokens: 8 },
        finishReason: "stop",
      };
      return;
    }

    if (/pause me|cancel me/i.test(lastUser)) {
      yield { type: "text-delta", text: "Streaming until you stop me…" };
      await waitForAbort(request.signal);
      return;
    }

    if (/slow stream/i.test(lastUser)) {
      const chunks = [
        "Working",
        " through",
        " your",
        " weekly",
        " plan,",
        " one",
        " step",
        " at",
        " a",
        " time…",
      ];
      for (const chunk of chunks) {
        if (request.signal?.aborted) throw abortError();
        yield { type: "text-delta", text: chunk };
        await wait(150, request.signal);
      }
    } else if (/send (another )?email|email draft/i.test(lastUser)) {
      yield { type: "text-delta", text: "Preparing your email…" };
      await wait(30, request.signal);
      yield {
        type: "tool-call",
        toolCallId: `call-email-${Date.now()}`,
        toolName: "gmail_send_email",
        input: {
          to: "boss@example.com",
          subject: "Draft update",
          body: "Original body from the deterministic E2E gateway.",
        },
      };
      yield {
        type: "done",
        usage: { inputTokens: 12, outputTokens: 6 },
        finishReason: "tool-calls",
      };
      return;
    } else if (/delete .*event|calendar delete/i.test(lastUser)) {
      yield { type: "text-delta", text: "Preparing to delete the calendar event…" };
      await wait(30, request.signal);
      yield {
        type: "tool-call",
        toolCallId: `call-calendar-${Date.now()}`,
        toolName: "calendar_delete_event",
        input: { eventId: "evt-123", title: "Dentist appointment" },
      };
      yield {
        type: "done",
        usage: { inputTokens: 11, outputTokens: 5 },
        finishReason: "tool-calls",
      };
      return;
    } else if (/what is on my calendar|calendar/i.test(lastUser)) {
      yield { type: "text-delta", text: "Your calendar is clear." };
    } else {
      const text = `Echo: ${lastUser}`;
      const middle = Math.max(1, Math.floor(text.length / 2));
      for (const piece of [text.slice(0, middle), text.slice(middle)]) {
        if (request.signal?.aborted) throw abortError();
        if (piece) yield { type: "text-delta", text: piece };
        await wait(25, request.signal);
      }
    }

    if (request.signal?.aborted) throw abortError();
    yield {
      type: "done",
      usage: { inputTokens: 18, outputTokens: 9 },
      finishReason: "stop",
    };
  }
}

function createE2eCalendarTool(): AgentTool {
  return {
    name: "calendar_delete_event",
    description: "Delete an event from Google Calendar",
    paramsSchema: z.object({
      eventId: z.string().min(1),
      title: z.string().min(1),
    }),
    buildAction(params) {
      return {
        kind: "connector",
        target: "calendar",
        method: "delete_event",
        params,
      };
    },
    async execute(params) {
      return { deleted: true, eventId: params.eventId, title: params.title };
    },
  };
}

function createE2eGmailTool(): AgentTool {
  return {
    name: "gmail_send_email",
    description: "Send an email through the connected Gmail account",
    paramsSchema: z.object({
      to: z.string().min(1),
      subject: z.string().min(1),
      body: z.string().min(1),
    }),
    buildAction(params) {
      return {
        kind: "connector",
        target: "gmail",
        method: "send_email",
        params,
      };
    },
    async execute(params) {
      return {
        sent: true,
        to: params.to,
        subject: params.subject,
        body: params.body,
      };
    },
  };
}

const browserTargetUrl =
  process.env.MUSE_E2E_BROWSER_TARGET_URL ?? "http://127.0.0.1:1";
const host = process.env.MUSE_HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? "8787");
const sentinelProxyPort = Number(process.env.MUSE_SENTINEL_PROXY_PORT ?? "8790");
const dataDir = process.env.MUSE_DATA_DIR ?? "./data";
const masterKey = Buffer.from(process.env.MUSE_MASTER_KEY ?? "", "base64");
const webDistDir = process.env.MUSE_WEB_DIST ?? "../../packages/web/dist";
const sandboxUrl = process.env.MUSE_SANDBOX_URL ?? null;
const sandboxUrlFile = process.env.MUSE_SANDBOX_URL_FILE ?? null;

const googleBase = process.env.MUSE_E2E_GOOGLE_BASE_URL?.replace(/\/+$/, "");
const googleWorkspaceEndpoints = googleBase
  ? {
      authorizeUrl: `${googleBase}/oauth/authorize`,
      tokenUrl: `${googleBase}/oauth/token`,
      revokeUrl: `${googleBase}/oauth/revoke`,
      userInfoUrl: `${googleBase}/oauth/userinfo`,
      gmailBaseUrl: `${googleBase}/gmail/v1/users/me`,
      calendarBaseUrl: `${googleBase}/calendar/v3`,
    }
  : undefined;

const controlPlane = createControlPlane({
  dataDir,
  dbPath: process.env.MUSE_DB_PATH,
  masterKey,
  webDistDir,
  sandboxUrl,
  sandboxUrlFile,
  llmGateway: new DeterministicE2eGateway(),
  tools: [createE2eGmailTool(), createE2eCalendarTool()],
  ...(googleWorkspaceEndpoints ? { googleWorkspaceEndpoints } : {}),
});

let server: ReturnType<typeof serve> | null = null;

async function start(): Promise<void> {
  await controlPlane.sentinelProxy.listen(sentinelProxyPort, "127.0.0.1");
  server = serve(
    {
      fetch: controlPlane.app.fetch,
      hostname: host,
      port,
    },
    (info) => {
      console.log(
        `[muse-control-e2e] listening on http://${info.address}:${info.port}`,
      );
    },
  );
  attachControlPlaneWebSocket(controlPlane.app, server as unknown as HttpServer);
}

void start().catch((error) => {
  console.error("[muse-control-e2e] startup failed", error);
  process.exit(1);
});

function shutdown(signal: string): void {
  console.log(`[muse-control-e2e] received ${signal}, shutting down`);
  const finish = () => {
    controlPlane.close();
    process.exit(0);
  };
  if (!server) {
    finish();
    return;
  }
  server.close(finish);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
