import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { readPlannerSnapshot } from "../dist-electron/electron/planner-repository.js";
import { createTestDatabase } from "./helpers/database.mjs";

test("初期DBに228科目・32学期・1年次Q1が作成される", (t) => {
  const { connection, directory } = createTestDatabase(t);
  const snapshot = readPlannerSnapshot();

  assert.equal(connection.name, join(directory, "course-planner.sqlite3"));
  assert.equal(connection.pragma("user_version", { simple: true }), 3);
  assert.equal(connection.pragma("foreign_keys", { simple: true }), 1);
  assert.equal(snapshot.catalog.length, 228);
  assert.equal(
    connection.prepare("SELECT COUNT(*) FROM terms").pluck().get(),
    32,
  );

  assert.deepEqual(snapshot.currentTerm, {
    id: 1,
    termNo: 1,
    academicYear: 2027,
    quarter: 1,
    yearLevel: 1,
    closedAt: null,
  });
  assert.deepEqual(snapshot.basketCourseIds, []);
  assert.deepEqual(snapshot.currentEnrollments, []);
  assert.deepEqual(snapshot.acquiredEnrollments, []);
  assert.deepEqual(snapshot.failedEnrollments, []);
});