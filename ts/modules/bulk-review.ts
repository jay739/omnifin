import { Modal } from "./modal.js";
import { documentRequest } from "./messages-workspace.js";
declare var window: GlobalWindow;
interface Operation {
    action: string;
    operation: string;
    users: string[];
    details?: string;
}
let root: HTMLElement | null = null,
    modal: Modal | null = null,
    resolveReview: ((accepted: boolean) => void) | null = null,
    generation = 0;
function ensure(): void {
    if (root) return;
    root = document.createElement("div");
    root.id = "of-operation-review";
    root.className = "modal";
    root.innerHTML =
        '<section class="card mx-auto my-[5%] w-11/12 max-w-3xl flex flex-col gap-3"><h2 class="heading" id="operation-review-title">Review operation</h2><p data-review-details></p><p data-review-status role="status" aria-live="polite"></p><div class="overflow-x-auto"><table class="table"><thead><tr><th scope="col">Account</th><th scope="col">Notification routes</th></tr></thead><tbody></tbody></table></div><label data-review-warning hidden><input type="checkbox"> I understand that accounts without a notification route cannot receive this message.</label><div class="of-toolbar"><button type="button" class="button ~neutral @low" data-review-cancel>Go back</button><button type="button" class="button ~urge @low" data-review-confirm disabled>Confirm operation</button></div></section>';
    document.body.appendChild(root);
    modal = new Modal(root);
    modal.onclose = () => {
        resolveReview?.(false);
        resolveReview = null;
        generation++;
    };
    root.querySelector<HTMLButtonElement>("[data-review-cancel]").onclick = () => modal.close();
}
export async function reviewOperation(operation: Operation): Promise<boolean> {
    ensure();
    resolveReview?.(false);
    const current = ++generation;
    const decision = new Promise<boolean>((resolve) => (resolveReview = resolve));
    root.querySelector<HTMLElement>("#operation-review-title").textContent = operation.action;
    root.querySelector<HTMLElement>("[data-review-details]").textContent =
        operation.details || "Review the selected accounts before continuing.";
    const status = root.querySelector<HTMLElement>("[data-review-status]"),
        confirm = root.querySelector<HTMLButtonElement>("[data-review-confirm]"),
        warning = root.querySelector<HTMLElement>("[data-review-warning]"),
        acknowledge = warning.querySelector<HTMLInputElement>("input");
    confirm.disabled = true;
    warning.hidden = true;
    acknowledge.checked = false;
    root.querySelector("tbody").replaceChildren();
    status.textContent = "Checking selected accounts…";
    modal.show();
    try {
        const result = await documentRequest("POST", "/users/operation-review", {
            users: operation.users,
            operation: operation.operation,
        });
        if (current !== generation) return decision;
        for (const recipient of result.recipients) {
            const row = document.createElement("tr");
            const name = document.createElement("td");
            name.textContent = recipient.name;
            const routes = document.createElement("td");
            routes.textContent = recipient.channels.length
                ? recipient.channels.join(", ")
                : "No notification route";
            row.append(name, routes);
            root.querySelector("tbody").appendChild(row);
        }
        status.textContent =
            result.count +
            " selected. " +
            result.reachable +
            " have notification routes; " +
            result.unreachable +
            " do not. " +
            result.note;
        warning.hidden = operation.operation !== "announcement" || result.unreachable === 0;
        const update = () => (confirm.disabled = !warning.hidden && !acknowledge.checked);
        acknowledge.onchange = update;
        update();
        confirm.textContent = operation.action;
        confirm.onclick = () => {
            if (confirm.disabled) return;
            const resolve = resolveReview;
            resolveReview = null;
            modal.close();
            resolve?.(true);
        };
    } catch (error) {
        status.textContent = (error as Error).message;
        status.setAttribute("role", "alert");
    }
    return decision;
}
const configured = new WeakMap<HTMLFormElement, Operation>();
function signature(form: HTMLFormElement): string {
    return JSON.stringify(
        Array.from(
            form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
                "input,select,textarea",
            ),
        ).map((field) => ({
            id: field.id,
            value: field.value,
            checked: (field as HTMLInputElement).checked,
            selected:
                "selectedOptions" in field
                    ? Array.from(field.selectedOptions).map((option) => option.value)
                    : undefined,
        })),
    );
}
export function configureBulkReview(form: HTMLFormElement, operation: Operation): void {
    const installed = configured.has(form);
    configured.set(form, { ...operation, users: [...operation.users] });
    if (installed) return;
    let authorized = false,
        reviewing = false;
    form.addEventListener(
        "submit",
        (event) => {
            if (form.dataset.reviewBypass === "true") return;
            if (form.dataset.deliveryId) {
                event.preventDefault();
                event.stopImmediatePropagation();
                window.notifications.customError(
                    "deliveryRecorded",
                    "This delivery was already attempted. Open its recorded outcomes before retrying.",
                );
                return;
            }
            if (authorized || form.dataset.reviewBypass === "true") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (reviewing) return;
            const configuration = configured.get(form);
            const snapshot = signature(form);
            const schedule = form.querySelector<HTMLInputElement>("#announce-schedule-at")?.value;
            const action = schedule ? "Schedule announcement" : configuration.action;
            const details = [
                configuration.details,
                form.querySelector<HTMLElement>(".heading")?.textContent,
                form.querySelector<HTMLInputElement>("#announce-subject")?.value,
                schedule
                    ? "Send at " +
                      new Date(schedule).toLocaleString(undefined, { timeZoneName: "short" })
                    : "",
            ]
                .filter(Boolean)
                .join(" · ");
            reviewing = true;
            void reviewOperation({ ...configuration, action, details })
                .then((accepted) => {
                    if (!accepted) return;
                    if (signature(form) !== snapshot) {
                        window.notifications.customError(
                            "reviewChanged",
                            "The operation changed during review. Review it again before continuing.",
                        );
                        return;
                    }
                    authorized = true;
                    try {
                        form.requestSubmit();
                    } finally {
                        authorized = false;
                    }
                })
                .finally(() => (reviewing = false));
        },
        true,
    );
}
