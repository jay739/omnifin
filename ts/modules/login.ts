import {Modal} from "./modal.js";
import {toggleLoader, _post, unicodeB64Encode, formatApiFailure} from "./common.js";
import {BrowserSession, configureSession, RefreshResult} from "./session.js";

declare var window: GlobalWindow;

export class Login {
    loggedIn = false;
    private _modal: Modal;
    private _form: HTMLFormElement;
    private _url: string;
    private _endpoint: string;
    private _onLogin: (username: string, password: string) => void;
    private _logoutButton: HTMLElement = null;
    private _wall: HTMLElement;
    private _hasOpacityWall = false;
    private _session: BrowserSession;
    private _raised = false;
    private _loginAttempt = 0;
    private _originalZIndex = "";
    private _error: HTMLElement;
    private _notifications: HTMLElement | null;
    private _originalNotificationZIndex = "";

    constructor(modal: Modal, endpoint: string, appearance: string) {
        this._endpoint = endpoint;
        this._url = window.pages.Base + endpoint;
        if (!this._url.endsWith("/")) this._url += "/";
        this._modal = modal;
        if (appearance === "opaque") {
            this._hasOpacityWall = true;
            this._wall = document.createElement("div");
            this._wall.classList.add("wall");
            this._modal.asElement().parentElement.appendChild(this._wall);
        }
        this._form = modal.asElement().querySelector(".form-login") as HTMLFormElement;
        this._notifications = document.getElementById("notification-box");
        this._error = this._form.querySelector<HTMLElement>("[data-login-error]") || document.createElement("div");
        this._error.id = "login-error";
        this._error.setAttribute("data-login-error", "");
        this._error.setAttribute("role", "alert");
        this._error.className = "aside ~critical dark:~d_critical @low ui-hidden";
        this._form.querySelector("#login-password").insertAdjacentElement("afterend", this._error);
        this._form.querySelectorAll("input:not([type=submit])").forEach(input => input.setAttribute("aria-describedby", this._error.id));
        const help = this._form.querySelector<HTMLElement>("[data-login-help]") || document.createElement("p");
        help.setAttribute("data-login-help", "");
        help.className = "text-sm opacity-80";
        help.textContent = endpoint !== "/" ? "Use your Jellyfin account." : window.jellyfinLogin
            ? "Use your Jellyfin account. Local Omnifin administrator sign-in is also available when configured."
            : "Use the local Omnifin administrator account configured for this app.";
        this._form.insertBefore(help, this._form.querySelector("#login-user"));
        this._form.onsubmit = (event: SubmitEvent) => {
            event.preventDefault();
            this._clearError();
            const button = (event.target as HTMLElement).querySelector(".submit") as HTMLSpanElement;
            const username = (document.getElementById("login-user") as HTMLInputElement).value;
            const password = (document.getElementById("login-password") as HTMLInputElement).value;
            if (!username || !password) { this._showError(window.lang.notif("errorLoginBlank") || "Enter your username and password."); return; }
            toggleLoader(button);
            this.login(username, password, () => toggleLoader(button));
        };
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "button ~neutral @low full-width";
        retry.textContent = "Retry saved session";
        retry.onclick = () => { toggleLoader(retry); this.login("", "", () => toggleLoader(retry)); };
        this._form.appendChild(retry);
        this._session = new BrowserSession({
            token: () => window.token,
            refresh: async () => (await this._requestTokens(true)).result,
            install: (result) => this._install(result),
            expired: () => {
                window.token = "";
                this.loggedIn = false;
                this._removeRefresh();
                this._showLogin();
                document.dispatchEvent(new CustomEvent("session-expired", {detail: {endpoint: this._endpoint}}));
            },
            temporary: () => window.notifications.customError("sessionRenewal", "The session could not be renewed. Check the server connection and retry; your draft is still here."),
        });
        configureSession(this._session);
        this._modal.onclose = () => { if (!this.loggedIn) this._showLogin(); };
    }

    private _showLogin(): void {
        const element = this._modal.asElement();
        if (!this._raised) {
            this._originalZIndex = element.style.zIndex;
            this._originalNotificationZIndex = this._notifications?.style.zIndex || "";
        }
        this._raised = true;
        const highest = Math.max(100, ...Array.from(document.querySelectorAll<HTMLElement>(".modal")).filter(modal => modal !== element).map(modal => parseInt(window.getComputedStyle(modal).zIndex, 10) || 0));
        element.style.zIndex = String(highest + 1);
        if (this._notifications) {
            const current = parseInt(window.getComputedStyle(this._notifications).zIndex, 10) || 0;
            this._notifications.style.zIndex = String(Math.max(current, highest + 2));
        }
        this._modal.show();
    }
    private _hideLogin(): void {
        this._modal.close();
        if (this._raised) {
            this._modal.asElement().style.zIndex = this._originalZIndex;
            if (this._notifications) this._notifications.style.zIndex = this._originalNotificationZIndex;
        }
        this._raised = false;
    }

    private _clearError(): void {
        this._error.textContent = "";
        this._error.classList.add("ui-hidden");
        this._form.querySelectorAll("[aria-invalid]").forEach(input => input.removeAttribute("aria-invalid"));
    }
    private _showError(message: string, invalidCredentials = false): void {
        this._error.textContent = message;
        this._error.classList.remove("ui-hidden");
        if (invalidCredentials) this._form.querySelectorAll("input:not([type=submit])").forEach(input => input.setAttribute("aria-invalid", "true"));
        window.notifications.customError("loginError", message);
    }
    private _loginFailure(req: XMLHttpRequest): string {
        if (req.status === 401) return "Sign-in was rejected. Check your account name and password.";
        if (req.status === 403) return "This account cannot sign in here. Use an account with access to this page.";
        if (req.status === 503 && window.jellyfinLogin) return "Jellyfin is unavailable. Use your configured local Omnifin administrator account, or retry when Jellyfin is online.";
        return formatApiFailure(req, "Sign-in could not be completed. Check the server connection and retry.");
    }

    private _refreshKey = () => "omnifin_refresh_" + this._endpoint;
    private _readRefresh(): string | null { try { return localStorage.getItem(this._refreshKey()); } catch { return null; } }
    private _removeRefresh(): void { try { localStorage.removeItem(this._refreshKey()); } catch {} }
    private _install(result: Extract<RefreshResult, {kind: "ok"}>): void {
        window.token = result.token;
        if (result.refresh) { try { localStorage.setItem(this._refreshKey(), result.refresh); } catch {} }
    }
    private _requestTokens(refresh: boolean, username = "", password = ""): Promise<{req: XMLHttpRequest; result: RefreshResult}> {
        return new Promise(resolve => {
            const req = new XMLHttpRequest();
            let settled = false;
            const finish = () => {
                if (req.readyState !== 4 || settled) return;
                settled = true;
                const data = req.response;
                let result: RefreshResult = {kind: "temporary"};
                if (req.status === 200 && typeof data?.token === "string" && data.token) result = {kind: "ok", token: data.token, refresh: data.refresh};
                else if (req.status === 401 || req.status === 403) result = {kind: "expired"};
                resolve({req, result});
            };
            req.open("GET", this._url + (refresh ? "token/refresh" : "token/login"), true);
            req.responseType = "json";
            req.timeout = 15000;
            if (!refresh) req.setRequestHeader("Authorization", "Basic " + unicodeB64Encode(username + ":" + password));
            else { const stored = this._readRefresh(); if (stored) req.setRequestHeader("Authorization", "Bearer " + stored); }
            req.onreadystatechange = finish;
            req.onloadend = finish;
            req.send();
        });
    }
    bindLogout = (button: HTMLElement) => {
        this._logoutButton = button;
        button.classList.add("ui-hidden");
        button.onclick = () => _post(this._endpoint + "logout", null, (req) => {
            if (req.readyState === 4 && req.status === 200) {
                this._session.close(); window.token = ""; this._removeRefresh(); location.reload();
            }
        }, false, () => {});
    };
    get onLogin() { return this._onLogin; }
    set onLogin(callback: (username: string, password: string) => void) { this._onLogin = callback; }
    login = (username: string, password: string, run?: (state?: number) => void): void => {
        const attempt = ++this._loginAttempt;
        const refresh = username === "" && password === "";
        this._clearError();
        void this._requestTokens(refresh, username, password).then(({req, result}) => {
            if (attempt !== this._loginAttempt) { run?.(req.status); return; }
            if (result.kind === "ok") {
                this._install(result);
                this._session.activate();
                this.loggedIn = true;
                this._onLogin?.(username, password);
                if (this._hasOpacityWall) this._wall.remove();
                this._hideLogin();
                this._logoutButton?.classList.remove("ui-hidden");
            } else if (refresh) {
                if (result.kind === "expired") this._session.expire();
                else this._showLogin();
                if (run) this._showError(result.kind === "expired"
                    ? "Your saved session could not be restored. Sign in with your account name and password."
                    : "The server could not restore your saved session. Retry when the server is available, or sign in.");
            } else {
                this._showLogin();
                this._showError(this._loginFailure(req), req.status === 401 || req.status === 403);
            }
            run?.(req.status);
        }).catch(() => {
            if (attempt !== this._loginAttempt) { run?.(0); return; }
            if (!this.loggedIn) this._showLogin();
            this._showError("Sign-in could not be completed. Check the server connection and retry.");
            run?.(0);
        });
    };
}
