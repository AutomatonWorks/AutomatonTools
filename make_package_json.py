import json
from pathlib import Path

DEFAULT_PROJECTS = ["GI-Automaton", "HSR-Automaton", "ZZZ-Automaton", "Manager"]
DEFAULT_ALL = ["GI-Automaton", "ZZZ-Automaton"]
DEFAULT_PULL = DEFAULT_PROJECTS + ["GUI", "commons", "Yorha", "internal-tools", "AutomatonTools"]

# id, title, has All, editor icon, only for runnable projects, file the project needs (relative to its root),
# needs a deploy.py or an entry in automaton.deployTargets
ACTIONS = [
    ("run", "Run", False, "$(play)", True, None, False),
    ("compile", "Compile", True, "$(gear)", True, None, False),
    ("deploy", "Deploy", False, None, False, None, True),
    ("compiledeploy", "Compile and Deploy", False, None, True, None, True),
    ("release", "Release", False, None, False, ".github/workflows/release.yml", False),
]

CATEGORY = "Automaton"
CI_PROJECTS = {
    "Manager": "Manager", "Genshin": "GI-Automaton", "HSR": "HSR-Automaton", "ZZZ": "ZZZ-Automaton",
    "Base": "Base-Automaton", "SP": "SP-Automaton", "Commons": "commons", "GUI": "GUI", "Yorha": "Yorha",
}

CI_DEPENDENCIES = {
    "Commons": ["Yorha", "GUI"],
    **{name: ["Commons"] for name, repo in CI_PROJECTS.items() if repo.endswith("-Automaton")},
}

BUTTON_TITLES = {
    "run": "Run automaton",
    "compile": "Compile automaton",
}

commands = []
for action_id, action_title, has_all, icon, _, _, _ in ACTIONS:
    active_command = {
        "command": f"automaton.{action_id}",
        "title": f"{action_title} (current file's game)",
        "category": CATEGORY,
    }
    if action_id in BUTTON_TITLES:
        active_command["title"] = BUTTON_TITLES[action_id]
        del active_command["category"]
    if icon:
        active_command["icon"] = icon
    commands.append(active_command)
    commands.append({
        "command": f"automaton.{action_id}.pick",
        "title": f"{action_title}...",
        "category": CATEGORY,
    })
    if has_all:
        commands.append({
            "command": f"automaton.{action_id}.all",
            "title": f"{action_title} All",
            "category": CATEGORY,
        })

for command_id, title in (
    ("configureAll", "Choose projects for All"),
    ("openSettings", "Settings"),
    ("pull.all", "Fetch and Pull All"),
    ("configurePull", "Choose repos for Fetch and Pull"),
    ("resolutionTest", "Resolution test"),
    ("stop", "Stop running games"),
    ("ci.all", "CI All"),
    ("ci.select", "CI Select..."),
    ("ci.status", "CI Status"),
    ("ci.cancelAll", "CI Cancel All"),
    *((f"ci.{name.lower()}", f"CI {name}") for name in CI_PROJECTS),
    *((f"ci.{name.lower()}.only", f"CI {name} Only") for name in CI_DEPENDENCIES),
):
    commands.append({"command": f"automaton.{command_id}", "title": title, "category": CATEGORY})

BUTTON_WHEN = "automaton.inPythonProject"
EDITOR_BUTTONS = [
    {"command": "automaton.run", "when": BUTTON_WHEN, "group": "navigation@-20"},
    {"command": "automaton.compile", "when": BUTTON_WHEN, "group": "navigation@-19"},
]

package = {
    "name": "automaton-vscode",
    "displayName": "Automaton tools",
    "description": "Run, compile, deploy, release and pull for the AutomatonWorks Python repos and the manager",
    "version": "0.19.0",
    "publisher": "automatonworks",
    "engines": {"vscode": "^1.85.0"},
    "icon": "icon.png",
    "main": "./extension.js",
    "activationEvents": ["workspaceContains:**/run.py", "workspaceContains:.tools/ci.py"],
    "automatonCiProjects": CI_PROJECTS,
    "automatonCiDependencies": CI_DEPENDENCIES,
    # read by projects.js and game_commands.js; VS Code ignores it
    "automatonActions": [
        {"id": action_id, "title": action_title, "runnableOnly": runnable_only, "requires": requires,
         "needsDeployTarget": needs_deploy_target}
        for action_id, action_title, _, _, runnable_only, requires, needs_deploy_target in ACTIONS
    ],
    "contributes": {
        "commands": commands,
        "menus": {"editor/title": EDITOR_BUTTONS},
        "configuration": {
            "title": "Automaton tools",
            "properties": {
                "automaton.projects": {
                    "type": "array",
                    "items": {"type": "string"},
                    "default": DEFAULT_PROJECTS,
                    "order": 0,
                    "description": "Workspace folders that are Automaton projects (folder name)."
                },
                "automaton.allProjects": {
                    "type": "array",
                    "items": {"type": "string"},
                    "default": DEFAULT_ALL,
                    "order": 1,
                    "description": "Projects included in the All commands (folder name)."
                },
                "automaton.notRunnable": {
                    "type": "array",
                    "items": {"type": "string"},
                    "default": [],
                    "order": 2,
                    "description": "Projects that are paused: no Run or Compile for them (folder name)."
                },
                "automaton.pullProjects": {
                    "type": "array",
                    "items": {"type": "string"},
                    "default": DEFAULT_PULL,
                    "order": 3,
                    "description": "Git repos included in Fetch and Pull All and in the periodic fetch (workspace folder name)."
                },
                "automaton.autoFetch": {
                    "type": "boolean",
                    "default": True,
                    "order": 4,
                    "description": "Fetch the Fetch and Pull repos periodically and offer to pull when one has new commits."
                },
                "automaton.autoFetchSeconds": {
                    "type": "number",
                    "default": 60,
                    "minimum": 10,
                    "order": 5,
                    "description": "Seconds between periodic fetches."
                },
                "automaton.pythonPath": {
                    "type": "string",
                    "default": "python",
                    "description": "Python executable that starts build.py (it re-runs itself inside the project .venv)"
                },
                "automaton.deployTargets": {
                    "type": "object",
                    "default": {},
                    "additionalProperties": {
                        "type": "object",
                        "properties": {
                            "ssh": {
                                "type": "string",
                                "description": "SSH destination: a Host from ~/.ssh/config or user@host."
                            },
                            "command": {
                                "type": "string",
                                "description": "Shell command run there that deploys the project."
                            }
                        },
                        "required": ["ssh", "command"]
                    },
                    "markdownDescription": (
                        "Where Deploy sends each project without a deploy.py (key: folder name). Deploy runs "
                        "`ssh <ssh> <command>`; a project with a deploy.py runs that instead, and one with neither "
                        "has no Deploy. Example: "
                        "`{\"Site\": {\"ssh\": \"myserver\", \"command\": "
                        "\"cd /opt/site && docker compose pull && docker compose up -d\"}}`"
                    )
                }
            }
        }
    }
}

target = Path(__file__).with_name("package.json")
target.write_text(json.dumps(package, indent=4) + "\n", encoding="utf-8")
