const vscode = require("vscode");

function waitForExitCode(execution) {
    return new Promise((resolve) => {
        const subscription = vscode.tasks.onDidEndTaskProcess((event) => {
            if (event.execution === execution) {
                subscription.dispose();
                resolve(event.exitCode);
            }
        });
    });
}

function waitForEnd(execution) {
    return new Promise((resolve) => {
        const subscription = vscode.tasks.onDidEndTask((event) => {
            if (event.execution === execution) {
                subscription.dispose();
                resolve();
            }
        });
    });
}

module.exports = { waitForExitCode, waitForEnd };
