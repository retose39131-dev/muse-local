import {
  SENTINEL_REASON_TEMPLATES,
  type SentinelReasonCode,
  type SentinelReasonParams,
} from "@muse/shared";
import type { Locale } from "./i18n";

export type TranslateReasonFn = (
  key: string,
  vars?: Record<string, string | number>,
) => string;



const EFFECT_PARAM_KEYS: Record<string, string> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
};

const ACCESS_PARAM_KEYS: Record<string, string> = {
  read: "read",
  write: "write",
};

const TARGET_PARAM_KEYS: Record<string, string> = {
  thread: "Thread",
  memory: "Memory",
  goal: "Goal",
  feed: "Feed",
  idea: "Idea",
  artifact: "Artifact",
  agent: "Agent",
};

const CATEGORY_PARAM_KEYS: Record<string, string> = {
  credential_fill: "credential fill",
  protected_system_file: "protected system file",
  email_send: "email send",
  destructive_delete: "destructive delete",
  payment_submit: "payment submit",
};

const BROWSER_PERMISSION_PARAM_KEYS: Record<string, string> = {
  visit: "visit",
  form: "form",
  download: "download",
  upload: "upload",
  credentials: "credentials",
};

const CATEGORIES_PARAM_KEYS: Record<string, string> = {
  one_time_code: "one-time code",
  reset_link: "reset link",
  magic_link: "magic link",
  instruction_override: "instruction override",
  system_role_hijack: "system role hijack",
  data_exfiltration: "data exfiltration",
  control_token_spoof: "control token spoof",
};

export const AUDIT_FILTER_REASON_CODES = [
  "prompt_injection_detected",
  "prompt_injection_egress_requires_approval",
  "tainted_egress_requires_approval",
  "sensitive_write_always_requires_approval",
  "security_standin_token_cross_domain",
] as const satisfies readonly SentinelReasonCode[];

export type AuditFilterReasonCode =
  (typeof AUDIT_FILTER_REASON_CODES)[number];

const SENTINEL_REASON_LABELS: Record<AuditFilterReasonCode, string> = {
  prompt_injection_detected: "Prompt injection detected",
  prompt_injection_egress_requires_approval:
    "Prompt injection egress requires approval",
  tainted_egress_requires_approval: "Tainted egress requires approval",
  sensitive_write_always_requires_approval:
    "Sensitive write always requires approval",
  security_standin_token_cross_domain:
    "Stand-in Token sent to unbound domain",
};

function humanizeReasonCode(code: SentinelReasonCode): string {
  const text = code.split("_").filter(Boolean).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function sentinelReasonLabel(
  code: SentinelReasonCode,
  t: TranslateReasonFn,
): string {
  const label: string | undefined =
    SENTINEL_REASON_LABELS[code as AuditFilterReasonCode];
  return label ? t(label) : humanizeReasonCode(code);
}

function resolveReasonLocale(
  t: TranslateReasonFn,
  locale?: Locale,
): Locale {
  if (locale) return locale;
  return t("Allow") === "Allow" ? "en" : "zh-CN";
}

function localizeParam(
  key: string,
  value: string,
  t: TranslateReasonFn,
  locale: Locale,
): string {
  switch (key) {
    case "effect":
      return t(EFFECT_PARAM_KEYS[value] ?? value);
    case "access":
      return t(ACCESS_PARAM_KEYS[value] ?? value);
    case "target":
      return t(TARGET_PARAM_KEYS[value] ?? value);
    case "category":
      return t(CATEGORY_PARAM_KEYS[value] ?? value);
    case "permission":
      return t(BROWSER_PERMISSION_PARAM_KEYS[value] ?? value);
    case "categories":
      return value
        .split(/[,、]/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => t(CATEGORIES_PARAM_KEYS[part] ?? part))
        .join(locale === "zh-CN" ? "、" : ", ");
    default:
      return value;
  }
}

interface LegacyMatcher {
  code: SentinelReasonCode;
  names: string[];
  regex: RegExp;
}

function legacyMatcher(
  code: SentinelReasonCode,
  template: string,
): LegacyMatcher {
  const names: string[] = [];
  const pattern = template
    .split(/(\{\w+\})/)
    .map((part) => {
      const placeholder = /^\{(\w+)\}$/.exec(part);
      if (placeholder?.[1]) {
        names.push(placeholder[1]);
        return "(.+?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return { code, names, regex: new RegExp(`^${pattern}$`) };
}

const LEGACY_REASON_TEMPLATES: Array<[SentinelReasonCode, string]> = [
  ...(Object.entries(SENTINEL_REASON_TEMPLATES) as Array<
    [SentinelReasonCode, string]
  >),
  [
    "tainted_egress_requires_approval",
    "任务已读取私密数据，向 {host} 发出的出站请求需要主人审批",
  ],
];

const LEGACY_MATCHERS: LegacyMatcher[] = LEGACY_REASON_TEMPLATES.map(
  ([code, template]) => legacyMatcher(code, template),
);

export function parseLegacySentinelReason(
  reason: string,
): { code: SentinelReasonCode; params: SentinelReasonParams } | null {
  for (const matcher of LEGACY_MATCHERS) {
    const match = matcher.regex.exec(reason);
    if (!match) continue;
    const params: SentinelReasonParams = {};
    matcher.names.forEach((name, index) => {
      params[name] = match[index + 1] ?? "";
    });
    return { code: matcher.code, params };
  }
  return null;
}

export interface SentinelReasonSource {
  reason: string;
  reasonCode: SentinelReasonCode | null;
  reasonParams: SentinelReasonParams | null;
}

export function sentinelReasonText(
  entry: SentinelReasonSource,
  t: TranslateReasonFn,
  locale?: Locale,
): string {
  const legacy = parseLegacySentinelReason(entry.reason);
  const code = entry.reasonCode ?? legacy?.code ?? null;
  if (!code || !(code in SENTINEL_REASON_TEMPLATES)) {
    return t(entry.reason);
  }
  const resolvedLocale = resolveReasonLocale(t, locale);
  const rawParams = entry.reasonParams ?? legacy?.params ?? {};
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    params[key] = localizeParam(key, value, t, resolvedLocale);
  }
  const rendered = t(SENTINEL_REASON_TEMPLATES[code], params);
  return /\{\w+\}/.test(rendered) ? entry.reason : rendered;
}
