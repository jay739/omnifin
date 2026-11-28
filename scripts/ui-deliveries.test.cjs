const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("delivery center presents recipient outcomes and confirms retries", async () => {
    const dom = setup(
        '<section><button data-deliveries-refresh>Refresh</button><button data-deliveries-more>Older</button><select data-deliveries-filter><option value="">All</option><option value="review">Needs review</option></select><input data-deliveries-search><p data-deliveries-status></p><div data-deliveries-confirm hidden></div><table><tbody></tbody></table></section>',
    );
    global.location = window.location;
    window.pages = { Base: "" };
    window.token = "fixture";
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
        finish(response) {
            Object.assign(this, { readyState: 4, status: 200, response });
            this.onreadystatechange?.();
        }
    };
    const { DeliveryCenter, newDeliveryRequestID } = load("ts/modules/delivery-center.ts");
    const center = new DeliveryCenter(document.querySelector("section"));
    center.reload();
    requests.at(-1).finish({ users: [{ id: "one", name: "Current name" }] });
    await new Promise(setImmediate);
    const receipt = {
        id: "receipt-one",
        kind: "immediate",
        subject: "Account notice",
        users: ["one"],
        recipient_names: { one: "Original name" },
        created_at: "2026-11-28T12:00:00Z",
        state: "Partially sent",
        attempts: 1,
        outcomes: { "one:email": "sent", "one:discord": "failed" },
        can_retry: true,
        can_cancel: false,
    };
    requests.at(-1).finish({ deliveries: [receipt], total: 1, has_more: false });
    await new Promise(setImmediate);
    const text = document.querySelector("tbody").textContent;
    assert.match(text, /Original name · email: Accepted by provider/);
    assert.match(text, /discord: Delivery failed/);
    assert.doesNotMatch(text, /Current name/);
    const retry = Array.from(document.querySelectorAll("tbody button")).find(
        (button) => button.textContent === "Retry failed routes",
    );
    retry.click();
    assert.equal(requests.at(-1).method, "GET");
    const confirm = Array.from(document.querySelectorAll("[data-deliveries-confirm] button")).find(
        (button) => button.textContent === "Confirm retry",
    );
    confirm.click();
    assert.equal(requests.at(-1).url, "/messages/deliveries/receipt-one/retry");
    assert.equal(requests.at(-1).method, "POST");
    requests.at(-1).finish({ success: true });
    await new Promise(setImmediate);
    requests.at(-1).finish({ deliveries: [], total: 0, has_more: false });
    await new Promise(setImmediate);
    assert.match(document.querySelector("tbody").textContent, /No delivery/);
    assert.match(newDeliveryRequestID(), /^[A-Za-z0-9_-]{8,128}$/);
    dom.window.close();
});
