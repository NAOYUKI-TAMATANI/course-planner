import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "../dist-electron/electron/database.js";
import { isManagedBackupPath } from "../dist-electron/electron/database-backup.js";
import { readCatalogImportContext } from "../dist-electron/electron/catalog-import-context.js";
import { importCatalogWithBackup } from "../dist-electron/electron/catalog-import-service.js";
import { commitCatalogImport } from "../dist-electron/electron/catalog-import-write.js";
import {
  addCourseToBasket, registerBasketCourses, saveDraftGrade, advanceTerm, correctGrade, readPlannerSnapshot,
} from "../dist-electron/electron/planner-repository.js";
import { createTestDatabase } from "./helpers/database.mjs";
import { buildCatalogImportPreview } from "../dist-electron/src/lib/catalog-import-preview.js";
import { getCatalogRequirementWarnings } from "../dist-electron/src/lib/catalog-import-warnings.js";

const example = JSON.parse(readFileSync(
  new URL("../examples/catalog-import-example.json", import.meta.url), "utf8",
));

// 一時DBとテスト用の取込データを用意し、取込要求の作成・実行を共通化する。
const setup = (t) => {
  const { connection, directory } = createTestDatabase(t);
  const data = structuredClone(example);
  const choices = [{
    importKey: data.courses[0].importKey,
    action: "existing",
    courseId: "c001",
  }];
  const request = (value = data, selected = choices) => ({
    bytes: Buffer.from(JSON.stringify(value)),
    expectedRevision: readCatalogImportContext(connection).revision,
    choices: selected,
  });
  const apply = (value = data, selected = choices) =>
    importCatalogWithBackup(connection, directory, request(value, selected));

  // 画面と同じ対応内容から、卒業要件に関する注意文を取得する。
  const warnings = (value = data, selected = choices) => {
    const context = readCatalogImportContext(connection);
    const preview = buildCatalogImportPreview(value, context, selected);
    return getCatalogRequirementWarnings(value, context, preview.rows);
  };

  return {
    connection, directory, data, choices, request, apply, warnings,
  };
};

test("更新前のバックアップ・原本ハッシュ・コード保持・直近2件の保持", async (t) => {
  const { connection, directory, data, request, apply } = setup(t);
  connection.prepare(
    "UPDATE courses SET course_code = 'OFFICIAL-1' WHERE id = 'c001'",
  ).run();
  const before = readCatalogImportContext(connection);
  data.courses[0].name = "正式な科目名";
  data.courses[0].units = 2;

  const input = {
    ...request(),
    bytes: Buffer.from("\uFEFF" + JSON.stringify(data)),
  };
  const result = await importCatalogWithBackup(connection, directory, input);

  assert.equal(result.importedCount, 1);
  assert.equal(result.warning, null);
  const after = readCatalogImportContext(connection);
  assert.equal(after.courses.find((course) => course.id === "c001").units, 2);
  assert.equal(
    after.courses.find((course) => course.id === "c001").courseCode,
    "OFFICIAL-1",
  );
  assert.deepEqual(
    after.courses.find((course) => course.id === "c002"),
    before.courses.find((course) => course.id === "c002"),
  );

  const backup = new Database(result.backupPath, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    assert.deepEqual(readCatalogImportContext(backup), before);
  } finally {
    backup.close();
  }

  const hash = createHash("sha256").update(input.bytes).digest("hex");
  assert.equal(connection.prepare(
    "SELECT source_hash FROM import_batches WHERE id = ?",
  ).pluck().get(result.batchId), hash);
  assert.equal(isManagedBackupPath(result.backupPath, directory), true);

  await apply();
  await apply();
  assert.equal(readdirSync(join(directory, "catalog-backups")).length, 2);
});

test("科目名・単位を更新しても成績・F・訂正・仮成績を保持する", async (t) => {
  const { directory, data, apply } = setup(t);

  for (const [courseId, grade] of [["c001", "S"], ["c004", "F"]]) {
    addCourseToBasket(courseId);
    registerBasketCourses();
    saveDraftGrade(readPlannerSnapshot().currentEnrollments[0].id, grade);
    advanceTerm();
  }

  correctGrade(
    readPlannerSnapshot().acquiredEnrollments[0].id,
    "S", "A", "成績票確認",
  );
  addCourseToBasket("c009");
  registerBasketCourses();
  saveDraftGrade(readPlannerSnapshot().currentEnrollments[0].id, "B");

  const before = readPlannerSnapshot();
  data.courses[0].name = "変更後の名称";
  data.courses[0].units = 3;
  const { snapshot } = await apply();

  for (const key of [
    "currentTerm", "acquiredEnrollments", "failedEnrollments",
    "gradeCorrections", "currentEnrollments", "gpaEntries",
  ]) {
    assert.deepEqual(snapshot[key], before[key], key);
  }
  assert.equal(snapshot.graduationProgress.totalEarnedUnits, 1);

  closeDatabase();
  openDatabase(directory, true);
  assert.deepEqual(readPlannerSnapshot(), snapshot);
});

test("新規科目・前提OR・卒業要件の切替と旧版の保持", async (t) => {
  const { connection, data, choices, apply, warnings } = setup(t);
  addCourseToBasket("c001");
  registerBasketCourses();
  saveDraftGrade(readPlannerSnapshot().currentEnrollments[0].id, "S");
  advanceTerm();

  const oldSetId = readPlannerSnapshot().graduationRequirements.requirementSet.id;
  const base = data.courses[0];

  // A・Bが相互参照していても、C→A→Bの順に取得できるOR条件を作る。
  data.courses.push(
    { ...base, importKey: "a", name: "追加A", prerequisiteGroups: [["b", "c"]] },
    { ...base, importKey: "b", name: "追加B", prerequisiteGroups: [["a"]] },
    { ...base, importKey: "c", name: "追加C" },
  );
  choices.push(...["a", "b", "c"].map((importKey) => ({
    importKey, action: "new", courseId: null,
  })));

  const rule = (
    ruleKey, kind, requiredUnits, courseKeys, parentRuleKey = null,
  ) => ({
    ruleKey, kind, requiredUnits, courseKeys, parentRuleKey,
    majorLabel: "テスト",
    categoryLabel: ruleKey,
    note: "",
    badge: "選択",
    displayRow: kind !== "total",
  });

  data.requirementSet = {
    name: "テスト正式要件",
    totalUnits: 4,
    sourceTitle: "テスト資料",
    provisional: false,
    rules: [
      rule("field", "field", 1, [base.importKey], "category"),
      rule("total", "total", 4, []),
      rule("category", "category", 4, [base.importKey, "a", "b", "c"]),
    ],
  };

  // 卒業要件へ明示的に割り当てた場合は、注意を表示しない。
  assert.deepEqual(warnings(), []);
  const result = await apply();
  assert.equal(result.importedCount, 4);
  assert.equal(result.snapshot.catalog.length, 231);
  assert.notEqual(result.requirementSetId, oldSetId);
  assert.equal(connection.prepare(
    "SELECT COUNT(*) FROM requirement_sets WHERE id = ?",
  ).pluck().get(oldSetId), 1);

  const rules = result.snapshot.graduationRequirements.requirements;
  const field = rules.find((item) => item.ruleKey === "field");
  const category = rules.find((item) => item.ruleKey === "category");
  assert.equal(field.parentId, category.id);
  assert.equal(
    result.snapshot.graduationProgress.earnedUnitsByRequirementId[field.id], 1,
  );
  assert.equal(
    result.snapshot.graduationProgress.earnedUnitsByRequirementId[category.id], 1,
  );

  const added = result.snapshot.catalog.find((course) => course.name === "追加A");
  assert.notEqual(added.id, "a");
  assert.equal(result.snapshot.coursePrerequisites.filter(
    (item) => item.courseId === added.id && item.groupNo === 1,
  ).length, 2);
  assert.deepEqual(connection.prepare("PRAGMA foreign_key_check").all(), []);
});

test("不正JSON・不正UTF-8・重複対応・循環・古い確認を拒否する", async (t) => {
  const { connection, directory, data, choices, request } = setup(t);
  const before = readCatalogImportContext(connection);
  const count = connection.prepare(
    "SELECT COUNT(*) FROM import_batches",
  ).pluck().get();
  const base = data.courses[0];

  const invalid = [
    { ...request(), bytes: Buffer.from("{") },
    { ...request(), bytes: new Uint8Array([255]) },
    request({ ...data, unexpected: true }),
    request({ ...data, admissionYear: 2028 }),
    request(
      { ...data, courses: [base, { ...base, importKey: "duplicate" }] },
      [choices[0], { ...choices[0], importKey: "duplicate" }],
    ),
    request({
      ...data,
      courses: [
        { ...base, importKey: "a", prerequisiteGroups: [["b"]] },
        { ...base, importKey: "b", prerequisiteGroups: [["a"]] },
      ],
    }, ["a", "b"].map((importKey) => ({
      importKey, action: "new", courseId: null,
    }))),
    { ...request(), choices: [] },
  ];

  for (const input of invalid) {
    await assert.rejects(() =>
      importCatalogWithBackup(connection, directory, input),
    );
    assert.deepEqual(readCatalogImportContext(connection), before);
    assert.equal(connection.prepare(
      "SELECT COUNT(*) FROM import_batches",
    ).pluck().get(), count);
  }

  assert.equal(existsSync(join(directory, "catalog-backups")), false);

  const stale = request();
  addCourseToBasket("c001");
  const changed = readPlannerSnapshot();
  await assert.rejects(
    () => importCatalogWithBackup(connection, directory, stale),
    /確認後/,
  );
  assert.deepEqual(readPlannerSnapshot(), changed);
});

test("履修中の受講条件変更とバックアップ保存失敗では更新しない", async (t) => {
  const { connection, directory, data, request, apply } = setup(t);
  addCourseToBasket("c001");
  registerBasketCourses();
  const before = readCatalogImportContext(connection);

  for (const change of [
    { active: false }, { minimumYear: 2 }, { quarters: [2, 3] },
  ]) {
    await assert.rejects(
      () => apply({
        ...data,
        courses: [{ ...data.courses[0], ...change }],
      }),
      /履修中/,
    );
    assert.deepEqual(readCatalogImportContext(connection), before);
  }

  const blocked = join(directory, "blocked");
  writeFileSync(blocked, "保存先ではなく通常のファイル");
  await assert.rejects(() =>
    importCatalogWithBackup(connection, blocked, request()),
  );
  assert.deepEqual(readCatalogImportContext(connection), before);
});

test("DB書込の途中で失敗した場合は科目変更と取込履歴を取り消す", (t) => {
  const { connection, data, choices, request } = setup(t);
  const before = readCatalogImportContext(connection);
  const batches = connection.prepare(
    "SELECT * FROM import_batches ORDER BY id",
  ).all();

  // 開講Qの保存時に意図的なエラーを起こし、途中までの変更が残らないか検証する。
  connection.exec(`
    CREATE TRIGGER simulate_catalog_failure BEFORE INSERT ON course_offerings
    BEGIN SELECT RAISE(ABORT, 'test write failure'); END;
  `);
  data.courses[0].name = "保存に失敗する名称";
  data.courses[0].units = 9;
  const input = request();
  const hash = createHash("sha256").update(input.bytes).digest("hex");

  assert.throws(
    () => commitCatalogImport(
      connection, data, choices, input.expectedRevision, hash,
    ),
    /test write failure/,
  );
  assert.deepEqual(readCatalogImportContext(connection), before);
  assert.deepEqual(connection.prepare(
    "SELECT * FROM import_batches ORDER BY id",
  ).all(), batches);
});

test("卒業要件を更新せず新規科目を追加する場合は未割り当てを知らせる", async (t) => {
  const { data, choices, apply, warnings } = setup(t);
  Object.assign(data.courses[0], {
    name: "追加の専門科目",
    majorCategory: "専門",
    subCategory: "マネジメント",
    gradBucket: "専門科目",
  });
  choices[0].action = "new";
  choices[0].courseId = null;

  assert.equal(warnings().length, 1);
  assert.match(warnings()[0], /新規1科目.*未割り当て.*追加の専門科目/);
  const before = readPlannerSnapshot().graduationRequirements;
  const { snapshot } = await apply();
  assert.deepEqual(snapshot.graduationRequirements, before);

  // 注意文どおり、総単位には加算されても専門区分には加算されない。
  const course = snapshot.catalog.find((item) => item.name === "追加の専門科目");
  addCourseToBasket(course.id);
  registerBasketCourses();
  saveDraftGrade(readPlannerSnapshot().currentEnrollments[0].id, "A");
  advanceTerm();

  const after = readPlannerSnapshot();
  const major = after.graduationRequirements.requirements.find(
    (rule) => rule.ruleKey === "major",
  );
  assert.equal(after.graduationProgress.totalEarnedUnits, 1);
  assert.equal(after.graduationProgress.earnedUnitsByRequirementId[major.id], 0);
});

test("既存科目の分類変更では現在の卒業要件の割り当てが残ると知らせる", async (t) => {
  const { data, apply, warnings } = setup(t);
  const before = readPlannerSnapshot().graduationRequirements;
  Object.assign(data.courses[0], {
    majorCategory: "専門",
    subCategory: "マネジメント",
    gradBucket: "専門科目",
  });

  assert.equal(warnings().length, 1);
  assert.match(warnings()[0], /分類を変更する1科目.*現在の割り当てを維持/);
  assert.match(warnings()[0], /アカデミックリテラシー/);

  const { snapshot } = await apply();
  assert.deepEqual(snapshot.graduationRequirements, before);
});

test("総単位・自由選択の参照だけでは区分への割り当てとせず、対象外は警告しない", (t) => {
  const { connection, choices, warnings } = setup(t);

  // テスト用DBから区分別の割り当てだけを外す。
  connection.prepare(`
    DELETE FROM requirement_courses
    WHERE course_id = 'c001'
      AND requirement_id IN (
        SELECT id FROM graduation_requirements WHERE kind NOT IN ('total', 'free')
      )
  `).run();

  assert.equal(warnings().length, 1);
  assert.match(warnings()[0], /既存1科目.*未割り当て/);
  assert.deepEqual(warnings(undefined, []), []);

  choices[0].action = "skip";
  choices[0].courseId = null;
  assert.deepEqual(warnings(), []);
});