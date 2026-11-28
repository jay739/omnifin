const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("connection rows keep app and dependency states separate", () => {
    const dom = setup("<table><tbody></tbody></table>");
    const { renderConnections } = load("ts/modules/connections.ts");
    renderConnections(document.querySelector("tbody"), [
        { service: "Omnifin", state: "online", message: "Available" },
        { service: "Jellyfin", state: "unavailable", message: "Offline" },
        { service: "Email", state: "configured", message: "Not checked" },
    ]);
    const rows = document.querySelectorAll("tr");
    assert.equal(rows[0].dataset.state, "online");
    assert.equal(rows[1].dataset.state, "unavailable");
    assert.match(rows[2].textContent, /Not checked/);
    dom.window.close();
});
