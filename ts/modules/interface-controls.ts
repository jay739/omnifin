export function enhanceControls(root: ParentNode = document): void {
    const controls = <T extends HTMLElement>(selector: string): T[] => [
        ...(root instanceof window.HTMLElement && root.matches(selector) ? [root as T] : []),
        ...Array.from(root.querySelectorAll<T>(selector)),
    ];
    controls<HTMLElement>("span.button").forEach((control) => {
        if (control.dataset.keyboardControl) return;
        control.dataset.keyboardControl = "true";
        control.setAttribute("role", "button");
        control.tabIndex = 0;
        control.addEventListener("keydown", (event) => {
            if (
                (event.key === "Enter" || event.key === " ") &&
                !control.hasAttribute("disabled") &&
                control.getAttribute("aria-disabled") !== "true"
            ) {
                event.preventDefault();
                control.click();
            }
        });
    });
    controls<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        "input,select,textarea",
    ).forEach((field) => {
        if (!field.name && field.id) field.name = field.id;
        if (
            field instanceof window.HTMLInputElement &&
            ["hidden", "submit", "button", "checkbox", "radio"].includes(field.type)
        )
            return;
        if (
            !field.labels?.length &&
            !field.hasAttribute("aria-label") &&
            !field.hasAttribute("aria-labelledby") &&
            field.getAttribute("placeholder")
        )
            field.setAttribute("aria-label", field.getAttribute("placeholder"));
    });
    controls<HTMLElement>("button,a.button").forEach((control) => {
        if (
            !control.textContent.trim() &&
            !control.hasAttribute("aria-label") &&
            control.getAttribute("title")
        )
            control.setAttribute("aria-label", control.getAttribute("title"));
    });
}
export function watchControls(): void {
    enhanceControls();
    new MutationObserver((changes) => {
        for (const change of changes) {
            for (const node of Array.from(change.addedNodes)) {
                if (node instanceof window.HTMLElement) enhanceControls(node);
            }
        }
    }).observe(document.body, { subtree: true, childList: true });
}
