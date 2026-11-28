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

test("recent activity uses readable actions and explicit missing actors", () => {
    const dom = setup();
    const { activitySummary, renderRecentActivity } = load("ts/modules/dashboard-widgets.ts");
    assert.deepEqual(activitySummary({ type: "createInvite", time: 0 }), {
        actor: "Unknown actor",
        action: "Created an invitation",
    });
    assert.equal(
        activitySummary({ type: "deleteInvite", source_type: "daemon", time: 0 }).action,
        "Invitation expired",
    );
    const row = renderRecentActivity({
        type: "createInvite",
        source_username: "Operator",
        value: "Example",
        time: 1000,
    });
    assert.match(row.textContent, /Created an invitation/);
    assert.equal(row.textContent.includes("createInvite"), false);
    assert.ok(row.querySelector("time").dateTime);
    dom.window.close();
});
