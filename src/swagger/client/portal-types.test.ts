import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  CreateProductArgsSchema,
  CreateTableOfContentsArgsSchema,
  ProductOutputSchema,
  PublishOutputSchema,
  UpdateProductArgsSchema,
} from "./portal-types";

describe("product visibility schemas", () => {
  const createBase = {
    portalId: "portal-123",
    type: "new",
    name: "Product",
    slug: "product",
  };

  it.each([
    "visible",
    "hidden",
    "conditional",
  ])("accepts visibility '%s' on create and update", (visibility) => {
    expect(
      CreateProductArgsSchema.safeParse({ ...createBase, visibility }).success,
    ).toBe(true);
    expect(
      UpdateProductArgsSchema.safeParse({ productId: "p-1", visibility })
        .success,
    ).toBe(true);
  });

  it("rejects an unknown visibility value", () => {
    expect(
      CreateProductArgsSchema.safeParse({ ...createBase, visibility: "nope" })
        .success,
    ).toBe(false);
    expect(
      UpdateProductArgsSchema.safeParse({
        productId: "p-1",
        visibility: "nope",
      }).success,
    ).toBe(false);
  });

  it("no longer has the removed hidden flag in the input schemas", () => {
    expect(CreateProductArgsSchema.shape).not.toHaveProperty("hidden");
    expect(UpdateProductArgsSchema.shape).not.toHaveProperty("hidden");
  });

  it("includes visibility in the product output", () => {
    const parsed = ProductOutputSchema.parse({
      id: "p-1",
      visibility: "conditional",
    });
    expect(parsed.visibility).toBe("conditional");
  });
});

// Collects JSON paths where a bare boolean is used as a property schema,
// which some MCP clients/validators reject ("Bare `false` used where a schema
// object is expected"). `{ "not": {} }` is the portable always-false form.
function findBareBooleanSchemas(node: unknown, path = "$"): string[] {
  if (!node || typeof node !== "object") {
    return [];
  }
  const found: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    const child = `${path}.${key}`;
    if (key === "properties" && value && typeof value === "object") {
      for (const [prop, schema] of Object.entries(value)) {
        if (typeof schema === "boolean") {
          found.push(`${child}.${prop}`);
        }
      }
    }
    found.push(...findBareBooleanSchemas(value, child));
  }
  return found;
}

describe("portal input schemas", () => {
  it("CreateTableOfContentsArgsSchema has no bare boolean property schemas", () => {
    const json = z.toJSONSchema(CreateTableOfContentsArgsSchema, {
      io: "input",
    });
    expect(findBareBooleanSchemas(json)).toEqual([]);
  });
});

describe("portal output schemas portability", () => {
  it("PublishOutputSchema uses anyOf for nullable fields and explicit additionalProperties", () => {
    const json = z.toJSONSchema(PublishOutputSchema, { io: "output" }) as any;
    expect(json.additionalProperties).toBe(true);
    expect(json.properties.liveUrl.type).toBeUndefined();
    expect(json.properties.liveUrl.anyOf.map((b: any) => b.type)).toEqual([
      "string",
      "null",
    ]);
  });
});
