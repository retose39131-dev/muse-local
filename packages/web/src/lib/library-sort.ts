import type { ArtifactDto } from "@muse/shared";

export type LibraryFilter =
  | "all"
  | "documents"
  | "web"
  | "images"
  | "videos"
  | "podcasts"
  | "system";

const CREATE_SPACE_LIBRARY_PROMPT =
  "Create a new Space in my Library and call create_space directly to publish it under Spaces.";

export const LIBRARY_SECTIONS: Record<
  LibraryFilter,
  { title: string; createLabel: string; prompt: string; emptyTitle: string }
> = {
  all: {
    title: "All artifacts",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
    emptyTitle: "No Artifacts yet.",
  },
  web: {
    title: "Spaces",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
    emptyTitle: "No spaces yet",
  },
  documents: {
    title: "Documents",
    createLabel: "Create document",
    prompt:
      "Create a new Document in my Library and call create_document directly to publish a Markdown document under Documents.",
    emptyTitle: "No documents yet",
  },
  images: {
    title: "Images",
    createLabel: "Create image",
    prompt: "Create a new image in my Library and publish it under Images.",
    emptyTitle: "No images yet",
  },
  videos: {
    title: "Videos",
    createLabel: "Create video",
    prompt: "Create a new video in my Library and publish it under Videos.",
    emptyTitle: "No videos yet",
  },
  podcasts: {
    title: "Podcasts",
    createLabel: "Create podcast",
    prompt: "Create a new podcast in my Library and publish it under Podcasts.",
    emptyTitle: "No podcasts yet",
  },
  system: {
    title: "System files",
    createLabel: "Create space",
    prompt: CREATE_SPACE_LIBRARY_PROMPT,
    emptyTitle: "This folder is empty.",
  },
};

export type LibraryViewMode = "grid" | "list";

export type LibrarySortMode =
  | "last-opened"
  | "last-modified"
  | "newest"
  | "name-asc"
  | "oldest"
  | "name-desc"
  | "size";

export const SORT_OPTIONS: Array<{ id: LibrarySortMode; label: string }> = [
  { id: "last-opened", label: "Last opened" },
  { id: "last-modified", label: "Last modified" },
  { id: "newest", label: "Date created" },
  { id: "name-asc", label: "Title" },
];

export function sortArtifacts(
  artifacts: ArtifactDto[],
  mode: LibrarySortMode,
): ArtifactDto[] {
  const sorted = [...artifacts];
  sorted.sort((a, b) => {
    switch (mode) {
      case "last-opened": {
        const aTime = a.lastOpenedAt ?? a.updatedAt ?? a.createdAt;
        const bTime = b.lastOpenedAt ?? b.updatedAt ?? b.createdAt;
        return bTime.localeCompare(aTime) || b.id.localeCompare(a.id);
      }
      case "last-modified": {
        const aTime = a.updatedAt ?? a.createdAt;
        const bTime = b.updatedAt ?? b.createdAt;
        return bTime.localeCompare(aTime) || b.id.localeCompare(a.id);
      }
      case "newest":
        return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
      case "oldest":
        return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
      case "name-asc":
        return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
      case "name-desc":
        return b.title.localeCompare(a.title) || b.id.localeCompare(a.id);
      case "size":
        return b.size - a.size || a.title.localeCompare(b.title);
    }
  });
  return sorted;
}
