import { describe, it, expect } from "vitest";
import { number, objectField } from "./api";
describe("request builder", () => {
  it("accepts optional and string-valued headers", () => {
    expect(objectField(" ")).toEqual({});
    expect(objectField('{"Accept":"text/plain"}')).toEqual({
      Accept: "text/plain",
    });
  });
  it("rejects invalid header shapes", () => {
    for (const input of ["[]", "null", '{"a":1}', "bad"])
      expect(() => objectField(input)).toThrow();
  });
});
describe("dashboard metrics", () => {
  it("distinguishes unmeasured values from zero", () => {
    expect(number(null, "%")).toBe("—");
    expect(number(0, "%")).toBe("0%");
  });
});
