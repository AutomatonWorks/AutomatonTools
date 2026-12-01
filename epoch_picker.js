const vscode = require("vscode");
const { formatLocal, formatEditable, parseEditable, HOUR, DAY } = require("./epoch_format");

const EDIT_EPOCH_COMMAND = "automaton.editEpoch";
const WEEK = 7 * DAY;

const PRESETS = [
    { label: "Now", apply: () => Math.floor(Date.now() / 1000) },
    { label: "+1 hour", apply: (epoch) => epoch + HOUR },
    { label: "-1 hour", apply: (epoch) => epoch - HOUR },
    { label: "+1 day", apply: (epoch) => epoch + DAY },
    { label: "-1 day", apply: (epoch) => epoch - DAY },
    { label: "+1 week", apply: (epoch) => epoch + WEEK },
    { label: "-1 week", apply: (epoch) => epoch - WEEK },
];

async function askDateTime(epoch) {
    const typed = await vscode.window.showInputBox({
        title: `Change ${epoch}`,
        prompt: "Local date and time: YYYY-MM-DD HH:MM, seconds optional",
        value: formatEditable(epoch),
        validateInput: (text) => (parseEditable(text) === null) ? "Not a valid local date and time" : null,
    });
    return (typed === undefined) ? null : parseEditable(typed);
}

async function pickNewEpoch(epoch) {
    const custom = { label: "$(edit) Date and time...", custom: true };
    const presets = PRESETS.map((preset) => ({ label: preset.label, description: formatLocal(preset.apply(epoch)), preset }));
    const chosen = await vscode.window.showQuickPick([custom, ...presets], {
        title: `${formatLocal(epoch)} (${epoch})`,
        placeHolder: "Pick the new time",
    });
    if (chosen === undefined) {
        return null;
    }
    if (chosen.custom) {
        return askDateTime(epoch);
    }
    return chosen.preset.apply(epoch);
}

// target is a plain object ({ uri, line, character, text }) because it travels through hint and hover command links.
async function editEpoch(target) {
    const uri = vscode.Uri.parse(target.uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const range = new vscode.Range(target.line, target.character, target.line, target.character + target.text.length);
    const stillThere = () => document.getText(range) === target.text;
    if (!stillThere()) {
        vscode.window.showWarningMessage("That time changed since it was clicked, click it again.");
        return;
    }
    const epoch = Number(target.text);
    const newEpoch = await pickNewEpoch(epoch);
    if ((newEpoch === null) || (newEpoch === epoch)) {
        return;
    }
    if (!stillThere()) {
        vscode.window.showWarningMessage("The file changed while picking, nothing was written.");
        return;
    }
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, range, String(newEpoch));
    await vscode.workspace.applyEdit(edit);
}

function registerEpochPicker(context) {
    context.subscriptions.push(vscode.commands.registerCommand(EDIT_EPOCH_COMMAND, editEpoch));
}

module.exports = { EDIT_EPOCH_COMMAND, registerEpochPicker };
