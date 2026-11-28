const { JSDOM } = require("jsdom");
const Module = require("node:module");
const { buildSync } = require("esbuild");
function setup(html = "") {
    const dom = new JSDOM(html, { url: "https://fixture.invalid/" });
    Object.assign(global, {
        window: dom.window,
        document: dom.window.document,
        HTMLElement: dom.window.HTMLElement,
        HTMLButtonElement: dom.window.HTMLButtonElement,
        CustomEvent: dom.window.CustomEvent,
        KeyboardEvent: dom.window.KeyboardEvent,
        localStorage: dom.window.localStorage,
    });
    return dom;
}
function load(file) {
    const result = buildSync({
        entryPoints: [file],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
    });
    const mod = new Module(file, module);
    mod.paths = module.paths;
    mod._compile(result.outputFiles[0].text, file);
    return mod.exports;
}
module.exports = { setup, load };
