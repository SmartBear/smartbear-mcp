/**
 * Pact V4 consumer test for the Swagger Functional Testing "list environments" call.
 *
 * What it is: a contract between this MCP server (consumer "smartbear-mcp") and the
 * aqa backend management server (provider "aqa-mgmtapp"), which serves the public
 * API `GET https://api.reflect.run/v1/environments`. The test calls the real
 * `FunctionalTestingAPI.listEnvironments()` against a Pact mock server and writes the
 * contract to ./pacts-sft/smartbear-mcp-aqa-mgmtapp.json.
 *
 * How to run (from the repo root):
 *   npx vitest run --config vitest.pact.config.ts src/swagger/functional-testing/environments.pact.test.ts
 *
 * The pact goes to ./pacts-sft (not ./pacts) so it stays apart from the existing
 * PactFlow contracts. The .github/workflows/pact-sft.yml workflow publishes it.
 */

import path from "node:path";
import { Matchers, PactV4 } from "@pact-foundation/pact";
import { describe, expect, it } from "vitest";
import { FunctionalTestingAPI } from "../client/functional-testing-api";

const { like, eachLike, integer } = Matchers;

const provider = new PactV4({
  consumer: "smartbear-mcp",
  provider: "aqa-mgmtapp",
  dir: path.resolve(process.cwd(), "pacts-sft"),
  logLevel: "error",
});

describe("Functional Testing - environments", () => {
  it("GET /v1/environments - lists the environment profiles of an API Hub account", () =>
    provider
      .addInteraction()
      .given("account is an API Hub account with environments")
      .uponReceiving("a request to list environment profiles")
      .withRequest("GET", "/v1/environments", (b) => {
        b.headers({ "X-API-KEY": like("test-api-key") });
      })
      .willRespondWith(200, (b) => {
        b.jsonBody({
          environments: eachLike({
            id: integer(12),
            name: like("Staging"),
          }),
        });
      })
      .executeTest(async (mockServer) => {
        const api = new FunctionalTestingAPI(
          () => "test-api-key",
          "smartbear-mcp-pact-test",
          `${mockServer.url}/v1`,
        );

        await expect(api.listEnvironments()).resolves.toEqual({
          environments: [{ id: 12, name: "Staging" }],
        });
      }));
});
