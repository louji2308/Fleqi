import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, readApiConfig } from "../src/config.js";

describe("API configuration", () => {
  it("uses the documented defaults", () => {
    const config = readApiConfig({}, "C:/work");
    expect(config.port).toBe(4000);
    expect(config.databasePath).toBe(resolve("C:/work", "apps/api/data/workspace.db"));
    expect(config.origins).toEqual(["http://localhost:5173", "http://127.0.0.1:5173"]);
    expect(config.secureCookies).toBe(false);
    expect(config.heartbeatMs).toBe(15_000);
  });

  it("reads explicit values", () => {
    const config = readApiConfig(
      {
        FLEQI_PORT: "8080",
        FLEQI_DB_PATH: "C:/data/fleqi.db",
        FLEQI_ORIGIN: "https://app.fleqi.test, http://localhost:5173",
        FLEQI_SECURE_COOKIES: "true",
        FLEQI_SSE_HEARTBEAT_MS: "0"
      },
      "C:/work"
    );
    expect(config.port).toBe(8080);
    expect(config.databasePath).toBe(resolve("C:/data/fleqi.db"));
    expect(config.origins).toEqual(["https://app.fleqi.test", "http://localhost:5173"]);
    expect(config.secureCookies).toBe(true);
    expect(config.heartbeatMs).toBe(0);
  });

  it("accepts the host-injected PORT when FLEQI_PORT is absent", () => {
    expect(readApiConfig({ PORT: "10000" }, "C:/work").port).toBe(10_000);
    expect(readApiConfig({ PORT: "10000", FLEQI_PORT: "8080" }, "C:/work").port).toBe(8080);
  });

  it("lists every problem at once instead of failing on the first", () => {
    try {
      readApiConfig({
        FLEQI_PORT: "seventy",
        FLEQI_ORIGIN: "ftp://nope",
        FLEQI_SECURE_COOKIES: "maybe",
        FLEQI_SSE_HEARTBEAT_MS: "-1"
      });
      throw new Error("expected a ConfigError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const problems = (error as ConfigError).problems;
      expect(problems).toHaveLength(4);
      expect(problems.join("\n")).toMatch(/FLEQI_PORT/);
      expect(problems.join("\n")).toMatch(/FLEQI_ORIGIN/);
      expect(problems.join("\n")).toMatch(/FLEQI_SECURE_COOKIES/);
      expect(problems.join("\n")).toMatch(/FLEQI_SSE_HEARTBEAT_MS/);
    }
  });
});
