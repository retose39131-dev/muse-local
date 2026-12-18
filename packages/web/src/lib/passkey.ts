export function passkeyOriginIssue(): string | null {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext) {
    return "Passkeys require HTTPS (or localhost) so WebAuthn can run in a secure context.";
  }
  const host = window.location.hostname;
  const isIpAddress =
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":");
  if (isIpAddress) {
    return "Passkeys need a domain name such as localhost or an HTTPS hostname; browsers reject IP-address Relying Party IDs.";
  }
  return null;
}
