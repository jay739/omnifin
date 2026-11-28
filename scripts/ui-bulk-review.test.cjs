const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("bulk submission waits for review and missing-route acknowledgment", async () => {
    const dom = setup(
        '<form><input id="subject" value="Example"><button type="submit">Send</button></form>',
    );
    global.Event = window.Event;
    window.pages = { Base: "" };
    window.token = "fixture";
    window.notifications = { customError() {} };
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
    const { configureBulkReview } = load("ts/modules/bulk-review.ts");
    const form = document.querySelector("form");
    let sent = 0;
    form.onsubmit = (event) => {
        event.preventDefault();
        sent++;
    };
    configureBulkReview(form, {
        action: "Send announcement",
        operation: "announcement",
        users: ["one", "two"],
    });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(sent, 0);
    assert.equal(requests.at(-1).url, "/users/operation-review");
    requests.at(-1).finish({
        count: 2,
        reachable: 1,
        unreachable: 1,
        note: "Configured routes",
        recipients: [
            { name: "First", channels: ["Email"] },
            { name: "Second", channels: [] },
        ],
    });
    await new Promise(setImmediate);
    const confirm = document.querySelector("[data-review-confirm]");
    assert.equal(confirm.disabled, true);
    const acknowledge = document.querySelector("[data-review-warning] input");
    acknowledge.checked = true;
    acknowledge.dispatchEvent(new Event("change"));
    confirm.click();
    await new Promise(setImmediate);
    assert.equal(sent, 1);
    dom.window.close();
});
