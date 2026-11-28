export class Workspace implements AsTab {
    constructor(
        readonly tabName: string,
        readonly pagePath: string,
        private loader: () => void = () => {},
    ) {}
    reload = (callback: () => void = () => {}): void => {
        this.loader();
        callback();
    };
}
