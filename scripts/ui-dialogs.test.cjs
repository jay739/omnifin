const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("dialogs close without animation events and restore focus", async () => {
    const dom = setup(
        '<button id="opener">Open</button><div id="dialog" class="modal"><h2>Example</h2><span class="modal-close">×</span><input id="first"><button id="last">Save</button></div>',
    );
    window.animationEvent = "animationend";
    const { Modal } = load("ts/modules/modal.ts");
    const modal = new Modal(document.getElementById("dialog"));
    const opener = document.getElementById("opener");
    opener.focus();
    modal.show();
    await Promise.resolve();
    modal.close();
    assert.equal(modal.asElement().classList.contains("block"), false);
    assert.equal(document.activeElement, opener);
    assert.equal(document.querySelector(".modal-close").tagName, "BUTTON");
    dom.window.close();
});
test("focus cycles inside the top dialog and Escape preserves its parent", async () => {
    const dom = setup(
        '<div id="outer" class="modal"><input id="first"><button id="last">Last</button></div><div id="inner" class="modal"><button>Close</button></div>',
    );
    window.animationEvent = "animationend";
    const { Modal } = load("ts/modules/modal.ts");
    const outer = new Modal(document.getElementById("outer")),
        inner = new Modal(document.getElementById("inner"));
    outer.show();
    await Promise.resolve();
    document.getElementById("last").focus();
    document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    assert.equal(document.activeElement.id, "first");
    inner.show();
    await Promise.resolve();
    document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    assert.equal(inner.asElement().classList.contains("block"), false);
    assert.equal(outer.asElement().classList.contains("block"), true);
    outer.close();
    dom.window.close();
});
