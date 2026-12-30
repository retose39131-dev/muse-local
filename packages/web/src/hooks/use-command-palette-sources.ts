import { useEffect, useRef, useState } from "react";
import type {
  ArtifactDto,
  FeedPostDto,
  GoalDto,
  IdeaDto,
  MemoryDto,
  RoutineDto,
  SystemFileEntryDto,
  ThreadDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

const THREAD_SEARCH_DEBOUNCE_MS = 180;

export interface CommandPaletteSourcesState {
  artifacts: ArtifactDto[];
  goals: GoalDto[];
  systemFiles: SystemFileEntryDto[];
  memories: MemoryDto[];
  routines: RoutineDto[];
  feedPosts: FeedPostDto[];
  ideas: IdeaDto[];
  searchedThreads: ThreadDto[];
  searchingThreads: boolean;
  error: string | null;
}

export function useCommandPaletteSources(
  open: boolean,
  query: string,
): CommandPaletteSourcesState {
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [systemFiles, setSystemFiles] = useState<SystemFileEntryDto[]>([]);
  const [memories, setMemories] = useState<MemoryDto[]>([]);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [feedPosts, setFeedPosts] = useState<FeedPostDto[]>([]);
  const [ideas, setIdeas] = useState<IdeaDto[]>([]);
  const [threadMatch, setThreadMatch] = useState<{
    query: string;
    threads: ThreadDto[];
  }>({ query: "", threads: [] });
  const [searchingThreads, setSearchingThreads] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      searchSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      loadSeqRef.current += 1;
      searchSeqRef.current += 1;
      setThreadMatch({ query: "", threads: [] });
      setSearchingThreads(false);
      return;
    }
    const requestId = ++loadSeqRef.current;
    setError(null);
    setThreadMatch({ query: "", threads: [] });
    setSearchingThreads(false);

    const loadSystemFiles = api
      .systemFiles({ recursive: true })
      .catch((reason) => {
        if (!mountedRef.current || requestId !== loadSeqRef.current) {
          throw reason;
        }
        return api.systemFiles();
      });

    Promise.allSettled([
      api.artifacts(),
      api.goals(),
      loadSystemFiles,
      api.memories(),
      api.routines(),
      api.feedPosts(),
      api.ideas(),
    ]).then((outcomes) => {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      const [
        artifactOutcome,
        goalOutcome,
        filesOutcome,
        memoryOutcome,
        routineOutcome,
        feedOutcome,
        ideaOutcome,
      ] = outcomes;
      if (artifactOutcome?.status === "fulfilled") {
        setArtifacts(artifactOutcome.value.artifacts);
      } else if (artifactOutcome?.status === "rejected") {
        setError(errorMessage(artifactOutcome.reason));
      }
      if (goalOutcome?.status === "fulfilled") {
        setGoals(goalOutcome.value.goals);
      }
      if (filesOutcome?.status === "fulfilled") {
        setSystemFiles(filesOutcome.value.files);
      }
      if (memoryOutcome?.status === "fulfilled") {
        setMemories(memoryOutcome.value.memories);
      }
      if (routineOutcome?.status === "fulfilled") {
        setRoutines(routineOutcome.value.routines);
      }
      if (feedOutcome?.status === "fulfilled") {
        setFeedPosts(feedOutcome.value.posts);
      }
      if (ideaOutcome?.status === "fulfilled") {
        setIdeas(ideaOutcome.value.ideas);
      }
    });

    return () => {
      loadSeqRef.current += 1;
    };
  }, [open]);

  const trimmed = query.trim();

  useEffect(() => {
    if (!open || !trimmed) {
      searchSeqRef.current += 1;
      setThreadMatch({ query: "", threads: [] });
      setSearchingThreads(false);
      return;
    }

    const requestId = ++searchSeqRef.current;
    setSearchingThreads(true);
    const timer = window.setTimeout(() => {
      api
        .threads({ q: trimmed, archived: "all" })
        .then((response) => {
          if (!mountedRef.current || requestId !== searchSeqRef.current) return;
          setThreadMatch({ query: trimmed, threads: response.threads });
        })
        .catch(() => {
          if (!mountedRef.current || requestId !== searchSeqRef.current) return;
          setThreadMatch({ query: trimmed, threads: [] });
        })
        .finally(() => {
          if (!mountedRef.current || requestId !== searchSeqRef.current) return;
          setSearchingThreads(false);
        });
    }, THREAD_SEARCH_DEBOUNCE_MS);

    return () => {
      searchSeqRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [open, trimmed]);

  const searchedThreads =
    trimmed && threadMatch.query === trimmed ? threadMatch.threads : [];

  return {
    artifacts,
    goals,
    systemFiles,
    memories,
    routines,
    feedPosts,
    ideas,
    searchedThreads,
    searchingThreads,
    error,
  };
}
