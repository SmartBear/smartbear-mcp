import { z } from "zod";

/**
 * `z.looseObject` emits `additionalProperties: {}` in JSON Schema, which
 * constrains nothing and is flagged by schema-portability linters. Spell it
 * as an explicit `additionalProperties: true` instead.
 */
export function looseObject<T extends z.ZodRawShape>(shape: T) {
  return z.looseObject(shape).meta({ additionalProperties: true });
}

/**
 * `z.string().nullable()` emits `type: ["string", "null"]`, which single-`type`
 * dialects (e.g. Gemini function declarations) reject. A union with a null
 * literal emits the more portable `anyOf: [{type: "string"}, {type: "null"}]`.
 */
export function nullableString() {
  // z.literal(null) (not z.null()) keeps Zod from collapsing the union back
  // into `type: ["string", "null"]`.
  return z.union([z.string(), z.literal(null)]);
}
