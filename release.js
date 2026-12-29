const vscode = require("vscode");
const { git, githubRepo, githubToken, github } = require("./github");
const { hasCi, localDifferences, testsPass, ciPasses } = require("./release_checks");

const RELEASE_WORKFLOW = "release.yml";
const RELEASE_BRANCH = "main";
const POLL_MS = 15 * 1000;

let log = null;

async function unpushedCommits(root) {
    await git(root, ["fetch", "origin", RELEASE_BRANCH]);
    return parseInt(await git(root, ["rev-list", "--count", `origin/${RELEASE_BRANCH}..HEAD`]), 10);
}

const RELEASE = "Release";
const PUSH_AND_RELEASE = "Push and Release";

async function committedVersion(game, ref) {
    return git(game.root, ["show", `${ref}:${game.codeFolder}/VERSION`]);
}

// Returns null when cancelled, otherwise whether to push first. Only main can be pushed, as that is what gets built.
async function confirmRelease(game, versions, unpushed, onReleaseBranch, differences) {
    const canPush = (unpushed > 0) && onReleaseBranch;
    const differs = canPush && (versions.local !== versions.remote);
    const shown = differs ? `v${versions.remote} (v${versions.local} with Push and Release)` : `v${versions.remote}`;
    let warning = "";
    if (canPush) {
        warning = `\n\n${unpushed} local commit(s) are not pushed: Push and Release sends them first.`;
    } else if (unpushed > 0) {
        warning = `\n\n${unpushed} local commit(s) are not on origin/${RELEASE_BRANCH} and will not be in it.`;
    }
    if (differences.length > 0) {
        warning += `\n\nThe tests here run on local files that differ from GitHub:\n${differences.join("\n")}`;
    }
    const check = hasCi(game) ? "Waits for the CI of the commit first." : "Runs the tests here first.";
    const buttons = canPush ? [PUSH_AND_RELEASE, RELEASE] : [RELEASE];
    const choice = await vscode.window.showWarningMessage(
        `Release ${game.displayName} ${shown}?`,
        { modal: true, detail: `${check} Then GitHub Actions tests and builds origin/${RELEASE_BRANCH}, then publishes the release.${warning}` },
        ...buttons
    );
    if (choice === undefined) {
        return null;
    }
    return choice === PUSH_AND_RELEASE;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function dispatchRun(token, repo) {
    const route = `/repos/${repo.owner}/${repo.name}/actions/workflows/${RELEASE_WORKFLOW}/dispatches`;
    const answer = await github(token, "POST", route, { ref: RELEASE_BRANCH, return_run_details: true });
    return { id: answer.workflow_run_id, html_url: answer.html_url, status: "queued" };
}

async function waitForRun(token, repo, run, title) {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title }, async (progress) => {
        let current = run;
        while (current.status !== "completed") {
            progress.report({ message: current.status });
            await sleep(POLL_MS);
            current = await github(token, "GET", `/repos/${repo.owner}/${repo.name}/actions/runs/${run.id}`);
        }
        return current;
    });
}

async function offerLink(show, message, label, url) {
    if ((await show(message, label)) === label) {
        await vscode.env.openExternal(vscode.Uri.parse(url));
    }
}

async function headOf(root, ref) {
    return git(root, ["rev-parse", ref]);
}

async function release(game) {
    const repo = await githubRepo(game.root);
    const onReleaseBranch = (await git(game.root, ["rev-parse", "--abbrev-ref", "HEAD"])) === RELEASE_BRANCH;
    const unpushed = await unpushedCommits(game.root);
    const versions = {
        remote: await committedVersion(game, `origin/${RELEASE_BRANCH}`),
        local: await committedVersion(game, "HEAD"),
    };
    const heads = { remote: await headOf(game.root, `origin/${RELEASE_BRANCH}`), local: await headOf(game.root, "HEAD") };
    const testedByCi = hasCi(game);
    const differences = testedByCi ? [] : await localDifferences(game, RELEASE_BRANCH);
    const pushFirst = await confirmRelease(game, versions, unpushed, onReleaseBranch, differences);
    if (pushFirst === null) {
        return null;
    }
    const sha = pushFirst ? heads.local : heads.remote;
    if (!testedByCi && !(await testsPass(game))) {
        return null;
    }
    if (pushFirst) {
        log.appendLine(`${game.displayName}: pushing ${RELEASE_BRANCH}`);
        // the confirmed commit, not one made during the tests
        await git(game.root, ["push", "origin", `${sha}:refs/heads/${RELEASE_BRANCH}`]);
    }
    const version = pushFirst ? versions.local : versions.remote;
    const token = await githubToken(game.root, repo);
    if (testedByCi && !(await ciPasses(game, token, repo, sha, RELEASE_BRANCH))) {
        return null;
    }
    // the workflow builds whatever the branch holds when it starts
    await git(game.root, ["fetch", "origin", RELEASE_BRANCH]);
    if ((await headOf(game.root, `origin/${RELEASE_BRANCH}`)) !== sha) {
        throw new Error(`origin/${RELEASE_BRANCH} got new commits during the checks, start the release again.`);
    }
    const run = await dispatchRun(token, repo);
    log.appendLine(`${game.displayName} v${version}: ${run.html_url}`);
    offerLink(vscode.window.showInformationMessage, `Release of ${game.displayName} v${version} queued.`, "Open run", run.html_url);
    const finished = await waitForRun(token, repo, run, `$(cloud-upload) Release ${game.shortName}`);
    log.appendLine(`${game.displayName} v${version}: ${finished.conclusion}`);
    if (finished.conclusion !== "success") {
        offerLink(vscode.window.showErrorMessage, `Release of ${game.displayName} v${version} failed (${finished.conclusion}).`,
            "Open run", finished.html_url);
        return 1;
    }
    const releaseUrl = `https://github.com/${repo.owner}/${repo.name}/releases/tag/v${version}`;
    offerLink(vscode.window.showInformationMessage, `${game.displayName} v${version} released.`, "Open release", releaseUrl);
    return 0;
}

// Returns 0 when the release is published, 1 when its run failed, null when it never started.
async function releaseProject(game) {
    if (log === null) {
        log = vscode.window.createOutputChannel("Automaton Release");
    }
    try {
        return await release(game);
    } catch (error) {
        log.appendLine(`${game.displayName}: ${error.message}`);
        vscode.window.showErrorMessage(`Release of ${game.displayName} failed: ${error.message}`);
        return null;
    }
}

module.exports = { releaseProject };
