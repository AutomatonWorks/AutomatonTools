const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { deployScript } = require("./deploy_targets");
const { waitForExitCode } = require("./task_wait");

const SETUP_SCRIPT = path.join(__dirname, "setup_venv.py");

// Compile and Deploy starts compile and deploy together; both must wait on one setup instead of syncing twice.
const pendingSetups = new Map();

function venvPython(game) {
    return path.join(game.root, ".venv", "Scripts", "python.exe");
}

// build.py and deploy.py re-run themselves inside the .venv, so they need it as much as Run does.
function needsVenv(action, game) {
    return (action === "run") || (action === "compile") || ((action === "deploy") && (deployScript(game.root) !== null));
}

async function runSetupTask(game) {
    const pythonPath = vscode.workspace.getConfiguration("automaton").get("pythonPath");
    const task = new vscode.Task(
        { type: "automaton", action: "setupvenv", game: game.label, runId: Date.now() },
        game.folder,
        `Set up .venv ${game.displayName}`,
        "automaton",
        new vscode.ProcessExecution(pythonPath, [SETUP_SCRIPT], { cwd: game.root })
    );
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true };
    const exitCode = await waitForExitCode(await vscode.tasks.executeTask(task));
    return (exitCode === 0) && fs.existsSync(venvPython(game));
}

// Returns false when the .venv is still missing after the setup, and says so.
async function ensureVenv(action, game) {
    if (!needsVenv(action, game) || fs.existsSync(venvPython(game))) {
        return true;
    }
    if (!pendingSetups.has(game.root)) {
        const setup = runSetupTask(game).finally(() => pendingSetups.delete(game.root));
        pendingSetups.set(game.root, setup);
    }
    const ready = await pendingSetups.get(game.root);
    if (!ready) {
        vscode.window.showErrorMessage(`${game.displayName}: setting up the .venv failed, see the "Set up .venv" terminal.`);
    }
    return ready;
}

module.exports = { ensureVenv, venvPython };
