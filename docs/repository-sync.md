# Repository Mirror: GitHub → AtomGit

## Source of truth

GitHub is the canonical repository. Developers push changes to GitHub only. AtomGit is a read-only mirror for availability and regional access. Do not develop independently on both remotes.

## One-time setup

1. Confirm the AtomGit repository exists and is empty.
2. In AtomGit, create a repository-scoped access credential or deploy key with write access. Prefer a dedicated machine identity and the minimum required permissions.
3. In GitHub, open **Settings → Secrets and variables → Actions** and add:
   - `ATOMGIT_REPO`: the exact clone URL copied from the AtomGit repository page.
   - `ATOMGIT_SSH_PRIVATE_KEY`: a dedicated SSH private key whose public key is authorized to push to that AtomGit repository.
   - `ATOMGIT_SSH_KNOWN_HOSTS`: the verified SSH host key line for the AtomGit Git host. Obtain it from AtomGit's official documentation or verify it independently; do not blindly trust an unverified key.
4. Add a GitHub Actions workflow that checks out the full Git history and pushes branches and tags to the AtomGit remote. Restrict execution to pushes on the canonical branch and approved release/tag events.
5. Run a manual test and compare the branch heads and tag lists on both platforms.

## Security and operations

- Never put tokens or private keys in repository files, workflow logs, commit messages, or chat.
- Do not use a personal account password as a Git credential.
- Rotate the mirror credential if it is exposed and revoke it when the mirror is no longer needed.
- Protect the GitHub main branch with pull-request review and CI checks.
- If a mirror push fails, fix the credential or remote configuration and rerun the workflow from GitHub. Do not make an independent commit on AtomGit.
- Keep repository visibility aligned intentionally. This project is expected to remain private on both platforms.

## Current status

The GitHub repository has been initialized. AtomGit mirror automation is not enabled until its exact clone URL and verified SSH host key are configured as GitHub Actions secrets.
