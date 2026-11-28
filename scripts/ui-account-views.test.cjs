const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("saved layouts restore filters and keep column alignment for new rows", async () => {
    const dom = setup(
        '<section><select data-view-select></select><input data-view-name><select data-view-density><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select><div data-view-columns></div><button data-view-save></button><button data-view-delete></button><p data-view-status></p><div data-view-confirm></div></section><div id="table"><table><thead><tr><th>Select</th><th class="accounts-header-username">Username</th><th class="accounts-header-email">Email</th></tr></thead><tbody><tr><td></td><td>Example</td><td>example@example.invalid</td></tr></tbody></table></div>',
    );
    Object.assign(global, {
        location: window.location,
        MutationObserver: window.MutationObserver,
        Event: window.Event,
    });
    window.pages = { Base: "" };
    window.token = "fixture";
    const requests = [];
    global.XMLHttpRequest = class {
        open(method, url) {
            this.url = url;
        }
        setRequestHeader() {}
        getResponseHeader() {
            return null;
        }
        send() {
            requests.push(this);
        }
        finish(response) {
            Object.assign(this, { readyState: 4, status: 200, response });
            this.onreadystatechange?.();
        }
    };
    const { AccountTableViews } = load("ts/modules/account-views.ts");
    let restored;
    const views = new AccountTableViews(
        document.querySelector("section"),
        document.getElementById("table"),
        () => ({ search: "", sort_field: "name", ascending: true }),
        (state) => (restored = state),
    );
    const loading = views.load();
    requests.at(-1).finish({
        views: [
            {
                id: "saved",
                name: "Compact",
                columns: ["username"],
                density: "compact",
                search: "inactive",
                sort_field: "last_login",
                ascending: false,
            },
        ],
    });
    await loading;
    const select = document.querySelector("[data-view-select]");
    select.value = "saved";
    select.dispatchEvent(new Event("change"));
    assert.equal(restored.search, "inactive");
    assert.equal(restored.sort_field, "last_login");
    assert.equal(
        document.querySelector("tbody tr").cells[2].classList.contains("of-column-hidden"),
        true,
    );
    const row = document.querySelector("tbody").insertRow();
    for (let i = 0; i < 3; i++) row.insertCell();
    await new Promise(setImmediate);
    assert.equal(row.cells[2].classList.contains("of-column-hidden"), true);
    assert.equal(document.getElementById("table").dataset.density, "compact");
    dom.window.close();
});
