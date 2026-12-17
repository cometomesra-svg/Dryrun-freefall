# `dryrun-freefall`

Zero-dependency Python 3.11+ Copy-on-Write sandbox wrapper, Tier-2 HTTP/`git push` interceptor, and Commit Gate hook for [Freefall](https://github.com/walidboulanouar/freefall) and local AI agents.

## Install

```bash
pip install -e .
```

## Quick Start

```bash
# Wrap any CLI agent or Freefall session
dryrun freefall run --live "refactor config"

# Run the automated verification suite
python3 -m unittest discover -s tests -v
```

## Python Hook API

```python
from pathlib import Path
from dryrun_freefall import DryRunFreefallHook

with DryRunFreefallHook(Path.cwd()) as hook:
    # Execute commands in hook.sandbox_cwd with hook.env
    hook.prompt_commit_gate()  # [A]pply All, [C]herry-Pick, [D]iscard
```
