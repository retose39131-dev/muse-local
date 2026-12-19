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
      className={cn("w-full rounded-2xl p-0", className)}
    >
      <CardHeader className="flex-row items-center gap-3 p-4 pb-0">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-12 bg-text-primary text-fill-primary">
          <Globe className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <CardTitle className="truncate text-[14px] font-semibold">
            {title}
          </CardTitle>
          <CardDescription
            data-testid="browser-task-card-subtitle"
            className="mt-0.5 truncate text-[12px]"
          >
            {subtitle}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 p-4 pt-3">
        <div
          data-testid="browser-task-card-thumbnail"
          data-state={showThumbnail ? "image" : "fallback"}
          className="relative aspect-video w-full overflow-hidden rounded-12 border border-fill-divider bg-fill-secondary"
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
              <Monitor className="size-6" />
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

        <CardFooter className="p-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="browser-task-card-open"
            onClick={onOpen}
            className="h-9 w-full rounded-full"
          >
            {openLabel}
          </Button>
        </CardFooter>
      </CardContent>
    </Card>
  );
}
