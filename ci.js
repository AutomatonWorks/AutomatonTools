const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { CiTerminal, JOB_ID } = require("./ci_terminal");
const { automatonCiProjects: projects, automatonCiDependencies: dependencies } = require("./package.json");

const STORAGE = "automaton.ci.jobs";
const SUITES = ["All", "Python", "Web", "E2E", "Smoke"];
const FINISHED = new Set(["passed", "failed", "cancelled", "interrupted"]);

function workspaceRoot() {
    const roots = new Set();
    for (const folder of vscode.workspace.workspaceFolders || []) {
        if (folder.uri.scheme !== "file") {
            continue;
        }
        const directory = folder.uri.fsPath;
        for (const root of [directory, path.dirname(directory), path.resolve(directory, "../..")]) {
            if (fs.existsSync(path.join(root, ".tools", "ci.py")) &&
                fs.existsSync(path.join(root, "AutomatonWorks"))) {
                roots.add(root);
            }
        }
    }
    return roots.size === 1 ? [...roots][0] : null;
}

function available(root) {
    return Object.entries(projects).filter(([, repo]) =>
        fs.existsSync(path.join(root, "AutomatonWorks", repo, "pyproject.toml"))
    ).map(([name]) => name);
}

function withDependencies(selected) {
    const ordered = new Set();
    function include(name) {
        if (!ordered.has(name)) {
            (dependencies[name] || []).forEach(include);
            ordered.add(name);
        }
    }
    selected.forEach(include);
    return [...ordered];
}

function counts(items) {
    const totals = new Map();
    for (const { state } of items) {
        totals.set(state, (totals.get(state) || 0) + 1);
    }
    return [...totals].map(([state, count]) => count + " " + state).join(" | ");
}

class CiSession {
    constructor(context) {
        this.context = context;
        this.jobs = new Map();
        this.batches = new Set();
        this.upload = Promise.resolve();
        this.bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
        this.bar.command = "automaton.ci.status";
        this.bar.name = "Automaton CI";
        context.subscriptions.push(this, this.bar);
    }

    enqueue(send) {
        // Packaging all working trees at once would put the load back on the developer's PC.
        const pending = this.upload.then(send);
        this.upload = pending.catch(() => {});
        return pending;
    }

    save() {
        const active = [...this.jobs.values()].filter((item) => item.id && !FINISHED.has(item.state));
        return this.context.workspaceState.update(STORAGE, active.map(({ name, suite, id, root }) =>
            ({ name, suite, id, root })));
    }

    refresh() {
        const items = [...this.jobs.values()];
        this.bar.text = "$(beaker) CI" + (items.length ? " " + counts(items) : "");
        this.bar.tooltip = items.map((item) => item.name + " - " + item.state).join("\n") || "Select CI projects";
        if (items.length || workspaceRoot()) {
            this.bar.show();
        } else {
            this.bar.hide();
        }
    }

    async select(which, only = false) {
        const root = workspaceRoot();
        if (!root || !vscode.workspace.isTrusted) {
            vscode.window.showErrorMessage("Open one trusted AutomatonWorks workspace with .tools/ci.py.");
            return;
        }
        const names = available(root);
        let selected = which === "all" ? names : [which];
        if (which === "select") {
            selected = await vscode.window.showQuickPick(names, {
                canPickMany: true, placeHolder: "Queue saved changes on Hydro, including dependency suites",
            });
        }
        if (!selected?.length) {
            return;
        }
        if (!only) {
            selected = withDependencies(selected);
        }
        const missing = selected.find((name) => !names.includes(name));
        if (missing) {
            vscode.window.showErrorMessage("Missing project: " + projects[missing]);
            return;
        }
        let suite = "All";
        if (selected.includes("Manager") && (which !== "all")) {
            suite = await vscode.window.showQuickPick(SUITES, { placeHolder: "Manager checks on Hydro" });
            if (!suite) {
                return;
            }
        }
        this.start(selected.map((name) => ({ name, root, suite: name === "Manager" ? suite.toLowerCase() : null })));
    }

    start(requests) {
        const batch = [];
        const fresh = [];
        for (const request of requests) {
            const previous = this.jobs.get(request.name);
            if (previous && !FINISHED.has(previous.state)) {
                batch.push(previous);
                if (previous.state === "disconnected") {
                    this.launch(previous);
                }
                continue;
            }
            const item = { ...request, repo: projects[request.name], state: "pending" };
            this.jobs.set(item.name, item);
            batch.push(item);
            fresh.push(item);
        }
        if (!fresh.length) {
            if (batch.length) {
                this.focus(batch[batch.length - 1]);
            }
            return;
        }
        this.batches.add(batch);
        for (const item of fresh) {
            this.launch(item);
        }
        this.refresh();
    }

    async launch(item) {
        const terminal = new CiTerminal(item, this);
        item.terminal = terminal;
        item.state = item.id ? "connecting" : "pending";
        const definition = { type: "automaton-ci", project: item.repo };
        const task = new vscode.Task(definition, vscode.TaskScope.Workspace, "CI " + item.name, "Automaton",
            new vscode.CustomExecution(async () => terminal));
        task.presentationOptions = {
            reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated,
            clear: true, focus: false, showReuseMessage: false,
        };
        try {
            await vscode.tasks.executeTask(task);
        } catch (error) {
            terminal.problem(error);
            vscode.window.showErrorMessage(error.message);
        }
    }

    finished(item, state) {
        item.state = state;
        this.save();
        this.refresh();
        if (state === "disconnected") {
            vscode.window.showWarningMessage("Lost contact with " + item.name + " job " + item.id, "Reconnect")
                .then((choice) => { if (choice) { this.focus(item); } });
        }
        for (const batch of this.batches) {
            if (!batch.every((entry) => FINISHED.has(entry.state))) {
                continue;
            }
            this.batches.delete(batch);
            const message = "CI " + counts(batch);
            const errors = batch.filter((entry) => ["failed", "interrupted"].includes(entry.state));
            if (errors.length) {
                vscode.window.showErrorMessage(message + " (" + errors.map((entry) => entry.name).join(", ") + ")");
            } else {
                vscode.window.showInformationMessage(message);
            }
        }
    }

    focus(item) {
        if (item.state === "disconnected") {
            this.launch(item);
            return;
        }
        const label = "CI " + item.name;
        const terminal = vscode.window.terminals.find((entry) => entry.name.endsWith(label));
        if (terminal) {
            terminal.show();
        } else if (item.id && FINISHED.has(item.state)) {
            this.launch(item);
        } else {
            vscode.commands.executeCommand("workbench.action.tasks.showTasks");
        }
    }

    async status() {
        if (!this.jobs.size) {
            return this.select("select");
        }
        const list = [...this.jobs.values()].map((item) => ({
            label: item.name, description: [item.suite, item.state, item.id].filter(Boolean).join("  "), item,
        }));
        const choice = await vscode.window.showQuickPick(list, { placeHolder: "Open CI terminal or reconnect" });
        if (choice) {
            this.focus(choice.item);
        }
    }

    cancelAll() {
        for (const item of this.jobs.values()) {
            if (item.state === "disconnected") {
                item.terminal = new CiTerminal(item, this);
                item.terminal.cancel();
            } else if (!FINISHED.has(item.state)) {
                item.terminal.cancel();
            }
        }
    }

    restore() {
        const root = workspaceRoot();
        if (root && vscode.workspace.isTrusted) {
            const saved = this.context.workspaceState.get(STORAGE, []);
            this.start(saved.filter((item) => item && (item.root === root) && Object.hasOwn(projects, item.name) &&
                typeof item.id === "string" && JOB_ID.test(item.id)));
        }
        this.refresh();
    }

    dispose() {
        this.disposed = true;
        for (const item of this.jobs.values()) {
            item.terminal.reader?.kill();
        }
    }
}

function registerCi(context) {
    const session = new CiSession(context);
    function register(name, fn) {
        context.subscriptions.push(vscode.commands.registerCommand("automaton.ci." + name, fn));
    }
    for (const name of [...Object.keys(projects), "all", "select"]) {
        register(name.toLowerCase(), () => session.select(name));
    }
    for (const name of Object.keys(dependencies)) {
        register(name.toLowerCase() + ".only", () => session.select(name, true));
    }
    register("status", () => session.status());
    register("cancelAll", () => session.cancelAll());
    context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => session.restore()));
    session.restore();
}

module.exports = { registerCi };
