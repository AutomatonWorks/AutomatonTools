const vscode = require("vscode");
const fs = require("fs");
const path = require("path");

// A project with its own deploy.py deploys from this machine, so its local commits go; a project without one deploys
// on the server, from the automaton.deployTargets entry for its folder.
function deployScript(root) {
    const script = path.join(root, "deploy.py");
    return fs.existsSync(script) ? script : null;
}

// automaton.deployTargets maps a project folder to the SSH destination and the command that deploys it there.
function deployTarget(folder) {
    const targets = vscode.workspace.getConfiguration("automaton").get("deployTargets") || {};
    const key = Object.keys(targets).find((name) => name.toLowerCase() === folder.toLowerCase());
    if (key === undefined) {
        return null;
    }
    const target = targets[key];
    if ((typeof target.ssh !== "string") || (target.ssh === "") || (typeof target.command !== "string") || (target.command === "")) {
        return null;
    }
    return { ssh: target.ssh, command: target.command };
}

function canDeploy(root, folder) {
    return (deployScript(root) !== null) || (deployTarget(folder) !== null);
}

module.exports = { canDeploy, deployScript, deployTarget };
