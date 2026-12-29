const { execFile } = require("child_process");

const API = "https://api.github.com";

function git(root, args, input) {
    return new Promise((resolve, reject) => {
        const child = execFile("git", ["-C", root, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(stderr.trim() || error.message));
                    return;
                }
                resolve(stdout.trim());
            });
        if (input !== undefined) {
            child.stdin.end(input);
        }
    });
}

async function githubRepo(root) {
    const url = await git(root, ["remote", "get-url", "origin"]);
    const match = /github\.com[:/]([^/]+)\/([^/]+?)(\.git)?$/.exec(url);
    if (match === null) {
        throw new Error(`origin is not a GitHub repo (${url})`);
    }
    return { owner: match[1], name: match[2] };
}

// The token git pushes with, so the release needs no setup beyond a working push.
async function githubToken(root, repo) {
    const request = `protocol=https\nhost=github.com\npath=${repo.owner}/${repo.name}.git\n\n`;
    const answer = await git(root, ["credential", "fill"], request);
    const line = answer.split("\n").find((entry) => entry.startsWith("password="));
    if (line === undefined) {
        throw new Error("git has no GitHub credential for this repo");
    }
    return line.slice("password=".length);
}

async function github(token, method, route, body) {
    const response = await fetch(`${API}${route}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "automaton-vscode",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
        throw new Error(`GitHub answered ${response.status} to ${method} ${route}: ${await response.text()}`);
    }
    return response.status === 204 ? null : response.json();
}

module.exports = { git, githubRepo, githubToken, github };
