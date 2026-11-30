import { describe, expect, it } from "vitest";
import {
  applyFirstActiveState,
  applyLayoutDefaults,
} from "../client/layout-defaults.js";

describe("applyLayoutDefaults", () => {
  const layout = {
    systemFields: [
      { name: "priority", fieldTypeName: "LOOKUPLIST" },
      { name: "component", fieldTypeName: "MULTILOOKUPLIST" },
    ],
    defaultValues: {
      priority: 5,
      component: 7,
      str1: "Tony",
      lookup19: 3,
    },
  } as any;

  it("routes system defaults to the top level and UDF defaults to udfFields", () => {
    const args: Record<string, any> = { name: "x" };

    const defaults = applyLayoutDefaults(args, layout);

    expect(args).toEqual({
      name: "x",
      priority: 5,
      component: [7], // MULTILOOKUPLIST system default wrapped
      udfFields: { str1: "Tony", lookup19: 3 },
    });
    expect(defaults).toBe(layout.defaultValues);
  });

  it("never replaces a value the caller set, at the top level or in udfFields", () => {
    const args: Record<string, any> = {
      priority: 9,
      component: [1, 2],
      lookup19: 8, // UDF given at the top level
      udfFields: { str1: "Mine" },
    };

    applyLayoutDefaults(args, layout);

    expect(args).toEqual({
      priority: 9,
      component: [1, 2],
      lookup19: 8,
      udfFields: { str1: "Mine" },
    });
  });

  it("keeps an array default for a MULTILOOKUPLIST system field as is", () => {
    const args: Record<string, any> = {};
    applyLayoutDefaults(args, {
      systemFields: [{ name: "component", fieldTypeName: "MULTILOOKUPLIST" }],
      defaultValues: { component: [4, 5] },
    } as any);
    expect(args.component).toEqual([4, 5]);
  });

  it("creates an empty udfFields and returns {} when the layout has no defaults", () => {
    const args: Record<string, any> = {};
    expect(applyLayoutDefaults(args, {} as any)).toEqual({});
    expect(args).toEqual({ udfFields: {} });
  });
});

describe("applyFirstActiveState", () => {
  const layout = {
    listOptions: {
      testCaseState: [
        { id: 1, isArchived: true },
        { id: 2, isArchived: false },
        { id: 3, isArchived: false },
      ],
    },
  } as any;

  it("sets the first non-archived option when the state is empty", () => {
    const args: Record<string, any> = {};
    applyFirstActiveState(args, layout, "testCaseState");
    expect(args.testCaseState).toBe(2);
  });

  it("keeps a state the caller set", () => {
    const args: Record<string, any> = { testCaseState: 3 };
    applyFirstActiveState(args, layout, "testCaseState");
    expect(args.testCaseState).toBe(3);
  });

  it("does nothing when there is no active option for that field", () => {
    const args: Record<string, any> = {};
    applyFirstActiveState(args, layout, "testSuiteState");
    expect(args).toEqual({});
  });
});
