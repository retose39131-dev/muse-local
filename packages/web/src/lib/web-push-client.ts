import { translateError } from "./i18n";

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function parseHeadersInput(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(translateError("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(
          translateError("Header {key} must be a string", { key }),
        );
      }
      result[key] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const line of trimmed.split("\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

export function browserPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export interface BrowserPushSubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  expirationTime: number | null;
  userAgent: string;
}

export async function subscribeBrowserPush(
  vapidPublicKeyOrLoader: string | (() => Promise<string>),
): Promise<BrowserPushSubscriptionPayload> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      translateError("Browser notification permission was not granted."),
    );
  }
  const vapidPublicKey =
    typeof vapidPublicKeyOrLoader === "function"
      ? await vapidPublicKeyOrLoader()
      : vapidPublicKeyOrLoader;
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }
  const serialized = subscription.toJSON();
  const p256dh =
    serialized.keys?.p256dh ??
    (subscription.getKey("p256dh")
      ? arrayBufferToBase64Url(subscription.getKey("p256dh")!)
      : "");
  const auth =
    serialized.keys?.auth ??
    (subscription.getKey("auth")
      ? arrayBufferToBase64Url(subscription.getKey("auth")!)
      : "");
  if (!p256dh || !auth) {
    throw new Error(
      translateError("Browser did not expose valid push subscription keys."),
    );
  }
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh, auth },
    expirationTime: subscription.expirationTime ?? null,
    userAgent: navigator.userAgent,
  };
}

export async function getCurrentPushEndpoint(): Promise<string | null> {
  if (!browserPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    return subscription?.endpoint ?? null;
  } catch {
    return null;
  }
}

export async function unsubscribeBrowserPush(): Promise<string | null> {
  if (!browserPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  return endpoint;
}
