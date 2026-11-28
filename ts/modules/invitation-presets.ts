const durations: Record<string, number[]> = {
    "30m": [0, 0, 0, 30],
    "1h": [0, 0, 1, 0],
    "1d": [0, 1, 0, 0],
    "7d": [0, 7, 0, 0],
    "30d": [0, 30, 0, 0],
};
export class InvitationPresets {
    constructor(root: HTMLElement) {
        const preset = root.querySelector<HTMLSelectElement>("#invite-duration-preset");
        const details = root.querySelector<HTMLDetailsElement>("#invite-custom-duration");
        const fields = ["months", "days", "hours", "minutes"].map((id) =>
            root.querySelector<HTMLSelectElement>("#create-" + id),
        );
        let applying = false;
        const synchronize = () => {
            if (applying) return;
            const values = fields.map((field) => Number(field.value));
            preset.value =
                Object.keys(durations).find((key) =>
                    durations[key].every((value, index) => value === values[index]),
                ) || "custom";
        };
        fields.forEach((field) => field.addEventListener("change", synchronize));
        preset.addEventListener("change", () => {
            if (preset.value === "custom") {
                details.open = true;
                fields[0].focus();
                return;
            }
            const values = durations[preset.value];
            if (!values) return;
            applying = true;
            fields.forEach((field, index) => {
                field.value = String(values[index]);
                field.dispatchEvent(new Event("change", { bubbles: true }));
            });
            applying = false;
            details.open = false;
            synchronize();
        });
        synchronize();
    }
}
