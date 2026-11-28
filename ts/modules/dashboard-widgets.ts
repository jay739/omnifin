function cells(line: string): string[] {
    const values: string[] = [];
    let value = "",
        escaped = false;
    for (const character of line.trim().replace(/^\|/, "").replace(/\|$/, "")) {
        if (escaped) {
            value += character;
            escaped = false;
        } else if (character === "\\") escaped = true;
        else if (character === "|") {
            values.push(value.trim());
            value = "";
        } else value += character;
    }
    values.push(value.trim());
    return values;
}
function text(value: string): string {
    const decoder = document.createElement("textarea");
    decoder.innerHTML = value;
    return decoder.value.replace(/^\*\*(.*)\*\*$/, "$1");
}
export function renderWatchRanking(root: HTMLElement, markdown: string, empty: string): void {
    root.replaceChildren();
    const lines = (markdown || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
    const columns = lines.length > 1 ? cells(lines[1]) : [];
    if (columns.length && columns.every((cell) => /^:?-{3,}:?$/.test(cell))) {
        const headers = cells(lines[0]);
        const table = document.createElement("table");
        table.className = "table of-ranking-table";
        const head = table.createTHead().insertRow();
        headers.forEach((label) => {
            const th = document.createElement("th");
            th.scope = "col";
            th.textContent = text(label);
            head.appendChild(th);
        });
        const body = table.createTBody();
        lines.slice(2).forEach((line) => {
            const values = cells(line);
            if (values.length !== headers.length) return;
            const row = body.insertRow();
            values.forEach((value) => {
                const cell = row.insertCell();
                cell.textContent = text(value);
            });
        });
        if (body.rows.length) {
            root.appendChild(table);
            return;
        }
    } else if (lines.length && !/^_?\(no /i.test(lines[0])) {
        const list = document.createElement("ul");
        lines.forEach((line) => {
            const item = document.createElement("li");
            item.textContent = text(line.replace(/^[-*]\s+/, ""));
            list.appendChild(item);
        });
        root.appendChild(list);
        return;
    }
    const message = document.createElement("p");
    message.className = "of-muted";
    message.textContent = empty;
    root.appendChild(message);
}

export interface RecentActivity {
    type: string;
    username?: string;
    source_username?: string;
    source_type?: string;
    value?: string;
    time: number;
}
export function activitySummary(activity: RecentActivity): { actor: string; action: string } {
    const actions: Record<string, string> = {
        creation: "Created an account",
        accountCreation: "Created an account",
        deletion: "Deleted an account",
        disabled: "Disabled an account",
        enabled: "Enabled an account",
        contactLinked: "Linked a contact method",
        contactUnlinked: "Unlinked a contact method",
        changePassword: "Changed a password",
        resetPassword: "Reset a password",
        createInvite: "Created an invitation",
        deleteInvite: "Deleted an invitation",
        announcement_sent: "Sent an announcement",
    };
    const automatic = activity.source_type === "daemon";
    return {
        actor:
            activity.source_username ||
            (automatic ? "Automatic task" : activity.username) ||
            "Unknown actor",
        action:
            automatic && activity.type === "deleteInvite"
                ? "Invitation expired"
                : actions[activity.type] || "Updated an account",
    };
}
export function renderRecentActivity(activity: RecentActivity): HTMLElement {
    const row = document.createElement("div");
    row.className = "of-activity-row";
    const summary = activitySummary(activity);
    const message = document.createElement("span");
    const actor = document.createElement("strong");
    actor.textContent = summary.actor;
    message.append(actor, document.createTextNode(" · " + summary.action));
    if (activity.value) {
        const value = document.createElement("span");
        value.className = "of-muted";
        value.textContent = " (" + activity.value + ")";
        message.appendChild(value);
    }
    const time = document.createElement("time");
    const date = new Date(activity.time * 1000);
    if (Number.isFinite(date.getTime())) {
        time.dateTime = date.toISOString();
        time.textContent = new Intl.DateTimeFormat(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
        }).format(date);
        time.title = date.toLocaleString();
    } else time.textContent = "Time unavailable";
    row.append(message, time);
    return row;
}
