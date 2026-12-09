import { build } from "esbuild";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

(async () => {
  const bundle = await build({
    stdin: { contents: 'import React from "react"; import {createRoot} from "react-dom/client"; import {SttReview} from "./src/features/workbench/stt-review"; createRoot(document.getElementById("root")).render(<SttReview id="test" thai={false} video={false}/>);', resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="root"></div>');
    await page.evaluate(() => {
      window.saved = [];
      window.fetch = async (_url, options) => {
        if (options?.method === "PUT") {
          window.saved.push(JSON.parse(options.body));
          const revision = window.saved.length;
          if (revision === 1) return new Promise((resolve) => { window.finishSave = () => resolve(new Response(JSON.stringify({ revision }), { status: 200 })); });
          if (window.failSave) return new Response("", { status: 500 });
          return new Response(JSON.stringify({ revision }), { status: 200 });
        }
        if (window.delayReload) return new Promise((resolve) => { window.finishReload = () => resolve(new Response(JSON.stringify({ segments: [{ text: "original", start: null, end: null }], texts: ["later unsaved edit"], revision: 2 }), { status: 200 })); });
        if (window.failReload) return new Response("", { status: 500 });
        const saved = window.saved.length >= 2;
        return new Response(JSON.stringify({ segments: [{ text: "original", start: null, end: null }], texts: [saved ? "later unsaved edit" : "original"], revision: saved ? 2 : 0 }), { status: 200 });
      };
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const text = page.getByRole("textbox", { name: "Edited 1" });
    const save = page.getByRole("button", { name: "Save edits" });
    await text.fill("first edit");
    await save.click();
    await page.waitForFunction(() => typeof window.finishSave === "function");
    assert.equal(await page.getByRole("button", { name: "Reload" }).isDisabled(), true);
    await text.fill("later unsaved edit");
    await page.evaluate(() => window.finishSave());
    await save.waitFor({ state: "visible" });
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find((button) => button.textContent === "Save edits").disabled);
    assert.equal(await text.inputValue(), "later unsaved edit");
    await save.click();
    await page.waitForFunction(() => window.saved.length === 2);
    const requests = await page.evaluate(() => window.saved);
    assert.deepEqual(requests, [{ revision: 0, texts: ["first edit"] }, { revision: 1, texts: ["later unsaved edit"] }]);
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find((button) => button.textContent === "Save edits").disabled);
    await page.evaluate(() => { window.delayReload = true; });
    await page.getByRole("button", { name: "Reload" }).click();
    await page.waitForFunction(() => typeof window.finishReload === "function");
    assert.equal(await save.isDisabled(), true);
    assert.equal(await text.isDisabled(), true);
    await page.evaluate(() => { window.delayReload = false; window.finishReload(); });
    await page.waitForFunction(() => !document.querySelector("textarea").disabled);
    assert.equal(await text.inputValue(), "later unsaved edit");
    await page.evaluate(() => { window.failReload = true; });
    await page.getByRole("button", { name: "Reload" }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(await text.inputValue(), "later unsaved edit");
    await page.evaluate(() => { window.failReload = false; });
    await page.getByRole("button", { name: "Reload" }).click();
    await page.getByRole("alert").waitFor({ state: "hidden" });
    await page.evaluate(() => { window.failSave = true; });
    await text.fill("third edit");
    await save.click();
    await page.waitForFunction(() => window.saved.length === 3);
    await page.getByText("Could not load or save transcript.").waitFor();
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].find((button) => button.textContent === "Save edits").disabled);
    assert.equal(await text.inputValue(), "third edit");
    await page.evaluate(() => { window.failSave = false; });
    await save.click();
    await page.waitForFunction(() => window.saved.length === 4);
    const retry = await page.evaluate(() => window.saved.slice(2));
    assert.deepEqual(retry, [{ revision: 2, texts: ["third edit"] }, { revision: 2, texts: ["third edit"] }]);
    console.log("STT edits remain visible and are sent with the updated revision");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
