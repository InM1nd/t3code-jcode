import * as Schema from "effect/Schema";
import { NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

// Claude's server-side advisor runs on its own model at its own rates. Its tokens appear only in
// the response's `usage.iterations`, never in the executor totals the turn usage reports.
export const TurnAdvisorUsage = Schema.Struct({
  models: Schema.Array(TrimmedNonEmptyString),
  calls: PositiveInt,
  inputTokens: NonNegativeInt,
  cacheReadTokens: NonNegativeInt,
  cacheCreationTokens: NonNegativeInt,
  outputTokens: NonNegativeInt,
});
export type TurnAdvisorUsage = typeof TurnAdvisorUsage.Type;
