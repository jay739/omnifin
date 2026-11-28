const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("account overview distinguishes missing dates and saved state", () => {
    const dom = setup("<section></section>");
    const { renderAccountOverview } = load("ts/modules/account-overview.ts");
    const root = document.querySelector("section");
    renderAccountOverview(root, {
        name: "Example",
        last_login: 0,
        last_active: 100,
        expiry: 0,
        disabled: false,
        invitation_origin: "Not recorded",
        channels: ["Email"],
        timeline: [],
        messages: [],
        directory_observed_at: "2026-11-28T12:00:00Z",
    });
    assert.match(root.textContent, /Last loginNot recorded/);
    assert.match(root.textContent, /Saved Jellyfin directory/);
    assert.match(root.textContent, /No recorded messages/);
    assert.equal(root.querySelectorAll("dl > div").length, 6);
    dom.window.close();
});
