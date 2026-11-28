const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("notifications dismiss and expire without animation events", () => {
    const dom = setup('<div id="notices"></div>');
    window.lang = { strings: () => "" };
    window.pages = { Base: "" };
    const { notificationBox } = load("ts/modules/common.ts");
    const original = setTimeout,
        timers = [];
    global.setTimeout = (callback) => timers.push(callback);
    try {
        const root = document.getElementById("notices"),
            box = new notificationBox(root);
        box.customError("fixture", "Example");
        root.querySelector("button").click();
        assert.equal(root.children.length, 0);
        box.customSuccess("saved", "Saved");
        timers.at(-1)();
        assert.equal(root.children.length, 0);
        assert.equal(root.getAttribute("aria-live"), "polite");
    } finally {
        global.setTimeout = original;
        dom.window.close();
    }
});
