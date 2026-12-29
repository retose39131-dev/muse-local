import { ExternalLink } from "lucide-react";
import { localeCode, type Locale } from "../../lib/i18n";
import { Badge } from "../ui/badge";

export function formatFeedPostTime(iso: string, locale?: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(localeCode(locale), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function safeFeedHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function feedPostUrlHost(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return raw;
  }
}

export interface FeedPostMetaProps {
  source?: string | null;
  category?: string | null;
  tags: readonly string[];
  url?: string | null;
}

export function FeedPostMeta({
  source,
  category,
  tags,
  url,
}: FeedPostMetaProps) {
  const safeUrl = safeFeedHttpUrl(url);
  return (
    <>
      {source ? <Badge tone="outline">{source}</Badge> : null}
      {category ? <Badge tone="accent">{category}</Badge> : null}
      {tags.map((tag) => (
        <Badge key={tag} tone="neutral">
          #{tag}
        </Badge>
      ))}
      {safeUrl ? (
        <a
          data-testid="feed-post-link"
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 text-caption-1 text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
        >
          <ExternalLink className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{feedPostUrlHost(safeUrl)}</span>
        </a>
      ) : null}
    </>
  );
}
