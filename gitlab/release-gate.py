#!/usr/bin/env python3
"""The release gate for GitLab projects (ADR 0006, section 2), the GitLab twin of
.github/workflows/release-gate.yml. Production deploys only if this exits 0.

Copied into a project as .gitlab/factory/release-gate.py, and run by the job
`factory release gate` in release.yml. Standard library only. It decides from the
pipeline that started it:

  push   The merge of a promotion MR into the default branch. The MR must change
         ONLY the release file, and someone other than its author must have
         approved it: a code owner, which GitLab enforced when the protected branch
         requires code owner approval (Premium), or else an approver listed as an
         @login owner of the file in CODEOWNERS. With no approval at all, the person
         who merged it counts only if they are such an owner, and the summary says so.
  api    The factory's release trigger: `/factory release`, the MCP, or the factory
         itself at autonomy level auto-release. The pipeline's user must be the
         factory's service account (FACTORY_BOT_LOGIN). WHO may release is the
         project's production approvers in the factory, which it checked first.
  web    Break-glass, run from the UI with factory_release set. The person must be
         an @login owner of the release file in CODEOWNERS and give a reason.

Writes release.env (RELEASE_SHA, RELEASE_DIGEST, RELEASE_APPROVED_BY,
RELEASE_VIA) for the jobs after it. The API reads need FACTORY_GATE_TOKEN: a
project access token with read_api, Reporter, masked and protected.
"""

import json
import os
import re
import sys
import urllib.parse
import urllib.request

SHA = re.compile(r"^[0-9a-f]{40}$")
DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")


class Refused(Exception):
    pass


def env(name, default=""):
    return os.environ.get(name, default).strip()


def codeowners_of(path, root="."):
    """@owners of `path` from CODEOWNERS, gitignore-style, last match wins.
    GitLab's [Section] headers are read as plain rules after them."""
    src = next(
        (
            os.path.join(root, p)
            for p in ("CODEOWNERS", ".gitlab/CODEOWNERS", "docs/CODEOWNERS")
            if os.path.isfile(os.path.join(root, p))
        ),
        None,
    )
    if src is None:
        return []

    def match(pat, path):
        anchored = pat.startswith("/") or "/" in pat[:-1]
        p = pat.lstrip("/")
        dir_only = p.endswith("/")
        if dir_only:
            p = p[:-1]
        out, i = "", 0
        while i < len(p):
            c = p[i]
            if c == "*" and p[i + 1 : i + 2] == "*":
                if p[i + 2 : i + 3] == "/":
                    out += "(?:.*/)?"
                    i += 3
                    continue
                out += ".*"
                i += 2
                continue
            out += "[^/]*" if c == "*" else "[^/]" if c == "?" else re.escape(c)
            i += 1
        last_glob = re.search(r"\*[^/]*$", p) is not None and not p.endswith("**")
        suffix = "/.*$" if dir_only else "$" if last_glob else "(?:/.*)?$"
        return re.match(("^" if anchored else "^(?:.*/)?") + out + suffix, path) is not None

    owners = []
    with open(src, encoding="utf-8") as fh:
        for raw in fh:
            line = re.sub(r"(^|\s)#.*$", "", raw).strip()
            if not line or line.startswith("[") or line.startswith("^["):
                continue
            pat, *who = line.split()
            if match(pat, path):
                owners = who
    return owners


def login_owners(owners):
    """The @login owners, lower-cased. A group (@group/sub) and an email don't
    count: the job can't read group membership."""
    return {o[1:].lower() for o in owners if o.startswith("@") and "/" not in o}


class Api:
    def __init__(self, base, project, token):
        self.base = base.rstrip("/")
        self.project = urllib.parse.quote(str(project), safe="")
        self.token = token

    def get(self, path):
        if not self.token:
            raise Refused(
                "FACTORY_GATE_TOKEN isn't set, so the gate can't read the promotion MR. "
                "Add a project access token with read_api (Reporter) as a masked, protected variable"
            )
        req = urllib.request.Request(
            f"{self.base}/projects/{self.project}{path}",
            headers={"PRIVATE-TOKEN": self.token, "accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310 - the instance's own API
            return json.loads(res.read().decode("utf-8") or "null")


def decide(e, api, root="."):
    """The gate's decision: (sha, digest, approved_by, via). Raises Refused."""
    source = e.get("CI_PIPELINE_SOURCE", "")
    file = e.get("RELEASE_FILE") or "deploy/production.json"
    branch = e.get("CI_COMMIT_BRANCH", "")
    main = e.get("CI_DEFAULT_BRANCH", "")
    if not branch or branch != main:
        raise Refused(f"production releases only from {main or 'the default branch'}, not {branch or 'a tag'}")
    owners = codeowners_of(file, root)
    logins = login_owners(owners)
    release = e.get("FACTORY_RELEASE", "").lower() == "true"

    if source == "push":
        if release:
            raise Refused("factory_release is set on a push pipeline")
        if not owners:
            raise Refused(f"CODEOWNERS gives {file} no owners, so nobody may approve a promotion")
        try:
            with open(os.path.join(root, file), encoding="utf-8") as fh:
                record = json.load(fh)
        except (OSError, ValueError):
            raise Refused(f"{file} isn't readable JSON")
        sha = str(record.get("sha", ""))
        digest = str(record.get("digest", "") or "")
        if not SHA.match(sha):
            raise Refused(f"{file} names no full commit")
        if digest and not DIGEST.match(digest):
            raise Refused(f"{file}'s digest '{digest}' isn't sha256:...")
        commit = e.get("CI_COMMIT_SHA", "")
        mrs = [
            m
            for m in api.get(f"/repository/commits/{commit}/merge_requests") or []
            if m.get("state") == "merged" and m.get("target_branch") == main
        ]
        if not mrs:
            raise Refused(f"{commit} didn't come from a merged MR. Production changes only through a promotion MR")
        mr = mrs[0]
        iid = mr["iid"]
        diffs = api.get(f"/merge_requests/{iid}/diffs?per_page=100") or []
        files = sorted({p for d in diffs for p in (d.get("new_path"), d.get("old_path")) if p})
        if files != [file]:
            raise Refused(f"MR !{iid} changes more than {file} ({' '.join(files)}). A promotion MR changes only that file")
        author = (mr.get("author") or {}).get("username", "").lower()
        approvals = api.get(f"/merge_requests/{iid}/approvals") or {}
        approvers = [
            a["user"]["username"]
            for a in approvals.get("approved_by", [])
            if a.get("user", {}).get("username", "").lower() != author
            and not a.get("user", {}).get("bot", False)
        ]
        protected = {}
        try:
            protected = api.get(f"/protected_branches/{urllib.parse.quote(main, safe='')}") or {}
        except Exception:  # noqa: BLE001 - absent or unreadable: fall back to CODEOWNERS
            protected = {}
        enforced = protected.get("code_owner_approval_required") is True
        via = f"promotion MR !{iid}"
        if approvers and not enforced:
            # GitLab didn't require a code owner, so one of the approvers must be one.
            approvers = [a for a in approvers if a.lower() in logins]
            if not approvers:
                raise Refused(
                    f"MR !{iid} has no approval from an @login owner of {file}, and {main} doesn't "
                    "require code owner approval (Premium). Turn that on, or have an owner approve"
                )
        if not approvers:
            merger = (mr.get("merged_by") or mr.get("merge_user") or {}).get("username", "")
            if not merger or merger.lower() not in logins:
                raise Refused(
                    f"MR !{iid} has no approval from anyone but its author, and {merger or 'whoever merged it'} "
                    f"isn't an @login owner of {file} in CODEOWNERS, so the merge doesn't count"
                )
            approvers = [merger]
            via = f"merge of promotion MR !{iid} by {merger}, with no approval"
        return sha, digest, ",".join(approvers), via

    if source == "api":
        if not release:
            raise Refused("an API pipeline without factory_release isn't a release")
        bot = e.get("FACTORY_BOT_LOGIN", "")
        user = e.get("GITLAB_USER_LOGIN", "")
        if not bot:
            raise Refused(
                f"FACTORY_BOT_LOGIN isn't set on this project, so no factory release is trusted. "
                f"If {user} is the factory that serves it, set the CI/CD variable FACTORY_BOT_LOGIN={user}"
            )
        if user.lower() != bot.lower():
            raise Refused(f"the release request came from {user}, not the factory ({bot})")
        by = e.get("REQUESTED_BY", "").lower()
        if not by:
            raise Refused("the release request names no requester")
        sha = e.get("RELEASE_SHA", "")
        if sha and not SHA.match(sha):
            raise Refused(f"requested sha '{sha}' isn't a full commit")
        via = {
            "mcp": "the factory MCP (release_production)",  # guard-allow: published in devhawk-tools
            "auto": "the factory on its own, after a staging soak (autonomy level auto-release)",
            "auto-rollback": "the factory on its own, rolling back a release that broke production (autonomy level auto-release)",
        }.get(e.get("RELEASE_VIA", ""), f"Slack (/factory release, {e.get('RELEASE_VIA') or 'slack'})")
        return sha, "", by, via

    if source == "web":
        if not release:
            raise Refused("a pipeline run by hand releases only with factory_release set")
        if not owners:
            raise Refused(f"CODEOWNERS gives {file} no owners, so nobody may run a break-glass release")
        user = e.get("GITLAB_USER_LOGIN", "")
        if user.lower() not in logins:
            raise Refused(f"{user} isn't an @login owner of {file} in CODEOWNERS, so can't run a break-glass release")
        reason = " ".join(e.get("RELEASE_REASON", "").split())
        if not reason:
            raise Refused("a break-glass release needs a reason")
        sha = e.get("RELEASE_SHA", "")
        if sha and not SHA.match(sha):
            raise Refused(f"sha '{sha}' isn't a full commit")
        return sha, "", user, f"break-glass by {user}: {reason}"

    raise Refused(f"production can't be released from a '{source}' pipeline")


def main():
    e = {k: v.strip() for k, v in os.environ.items()}
    api = Api(env("CI_API_V4_URL"), env("CI_PROJECT_ID"), env("FACTORY_GATE_TOKEN"))
    try:
        sha, digest, by, via = decide(e, api)
    except Refused as why:
        print(f"Production release refused: {why}", file=sys.stderr)
        return 1
    flat = lambda s: " ".join(str(s).split())  # noqa: E731
    with open("release.env", "w", encoding="utf-8") as fh:
        fh.write(f"RELEASE_SHA={sha}\nRELEASE_DIGEST={digest}\n")
        fh.write(f"RELEASE_APPROVED_BY={flat(by)}\nRELEASE_VIA={flat(via)}\n")
    print("Production release approved")
    print(f"- Commit: {sha or 'what staging runs now'}")
    print(f"- Approved by: {by}")
    print(f"- Via: {via}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
