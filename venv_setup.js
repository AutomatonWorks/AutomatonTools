const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { deployScript } = require("./deploy_targets");
const { waitForExitCode } = require("./task_wait");

const SETUP_SCRIPT = path.join(__dirname, "setup_venv.py");

// Compile and Deploy starts compile and deploy together; both must wait on one sync instead of syncing twice.
const pendingSyncs = new Map();

function venvPython(game) {
    return path.join(game.root, ".venv", "Scripts", "python.exe");
}

// build.py and deploy.py re-run themselves inside the .venv, so they need it as much as Run does. A release runs the tests.
function needsVenv(action, game) {
    return (action === "run") || (action === "compile") || (action === "release") || ((action === "deploy") && (deployScript(game.root) !== null));
}

async function runSyncTask(game) {
    const pythonPath = vscode.workspace.getConfiguration("automaton").get("pythonPath");
    const task = new vscode.Task(
        { type: "automaton", action: "syncvenv", game: game.label, runId: Date.now() },
        game.folder,
        `Sync .venv ${game.displayName}`,
        "automaton",
        new vscode.ProcessExecution(pythonPath, [SETUP_SCRIPT], { cwd: game.root })
    );
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true };
    const exitCode = await waitForExitCode(await vscode.tasks.executeTask(task));
    return (exitCode === 0) && fs.existsSync(venvPython(game));
}

// Syncs the .venv with uv.lock before every action that runs from it; returns false, and says so, when that fails.
async function syncVenv(action, game) {
    if (!needsVenv(action, game)) {
        return true;
    }
    if (!pendingSyncs.has(game.root)) {
        const sync = runSyncTask(game).finally(() => pendingSyncs.delete(game.root));
        pendingSyncs.set(game.root, sync);
    }
    const ready = await pendingSyncs.get(game.root);
    if (!ready) {
        vscode.window.showErrorMessage(`${game.displayName}: syncing the .venv failed, see the "Sync .venv" terminal.`);
    }
    return ready;
}

module.exports = { syncVenv, venvPython };
