const vscode = require("vscode");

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

module.exports = { deployTarget };
