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
