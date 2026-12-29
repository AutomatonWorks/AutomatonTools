const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { git, github } = require("./github");
const { waitForExitCode } = require("./task_wait");
const { syncVenv, venvPython } = require("./venv_setup");

const CI_WORKFLOW = "ci.yml";
const RELEASE_ANYWAY = "Release anyway";
const OPEN_RUN = "Open run";
const POLL_MS = 15 * 1000;
// a push takes a few seconds to get its run
const RUN_APPEARS_MS = 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A repo with its own CI has every push tested already; the others are tested here.
function hasCi(game) {
    return fs.existsSync(path.join(game.root, ".github", "workflows", CI_WORKFLOW));
}

// The repos beside the game that it runs on, from its path dependencies in pyproject.toml.
function siblingRepos(game) {
    const project = fs.readFileSync(path.join(game.root, "pyproject.toml"), "utf8");
    return [...project.matchAll(/path\s*=\s*"(\.\.\/[^"]+)"/g)].map((match) => path.join(game.root, match[1]));
}

async function repoDifferences(root, branch) {
    await git(root, ["fetch", "origin", branch]);
    const [behind, ahead] = (await git(root, ["rev-list", "--left-right", "--count", `origin/${branch}...HEAD`])).split(/\s+/).map(Number);
    const differences = [];
    if ((await git(root, ["status", "--porcelain"])) !== "") {
        differences.push("uncommitted changes");
    }
    if (ahead > 0) {
        differences.push(`${ahead} unpushed commit(s)`);
    }
    if (behind > 0) {
        differences.push(`${behind} commit(s) behind`);
    }
    return differences;
}

// One line per repo whose files here are not what GitHub will build.
async function localDifferences(game, branch) {
    const roots = [game.root, ...siblingRepos(game)];
    const lines = await Promise.all(roots.map(async (root) => {
        const differences = await repoDifferences(root, branch);
        return (differences.length === 0) ? null : `${path.basename(root)}: ${differences.join(", ")}`;
    }));
    return lines.filter((line) => line !== null);
}

async function askReleaseAnyway(game, reason, runUrl) {
    const buttons = (runUrl === undefined) ? [RELEASE_ANYWAY] : [RELEASE_ANYWAY, OPEN_RUN];
    const choice = await vscode.window.showWarningMessage(`${game.displayName}: ${reason}`, { modal: true }, ...buttons);
    if (choice === OPEN_RUN) {
        await vscode.env.openExternal(vscode.Uri.parse(runUrl));
    }
    return choice === RELEASE_ANYWAY;
}

async function testsPass(game) {
    if (!(await syncVenv("release", game))) {
        return false;
    }
    const task = new vscode.Task(
        { type: "automaton", action: "test", game: game.label, runId: Date.now() },
        game.folder,
        `Test ${game.displayName}`,
        "automaton",
        new vscode.ProcessExecution(venvPython(game), ["-m", "pytest", "-q"], { cwd: game.root })
    );
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true };
    if ((await waitForExitCode(await vscode.tasks.executeTask(task))) === 0) {
        return true;
    }
    return askReleaseAnyway(game, `the tests did not pass, see the "Test ${game.displayName}" terminal.`);
}

async function latestCiRun(token, repo, sha, branch) {
    const query = `head_sha=${sha}&branch=${branch}&per_page=1`;
    const answer = await github(token, "GET", `/repos/${repo.owner}/${repo.name}/actions/workflows/${CI_WORKFLOW}/runs?${query}`);
    return answer.workflow_runs[0] ?? null;
}

// The finished run, null when the commit has none, undefined when the wait was cancelled.
async function finishedCiRun(token, repo, sha, branch, title) {
    const options = { location: vscode.ProgressLocation.Notification, title, cancellable: true };
    return vscode.window.withProgress(options, async (progress, cancellation) => {
        const giveUpAt = Date.now() + RUN_APPEARS_MS;
        while (!cancellation.isCancellationRequested) {
            const run = await latestCiRun(token, repo, sha, branch);
            if ((run === null) ? (Date.now() > giveUpAt) : (run.status === "completed")) {
                return run;
            }
            progress.report({ message: (run === null) ? "no run yet" : run.status });
            await sleep(POLL_MS);
        }
        return undefined;
    });
}

async function ciPasses(game, token, repo, sha, branch) {
    const shortSha = sha.slice(0, 7);
    const run = await finishedCiRun(token, repo, sha, branch, `${game.displayName}: waiting for the CI of ${shortSha}`);
    if (run === undefined) {
        return false;
    }
    if (run === null) {
        return askReleaseAnyway(game, `${shortSha} has no CI run.`);
    }
    return (run.conclusion === "success") || askReleaseAnyway(game, `the CI of ${shortSha} ended in ${run.conclusion}.`, run.html_url);
}

module.exports = { hasCi, localDifferences, testsPass, ciPasses };
