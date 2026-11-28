const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("mobile menu exposes navigation and moves utilities without duplicates", () => {
    const dom = setup(
        '<aside><button id="toggle" aria-expanded="false">Menu</button><nav class="of-sidebar-nav"><button class="of-nav-item">Accounts</button></nav><footer class="of-sidebar-footer">Utilities</footer></aside><main></main>',
    );
    let changed;
    const media = { matches: true, addEventListener: (_, fn) => (changed = fn) };
    window.matchMedia = () => media;
    const { SidebarNavigation } = load("ts/modules/navigation.ts");
    const toggle = document.getElementById("toggle"),
        aside = document.querySelector("aside");
    new SidebarNavigation(aside, toggle);
    toggle.click();
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    assert.equal(document.querySelector("footer").parentElement.tagName, "NAV");
    document.querySelector(".of-nav-item").click();
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    assert.equal(document.activeElement.tagName, "MAIN");
    toggle.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    media.matches = false;
    changed();
    assert.equal(document.querySelector("footer").parentElement, aside);
    dom.window.close();
});
