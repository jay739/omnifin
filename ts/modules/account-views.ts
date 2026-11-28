import { documentRequest } from "./messages-workspace.js";
interface SearchState {
    search: string;
    sort_field: string;
    ascending: boolean;
}
interface AccountView extends SearchState {
    id: string;
    name: string;
    columns: string[];
    density: string;
}
export class AccountTableViews {
    private views: AccountView[] = [];
    private columns: { key: string; index: number; check: HTMLInputElement }[] = [];
    private loaded = false;
    private pendingRestore: SearchState | null = null;
    private storageKey =
        "omnifin.account-view." + location.origin + location.pathname.replace(/\/accounts.*$/, "");
    constructor(
        private root: HTMLElement,
        private table: HTMLElement,
        private capture: () => SearchState,
        private restore: (state: SearchState) => void,
        private isActive: () => boolean = () => true,
    ) {
        document.addEventListener("tab-change", (event: CustomEvent) => {
            if (event.detail === "accounts" && this.pendingRestore) {
                const state = this.pendingRestore;
                this.pendingRestore = null;
                this.restore(state);
            }
        });
        const controls = root.querySelector<HTMLElement>("[data-view-columns]");
        const headers = Array.from(
            table.querySelectorAll<HTMLElement>("thead tr:first-child > th"),
        );
        headers.forEach((header, index) => {
            const match = header.className.match(/accounts-header-([a-z-]+)/);
            if (!match) return;
            const label = document.createElement("label");
            label.className = "flex items-center gap-2";
            const check = document.createElement("input");
            check.type = "checkbox";
            check.checked = true;
            check.disabled = match[1] === "username";
            label.append(check, document.createTextNode(header.textContent.trim()));
            controls.appendChild(label);
            this.columns.push({ key: match[1], index, check });
            check.onchange = () => this.applyColumns();
        });
        root.querySelector<HTMLSelectElement>("[data-view-density]").onchange = () =>
            this.applyColumns();
        root.querySelector<HTMLSelectElement>("[data-view-select]").onchange = () => this.select();
        root.querySelector<HTMLButtonElement>("[data-view-save]").onclick = () => this.save();
        root.querySelector<HTMLButtonElement>("[data-view-delete]").onclick = () => this.remove();
        new MutationObserver(() => this.applyColumns()).observe(table.querySelector("tbody"), {
            childList: true,
        });
    }
    private status(message: string, error = false): void {
        const element = this.root.querySelector<HTMLElement>("[data-view-status]");
        element.textContent = message;
        element.setAttribute("role", error ? "alert" : "status");
    }
    private applyColumns(): void {
        for (const row of Array.from(this.table.querySelectorAll<HTMLTableRowElement>("tr"))) {
            for (const column of this.columns) {
                row.cells[column.index]?.classList.toggle(
                    "of-column-hidden",
                    !column.check.checked,
                );
            }
        }
        this.table.dataset.density =
            this.root.querySelector<HTMLSelectElement>("[data-view-density]").value;
    }
    async load(force = false): Promise<void> {
        if (this.loaded && !force) return;
        try {
            const response = await documentRequest("GET", "/accounts/views");
            this.views = response.views || [];
            const select = this.root.querySelector<HTMLSelectElement>("[data-view-select]");
            const prior = select.value;
            select.replaceChildren();
            const base = document.createElement("option");
            base.value = "";
            base.textContent = "Default view";
            select.appendChild(base);
            for (const view of this.views) {
                const option = document.createElement("option");
                option.value = view.id;
                option.textContent = view.name;
                select.appendChild(option);
            }
            let stored = "";
            try {
                stored = localStorage.getItem(this.storageKey) || "";
            } catch {}
            const chosen = prior || stored;
            select.value = this.views.some((view) => view.id === chosen) ? chosen : "";
            if (!this.loaded && select.value) this.select();
            this.loaded = true;
        } catch (error) {
            this.status((error as Error).message, true);
        }
    }
    private select(): void {
        const id = this.root.querySelector<HTMLSelectElement>("[data-view-select]").value;
        const view = this.views.find((item) => item.id === id);
        this.columns.forEach(
            (column) =>
                (column.check.checked =
                    column.key === "username" || !view || view.columns.includes(column.key)),
        );
        this.root.querySelector<HTMLSelectElement>("[data-view-density]").value =
            view?.density || "comfortable";
        this.root.querySelector<HTMLInputElement>("[data-view-name]").value = view?.name || "";
        this.applyColumns();
        const state = view || { search: "", sort_field: "name", ascending: true };
        if (this.isActive()) this.restore(state);
        else this.pendingRestore = state;
        try {
            if (id) localStorage.setItem(this.storageKey, id);
            else localStorage.removeItem(this.storageKey);
        } catch {}
        this.status(view ? "Applied " + view.name : "Default view applied");
    }
    private async save(): Promise<void> {
        const button = this.root.querySelector<HTMLButtonElement>("[data-view-save]");
        const name = this.root.querySelector<HTMLInputElement>("[data-view-name]").value.trim();
        if (!name) {
            this.status("Give this view a name.", true);
            return;
        }
        button.disabled = true;
        try {
            const saved = await documentRequest("POST", "/accounts/views", {
                id: this.root.querySelector<HTMLSelectElement>("[data-view-select]").value,
                name,
                columns: this.columns
                    .filter((column) => column.check.checked)
                    .map((column) => column.key),
                density: this.root.querySelector<HTMLSelectElement>("[data-view-density]").value,
                ...this.capture(),
            });
            await this.load(true);
            this.root.querySelector<HTMLSelectElement>("[data-view-select]").value = saved.id;
            try {
                localStorage.setItem(this.storageKey, saved.id);
            } catch {}
            this.status("View saved on this server.");
        } catch (error) {
            this.status((error as Error).message, true);
        } finally {
            button.disabled = false;
        }
    }
    private remove(): void {
        const select = this.root.querySelector<HTMLSelectElement>("[data-view-select]");
        if (!select.value) {
            this.status("Choose a saved view first.", true);
            return;
        }
        const id = select.value,
            prompt = this.root.querySelector<HTMLElement>("[data-view-confirm]");
        prompt.hidden = false;
        prompt.replaceChildren();
        const text = document.createElement("p");
        text.textContent = "Delete this saved layout and its filters?";
        const keep = document.createElement("button");
        keep.type = "button";
        keep.className = "button ~neutral @low";
        keep.textContent = "Keep view";
        keep.onclick = () => (prompt.hidden = true);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button ~critical @low";
        remove.textContent = "Delete view";
        remove.onclick = async () => {
            remove.disabled = true;
            try {
                await documentRequest("DELETE", "/accounts/views/" + encodeURIComponent(id));
                select.value = "";
                try {
                    localStorage.removeItem(this.storageKey);
                } catch {}
                await this.load(true);
                prompt.hidden = true;
                this.status("Saved view deleted.");
            } catch (error) {
                this.status((error as Error).message, true);
                remove.disabled = false;
            }
        };
        prompt.append(text, keep, remove);
        keep.focus();
    }
}
