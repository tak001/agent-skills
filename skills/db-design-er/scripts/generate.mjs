import { parseSql } from "./sql.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import prisma from "@prisma/prisma-schema-wasm";
import { instance } from "@viz-js/viz";

const read = (file) => readFileSync(file, "utf8");
const name = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value))
    throw Error("Unsupported identifier: " + value);
  return value;
};
const physical = (item) => name(item.dbName ?? item.name);
function parse(schema, dialect) {
  if (/\.sql$/i.test(schema)) return parseSql(read(schema), dialect);
  const prismaSchema = read(schema);
  if (/^[^/\n]*@ignore\b/m.test(prismaSchema))
    throw Error("Ignored fields/models require a separate design schema");
  const { models } = JSON.parse(
    prisma.get_dmmf(JSON.stringify({ prismaSchema })),
  ).datamodel;
  const views = new Set(
    [...prismaSchema.matchAll(/^\s*view\s+(\w+)\s*\{/gm)].map((m) => m[1]),
  );
  const tables = new Map();
  const edges = [];
  for (const model of models) {
    const id = physical(model);
    if (tables.has(id)) throw Error("Duplicate table: " + id);
    const columns = Object.create(null);
    const primary = model.primaryKey?.fields ?? [];
    const relations = model.fields.filter((f) => f.relationFromFields?.length);
    for (const f of model.fields.filter((f) => f.kind !== "object")) {
      const [type, args] = f.nativeType ?? [f.type, []];
      const label =
        type +
        (args.length ? "(" + args.join(",") + ")" : "") +
        (f.isList ? "[]" : "");
      const keys = [
        (f.isId || primary.includes(f.name)) && "PK",
        f.isUnique && "UQ",
        relations.some((r) => r.relationFromFields.includes(f.name)) && "FK",
      ].filter(Boolean);
      columns[physical(f)] = [label, !f.isRequired, keys.join(" ")];
    }
    tables.set(id, { columns, view: views.has(model.name) });
    for (const r of relations) {
      const target = models.find((m) => m.name === r.type);
      const fields = (m, ids) =>
        ids.map((k) => m.fields.find((f) => f.name === k));
      const local = fields(model, r.relationFromFields);
      const unique =
        local.some((f) => f.isUnique || f.isId) ||
        [primary, ...model.uniqueFields].some(
          (group) =>
            group.length &&
            group.every((k) => r.relationFromFields.includes(k)),
        );
      edges.push([
        id,
        physical(target),
        local.map(physical).join(", "),
        fields(target, r.relationToFields).map(physical).join(", "),
        unique,
        r.isRequired,
      ]);
    }
  }
  if (!tables.size) throw Error("No models in " + schema);
  return { tables, edges };
}
function describe(source, root) {
  const { tables, edges } = parse(resolve(root, source.schema), source.dialect);
  const base = source.base ? parse(resolve(root, source.base), source.dialect).tables : null;
  const changes = new Map(Object.entries(source.changes ?? {}));
  for (const key of changes.keys())
    if (!tables.has(key)) throw Error("Unknown table: " + key);
  const refs = [];
  for (const [id, table] of tables) {
    const info = changes.get(id) ?? {};
    const previous = base?.get(id)?.columns;
    const added = base ? !previous : !!info.added;
    const changed = Object.keys(table.columns).filter(
      (k) =>
        previous &&
        JSON.stringify(previous[k]) !== JSON.stringify(table.columns[k]),
    );
    const columns = [...new Set([...changed, ...(info.columns ?? [])])];
    const newColumns = Object.keys(table.columns).filter(
      (k) => added || (previous && !Object.hasOwn(previous, k)),
    );
    for (const [k, note] of Object.entries(info.columnNotes ?? {})) {
      if (!Object.hasOwn(table.columns, k))
        throw Error("Unknown column: " + id + "." + k);
      if (![note?.usage, note?.why].every((v) => typeof v === "string" && v.trim()))
        throw Error("Expected usage and why: " + id + "." + k);
      const sites = note.callSites;
      if (sites === undefined)
        console.warn("Missing call sites: " + id + "." + k);
      else if (!Array.isArray(sites) || !sites.length ||
               !sites.every((site) => typeof site === "string" && site.trim()))
        throw Error("Expected non-empty callSites: " + id + "." + k);
    }
    for (const k of newColumns)
      if (!Object.hasOwn(info.columnNotes ?? {}, k))
        console.warn("Missing column note: " + id + "." + k);
    for (const k of columns)
      if (!Object.hasOwn(table.columns, k))
        throw Error("Unknown column: " + id + "." + k);
    for (const parent of info.from ?? []) {
      if (!table.view || !tables.has(parent))
        throw Error("Invalid view dependency: " + id + " / " + parent);
      refs.push([id, parent]);
    }
    const removed = Object.keys(previous ?? {}).filter(
      (k) => !Object.hasOwn(table.columns, k),
    );
    const referenceOnly = previous && info.from && Object.keys(info).length === 1;
    if (referenceOnly && !columns.length && !removed.length) {
      changes.delete(id);
      continue;
    }
    if (added || columns.length || removed.length || changes.has(id))
      changes.set(id, { ...info, added, columns, newColumns, removed });
  }
  for (const [id, info] of changes) {
    const related = edges.some(([a, b]) => a === id || b === id) ||
      refs.some(([a, b]) => a === id || b === id);
    for (const key of ["rowUnit", "relationReason"]) {
      if (info[key] !== undefined && (typeof info[key] !== "string" || !info[key].trim()))
        throw Error("Invalid " + key + ": " + id);
      if (!info[key] && (key === "rowUnit" || related)) {
        console.warn("Missing " + key + ": " + id);
        info[key] = "未確認";
      }
    }
  }
  return {
    name: source.name,
    note: source.note ?? "",
    ref: source.ref ?? "",
    links: Object.entries(source.links ?? {}).map(([label, url]) => {
      const target = new URL(url);
      if (target.protocol !== "https:") throw Error("Expected HTTPS link");
      return [label, target.href];
    }),
    t: Object.fromEntries([...tables].map(([id, t]) => [id, t.columns])),
    views: [...tables.keys()].filter((k) => tables.get(k).view),
    deleted: [...(base?.keys() ?? [])].filter((k) => !tables.has(k)),
    e: edges,
    refs,
    changes: Object.fromEntries(changes),
  };
}
const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function drawTable(db, id, full) {
  const diff = Object.hasOwn(db.changes, id) ? db.changes[id] : null;
  const indexed = diff?.indexes?.length;
  const color = diff?.added
    ? "#087a6a"
    : indexed
      ? "#6345a1"
      : diff
        ? "#a45414"
        : "#203e60";
  const tag = [
    db.views.includes(id) && "VIEW",
    diff?.added ? "NEW" : indexed && "INDEX",
    diff &&
      !diff.added &&
      (diff.columns.length || diff.removed.length || !indexed) &&
      "ALTER",
  ]
    .filter(Boolean)
    .join(" + ");
  const header = (tag ? tag + "   " : "") + id;
  const rows = Object.entries(db.t[id])
    .filter(([, col]) => full || diff || col[2])
    .map(([key, [type, optional, role]]) => {
      const bg = diff?.columns.includes(key)
        ? "#ffeac9"
        : role
          ? "#edf4fa"
          : "white";
      return `<TR><TD BGCOLOR="${bg}"><FONT COLOR="#146857" POINT-SIZE="10">${role || " "}</FONT></TD><TD BGCOLOR="${bg}" ALIGN="LEFT">${key}</TD><TD BGCOLOR="${bg}" ALIGN="RIGHT"><FONT COLOR="#58718c" POINT-SIZE="11">${escape(type)}${optional ? "?" : ""}</FONT></TD></TR>`;
    });
  return `"${id}" [label=<<TABLE BORDER="1" COLOR="${color}" CELLBORDER="0" CELLSPACING="0" CELLPADDING="5" BGCOLOR="white"><TR><TD COLSPAN="3" BGCOLOR="${color}" ALIGN="LEFT"><FONT COLOR="white"><B>${header}</B></FONT></TD></TR>${rows.join("")}</TABLE>>];`;
}
function render(viz, db, full) {
  const dot = [
    'digraph G { graph [rankdir=LR,bgcolor="transparent",nodesep=.20,ranksep=.85,pad=.18,outputorder=edgesfirst]; node [shape=plain,fontname="Arial",fontsize=14,fontcolor="#18304b"]; edge [color="#66819c",arrowsize=.8,penwidth=1.5];',
    ...Object.keys(db.t).map((id) => drawTable(db, id, full)),
    ...db.e.map(
      ([child, parent, f, k, unique, required]) =>
        `"${parent}" -> "${child}" [dir=both,arrowhead=${unique ? "teeodot" : "crowodot"},arrowtail=${required ? "teetee" : "teeodot"},tooltip="${child}.${f} references ${parent}.${k}"];`,
    ),
    ...db.refs.map(
      ([view, parent]) =>
        `"${parent}" -> "${view}" [style=dashed,color="#bd661a"];`,
    ),
    "}",
  ].join("\n");
  const svg = viz.renderString(dot, { format: "svg" });
  return svg.slice(svg.indexOf("<svg"));
}
const [config, out] = process.argv.slice(2);
if (!config || !out)
  throw Error("Usage: node generate.mjs config.json output-directory");
const { title, sources } = JSON.parse(read(config));
if (!sources?.length) throw Error("Missing sources");
const viz = await instance();
const db = sources.map((source) => {
  if (
    typeof source.name !== "string" ||
    !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(source.name ?? "")
  )
    throw Error("Invalid source name");
  const data = describe(source, dirname(config));
  return { ...data, s: [false, true].map((full) => render(viz, data, full)) };
});
if (new Set(db.map((d) => d.name.toLowerCase())).size !== db.length)
  throw Error("Duplicate source name");
const page = read(new URL("./template.html", import.meta.url)).replace(
  "DATASET",
  () => JSON.stringify({ title, db }).replaceAll("<", "\\u003c"),
);
mkdirSync(out, { recursive: true });
for (const d of db) {
  writeFileSync(resolve(out, d.name + ".svg"), d.s[1]);
  console.log(
    d.name,
    Object.keys(d.t).length - d.views.length,
    "tables",
    d.views.length,
    "views",
    d.e.length,
    "FK",
  );
}
writeFileSync(resolve(out, "index.html"), page);
