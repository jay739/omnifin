const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { setup, load } = require("./ui-test-utils.cjs");
test("named server drafts retain edits typed during saving and preview never sends", async () => {
    const dom = setup(fs.readFileSync("html/admin.html", "utf8"));
    window.pages = { Base: "" };
    window.token = "fixture";
    window.notifications = { customError() {}, connectionError() {} };
    global.Event = window.Event;
    const requests = [];
    global.XMLHttpRequest = class {
        open(method, url) {
            this.method = method;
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
        finish(status, response) {
            Object.assign(this, { readyState: 4, status, response });
            this.onreadystatechange?.();
        }
    };
    const { MessagesWorkspace } = load("ts/modules/messages-workspace.ts");
    new MessagesWorkspace(document.getElementById("tab-messages"), () => {});
    const name = document.getElementById("message-name"),
        body = document.getElementById("message-body");
    name.value = "Inactivity reminder";
    body.value = "First text";
    body.dispatchEvent(new Event("input"));
    document.getElementById("message-save").click();
    const save = requests.at(-1);
    assert.equal(save.url, "/messages/documents");
    body.value = "Newer unsaved text";
    body.dispatchEvent(new Event("input"));
    save.finish(200, { ...JSON.parse(save.data), id: "saved", revision: 1, revisions: [] });
    await new Promise(setImmediate);
    assert.equal(body.value, "Newer unsaved text");
    assert.match(document.getElementById("message-status").textContent, /newer edits/i);
    document.getElementById("message-preview-button").click();
    assert.equal(requests.at(-1).url, "/messages/preview");
    requests.at(-1).finish(200, { subject: "Preview", html: "<p>Example recipient</p>" });
    await new Promise(setImmediate);
    assert.match(document.getElementById("message-preview").srcdoc, /Example recipient/);
    assert.equal(
        requests.some((request) => request.method === "POST" && request.url === "/users/announce"),
        false,
    );
    const before = new CustomEvent("workspace-before-change", {
        cancelable: true,
        detail: { from: "messages", to: "accounts" },
    });
    document.dispatchEvent(before);
    assert.equal(before.defaultPrevented, true);
    assert.equal(document.getElementById("message-discard").hidden, false);
    dom.window.close();
});
