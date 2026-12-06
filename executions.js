const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { canDeploy, deployScript, deployTarget } = require("./deploy_targets");

function venvPython(game) {
    return path.join(game.root, ".venv", "Scripts", "python.exe");
}

function missingPrerequisite(action, game) {
    if ((action === "run") && !fs.existsSync(venvPython(game))) {
        return `${game.displayName}: ${venvPython(game)} not found, create the .venv first (python -m uv sync).`;
    }
    if ((action === "deploy") && deployScript(game.root) && !fs.existsSync(venvPython(game))) {
        return `${game.displayName}: ${venvPython(game)} not found, create the .venv first (python -m uv sync).`;
    }
    if ((action === "deploy") && !canDeploy(game.root, game.label)) {
        return `${game.displayName} has no deploy.py and no entry in Automaton: Deploy Targets.`;
    }
    return null;
}

// build.py re-executes itself inside the project's .venv, so any Python can start it.
function buildExecution(action, game, unattended) {
    if (action === "run") {
        return new vscode.ProcessExecution(venvPython(game), [path.join(game.root, "run.py")], { cwd: game.root });
    }
    if ((action === "deploy") && deployScript(game.root)) {
        return new vscode.ProcessExecution(venvPython(game), [deployScript(game.root)], { cwd: game.root });
    }
    if (action === "deploy") {
        const target = deployTarget(game.label);
        // BatchMode: a missing key fails at once instead of waiting on a password prompt nobody sees
        return new vscode.ProcessExecution("ssh", ["-o", "BatchMode=yes", target.ssh, target.command], { cwd: game.root });
    }
    const pythonPath = vscode.workspace.getConfiguration("automaton").get("pythonPath");
    const buildArgs = [path.join(game.root, "build.py")];
    if (unattended) {
        buildArgs.push("--no-prompt");
    }
    return new vscode.ProcessExecution(pythonPath, buildArgs, { cwd: game.root });
}

module.exports = { buildExecution, missingPrerequisite };
