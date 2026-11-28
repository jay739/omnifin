const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { setup, load } = require("./ui-test-utils.cjs");
test("audience preview uses six calendar months and invalidates stale matches", async () => {
    const dom = setup(fs.readFileSync("html/admin.html", "utf8"));
    window.pages = { Base: "" };
    window.token = "fixture";
    global.Event = window.Event;
    const requests = [];
    global.XMLHttpRequest = class {
        open(method, url) {
            this.url = url;
        }
        setRequestHeader() {}
        getResponseHeader() {
            return null;
        }
        send(data) {
            this.data = data;
            requests.push(this);
        }
        finish(response) {
            Object.assign(this, { readyState: 4, status: 200, response });
            this.onreadystatechange?.();
        }
    };
    const { AudiencePicker } = load("ts/modules/audiences.ts");
    let selected = [];
    new AudiencePicker(
        document.getElementById("saved-audience-panel"),
        (members) => (selected = members),
    );
    document.getElementById("audience-resolve").click();
    const request = requests.at(-1);
    assert.equal(request.url, "/audiences/resolve");
    assert.equal(JSON.parse(request.data).months, 6);
    request.finish({
        members: [{ id: "old", name: "Example", last_login: 100, last_active: 200, expiry: 0 }],
        source: "saved",
        cutoff: "2026-05-28T12:00:00Z",
        directory_observed_at: "2026-11-28T12:00:00Z",
    });
    await new Promise(setImmediate);
    assert.equal(document.querySelectorAll("#audience-members tr").length, 1);
    document.getElementById("audience-use").click();
    assert.equal(selected[0].id, "old");
    document.getElementById("audience-amount").value = "3";
    document.getElementById("audience-amount").dispatchEvent(new Event("input", { bubbles: true }));
    assert.equal(document.getElementById("audience-use").disabled, true);
    dom.window.close();
});
