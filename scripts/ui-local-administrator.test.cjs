const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { setup, load } = require("./ui-test-utils.cjs");
test("local account settings validate confirmation and explain restart", async () => {
    const dom = setup(fs.readFileSync("html/admin.html", "utf8"));
    global.Event = window.Event;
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
        send(data) {
            this.data = data;
            requests.push(this);
        }
        finish(response) {
            Object.assign(this, { readyState: 4, status: 200, response });
            this.onreadystatechange?.();
        }
    };
    const { LocalAdministratorSettings } = load("ts/modules/local-administrator.ts");
    new LocalAdministratorSettings(document.getElementById("local-administrator-settings"));
    const password = document.getElementById("local-administrator-password"),
        confirm = document.getElementById("local-administrator-confirm"),
        form = document.querySelector("#local-administrator-settings form");
    password.value = "fixture-password";
    confirm.value = "different";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(requests.length, 0);
    assert.match(document.getElementById("local-administrator-status").textContent, /do not match/);
    confirm.value = password.value;
    document.getElementById("local-administrator-username").value = "fixture-admin";
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(requests.at(-1).url, "/system/local-administrator");
    requests.at(-1).finish({
        username: "fixture-admin",
        enabled: true,
        jellyfin_login: true,
        active_enabled: true,
        active_username: "previous",
        requires_restart: true,
    });
    await new Promise(setImmediate);
    assert.equal(password.value, "");
    assert.match(
        document.getElementById("local-administrator-status").textContent,
        /Restart Omnifin/,
    );
    dom.window.close();
});
