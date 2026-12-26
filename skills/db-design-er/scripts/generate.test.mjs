import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const before = `model Store {
 id Int @id
 note String
}
model Product {
 id Int @id
 name String
 legacy Int
 @@map("products")
}`;
const after = `model Product {
 id Int @id
 name String?
 count Int @map("quantity")
 lines Line[]
 @@map("products")
}
model Line {
 id Int @id
 productId Int
 product Product @relation(fields: [productId], references: [id])
}
model Store {
 id Int @id
 note String
}`;

function run(t, changes) {
  const cwd = mkdtempSync(join(tmpdir(), "diagram-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const sources = [
    { name: "demo", schema: "after.prisma", base: "before.prisma", changes },
  ];
  for (const [name, text] of Object.entries({
    "after.prisma": after,
    "before.prisma": before,
    "input.json": JSON.stringify({ sources }),
  }))
    writeFileSync(join(cwd, name), text);
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("./generate.mjs", import.meta.url)),
      "input.json",
      "out",
    ],
    { cwd, encoding: "utf8" },
  );
  return {
    ...result,
    read: (file) => readFileSync(join(cwd, "out", file), "utf8"),
  };
}
test("physical names, changed columns, FK, compact/full and offline data", (t) => {
  const result = run(t, {
    products: { description: "</script><script>", indexes: ["idx"] },
  });
  assert.equal(result.status, 0, result.stderr);
  const html = result.read("index.html");
  assert.ok(!html.includes("</script><script>"));
  const [d] = JSON.parse(
    html.match(/id="diagram-data">([\s\S]*?)<\/script>/)[1],
  ).db;
  assert.deepEqual(d.changes.products.columns, ["name", "quantity"]);
  assert.deepEqual(d.changes.products.removed, ["legacy"]);
  assert.ok(d.changes.Line.added);
  assert.deepEqual(d.e, [["Line", "products", "productId", "id", false, true]]);
  assert.equal(d.s[1], result.read("demo.svg"));
  assert.doesNotMatch(d.s[0], />note</);
  assert.match(d.s[1], />note</);
  for (const svg of d.s) {
    assert.equal(svg.match(/class="node"/g).length, 3);
    assert.match(svg, />quantity</);
    assert.match(svg, /#ffeac9/);
  }
});
test("unknown annotations fail before publishing", (t) => {
  for (const changes of [
    { missing: {} },
    { products: { columns: ["wrong"] } },
    { products: { from: ["Store"] } },
  ]) {
    const result = run(t, changes);
    assert.notEqual(result.status, 0);
    assert.match(
      result.stderr,
      /Unknown table|Unknown column|Invalid view dependency/,
    );
    assert.throws(() => result.read("index.html"), { code: "ENOENT" });
  }
});

import { parseSql } from "./sql.mjs";

const original = "CREATE TABLE books (id INTEGER PRIMARY KEY, title VARCHAR(80) NOT NULL);";
const revised = `
CREATE TABLE chapters (
  book_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (book_id, seq),
  FOREIGN KEY (book_id) REFERENCES books(id)
);
CREATE TABLE books (id INTEGER PRIMARY KEY, title VARCHAR(120), code INT UNIQUE);`;

for (const dialect of ["postgresql", "mysql", "sqlite"]) {
  test(dialect + " DDL renders a diff with forward references", (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "diagram-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const sources = [{ name: "library", dialect, schema: "after.sql", base: "before.sql" }];
    writeFileSync(join(cwd, "before.sql"), original);
    writeFileSync(join(cwd, "after.sql"), revised);
    writeFileSync(join(cwd, "input.json"), JSON.stringify({ sources }));
    const result = spawnSync(process.execPath, [
      fileURLToPath(new URL("./generate.mjs", import.meta.url)), "input.json", "out",
    ], { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const html = readFileSync(join(cwd, "out/index.html"), "utf8");
    const [d] = JSON.parse(html.match(/id="diagram-data">([\s\S]*?)<\/script>/)[1]).db;
    assert.deepEqual(d.t.books.title, ["VARCHAR(120)", true, ""]);
    assert.deepEqual(d.t.books.code, ["INT", true, "UQ"]);
    assert.deepEqual(d.t.chapters.book_id, ["INTEGER", false, "PK FK"]);
    assert.deepEqual(d.changes.books.columns, ["title", "code"]);
    assert.ok(d.changes.chapters.added);
    assert.deepEqual(d.e, [["chapters", "books", "book_id", "id", false, true]]);
    assert.equal(d.s[1], readFileSync(join(cwd, "out/library.svg"), "utf8"));
  });
}

test("inline SQL references and invalid input", () => {
  const child = "CREATE TABLE covers (book_id INTEGER UNIQUE REFERENCES books(id));";
  assert.deepEqual(parseSql(original + child).edges,
    [["covers", "books", "book_id", "id", true, false]]);
  assert.throws(() => parseSql(child), /Unknown foreign key target/);
  assert.throws(() => parseSql(original + " SELECT 1;"), /CREATE TABLE/);
  assert.throws(() => parseSql(original, "unknown"), /dialect/);
  assert.throws(() => parseSql(original + original), /Duplicate table/);
});
test("new columns, missing notes and obsolete physical names", (t) => {
  const note = { usage: "棚で数える", why: "欠品を判別する" };
  const result = run(t, { products: { columnNotes: { quantity: note } } });
  assert.equal(result.status, 0, result.stderr);
  const [d] = JSON.parse(
    result.read("index.html").match(/id="diagram-data">([\s\S]*?)<\/script>/)[1],
  ).db;
  assert.deepEqual(d.changes.products.newColumns, ["quantity"]);
  assert.deepEqual(d.changes.Line.newColumns, ["id", "productId"]);
  assert.deepEqual(d.changes.products.columnNotes.quantity, note);
  assert.match(result.stderr, /Missing call sites: products.quantity/);
  assert.match(result.stderr, /Missing column note: Line.productId/);
  assert.doesNotMatch(result.stderr, /Missing column note: products/);
  for (const columnNotes of [{ legacy: note }, { quantity: { ...note, why: " " } }])
    assert.notEqual(run(t, { products: { columnNotes } }).status, 0);
});
test("row unit precedes relationship rationale and missing annotations are flagged", (t) => {
  const result = run(t, {
    products: { rowUnit: "商品ごと", relationReason: "明細別に商品を特定" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Missing rowUnit: Line/);
  assert.match(result.stderr, /Missing relationReason: Line/);
  assert.doesNotMatch(result.stderr, /Missing (rowUnit|relationReason): products/);
  const html = result.read("index.html");
  assert.match(html, /1行の単位[\s\S]*関連付ける理由[\s\S]*esc\(info.description\)/);
  assert.match(run(t, { products: { rowUnit: " " } }).stderr, /Invalid rowUnit/);
});

test("column call sites preserve multiple paths and reject malformed values", (t) => {
  const build = (callSites) => run(t, { products: { columnNotes: {
    quantity: { usage: "棚で数える", why: "欠品を判別する", callSites },
  } } });
  const sites = ["参照 GetStock → readStock", "更新 SetStock → writeStock"];
  const result = build(sites);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /Missing call sites/);
  const [d] = JSON.parse(
    result.read("index.html").match(/id="diagram-data">([\s\S]*?)<\/script>/)[1],
  ).db;
  assert.deepEqual(d.changes.products.columnNotes.quantity.callSites, sites);
  for (const invalid of [null, [], "GetStock", [" "], ["GetStock", 1]])
    assert.match(build(invalid).stderr, /Expected non-empty callSites/);
});
