const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { findGames } = require("./projects");
const { venvPython, ensureVenv } = require("./venv_setup");

const TOOLS_FOLDER = "internal-tools";
const E2E_FOLDER = "res_e2e";
const REPORT_POLL_MS = 10000;
const REPORT_TIMEOUT_MS = 4 * 60 * 60 * 1000;

function e2eRoot() {
    const tools = (vscode.workspace.workspaceFolders || [])
        .find((folder) => path.basename(folder.uri.fsPath).toLowerCase() === TOOLS_FOLDER);
    return tools ? path.join(tools.uri.fsPath, E2E_FOLDER) : null;
}

// routes/__init__.py maps each route id to its module: {"zzz": "routes.zzz"}
function routeIds(root) {
    const source = fs.readFileSync(path.join(root, "routes", "__init__.py"), "utf8");
    return [...source.matchAll(/"(\w+)":\s*"routes\.\w+"/g)].map((match) => match[1]);
}

// run.py lists every size it knows in ALL_SIZES, the reference first
function knownSizes(root) {
    const match = /^ALL_SIZES\s*=\s*\[([^\]]*)\]/m.exec(fs.readFileSync(path.join(root, "run.py"), "utf8"));
    return match ? [...match[1].matchAll(/"(\d+x\d+)"/g)].map((size) => size[1]) : [];
}

// A route id names the game folder it drives: "zzz" -> ZZZ-Automaton
function gamesWithRoutes(root) {
    const ids = routeIds(root);
    return findGames()
        .map((game) => ({ game, id: ids.find((id) => game.label.toLowerCase().startsWith(`${id}-`)) }))
        .filter((entry) => entry.id !== undefined);
}

async function pickGame(entries) {
    if (entries.length === 1) {
        return entries[0];
    }
    const items = entries.map((entry) => ({ label: entry.game.displayName, entry }));
    const chosen = await vscode.window.showQuickPick(items, { placeHolder: "Game to test" });
    return chosen ? chosen.entry : null;
}

async function pickSizes(root) {
    const items = knownSizes(root).map((size, index) => ({
        label: size,
        description: (index === 0) ? "reference" : "",
        picked: true,
    }));
    const chosen = await vscode.window.showQuickPick(items, {
        canPickMany: true,
        placeHolder: "Resolutions to test (sizes bigger than the primary monitor are skipped)",
    });
    return (chosen && (chosen.length > 0)) ? chosen.map((item) => item.label) : null;
}

function newestRunAfter(runsDir, startedAt) {
    if (!fs.existsSync(runsDir)) {
        return null;
    }
    const runs = fs.readdirSync(runsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(runsDir, entry.name))
        .filter((folder) => fs.statSync(folder).birthtimeMs >= startedAt)
        .sort();
    return (runs.length > 0) ? runs[runs.length - 1] : null;
}

// run.py relaunches itself elevated in its own window, so the task ends at once; the report is the real end.
function watchForReport(root, startedAt) {
    const runsDir = path.join(root, "runs");
    const timer = setInterval(async () => {
        const run = newestRunAfter(runsDir, startedAt);
        const report = (run !== null) ? path.join(run, "report.html") : null;
        if ((report !== null) && fs.existsSync(report)) {
            clearInterval(timer);
            const choice = await vscode.window.showInformationMessage("Resolution test finished.", "Open report");
            if (choice === "Open report") {
                await vscode.env.openExternal(vscode.Uri.file(report));
            }
            return;
        }
        // run.py writes last_error.txt when it dies before the report
        const lastError = path.join(runsDir, "last_error.txt");
        if (fs.existsSync(lastError) && (fs.statSync(lastError).mtimeMs >= startedAt)) {
            clearInterval(timer);
            const choice = await vscode.window.showErrorMessage("Resolution test stopped with an error.", "Open error");
            if (choice === "Open error") {
                await vscode.window.showTextDocument(vscode.Uri.file(lastError));
            }
            return;
        }
        if ((Date.now() - startedAt) > REPORT_TIMEOUT_MS) {
            clearInterval(timer);
        }
    }, REPORT_POLL_MS);
}

async function resolutionTest() {
    const root = e2eRoot();
    if ((root === null) || !fs.existsSync(path.join(root, "run.py"))) {
        vscode.window.showErrorMessage(`Resolution test needs the ${TOOLS_FOLDER} folder (with ${E2E_FOLDER}) in this workspace.`);
        return;
    }
    const entries = gamesWithRoutes(root);
    if (entries.length === 0) {
        vscode.window.showErrorMessage("No game in this workspace has a resolution test route.");
        return;
    }
    const entry = await pickGame(entries);
    if (entry === null) {
        return;
    }
    const sizes = await pickSizes(root);
    if ((sizes === null) || !(await ensureVenv("run", entry.game))) {
        return;
    }
    const args = [path.join(root, "run.py"), "--game", entry.id, "--res", sizes.join(",")];
    const task = new vscode.Task(
        { type: "automaton", action: "resolutionTest", game: entry.game.label, runId: Date.now() },
        entry.game.folder,
        `Resolution test ${entry.game.displayName}`,
        "automaton",
        new vscode.ProcessExecution(venvPython(entry.game), args, { cwd: entry.game.root })
    );
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Shared, clear: true };
    const startedAt = Date.now();
    await vscode.tasks.executeTask(task);
    watchForReport(root, startedAt);
}

function registerResolutionTest(context) {
    context.subscriptions.push(vscode.commands.registerCommand("automaton.resolutionTest", resolutionTest));
}

module.exports = { registerResolutionTest };
