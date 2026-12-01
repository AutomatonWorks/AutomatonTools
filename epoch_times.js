const vscode = require("vscode");
const { formatLocal, formatUtc, formatRelative } = require("./epoch_format");
const { EDIT_EPOCH_COMMAND, registerEpochPicker } = require("./epoch_picker");

// Workspace folders whose files carry epoch seconds (the published calendars).
const EPOCH_FOLDERS = ["API"];
const YEARS_AROUND_NOW = 5;
const EPOCH_PATTERN = /(?<![\w.])\d{10}(?![\w.])/g;

function inEpochFolder(document) {
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    return (folder !== undefined) && EPOCH_FOLDERS.includes(folder.name);
}

function epochBounds() {
    const earliest = new Date();
    earliest.setFullYear(earliest.getFullYear() - YEARS_AROUND_NOW);
    const latest = new Date();
    latest.setFullYear(latest.getFullYear() + YEARS_AROUND_NOW);
    return { earliest: earliest.getTime() / 1000, latest: latest.getTime() / 1000 };
}

function epochsInLine(document, line, bounds) {
    const found = [];
    for (const match of document.lineAt(line).text.matchAll(EPOCH_PATTERN)) {
        const epoch = Number(match[0]);
        if ((epoch >= bounds.earliest) && (epoch <= bounds.latest)) {
            found.push({ epoch, text: match[0], range: new vscode.Range(line, match.index, line, match.index + match[0].length) });
        }
    }
    return found;
}

function editTarget(document, found) {
    return { uri: document.uri.toString(), line: found.range.start.line, character: found.range.start.character, text: found.text };
}

function provideInlayHints(document, range) {
    if (!inEpochFolder(document)) {
        return [];
    }
    const bounds = epochBounds();
    const hints = [];
    for (let line = range.start.line; line <= range.end.line; line++) {
        for (const found of epochsInLine(document, line, bounds)) {
            const label = new vscode.InlayHintLabelPart(formatLocal(found.epoch));
            label.command = { title: "Change this time", command: EDIT_EPOCH_COMMAND, arguments: [editTarget(document, found)] };
            const hint = new vscode.InlayHint(found.range.start, [label]);
            hint.paddingRight = true;
            hints.push(hint);
        }
    }
    return hints;
}

function provideHover(document, position) {
    if (!inEpochFolder(document)) {
        return null;
    }
    const found = epochsInLine(document, position.line, epochBounds()).find((candidate) => candidate.range.contains(position));
    if (found === undefined) {
        return null;
    }
    const now = Date.now() / 1000;
    const editLink = `command:${EDIT_EPOCH_COMMAND}?${encodeURIComponent(JSON.stringify([editTarget(document, found)]))}`;
    const markdown = new vscode.MarkdownString();
    markdown.isTrusted = { enabledCommands: [EDIT_EPOCH_COMMAND] };
    markdown.appendMarkdown(`**Local** ${formatLocal(found.epoch)} (${formatRelative(found.epoch, now)})  \n`);
    markdown.appendMarkdown(`**UTC** ${formatUtc(found.epoch)}  \n`);
    markdown.appendMarkdown(`[Change...](${editLink})`);
    return new vscode.Hover(markdown, found.range);
}

function registerEpochTimes(context) {
    registerEpochPicker(context);
    const selector = { scheme: "file" };
    context.subscriptions.push(vscode.languages.registerInlayHintsProvider(selector, { provideInlayHints }));
    context.subscriptions.push(vscode.languages.registerHoverProvider(selector, { provideHover }));
}

module.exports = { registerEpochTimes };
