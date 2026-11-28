const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("legacy dynamic actions retain handlers and support keyboard activation", () => {
    const dom = setup(
        '<span class="button">Action</span><input id="search" placeholder="Search accounts"><button title="Refresh"></button>',
    );
    const { enhanceControls } = load("ts/modules/interface-controls.ts");
    let clicks = 0;
    const action = document.querySelector("span");
    action.onclick = () => clicks++;
    enhanceControls();
    action.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    assert.equal(clicks, 1);
    action.setAttribute("disabled", "");
    action.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
    assert.equal(clicks, 1);
    assert.equal(document.querySelector("input").getAttribute("aria-label"), "Search accounts");
    assert.equal(document.querySelector("button").getAttribute("aria-label"), "Refresh");
    dom.window.close();
});
