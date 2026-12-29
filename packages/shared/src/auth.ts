import { z } from "zod";

export const revokeOtherSessionsResponseSchema = z.object({
  revoked: z.number().int().nonnegative(),
});

export type RevokeOtherSessionsResponse = z.infer<
  typeof revokeOtherSessionsResponseSchema
>;
