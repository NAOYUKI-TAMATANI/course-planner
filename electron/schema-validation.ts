import Database from "better-sqlite3";
import { createTables } from "./schema.js";

type SchemaEntry = {
  type: string;
  name: string;
  tbl_name: string;
  sql: string;
};

const readDefinitions = (
  connection: Database.Database
): SchemaEntry[] => {
  return connection
    .prepare<[], SchemaEntry>(`
    SELECT type, name, tbl_name, sql
    FROM sqlite_schema
    WHERE sql IS NOT NULL
      AND name NOT GLOB 'sqlite_*'
    ORDER BY type, name
    `)
    .all()
    .map((entry) => ({
      ...entry,
      sql: entry.sql
        .split(/('(?:''|[^'])*')/g)
        .map((part, index) =>
          index % 2 === 1
            ? part
            : part.replace(/\s+/g, "").toLowerCase()
        )
        .join(""),
    }));
};

export const validateSchema = (
  connection: Database.Database,
  createReference = createTables,
): void => {
  const reference = new Database(":memory:");

  try {
    createReference(reference);

    const expected = readDefinitions(reference);
    const actual = readDefinitions(connection);

    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      throw new Error("DB構造が対応する定義と一致しません。");
    }
  } finally {
    reference.close();
  }

  const foreignKeyErrors = connection
    .prepare("PRAGMA foreign_key_check")
    .all();

  if (foreignKeyErrors.length > 0) {
    throw new Error("DBの外部キー検査に失敗しました。");
  }

  const integrityCheck = connection.pragma("integrity_check", {
    simple: true,
  });

  if (integrityCheck !== "ok") {
    throw new Error("DBの整合性検査に失敗しました。");
  }
};