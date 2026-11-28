const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("watch rankings render the actual statistics table contract", () => {
    const dom = setup('<div id="ranking"></div>');
    const { renderWatchRanking } = load("ts/modules/dashboard-widgets.ts");
    const root = document.getElementById("ranking");
    renderWatchRanking(
        root,
        "| User | Plays | Watch time |\n| --- | --- | --- |\n| Example | 12 | 3h 15m |\n| A \\| B | 2 | 1m |",
        "No activity",
    );
    assert.equal(root.querySelectorAll("thead th").length, 3);
    assert.equal(root.querySelectorAll("tbody tr").length, 2);
    assert.equal(root.querySelector("tbody td").textContent, "Example");
    assert.equal(root.querySelectorAll("tbody tr")[1].firstChild.textContent, "A | B");
    assert.equal(root.querySelector("th").scope, "col");
    renderWatchRanking(root, "", "No activity");
    assert.equal(root.textContent, "No activity");
    assert.equal(root.querySelector("table"), null);
    dom.window.close();
});
