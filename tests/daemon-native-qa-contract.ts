import { z } from "zod";
import { EvidenceRefSchema } from "../src/core/contracts.ts";

/** One canonical typed JSON boundary for the Bun QA fixture and Node assertions. */
export const NestedQaEvidenceSchema = z.strictObject({
  badRejected: z.boolean(),
  missingRejected: z.boolean(),
  unchanged: z.boolean(),
  read: z.string(),
  refs: z.array(EvidenceRefSchema),
  evidence: EvidenceRefSchema,
  unsupportedRejected: z.boolean(),
  malformedRejected: z.boolean(),
  nestedRendered: z.boolean(),
  hashFailure: z.string(),
  missingFailure: z.string(),
});
export type NestedQaEvidenceOutput = z.infer<typeof NestedQaEvidenceSchema>;
