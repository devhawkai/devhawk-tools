# plan-kit — project notes, meetings and agendas

plan-kit keeps a folder of notes for each project, beside your board: where the project is going,
open questions, decisions and why they were made, and what every call said. Claude reads the board
to stay current and writes to it only through pm-kit, so install pm-kit too.

You don't need to remember commands — describe what you want and Claude picks the right one.

| Command | What it does | Say something like |
|---|---|---|
| `/project-planner` | Works through a project with you, from first idea to a plan the team can build, and keeps the project's tracker file current | "plan the Acme rebuild", "pick up the Acme project" |
| `/planning-docs` | Writes a vision doc, one-pager, technical brief or decision doc, outline first | "write a one-pager for the export feature" |
| `/live-call` | Follows a call while it happens (through Fireflies) and keeps a short recap in simple words, ready to read out at the end. Changes nothing | "I'm on a call, recap as we go" |
| `/meeting-processor` | Turns a call transcript into a meeting note: the key points on top, the full transcript below | "process this call" |
| `/debrief` | After a call, proposes the cards, comments and moves it implies, and makes the ones you approve | "debrief the call" |
| `/agenda` | Drafts the agenda for the next call, led by the current priorities | "agenda for today's Acme call" |
| `/log-item` | Files a pasted email, Slack thread or note into the right project's tracker | "log this to the Acme project" |
| `/tracker-hygiene` | Tidies a project's tracker against its plan; nothing is deleted | "tracker hygiene for Acme" |
| `/project-brief` | Writes a five-minute summary of the project for a busy executive | "project brief for Acme" |
| `/milestone-mapper` | Builds a one-page progress report (what shipped, what's next, what's blocked) as a web page you can share. Reads the board — changes nothing | "make a milestone tracker for Acme" |

If typing a command says it isn't found, add the plugin name: `/plan-kit:agenda`.

## Where the notes live

The first time, Claude asks where you keep your project folders and offers to create a `projects/`
folder there. To skip the question next time, add `export DEVHAWK_PROJECTS_DIR=<path>` to your
shell profile.

## Moving from pm-kit

These commands used to come with pm-kit. If you used them, install plan-kit once:

```
/plugin marketplace update devhawk-tools
/plugin install plan-kit@devhawk-tools
```

Your project folders don't change.
