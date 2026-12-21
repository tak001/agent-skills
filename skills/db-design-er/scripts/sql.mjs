import sql from "node-sql-parser";

const dialects = new Map([
  ["postgresql", "PostgreSQL"],
  ["mysql", "MySQL"],
  ["sqlite", "SQLite"],
]);

function tableName(tables) {
  if (tables?.length !== 1 || tables[0].db || tables[0].schema)
    throw Error("Use one unqualified table name");
  return identifier(tables[0].table);
}

function identifier(value) {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value))
    throw Error("Unsupported SQL identifier");
  return value;
}

function columnName({ column }) {
  return identifier(column?.expr?.value ?? column);
}

function typeLabel({ dataType, length, scale, suffix }) {
  const args = [length, scale].filter((n) => n != null);
  const label = dataType + (args.length ? "(" + args.join(",") + ")" : "") +
    (suffix?.length ? " " + suffix.join(" ") : "");
  if (!dataType || !/^[a-zA-Z0-9_ (),]+$/.test(label))
    throw Error("Unsupported SQL type");
  return label;
}

export function parseSql(text, dialect = "postgresql") {
  const database = dialects.get(String(dialect).toLowerCase());
  if (!database) throw Error("Expected dialect postgresql, mysql or sqlite");
  let statements;
  try {
    statements = new sql.Parser().astify(text, { database });
  } catch (error) {
    const line = error.location?.start.line ?? "?";
    throw Error("Cannot parse " + database + " DDL at line " + line);
  }
  const tables = new Map();
  const edges = [];
  for (const stmt of [statements].flat()) {
    if (stmt?.type !== "create" || stmt.keyword !== "table" ||
        !stmt.create_definitions?.length || stmt.query_expr)
      throw Error("Expected CREATE TABLE statements only");
    const id = tableName(stmt.table);
    if (tables.has(id)) throw Error("Duplicate table: " + id);
    const columns = Object.create(null);
    const primary = new Set();
    const unique = [];
    const refs = [];
    for (const def of stmt.create_definitions) {
      let keys;
      if (def.resource === "column") {
        const key = columnName(def.column);
        if (Object.hasOwn(columns, key)) throw Error("Duplicate column: " + key);
        columns[key] = [typeLabel(def.definition), def.nullable?.type !== "not null"];
        keys = [key];
        if (def.primary_key) primary.add(key);
        if (def.unique) unique.push(keys);
      } else {
        const kind = def.constraint_type?.toLowerCase() ?? "";
        if (kind === "check" || def.resource === "index") continue;
        keys = def.definition.map(columnName);
        if (kind === "primary key") keys.forEach((k) => primary.add(k));
        else if (kind.startsWith("unique")) unique.push(keys);
        else if (!def.reference_definition) throw Error("Unsupported table constraint");
      }
      const ref = def.reference_definition;
      if (ref) {
        if (ref.definition?.length !== keys.length)
          throw Error("Specify matching foreign key columns");
        refs.push({ keys, target: tableName(ref.table), remote: ref.definition.map(columnName) });
      }
    }
    const groups = [...unique, [...primary]].filter((g) => g.length);
    for (const k of groups.flat()) {
      if (!Object.hasOwn(columns, k)) throw Error("Unknown key column: " + k);
    }
    for (const [k, col] of Object.entries(columns)) {
      if (primary.has(k)) col[1] = false;
      col.push([
        primary.has(k) && "PK",
        unique.some((g) => g.length === 1 && g[0] === k) && "UQ",
        refs.some((r) => r.keys.includes(k)) && "FK",
      ].filter(Boolean).join(" "));
    }
    tables.set(id, { columns, view: false });
    for (const { keys, target, remote } of refs) {
      const single = groups.some((g) => g.every((k) => keys.includes(k)));
      if (keys.some((k) => !Object.hasOwn(columns, k)))
        throw Error("Unknown foreign key column in " + id);
      edges.push([id, target, keys.join(", "), remote.join(", "), single,
        keys.every((k) => !columns[k][1])]);
    }
  }
  // Tables may reference tables declared later in the file.
  for (const [, target, , remote] of edges) {
    const parent = tables.get(target);
    if (!parent || remote.split(", ").some((k) => !Object.hasOwn(parent.columns, k)))
      throw Error("Unknown foreign key target: " + target + "." + remote);
  }
  if (!tables.size) throw Error("No tables in SQL input");
  return { tables, edges };
}
