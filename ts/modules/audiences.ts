import { documentRequest } from "./messages-workspace.js";
interface Audience {
    id: string;
    name: string;
    kind: string;
    basis: string;
    months: number;
    days: number;
}
interface Member {
    id: string;
    name: string;
    last_login: number;
    last_active: number;
    expiry: number;
}
export class AudiencePicker {
    private saved: Audience[] = [];
    private members: Member[] = [];
    private generation = 0;
    private warning = false;
    private get<T extends HTMLElement>(id: string): T {
        return this.root.querySelector<T>("#" + id);
    }
    constructor(
        private root: HTMLElement,
        private use: (members: Member[], warning: boolean) => void,
    ) {
        this.get("audience-resolve").onclick = () => this.resolve();
        this.get("audience-save").onclick = () => this.save();
        this.get("audience-delete").onclick = () => this.remove();
        this.get("audience-use").onclick = () => {
            this.use(this.members, this.warning);
            this.status(this.members.length + " recipients selected in the message editor.");
        };
        this.get("audience-kind").addEventListener("change", () => this.adjust());
        this.get("audience-saved").addEventListener("change", () => {
            const value = this.saved.find(
                (item) => item.id === this.get<HTMLSelectElement>("audience-saved").value,
            );
            if (value) {
                this.get<HTMLInputElement>("audience-name").value = value.name;
                this.get<HTMLSelectElement>("audience-kind").value = value.kind;
                this.get<HTMLSelectElement>("audience-basis").value = value.basis;
                this.get<HTMLSelectElement>("audience-unit").value = value.months
                    ? "months"
                    : "days";
                this.get<HTMLInputElement>("audience-amount").value = String(
                    value.months || value.days || 6,
                );
            }
            this.adjust();
        });
        root.addEventListener("input", () => this.invalidate());
        this.adjust();
    }
    private status(message: string, error = false): void {
        const element = this.get("audience-status");
        element.textContent = message;
        element.setAttribute("role", error ? "alert" : "status");
    }
    private invalidate(): void {
        this.generation++;
        this.members = [];
        this.warning = false;
        this.get("audience-use").textContent = "Use recipients";
        this.get("audience-unknown").hidden = true;
        this.get("audience-members").replaceChildren();
        this.get<HTMLButtonElement>("audience-use").disabled = true;
    }
    private adjust(): void {
        const kind = this.get<HTMLSelectElement>("audience-kind").value;
        this.get<HTMLSelectElement>("audience-basis").disabled = kind !== "inactive";
        this.get<HTMLSelectElement>("audience-unit").disabled = kind !== "inactive";
        this.get<HTMLInputElement>("audience-amount").disabled = kind === "never_logged_in";
        if (kind === "expiring") this.get<HTMLSelectElement>("audience-unit").value = "days";
        this.invalidate();
    }
    private value(): Audience {
        const amount = Number(this.get<HTMLInputElement>("audience-amount").value),
            unit = this.get<HTMLSelectElement>("audience-unit").value;
        return {
            id: this.get<HTMLSelectElement>("audience-saved").value,
            name: this.get<HTMLInputElement>("audience-name").value,
            kind: this.get<HTMLSelectElement>("audience-kind").value,
            basis: this.get<HTMLSelectElement>("audience-basis").value,
            months: unit === "months" ? amount : 0,
            days: unit === "days" ? amount : 0,
        };
    }
    async load(): Promise<void> {
        try {
            const selected = this.get<HTMLSelectElement>("audience-saved").value;
            const response = await documentRequest("GET", "/audiences");
            this.saved = response.audiences || [];
            const select = this.get<HTMLSelectElement>("audience-saved");
            select.replaceChildren();
            const custom = document.createElement("option");
            custom.value = "";
            custom.textContent = "New audience";
            select.appendChild(custom);
            for (const item of this.saved) {
                const option = document.createElement("option");
                option.value = item.id;
                option.textContent = item.name;
                select.appendChild(option);
            }
            select.value = selected;
        } catch (error) {
            this.status((error as Error).message, true);
        }
    }
    private async save(): Promise<void> {
        const button = this.get<HTMLButtonElement>("audience-save");
        button.disabled = true;
        try {
            const value = this.value();
            if (!value.name.trim()) {
                this.status("Give this audience a name.", true);
                return;
            }
            const response = await documentRequest("POST", "/audiences", value);
            await this.load();
            this.get<HTMLSelectElement>("audience-saved").value = response.id;
            this.status("Audience definition saved. Preview matches before using it.");
        } catch (error) {
            this.status((error as Error).message, true);
        } finally {
            button.disabled = false;
        }
    }
    reviewInactivity(): void {
        this.get<HTMLSelectElement>("audience-saved").value = "";
        this.get<HTMLSelectElement>("audience-kind").value = "inactive";
        this.get<HTMLSelectElement>("audience-basis").value = "last_login";
        this.get<HTMLSelectElement>("audience-unit").value = "months";
        this.get<HTMLInputElement>("audience-amount").value = "6";
        this.get<HTMLInputElement>("audience-name").value = "Six-month inactivity";
        this.adjust();
        this.warning = true;
        this.get("audience-use").textContent = "Open suspension warning";
        void this.resolve();
    }
    private async resolve(): Promise<void> {
        const generation = ++this.generation;
        this.get<HTMLButtonElement>("audience-use").disabled = true;
        this.status("Evaluating audience…");
        try {
            const response = await documentRequest("POST", "/audiences/resolve", {
                ...this.value(),
                id: "",
            });
            if (generation !== this.generation) return;
            this.members = response.members || [];
            const unknown = this.get("audience-unknown");
            const names: string[] = response.unknown_login || [];
            unknown.hidden = !names.length;
            unknown.querySelector("summary").textContent = names.length + " with no recorded login (excluded)";
            unknown.querySelector("ul").replaceChildren(...names.map(name => {
                const item = document.createElement("li");
                item.textContent = name;
                return item;
            }));
            const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
            const cutoff = new Date(response.cutoff).toLocaleString(undefined, {
                timeZoneName: "short",
            });
            const observed = new Date(response.directory_observed_at).toLocaleString(undefined, {
                timeZoneName: "short",
            });
            const condition =
                this.value().kind === "never_logged_in" ? "No login recorded" : "Cutoff: " + cutoff;
            this.status(
                this.members.length +
                    " matching accounts. " +
                    condition +
                    ". Directory last read " +
                    observed +
                    " (" +
                    response.source +
                    "). Times shown in " +
                    zone +
                    ". Jellyfin may cache directory values.",
            );
            const rows = this.get("audience-members");
            rows.replaceChildren();
            const date = (value: number) =>
                value
                    ? new Date(value * 1000).toLocaleString(undefined, { timeZoneName: "short" })
                    : "Not recorded";
            for (const member of this.members) {
                const row = document.createElement("tr");
                for (const text of [
                    member.name,
                    date(member.last_login),
                    date(member.last_active),
                    member.expiry ? date(member.expiry) : "No expiry",
                ]) {
                    const cell = document.createElement("td");
                    cell.textContent = text;
                    row.appendChild(cell);
                }
                rows.appendChild(row);
            }
            if (!this.members.length) {
                const row = document.createElement("tr"),
                    cell = document.createElement("td");
                cell.colSpan = 4;
                cell.textContent = "No accounts match these criteria.";
                row.appendChild(cell);
                rows.appendChild(row);
            }
            this.get<HTMLButtonElement>("audience-use").disabled = !this.members.length;
        } catch (error) {
            if (generation === this.generation) this.status((error as Error).message, true);
        }
    }
    private remove(): void {
        const id = this.get<HTMLSelectElement>("audience-saved").value;
        if (!id) {
            this.status("Choose a saved audience first.", true);
            return;
        }
        const root = this.get("audience-confirm");
        root.hidden = false;
        root.replaceChildren();
        const text = document.createElement("p");
        text.textContent =
            "Delete this saved audience definition? Accounts and messages are unchanged.";
        const keep = document.createElement("button");
        keep.type = "button";
        keep.className = "button ~neutral @low";
        keep.textContent = "Keep audience";
        keep.onclick = () => (root.hidden = true);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button ~critical @low";
        remove.textContent = "Delete audience";
        remove.onclick = async () => {
            remove.disabled = true;
            try {
                await documentRequest("DELETE", "/audiences/" + encodeURIComponent(id));
                this.get<HTMLSelectElement>("audience-saved").value = "";
                await this.load();
                root.hidden = true;
                this.status("Saved audience deleted.");
            } catch (error) {
                this.status((error as Error).message, true);
                remove.disabled = false;
            }
        };
        root.append(text, keep, remove);
        keep.focus();
    }
}
