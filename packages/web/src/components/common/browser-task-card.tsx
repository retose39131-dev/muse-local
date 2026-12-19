import { Globe, Monitor } from "lucide-react";
import type { BrowserAvailability } from "@muse/shared";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { BrowserAvailabilityNotice } from "./browser-availability-notice";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";

interface BrowserTaskCardProps {
  title: string;
  subtitle: string;
  openLabel: string;
  thumbnailSrc?: string;
  thumbnailFailed?: boolean;
  onThumbnailError?: () => void;
  unavailable?: boolean;
  availability?: BrowserAvailability;
  detail?: string;
  onOpen: () => void;
  className?: string;
}

export function BrowserTaskCard({
  title,
  subtitle,
  openLabel,
  thumbnailSrc,
  thumbnailFailed = false,
  onThumbnailError,
  unavailable = false,
  availability,
  detail,
  onOpen,
  className,
}: BrowserTaskCardProps) {
  const showThumbnail = Boolean(thumbnailSrc && !thumbnailFailed && !unavailable);
  return (
    <Card
      variant="elevated"
      data-testid="browser-task-card"
      data-unavailable={unavailable ? "true" : "false"}
      data-availability={availability ?? "unknown"}
      className={cn("w-full max-w-[320px]", className)}
    >
      <CardHeader className="flex-row items-center gap-2.5 p-3 pb-0">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-10 bg-text-primary text-fill-primary">
          <Globe className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <CardTitle className="truncate text-footnote-medium">
            {title}
          </CardTitle>
          <CardDescription
            data-testid="browser-task-card-subtitle"
            className="mt-0.5 truncate text-caption-1"
          >
            {subtitle}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 p-3 pb-2 pt-2.5">
        <div
          data-testid="browser-task-card-thumbnail"
          data-state={showThumbnail ? "image" : "fallback"}
          className="relative aspect-video w-full overflow-hidden rounded-10 border border-fill-divider bg-fill-secondary"
        >
          {showThumbnail ? (
            <img
              data-testid="browser-task-card-thumbnail-image"
              src={thumbnailSrc}
              alt=""
              onError={onThumbnailError}
              className="size-full object-cover"
            />
          ) : (
            <span className="flex size-full items-center justify-center text-text-tertiary">
              <Monitor className="size-5" />
            </span>
          )}
        </div>

        {unavailable ? (
          <BrowserAvailabilityNotice
            compact
            availability={availability}
            detail={detail}
            testId="browser-task-card-availability"
            className="whitespace-normal break-all"
          />
        ) : null}
      </CardContent>
      <CardFooter className="p-3 pt-0">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="browser-task-card-open"
          onClick={onOpen}
          className="w-full"
        >
          {openLabel}
        </Button>
      </CardFooter>
    </Card>
  );
}
