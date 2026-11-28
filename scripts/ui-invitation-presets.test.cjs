const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, load } = require("./ui-test-utils.cjs");
test("presets update the existing invitation fields and custom changes stay editable", () => {
    const options = Array.from({ length: 60 }, (_, i) => `<option>${i}</option>`).join("");
    const dom = setup(
        '<div id="root"><select id="invite-duration-preset"><option value="30m">30m</option><option value="7d">7d</option><option value="custom">Custom</option></select><details id="invite-custom-duration">' +
            ["months", "days", "hours", "minutes"]
                .map((id) => `<select id="create-${id}">${options}</select>`)
                .join("") +
            "</details></div>",
    );
    global.Event = window.Event;
    document.getElementById("create-minutes").value = "30";
    const { InvitationPresets } = load("ts/modules/invitation-presets.ts");
    new InvitationPresets(document.getElementById("root"));
    const preset = document.getElementById("invite-duration-preset");
    assert.equal(preset.value, "30m");
    preset.value = "7d";
    preset.dispatchEvent(new Event("change"));
    assert.equal(document.getElementById("create-days").value, "7");
    assert.equal(document.getElementById("create-minutes").value, "0");
    document.getElementById("create-days").value = "2";
    document.getElementById("create-days").dispatchEvent(new Event("change"));
    assert.equal(preset.value, "custom");
    preset.dispatchEvent(new Event("change"));
    assert.equal(document.querySelector("details").open, true);
    assert.equal(document.getElementById("create-days").value, "2");
    dom.window.close();
});
