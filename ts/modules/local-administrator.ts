import { documentRequest } from "./messages-workspace.js";
export class LocalAdministratorSettings {
    private pending = false;
    private dirty = false;
    constructor(private root: HTMLElement) {
        root.addEventListener("input", () => {
            this.dirty = true;
            this.message("Unsaved local administrator settings");
        });
        window.addEventListener("beforeunload", (event) => {
            if (this.dirty) {
                event.preventDefault();
                event.returnValue = "";
            }
        });
        root.querySelector<HTMLFormElement>("form").onsubmit = (event) => {
            event.preventDefault();
            void this.save();
        };
    }
    private field<T extends HTMLElement>(id: string): T {
        return this.root.querySelector<T>("#" + id);
    }
    private message(text: string, error = false): void {
        const status = this.field("local-administrator-status");
        status.textContent = text;
        status.setAttribute("role", error ? "alert" : "status");
    }
    private render(value: any): void {
        this.field<HTMLInputElement>("local-administrator-username").value = value.username || "";
        const enabled = this.field<HTMLInputElement>("local-administrator-enabled");
        enabled.checked = value.enabled;
        enabled.disabled = !value.jellyfin_login;
        this.field("local-administrator-active").textContent = value.active_enabled
            ? "Active local account: " + value.active_username
            : "Local administrator sign-in is not active.";
        this.message(
            value.requires_restart
                ? "Saved settings differ from the active account. Restart Omnifin to apply them."
                : "Local administrator settings are active.",
        );
    }
    async load(): Promise<void> {
        if (this.pending || this.dirty) return;
        try {
            this.render(await documentRequest("GET", "/system/local-administrator"));
        } catch (error) {
            this.message((error as Error).message, true);
        }
    }
    private async save(): Promise<void> {
        if (this.pending) return;
        const password = this.field<HTMLInputElement>("local-administrator-password"),
            confirm = this.field<HTMLInputElement>("local-administrator-confirm");
        if (password.value !== confirm.value) {
            this.message("The new passwords do not match.", true);
            confirm.focus();
            return;
        }
        const inputs = Array.from(this.root.querySelectorAll<HTMLInputElement>("input"));
        const disabled = inputs.map((input) => input.disabled);
        const payload = {
            enabled: this.field<HTMLInputElement>("local-administrator-enabled").checked,
            username: this.field<HTMLInputElement>("local-administrator-username").value,
            password: password.value,
        };
        inputs.forEach((input) => (input.disabled = true));
        this.pending = true;
        const button = this.field<HTMLButtonElement>("local-administrator-save");
        button.disabled = true;
        try {
            const result = await documentRequest("POST", "/system/local-administrator", payload);
            this.dirty = false;
            password.value = "";
            confirm.value = "";
            this.render(result);
        } catch (error) {
            this.message((error as Error).message, true);
        } finally {
            this.pending = false;
            inputs.forEach((input, index) => (input.disabled = disabled[index]));
            button.disabled = false;
        }
    }
}
