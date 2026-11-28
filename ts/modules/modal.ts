declare var window: GlobalWindow;

export class Modal implements Modal {
    private static active: Modal[] = [];
    private static overflow = "";
    modal: HTMLElement;
    closeButton: HTMLElement | null;
    openEvent: CustomEvent;
    closeEvent: CustomEvent;
    private _activeBeforeOpen: HTMLElement | null = null;
    private get topmost(): boolean {
        return Modal.active[Modal.active.length - 1] === this;
    }
    private controls(): HTMLElement[] {
        return Array.from(
            this.modal.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
        ).filter((element) => {
            if (element.closest("[hidden], .ui-hidden")) return false;
            for (
                let parent: HTMLElement | null = element;
                parent && parent !== this.modal;
                parent = parent.parentElement
            ) {
                const style = window.getComputedStyle(parent);
                if (style.display === "none" || style.visibility === "hidden") return false;
            }
            return true;
        });
    }
    private focusFirst = (): void => {
        (this.controls()[0] || this.modal).focus();
    };
    private containFocus = (event: FocusEvent): void => {
        if (this.topmost && !this.modal.contains(event.target as Node)) this.focusFirst();
    };
    private keydown = (event: KeyboardEvent): void => {
        if (!this.topmost || event.defaultPrevented) return;
        if (event.key === "Escape") {
            event.preventDefault();
            this.close();
            return;
        }
        if (event.key !== "Tab") return;
        const controls = this.controls();
        const index = controls.indexOf(document.activeElement as HTMLElement);
        if (!controls.length) {
            event.preventDefault();
            this.modal.focus();
        } else if (event.shiftKey && index <= 0) {
            event.preventDefault();
            controls[controls.length - 1].focus();
        } else if (!event.shiftKey && (index < 0 || index === controls.length - 1)) {
            event.preventDefault();
            controls[0].focus();
        }
    };
    constructor(modal: HTMLElement, important = false) {
        this.modal = modal;
        this.openEvent = new CustomEvent("modal-open-" + modal.id);
        this.closeEvent = new CustomEvent("modal-close-" + modal.id);
        let close = modal.querySelector<HTMLElement>(".modal-close");
        if (close && close.tagName !== "BUTTON") {
            const button = document.createElement("button");
            button.className = close.className;
            button.id = close.id;
            button.innerHTML = close.innerHTML;
            close.replaceWith(button);
            close = button;
        }
        this.closeButton = close;
        if (close) {
            close.setAttribute("type", "button");
            close.setAttribute("aria-label", close.getAttribute("aria-label") || "Close dialog");
            close.onclick = this.close;
        }
        modal.tabIndex = -1;
        if (!important)
            modal.addEventListener("click", (event) => {
                if (event.target === modal && this.topmost) this.close();
            });
    }
    close = (event?: Event, noDispatch?: boolean): void => {
        if (!Modal.active.includes(this)) return;
        event?.preventDefault();
        const before = new CustomEvent("modal-before-close-" + this.modal.id, { cancelable: true });
        if (!this.modal.dispatchEvent(before)) return;
        document.removeEventListener("keydown", this.keydown);
        document.removeEventListener("focusin", this.containFocus);
        Modal.active = Modal.active.filter((modal) => modal !== this);
        this.modal.classList.remove("block", "animate-fade-in", "animate-fade-out");
        this.modal.setAttribute("aria-hidden", "true");
        if (!Modal.active.length) document.body.style.overflow = Modal.overflow;
        const previous = this._activeBeforeOpen;
        this._activeBeforeOpen = null;
        if (previous?.isConnected) previous.focus();
        if (!noDispatch) document.dispatchEvent(this.closeEvent);
    };
    set onopen(callback: () => void) {
        document.addEventListener("modal-open-" + this.modal.id, callback);
    }
    set onclose(callback: () => void) {
        document.addEventListener("modal-close-" + this.modal.id, callback);
    }
    show = (): void => {
        if (Modal.active.includes(this)) return;
        this._activeBeforeOpen =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (!Modal.active.length) {
            Modal.overflow = document.body.style.overflow;
            document.body.style.overflow = "hidden";
        }
        Modal.active.push(this);
        this.modal.setAttribute("role", "dialog");
        this.modal.setAttribute("aria-modal", "true");
        this.modal.removeAttribute("aria-hidden");
        const heading = this.modal.querySelector<HTMLElement>(
            "h1,h2,h3,.heading,[data-dialog-title]",
        );
        if (
            heading &&
            !this.modal.hasAttribute("aria-labelledby") &&
            !this.modal.hasAttribute("aria-label")
        ) {
            heading.id ||= this.modal.id + "-title";
            this.modal.setAttribute("aria-labelledby", heading.id);
        } else if (!heading && !this.modal.hasAttribute("aria-label"))
            this.modal.setAttribute("aria-label", "Dialog");
        this.modal.classList.add("block", "animate-fade-in");
        document.addEventListener("keydown", this.keydown);
        document.addEventListener("focusin", this.containFocus);
        document.dispatchEvent(this.openEvent);
        queueMicrotask(() => {
            if (this.topmost) this.focusFirst();
        });
    };
    toggle = (): void => {
        if (Modal.active.includes(this)) this.close();
        else this.show();
    };
    asElement = (): HTMLElement => this.modal;
}
