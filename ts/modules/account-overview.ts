import { documentRequest } from "./messages-workspace.js";
import { renderRecentActivity } from "./dashboard-widgets.js";
export function renderAccountOverview(root: HTMLElement, data: any): void {
    root.replaceChildren();
    const heading = document.createElement("h2");
    heading.className = "heading";
    heading.textContent = data.name;
    const description = document.createElement("p");
    description.className = "of-help";
    description.textContent =
        "Saved Jellyfin directory · " +
        (data.directory_observed_at && !data.directory_observed_at.startsWith("0001-")
            ? "Last read " +
              new Date(data.directory_observed_at).toLocaleString(undefined, {
                  timeZoneName: "short",
              })
            : "Synchronization time unavailable") +
        ". Current Jellyfin state may differ.";
    root.append(heading, description);
    const list = document.createElement("dl");
    list.className = "of-account-facts";
    const date = (value: number) =>
        value
            ? new Date(value * 1000).toLocaleString(undefined, { timeZoneName: "short" })
            : "Not recorded";
    for (const [label, value] of [
        ["Account status", data.disabled ? "Disabled" : "Enabled"],
        ["Last login", date(data.last_login)],
        ["Last activity", date(data.last_active)],
        ["Expiry", data.expiry ? date(data.expiry) : "No expiry"],
        ["Invitation origin", data.invitation_origin],
        ["Notification routes", data.channels?.join(", ") || "None configured"],
    ]) {
        const item = document.createElement("div"),
            term = document.createElement("dt"),
            detail = document.createElement("dd");
        term.textContent = label;
        term.className = "of-help";
        detail.textContent = value;
        item.append(term, detail);
        list.appendChild(item);
    }
    root.appendChild(list);
    const timelineTitle = document.createElement("h3");
    timelineTitle.className = "font-bold";
    timelineTitle.textContent = "Account timeline";
    root.appendChild(timelineTitle);
    if (data.timeline?.length) {
        for (const item of data.timeline) root.appendChild(renderRecentActivity(item));
    } else {
        const empty = document.createElement("p");
        empty.className = "of-help";
        empty.textContent = "No recorded account events.";
        root.appendChild(empty);
    }
    const messageTitle = document.createElement("h3");
    messageTitle.className = "font-bold";
    messageTitle.textContent = "Messaging history";
    root.appendChild(messageTitle);
    if (data.messages?.length) {
        const table = document.createElement("table");
        table.className = "table";
        for (const message of data.messages) {
            const row = table.insertRow();
            for (const value of [
                message.subject,
                message.state,
                new Date(message.time).toLocaleString(undefined, { timeZoneName: "short" }),
                (message.outcomes || []).join(", "),
            ])
                row.insertCell().textContent = value;
        }
        root.appendChild(table);
    } else {
        const empty = document.createElement("p");
        empty.className = "of-help";
        empty.textContent = "No recorded messages for this account.";
        root.appendChild(empty);
    }
}
export class AccountOverview {
    private generation = 0;
    constructor(private root: HTMLElement) {}
    async load(id: string): Promise<void> {
        const generation = ++this.generation;
        this.root.textContent = "Loading account summary…";
        try {
            const data = await documentRequest(
                "GET",
                "/users/" + encodeURIComponent(id) + "/overview",
            );
            if (generation === this.generation) renderAccountOverview(this.root, data);
        } catch (error) {
            if (generation === this.generation) {
                this.root.textContent = (error as Error).message;
                this.root.setAttribute("role", "alert");
            }
        }
    }
}
