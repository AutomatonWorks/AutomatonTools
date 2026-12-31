const vscode = require("vscode");
const { spawn } = require("child_process");
const path = require("path");
const readline = require("readline");
const { stripVTControlCharacters } = require("util");

const JOB_ID = /^\d{8}-\d{6}-[a-f0-9]{6}$/;
const EXIT = { passed: 0, failed: 1, interrupted: 2, cancelled: 130 };

function cli(root, args, onLine, started) {
    const python = vscode.workspace.getConfiguration("automaton").get("pythonPath", "python");
    const script = path.join(root, ".tools", "ci.py");
    return new Promise((resolve, reject) => {
        const child = spawn(python, ["-X", "utf8", "-u", script, ...args], { cwd: root, windowsHide: true });
        const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
        let error = "";
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk) => { error += chunk; });
        child.once("error", reject);
        lines.on("line", (line) => {
            try {
                onLine(line);
            } catch (problem) {
                child.kill();
                reject(problem);
            }
        });
        child.once("close", (code) => {
            if (error && (code !== 0)) {
                reject(new Error(error.trim()));
            } else {
                resolve(code);
            }
        });
        if (started) {
            started(child);
        }
    });
}

class CiTerminal {
    constructor(item, session) {
        this.item = item;
        this.session = session;
        this.output = new vscode.EventEmitter();
        this.end = new vscode.EventEmitter();
        this.onDidWrite = this.output.event;
        this.onDidClose = this.end.event;
    }

    write(text, color = 0) {
        const clean = stripVTControlCharacters(text).replace(/\r*\n/g, "\r\n");
        this.output.fire("\x1b[" + color + "m" + clean + "\x1b[0m");
    }

    state(value) {
        this.item.state = value;
        this.session.refresh();
        this.write("\n" + value.toUpperCase() + "\n", 36);
    }

    async submit() {
        if (this.stopping || this.session.disposed) {
            return;
        }
        const { item } = this;
        const args = item.suite ? [item.suite] : ["wine", item.repo];
        this.state("uploading");
        const code = await cli(item.root, ["run", ...args], (line) => {
            if (JOB_ID.test(line)) {
                item.id = line;
                this.session.save();
            } else {
                this.write(line + "\n");
            }
        });
        if ((code !== 0) || !item.id) {
            throw new Error("Hydro did not return a job ID.");
        }
    }

    async open() {
        const { item } = this;
        if (this.stopping && !this.done) {
            return;
        }
        if (this.done || this.session.disposed) {
            this.end.fire(EXIT[item.state] ?? 2);
            return;
        }
        this.write("CI " + item.name + " | Hydro | " + (item.suite || "Wine") + "\n", 36);
        try {
            if (!item.id) {
                this.state("pending");
                await this.session.enqueue(() => this.submit());
            }
            if (this.done || this.stopping || this.session.disposed) {
                if (!this.done && item.id && this.stopping) {
                    await this.stopRemote();
                }
                return;
            }
            this.write("Job " + item.id + "\n");
            await this.follow();
        } catch (error) {
            this.problem(error);
        }
    }

    async follow() {
        const { item } = this;
        let outcome;
        const code = await cli(item.root, ["follow", item.id, "--json"], (line) => {
            const event = JSON.parse(line);
            if (event.log) {
                this.write(event.log);
            }
            if (Object.hasOwn(EXIT, event.state)) {
                outcome = event.state;
            } else if (event.state && !this.stopping) {
                this.state(event.state);
            }
        }, (child) => { this.reader = child; });
        if (this.done || this.session.disposed || this.stopping) {
            return;
        }
        if (!outcome || (code !== EXIT[outcome])) {
            throw new Error("Hydro disconnected. Reconnect from CI Status.");
        }
        this.finish(outcome);
    }

    problem(error) {
        if (this.done || this.session.disposed) {
            return;
        }
        this.write("\n" + error.message + "\n", 31);
        this.finish(this.item.id ? "disconnected" : "failed");
    }

    finish(outcome) {
        if (this.done) {
            return;
        }
        this.done = true;
        this.reader?.kill();
        this.write("\n" + outcome.toUpperCase() + "\n", outcome === "passed" ? 32 : 31);
        this.session.finished(this.item, outcome);
        this.end.fire(EXIT[outcome] ?? 2);
    }

    async stopRemote() {
        const { item } = this;
        let outcome;
        const code = await cli(item.root, ["cancel", item.id], (line) => {
            const [id, state] = line.split(" ");
            if (id === item.id) {
                outcome = state;
            }
        });
        if ((code !== 0) || !Object.hasOwn(EXIT, outcome)) {
            throw new Error("Could not confirm cancellation of " + item.id);
        }
        this.finish(outcome);
    }

    close() {
        // A window reload also closes terminals. Give session disposal time to detach first.
        if (!this.done) {
            setTimeout(() => this.cancel(), 750);
        }
    }

    cancel() {
        if (this.done || this.stopping || this.session.disposed) {
            return;
        }
        this.stopping = true;
        if (this.item.state === "pending") {
            this.finish("cancelled");
            return;
        }
        const uploading = this.item.state === "uploading";
        this.state("cancelling");
        if (this.item.id && !uploading) {
            this.stopRemote().catch((error) => this.problem(error));
        }
    }
}

module.exports = { CiTerminal, JOB_ID };
