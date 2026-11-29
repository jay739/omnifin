import { _req, formatApiFailure } from "./common.js";
declare var window: GlobalWindow;
export interface MessageRevision {
    revision: number;
    name: string;
    category: string;
    subject: string;
    message: string;
    updated_at?: string;
}
export interface MessageDocument extends MessageRevision {
    id: string;
    kind: "draft" | "template";
    revisions: MessageRevision[];
}
export function documentRequest(method: string, path: string, data: unknown = null): Promise<any> {
    return new Promise((resolve, reject) =>
        _req(
            method,
            path,
            data as Object,
            (req) => {
                if (req.readyState !== 4) return;
                if (req.status >= 200 && req.status < 300) resolve(req.response);
                else
                    reject(
                        new Error(
                            formatApiFailure(
                                req,
                                "The request could not be completed. Retry without discarding your changes.",
                            ),
                        ),
                    );
            },
            true,
            () => {},
        ),
    );
}
export class MessagesWorkspace implements AsTab {
    readonly tabName = "messages";
    readonly pagePath = "messages";
    private docs: MessageDocument[] = [];
    private current: MessageDocument | null = null;
    private dirty = false;
    private pending = false;
    private directory = new Map<string,string>();
    private recipients = new Set<string>();
    private reachGeneration = 0;
    private reachTimer: number;
    private refreshGeneration = 0;
    private previewGeneration = 0;
    private previewTimer: number;
    private editGeneration = 0;
    private get<T extends HTMLElement>(id: string): T {
        return this.root.querySelector<T>("#" + id);
    }
    constructor(
        private root: HTMLElement,
        private compose: (ids: string[], document: MessageDocument) => void,
    ) {
        this.get("message-save").onclick = () => this.save();
        this.get("message-new").onclick = () => this.withDiscard(() => this.edit(null));
        this.get("message-copy").onclick = () => {
            if (this.pending) return;
            this.editGeneration++;
            this.current = null;
            this.updateActionLabels();
            this.dirty = true;
            this.get<HTMLInputElement>("message-name").value += " copy";
            this.message("Copy ready. Give it a name and save.");
        };
        this.get("message-delete").onclick = () => this.confirmDelete();
        this.get("message-recipient-search").oninput = () => this.renderRecipients();
        for (const mode of ["write","preview"]) {
            this.get("message-show-" + mode).onclick = () => {
                this.root.dataset.pane = mode;
                for (const other of ["write","preview"])
                    this.get("message-show-" + other).setAttribute("aria-pressed", String(other === mode));
                if (mode === "preview") void this.preview();
            };
        }
        this.get("message-preview-button").onclick = () => this.preview();
        this.get("message-restore-version").onclick = () => {
            const version = Number(this.get<HTMLSelectElement>("message-version").value);
            const previous = this.current?.revisions.find((item) => item.revision === version);
            if (previous) {
                this.setFields(previous);
                this.dirty = true;
                this.message("Previous version loaded. Save to keep it as a new version.");
            }
        };
        this.get("message-send").onclick = () => {
            const ids = Array.from(this.recipients);
            const document = this.value();
            if (!ids.length) {
                this.message("Select at least one recipient.", true);
                return;
            }
            if (!document.subject.trim() || !document.message.trim()) {
                this.message("Enter a subject and message before reviewing delivery.", true);
                return;
            }
            this.compose(ids, document);
        };
        this.get("message-schedule-history").onclick = () =>
            document.getElementById("accounts-scheduled-announcements")?.click();
        [
            "message-name",
            "message-category",
            "message-kind",
            "message-subject",
            "message-body",
        ].forEach((id) =>
            this.get(id).addEventListener("input", () => {
                this.editGeneration++;
                this.dirty = true;
                this.message("Unsaved changes");
                this.updateActionLabels();
                if (id === "message-subject" || id === "message-body") this.schedulePreview(500);
            }),
        );
        this.get("message-library-search").addEventListener("input", () => this.renderLibrary());
        this.get("message-preview-recipient").addEventListener("change", () => this.preview());
        window.addEventListener("beforeunload", (event) => {
            if (this.dirty) {
                event.preventDefault();
                event.returnValue = "";
            }
        });
        document.addEventListener("workspace-before-change", (event: CustomEvent) => {
            if (event.detail.from === "messages" && event.detail.to !== "messages" && this.dirty) {
                event.preventDefault();
                this.withDiscard(() => window.tabs.switch(event.detail.to));
            }
        });
        this.edit(null);
    }
    openInactivityWarning(members: {id: string; name: string}[]): void {
        if (!members.length) return;
        this.withDiscard(() => {
            this.edit(null);
            this.setFields({
                name: "Six-month inactivity warning",
                subject: "Your Jellyfin account is scheduled for suspension",
                message: "Hello {username},\n\nYour last recorded Jellyfin login was {last_login}. Your account has been inactive for six months and will be suspended unless you sign in. Please contact your administrator if you need help."
            });
            this.dirty = true;
            this.selectRecipients(members);
            const preview = this.get<HTMLSelectElement>("message-preview-recipient");
            const first = members[0];
            if (!Array.from(preview.options).some(option => option.value === first.id))
                preview.add(new Option(first.name, first.id));
            preview.value = first.id;
            (this.get("saved-audience-panel") as HTMLDetailsElement).open = false;
            this.get("message-subject").focus();
            void this.preview();
        });
    }
    selectRecipients(members: { id: string; name: string }[]): void {
        for (const member of members) this.directory.set(member.id, member.name);
        this.recipients = new Set(members.map(member => member.id));
        this.renderRecipients();
        this.updateReach();
    }
    private renderRecipients(): void {
        const search = this.get<HTMLInputElement>("message-recipient-search").value.trim().toLocaleLowerCase();
        const root = this.get("message-recipients");
        root.replaceChildren();
        for (const [id,name] of this.directory) {
            if (!name.toLocaleLowerCase().includes(search)) continue;
            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "checkbox";
            input.checked = this.recipients.has(id);
            input.onchange = () => {
                if (input.checked) this.recipients.add(id);
                else this.recipients.delete(id);
                this.updateReach();
            };
            label.append(input, document.createTextNode(name));
            root.append(label);
        }
        if (!root.childElementCount) root.textContent = "No matching accounts.";
    }
    private updateReach(): void {
        const generation = ++this.reachGeneration;
        window.clearTimeout(this.reachTimer);
        const ids = Array.from(this.recipients);
        const status = this.get("message-reach"), missing = this.get("message-missing");
        missing.hidden = true;
        status.textContent = ids.length ? ids.length + " selected. Checking contact methods…" : "No recipients selected.";
        if (!ids.length) return;
        this.reachTimer = window.setTimeout(async () => {
            try {
                const review = await documentRequest("POST","/users/operation-review",{users:ids,operation:"announcement"});
                if (generation !== this.reachGeneration) return;
                status.textContent = review.count + " selected · " + review.reachable + " reachable · " + review.unreachable + " missing a contact method";
                missing.hidden = !review.unreachable;
                missing.querySelector("ul").replaceChildren(...review.recipients.filter(r => !r.channels.length).map(r => {
                    const li = document.createElement("li");
                    li.textContent = r.name;
                    return li;
                }));
            } catch (error) {
                if (generation === this.reachGeneration) status.textContent = (error as Error).message;
            }
        },200);
    }
    private message(text: string, error = false): void {
        const status = this.get("message-status");
        status.textContent = text;
        status.setAttribute("role", error ? "alert" : "status");
    }
    private value(): MessageDocument {
        return {
            id: this.current?.id || "",
            revision: this.current?.revision || 0,
            revisions: this.current?.revisions || [],
            kind: this.get<HTMLSelectElement>("message-kind").value as "draft" | "template",
            name: this.get<HTMLInputElement>("message-name").value,
            category: this.get<HTMLInputElement>("message-category").value,
            subject: this.get<HTMLInputElement>("message-subject").value,
            message: this.get<HTMLTextAreaElement>("message-body").value,
        };
    }
    private updateActionLabels(): void {
        const kind = this.get<HTMLSelectElement>("message-kind").value;
        this.get("message-save").textContent = "Save " + kind;
        this.get("message-delete").textContent = "Delete " + (this.current?.kind || kind);
    }
    private setFields(value: Partial<MessageDocument>): void {
        (["name", "category", "subject"] as const).forEach(
            (key) => (this.get<HTMLInputElement>("message-" + key).value = value[key] || ""),
        );
        this.get<HTMLTextAreaElement>("message-body").value = value.message || "";
        this.schedulePreview();
    }
    private edit(value: MessageDocument | null): void {
        this.editGeneration++;
        this.previewGeneration++;
        this.current = value;
        this.setFields(value || {});
        this.get<HTMLSelectElement>("message-kind").value = value?.kind || "draft";
        this.updateActionLabels();
        const versions = this.get<HTMLSelectElement>("message-version");
        versions.replaceChildren();
        for (const revision of [...(value?.revisions || [])].reverse()) {
            const option = document.createElement("option");
            option.value = String(revision.revision);
            option.textContent =
                "Version " +
                revision.revision +
                " · " +
                new Date(revision.updated_at).toLocaleString();
            versions.appendChild(option);
        }
        this.get<HTMLButtonElement>("message-restore-version").disabled = !versions.options.length;
        this.get<HTMLButtonElement>("message-delete").disabled = !value?.id;
        this.dirty = false;
        this.message(value ? "Saved version " + value.revision : "New draft");
    }
    private withDiscard(action: () => void): void {
        if (this.pending) {
            this.message("Wait for the save to finish.");
            return;
        }
        if (!this.dirty) {
            action();
            return;
        }
        const prompt = this.get("message-discard");
        prompt.replaceChildren();
        prompt.hidden = false;
        const text = document.createElement("p");
        text.textContent = "You have unsaved changes. Keep editing, or discard them to continue.";
        prompt.appendChild(text);
        const keep = document.createElement("button");
        keep.type = "button";
        keep.className = "button ~neutral @low";
        keep.textContent = "Keep editing";
        keep.onclick = () => (prompt.hidden = true);
        const discard = document.createElement("button");
        discard.type = "button";
        discard.className = "button ~critical @low";
        discard.textContent = "Discard changes";
        discard.onclick = () => {
            this.dirty = false;
            prompt.hidden = true;
            this.edit(this.current);
            action();
        };
        prompt.append(keep, discard);
        keep.focus();
    }
    private async save(): Promise<void> {
        if (this.pending) return;
        const value = this.value();
        if (!value.name.trim()) {
            this.message("Give this draft or template a name.", true);
            this.get("message-name").focus();
            return;
        }
        const generation = this.editGeneration;
        this.pending = true;
        this.get<HTMLButtonElement>("message-save").disabled = true;
        try {
            const saved = await documentRequest("POST", "/messages/documents", value);
            this.docs = this.docs.filter((item) => item.id !== saved.id);
            this.docs.unshift(saved);
            if (this.editGeneration === generation) {
                this.edit(saved);
                this.message("Saved version " + saved.revision + " on the server.");
            } else {
                this.current = saved;
                this.dirty = true;
                this.message("Earlier text saved. Your newer edits are still unsaved.");
            }
            this.renderLibrary();
        } catch (error) {
            this.message((error as Error).message, true);
        } finally {
            this.pending = false;
            this.get<HTMLButtonElement>("message-save").disabled = false;
        }
    }
    private confirmDelete(): void {
        if (!this.current?.id) return;
        const prompt = this.get("message-discard");
        prompt.hidden = false;
        prompt.replaceChildren();
        const text = document.createElement("p");
        text.textContent = 'Delete "' + this.current.name + '" and its saved versions?';
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = "Keep " + this.current.kind;
        cancel.className = "button ~neutral @low";
        cancel.onclick = () => (prompt.hidden = true);
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.textContent = "Delete " + this.current.kind;
        confirm.className = "button ~critical @low";
        const id = this.current.id;
        confirm.onclick = async () => {
            confirm.disabled = true;
            try {
                await documentRequest("DELETE", "/messages/documents/" + encodeURIComponent(id));
                this.docs = this.docs.filter((item) => item.id !== id);
                this.edit(null);
                this.renderLibrary();
                prompt.hidden = true;
            } catch (error) {
                this.message((error as Error).message, true);
                confirm.disabled = false;
            }
        };
        prompt.append(text, cancel, confirm);
        cancel.focus();
    }
    private renderLibrary(): void {
        const list = this.get("message-library");
        list.replaceChildren();
        const query =
            this.get<HTMLInputElement>("message-library-search").value.toLocaleLowerCase();
        for (const kind of ["draft", "template"]) {
            const heading = document.createElement("h2");
            heading.textContent = kind === "draft" ? "Shared drafts" : "Saved templates";
            heading.className = "font-bold";
            list.appendChild(heading);
            const matches = this.docs.filter(
                (item) =>
                    item.kind === kind &&
                    (item.name + " " + item.category + " " + item.subject)
                        .toLocaleLowerCase()
                        .includes(query),
            );
            if (!matches.length) {
                const empty = document.createElement("p");
                empty.className = "of-help";
                empty.textContent = "No matching " + kind + "s.";
                list.appendChild(empty);
            }
            for (const item of matches) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "button ~neutral @low full-width";
                button.textContent = item.name + (item.category ? " · " + item.category : "");
                button.onclick = () => this.withDiscard(() => this.edit(item));
                list.appendChild(button);
            }
        }
    }
    // Render quietly whenever the content changes, so the preview beside the editor never sits blank.
    private schedulePreview(delay = 0): void {
        window.clearTimeout(this.previewTimer);
        const value = this.value();
        if (!value.subject.trim() && !value.message.trim()) {
            this.previewGeneration++;
            this.showPreview("", "");
            return;
        }
        this.previewTimer = window.setTimeout(() => void this.preview(true), delay);
    }
    private showPreview(subject: string, html: string): void {
        const frame = this.get<HTMLIFrameElement>("message-preview");
        this.get("message-preview-subject").textContent = subject;
        if (html) frame.srcdoc = html;
        else frame.removeAttribute("srcdoc");
        frame.hidden = !html;
        this.get("message-preview-empty").hidden = !!html;
    }
    private async preview(quiet = false): Promise<void> {
        window.clearTimeout(this.previewTimer);
        const generation = ++this.previewGeneration;
        const value = this.value();
        if (!quiet) this.message("Rendering preview…");
        try {
            const result = await documentRequest("POST", "/messages/preview", {
                subject: value.subject,
                message: value.message,
                user_id: this.get<HTMLSelectElement>("message-preview-recipient").value,
            });
            if (generation !== this.previewGeneration) return;
            this.showPreview(result.subject, result.html || "");
            if (!quiet) this.message("Preview uses the same renderer as delivery. No message was sent.");
        } catch (error) {
            if (generation === this.previewGeneration) this.message((error as Error).message, true);
        }
    }
    private async legacyTemplates(): Promise<void> {
        const root = this.get("message-existing-templates");
        root.replaceChildren();
        for (const [path, key, label] of [
            ["/users/announce", "announcements", "Existing templates"],
            ["/users/announce-files", "files", "File templates"],
        ]) {
            try {
                const response = await documentRequest("GET", path);
                const values = response?.[key] || [];
                if (!values.length) continue;
                const heading = document.createElement("h2");
                heading.className = "font-bold";
                heading.textContent = label;
                root.appendChild(heading);
                for (const entry of values) {
                    const name = typeof entry === "string" ? entry : entry.name;
                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "button ~neutral @low full-width";
                    button.textContent = name;
                    button.onclick = () =>
                        this.withDiscard(async () => {
                            try {
                                const item = await documentRequest(
                                    "GET",
                                    (key === "files"
                                        ? "/users/announce-files/"
                                        : "/users/announce/") +
                                        encodeURIComponent(encodeURIComponent(name)),
                                );
                                this.edit(null);
                                this.setFields({
                                    name,
                                    category: label,
                                    subject: item.subject,
                                    message: item.message || item.content || "",
                                });
                                this.get<HTMLSelectElement>("message-kind").value = "template";
                                this.updateActionLabels();
                                this.dirty = true;
                                this.message(
                                    "Template loaded as a copy. Save to create a versioned template.",
                                );
                            } catch (error) {
                                this.message((error as Error).message, true);
                            }
                        });
                    root.appendChild(button);
                }
            } catch (error) {
                const warning = document.createElement("p");
                warning.className = "of-help";
                warning.textContent = label + " are unavailable. Retry refreshing.";
                root.appendChild(warning);
            }
        }
    }
    reload(callback: () => void = () => {}): void {
        void this.refresh().finally(callback);
    }
    private async refresh(): Promise<void> {
        const generation = ++this.refreshGeneration;
        try {
            const result = await documentRequest("GET", "/messages/documents");
            this.docs = result.documents || [];
            this.renderLibrary();
            await this.legacyTemplates();
            const users = await documentRequest("GET", "/users");
            if (generation !== this.refreshGeneration) return;
            const preview = this.get<HTMLSelectElement>("message-preview-recipient");
            const selected = preview.value;
            this.directory.clear();
            preview.replaceChildren(new Option("Example recipient", ""));
            for (const user of (users.users || []).sort((a,b) => a.name.localeCompare(b.name))) {
                this.directory.set(user.id,user.name);
                preview.add(new Option(user.name,user.id));
            }
            this.recipients.forEach(id => { if (!this.directory.has(id)) this.recipients.delete(id); });
            preview.value = this.directory.has(selected) ? selected : "";
            this.renderRecipients();
            this.updateReach();
        } catch (error) {
            this.message((error as Error).message, true);
        }
    }
}
