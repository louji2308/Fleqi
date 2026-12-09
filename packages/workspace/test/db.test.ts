import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, migrate, openDatabase } from "../src/db.js";

describe("schema", () => {
  it("applies every migration exactly once", () => {
    const db = new DatabaseSync(":memory:");
    expect(migrate(db)).toBeGreaterThan(0);
    expect(migrate(db)).toBe(0);
    const rows = db.prepare("SELECT COUNT(*) AS n FROM schema_migration").get() as { n: number };
    expect(Number(rows.n)).toBe(MIGRATIONS.length);
  });

  it("enables foreign keys so an assignment cannot dangle", () => {
    const db = openDatabase(":memory:");
    expect(() =>
      db
        .prepare(
          `INSERT INTO assignment (id, workspace_id, mission_id, account_id, arm, assigned_at)
           VALUES ('a', 'w', 'm', 'c', 'control', '2026-01-01T00:00:00.000Z')`
        )
        .run()
    ).toThrow(/FOREIGN KEY/);
  });
});
