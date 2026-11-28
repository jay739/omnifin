import { documentRequest } from "./messages-workspace.js";
export function renderConnections(root: HTMLElement, services: any[]): void {
    root.replaceChildren();
    for (const service of services) {
        const row = document.createElement("tr");
        for (const value of [
            service.service,
            service.state.replace(/_/g, " "),
            service.message,
            service.checked_at && !service.checked_at.startsWith("0001-")
                ? new Date(service.checked_at).toLocaleString(undefined, { timeZoneName: "short" })
                : "Not checked",
        ]) {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        }
        row.dataset.state = service.state;
        root.appendChild(row);
    }
}
export class ConnectionsWorkspace implements AsTab {
    readonly tabName = "connections";
    readonly pagePath = "connections";
    private pending = false;
    constructor(private root: HTMLElement) {
        root.querySelector<HTMLButtonElement>("[data-connections-refresh]").onclick = () =>
            this.reload();
        root.querySelector<HTMLButtonElement>("[data-email-check]").onclick = () =>
            this.checkEmail();
    }
    reload(callback: () => void = () => {}): void {
        void this.refresh().finally(callback);
    }
    private status(message: string, error = false): void {
        const element = this.root.querySelector<HTMLElement>("[data-connections-status]");
        element.textContent = message;
        element.setAttribute("role", error ? "alert" : "status");
    }
    private async refresh(): Promise<void> {
        try {
            const result = await documentRequest("GET", "/system/connections");
            renderConnections(this.root.querySelector("tbody"), result.services || []);
            document.dispatchEvent(new CustomEvent("connection-status", { detail: result }));
            this.status("Connection status refreshed. Email is checked only when requested.");
        } catch (error) {
            this.status((error as Error).message, true);
        }
    }
    private async checkEmail(): Promise<void> {
        if (this.pending) return;
        this.pending = true;
        const button = this.root.querySelector<HTMLButtonElement>("[data-email-check]");
        button.disabled = true;
        this.status("Checking the SMTP connection without sending a message…");
        try {
            const result = await documentRequest("POST", "/system/connections/email/check", {});
            await this.refresh();
            this.status(result.message, result.state === "unavailable");
        } catch (error) {
            this.status((error as Error).message, true);
        } finally {
            this.pending = false;
            button.disabled = false;
        }
    }
}
