const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const migration = fs.readFileSync(path.join(root, "supabase/migrations/472_expand_card_footer_cosmetics.sql"), "utf8");
const styles = fs.readFileSync(path.join(root, "src/components/cosmetics.css"), "utf8");
const logic = fs.readFileSync(path.join(root, "src/components/cosmetics.tsx"), "utf8");

const groups = {
  solid: [
    "footer-arctic-blue", "footer-pomegranate", "footer-limestone", "footer-jade",
    "footer-smoky-lilac", "footer-cherrywood", "footer-midnight-teal",
  ],
  dots: [
    "footer-dots-pearl", "footer-dots-copper", "footer-dots-sky", "footer-dots-rose", "footer-dots-violet",
  ],
  shapes: [
    "footer-chevron", "footer-diamond-grid", "footer-wave-lines", "footer-honeycomb",
    "footer-starburst", "footer-floral", "footer-stained-glass", "footer-mosaic",
  ],
  animated: [
    "footer-frost-flow", "footer-volcanic-flow", "footer-solar-drift", "footer-deep-current", "footer-prismatic-surge",
  ],
  multicolor: [
    "footer-tropical-spectrum", "footer-candy-ribbon", "footer-meteoric", "footer-bloom-gradient", "footer-reef-spectrum",
  ],
};

const allKeys = Object.values(groups).flat();
assert.equal(allKeys.length, 30, "The requested footer collection should contain 30 cosmetics.");
assert.equal(new Set(allKeys).size, 30, "Footer cosmetic keys must be unique.");

for (const key of allKeys) {
  assert.ok(migration.includes(`('${key}','footer_color'`), `Missing catalog row for ${key}.`);
  assert.ok(styles.includes(`.cos-f-${key} {`), `Missing visual style for ${key}.`);
}

const animatedKeys = logic.match(/export const ANIMATED_FOOTER_KEYS = \[([\s\S]*?)\] as const/)?.[1] ?? "";
for (const key of groups.animated) {
  assert.ok(animatedKeys.includes(`'${key}'`), `${key} must use the animated footer renderer.`);
}
for (const key of [...groups.solid, ...groups.dots, ...groups.shapes, ...groups.multicolor]) {
  assert.ok(!animatedKeys.includes(`'${key}'`), `${key} should remain static.`);
}

console.log("Verified 30 new footer cosmetics: 7 solid, 5 dotted, 8 shaped, 5 animated, and 5 multicolor.");
