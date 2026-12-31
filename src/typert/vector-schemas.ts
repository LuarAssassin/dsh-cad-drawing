import { z } from "zod";

const Box = z.tuple([z.number(), z.number(), z.number(), z.number()]);

export const VectorSceneMetaSchema = z.strictObject({
  origin: z.tuple([z.number(), z.number()]),
  bounds: Box,
  fitBounds: Box,
  segmentCount: z.number().int().min(0),
  triangleVertexCount: z.number().int().min(0),
  levels: z.array(
    z.strictObject({
      refPpw: z.number().positive().nullable(),
      firstTile: z.number().int().min(0),
      tileCount: z.number().int().min(0),
      segments: z.number().int().min(0),
      triangles: z.number().int().min(0),
    }),
  ),
  tiles: z.array(
    z.tuple([
      z.number().int().min(0),
      z.number(),
      z.number(),
      z.number(),
      z.number(),
      z.number(),
      z.number(),
      z.number().int().min(0),
      z.number().int().min(0),
      z.number().min(0),
    ]),
  ),
  layers: z.array(
    z.strictObject({
      name: z.string(),
      color: z.string(),
      visible: z.boolean(),
    }),
  ),
  patterns: z.array(
    z.strictObject({
      elements: z.array(z.number()).length(8),
      count: z.number().int().min(0).max(8),
      total: z.number().min(0),
    }),
  ),
  indexMs: z.number().optional(),
  docRev: z.number().int().min(0).optional(),
});

export const OpenVectorResultSchema = z.union([
  z.strictObject({
    supported: z.literal(false),
    reason: z.enum(["cli", "serve"]),
  }),
  z.strictObject({
    supported: z.literal(true),
    token: z.string(),
    route: z.string().nullable(),
    meta: VectorSceneMetaSchema,
  }),
]);

export const OpaqueTokenSchema = z.string().regex(/^[\w-]{16,80}$/);
