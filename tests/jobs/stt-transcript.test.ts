import { strict as assert } from "node:assert";
import { test } from "node:test";
import { segmentsOf, srt } from "../../src/features/workbench/stt-transcript";

test("transcript preserves original segments and exports edited SRT", () => {
  const segments = segmentsOf({ segments: [{ text: "Hello", start: 0.25, end: 1.5 }, { text: "world", start: 2, end: 3 }] });
  assert.deepEqual(segments.map((item) => item.text), ["Hello", "world"]);
  assert.equal(srt(segments, ["Hi", "world"]), "1\n00:00:00,250 --> 00:00:01,500\nHi\n\n2\n00:00:02,000 --> 00:00:03,000\nworld\n");
  assert.equal(segments[0].text, "Hello");
});
test("untimed transcript does not fabricate subtitle timestamps", () => {
  const segments = segmentsOf({ segments: [{ text: "untimed" }] });
  assert.equal(srt(segments, ["untimed"]), null);
});
