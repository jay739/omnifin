export class SidebarNavigation {
    private media = window.matchMedia("(max-width: 1023px)");
    constructor(
        private sidebar: HTMLElement,
        private toggle: HTMLButtonElement,
    ) {
        const nav = sidebar.querySelector<HTMLElement>(".of-sidebar-nav");
        const footer = sidebar.querySelector<HTMLElement>(".of-sidebar-footer");
        const adapt = () => {
            this.close();
            if (this.media.matches) nav.appendChild(footer);
            else sidebar.appendChild(footer);
        };
        this.media.addEventListener("change", adapt);
        adapt();
        toggle.addEventListener("click", () => {
            const open = toggle.getAttribute("aria-expanded") !== "true";
            sidebar.classList.toggle("nav-open", open);
            toggle.setAttribute("aria-expanded", String(open));
        });
        nav.addEventListener("click", (event) => {
            if ((event.target as HTMLElement).closest(".of-nav-item") && this.media.matches) {
                this.close();
                const main = document.querySelector<HTMLElement>("main");
                if (main) {
                    main.tabIndex = -1;
                    main.focus({ preventScroll: true });
                }
            }
        });
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
                event.preventDefault();
                this.close();
                toggle.focus();
            }
        });
        document.addEventListener("click", (event) => {
            if (!sidebar.contains(event.target as Node)) this.close();
        });
    }
    close = (): void => {
        this.sidebar.classList.remove("nav-open");
        this.toggle.setAttribute("aria-expanded", "false");
    };
}
