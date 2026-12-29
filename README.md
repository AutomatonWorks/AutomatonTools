# AutomatonTools

VS Code extension for the AutomatonWorks repos: run, compile, deploy and release the games (GI, HSR, ZZZ) and the Automaton Manager, and keep every repo pulled.

## Commands

All under `Automaton:` in the Command Palette. Each action (Run, Compile, Deploy, Compile and Deploy, Release) comes in three forms:

- `<Action> (current file's game)`: the project of the open file.
- `<Action>...`: pick a project from a list.
- `<Action> <Project>`: one command per project, e.g. `Run ZZZ`.

`Compile All` compiles every project in `automaton.allProjects` at once, each in its own terminal. To change that list edit `Choose projects for All`.

# Actions:

- **Run**: starts `run.py` from the project's `.venv`. Running it again restarts it.
- Run, Compile and Deploy sync the `.venv` with `uv.lock` first (`uv sync --inexact`), creating it when missing, so a dependency added upstream is installed before anything starts.
- **Compile**: runs `build.py` and writes `.compiled\<APP_NAME>.exe`. If an auto is running it'll be closed first before compiling.
- **Deploy**: a project with a `deploy.py` runs it here with its `.venv`, so what goes is this machine's commits (the Manager's builds its image on the server from them). A project without one needs an entry in `automaton.deployTargets` and runs `ssh <ssh> <command>` with it, so each person points it at their own server.
- **Compile and Deploy**: Compile without the after-build dialog and Deploy at the same time, each in its own terminal. Deploy sends the commits, not the exe, so it doesn't wait for the build.
- **Release**: only for repos with `.github/workflows/release.yml`. Asks for confirmation (shows the version; with unpushed commits on `main` it offers Push and Release) and checks the commit before starting the workflow on `main`: the Manager waits for its CI run, a game runs its tests here and lists the local changes GitHub won't have. If the check doesn't pass, it stops unless you choose Release anyway. At the end it links the release or the failed run.

The editor title bar gets Run and Compile buttons (play and cog button) on any project file, and the status bar gets a Compile button.
In our auto projects, the Python extension's own run buttons are hidden so they don't get pressed by mistake and the debug buttons only show on the package's `Main.py`.
The exception is `.tools`, you can run those like normal.

## Git

- `Fetch and Pull All`: fetches every repo in `automaton.pullProjects` and fast-forwards the ones that are behind.
- `Choose repos for Fetch and Pull`: sets that list.

With `automaton.autoFetch` on, the repos are fetched in the background and you get a notification when one has new commits.

## Updates

The extension checks GitHub for a new release at startup and every 6 hours, asks before installing it, and offers a window reload.

## Settings

| Setting | What it does |
|---|---|
| `Projects` | Workspace folders that are Automaton projects (need `run.py` and `build.py`). |
| `All Projects` | Projects included in `Compile All`. |
| `Not Runnable` | Projects that are paused: no Run or Compile for them. Empty by default. |
| `Pull Projects` | Repos for Fetch and Pull. |
| `Auto Fetch` | Background fetch on or off (default on). |
| `Auto Fetch Seconds` | Seconds between fetches (default 60, minimum 10). |
| `Python Path` | Python used to start `build.py`. |
| `Deploy Targets` | Per project folder without a `deploy.py`, `ssh` (a Host from `~/.ssh/config` or `user@host`) and the `command` that deploys it there. Edit in settings.json. |

Example, for a project deployed by pulling its Docker image on a server:

```json
"automaton.deployTargets": {
    "Site": {
        "ssh": "myserver",
        "command": "cd /opt/site && docker compose pull && docker compose up -d"
    }
}
```

Changing `automaton.projects` adds or removes the per-project commands after a window reload.

## Build

`package.json` is generated: edit `make_package_json.py` instead.

```text
python make_package_json.py
python build_vsix.py --install
```

The vsix goes to `builds\`. `--install` installs it into the `AutomatonWorks` profile; reload the window afterwards.
