import { documentRequest } from "./messages-workspace.js";
interface Delivery {
    id: string;
    kind: string;
    subject: string;
    users: string[];
    created_at: string;
    send_at?: string;
    sent_at?: string;
    state: string;
    attempts: number;
    next_attempt?: string;
    last_error?: string;
    outcomes?: Record<string, string>;
    recipient_errors?: Record<string, string>;
    recipient_names?: Record<string, string>;
    can_cancel: boolean;
    can_retry: boolean;
}
export function newDeliveryRequestID(): string {
    return (
        window.crypto?.randomUUID?.() ||
        "delivery-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2)
    );
}
export function deliveryOutcome(value: string): string {
    return value === "sent"
        ? "Accepted by provider"
        : value === "failed"
          ? "Delivery failed"
          : value === "sending"
            ? "Outcome unconfirmed"
            : value;
}
export class DeliveryCenter implements AsTab {
    readonly tabName = "deliveries";
    readonly pagePath = "deliveries";
    private rows: Delivery[] = [];
    private page = 0;
    private pending = false;
    private generation = 0;
    private timer: ReturnType<typeof setInterval> | null = null;
    private names = new Map<string, string>();
    private get<T extends HTMLElement>(selector: string): T {
        return this.root.querySelector<T>(selector);
    }
    constructor(private root: HTMLElement) {
        this.get<HTMLButtonElement>("[data-deliveries-refresh]").onclick = () => {
            this.page = 0;
            this.rows = [];
            void this.load();
        };
        this.get<HTMLButtonElement>("[data-deliveries-more]").onclick = () => {
            this.page++;
            void this.load();
        };
        this.get<HTMLSelectElement>("[data-deliveries-filter]").onchange = () => {
            this.page = 0;
            this.rows = [];
            void this.load();
        };
        this.get<HTMLInputElement>("[data-deliveries-search]").onchange = () => {
            this.page = 0;
            this.rows = [];
            void this.load();
        };
        document.addEventListener("tab-change", (event: CustomEvent) => {
            if (this.timer) clearInterval(this.timer);
            this.timer = null;
            if (event.detail === "deliveries")
                this.timer = setInterval(() => {
                    if (this.page === 0 && !this.pending) void this.load();
                }, 10000);
        });
        document.addEventListener("session-expired", () => {
            if (this.timer) clearInterval(this.timer);
            this.timer = null;
        });
        document.addEventListener("announcement-sent", () => {
            if (this.timer) void this.load();
        });
    }
    reload(callback: () => void = () => {}): void {
        void this.load().finally(callback);
    }
    private status(message: string, error = false): void {
        const status = this.get("[data-deliveries-status]");
        status.textContent = message;
        status.setAttribute("role", error ? "alert" : "status");
    }
    private async load(): Promise<void> {
        if (this.pending) return;
        const generation = ++this.generation;
        this.pending = true;
        this.get<HTMLButtonElement>("[data-deliveries-refresh]").disabled = true;
        try {
            if (!this.names.size) {
                try {
                    const directory = await documentRequest("GET", "/users");
                    for (const user of directory.users || []) this.names.set(user.id, user.name);
                    this.names.set("local-administrator", "Local administrator");
                } catch {}
            }
            const params = new URLSearchParams({
                page: String(this.page),
                filter: this.get<HTMLSelectElement>("[data-deliveries-filter]").value,
                search: this.get<HTMLInputElement>("[data-deliveries-search]").value,
            });
            const selected = new URLSearchParams(location.search).get("delivery");
            if (selected) params.set("id", selected);
            const result = await documentRequest("GET", "/messages/deliveries?" + params);
            if (generation !== this.generation) return;
            this.rows = this.page ? [...this.rows, ...result.deliveries] : result.deliveries;
            this.render();
            this.get<HTMLButtonElement>("[data-deliveries-more]").hidden = !result.has_more;
            this.status(
                "Showing " +
                    this.rows.length +
                    " of " +
                    result.total +
                    " records." +
                    (this.page ? " Auto refresh is paused while older history is open." : ""),
            );
        } catch (error) {
            this.status((error as Error).message, true);
        } finally {
            this.pending = false;
            this.get<HTMLButtonElement>("[data-deliveries-refresh]").disabled = false;
        }
    }
    private date(raw?: string): string {
        return raw && !raw.startsWith("0001-")
            ? new Date(raw).toLocaleString(undefined, { timeZoneName: "short" })
            : "Not recorded";
    }
    private render(): void {
        const body = this.get<HTMLTableSectionElement>("tbody");
        const opened = new Set(
            Array.from(body.querySelectorAll<HTMLDetailsElement>("details[open]")).map(
                (details) => details.dataset.deliveryId,
            ),
        );
        body.replaceChildren();
        const selected = new URLSearchParams(location.search).get("delivery");
        for (const job of this.rows) {
            const row = document.createElement("tr");
            row.dataset.deliveryId = job.id;
            const cell = (value = "") => {
                const item = document.createElement("td");
                item.textContent = value;
                row.appendChild(item);
                return item;
            };
            const subject = cell();
            const title = document.createElement("strong");
            title.textContent = job.subject;
            subject.appendChild(title);
            const mode = document.createElement("p");
            mode.className = "of-help";
            mode.textContent = job.kind;
            subject.appendChild(mode);
            cell(this.date(job.created_at));
            const state = cell(job.state);
            const timing = document.createElement("p");
            timing.className = "of-help";
            timing.textContent =
                job.state === "Sent to provider"
                    ? "Accepted " + this.date(job.sent_at)
                    : job.kind === "scheduled"
                      ? "Scheduled " + this.date(job.send_at)
                      : "Attempts: " + job.attempts;
            state.appendChild(timing);
            if (job.last_error) {
                const error = document.createElement("p");
                error.className = "of-help";
                error.textContent = job.last_error;
                state.appendChild(error);
            }
            if (job.next_attempt && !job.next_attempt.startsWith("0001-")) {
                const retry = document.createElement("p");
                retry.textContent = "Next attempt " + this.date(job.next_attempt);
                state.appendChild(retry);
            }
            cell(job.users.length + " accounts");
            const detail = cell();
            const outcomes = document.createElement("details");
            outcomes.dataset.deliveryId = job.id;
            outcomes.open = opened.has(job.id) || selected === job.id;
            const heading = document.createElement("summary");
            heading.textContent = "Recipient outcomes";
            outcomes.appendChild(heading);
            const list = document.createElement("ul");
            for (const [key, value] of Object.entries(job.outcomes || {})) {
                const split = key.lastIndexOf(":");
                const id = split < 0 ? key : key.slice(0, split),
                    channel = split < 0 ? "message" : key.slice(split + 1);
                const item = document.createElement("li");
                item.textContent =
                    (job.recipient_names?.[id] || this.names.get(id) || id) +
                    " · " +
                    channel +
                    ": " +
                    deliveryOutcome(value);
                list.appendChild(item);
            }
            for (const [id, error] of Object.entries(job.recipient_errors || {})) {
                const item = document.createElement("li");
                item.textContent =
                    (job.recipient_names?.[id] || this.names.get(id) || id) +
                    ": " +
                    error.replace(/^RECIPIENT_LOOKUP:\s*/, "");
                list.appendChild(item);
            }
            if (!list.children.length) {
                const empty = document.createElement("li");
                empty.textContent = "No channel attempt recorded yet.";
                list.appendChild(empty);
            }
            outcomes.appendChild(list);
            detail.appendChild(outcomes);
            const actions = cell();
            if (job.can_cancel)
                actions.appendChild(
                    this.action("Cancel remaining delivery", () => this.confirm(job, "cancel")),
                );
            if (job.can_retry)
                actions.appendChild(
                    this.action("Retry failed routes", () => this.confirm(job, "retry")),
                );
            body.appendChild(row);
        }
        if (!this.rows.length) {
            const row = document.createElement("tr"),
                cell = row.insertCell();
            cell.colSpan = 6;
            cell.textContent = "No delivery or account-operation records match these filters.";
            body.appendChild(row);
        }
    }
    private action(label: string, run: () => void): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "button ~neutral @low";
        button.textContent = label;
        button.onclick = run;
        return button;
    }
    private confirm(job: Delivery, operation: "cancel" | "retry"): void {
        const root = this.get<HTMLElement>("[data-deliveries-confirm]");
        root.hidden = false;
        root.replaceChildren();
        const text = document.createElement("p");
        text.textContent =
            operation === "cancel"
                ? "Cancel remaining delivery? Messages already accepted by a provider cannot be recalled."
                : "Retry confirmed failed routes? Routes already accepted by a provider will be skipped. Unconfirmed outcomes require manual review.";
        const keep = this.action("Go back", () => (root.hidden = true));
        const confirm = this.action(
            operation === "cancel" ? "Confirm cancellation" : "Confirm retry",
            () => {
                confirm.disabled = true;
                void documentRequest(
                    "POST",
                    "/messages/deliveries/" + encodeURIComponent(job.id) + "/" + operation,
                    {},
                )
                    .then(() => {
                        root.hidden = true;
                        this.page = 0;
                        this.rows = [];
                        return this.load();
                    })
                    .catch((error) => {
                        this.status((error as Error).message, true);
                        confirm.disabled = false;
                    });
            },
        );
        root.append(text, keep, confirm);
        keep.focus();
    }
}
