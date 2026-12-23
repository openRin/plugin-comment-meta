import "@openrin/plugin-kernel";
import type { RinD1Database } from "@openrin/contracts";
import type { CommentMetaItem } from "./lib/types.ts";

interface EventRequestLike {
  readonly ip: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly cf?: Readonly<{
    country?: string;
    region?: string;
    city?: string;
  }>;
  header(name: string): string | undefined;
}

declare module "@openrin/plugin-kernel" {
  interface Events {
    "comment:after-create": (payload: {
      readonly db?: RinD1Database;
      readonly commentId: number;
      readonly request?: EventRequestLike;
      readonly source?: "public" | "admin";
      comment?: {
        id: number;
        meta?: CommentMetaItem[];
      };
    }) => void | Promise<void>;
    "comments:hydrate-batch-plan": (payload: {
      readonly db: RinD1Database;
      readonly scope: "public" | "admin";
      readonly commentIds: readonly number[];
      readonly statements: unknown[];
      readonly applyResults: Array<
        (
          results: ReadonlyArray<{ results?: unknown[] }>,
          offset: number,
          comments: Array<Record<string, unknown>>,
        ) => number
      >;
    }) => void | Promise<void>;
    "comment:after-delete": (payload: {
      readonly db?: RinD1Database;
      readonly commentId: number;
      readonly entryId?: number;
    }) => void | Promise<void>;
    "comment:after-batch": (payload: {
      readonly db: RinD1Database;
      readonly commentIds: readonly number[];
      readonly action: string;
    }) => void | Promise<void>;
  }
}
